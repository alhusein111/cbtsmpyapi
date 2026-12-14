const db = require('../config/db');
const xlsx = require('xlsx');

// Helper: Parse JSON aman
const safeParseJSON = (val, fallback = []) => {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

// [READ] Mengambil daftar ujian sesuai Role (Mendukung Multi-Guru)
const getExams = async (req, res) => {
    try {
        const userRole = req.user?.role || 'admin';
        const userId = req.user?.id || 0;
        const { academic_year_id } = req.query;

        let query = `
            SELECT 
                e.id, 
                e.subject_id, 
                e.academic_year_id,
                e.exam_type_id,
                e.guru_id,
                ay.tahun_pelajaran, 
                et.kode_ujian,
                et.nama_ujian, 
                s.nama_mapel, 
                (SELECT GROUP_CONCAT(nama_kelas SEPARATOR ', ') 
                 FROM classes 
                 WHERE JSON_CONTAINS(e.kelas_peserta, CAST(classes.id AS CHAR))) AS nama_kelas,
                e.kelas_peserta,
                COALESCE(
                    (SELECT GROUP_CONCAT(DISTINCT st.nama_lengkap SEPARATOR ', ')
                     FROM exam_teachers ext
                     JOIN users_staff st ON ext.teacher_id = st.id
                     WHERE ext.exam_id = e.id),
                    u.nama_lengkap
                ) AS nama_guru,
                e.tanggal_ujian, e.waktu_mulai, e.waktu_selesai, e.durasi, e.min_work_time, e.is_active,
                (SELECT COUNT(*) FROM questions WHERE questions.exam_id = e.id) AS jumlah_soal
            FROM exams e
            JOIN academic_years ay ON e.academic_year_id = ay.id
            JOIN exam_types et ON e.exam_type_id = et.id
            JOIN subjects s ON e.subject_id = s.id
            LEFT JOIN users_staff u ON e.guru_id = u.id
        `;

        let params = [];
        let whereClauses = [];

        if (userRole === 'guru') {
            whereClauses.push(`(e.guru_id = ? OR EXISTS (SELECT 1 FROM exam_teachers ext WHERE ext.exam_id = e.id AND ext.teacher_id = ?))`);
            params.push(userId, userId);
        }

        if (academic_year_id) {
            whereClauses.push(`e.academic_year_id = ?`);
            params.push(academic_year_id);
        }

        if (whereClauses.length > 0) {
            query += ` WHERE ` + whereClauses.join(' AND ');
        }

        query += ` ORDER BY e.tanggal_ujian DESC, e.waktu_mulai ASC`;

        const [data] = await db.query(query, params);

        const examIds = data.map(d => d.id);
        let teacherMap = {};
        if (examIds.length > 0) {
            const [mappings] = await db.query(`
                SELECT ext.exam_id, ext.teacher_id, ext.class_id, st.nama_lengkap, c.nama_kelas
                FROM exam_teachers ext
                JOIN users_staff st ON ext.teacher_id = st.id
                LEFT JOIN classes c ON ext.class_id = c.id
                WHERE ext.exam_id IN (?)
            `, [examIds]);

            mappings.forEach(m => {
                if (!teacherMap[m.exam_id]) teacherMap[m.exam_id] = [];
                teacherMap[m.exam_id].push(m);
            });
        }

        const formattedData = data.map(exam => {
            const assignments = teacherMap[exam.id] || [];
            const guruIds = assignments.length > 0
                ? [...new Set(assignments.map(a => a.teacher_id))]
                : (exam.guru_id ? [exam.guru_id] : []);

            return {
                ...exam,
                kelas_peserta: safeParseJSON(exam.kelas_peserta, []),
                guru_ids: guruIds,
                teacher_assignments: assignments
            };
        });

        res.json({ success: true, data: formattedData });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// [READ SINGLE] Mengambil satu ujian beserta info Mapel, Tahun Ajaran, Kelas & Multi-Guru
const getExamById = async (req, res) => {
    try {
        const { id } = req.params;
        const query = `
            SELECT 
                e.*, 
                s.nama_mapel,
                ay.tahun_pelajaran,
                ay.semester,
                et.kode_ujian,
                et.nama_ujian,
                (SELECT GROUP_CONCAT(nama_kelas SEPARATOR ', ') 
                 FROM classes 
                 WHERE JSON_CONTAINS(e.kelas_peserta, CAST(classes.id AS CHAR))) AS nama_kelas,
                COALESCE(
                    (SELECT GROUP_CONCAT(DISTINCT st.nama_lengkap SEPARATOR ', ')
                     FROM exam_teachers ext
                     JOIN users_staff st ON ext.teacher_id = st.id
                     WHERE ext.exam_id = e.id),
                    u.nama_lengkap
                ) AS nama_guru
            FROM exams e
            LEFT JOIN subjects s ON e.subject_id = s.id
            LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
            LEFT JOIN exam_types et ON e.exam_type_id = et.id
            LEFT JOIN users_staff u ON e.guru_id = u.id
            WHERE e.id = ?
        `;
        const [exams] = await db.query(query, [id]);

        if (exams.length === 0) {
            return res.status(404).json({ success: false, message: 'Jadwal ujian tidak ditemukan' });
        }

        const [assignments] = await db.query(
            'SELECT teacher_id, class_id FROM exam_teachers WHERE exam_id = ?',
            [id]
        );

        const guruIds = assignments.length > 0
            ? [...new Set(assignments.map(a => a.teacher_id))]
            : (exams[0].guru_id ? [exams[0].guru_id] : []);

        res.json({
            success: true,
            data: {
                ...exams[0],
                kelas_peserta: safeParseJSON(exams[0].kelas_peserta, []),
                guru_ids: guruIds,
                teacher_assignments: assignments
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Helper internal untuk menyinkronkan tabel exam_teachers
const syncExamTeachers = async (connection, examId, guruId, guruIds, teacherAssignments) => {
    await connection.query('DELETE FROM exam_teachers WHERE exam_id = ?', [examId]);

    let rowsToInsert = [];

    if (Array.isArray(teacherAssignments) && teacherAssignments.length > 0) {
        rowsToInsert = teacherAssignments
            .filter(item => item.teacher_id)
            .map(item => [examId, Number(item.teacher_id), item.class_id ? Number(item.class_id) : null]);
    } else if (Array.isArray(guruIds) && guruIds.length > 0) {
        rowsToInsert = [...new Set(guruIds.map(Number))]
            .filter(Boolean)
            .map(tId => [examId, tId, null]);
    } else if (guruId) {
        rowsToInsert = [[examId, Number(guruId), null]];
    }

    if (rowsToInsert.length > 0) {
        await connection.query(
            'INSERT INTO exam_teachers (exam_id, teacher_id, class_id) VALUES ?',
            [rowsToInsert]
        );
    }
};

// [CREATE] Membuat Ujian Baru
const createExam = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const {
            academic_year_id, exam_type_id, subject_id, kelas_peserta,
            guru_id, guru_ids, teacher_assignments,
            tanggal_ujian, waktu_mulai, waktu_selesai, durasi, min_work_time, is_active
        } = req.body;

        await connection.beginTransaction();

        const primaryGuruId = guru_id
            || (Array.isArray(guru_ids) && guru_ids.length > 0 ? guru_ids[0] : null)
            || (Array.isArray(teacher_assignments) && teacher_assignments.length > 0 ? teacher_assignments[0].teacher_id : null);

        const kelasPesertaJSON = JSON.stringify(kelas_peserta || []);

        const query = `
            INSERT INTO exams 
            (academic_year_id, exam_type_id, subject_id, kelas_peserta, guru_id, tanggal_ujian, waktu_mulai, waktu_selesai, durasi, min_work_time, is_active) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) 
        `;

        const values = [
            academic_year_id, exam_type_id, subject_id, kelasPesertaJSON, primaryGuruId,
            tanggal_ujian, waktu_mulai, waktu_selesai, durasi, min_work_time,
            is_active !== undefined ? is_active : 1
        ];

        const [result] = await connection.query(query, values);
        await syncExamTeachers(connection, result.insertId, primaryGuruId, guru_ids, teacher_assignments);

        await connection.commit();
        res.json({ success: true, message: 'Jadwal ujian berhasil dibuat!' });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

// [UPDATE] Edit Data Ujian
const updateExam = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { id } = req.params;
        const {
            academic_year_id, exam_type_id, subject_id, kelas_peserta,
            guru_id, guru_ids, teacher_assignments,
            tanggal_ujian, waktu_mulai, waktu_selesai, durasi, min_work_time, is_active
        } = req.body;

        await connection.beginTransaction();

        const primaryGuruId = guru_id
            || (Array.isArray(guru_ids) && guru_ids.length > 0 ? guru_ids[0] : null)
            || (Array.isArray(teacher_assignments) && teacher_assignments.length > 0 ? teacher_assignments[0].teacher_id : null);

        const kelasPesertaJSON = JSON.stringify(kelas_peserta || []);

        const query = `
            UPDATE exams 
            SET academic_year_id = ?, exam_type_id = ?, subject_id = ?, kelas_peserta = ?, 
                guru_id = ?, tanggal_ujian = ?, waktu_mulai = ?, waktu_selesai = ?, 
                durasi = ?, min_work_time = ?, is_active = ?
            WHERE id = ?
        `;

        const values = [
            academic_year_id, exam_type_id, subject_id, kelasPesertaJSON, primaryGuruId,
            tanggal_ujian, waktu_mulai, waktu_selesai, durasi, min_work_time, is_active, id
        ];

        const [result] = await connection.query(query, values);

        if (result.affectedRows === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Data ujian tidak ditemukan.' });
        }

        await syncExamTeachers(connection, id, primaryGuruId, guru_ids, teacher_assignments);

        await connection.commit();
        res.json({ success: true, message: 'Jadwal ujian berhasil diperbarui!' });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

// [BULK UPDATE] Pengaturan Jadwal Ujian Otomatis / Massal
const bulkUpdateSchedule = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { schedules } = req.body;

        if (!Array.isArray(schedules) || schedules.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Daftar jadwal ujian yang akan diperbarui tidak boleh kosong.'
            });
        }

        await connection.beginTransaction();

        let updatedCount = 0;
        for (const item of schedules) {
            if (!item.id || !item.tanggal_ujian || !item.waktu_mulai || !item.waktu_selesai) {
                await connection.rollback();
                return res.status(400).json({
                    success: false,
                    message: 'Setiap item jadwal wajib memiliki id, tanggal_ujian, waktu_mulai, dan waktu_selesai.'
                });
            }

            const [result] = await connection.query(
                `UPDATE exams 
                 SET tanggal_ujian = ?, 
                     waktu_mulai = ?, 
                     waktu_selesai = ?, 
                     durasi = COALESCE(?, durasi), 
                     min_work_time = COALESCE(?, min_work_time),
                     is_active = COALESCE(?, is_active)
                 WHERE id = ?`,
                [
                    item.tanggal_ujian,
                    item.waktu_mulai,
                    item.waktu_selesai,
                    item.durasi !== undefined && item.durasi !== null ? Number(item.durasi) : null,
                    item.min_work_time !== undefined && item.min_work_time !== null ? Number(item.min_work_time) : null,
                    item.is_active !== undefined && item.is_active !== null ? Number(item.is_active) : null,
                    Number(item.id)
                ]
            );
            updatedCount += result.affectedRows;
        }

        await connection.commit();
        res.json({
            success: true,
            message: `${updatedCount} jadwal ujian berhasil diperbarui secara otomatis!`,
            updated_count: updatedCount
        });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ success: false, message: 'Gagal memperbarui jadwal massal: ' + error.message });
    } finally {
        connection.release();
    }
};

// [DELETE] Hapus Ujian dan Soal Terafiliasi
const deleteExam = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { id } = req.params;
        await connection.beginTransaction();

        const [checkData] = await connection.query('SELECT id FROM student_exams WHERE exam_id = ? LIMIT 1', [id]);
        if (checkData.length > 0) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: 'GAGAL: Ujian sudah dikerjakan siswa! Nonaktifkan saja.'
            });
        }

        await connection.query('DELETE FROM questions WHERE exam_id = ?', [id]);
        await connection.query('DELETE FROM exam_teachers WHERE exam_id = ?', [id]);
        await connection.query('DELETE FROM exams WHERE id = ?', [id]);

        await connection.commit();
        res.json({ success: true, message: 'Jadwal ujian beserta bank soal terkait berhasil dihapus!' });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

// [EXPORT] Download Nilai Ujian format Excel
const exportNilaiExcel = async (req, res) => {
    try {
        const { exam_id } = req.params;

        const query = `
            SELECT 
                s.nis AS 'NIS',
                s.no_peserta AS 'No Peserta',
                s.nama AS 'Nama Siswa',
                se.status AS 'Status',
                se.waktu_mulai AS 'Waktu Mulai',
                se.waktu_selesai AS 'Waktu Selesai',
                se.nilai AS 'Nilai Akhir'
            FROM student_exams se
            JOIN users_siswa s ON se.siswa_id = s.id
            WHERE se.exam_id = ?
            ORDER BY s.nama ASC
        `;

        const [data] = await db.query(query, [exam_id]);

        if (data.length === 0) {
            return res.status(404).json({ success: false, message: 'Belum ada data nilai untuk ujian ini.' });
        }

        const worksheet = xlsx.utils.json_to_sheet(data);
        const workbook = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(workbook, worksheet, 'Nilai Ujian');

        const excelBuffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });

        res.setHeader('Content-Disposition', `attachment; filename="Nilai_Ujian_${exam_id}.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(excelBuffer);
    } catch (error) {
        res.status(500).json({ success: false, message: 'Gagal export excel: ' + error.message });
    }
};

module.exports = {
    getExams,
    getExamById,
    createExam,
    updateExam,
    bulkUpdateSchedule,
    deleteExam,
    exportNilaiExcel
};