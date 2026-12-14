const db = require('../config/db');

// ==========================================
// ⚙️ KKM SETTINGS (CRUD LENGKAP)
// ==========================================

// 1. READ: Ambil KKM berdasarkan Tahun Ajaran
const getKkmSettings = async (req, res) => {
    const { academic_year_id } = req.query;
    try {
        const [rows] = await db.query(
            'SELECT id, grade_level, kkm_value, academic_year_id FROM kkm_settings WHERE academic_year_id = ? ORDER BY grade_level ASC',
            [academic_year_id]
        );
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// 2. CREATE & BULK UPDATE (Upsert untuk nyimpan dari form sekaligus)
const saveKkmSetting = async (req, res) => {
    const { grade_level, kkm_value, academic_year_id } = req.body;
    try {
        const [existing] = await db.query(
            'SELECT id FROM kkm_settings WHERE grade_level = ? AND academic_year_id = ?',
            [grade_level, academic_year_id]
        );

        if (existing.length > 0) {
            await db.query('UPDATE kkm_settings SET kkm_value = ? WHERE id = ?', [kkm_value, existing[0].id]);
        } else {
            await db.query(
                'INSERT INTO kkm_settings (grade_level, kkm_value, academic_year_id) VALUES (?, ?, ?)',
                [grade_level, kkm_value, academic_year_id]
            );
        }

        res.json({ success: true, message: 'Data KKM berhasil disimpan!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// 3. UPDATE: Update KKM satuan
const updateKkmSetting = async (req, res) => {
    const { id } = req.params;
    const { grade_level, kkm_value, academic_year_id } = req.body;
    try {
        await db.query(
            'UPDATE kkm_settings SET grade_level = ?, kkm_value = ?, academic_year_id = ? WHERE id = ?',
            [grade_level, kkm_value, academic_year_id, id]
        );
        res.json({ success: true, message: 'Data KKM berhasil diperbarui!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// 4. DELETE: Hapus KKM satuan
const deleteKkmSetting = async (req, res) => {
    const { id } = req.params;
    try {
        await db.query('DELETE FROM kkm_settings WHERE id = ?', [id]);
        res.json({ success: true, message: 'Data KKM berhasil dihapus!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Helper konversi semester ke ENUM('1','2') sesuai struktur tabel report_distribution_dates
const normalizeSemesterEnum = (sem) => {
    const val = String(sem || '').trim().toLowerCase();
    if (val === '1' || val === 'ganjil') return '1';
    if (val === '2' || val === 'genap') return '2';
    return '1';
};

// ==========================================
// 📅 TANGGAL PEMBAGIAN RAPOR (CRUD TERDOKUMENTASI)
// ==========================================

const getReportDates = async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT 
                r.*,
                ay.tahun_pelajaran,
                ay.semester AS semester_tahun
            FROM report_distribution_dates r
            LEFT JOIN academic_years ay ON r.academic_year_id = ay.id
            ORDER BY ay.id DESC, r.tanggal_pembagian DESC, r.id DESC
        `);
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const saveReportDate = async (req, res) => {
    const { academic_year_id, tipe_ujian, tanggal_pembagian } = req.body;

    try {
        const [yearData] = await db.query('SELECT semester FROM academic_years WHERE id = ?', [academic_year_id]);
        if (yearData.length === 0) {
            return res.status(404).json({ success: false, message: 'Tahun Ajaran tidak ditemukan' });
        }

        const semesterEnum = normalizeSemesterEnum(yearData[0].semester);

        // Cegah duplikat untuk tahun ajaran & tipe ujian yang sama (update jika sudah ada)
        const [existing] = await db.query(
            'SELECT id FROM report_distribution_dates WHERE academic_year_id = ? AND tipe_ujian = ?',
            [academic_year_id, tipe_ujian]
        );

        if (existing.length > 0) {
            await db.query(
                'UPDATE report_distribution_dates SET semester = ?, tanggal_pembagian = ? WHERE id = ?',
                [semesterEnum, tanggal_pembagian, existing[0].id]
            );
            return res.json({ success: true, message: 'Jadwal pembagian rapor diperbarui!' });
        }

        await db.query(
            'INSERT INTO report_distribution_dates (academic_year_id, semester, tipe_ujian, tanggal_pembagian) VALUES (?, ?, ?, ?)',
            [academic_year_id, semesterEnum, tipe_ujian, tanggal_pembagian]
        );
        res.json({ success: true, message: 'Jadwal pembagian rapor berhasil ditambahkan!' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: error.message });
    }
};

const updateReportDate = async (req, res) => {
    const { id } = req.params;
    const { academic_year_id, tipe_ujian, tanggal_pembagian } = req.body;
    try {
        let semesterEnum = req.body.semester ? normalizeSemesterEnum(req.body.semester) : null;
        if (academic_year_id) {
            const [yearData] = await db.query('SELECT semester FROM academic_years WHERE id = ?', [academic_year_id]);
            if (yearData.length > 0) {
                semesterEnum = normalizeSemesterEnum(yearData[0].semester);
            }
        }

        await db.query(
            'UPDATE report_distribution_dates SET academic_year_id = COALESCE(?, academic_year_id), semester = COALESCE(?, semester), tipe_ujian = ?, tanggal_pembagian = ? WHERE id = ?',
            [academic_year_id || null, semesterEnum, tipe_ujian, tanggal_pembagian, id]
        );
        res.json({ success: true, message: 'Jadwal pembagian rapor diperbarui!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const deleteReportDate = async (req, res) => {
    const { id } = req.params;
    try {
        await db.query('DELETE FROM report_distribution_dates WHERE id = ?', [id]);
        res.json({ success: true, message: 'Jadwal pembagian rapor dihapus!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 🧑‍🏫 GET & SAVE SETTING WALI KELAS
// ==========================================
const getHomeroomTeachers = async (req, res) => {
    const { academic_year_id } = req.query;
    try {
        let query = `
            SELECT ht.id, ht.class_id, c.nama_kelas, ht.teacher_id, t.nama_lengkap AS nama_guru
            FROM homeroom_teachers ht
            JOIN classes c ON ht.class_id = c.id
            JOIN users_staff t ON ht.teacher_id = t.id
        `;
        const params = [];

        if (academic_year_id) {
            query += ' WHERE ht.academic_year_id = ?';
            params.push(academic_year_id);
        }

        const [rows] = await db.query(query, params);
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const saveHomeroomTeacher = async (req, res) => {
    try {
        const { class_id, teacher_id, academic_year_id } = req.body;

        if (!academic_year_id) {
            return res.status(400).json({ success: false, message: 'Tahun Ajaran Aktif belum disetting!' });
        }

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
                'INSERT INTO homeroom_teachers (class_id, teacher_id, academic_year_id) VALUES (?, ?, ?)',
                [class_id, teacher_id, academic_year_id]
            );
        }

        res.json({ success: true, message: 'Wali kelas berhasil disimpan!' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 📝 TIPE UJIAN (SET AKTIF - ATOMIC TRANSACTION)
// ==========================================

// Set Tipe Ujian Aktif (Hanya 1 yang bisa aktif)
const setActiveExamType = async (req, res) => {
    const { id } = req.params;
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [target] = await connection.query('SELECT id FROM exam_types WHERE id = ? LIMIT 1', [id]);
        if (target.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Tipe ujian tidak ditemukan.' });
        }

        await connection.query('UPDATE exam_types SET is_active = 0');
        await connection.query('UPDATE exam_types SET is_active = 1 WHERE id = ?', [id]);

        await connection.commit();
        res.json({ success: true, message: 'Tipe ujian aktif berhasil diperbarui!' });
    } catch (error) {
        if (connection) {
            await connection.rollback();
        }
        res.status(500).json({ success: false, message: error.message });
    } finally {
        if (connection) {
            connection.release();
        }
    }
};

// ==========================================
// 🏫 GET & SAVE PENGATURAN GLOBAL & AKTIF
// ==========================================

// Ambil Status Aktif Saat Ini (Tahun Ajaran & Tipe Ujian) untuk Default Filter Frontend
const getActiveSettings = async (req, res) => {
    try {
        const [yearRows] = await db.query(
            'SELECT id, tahun_pelajaran, semester FROM academic_years WHERE is_active = 1 LIMIT 1'
        );

        const [examRows] = await db.query(
            'SELECT id, kode_ujian, nama_ujian FROM exam_types WHERE is_active = 1 LIMIT 1'
        );

        const activeYear = yearRows.length > 0 ? yearRows[0] : null;
        const activeExam = examRows.length > 0 ? examRows[0] : null;

        res.json({
            success: true,
            data: {
                academic_year_id: activeYear ? activeYear.id : null,
                tahun_ajaran: activeYear ? `${activeYear.tahun_pelajaran} - Semester ${activeYear.semester}` : '',
                tahun_pelajaran: activeYear ? activeYear.tahun_pelajaran : '',
                semester: activeYear ? activeYear.semester : '',
                tipe_ujian_id: activeExam ? activeExam.id : null,
                tipe_ujian: activeExam ? activeExam.nama_ujian : '',
                kode_ujian: activeExam ? activeExam.kode_ujian : ''
            }
        });
    } catch (error) {
        console.error('Error di getActiveSettings:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

const getGlobalSettings = async (req, res) => {
    try {
        const [rows] = await db.query('SELECT setting_key, setting_value FROM settings');
        const settings = {};
        rows.forEach(row => {
            settings[row.setting_key] = row.setting_value;
        });

        const [yearRows] = await db.query('SELECT id, tahun_pelajaran, semester FROM academic_years WHERE is_active = 1 LIMIT 1');

        const activeYearText = yearRows.length > 0
            ? `${yearRows[0].tahun_pelajaran} (Semester ${yearRows[0].semester})`
            : 'Belum ada tahun ajaran aktif';

        const activeYearId = yearRows.length > 0 ? yearRows[0].id : null;

        res.json({
            success: true,
            data: settings,
            activeYear: activeYearText,
            activeYearId: activeYearId
        });
    } catch (error) {
        console.error('Error di getGlobalSettings:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

const saveGlobalSettings = async (req, res) => {
    try {
        const { nama_sekolah, alamat_sekolah, kepala_sekolah_nama, kepala_sekolah_nip } = req.body;

        const updates = {
            nama_sekolah,
            alamat_sekolah,
            kepala_sekolah_nama,
            kepala_sekolah_nip
        };

        if (req.file) {
            updates.logo_sekolah = req.file.filename;
        }

        for (const [key, value] of Object.entries(updates)) {
            if (value !== undefined) {
                await db.query(
                    `INSERT INTO settings (setting_key, setting_value) 
                     VALUES (?, ?) 
                     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
                    [key, value]
                );
            }
        }

        res.json({ success: true, message: 'Pengaturan Global berhasil disimpan!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    getKkmSettings,
    saveKkmSetting,
    updateKkmSetting,
    deleteKkmSetting,
    getHomeroomTeachers,
    saveHomeroomTeacher,
    getGlobalSettings,
    saveGlobalSettings,
    getReportDates,
    saveReportDate,
    updateReportDate,
    deleteReportDate,
    setActiveExamType,
    getActiveSettings
};