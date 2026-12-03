const db = require('../config/db');

const hasilController = {
    // 1. AMBIL DAFTAR UJIAN
    getDaftarUjian: async (req, res) => {
        try {
            const role = req.user?.role || 'admin'; 
            const userId = req.user?.id || req.user?.userId;
            
            let query = `
                SELECT 
                    e.id, 
                    CONCAT('Ujian ', s.nama_mapel) AS judul,
                    e.tanggal_ujian AS tanggal, 
                    e.durasi,
                    e.kelas_peserta, 
                    et.nama_ujian AS tipe_ujian,
                    ay.id AS academic_year_id,                                           -- ID tahun ajaran untuk value filter
                    CONCAT(ay.tahun_pelajaran, ' - ', ay.semester) AS tahun_ajaran,      -- Label tahun ajaran digabung (contoh: 2025/2026 - Ganjil)
                    s.nama_mapel AS mapel,
                    u.nama_lengkap AS guru, 
                    (SELECT COUNT(*) FROM student_exams WHERE exam_id = e.id) AS total_peserta,
                    (SELECT COUNT(*) FROM student_exams WHERE exam_id = e.id AND status = 'Selesai') AS selesai
                FROM exams e
                JOIN subjects s ON e.subject_id = s.id
                LEFT JOIN users_staff u ON e.guru_id = u.id 
                LEFT JOIN exam_types et ON e.exam_type_id = et.id
                LEFT JOIN academic_years ay ON e.academic_year_id = ay.id                -- Tambahan JOIN ke tabel academic_years
            `;

            const queryParams = [];

            // FILTER: Jika bukan admin, hanya tampilkan ujian milik guru ybs
            if (role !== 'admin' && userId) {
                query += ` WHERE e.guru_id = ?`; 
                queryParams.push(userId);
            }

            query += ` ORDER BY e.tanggal_ujian DESC`; 

            const [rows] = await db.query(query, queryParams);
            res.json({ success: true, data: rows });
        } catch (error) {
            console.error('🔴 ERROR DB di getDaftarUjian:', error);
            res.status(500).json({ success: false, message: 'Gagal mengambil daftar ujian. Cek terminal backend!' });
        }
    },

    // 2. DETAIL HASIL PER KELAS
    getHasilKelas: async (req, res) => {
        const { exam_id } = req.params;

        try {
            // ROMBAK TOTAL: Kita gabungkan query KKM dan Mapel langsung ke dalam satu query utama
            // persis seperti yang dilakukan di getDetailSiswaUjian agar akurat!
            const [hasilRows] = await db.query(`
                SELECT 
                    s.nis,
                    s.id AS siswa_id,
                    s.nama,
                    c.nama_kelas AS kelas,
                    se.id AS student_exam_id,
                    se.nilai_akhir,
                    sub.nama_mapel AS mapel,
                    c.tingkat AS grade_level,
                    COALESCE(ks.kkm_value, 75) AS kkm,
                    (SELECT COUNT(*) FROM student_answers sa WHERE sa.student_exam_id = se.id AND sa.is_correct = 1) AS jumlah_benar,
                    (SELECT COUNT(*) FROM student_answers sa WHERE sa.student_exam_id = se.id AND (sa.is_correct = 0 OR sa.is_correct IS NULL)) AS jumlah_salah,
                    CASE 
                        WHEN se.nilai_akhir >= COALESCE(ks.kkm_value, 75) THEN 'LULUS'
                        ELSE 'REMEDIAL'
                    END AS status
                FROM student_exams se
                JOIN exams ex ON se.exam_id = ex.id
                LEFT JOIN subjects sub ON ex.subject_id = sub.id
                JOIN users_siswa s ON se.siswa_id = s.id
                LEFT JOIN classes c ON s.class_id = c.id
                LEFT JOIN kkm_settings ks ON ks.grade_level = c.tingkat AND ks.academic_year_id = ex.academic_year_id
                WHERE se.exam_id = ? AND se.status = 'Selesai'
                ORDER BY se.nilai_akhir DESC
            `, [exam_id]);

            // Jika belum ada siswa yang selesai ujian
            if (hasilRows.length === 0) {
                return res.json({ 
                    success: true, 
                    data: { statistik: { kkm_digunakan: 75, mapel: '-', rata_rata: 0, lulus: 0, remedial: 0, total_siswa: 0 }, siswa: [] } 
                });
            }

            // Ambil KKM dan Mapel dari baris pertama sebagai representasi laporan
            const KKM = hasilRows[0].kkm;
            const mapel = hasilRows[0].mapel;

            // Kalkulasi Statistik untuk Summary
            const totalSiswa = hasilRows.length;
            const lulusCount = hasilRows.filter(h => h.status === 'LULUS').length;
            const remedialCount = totalSiswa - lulusCount;
            
            let rataRata = 0;
            const totalNilai = hasilRows.reduce((sum, current) => sum + (Number(current.nilai_akhir) || 0), 0);
            rataRata = (totalNilai / totalSiswa).toFixed(2);

            // Tambahkan Ranking Otomatis
            const hasilWithRank = hasilRows.map((item, index) => ({
                ...item,
                kelas: item.kelas || '-',
                rank: index + 1
            }));

            res.json({ 
                success: true, 
                data: {
                    statistik: {
                        kkm_digunakan: KKM,
                        mapel: mapel,
                        kelas_terdeteksi: hasilRows[0].grade_level,
                        total_siswa: totalSiswa,
                        rata_rata: rataRata,
                        lulus: lulusCount,
                        remedial: remedialCount,
                        persentase_lulus: totalSiswa > 0 ? Math.round((lulusCount / totalSiswa) * 100) : 0
                    },
                    siswa: hasilWithRank
                } 
            });

        } catch (error) {
            console.error('🔴 ERROR DETAIL di getHasilKelas:', error);
            res.status(500).json({ success: false, message: 'Gagal mengambil data hasil ujian', error: error.message });
        }
    },

    // 🚀 3. DETAIL JAWABAN SISWA (Sudah masuk ke dalam objek hasilController, dipisah pakai koma)
    getDetailSiswaUjian: async (req, res) => {
        const { student_exam_id } = req.params;

        try {
            // 1. Ambil data siswa dan kelasnya
            const [siswaRows] = await db.query(`
                SELECT 
                    s.nis,
                    s.nama,
                    c.nama_kelas,
                    c.tingkat
                FROM student_exams se
                JOIN users_siswa s ON se.siswa_id = s.id
                LEFT JOIN classes c ON s.class_id = c.id
                WHERE se.id = ?
            `, [student_exam_id]);

            if (siswaRows.length === 0) {
                return res.status(404).json({ success: false, message: 'Data detail siswa tidak ditemukan' });
            }

            // 2. Ambil data ringkasan ujian (Nilai akhir, KKM, Jumlah Benar/Salah)
            const [ujianRows] = await db.query(`
                SELECT 
                    sub.nama_mapel AS title,
                    sub.nama_mapel AS mapel,
                    se.nilai_akhir,
                    ks.kkm_value AS kkm,
                    (SELECT COUNT(*) FROM student_answers sa WHERE sa.student_exam_id = se.id AND sa.is_correct = 1) AS jumlah_benar,
                    (SELECT COUNT(*) FROM student_answers sa WHERE sa.student_exam_id = se.id AND (sa.is_correct = 0 OR sa.is_correct IS NULL)) AS jumlah_salah
                FROM student_exams se
                JOIN exams ex ON se.exam_id = ex.id
                LEFT JOIN subjects sub ON ex.subject_id = sub.id 
                JOIN users_siswa s ON se.siswa_id = s.id
                LEFT JOIN classes c ON s.class_id = c.id
                LEFT JOIN kkm_settings ks ON ks.grade_level = c.tingkat AND ks.academic_year_id = ex.academic_year_id
                WHERE se.id = ?
            `, [student_exam_id]);
            
            // Berikan nilai default 75 jika KKM di database tidak ditemukan/null
            if (ujianRows[0] && !ujianRows[0].kkm) {
                ujianRows[0].kkm = 75;
            }

            // 3. Ambil lembar jawaban siswa (untuk kotak-kotak nomor soal)
            const [jawabanRows] = await db.query(`
                SELECT 
                    question_id,
                    opsi_id AS student_answer,
                    is_correct
                FROM student_answers
                WHERE student_exam_id = ?
                ORDER BY nomor_urut ASC
            `, [student_exam_id]);

            // 4. Lempar data dalam format JSON yang match dengan frontend
            res.json({
                success: true,
                data: {
                    siswa: siswaRows[0],
                    ujian: ujianRows[0],
                    jawaban: jawabanRows
                }
            });

            

        } catch (error) {
            console.error('🔴 ERROR di getDetailSiswaUjian:', error);
            res.status(500).json({ success: false, message: 'Gagal mengambil detail jawaban siswa', error: error.message });
        }
    },

    // 🚀 4. RESET UJIAN SISWA
    resetUjianSiswa: async (req, res) => {
        const { student_exam_id } = req.params;
        
        try {
            // 1. Hapus semua coretan jawaban siswa di kertas buram (tabel student_answers)
            await db.query(`DELETE FROM student_answers WHERE student_exam_id = ?`, [student_exam_id]);
            
            // 2. Hapus lembar ujian utamanya (tabel student_exams)
            await db.query(`DELETE FROM student_exams WHERE id = ?`, [student_exam_id]);

            res.json({ success: true, message: 'Ujian siswa berhasil direset. Siswa bisa ujian kembali!' });
        } catch (error) {
            console.error('🔴 ERROR di resetUjianSiswa:', error);
            res.status(500).json({ success: false, message: 'Gagal mereset ujian siswa', error: error.message });
        }
    },

    // 5. MONITORING KEHADIRAN PESERTA UJIAN (SUDAH SELESAI, BELUM SUBMIT, BELUM UJIAN)
    getKehadiranUjian: async (req, res) => {
        const { exam_id } = req.params;
        const role = req.user?.role || 'admin';
        const userId = req.user?.id || req.user?.userId;

        try {
            // 1. Cek detail jadwal ujian & validasi hak akses guru
            let examQuery = `
                SELECT e.id, e.kelas_peserta, e.guru_id, e.tanggal_ujian, e.waktu_mulai, e.waktu_selesai,
                       s.nama_mapel, et.nama_ujian AS jenis_ujian,
                       CONCAT(ay.tahun_pelajaran, ' - ', ay.semester) AS tahun_ajaran
                FROM exams e
                JOIN subjects s ON e.subject_id = s.id
                LEFT JOIN exam_types et ON e.exam_type_id = et.id
                LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
                WHERE e.id = ?
            `;
            const examParams = [exam_id];

            if (role !== 'admin' && userId) {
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

            // 2. Tarik seluruh siswa aktif yang kelasnya terdaftar di JSON kelas_peserta ujian ini
            const [pesertaRows] = await db.query(`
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
            `, [exam_id, typeof exam.kelas_peserta === 'string' ? exam.kelas_peserta : JSON.stringify(exam.kelas_peserta)]);

            // 3. Hitung ringkasan statistik
            const totalPeserta = pesertaRows.length;
            const sudahSelesai = pesertaRows.filter(p => p.status_kehadiran === 'Sudah Selesai').length;
            const belumSubmit = pesertaRows.filter(p => p.status_kehadiran === 'Belum Submit').length;
            const belumIkut = pesertaRows.filter(p => p.status_kehadiran === 'Belum Ikut Ujian').length;

            res.json({
                success: true,
                data: {
                    info_ujian: {
                        id: exam.id,
                        mapel: exam.nama_mapel,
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
            res.status(500).json({ success: false, message: 'Gagal memuat data kehadiran ujian', error: error.message });
        }
    },

    // 6. REKAP MATRIKS GLOBAL LINTAS MAPEL (MODEL REKAP PSAS UNTUK PANITIA & REMEDIAL)
    getRekapMatriksGlobal: async (req, res) => {
        const { academic_year_id, tipe_ujian } = req.query;
        const role = req.user?.role || 'admin';
        const userId = req.user?.id || req.user?.userId;

        try {
            // 1. Ambil seluruh jadwal ujian sesuai Tahun Ajaran & Jenis Ujian (misal: PSAS)
            let examQuery = `
                SELECT e.id, e.subject_id, e.kelas_peserta, e.guru_id,
                       s.nama_mapel, et.nama_ujian AS tipe_ujian
                FROM exams e
                JOIN subjects s ON e.subject_id = s.id
                LEFT JOIN exam_types et ON e.exam_type_id = et.id
                WHERE 1=1
            `;
            const examParams = [];

            if (academic_year_id) {
                examQuery += ` AND e.academic_year_id = ?`;
                examParams.push(academic_year_id);
            }
            if (tipe_ujian) {
                examQuery += ` AND et.nama_ujian = ?`;
                examParams.push(tipe_ujian);
            }
            if (role !== 'admin' && userId) {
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

            // 2. Kumpulkan daftar Mapel unik yang diujikan pada periode ini
            const mapelMap = new Map();
            exams.forEach(ex => {
                if (!mapelMap.has(ex.subject_id)) {
                    mapelMap.set(ex.subject_id, {
                        subject_id: ex.subject_id,
                        nama_mapel: ex.nama_mapel
                    });
                }
            });
            const mapelList = Array.from(mapelMap.values());

            // 3. Ambil daftar siswa aktif beserta kelasnya
            const [siswaRows] = await db.query(`
                SELECT s.id AS siswa_id, s.nis, s.no_peserta, s.nama, 
                       s.class_id, c.nama_kelas AS kelas, c.tingkat
                FROM users_siswa s
                JOIN classes c ON s.class_id = c.id
                WHERE s.status = 'Aktif'
                ORDER BY c.tingkat ASC, c.nama_kelas ASC, s.nama ASC
            `);

            // 4. Ambil pengaturan KKM berdasarkan tingkat kelas
            const [kkmRows] = await db.query(
                `SELECT grade_level, kkm_value FROM kkm_settings WHERE academic_year_id = ?`,
                [academic_year_id || 0]
            );
            const kkmMap = {};
            kkmRows.forEach(k => {
                kkmMap[k.grade_level] = Number(k.kkm_value);
            });

            // 5. Ambil seluruh data pengerjaan siswa untuk ujian-ujian tersebut
            const examIds = exams.map(e => e.id);
            const placeholders = examIds.map(() => '?').join(',');
            const [studentExamRows] = await db.query(`
                SELECT exam_id, siswa_id, status, nilai_akhir
                FROM student_exams
                WHERE exam_id IN (${placeholders})
            `, examIds);

            // Buat lookup cepat: key = `${exam_id}_${siswa_id}`
            const seLookup = {};
            studentExamRows.forEach(se => {
                seLookup[`${se.exam_id}_${se.siswa_id}`] = se;
            });

            // Helper parsing JSON kelas_peserta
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

            // Pre-parse kelas_peserta tiap ujian
            const examsParsed = exams.map(ex => ({
                ...ex,
                kelasIds: parseKelasPeserta(ex.kelas_peserta)
            }));

            // Jika role guru, batasi hanya kelas yang diajar oleh guru tersebut
            let allowedClassIds = null;
            if (role !== 'admin') {
                allowedClassIds = new Set();
                examsParsed.forEach(ex => ex.kelasIds.forEach(cid => allowedClassIds.add(cid)));
            }

            // 6. Susun baris matriks per siswa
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
                    // Cari jadwal ujian untuk mapel ini yang mencakup kelas siswa tersebut
                    const matchingExam = examsParsed.find(
                        ex => ex.subject_id === mapel.subject_id && ex.kelasIds.includes(classIdStr)
                    );

                    if (!matchingExam) {
                        nilaiMapel[mapel.subject_id] = {
                            status: 'TIDAK_ADA',
                            nilai: null,
                            label: '-'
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
                            label: 'Belum Ujian'
                        };
                    } else if (se.status !== 'Selesai') {
                        totalBelumSubmit++;
                        nilaiMapel[mapel.subject_id] = {
                            status: 'BELUM_SUBMIT',
                            nilai: null,
                            label: se.status
                        };
                    } else {
                        const skor = Number(se.nilai_akhir ?? 0);
                        if (skor >= kkmSiswa) {
                            totalTuntas++;
                            nilaiMapel[mapel.subject_id] = {
                                status: 'TUNTAS',
                                nilai: skor,
                                label: String(skor)
                            };
                        } else {
                            totalRemedial++;
                            nilaiMapel[mapel.subject_id] = {
                                status: 'REMEDIAL',
                                nilai: skor,
                                label: String(skor)
                            };
                        }
                    }
                }

                // Masukkan siswa jika minimal punya 1 jadwal ujian
                if (totalTerjadwal > 0) {
                    siswaList.push({
                        siswa_id: siswa.siswa_id,
                        nis: siswa.nis,
                        no_peserta: siswa.no_peserta,
                        nama: siswa.nama,
                        kelas: siswa.kelas,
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
            res.status(500).json({ success: false, message: 'Gagal memuat rekap matriks global', error: error.message });
        }
    }
    
};

// Ekspor objek utamanya langsung
module.exports = hasilController;