const db = require('../config/db');

// Helper: Bersihkan tag HTML dari teks soal/opsi untuk ringkasan tabel
const stripHtml = (html) => {
    if (!html) return '';
    return String(html)
        .replace(/<[^>]*>?/gm, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
};

// Helper: Cek apakah tipe soal merupakan soal esai/uraian
const isEssayType = (tipe) => {
    const val = String(tipe || '').trim().toUpperCase();
    return val === 'ESSAY' || val === 'ESAI' || val === 'URAIAN';
};

// Helper: Normalisasi label tipe soal
const normalizeTipeSoal = (tipe) => {
    const val = String(tipe || 'PG').trim().toUpperCase();
    if (isEssayType(val)) return 'ESSAY';
    return val;
};

// Helper: Cek izin akses ujian (Admin & Kepala Sekolah bebas; Guru hanya miliknya)
const verifyExamAccess = async (examId, user) => {
    const [examRows] = await db.query(
        `SELECT e.id, e.guru_id, e.academic_year_id, e.kelas_peserta, e.tanggal_ujian,
                et.nama_ujian AS jenis_ujian,
                s.nama_mapel,
                u.nama_lengkap AS nama_guru,
                ay.tahun_pelajaran AS tahun_ajaran,
                ay.semester
         FROM exams e
         LEFT JOIN exam_types et ON e.exam_type_id = et.id
         LEFT JOIN subjects s ON e.subject_id = s.id
         LEFT JOIN users_staff u ON e.guru_id = u.id
         LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
         WHERE e.id = ?`,
        [examId]
    );

    if (examRows.length === 0) {
        return { allowed: false, status: 404, message: 'Data ujian tidak ditemukan.' };
    }

    const exam = examRows[0];
    const role = String(user.role || '').toLowerCase();

    if (role === 'guru' && Number(exam.guru_id) !== Number(user.id)) {
        return { allowed: false, status: 403, message: 'Anda tidak memiliki akses ke analisis ujian guru lain.' };
    }

    return { allowed: true, exam };
};

// Helper: Ambil daftar kelas peserta ujian dari JSON kelas_peserta (dengan fallback dari student_exams)
const getExamClasses = async (exam) => {
    let classIds = [];
    try {
        const parsed = typeof exam.kelas_peserta === 'string'
            ? JSON.parse(exam.kelas_peserta)
            : exam.kelas_peserta;
        if (Array.isArray(parsed)) {
            classIds = parsed.map(id => Number(id)).filter(Boolean);
        }
    } catch (e) {
        classIds = [];
    }

    if (classIds.length > 0) {
        const placeholders = classIds.map(() => '?').join(',');
        const [classes] = await db.query(
            `SELECT c.id, c.nama_kelas, c.tingkat,
                    COUNT(DISTINCT se.id) AS jumlah_selesai
             FROM classes c
             LEFT JOIN users_siswa s ON s.class_id = c.id
             LEFT JOIN student_exams se ON se.siswa_id = s.id AND se.exam_id = ? AND se.status = 'Selesai'
             WHERE c.id IN (${placeholders})
             GROUP BY c.id, c.nama_kelas, c.tingkat
             ORDER BY c.nama_kelas ASC`,
            [exam.id, ...classIds]
        );
        if (classes.length > 0) return classes;
    }

    // Fallback: ambil rombel dari peserta yang terdaftar/mengerjakan di student_exams
    const [fallbackClasses] = await db.query(
        `SELECT c.id, c.nama_kelas, c.tingkat,
                COUNT(DISTINCT CASE WHEN se.status = 'Selesai' THEN se.id END) AS jumlah_selesai
         FROM student_exams se
         JOIN users_siswa s ON se.siswa_id = s.id
         JOIN classes c ON s.class_id = c.id
         WHERE se.exam_id = ?
         GROUP BY c.id, c.nama_kelas, c.tingkat
         ORDER BY c.nama_kelas ASC`,
        [exam.id]
    );

    return fallbackClasses;
};

// Helper: Ambil KKM dari tabel kkm_settings sesuai Tahun Ajaran & Tingkat Kelas (7/8/9)
const getKkmMapByYear = async (academicYearId) => {
    const kkmMap = {};
    let defaultKkm = 75;
    try {
        if (academicYearId) {
            const [kkmRows] = await db.query(
                `SELECT grade_level, kkm_value FROM kkm_settings WHERE academic_year_id = ? ORDER BY grade_level ASC`,
                [academicYearId]
            );
            kkmRows.forEach((row, idx) => {
                const val = Number(row.kkm_value);
                if (idx === 0) defaultKkm = val;
                kkmMap[String(row.grade_level)] = val;
                const digitMatch = String(row.grade_level).match(/\d+/);
                if (digitMatch) {
                    kkmMap[digitMatch[0]] = val;
                }
            });
        }
    } catch (e) {
        console.warn('Gagal membaca peta KKM:', e.message);
    }
    return { kkmMap, defaultKkm };
};

// Helper: Snapshot cepat untuk mendeteksi perubahan skor / koreksi esai agar cache selalu akurat
const getLiveExamSnapshot = async (examId, classIdNum) => {
    let query = `
        SELECT
            COUNT(DISTINCT se.id) AS total_selesai,
            COALESCE(SUM(se.nilai_akhir), 0) AS sum_nilai,
            COUNT(DISTINCT CASE
                WHEN UPPER(q.tipe_soal) IN ('ESSAY', 'ESAI', 'URAIAN') AND sa.is_correct IS NULL
                THEN se.id
            END) AS ungraded_students
        FROM student_exams se
        JOIN users_siswa s ON se.siswa_id = s.id
        LEFT JOIN student_answers sa ON sa.student_exam_id = se.id
        LEFT JOIN questions q ON sa.question_id = q.id
        WHERE se.exam_id = ? AND se.status = 'Selesai'
    `;
    const params = [examId];
    if (classIdNum > 0) {
        query += ` AND s.class_id = ?`;
        params.push(classIdNum);
    }
    const [rows] = await db.query(query, params);
    return {
        total_selesai: Number(rows[0]?.total_selesai || 0),
        sum_nilai: Number(Number(rows[0]?.sum_nilai || 0).toFixed(2)),
        ungraded_students: Number(rows[0]?.ungraded_students || 0)
    };
};

// ============================================================================
// CORE ENGINE: HITUNG STATISTIK BUTIR SOAL (PG, BS, MJ, ESSAY), MATRIKS & RELIABILITAS
// ============================================================================
const computeAnalysisData = async (exam, targetClassId, daftarKelasCache = null) => {
    const classIdNum = Number(targetClassId) || 0; // 0 = Semua Kelas
    const daftarKelas = daftarKelasCache || (await getExamClasses(exam));
    const { kkmMap, defaultKkm } = await getKkmMapByYear(exam.academic_year_id);

    // Tentukan KKM representatif untuk ringkasan kelas
    let kkmKelasUtama = defaultKkm;
    if (classIdNum > 0) {
        const kls = daftarKelas.find(k => Number(k.id) === classIdNum);
        if (kls) {
            const keyTingkat = String(kls.tingkat || (String(kls.nama_kelas).match(/\d+/)?.[0] || ''));
            if (kkmMap[keyTingkat] !== undefined) kkmKelasUtama = kkmMap[keyTingkat];
        }
    } else if (daftarKelas.length > 0) {
        const keyTingkat = String(daftarKelas[0].tingkat || (String(daftarKelas[0].nama_kelas).match(/\d+/)?.[0] || ''));
        if (kkmMap[keyTingkat] !== undefined) kkmKelasUtama = kkmMap[keyTingkat];
    }

    // 1. Ambil data siswa yang berstatus 'Selesai', urutkan Nilai Tertinggi -> Terendah untuk Kelompok 27%
    let studentQuery = `
        SELECT se.id AS student_exam_id, se.siswa_id, se.nilai_akhir,
               s.nis, s.nama, s.class_id,
               c.nama_kelas, c.tingkat
        FROM student_exams se
        JOIN users_siswa s ON se.siswa_id = s.id
        LEFT JOIN classes c ON s.class_id = c.id
        WHERE se.exam_id = ? AND se.status = 'Selesai'
    `;
    const studentParams = [exam.id];

    if (classIdNum > 0) {
        studentQuery += ` AND s.class_id = ?`;
        studentParams.push(classIdNum);
    }

    studentQuery += ` ORDER BY se.nilai_akhir DESC, c.nama_kelas ASC, s.nama ASC`;

    const [studentExams] = await db.query(studentQuery, studentParams);
    const totalSiswa = studentExams.length;

    if (totalSiswa === 0) {
        return {
            empty: true,
            message: classIdNum > 0
                ? 'Belum ada siswa dari kelas ini yang menyelesaikan ujian.'
                : 'Belum ada siswa yang menyelesaikan ujian ini.'
        };
    }

    // 2. Hitung Mean (Mt), Ketuntasan KKM, Varians (S^2_t), dan Standar Deviasi (St)
    let totalNilaiKelas = 0;
    let jumlahTuntasKkm = 0;
    let nilaiTertinggi = -Infinity;
    let nilaiTerendah = Infinity;

    studentExams.forEach((s, rankIdx) => {
        const nilai = Number(s.nilai_akhir || 0);
        const tingkatStr = String(s.tingkat || (String(s.nama_kelas || '').match(/\d+/)?.[0] || ''));
        const kkmSiswa = kkmMap[tingkatStr] !== undefined ? kkmMap[tingkatStr] : kkmKelasUtama;

        s._kkm = kkmSiswa;
        s._tuntas = nilai >= kkmSiswa;
        s._peringkat = rankIdx + 1;

        totalNilaiKelas += nilai;
        if (s._tuntas) jumlahTuntasKkm += 1;
        if (nilai > nilaiTertinggi) nilaiTertinggi = nilai;
        if (nilai < nilaiTerendah) nilaiTerendah = nilai;
    });

    const meanTotal = totalNilaiKelas / totalSiswa;
    const persentaseTuntasKkm = Number(((jumlahTuntasKkm / totalSiswa) * 100).toFixed(1));

    let sumSquaredDiffs = 0;
    const studentScoreMap = {};
    studentExams.forEach(s => {
        const nilai = Number(s.nilai_akhir || 0);
        sumSquaredDiffs += Math.pow(nilai - meanTotal, 2);
        studentScoreMap[s.student_exam_id] = nilai;
    });

    const variansTotal = sumSquaredDiffs / totalSiswa;
    const standarDeviasiTotal = Math.sqrt(variansTotal);

    // 3. Tentukan Kelompok Atas (27%) dan Kelompok Bawah (27%)
    const persentase = 0.27;
    const jumlahKelompok = Math.max(1, Math.round(totalSiswa * persentase));

    const kelompokAtasSet = new Set(studentExams.slice(0, jumlahKelompok).map(s => s.student_exam_id));
    const kelompokBawahSet = new Set(studentExams.slice(-jumlahKelompok).map(s => s.student_exam_id));

    // 4. Ambil Master Soal Ujian secara terurut (q.id ASC) agar nomor soal konsisten
    let [masterQuestions] = await db.query(
        `SELECT id, tipe_soal, teks_soal, bobot
         FROM questions
         WHERE exam_id = ?
         ORDER BY id ASC`,
        [exam.id]
    );

    const studentExamIds = studentExams.map(s => s.student_exam_id);
    const sePlaceholders = studentExamIds.map(() => '?').join(',');

    if (masterQuestions.length === 0) {
        const [fallbackQ] = await db.query(
            `SELECT DISTINCT q.id, q.tipe_soal, q.teks_soal, q.bobot
             FROM student_answers sa
             JOIN questions q ON sa.question_id = q.id
             WHERE sa.student_exam_id IN (${sePlaceholders})
             ORDER BY q.id ASC`,
            studentExamIds
        );
        masterQuestions = fallbackQ;
    }

    if (masterQuestions.length === 0) {
        return { empty: true, message: 'Data butir soal tidak ditemukan untuk ujian ini.' };
    }

    const questionIds = masterQuestions.map(q => q.id);
    const qPlaceholders = questionIds.map(() => '?').join(',');

    // 5A. Ambil seluruh opsi jawaban (untuk PG & BS)
    const [allOptions] = await db.query(
        `SELECT id, question_id, teks_opsi, gambar_opsi, is_correct
         FROM question_options
         WHERE question_id IN (${qPlaceholders})
         ORDER BY id ASC`,
        questionIds
    );

    const optionsByQuestion = {};
    const optionCodeById = {};
    const abjad = ['A', 'B', 'C', 'D', 'E'];

    allOptions.forEach(opt => {
        if (!optionsByQuestion[opt.question_id]) optionsByQuestion[opt.question_id] = [];
        const idx = optionsByQuestion[opt.question_id].length;
        const kode = abjad[idx] || `Opsi ${idx + 1}`;
        optionCodeById[opt.id] = kode;
        optionsByQuestion[opt.question_id].push({
            id: opt.id,
            kode,
            teks_opsi: stripHtml(opt.teks_opsi) || (opt.gambar_opsi ? '[Gambar Opsi]' : '-'),
            is_correct: opt.is_correct === 1
        });
    });

    // 5B. Ambil referensi kunci & rubrik untuk soal ESSAY
    const [allEssays] = await db.query(
        `SELECT question_id, kunci_jawaban, kata_kunci, rubrik_penilaian, gambar_kunci
         FROM question_essays
         WHERE question_id IN (${qPlaceholders})`,
        questionIds
    );

    const essayMetaByQuestion = {};
    allEssays.forEach(es => {
        essayMetaByQuestion[es.question_id] = {
            kunci_jawaban: stripHtml(es.kunci_jawaban) || '-',
            kata_kunci: stripHtml(es.kata_kunci) || '',
            rubrik_penilaian: stripHtml(es.rubrik_penilaian) || '',
            gambar_kunci: es.gambar_kunci || null
        };
    });

    // 6. Tarik semua jawaban siswa (termasuk jawaban_matching untuk teks jawaban esai)
    const [allAnswers] = await db.query(
        `SELECT question_id, student_exam_id, opsi_id, jawaban_matching, is_correct, score
         FROM student_answers
         WHERE student_exam_id IN (${sePlaceholders})`,
        studentExamIds
    );

    const statsByQuestion = {};
    const questionTypeMap = {};
    const questionBobotMap = {};

    masterQuestions.forEach(q => {
        const normalizedTipe = normalizeTipeSoal(q.tipe_soal);
        questionTypeMap[q.id] = normalizedTipe;
        questionBobotMap[q.id] = Number(q.bobot || 1);
        statsByQuestion[q.id] = {
            totalBenar: 0,
            totalSkorDiperoleh: 0,
            tidakMenjawab: 0,
            benarAtas: 0,
            benarBawah: 0,
            skorAtas: 0,
            skorBawah: 0,
            sumScoreBenar: 0,
            opsiCounts: {},
            scoresByStudent: {},
            skorPenuhCount: 0,
            skorParsialCount: 0,
            skorNolCount: 0,
            belumDikoreksiCount: 0
        };
    });

    const answerLookup = {};
    const ungradedEssayStudentExamIds = new Set();

    allAnswers.forEach(ans => {
        answerLookup[`${ans.student_exam_id}_${ans.question_id}`] = ans;

        const stat = statsByQuestion[ans.question_id];
        if (!stat) return;

        const tipe = questionTypeMap[ans.question_id];
        const bobot = questionBobotMap[ans.question_id] || 1;
        const isEssay = tipe === 'ESSAY';
        const isUngradedEssay = isEssay && (ans.is_correct === null || ans.is_correct === undefined);

        if (isUngradedEssay) {
            ungradedEssayStudentExamIds.add(ans.student_exam_id);
            stat.belumDikoreksiCount += 1;
        }

        // Jika esai belum dikoreksi, skor sementara dianggap 0
        const skor = isUngradedEssay ? 0 : Number(ans.score || 0);
        const isBenarPenuh = isEssay
            ? (!isUngradedEssay && skor >= bobot && bobot > 0)
            : ans.is_correct === 1;

        stat.totalSkorDiperoleh += skor;
        stat.scoresByStudent[ans.student_exam_id] = skor;

        if (kelompokAtasSet.has(ans.student_exam_id)) stat.skorAtas += skor;
        if (kelompokBawahSet.has(ans.student_exam_id)) stat.skorBawah += skor;

        if (isEssay && !isUngradedEssay) {
            if (skor >= bobot && bobot > 0) stat.skorPenuhCount += 1;
            else if (skor > 0) stat.skorParsialCount += 1;
            else stat.skorNolCount += 1;
        }

        if (isBenarPenuh) {
            stat.totalBenar += 1;
            stat.sumScoreBenar += (studentScoreMap[ans.student_exam_id] || 0);
            if (kelompokAtasSet.has(ans.student_exam_id)) stat.benarAtas += 1;
            if (kelompokBawahSet.has(ans.student_exam_id)) stat.benarBawah += 1;
        }

        if (ans.opsi_id) {
            if (!stat.opsiCounts[ans.opsi_id]) {
                stat.opsiCounts[ans.opsi_id] = { total: 0, atas: 0, bawah: 0 };
            }
            stat.opsiCounts[ans.opsi_id].total += 1;
            if (kelompokAtasSet.has(ans.student_exam_id)) stat.opsiCounts[ans.opsi_id].atas += 1;
            if (kelompokBawahSet.has(ans.student_exam_id)) stat.opsiCounts[ans.opsi_id].bawah += 1;
        } else if (!isBenarPenuh && skor === 0) {
            stat.tidakMenjawab += 1;
        }
    });

    // 7. Hitung Rumus Statistik per Butir Soal
    const hasilAnalisisSoal = [];
    let sumPQ = 0;
    let sumItemVariances = 0;
    const totalSoal = masterQuestions.length;
    const hasEssay = masterQuestions.some(q => isEssayType(q.tipe_soal));

    masterQuestions.forEach((q, idx) => {
        const data = statsByQuestion[q.id];
        const tipe = questionTypeMap[q.id];
        const bobot = Number(q.bobot || 1);
        const isEssay = tipe === 'ESSAY';

        // Varians butir (S_i^2) untuk Cronbach's Alpha
        const meanItemScore = data.totalSkorDiperoleh / totalSiswa;
        let sqDiffItem = 0;
        studentExams.forEach(s => {
            const xVal = data.scoresByStudent[s.student_exam_id] ?? 0;
            sqDiffItem += Math.pow(xVal - meanItemScore, 2);
        });
        const itemVariance = sqDiffItem / totalSiswa;
        sumItemVariances += itemVariance;

        // A. TINGKAT KESUKARAN (P)
        const rawP = (tipe === 'MJ' || isEssay)
            ? (bobot > 0 ? data.totalSkorDiperoleh / (totalSiswa * bobot) : 0)
            : (data.totalBenar / totalSiswa);
        const p = Math.min(1, Math.max(0, rawP));

        const pDikotomi = data.totalBenar / totalSiswa;
        const qDikotomi = 1 - pDikotomi;
        const pqItem = pDikotomi * qDikotomi;
        sumPQ += pqItem;

        let kategoriKesukaran = 'Sedang';
        if (p < 0.30) kategoriKesukaran = 'Sukar';
        else if (p > 0.70) kategoriKesukaran = 'Mudah';

        // B. DAYA PEMBEDA (D)
        let proporsiAtas = 0;
        let proporsiBawah = 0;
        if (isEssay || tipe === 'MJ') {
            proporsiAtas = bobot > 0 ? (data.skorAtas / (jumlahKelompok * bobot)) : 0;
            proporsiBawah = bobot > 0 ? (data.skorBawah / (jumlahKelompok * bobot)) : 0;
        } else {
            proporsiAtas = data.benarAtas / jumlahKelompok;
            proporsiBawah = data.benarBawah / jumlahKelompok;
        }
        const dayaPembeda = proporsiAtas - proporsiBawah;

        let kategoriDayaPembeda = 'Jelek';
        if (dayaPembeda >= 0.40) kategoriDayaPembeda = 'Sangat Baik';
        else if (dayaPembeda >= 0.30) kategoriDayaPembeda = 'Baik';
        else if (dayaPembeda >= 0.20) kategoriDayaPembeda = 'Cukup';
        else if (dayaPembeda <= 0) kategoriDayaPembeda = 'Revisi Total';

        // C. VALIDITAS BUTIR (Point-Biserial r_pbi untuk PG/BS; Pearson r_xy untuk Essay/MJ)
        let validitas = 0;
        if (isEssay || tipe === 'MJ') {
            // Korelasi Product-Moment Pearson antara skor butir (X) dan nilai total ujian (Y)
            let sumX = 0;
            let sumY = 0;
            let sumXY = 0;
            let sumX2 = 0;
            let sumY2 = 0;
            studentExams.forEach(s => {
                const x = data.scoresByStudent[s.student_exam_id] ?? 0;
                const y = studentScoreMap[s.student_exam_id] ?? 0;
                sumX += x;
                sumY += y;
                sumXY += x * y;
                sumX2 += x * x;
                sumY2 += y * y;
            });
            const numerator = (totalSiswa * sumXY) - (sumX * sumY);
            const denomX = (totalSiswa * sumX2) - (sumX * sumX);
            const denomY = (totalSiswa * sumY2) - (sumY * sumY);
            if (denomX > 0 && denomY > 0) {
                validitas = numerator / Math.sqrt(denomX * denomY);
            }
        } else {
            const meanP = data.totalBenar > 0 ? (data.sumScoreBenar / data.totalBenar) : 0;
            if (standarDeviasiTotal > 0 && qDikotomi > 0 && pDikotomi > 0) {
                validitas = ((meanP - meanTotal) / standarDeviasiTotal) * Math.sqrt(pDikotomi / qDikotomi);
            }
        }
        const statusValiditas = validitas >= 0.30 ? 'Valid' : 'Tidak Valid';

        // D. ANALISIS PENGECOH (PG & BS) / REFERENSI RUBRIK (ESSAY)
        let kunciJawaban = '-';
        const daftarOpsiAnalisis = [];
        let essayAnalisis = null;

        if (tipe === 'PG' || tipe === 'BS') {
            const opsiList = optionsByQuestion[q.id] || [];
            opsiList.forEach(opt => {
                if (opt.is_correct) {
                    kunciJawaban = opt.kode;
                }
                const countObj = data.opsiCounts[opt.id] || { total: 0, atas: 0, bawah: 0 };
                const persentasePilih = (countObj.total / totalSiswa) * 100;

                let statusPengecoh = 'Berfungsi';
                if (opt.is_correct) {
                    statusPengecoh = 'Kunci Jawaban';
                } else if (persentasePilih < 5) {
                    statusPengecoh = 'Kurang Berfungsi (<5%)';
                } else if (countObj.atas > countObj.bawah) {
                    statusPengecoh = 'Mengecoh Kelompok Atas';
                }

                daftarOpsiAnalisis.push({
                    opsi_id: opt.id,
                    kode: opt.kode,
                    teks_opsi: opt.teks_opsi,
                    is_correct: opt.is_correct,
                    total_pilih: countObj.total,
                    atas: countObj.atas,
                    bawah: countObj.bawah,
                    persentase: Number(persentasePilih.toFixed(1)),
                    status: statusPengecoh
                });
            });
        } else if (isEssay) {
            const meta = essayMetaByQuestion[q.id] || {};
            kunciJawaban = 'Rubrik Uraian';
            essayAnalisis = {
                kunci_jawaban: meta.kunci_jawaban || '-',
                kata_kunci: meta.kata_kunci || '-',
                rubrik_penilaian: meta.rubrik_penilaian || '-',
                gambar_kunci: meta.gambar_kunci || null,
                bobot_maks: bobot,
                rata_skor: Number(meanItemScore.toFixed(2)),
                rata_skor_atas: Number((data.skorAtas / jumlahKelompok).toFixed(2)),
                rata_skor_bawah: Number((data.skorBawah / jumlahKelompok).toFixed(2)),
                skor_penuh_count: data.skorPenuhCount,
                skor_parsial_count: data.skorParsialCount,
                skor_nol_count: data.skorNolCount,
                belum_dikoreksi_count: data.belumDikoreksiCount
            };
        } else {
            kunciJawaban = 'Pasangan MJ';
        }

        // E. REKOMENDASI TINDAK LANJUT BUTIR SOAL
        let rekomendasi = 'Pertahankan (Bank Soal)';
        if (dayaPembeda <= 0 || validitas < 0.15) {
            rekomendasi = 'Buang / Ganti Soal';
        } else if (validitas < 0.30 || dayaPembeda < 0.20) {
            rekomendasi = isEssay ? 'Revisi Soal / Rubrik' : 'Revisi Soal / Pengecoh';
        }

        hasilAnalisisSoal.push({
            nomor_soal: idx + 1,
            question_id: q.id,
            tipe_soal: tipe,
            teks_soal: stripHtml(q.teks_soal),
            bobot,
            kunci_jawaban: kunciJawaban,
            jumlah_benar: data.totalBenar,
            jumlah_salah: totalSiswa - data.totalBenar,
            benar_atas: data.benarAtas,
            benar_bawah: data.benarBawah,
            rata_skor: Number(meanItemScore.toFixed(2)),
            proporsi_p: Number(p.toFixed(3)),
            proporsi_q: Number((1 - p).toFixed(3)),
            varians_pq: Number((isEssay ? itemVariance : pqItem).toFixed(4)),
            kesukaran: {
                indeks: Number(p.toFixed(2)),
                kategori: kategoriKesukaran
            },
            daya_pembeda: {
                indeks: Number(dayaPembeda.toFixed(2)),
                kategori: kategoriDayaPembeda
            },
            validitas: {
                r_pbi: Number(validitas.toFixed(2)),
                metode: isEssay ? 'Pearson r_xy' : 'Point-Biserial',
                status: statusValiditas
            },
            rekomendasi,
            opsi_analisis: daftarOpsiAnalisis,
            essay_analisis: essayAnalisis
        });
    });

    // 8. SUSUN MATRIKS SKOR & JAWABAN PER SISWA (URUT KELAS & NAMA)
    const siswaSortedForMatrix = [...studentExams].sort((a, b) => {
        const klsA = String(a.nama_kelas || '');
        const klsB = String(b.nama_kelas || '');
        if (klsA !== klsB) return klsA.localeCompare(klsB, 'id');
        return String(a.nama || '').localeCompare(String(b.nama || ''), 'id');
    });

    const matriksSiswa = siswaSortedForMatrix.map((s) => {
        const jawabanStatus = [];
        const jawabanKode = [];
        const jawabanSkor = [];
        const jawabanGraded = [];
        const jawabanTeks = [];

        let jumlahBenar = 0;
        let jumlahSalah = 0;
        let skorPG = 0;
        let skorBS = 0;
        let skorMJ = 0;
        let skorEssay = 0;
        let essayBelumDikoreksiSiswa = 0;

        masterQuestions.forEach((q) => {
            const tipe = questionTypeMap[q.id];
            const bobot = questionBobotMap[q.id] || 1;
            const isEssay = tipe === 'ESSAY';
            const ans = answerLookup[`${s.student_exam_id}_${q.id}`];

            if (!ans) {
                jawabanStatus.push(0);
                jawabanKode.push(isEssay ? 'Kosong' : '-');
                jawabanSkor.push(0);
                jawabanGraded.push(!isEssay);
                jawabanTeks.push(isEssay ? '' : null);
                jumlahSalah += 1;
                if (isEssay) essayBelumDikoreksiSiswa += 1;
                return;
            }

            const isUngradedEssay = isEssay && (ans.is_correct === null || ans.is_correct === undefined);
            const skor = isUngradedEssay ? 0 : Number(ans.score || 0);
            const isBenar = isEssay
                ? (!isUngradedEssay && skor >= bobot && bobot > 0 ? 1 : 0)
                : (ans.is_correct === 1 ? 1 : 0);

            if (isUngradedEssay) {
                essayBelumDikoreksiSiswa += 1;
            }

            if (isBenar === 1) jumlahBenar += 1;
            else jumlahSalah += 1;

            if (tipe === 'PG') skorPG += skor;
            else if (tipe === 'BS') skorBS += skor;
            else if (tipe === 'MJ') skorMJ += skor;
            else if (isEssay) skorEssay += skor;

            let kodeDipilih = '-';
            let teksEsai = null;

            if (isEssay) {
                teksEsai = ans.jawaban_matching ? stripHtml(ans.jawaban_matching) : '';
                kodeDipilih = isUngradedEssay ? 'Belum Koreksi' : `${Number(skor.toFixed(2))}/${bobot}`;
            } else if (ans.opsi_id && optionCodeById[ans.opsi_id]) {
                kodeDipilih = optionCodeById[ans.opsi_id];
            } else if (tipe === 'MJ') {
                kodeDipilih = isBenar === 1 ? 'Benar' : skor > 0 ? 'Parsial' : 'Salah';
            }

            jawabanStatus.push(isBenar);
            jawabanKode.push(kodeDipilih);
            jawabanSkor.push(Number(skor.toFixed(2)));
            jawabanGraded.push(!isUngradedEssay);
            jawabanTeks.push(teksEsai);
        });

        return {
            student_exam_id: s.student_exam_id,
            siswa_id: s.siswa_id,
            nis: s.nis || '-',
            nama: s.nama || '-',
            kelas: s.nama_kelas || '-',
            peringkat: s._peringkat,
            kkm: s._kkm,
            tuntas: s._tuntas,
            jawaban_status: jawabanStatus,
            jawaban_kode: jawabanKode,
            jawaban_skor: jawabanSkor,
            jawaban_graded: jawabanGraded,
            jawaban_teks: jawabanTeks,
            jumlah_benar: jumlahBenar,
            jumlah_salah: jumlahSalah,
            skor_pg: Number(skorPG.toFixed(2)),
            skor_bs: Number(skorBS.toFixed(2)),
            skor_mj: Number(skorMJ.toFixed(2)),
            skor_essay: Number(skorEssay.toFixed(2)),
            essay_belum_dikoreksi: essayBelumDikoreksiSiswa,
            nilai_akhir: Number(Number(s.nilai_akhir || 0).toFixed(2))
        };
    });

    // 9. RELIABILITAS UJIAN (KR-20 untuk Objektif Murni; Cronbach's Alpha jika memuat Essay)
    let reliabilitasNilai = 0;
    if (totalSoal > 1 && variansTotal > 0) {
        if (hasEssay) {
            reliabilitasNilai = (totalSoal / (totalSoal - 1)) * (1 - (sumItemVariances / variansTotal));
        } else {
            reliabilitasNilai = (totalSoal / (totalSoal - 1)) * (1 - (sumPQ / variansTotal));
        }
    }

    let kategoriReliabilitas = 'Sangat Rendah';
    if (reliabilitasNilai >= 0.80) kategoriReliabilitas = 'Sangat Tinggi (Konsisten)';
    else if (reliabilitasNilai >= 0.60) kategoriReliabilitas = 'Tinggi';
    else if (reliabilitasNilai >= 0.40) kategoriReliabilitas = 'Sedang';
    else if (reliabilitasNilai >= 0.20) kategoriReliabilitas = 'Rendah';

    const ringkasanKualitas = {
        total_soal: totalSoal,
        jumlah_pg: hasilAnalisisSoal.filter(s => s.tipe_soal === 'PG').length,
        jumlah_bs: hasilAnalisisSoal.filter(s => s.tipe_soal === 'BS').length,
        jumlah_mj: hasilAnalisisSoal.filter(s => s.tipe_soal === 'MJ').length,
        jumlah_essay: hasilAnalisisSoal.filter(s => s.tipe_soal === 'ESSAY').length,
        valid: hasilAnalisisSoal.filter(s => s.validitas.status === 'Valid').length,
        tidak_valid: hasilAnalisisSoal.filter(s => s.validitas.status !== 'Valid').length,
        pertahankan: hasilAnalisisSoal.filter(s => s.rekomendasi.startsWith('Pertahankan')).length,
        revisi: hasilAnalisisSoal.filter(s => s.rekomendasi.startsWith('Revisi')).length,
        buang: hasilAnalisisSoal.filter(s => s.rekomendasi.startsWith('Buang')).length,
        sukar: hasilAnalisisSoal.filter(s => s.kesukaran.kategori === 'Sukar').length,
        sedang: hasilAnalisisSoal.filter(s => s.kesukaran.kategori === 'Sedang').length,
        mudah: hasilAnalisisSoal.filter(s => s.kesukaran.kategori === 'Mudah').length
    };

    const snapshot = await getLiveExamSnapshot(exam.id, classIdNum);

    const finalReportJSON = {
        schema_version: 2,
        snapshot,
        statistik_kelas: {
            total_siswa: totalSiswa,
            jumlah_kelompok_27: jumlahKelompok,
            kkm: kkmKelasUtama,
            jumlah_tuntas_kkm: jumlahTuntasKkm,
            persentase_tuntas_kkm: persentaseTuntasKkm,
            nilai_tertinggi: Number(nilaiTertinggi.toFixed(2)),
            nilai_terendah: Number(nilaiTerendah.toFixed(2)),
            rata_rata_nilai: Number(meanTotal.toFixed(2)),
            varians_total: Number(variansTotal.toFixed(2)),
            standar_deviasi: Number(standarDeviasiTotal.toFixed(2)),
            jumlah_pq: Number((hasEssay ? sumItemVariances : sumPQ).toFixed(4)),
            has_essay: hasEssay,
            siswa_belum_dikoreksi_essay: ungradedEssayStudentExamIds.size,
            reliabilitas_ujian: {
                kr_20: Number(reliabilitasNilai.toFixed(2)),
                metode: hasEssay ? "Cronbach's Alpha (α)" : 'KR-20',
                kategori: kategoriReliabilitas
            },
            ringkasan_kualitas: ringkasanKualitas
        },
        butir_soal: hasilAnalisisSoal,
        matriks_siswa: matriksSiswa
    };

    // 10. Simpan / Update ke tabel exam_analysis_reports
    const teacherIdToSave = exam.guru_id || 1;
    await db.query(
        `INSERT INTO exam_analysis_reports (exam_id, teacher_id, class_id, analysis_data, last_processed)
         VALUES (?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
         teacher_id = VALUES(teacher_id),
         analysis_data = VALUES(analysis_data),
         last_processed = NOW()`,
        [exam.id, teacherIdToSave, classIdNum, JSON.stringify(finalReportJSON)]
    );

    return {
        empty: false,
        data: finalReportJSON,
        last_processed: new Date()
    };
};

// ============================================================================
// ENDPOINT 1: GET /api/admin/exams/:exam_id/analysis?class_id=0
// ============================================================================
const getAnalysisReport = async (req, res) => {
    const { exam_id } = req.params;
    const classId = Number(req.query.class_id || 0);

    try {
        const access = await verifyExamAccess(exam_id, req.user);
        if (!access.allowed) {
            return res.status(access.status).json({ success: false, message: access.message });
        }

        const daftarKelas = await getExamClasses(access.exam);

        const [cached] = await db.query(
            `SELECT analysis_data, last_processed
             FROM exam_analysis_reports
             WHERE exam_id = ? AND class_id = ?`,
            [exam_id, classId]
        );

        let reportData = null;
        let lastProcessed = null;
        let emptyMessage = null;

        if (cached.length > 0) {
            const parsed = typeof cached[0].analysis_data === 'string'
                ? JSON.parse(cached[0].analysis_data)
                : cached[0].analysis_data;

            const isV2Schema =
                parsed?.schema_version === 2 &&
                parsed?.statistik_kelas?.kkm !== undefined &&
                parsed?.matriks_siswa !== undefined &&
                parsed?.snapshot !== undefined;

            if (isV2Schema) {
                const liveSnap = await getLiveExamSnapshot(access.exam.id, classId);
                const cachedSnap = parsed.snapshot;
                const isUpToDate =
                    cachedSnap.total_selesai === liveSnap.total_selesai &&
                    cachedSnap.sum_nilai === liveSnap.sum_nilai &&
                    cachedSnap.ungraded_students === liveSnap.ungraded_students;

                if (isUpToDate) {
                    reportData = parsed;
                    lastProcessed = cached[0].last_processed;
                }
            }
        }

        if (!reportData) {
            const computed = await computeAnalysisData(access.exam, classId, daftarKelas);
            if (computed.empty) {
                emptyMessage = computed.message;
            } else {
                reportData = computed.data;
                lastProcessed = computed.last_processed;
            }
        }

        res.json({
            success: true,
            exam: {
                id: access.exam.id,
                judul: `${access.exam.jenis_ujian || 'Ujian'} - ${access.exam.nama_mapel || ''}`,
                jenis_ujian: access.exam.jenis_ujian,
                nama_mapel: access.exam.nama_mapel,
                nama_guru: access.exam.nama_guru,
                tanggal_ujian: access.exam.tanggal_ujian,
                tahun_ajaran: access.exam.tahun_ajaran,
                semester: access.exam.semester
            },
            daftar_kelas: daftarKelas,
            class_id: classId,
            last_processed: lastProcessed,
            empty_message: emptyMessage,
            data: reportData
        });
    } catch (error) {
        console.error('❌ Error Get Analisis Soal:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal memuat data analisis soal.' });
    }
};

// ============================================================================
// ENDPOINT 2: POST /api/admin/exams/analysis (HITUNG ULANG / REFRESH DATA)
// ============================================================================
const generateAnalysis = async (req, res) => {
    const { exam_id, class_id = 0 } = req.body;

    if (!exam_id) {
        return res.status(400).json({ success: false, message: 'ID Ujian wajib disertakan.' });
    }

    try {
        const access = await verifyExamAccess(exam_id, req.user);
        if (!access.allowed) {
            return res.status(access.status).json({ success: false, message: access.message });
        }

        const daftarKelas = await getExamClasses(access.exam);
        const computed = await computeAnalysisData(access.exam, class_id, daftarKelas);
        if (computed.empty) {
            return res.status(400).json({ success: false, message: computed.message });
        }

        res.json({
            success: true,
            message: 'Analisis butir soal & matriks siswa berhasil diperbarui!',
            last_processed: computed.last_processed,
            data: computed.data
        });
    } catch (error) {
        console.error('❌ Error Hitung Analisis:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal memproses analisis butir soal.' });
    }
};

module.exports = { getAnalysisReport, generateAnalysis };