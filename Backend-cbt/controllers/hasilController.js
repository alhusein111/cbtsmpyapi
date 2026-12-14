const db = require('../config/db');

// Helper: Parsing kolom JSON kelas_peserta menjadi array string ID kelas
const parseKelasPeserta = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String);
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

// Helper: Cek apakah tipe soal merupakan soal esai/uraian
const isEssayType = (tipe) => {
  const val = String(tipe || '').trim().toUpperCase();
  return val === 'ESSAY' || val === 'URAIAN';
};

// Helper: Hitung durasi pengerjaan dalam format teks ringkas
const formatDurasiPengerjaan = (mulai, selesai) => {
  if (!mulai || !selesai) return '-';
  const diffMs = new Date(selesai) - new Date(mulai);
  if (Number.isNaN(diffMs) || diffMs <= 0) return '< 1 Menit';
  const totalMenit = Math.max(1, Math.round(diffMs / 60000));
  return `${totalMenit} Menit`;
};

// Helper: Format jawaban menjodohkan (MJ) dari JSON/string menjadi teks terbaca
const formatJawabanMatching = (raw, pasanganList = []) => {
  if (!raw) return 'Tidak Dijawab';
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .map((pair, idx) => {
          const kiri = pair.kiri || pair.left || pasanganList[idx]?.kiri || `Item ${idx + 1}`;
          const kanan = pair.kanan || pair.right || pair.jawaban || '-';
          return `${kiri} → ${kanan}`;
        })
        .join('; ');
    }
    if (parsed && typeof parsed === 'object') {
      const entries = Object.entries(parsed);
      if (entries.length === 0) return 'Tidak Dijawab';
      return entries
        .map(([kiriKey, kananVal]) => {
          const matchById = pasanganList.find((p) => String(p.id) === String(kiriKey));
          const labelKiri = matchById ? matchById.kiri : kiriKey;
          return `${labelKiri} → ${kananVal || '-'}`;
        })
        .join('; ');
    }
  } catch {
    return String(raw);
  }
  return 'Tidak Dijawab';
};

const hasilController = {
  // 1. AMBIL DAFTAR UJIAN (Kompatibel untuk DaftarHasilUjian, AnalisisSoal & KehadiranUjian)
  getDaftarUjian: async (req, res) => {
    try {
      const role = req.user?.role || 'admin';
      const userId = req.user?.id || req.user?.userId;
      const { academic_year_id, exam_type_id, tipe_ujian, kelas_id, tingkat } = req.query;

      let query = `
        SELECT 
          e.id, 
          CONCAT('Ujian ', s.nama_mapel) AS judul,
          e.tanggal_ujian AS tanggal, 
          e.durasi,
          e.kelas_peserta, 
          e.exam_type_id,
          et.nama_ujian AS tipe_ujian,
          ay.id AS academic_year_id,
          CONCAT(ay.tahun_pelajaran, ' - ', ay.semester) AS tahun_ajaran,
          s.nama_mapel AS mapel,
          COALESCE(u.nama_lengkap, 'Admin') AS guru, 
          (SELECT COUNT(*) FROM student_exams WHERE exam_id = e.id) AS total_peserta,
          (SELECT COUNT(*) FROM student_exams WHERE exam_id = e.id AND status = 'Selesai') AS selesai,
          (
            SELECT COUNT(*) 
            FROM questions q 
            WHERE q.exam_id = e.id AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
          ) AS jumlah_soal_essay,
          (
            SELECT COUNT(DISTINCT se2.id)
            FROM student_exams se2
            JOIN student_answers sa2 ON sa2.student_exam_id = se2.id
            JOIN questions q2 ON sa2.question_id = q2.id
            WHERE se2.exam_id = e.id
              AND se2.status = 'Selesai'
              AND UPPER(q2.tipe_soal) IN ('ESSAY', 'URAIAN')
              AND sa2.is_correct IS NULL
          ) AS belum_dikoreksi_essay
        FROM exams e
        JOIN subjects s ON e.subject_id = s.id
        LEFT JOIN users_staff u ON e.guru_id = u.id 
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
        WHERE 1=1
      `;

      const queryParams = [];

      if (role !== 'admin' && role !== 'kepala_sekolah' && userId) {
        query += ` AND e.guru_id = ?`;
        queryParams.push(userId);
      }

      if (academic_year_id && academic_year_id !== 'ALL') {
        query += ` AND e.academic_year_id = ?`;
        queryParams.push(academic_year_id);
      }

      if (exam_type_id && exam_type_id !== 'ALL') {
        query += ` AND e.exam_type_id = ?`;
        queryParams.push(exam_type_id);
      } else if (tipe_ujian && tipe_ujian !== 'ALL') {
        query += ` AND (et.nama_ujian = ? OR et.nama_ujian LIKE CONCAT('%', ?, '%'))`;
        queryParams.push(tipe_ujian, tipe_ujian);
      }

      query += ` ORDER BY e.tanggal_ujian DESC, e.id DESC`;

      const [rows] = await db.query(query, queryParams);

      const [allClasses] = await db.query(
        `SELECT id, nama_kelas, tingkat FROM classes ORDER BY tingkat ASC, nama_kelas ASC`
      );
      const classMap = new Map();
      allClasses.forEach((c) => {
        classMap.set(String(c.id), c);
      });

      let enrichedRows = rows.map((row) => {
        const classIds = parseKelasPeserta(row.kelas_peserta);
        const daftar_kelas = classIds
          .map((cid) => classMap.get(String(cid)))
          .filter(Boolean)
          .map((c) => ({
            id: Number(c.id),
            nama_kelas: c.nama_kelas,
            tingkat: String(c.tingkat)
          }));

        const daftar_tingkat = [...new Set(daftar_kelas.map((c) => String(c.tingkat)))].sort();
        const kelas_label = daftar_kelas.map((c) => c.nama_kelas).join(', ');
        const jumlahSoalEssay = Number(row.jumlah_soal_essay || 0);
        const belumDikoreksiEssay = Number(row.belum_dikoreksi_essay || 0);

        return {
          ...row,
          jumlah_soal_essay: jumlahSoalEssay,
          belum_dikoreksi_essay: belumDikoreksiEssay,
          has_essay: jumlahSoalEssay > 0,
          daftar_kelas,
          daftar_tingkat,
          kelas_label
        };
      });

      if (kelas_id && kelas_id !== 'ALL') {
        enrichedRows = enrichedRows.filter((r) =>
          r.daftar_kelas.some((c) => String(c.id) === String(kelas_id))
        );
      }

      if (tingkat && tingkat !== 'ALL') {
        enrichedRows = enrichedRows.filter((r) =>
          r.daftar_tingkat.includes(String(tingkat))
        );
      }

      res.json({ success: true, data: enrichedRows });
    } catch (error) {
      console.error('🔴 ERROR DB di getDaftarUjian:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mengambil daftar ujian. Cek terminal backend!',
        error: error.message
      });
    }
  },

  // 2. DETAIL HASIL PER KELAS (Selaras dengan HasilKelas.jsx & DaftarHasilUjian.jsx)
  getHasilKelas: async (req, res) => {
    const { exam_id } = req.params;

    try {
      const [examRows] = await db.query(
        `
        SELECT 
          e.id,
          CONCAT('Ujian ', sub.nama_mapel) AS judul,
          sub.nama_mapel AS mapel,
          COALESCE(u.nama_lengkap, 'Admin') AS guru,
          COALESCE(et.nama_ujian, '-') AS tipe_ujian,
          CONCAT(ay.tahun_pelajaran, ' - Semester ', ay.semester) AS tahun_ajaran,
          e.tanggal_ujian AS tanggal,
          e.durasi,
          (
            SELECT COUNT(*) 
            FROM questions q 
            WHERE q.exam_id = e.id AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
          ) AS jumlah_soal_essay
        FROM exams e
        LEFT JOIN subjects sub ON e.subject_id = sub.id
        LEFT JOIN users_staff u ON e.guru_id = u.id
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
        WHERE e.id = ?
        `,
        [exam_id]
      );

      if (examRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Data ujian tidak ditemukan.' });
      }

      const jumlahSoalEssay = Number(examRows[0].jumlah_soal_essay || 0);
      const ujianInfo = {
        ...examRows[0],
        jumlah_soal_essay: jumlahSoalEssay,
        has_essay: jumlahSoalEssay > 0
      };

      const [hasilRows] = await db.query(
        `
        SELECT 
          s.nis,
          s.id AS siswa_id,
          s.nama,
          c.nama_kelas AS kelas,
          c.tingkat AS grade_level,
          se.id AS student_exam_id,
          se.nilai_akhir,
          se.waktu_mulai_pengerjaan,
          se.waktu_selesai_pengerjaan,
          COALESCE(ks.kkm_value, 75) AS kkm,
          (
            SELECT COUNT(*) 
            FROM student_answers sa 
            JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = se.id 
              AND UPPER(q.tipe_soal) NOT IN ('ESSAY', 'URAIAN')
              AND sa.is_correct = 1
          ) AS jumlah_benar,
          (
            SELECT COUNT(*) 
            FROM student_answers sa 
            JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = se.id 
              AND UPPER(q.tipe_soal) NOT IN ('ESSAY', 'URAIAN')
              AND (sa.is_correct = 0 OR sa.is_correct IS NULL)
          ) AS jumlah_salah,
          (
            SELECT COUNT(*) 
            FROM student_answers sa 
            JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = se.id 
              AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
          ) AS essay_total,
          (
            SELECT COUNT(*) 
            FROM student_answers sa 
            JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = se.id 
              AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
              AND sa.is_correct IS NULL
          ) AS essay_belum_koreksi,
          (
            SELECT COALESCE(SUM(sa.score), 0)
            FROM student_answers sa 
            JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = se.id 
              AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
          ) AS essay_skor,
          (
            SELECT COALESCE(SUM(q.bobot), 0)
            FROM student_answers sa 
            JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = se.id 
              AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
          ) AS essay_bobot_maks,
          CASE 
            WHEN se.nilai_akhir >= COALESCE(ks.kkm_value, 75) THEN 'Lulus'
            ELSE 'Remedial'
          END AS status
        FROM student_exams se
        JOIN exams ex ON se.exam_id = ex.id
        JOIN users_siswa s ON se.siswa_id = s.id
        LEFT JOIN classes c ON s.class_id = c.id
        LEFT JOIN kkm_settings ks ON ks.grade_level = c.tingkat AND ks.academic_year_id = ex.academic_year_id
        WHERE se.exam_id = ? AND se.status = 'Selesai'
        ORDER BY se.nilai_akhir DESC, s.nama ASC
        `,
        [exam_id]
      );

      if (hasilRows.length === 0) {
        return res.json({
          success: true,
          data: {
            ujian: ujianInfo,
            statistik: {
              kkm_digunakan: 75,
              mapel: ujianInfo.mapel || '-',
              jumlah_soal_essay: jumlahSoalEssay,
              has_essay: jumlahSoalEssay > 0,
              perlu_koreksi_essay: 0,
              sudah_koreksi_essay: 0,
              rata_rata: 0,
              tertinggi: 0,
              terendah: 0,
              lulus: 0,
              remedial: 0,
              total_siswa: 0,
              total_selesai: 0,
              persentase_lulus: 0
            },
            siswa: []
          }
        });
      }

      const KKM = Number(hasilRows[0].kkm) || 75;
      const totalSiswa = hasilRows.length;
      const lulusCount = hasilRows.filter((h) => h.status === 'Lulus').length;
      const remedialCount = totalSiswa - lulusCount;

      const scores = hasilRows.map((h) => Number(h.nilai_akhir) || 0);
      const totalNilai = scores.reduce((sum, val) => sum + val, 0);
      const rataRata = Number((totalNilai / totalSiswa).toFixed(2));
      const tertinggi = Math.max(...scores);
      const terendah = Math.min(...scores);

      const hasilWithRank = hasilRows.map((item, index) => {
        const essayTotal = Number(item.essay_total || 0);
        const essayBelumKoreksi = Number(item.essay_belum_koreksi || 0);
        return {
          ...item,
          kelas: item.kelas || '-',
          essay_total: essayTotal,
          essay_belum_koreksi: essayBelumKoreksi,
          essay_skor: Number(item.essay_skor || 0),
          essay_bobot_maks: Number(item.essay_bobot_maks || 0),
          perlu_koreksi_essay: essayBelumKoreksi > 0,
          durasi_pengerjaan: formatDurasiPengerjaan(
            item.waktu_mulai_pengerjaan,
            item.waktu_selesai_pengerjaan
          ),
          rank: index + 1
        };
      });

      const perluKoreksiCount = hasilWithRank.filter((s) => s.perlu_koreksi_essay).length;
      const sudahKoreksiCount = hasilWithRank.filter(
        (s) => s.essay_total > 0 && !s.perlu_koreksi_essay
      ).length;

      res.json({
        success: true,
        data: {
          ujian: ujianInfo,
          statistik: {
            kkm_digunakan: KKM,
            mapel: ujianInfo.mapel || '-',
            kelas_terdeteksi: hasilRows[0].grade_level,
            jumlah_soal_essay: jumlahSoalEssay,
            has_essay: jumlahSoalEssay > 0,
            perlu_koreksi_essay: perluKoreksiCount,
            sudah_koreksi_essay: sudahKoreksiCount,
            total_siswa: totalSiswa,
            total_selesai: totalSiswa,
            rata_rata: rataRata,
            tertinggi,
            terendah,
            lulus: lulusCount,
            remedial: remedialCount,
            persentase_lulus: totalSiswa > 0 ? Math.round((lulusCount / totalSiswa) * 100) : 0
          },
          siswa: hasilWithRank
        }
      });
    } catch (error) {
      console.error('🔴 ERROR DETAIL di getHasilKelas:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mengambil data hasil ujian',
        error: error.message
      });
    }
  },

  // 3. DETAIL JAWABAN SISWA (Mendukung PG, BS, MJ & ESSAY beserta rubrik & skor)
  getDetailSiswaUjian: async (req, res) => {
    const { student_exam_id } = req.params;

    try {
      const [headerRows] = await db.query(
        `
        SELECT 
          se.id AS student_exam_id,
          se.exam_id,
          se.nilai_akhir,
          se.waktu_mulai_pengerjaan AS waktu_mulai,
          se.waktu_selesai_pengerjaan AS waktu_selesai,
          s.nis,
          s.nama AS nama_siswa,
          c.nama_kelas AS kelas,
          c.tingkat,
          sub.nama_mapel AS mapel,
          CONCAT('Ujian ', sub.nama_mapel) AS judul,
          COALESCE(u.nama_lengkap, 'Admin') AS guru,
          COALESCE(et.nama_ujian, 'Ujian CBT') AS tipe_ujian,
          CONCAT(ay.tahun_pelajaran, ' - Semester ', ay.semester) AS tahun_ajaran,
          COALESCE(ks.kkm_value, 75) AS kkm
        FROM student_exams se
        JOIN exams ex ON se.exam_id = ex.id
        JOIN users_siswa s ON se.siswa_id = s.id
        LEFT JOIN classes c ON s.class_id = c.id
        LEFT JOIN subjects sub ON ex.subject_id = sub.id
        LEFT JOIN users_staff u ON ex.guru_id = u.id
        LEFT JOIN exam_types et ON ex.exam_type_id = et.id
        LEFT JOIN academic_years ay ON ex.academic_year_id = ay.id
        LEFT JOIN kkm_settings ks ON ks.grade_level = c.tingkat AND ks.academic_year_id = ex.academic_year_id
        WHERE se.id = ?
        `,
        [student_exam_id]
      );

      if (headerRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Data detail siswa tidak ditemukan' });
      }

      const header = headerRows[0];

      const [jawabanRows] = await db.query(
        `
        SELECT 
          sa.id,
          sa.question_id,
          sa.nomor_urut,
          sa.opsi_id,
          sa.jawaban_matching,
          sa.is_correct,
          sa.score,
          q.tipe_soal,
          q.teks_soal AS pertanyaan,
          q.bobot,
          qo_selected.teks_opsi AS selected_opsi_text
        FROM student_answers sa
        JOIN questions q ON sa.question_id = q.id
        LEFT JOIN question_options qo_selected ON sa.opsi_id = qo_selected.id
        WHERE sa.student_exam_id = ?
        ORDER BY sa.nomor_urut ASC, sa.id ASC
        `,
        [student_exam_id]
      );

      const questionIds = [...new Set(jawabanRows.map((j) => j.question_id))];
      const correctOptionsMap = new Map();
      const matchingsMap = new Map();
      const essaysMap = new Map();

      if (questionIds.length > 0) {
        const placeholders = questionIds.map(() => '?').join(',');

        // Kunci jawaban PG & BS
        const [correctOptions] = await db.query(
          `
          SELECT question_id, teks_opsi
          FROM question_options
          WHERE question_id IN (${placeholders}) AND is_correct = 1
          ORDER BY id ASC
          `,
          questionIds
        );

        correctOptions.forEach((opt) => {
          const existing = correctOptionsMap.get(opt.question_id) || [];
          existing.push(opt.teks_opsi || 'Opsi Benar');
          correctOptionsMap.set(opt.question_id, existing);
        });

        // Pasangan kunci jawaban Menjodohkan (MJ)
        const [matchingRows] = await db.query(
          `
          SELECT id, question_id, kunci_kiri, kunci_kanan
          FROM question_matchings
          WHERE question_id IN (${placeholders})
          ORDER BY id ASC
          `,
          questionIds
        );

        matchingRows.forEach((m) => {
          const existing = matchingsMap.get(m.question_id) || [];
          existing.push({ id: m.id, kiri: m.kunci_kiri, kanan: m.kunci_kanan });
          matchingsMap.set(m.question_id, existing);
        });

        // Referensi kunci, kata kunci, rubrik & gambar kunci untuk ESSAY
        const [essayRows] = await db.query(
          `
          SELECT question_id, kunci_jawaban, kata_kunci, rubrik_penilaian, gambar_kunci
          FROM question_essays
          WHERE question_id IN (${placeholders})
          `,
          questionIds
        );

        essayRows.forEach((es) => {
          essaysMap.set(es.question_id, es);
        });
      }

      const formattedJawaban = jawabanRows.map((row, idx) => {
        const tipe = String(row.tipe_soal || 'PG').toUpperCase();
        const bobot = Number(row.bobot || 1);
        const score = Number(row.score || 0);
        let studentAnswerText = 'Tidak Dijawab';
        let kunciJawabanText = '-';
        let essayDetail = null;

        if (isEssayType(tipe)) {
          const esMeta = essaysMap.get(row.question_id) || {};
          const rawAns = row.jawaban_matching ? String(row.jawaban_matching).trim() : '';
          studentAnswerText = rawAns || 'Tidak Dijawab';
          kunciJawabanText = esMeta.kunci_jawaban || '-';
          essayDetail = {
            kunci_jawaban: esMeta.kunci_jawaban || '',
            kata_kunci: esMeta.kata_kunci || '',
            rubrik_penilaian: esMeta.rubrik_penilaian || '',
            gambar_kunci: esMeta.gambar_kunci || ''
          };
        } else if (tipe === 'MJ') {
          const pairs = matchingsMap.get(row.question_id) || [];
          studentAnswerText = formatJawabanMatching(row.jawaban_matching, pairs);
          kunciJawabanText =
            pairs.length > 0
              ? pairs.map((p) => `${p.kiri} → ${p.kanan}`).join('; ')
              : '-';
        } else {
          studentAnswerText = row.opsi_id
            ? row.selected_opsi_text || `Opsi #${row.opsi_id}`
            : 'Tidak Dijawab';
          const kunciList = correctOptionsMap.get(row.question_id) || [];
          kunciJawabanText = kunciList.length > 0 ? kunciList.join(', ') : '-';
        }

        const isCorrectVal = isEssayType(tipe)
          ? row.is_correct === null || row.is_correct === undefined
            ? null
            : Number(row.is_correct)
          : Number(row.is_correct) === 1
            ? 1
            : 0;

        return {
          id: row.id,
          question_id: row.question_id,
          nomor: row.nomor_urut || idx + 1,
          tipe_soal: tipe,
          pertanyaan: row.pertanyaan || '-',
          student_answer: studentAnswerText,
          kunci_jawaban: kunciJawabanText,
          essay_detail: essayDetail,
          score,
          bobot,
          is_correct: isCorrectVal
        };
      });

      const objektifList = formattedJawaban.filter((j) => !isEssayType(j.tipe_soal));
      const essayList = formattedJawaban.filter((j) => isEssayType(j.tipe_soal));

      const totalSoal = formattedJawaban.length;
      const totalObjektif = objektifList.length;
      const totalEssay = essayList.length;
      const essayBelumDikoreksi = essayList.filter((j) => j.is_correct === null).length;
      const totalBenar = objektifList.filter((j) => j.is_correct === 1).length;
      const totalSalah = Math.max(0, totalObjektif - totalBenar);
      const skorEssay = Number(
        essayList.reduce((acc, j) => acc + Number(j.score || 0), 0).toFixed(2)
      );
      const bobotEssay = Number(
        essayList.reduce((acc, j) => acc + Number(j.bobot || 0), 0).toFixed(2)
      );

      res.json({
        success: true,
        data: {
          ...header,
          kkm: Number(header.kkm) || 75,
          nilai_akhir: Number(header.nilai_akhir || 0),
          total_soal: totalSoal,
          total_objektif: totalObjektif,
          total_essay: totalEssay,
          essay_belum_dikoreksi: essayBelumDikoreksi,
          total_benar: totalBenar,
          total_salah: totalSalah,
          skor_essay: skorEssay,
          bobot_essay: bobotEssay,
          jawaban: formattedJawaban
        }
      });
    } catch (error) {
      console.error('🔴 ERROR di getDetailSiswaUjian:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mengambil detail jawaban siswa',
        error: error.message
      });
    }
  },

  // 4. AMBIL LEMBAR KOREKSI ESSAY PER MAPEL (1 Halaman Fokus untuk Guru)
  getKoreksiEssayByExam: async (req, res) => {
    const { exam_id } = req.params;
    const role = req.user?.role || 'admin';
    const userId = req.user?.id || req.user?.userId;

    try {
      let examQuery = `
        SELECT 
          e.id,
          CONCAT('Ujian ', sub.nama_mapel) AS judul,
          sub.nama_mapel AS mapel,
          COALESCE(u.nama_lengkap, 'Admin') AS guru,
          COALESCE(et.nama_ujian, '-') AS tipe_ujian,
          CONCAT(ay.tahun_pelajaran, ' - Semester ', ay.semester) AS tahun_ajaran,
          e.tanggal_ujian AS tanggal,
          e.durasi
        FROM exams e
        LEFT JOIN subjects sub ON e.subject_id = sub.id
        LEFT JOIN users_staff u ON e.guru_id = u.id
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
        WHERE e.id = ?
      `;
      const examParams = [exam_id];

      if (role !== 'admin' && role !== 'kepala_sekolah' && userId) {
        examQuery += ` AND e.guru_id = ?`;
        examParams.push(userId);
      }

      const [examRows] = await db.query(examQuery, examParams);

      if (examRows.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'Paket ujian tidak ditemukan atau Anda tidak memiliki akses.'
        });
      }

      const ujianInfo = examRows[0];

      // Ambil seluruh soal bertipe ESSAY pada ujian ini beserta referensi kunci & rubrik
      const [essayQuestionRows] = await db.query(
        `
        SELECT 
          q.id AS question_id,
          q.teks_soal,
          q.bobot,
          qe.kunci_jawaban,
          qe.kata_kunci,
          qe.rubrik_penilaian,
          qe.gambar_kunci
        FROM questions q
        LEFT JOIN question_essays qe ON qe.question_id = q.id
        WHERE q.exam_id = ? AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
        ORDER BY q.id ASC
        `,
        [exam_id]
      );

      const soalEssayList = essayQuestionRows.map((q, idx) => ({
        question_id: q.question_id,
        urutan_essay: idx + 1,
        teks_soal: q.teks_soal || '-',
        bobot: Number(q.bobot || 1),
        kunci_jawaban: q.kunci_jawaban || '',
        kata_kunci: q.kata_kunci || '',
        rubrik_penilaian: q.rubrik_penilaian || '',
        gambar_kunci: q.gambar_kunci || ''
      }));

      // Ambil seluruh siswa yang sudah menyelesaikan ujian ini
      const [studentRows] = await db.query(
        `
        SELECT 
          se.id AS student_exam_id,
          se.siswa_id,
          se.nilai_akhir,
          se.waktu_selesai_pengerjaan,
          s.nis,
          s.nama,
          c.nama_kelas AS kelas,
          COALESCE(ks.kkm_value, 75) AS kkm
        FROM student_exams se
        JOIN exams ex ON se.exam_id = ex.id
        JOIN users_siswa s ON se.siswa_id = s.id
        LEFT JOIN classes c ON s.class_id = c.id
        LEFT JOIN kkm_settings ks ON ks.grade_level = c.tingkat AND ks.academic_year_id = ex.academic_year_id
        WHERE se.exam_id = ? AND se.status = 'Selesai'
        ORDER BY c.nama_kelas ASC, s.nama ASC
        `,
        [exam_id]
      );

      if (studentRows.length === 0) {
        return res.json({
          success: true,
          data: {
            ujian: ujianInfo,
            soal_essay: soalEssayList,
            siswa: [],
            statistik: {
              total_siswa: 0,
              total_soal_essay: soalEssayList.length,
              sudah_dikoreksi: 0,
              belum_dikoreksi: 0,
              kelas_list: []
            }
          }
        });
      }

      const seIds = studentRows.map((s) => s.student_exam_id);
      const sePlaceholders = seIds.map(() => '?').join(',');

      // Ambil semua jawaban siswa (objektif + esai) untuk kalkulasi skor objektif & total bobot
      const [allAnswers] = await db.query(
        `
        SELECT 
          sa.id AS answer_id,
          sa.student_exam_id,
          sa.question_id,
          sa.nomor_urut,
          sa.jawaban_matching,
          sa.score,
          sa.is_correct,
          q.tipe_soal,
          q.bobot
        FROM student_answers sa
        JOIN questions q ON sa.question_id = q.id
        WHERE sa.student_exam_id IN (${sePlaceholders})
        ORDER BY sa.nomor_urut ASC, sa.id ASC
        `,
        seIds
      );

      const answersByStudentExam = new Map();
      allAnswers.forEach((ans) => {
        const list = answersByStudentExam.get(ans.student_exam_id) || [];
        list.push(ans);
        answersByStudentExam.set(ans.student_exam_id, list);
      });

      const formattedStudents = studentRows.map((st) => {
        const ansList = answersByStudentExam.get(st.student_exam_id) || [];
        let skorObjektif = 0;
        let bobotObjektif = 0;
        let skorEssay = 0;
        let bobotEssay = 0;
        let totalBobot = 0;

        const essayAnsMap = new Map();

        ansList.forEach((a) => {
          const bobot = Number(a.bobot || 1);
          const score = Number(a.score || 0);
          totalBobot += bobot;

          if (isEssayType(a.tipe_soal)) {
            skorEssay += score;
            bobotEssay += bobot;
            essayAnsMap.set(a.question_id, a);
          } else {
            skorObjektif += score;
            bobotObjektif += bobot;
          }
        });

        const jawabanEssay = soalEssayList.map((sq) => {
          const found = essayAnsMap.get(sq.question_id);
          if (!found) {
            return {
              answer_id: null,
              question_id: sq.question_id,
              urutan_essay: sq.urutan_essay,
              nomor_urut: sq.urutan_essay,
              jawaban_siswa: '',
              score: 0,
              bobot: sq.bobot,
              is_correct: null,
              is_graded: false
            };
          }

          const isGraded = found.is_correct !== null && found.is_correct !== undefined;
          return {
            answer_id: found.answer_id,
            question_id: found.question_id,
            urutan_essay: sq.urutan_essay,
            nomor_urut: found.nomor_urut || sq.urutan_essay,
            jawaban_siswa: found.jawaban_matching ? String(found.jawaban_matching) : '',
            score: Number(found.score || 0),
            bobot: Number(found.bobot || sq.bobot || 1),
            is_correct: isGraded ? Number(found.is_correct) : null,
            is_graded: isGraded
          };
        });

        const essayBelumDikoreksi = jawabanEssay.filter(
          (je) => je.answer_id !== null && !je.is_graded
        ).length;

        return {
          student_exam_id: st.student_exam_id,
          siswa_id: st.siswa_id,
          nis: st.nis || '-',
          nama: st.nama,
          kelas: st.kelas || '-',
          kkm: Number(st.kkm || 75),
          nilai_akhir: Number(st.nilai_akhir || 0),
          waktu_selesai: st.waktu_selesai_pengerjaan,
          skor_objektif: Number(skorObjektif.toFixed(2)),
          bobot_objektif: Number(bobotObjektif.toFixed(2)),
          skor_essay: Number(skorEssay.toFixed(2)),
          bobot_essay: Number(bobotEssay.toFixed(2)),
          total_bobot: Number(totalBobot.toFixed(2)),
          essay_belum_dikoreksi: essayBelumDikoreksi,
          is_fully_graded: essayBelumDikoreksi === 0,
          jawaban_essay: jawabanEssay
        };
      });

      const kelasList = [...new Set(formattedStudents.map((s) => s.kelas).filter(Boolean))].sort(
        (a, b) => String(a).localeCompare(String(b), 'id', { numeric: true })
      );

      const sudahDikoreksi = formattedStudents.filter((s) => s.is_fully_graded).length;
      const belumDikoreksi = formattedStudents.length - sudahDikoreksi;

      res.json({
        success: true,
        data: {
          ujian: ujianInfo,
          soal_essay: soalEssayList,
          siswa: formattedStudents,
          statistik: {
            total_siswa: formattedStudents.length,
            total_soal_essay: soalEssayList.length,
            sudah_dikoreksi: sudahDikoreksi,
            belum_dikoreksi: belumDikoreksi,
            kelas_list: kelasList
          }
        }
      });
    } catch (error) {
      console.error('🔴 ERROR di getKoreksiEssayByExam:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal memuat lembar koreksi esai.',
        error: error.message
      });
    }
  },

  // 5. SIMPAN SKOR KOREKSI ESSAY & HITUNG ULANG NILAI AKHIR SISWA
  simpanSkorEssay: async (req, res) => {
    const { exam_id } = req.params;
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Data skor koreksi esai tidak boleh kosong.'
      });
    }

    const connection = await db.getConnection();

    try {
      const answerIds = [
        ...new Set(
          items
            .map((it) => Number(it.answer_id))
            .filter((id) => Number.isInteger(id) && id > 0)
        )
      ];

      if (answerIds.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'ID jawaban siswa tidak valid.'
        });
      }

      const placeholders = answerIds.map(() => '?').join(',');
      const [validAnswerRows] = await connection.query(
        `
        SELECT 
          sa.id AS answer_id,
          sa.student_exam_id,
          q.bobot,
          q.tipe_soal
        FROM student_answers sa
        JOIN student_exams se ON sa.student_exam_id = se.id
        JOIN questions q ON sa.question_id = q.id
        WHERE se.exam_id = ?
          AND sa.id IN (${placeholders})
          AND UPPER(q.tipe_soal) IN ('ESSAY', 'URAIAN')
        `,
        [exam_id, ...answerIds]
      );

      const answerMetaMap = new Map();
      validAnswerRows.forEach((row) => {
        answerMetaMap.set(Number(row.answer_id), {
          student_exam_id: Number(row.student_exam_id),
          bobot: Number(row.bobot || 1)
        });
      });

      if (answerMetaMap.size === 0) {
        return res.status(404).json({
          success: false,
          message: 'Tidak ditemukan butir jawaban esai yang sesuai pada ujian ini.'
        });
      }

      await connection.beginTransaction();

      const affectedStudentExamIds = new Set();

      for (const item of items) {
        const answerId = Number(item.answer_id);
        const meta = answerMetaMap.get(answerId);
        if (!meta) continue;

        const maxBobot = meta.bobot;
        const rawScore = Number(item.score);
        const clampedScore = Number.isNaN(rawScore)
          ? 0
          : Number(Math.min(maxBobot, Math.max(0, rawScore)).toFixed(2));

        // 1 = Skor Penuh, 2 = Skor Parsial, 0 = Skor 0 (Sudah Dikoreksi)
        let isCorrectFlag = 0;
        if (clampedScore >= maxBobot && maxBobot > 0) {
          isCorrectFlag = 1;
        } else if (clampedScore > 0) {
          isCorrectFlag = 2;
        }

        await connection.query(
          `UPDATE student_answers SET score = ?, is_correct = ? WHERE id = ?`,
          [clampedScore, isCorrectFlag, answerId]
        );

        affectedStudentExamIds.add(meta.student_exam_id);
      }

      const updatedScores = {};

      for (const seId of affectedStudentExamIds) {
        const [sumRows] = await connection.query(
          `
          SELECT 
            COALESCE(SUM(sa.score), 0) AS total_skor,
            COALESCE(SUM(q.bobot), 0) AS total_bobot
          FROM student_answers sa
          JOIN questions q ON sa.question_id = q.id
          WHERE sa.student_exam_id = ?
          `,
          [seId]
        );

        const totalSkor = Number(sumRows[0]?.total_skor || 0);
        const totalBobot = Number(sumRows[0]?.total_bobot || 0);
        const nilaiAkhir =
          totalBobot > 0 ? Number(((totalSkor / totalBobot) * 100).toFixed(2)) : 0;

        await connection.query(
          `UPDATE student_exams SET nilai_akhir = ? WHERE id = ?`,
          [nilaiAkhir, seId]
        );

        updatedScores[seId] = nilaiAkhir;
      }

      await connection.commit();

      return res.json({
        success: true,
        message: `Berhasil menyimpan skor koreksi esai untuk ${affectedStudentExamIds.size} siswa.`,
        data: {
          updated_scores: updatedScores
        }
      });
    } catch (error) {
      if (connection && connection.rollback) await connection.rollback();
      console.error('🔴 ERROR di simpanSkorEssay:', error);
      return res.status(500).json({
        success: false,
        message: 'Terjadi kesalahan saat menyimpan skor koreksi esai.',
        error: error.message
      });
    } finally {
      if (connection) connection.release();
    }
  },

  // 6. RESET UJIAN SISWA
  resetUjianSiswa: async (req, res) => {
    const { student_exam_id } = req.params;

    try {
      await db.query(`DELETE FROM student_answers WHERE student_exam_id = ?`, [student_exam_id]);
      await db.query(`DELETE FROM student_exams WHERE id = ?`, [student_exam_id]);

      res.json({ success: true, message: 'Ujian siswa berhasil direset. Siswa bisa ujian kembali!' });
    } catch (error) {
      console.error('🔴 ERROR di resetUjianSiswa:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mereset ujian siswa',
        error: error.message
      });
    }
  },

  // 7. MONITORING KEHADIRAN PESERTA UJIAN (SUDAH SELESAI, BELUM SUBMIT, BELUM UJIAN)
  getKehadiranUjian: async (req, res) => {
    const { exam_id } = req.params;
    const role = req.user?.role || 'admin';
    const userId = req.user?.id || req.user?.userId;

    try {
      let examQuery = `
        SELECT e.id, e.kelas_peserta, e.guru_id, e.tanggal_ujian, e.waktu_mulai, e.waktu_selesai,
               s.nama_mapel, et.nama_ujian AS jenis_ujian,
               COALESCE(u.nama_lengkap, '-') AS guru,
               CONCAT(ay.tahun_pelajaran, ' - ', ay.semester) AS tahun_ajaran
        FROM exams e
        JOIN subjects s ON e.subject_id = s.id
        LEFT JOIN users_staff u ON e.guru_id = u.id
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
        WHERE e.id = ?
      `;
      const examParams = [exam_id];

      if (role !== 'admin' && role !== 'kepala_sekolah' && userId) {
        examQuery += ` AND e.guru_id = ?`;
        examParams.push(userId);
      }

      const [examRows] = await db.query(examQuery, examParams);

      if (examRows.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'Jadwal ujian tidak ditemukan atau Anda tidak memiliki akses ke kelas ini.'
        });
      }

      const exam = examRows[0];
      const kelasPesertaJson =
        typeof exam.kelas_peserta === 'string'
          ? exam.kelas_peserta
          : JSON.stringify(exam.kelas_peserta || []);

      const [pesertaRows] = await db.query(
        `
        SELECT 
          s.id AS siswa_id,
          s.nis,
          s.no_peserta,
          s.nama,
          c.nama_kelas AS kelas,
          se.id AS student_exam_id,
          se.status AS raw_status,
          se.waktu_mulai_pengerjaan,
          se.waktu_selesai_pengerjaan,
          se.nilai_akhir,
          CASE 
            WHEN se.status = 'Selesai' THEN 'Sudah Selesai'
            WHEN se.id IS NOT NULL THEN 'Belum Submit'
            ELSE 'Belum Ikut Ujian'
          END AS status_kehadiran,
          CASE 
            WHEN se.status = 'Selesai' THEN 'Selesai'
            WHEN se.status = 'Terkunci' THEN 'Terkunci (Pelanggaran)'
            WHEN se.status = 'Mengerjakan' THEN 'Sedang Mengerjakan'
            WHEN se.status = 'Login' THEN 'Standby di Arena'
            ELSE 'Belum Masuk Ujian'
          END AS keterangan_detail
        FROM users_siswa s
        JOIN classes c ON s.class_id = c.id
        LEFT JOIN student_exams se ON se.siswa_id = s.id AND se.exam_id = ?
        WHERE s.status = 'Aktif' 
          AND JSON_CONTAINS(?, CAST(s.class_id AS CHAR))
        ORDER BY c.nama_kelas ASC, s.nama ASC
        `,
        [exam_id, kelasPesertaJson]
      );

      const totalPeserta = pesertaRows.length;
      const sudahSelesai = pesertaRows.filter((p) => p.status_kehadiran === 'Sudah Selesai').length;
      const belumSubmit = pesertaRows.filter((p) => p.status_kehadiran === 'Belum Submit').length;
      const belumIkut = pesertaRows.filter((p) => p.status_kehadiran === 'Belum Ikut Ujian').length;

      res.json({
        success: true,
        data: {
          info_ujian: {
            id: exam.id,
            mapel: exam.nama_mapel,
            guru: exam.guru,
            jenis_ujian: exam.jenis_ujian,
            tahun_ajaran: exam.tahun_ajaran,
            tanggal: exam.tanggal_ujian
          },
          statistik: {
            total_peserta: totalPeserta,
            sudah_selesai: sudahSelesai,
            belum_submit: belumSubmit,
            belum_ikut: belumIkut
          },
          peserta: pesertaRows
        }
      });
    } catch (error) {
      console.error('🔴 ERROR di getKehadiranUjian:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal memuat data kehadiran ujian',
        error: error.message
      });
    }
  },

  // 8. REKAP MATRIKS GLOBAL LINTAS MAPEL (MODEL REKAP PSAS UNTUK PANITIA & REMEDIAL)
  getRekapMatriksGlobal: async (req, res) => {
    const { academic_year_id, exam_type_id, tipe_ujian, class_id } = req.query;
    const role = req.user?.role || 'admin';
    const userId = req.user?.id || req.user?.userId;

    try {
      let examQuery = `
        SELECT e.id, e.subject_id, e.kelas_peserta, e.guru_id,
               s.nama_mapel, et.nama_ujian AS tipe_ujian
        FROM exams e
        JOIN subjects s ON e.subject_id = s.id
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        WHERE 1=1
      `;
      const examParams = [];

      if (academic_year_id && academic_year_id !== 'ALL') {
        examQuery += ` AND e.academic_year_id = ?`;
        examParams.push(academic_year_id);
      }
      if (exam_type_id && exam_type_id !== 'ALL') {
        examQuery += ` AND e.exam_type_id = ?`;
        examParams.push(exam_type_id);
      } else if (tipe_ujian && tipe_ujian !== 'ALL') {
        examQuery += ` AND (et.nama_ujian = ? OR et.nama_ujian LIKE CONCAT('%', ?, '%'))`;
        examParams.push(tipe_ujian, tipe_ujian);
      }
      if (role !== 'admin' && role !== 'kepala_sekolah' && userId) {
        examQuery += ` AND e.guru_id = ?`;
        examParams.push(userId);
      }

      examQuery += ` ORDER BY s.id ASC`;
      const [exams] = await db.query(examQuery, examParams);

      if (exams.length === 0) {
        return res.json({
          success: true,
          data: { mapel_list: [], siswa_list: [] }
        });
      }

      const mapelMap = new Map();
      exams.forEach((ex) => {
        if (!mapelMap.has(ex.subject_id)) {
          mapelMap.set(ex.subject_id, {
            subject_id: ex.subject_id,
            nama_mapel: ex.nama_mapel
          });
        }
      });
      const mapelList = Array.from(mapelMap.values());

      let siswaQuery = `
        SELECT s.id AS siswa_id, s.nis, s.no_peserta, s.nama, 
               s.class_id, c.nama_kelas AS kelas, c.tingkat
        FROM users_siswa s
        JOIN classes c ON s.class_id = c.id
        WHERE s.status = 'Aktif'
      `;
      const siswaParams = [];

      if (class_id && class_id !== 'ALL') {
        siswaQuery += ` AND s.class_id = ?`;
        siswaParams.push(class_id);
      }

      siswaQuery += ` ORDER BY c.tingkat ASC, c.nama_kelas ASC, s.nama ASC`;
      const [siswaRows] = await db.query(siswaQuery, siswaParams);

      const [kkmRows] = await db.query(
        `SELECT grade_level, kkm_value FROM kkm_settings WHERE academic_year_id = ?`,
        [academic_year_id || 0]
      );
      const kkmMap = {};
      kkmRows.forEach((k) => {
        kkmMap[k.grade_level] = Number(k.kkm_value);
      });

      const examIds = exams.map((e) => e.id);
      const placeholders = examIds.map(() => '?').join(',');
      const [studentExamRows] = await db.query(
        `
        SELECT exam_id, siswa_id, status, nilai_akhir,
               waktu_mulai_pengerjaan, waktu_selesai_pengerjaan
        FROM student_exams
        WHERE exam_id IN (${placeholders})
        `,
        examIds
      );

      const seLookup = {};
      studentExamRows.forEach((se) => {
        seLookup[`${se.exam_id}_${se.siswa_id}`] = se;
      });

      const examsParsed = exams.map((ex) => ({
        ...ex,
        kelasIds: parseKelasPeserta(ex.kelas_peserta)
      }));

      let allowedClassIds = null;
      if (role !== 'admin' && role !== 'kepala_sekolah') {
        allowedClassIds = new Set();
        examsParsed.forEach((ex) => ex.kelasIds.forEach((cid) => allowedClassIds.add(cid)));
      }

      const siswaList = [];

      for (const siswa of siswaRows) {
        const classIdStr = String(siswa.class_id);
        if (allowedClassIds && !allowedClassIds.has(classIdStr)) {
          continue;
        }

        const kkmSiswa = kkmMap[siswa.tingkat] ?? 75;
        const nilaiMapel = {};
        let totalTuntas = 0;
        let totalRemedial = 0;
        let totalBelumSubmit = 0;
        let totalBelumUjian = 0;
        let totalTerjadwal = 0;

        for (const mapel of mapelList) {
          const matchingExam = examsParsed.find(
            (ex) => ex.subject_id === mapel.subject_id && ex.kelasIds.includes(classIdStr)
          );

          if (!matchingExam) {
            nilaiMapel[mapel.subject_id] = {
              status: 'TIDAK_ADA',
              nilai: null,
              label: '-',
              waktu_mulai: null,
              waktu_selesai: null
            };
            continue;
          }

          totalTerjadwal++;
          const se = seLookup[`${matchingExam.id}_${siswa.siswa_id}`];

          if (!se) {
            totalBelumUjian++;
            nilaiMapel[mapel.subject_id] = {
              status: 'BELUM_UJIAN',
              nilai: null,
              label: 'Belum Ujian',
              waktu_mulai: null,
              waktu_selesai: null
            };
          } else if (se.status !== 'Selesai') {
            totalBelumSubmit++;
            nilaiMapel[mapel.subject_id] = {
              status: 'BELUM_SUBMIT',
              nilai: null,
              label: se.status,
              waktu_mulai: se.waktu_mulai_pengerjaan,
              waktu_selesai: se.waktu_selesai_pengerjaan
            };
          } else {
            const skor = Number(se.nilai_akhir ?? 0);
            if (skor >= kkmSiswa) {
              totalTuntas++;
              nilaiMapel[mapel.subject_id] = {
                status: 'TUNTAS',
                nilai: skor,
                label: String(skor),
                waktu_mulai: se.waktu_mulai_pengerjaan,
                waktu_selesai: se.waktu_selesai_pengerjaan
              };
            } else {
              totalRemedial++;
              nilaiMapel[mapel.subject_id] = {
                status: 'REMEDIAL',
                nilai: skor,
                label: String(skor),
                waktu_mulai: se.waktu_mulai_pengerjaan,
                waktu_selesai: se.waktu_selesai_pengerjaan
              };
            }
          }
        }

        if (totalTerjadwal > 0) {
          siswaList.push({
            siswa_id: siswa.siswa_id,
            nis: siswa.nis,
            no_peserta: siswa.no_peserta,
            nama: siswa.nama,
            kelas: siswa.kelas,
            tingkat: siswa.tingkat,
            kkm: kkmSiswa,
            nilai_mapel: nilaiMapel,
            total_terjadwal: totalTerjadwal,
            total_tuntas: totalTuntas,
            total_remedial: totalRemedial,
            total_belum_submit: totalBelumSubmit,
            total_belum_ujian: totalBelumUjian,
            total_bermasalah: totalRemedial + totalBelumSubmit + totalBelumUjian
          });
        }
      }

      res.json({
        success: true,
        data: {
          mapel_list: mapelList,
          siswa_list: siswaList
        }
      });
    } catch (error) {
      console.error('🔴 ERROR di getRekapMatriksGlobal:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal memuat rekap matriks global',
        error: error.message
      });
    }
  }
};

module.exports = hasilController;