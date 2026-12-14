const db = require('../config/db');

// Helper: Normalisasi Kategori Ujian (PSTS, PSAS, PSAT, PSAJ)
const normalizeBaseExamType = (raw) => {
    const val = String(raw || '').trim().toUpperCase();
    if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
    if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
    if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
    if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
    return 'PSAS';
};

// Helper: Pastikan kolom penanda simpan absensi tersedia di homeroom_records
let homeroomColsChecked = false;
const ensureHomeroomColumns = async () => {
    if (homeroomColsChecked) return;
    try {
        const [cols] = await db.query(`
            SELECT COLUMN_NAME
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'homeroom_records'
              AND COLUMN_NAME = 'is_absensi_saved'
        `);
        if (cols.length === 0) {
            await db.query('ALTER TABLE homeroom_records ADD COLUMN is_absensi_saved TINYINT(1) NOT NULL DEFAULT 0');
        }
        homeroomColsChecked = true;
    } catch (err) {
        console.error('Warning ensureHomeroomColumns:', err.message);
    }
};

// Helper: Ambil Tahun Ajaran Aktif jika parameter kosong
const resolveAcademicYearId = async (academic_year_id) => {
    if (academic_year_id && academic_year_id !== 'undefined' && academic_year_id !== 'null') {
        return academic_year_id;
    }
    const [rows] = await db.query('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1');
    return rows.length > 0 ? rows[0].id : null;
};

// Helper: Ambil KKM berdasarkan tingkat kelas & tahun ajaran
const resolveKkmValue = async (grade_level, academic_year_id) => {
    const cleanLevel = String(grade_level || '').replace(/[^0-9]/g, '') || String(grade_level || '7').trim();
    const [kkmRows] = await db.query(
        'SELECT kkm_value FROM kkm_settings WHERE TRIM(CAST(grade_level AS CHAR)) = ? AND academic_year_id = ? LIMIT 1',
        [cleanLevel, academic_year_id]
    );
    if (kkmRows.length > 0) return Number(kkmRows[0].kkm_value);

    if (cleanLevel === '7') return 66;
    if (cleanLevel === '8') return 68;
    return 70;
};

// ==========================================
// 1. PLOTTING WALI KELAS (ADMIN)
// ==========================================
const getHomeroomTeachers = async (req, res) => {
    const { academic_year_id } = req.query;
    try {
        let query = `
            SELECT ht.id, ht.class_id, ht.teacher_id, ht.academic_year_id,
                   c.nama_kelas, c.tingkat,
                   u.nama_lengkap, u.nuptk, u.username
            FROM homeroom_teachers ht
            JOIN classes c ON ht.class_id = c.id
            JOIN users_staff u ON ht.teacher_id = u.id
        `;
        const params = [];
        if (academic_year_id) {
            query += ' WHERE ht.academic_year_id = ?';
            params.push(academic_year_id);
        }
        query += ' ORDER BY c.nama_kelas ASC';
        const [rows] = await db.query(query, params);
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const assignHomeroomTeacher = async (req, res) => {
    const { academic_year_id, class_id, teacher_id } = req.body;
    try {
        const [existing] = await db.query(
            'SELECT id FROM homeroom_teachers WHERE class_id = ? AND academic_year_id = ?',
            [class_id, academic_year_id]
        );

        if (existing.length > 0) {
            await db.query(
                'UPDATE homeroom_teachers SET teacher_id = ? WHERE id = ?',
                [teacher_id, existing[0].id]
            );
        } else {
            await db.query(
                'INSERT INTO homeroom_teachers (academic_year_id, class_id, teacher_id) VALUES (?, ?, ?)',
                [academic_year_id, class_id, teacher_id]
            );
        }

        res.json({ success: true, message: 'Wali kelas berhasil ditetapkan!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const removeHomeroomTeacher = async (req, res) => {
    const { id } = req.params;
    try {
        await db.query('DELETE FROM homeroom_teachers WHERE id = ?', [id]);
        res.json({ success: true, message: 'Penugasan wali kelas berhasil dihapus.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Cek kelas binaan milik user yang sedang login (disertai jumlah siswa aktif, tanpa Alumni)
const getMyHomeroomClasses = async (req, res) => {
    const userRole = req.user?.role;
    const userId = req.user?.id;

    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        if (userRole === 'admin' || userRole === 'kepala_sekolah') {
            const [classes] = await db.query(`
                SELECT c.id, c.nama_kelas, c.tingkat,
                       (SELECT COUNT(*) FROM users_siswa s WHERE s.class_id = c.id AND s.status = 'Aktif') AS total_siswa
                FROM classes c
                WHERE LOWER(TRIM(c.nama_kelas)) NOT LIKE '%alumni%'
                  AND LOWER(TRIM(COALESCE(c.tingkat, ''))) NOT LIKE '%alumni%'
                ORDER BY c.nama_kelas ASC
            `);
            return res.json({ success: true, is_admin: true, classes });
        }

        const [classes] = await db.query(`
            SELECT c.id, c.nama_kelas, c.tingkat,
                   (SELECT COUNT(*) FROM users_siswa s WHERE s.class_id = c.id AND s.status = 'Aktif') AS total_siswa
            FROM homeroom_teachers ht
            JOIN classes c ON ht.class_id = c.id
            WHERE ht.teacher_id = ?
              AND ht.academic_year_id = ?
              AND LOWER(TRIM(c.nama_kelas)) NOT LIKE '%alumni%'
            ORDER BY c.nama_kelas ASC
        `, [userId, academic_year_id]);

        res.json({ success: true, is_admin: false, classes });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 2. GET & SAVE DATA KEWALIAN (ABSENSI, CATATAN, KEPUTUSAN)
// ==========================================
const getHomeroomData = async (req, res) => {
    const { class_id } = req.query;
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);

    try {
        await ensureHomeroomColumns();
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        const [classRows] = await db.query('SELECT tingkat FROM classes WHERE id = ?', [class_id]);
        const grade_level = classRows.length > 0 ? classRows[0].tingkat : '7';
        const kkm = await resolveKkmValue(grade_level, academic_year_id);

        // 1. Data Siswa + Rekap Kehadiran & Catatan
        const [siswaRows] = await db.query(`
            SELECT 
                s.id AS siswa_id, 
                s.nis,
                s.nisn,
                s.nama AS nama_siswa,
                COALESCE(h.sakit, 0) AS sakit,
                COALESCE(h.izin, 0) AS izin,
                COALESCE(h.alpa, 0) AS alpa,
                COALESCE(h.catatan_wali_kelas, '') AS catatan_wali_kelas,
                COALESCE(h.is_absensi_saved, 0) AS is_absensi_saved,
                h.status_keputusan,
                h.deskripsi_keputusan,
                (
                    SELECT COUNT(*) 
                    FROM student_extracurriculars se 
                    WHERE se.homeroom_record_id = h.id AND se.predikat IN ('A', 'B', 'C')
                ) AS ekskul_aktif,
                (
                    SELECT COUNT(*) 
                    FROM student_achievements sa 
                    WHERE sa.siswa_id = s.id AND sa.academic_year_id = ?
                ) AS prestasi_count
            FROM users_siswa s
            LEFT JOIN homeroom_records h 
                ON s.id = h.siswa_id 
                AND h.academic_year_id = ?
            WHERE s.class_id = ?
              AND s.status = 'Aktif'
            ORDER BY s.nama ASC
        `, [academic_year_id, academic_year_id, class_id]);

        // 2. Ringkasan Nilai Raport Siswa pada Periode Ujian Aktif (berbasis kelas aktif siswa saat ini)
        const [gradeRows] = await db.query(`
            SELECT g.siswa_id, g.nilai_raport, sub.nama_mapel
            FROM student_grades g
            JOIN users_siswa s ON g.siswa_id = s.id
            JOIN subjects sub ON g.subject_id = sub.id
            WHERE s.class_id = ?
              AND s.status = 'Aktif'
              AND g.academic_year_id = ?
              AND (UPPER(g.tipe_ujian) = ? OR UPPER(g.tipe_ujian) LIKE CONCAT('%', ?, '%'))
              AND g.nilai_raport IS NOT NULL
        `, [class_id, academic_year_id, baseTipe, baseTipe]);

        const gradeSummaryMap = {};
        gradeRows.forEach(g => {
            if (!gradeSummaryMap[g.siswa_id]) {
                gradeSummaryMap[g.siswa_id] = {
                    total: 0,
                    count: 0,
                    tuntas: 0,
                    belumTuntasList: []
                };
            }
            const skor = Number(g.nilai_raport);
            gradeSummaryMap[g.siswa_id].total += skor;
            gradeSummaryMap[g.siswa_id].count += 1;
            if (skor >= kkm) {
                gradeSummaryMap[g.siswa_id].tuntas += 1;
            } else {
                const cleanMapel = String(g.nama_mapel || '').replace(/\s*Kelas\s*[789].*$/i, '').trim();
                gradeSummaryMap[g.siswa_id].belumTuntasList.push(cleanMapel);
            }
        });

        const enrichedRows = siswaRows.map(row => {
            const summary = gradeSummaryMap[row.siswa_id];
            const rataRata = summary && summary.count > 0
                ? Number((summary.total / summary.count).toFixed(1))
                : null;

            return {
                ...row,
                rata_rata_raport: rataRata,
                jumlah_mapel_dinilai: summary ? summary.count : 0,
                jumlah_tuntas: summary ? summary.tuntas : 0,
                jumlah_belum_tuntas: summary ? summary.belumTuntasList.length : 0,
                mapel_belum_tuntas: summary ? summary.belumTuntasList : []
            };
        });

        res.json({ success: true, kkm, data: enrichedRows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const saveHomeroomData = async (req, res) => {
    const { class_id, homeroom_data } = req.body;
    try {
        await ensureHomeroomColumns();
        const academic_year_id = await resolveAcademicYearId(req.body.academic_year_id);
        if (!Array.isArray(homeroom_data) || homeroom_data.length === 0) {
            return res.json({ success: true, message: 'Tidak ada data yang disimpan.' });
        }

        const values = homeroom_data.map(data => [
            data.siswa_id,
            class_id,
            academic_year_id,
            Number(data.sakit) || 0,
            Number(data.izin) || 0,
            Number(data.alpa) || 0,
            data.catatan_wali_kelas || '',
            1, // is_absensi_saved = 1 karena wali kelas menyimpan form absensi & catatan
            data.status_keputusan || null,
            data.deskripsi_keputusan || null
        ]);

        const query = `
            INSERT INTO homeroom_records
            (siswa_id, class_id, academic_year_id, sakit, izin, alpa, catatan_wali_kelas, is_absensi_saved, status_keputusan, deskripsi_keputusan)
            VALUES ?
            ON DUPLICATE KEY UPDATE
            class_id = VALUES(class_id),
            sakit = VALUES(sakit),
            izin = VALUES(izin),
            alpa = VALUES(alpa),
            catatan_wali_kelas = VALUES(catatan_wali_kelas),
            is_absensi_saved = 1,
            status_keputusan = VALUES(status_keputusan),
            deskripsi_keputusan = VALUES(deskripsi_keputusan)
        `;

        await db.query(query, [values]);
        res.json({ success: true, message: 'Data absensi, catatan & keputusan wali kelas berhasil disimpan!' });
    } catch (error) {
        console.error('Error Save Homeroom Data:', error);
        res.status(500).json({ success: false, message: 'Gagal menyimpan data kewalian: ' + error.message });
    }
};

// ==========================================
// 3. EKSTRAKURIKULER SISWA
// ==========================================
const getExtracurricularList = async (req, res) => {
    try {
        const [rows] = await db.query('SELECT id, nama_ekskul, pembina FROM extracurriculars ORDER BY id ASC');
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const getStudentExtracurriculars = async (req, res) => {
    const { class_id } = req.query;
    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);
        const query = `
            SELECT 
                se.id AS student_ekskul_id,
                s.id AS siswa_id,
                s.nama AS nama_siswa,
                e.id AS extracurricular_id,
                e.nama_ekskul,
                se.predikat,
                se.keterangan
            FROM users_siswa s
            JOIN homeroom_records h ON s.id = h.siswa_id AND h.academic_year_id = ?
            JOIN student_extracurriculars se ON h.id = se.homeroom_record_id
            JOIN extracurriculars e ON se.extracurricular_id = e.id
            WHERE s.class_id = ? AND s.status = 'Aktif'
            ORDER BY s.nama ASC, e.id ASC
        `;
        const [rows] = await db.query(query, [academic_year_id, class_id]);
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const saveStudentExtracurriculars = async (req, res) => {
    const { class_id, ekskul_data } = req.body;
    try {
        await ensureHomeroomColumns();
        const academic_year_id = await resolveAcademicYearId(req.body.academic_year_id);
        if (!Array.isArray(ekskul_data) || ekskul_data.length === 0) {
            return res.json({ success: true, message: 'Tidak ada data ekskul yang disimpan.' });
        }

        const studentIds = [...new Set(ekskul_data.map(d => Number(d.siswa_id)).filter(Boolean))];
        if (studentIds.length === 0) {
            return res.json({ success: true, message: 'Tidak ada data ekskul yang disimpan.' });
        }

        // Cari record berdasarkan (siswa_id, academic_year_id) sesuai UNIQUE KEY unique_record agar aman bagi siswa pindahan
        const [homeroomRecords] = await db.query(
            'SELECT id, siswa_id, class_id FROM homeroom_records WHERE siswa_id IN (?) AND academic_year_id = ?',
            [studentIds, academic_year_id]
        );

        const homeroomMap = {};
        const outdatedHrIds = [];
        homeroomRecords.forEach(record => {
            homeroomMap[record.siswa_id] = record.id;
            if (String(record.class_id) !== String(class_id)) {
                outdatedHrIds.push(record.id);
            }
        });

        if (outdatedHrIds.length > 0) {
            await db.query(
                'UPDATE homeroom_records SET class_id = ? WHERE id IN (?)',
                [class_id, outdatedHrIds]
            );
        }

        const values = [];
        for (const data of ekskul_data) {
            let hr_id = homeroomMap[data.siswa_id];
            if (!hr_id) {
                // Pembuatan record induk otomatis saat simpan ekskul TIDAK menandai absensi sudah diisi (is_absensi_saved = 0)
                const [insertHR] = await db.query(
                    `INSERT INTO homeroom_records (siswa_id, class_id, academic_year_id, sakit, izin, alpa, is_absensi_saved)
                     VALUES (?, ?, ?, 0, 0, 0, 0)
                     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), class_id = VALUES(class_id)`,
                    [data.siswa_id, class_id, academic_year_id]
                );
                hr_id = insertHR.insertId;
                homeroomMap[data.siswa_id] = hr_id;
            }

            values.push([
                hr_id,
                data.extracurricular_id,
                data.predikat || '0',
                data.keterangan || ''
            ]);
        }

        const query = `
            INSERT INTO student_extracurriculars 
            (homeroom_record_id, extracurricular_id, predikat, keterangan)
            VALUES ?
            ON DUPLICATE KEY UPDATE
            predikat = VALUES(predikat),
            keterangan = VALUES(keterangan)
        `;

        await db.query(query, [values]);
        res.json({ success: true, message: 'Data Ekstrakurikuler berhasil disimpan!' });
    } catch (error) {
        console.error('Error Save Ekskul:', error);
        res.status(500).json({ success: false, message: 'Gagal menyimpan ekskul: ' + error.message });
    }
};

// ==========================================
// 4. PRESTASI SISWA (CRUD)
// ==========================================
const getStudentAchievements = async (req, res) => {
    const { class_id } = req.query;
    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);
        const [rows] = await db.query(`
            SELECT sa.id, sa.siswa_id, s.nama AS nama_siswa, s.nis,
                   sa.jenis_prestasi, sa.keterangan
            FROM student_achievements sa
            JOIN users_siswa s ON sa.siswa_id = s.id
            WHERE s.class_id = ? AND s.status = 'Aktif' AND sa.academic_year_id = ?
            ORDER BY s.nama ASC, sa.id ASC
        `, [class_id, academic_year_id]);
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const addStudentAchievement = async (req, res) => {
    const { siswa_id, jenis_prestasi, keterangan } = req.body;
    try {
        const academic_year_id = await resolveAcademicYearId(req.body.academic_year_id);
        await db.query(
            'INSERT INTO student_achievements (siswa_id, academic_year_id, jenis_prestasi, keterangan) VALUES (?, ?, ?, ?)',
            [siswa_id, academic_year_id, jenis_prestasi, keterangan]
        );
        res.json({ success: true, message: 'Prestasi siswa berhasil ditambahkan!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const deleteStudentAchievement = async (req, res) => {
    const { id } = req.params;
    try {
        await db.query('DELETE FROM student_achievements WHERE id = ?', [id]);
        res.json({ success: true, message: 'Data prestasi berhasil dihapus.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 5. GET DATA LEGER / DKN KELAS
// ==========================================
const getLegerData = async (req, res) => {
    const { class_id } = req.query;
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);

    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        if (!class_id || !academic_year_id) {
            return res.json({ success: true, subjects: [], tipe_ujian: baseTipe, data: [] });
        }

        // 1. Ambil jadwal ujian aktif yang mencakup class_id ini
        const [examRows] = await db.query(`
            SELECT 
                e.id AS exam_id,
                e.subject_id,
                e.kelas_peserta,
                sub.nama_mapel
            FROM exams e
            JOIN subjects sub ON e.subject_id = sub.id
            JOIN exam_types et ON e.exam_type_id = et.id
            WHERE e.academic_year_id = ?
              AND (
                UPPER(et.kode_ujian) = ?
                OR UPPER(et.nama_ujian) LIKE CONCAT('%', ?, '%')
                OR UPPER(et.nama_ujian) = UPPER(?)
              )
            ORDER BY sub.nama_mapel ASC
        `, [academic_year_id, baseTipe, baseTipe, rawTipeUjian]);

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

        const targetClassIdStr = String(class_id);
        const subjectMap = new Map();

        examRows.forEach(ex => {
            const kelasIds = parseKelasPeserta(ex.kelas_peserta);
            if (kelasIds.includes(targetClassIdStr)) {
                if (!subjectMap.has(String(ex.subject_id))) {
                    subjectMap.set(String(ex.subject_id), {
                        id: ex.subject_id,
                        nama_mapel: ex.nama_mapel
                    });
                }
            }
        });

        // 2. Ambil daftar siswa aktif di kelas tersebut
        const [students] = await db.query(
            `SELECT id AS siswa_id, nis, nisn, nama AS nama_siswa 
             FROM users_siswa 
             WHERE class_id = ? AND status = 'Aktif' 
             ORDER BY nama ASC`,
            [class_id]
        );

        // 3. Ambil nilai raport (katrol) & nilai ujian tersimpan seluruh siswa aktif di kelas ini
        const [grades] = await db.query(`
            SELECT g.siswa_id, g.subject_id, g.nilai_ujian, g.nilai_raport, sub.nama_mapel
            FROM student_grades g
            JOIN users_siswa s ON g.siswa_id = s.id
            JOIN subjects sub ON g.subject_id = sub.id
            WHERE s.class_id = ?
              AND s.status = 'Aktif'
              AND g.academic_year_id = ?
              AND (UPPER(g.tipe_ujian) = ? OR UPPER(g.tipe_ujian) LIKE CONCAT('%', ?, '%'))
        `, [class_id, academic_year_id, baseTipe, baseTipe]);

        // Pastikan mapel yang sudah punya nilai raport tetap tercantum
        grades.forEach(g => {
            if (!subjectMap.has(String(g.subject_id))) {
                subjectMap.set(String(g.subject_id), {
                    id: g.subject_id,
                    nama_mapel: g.nama_mapel
                });
            }
        });

        const subjects = Array.from(subjectMap.values()).sort((a, b) =>
            a.nama_mapel.localeCompare(b.nama_mapel)
        );

        // 4. Ambil nilai asli CBT langsung dari student_exams (mencakup riwayat ujian dari kelas asal siswa pindahan)
        const cbtScoreMap = {};
        if (students.length > 0) {
            const studentIds = students.map(s => s.siswa_id);
            const [cbtRows] = await db.query(`
                SELECT 
                    se.siswa_id,
                    e.subject_id,
                    ROUND(AVG(se.nilai_akhir), 2) AS nilai_cbt
                FROM student_exams se
                JOIN exams e ON se.exam_id = e.id
                JOIN exam_types et ON e.exam_type_id = et.id
                WHERE se.siswa_id IN (?)
                  AND e.academic_year_id = ?
                  AND (
                    UPPER(et.kode_ujian) = ?
                    OR UPPER(et.nama_ujian) LIKE CONCAT('%', ?, '%')
                    OR UPPER(et.nama_ujian) = UPPER(?)
                  )
                  AND se.status = 'Selesai'
                  AND se.nilai_akhir IS NOT NULL
                GROUP BY se.siswa_id, e.subject_id
            `, [studentIds, academic_year_id, baseTipe, baseTipe, rawTipeUjian]);

            cbtRows.forEach(r => {
                cbtScoreMap[`${r.siswa_id}_${r.subject_id}`] = Number(r.nilai_cbt);
            });
        }

        // 5. Ambil data absensi dari homeroom_records berbasis siswa aktif kelas ini
        const [homeroom] = await db.query(`
            SELECT h.siswa_id, h.sakit, h.izin, h.alpa
            FROM homeroom_records h
            JOIN users_siswa s ON h.siswa_id = s.id
            WHERE s.class_id = ? AND s.status = 'Aktif' AND h.academic_year_id = ?
        `, [class_id, academic_year_id]);

        // 6. Susun baris leger per siswa
        const legerData = students.map(student => {
            const studentGrades = grades.filter(g => g.siswa_id === student.siswa_id);
            const absensi = homeroom.find(h => h.siswa_id === student.siswa_id) || { sakit: 0, izin: 0, alpa: 0 };

            const gradeBySubId = {};
            studentGrades.forEach(g => {
                gradeBySubId[String(g.subject_id)] = g;
            });

            let total_nilai = 0;
            let count_raport = 0;
            let total_ujian = 0;
            let count_ujian = 0;

            const mapel_nilai = {};
            const mapel_ujian = {};

            subjects.forEach(sub => {
                const subIdStr = String(sub.id);
                const g = gradeBySubId[subIdStr];
                const liveCbt = cbtScoreMap[`${student.siswa_id}_${subIdStr}`];

                const nilaiRaport = g && g.nilai_raport !== null ? Number(g.nilai_raport) : null;
                const nilaiUjianAsli = liveCbt !== undefined
                    ? liveCbt
                    : (g && g.nilai_ujian !== null ? Number(g.nilai_ujian) : null);

                mapel_nilai[sub.nama_mapel] = nilaiRaport;
                mapel_ujian[sub.nama_mapel] = nilaiUjianAsli;

                if (nilaiRaport !== null) {
                    total_nilai += nilaiRaport;
                    count_raport++;
                }
                if (nilaiUjianAsli !== null) {
                    total_ujian += nilaiUjianAsli;
                    count_ujian++;
                }
            });

            const rata_rata = count_raport > 0 ? Number((total_nilai / count_raport).toFixed(2)) : 0;
            const rata_rata_ujian = count_ujian > 0 ? Number((total_ujian / count_ujian).toFixed(2)) : 0;

            return {
                ...student,
                nilai: mapel_nilai,
                nilai_ujian: mapel_ujian,
                jumlah_mapel_terisi: count_raport,
                total_nilai: Number(total_nilai.toFixed(2)),
                rata_rata,
                total_ujian: Number(total_ujian.toFixed(2)),
                rata_rata_ujian,
                absensi
            };
        });

        // Hitung ranking berdasarkan total_nilai raport tertinggi
        legerData.sort((a, b) => b.total_nilai - a.total_nilai);
        legerData.forEach((item, index) => {
            item.ranking = index + 1;
        });

        // Hitung ranking berdasarkan total_ujian CBT tertinggi
        const sortedByUjian = [...legerData].sort((a, b) => b.total_ujian - a.total_ujian);
        const ujianRankMap = new Map(sortedByUjian.map((item, idx) => [item.siswa_id, idx + 1]));
        legerData.forEach(item => {
            item.ranking_ujian = ujianRankMap.get(item.siswa_id);
        });

        // Kembalikan urut abjad nama siswa
        legerData.sort((a, b) => a.nama_siswa.localeCompare(b.nama_siswa));

        res.json({
            success: true,
            subjects,
            tipe_ujian: baseTipe,
            data: legerData
        });
    } catch (error) {
        console.error('Error Get Leger:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    getHomeroomTeachers,
    assignHomeroomTeacher,
    removeHomeroomTeacher,
    getMyHomeroomClasses,
    getHomeroomData,
    saveHomeroomData,
    getLegerData,
    getExtracurricularList,
    getStudentExtracurriculars,
    saveStudentExtracurriculars,
    getStudentAchievements,
    addStudentAchievement,
    deleteStudentAchievement
};