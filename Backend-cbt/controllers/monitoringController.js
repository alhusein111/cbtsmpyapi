// Backend-cbt/controllers/monitoringController.js
const db = require('../config/db'); 

const getSiswaLogs = async (req, res) => {
    const { exam_id, siswa_id } = req.params; 
    let connection;
    try {
        connection = await db.getConnection();
        const [logs] = await connection.query(
            `SELECT event, detail, created_at 
             FROM exam_logs 
             WHERE exam_id = ? AND siswa_id = ? 
             ORDER BY created_at DESC`,
            [exam_id, siswa_id]
        );
        res.json({ success: true, data: logs });
    } catch (error) {
        console.error('❌ Error fetch logs:', error);
        res.status(500).json({ success: false, message: 'Gagal mengambil data log aktivitas.' });
    } finally {
        if (connection) connection.release();
    }
};

const getLivePeserta = async (req, res) => {
    const { exam_id } = req.params;
    let connection;
    try {
        connection = await db.getConnection();
        
        // PERBAIKAN: Tambah student_exam_id & Filter Siswa yang selesai kemarin
        const query = `
            SELECT 
                s.id as siswa_id, 
                se.id as student_exam_id, -- 🔥 SAYA TAMBAH INI: Agar tombol Buka Kunci di frontend bisa bekerja
                s.nama, 
                s.nis,
                s.is_login,
                s.is_locked,
                CASE 
                    WHEN se.status = 'Terkunci' OR s.is_locked = 1 THEN 'Terkunci'
                    WHEN se.status = 'Selesai' THEN 'Selesai'
                    WHEN se.status = 'Mengerjakan' THEN 'Mengerjakan'
                    WHEN s.is_login = 1 THEN 'Login'
                    ELSE 'Belum Login'
                END as exam_status,
                se.waktu_mulai_pengerjaan,
                (SELECT COUNT(id) FROM student_answers sa WHERE sa.student_exam_id = se.id AND (sa.opsi_id IS NOT NULL OR sa.jawaban_matching IS NOT NULL)) as terjawab
            FROM users_siswa s
            LEFT JOIN student_exams se ON s.id = se.siswa_id AND se.exam_id = ?
            WHERE s.class_id IN (SELECT class_id FROM exam_classes WHERE exam_id = ?)
            
            -- 🔥 TAMBAHAN LOGIKA FILTER DI SINI 🔥
            -- Artinya: Tampilkan jika belum ada data (NULL), atau statusnya BUKAN Selesai, 
            -- ATAU jika statusnya Selesai tapi waktu pengerjaannya HARI INI (CURDATE)
            AND (se.status IS NULL OR se.status != 'Selesai' OR DATE(se.waktu_selesai_pengerjaan) = CURDATE())
        `;
        
        const [peserta] = await connection.query(query, [exam_id, exam_id]);
        res.json({ success: true, data: peserta });
    } catch (error) {
        console.error('❌ Error fetch live peserta:', error);
        res.status(500).json({ success: false, message: 'Gagal mengambil data peserta.' });
    } finally {
        if (connection) connection.release();
    }
};

const getGlobalLogs = async (req, res) => {
    const { exam_id } = req.params;
    let connection;
    try {
        connection = await db.getConnection();
        const query = `
            SELECT 
                el.id, 
                s.nama, 
                el.event as type, 
                el.detail as text, 
                el.created_at as time
            FROM exam_logs el
            JOIN users_siswa s ON el.siswa_id = s.id
            WHERE el.exam_id = ?
            ORDER BY el.created_at DESC
            LIMIT 20
        `;
        const [logs] = await connection.query(query, [exam_id]);
        res.json({ success: true, data: logs });
    } catch (error) {
        console.error('❌ Error fetch global logs:', error);
        res.status(500).json({ success: false, message: 'Gagal mengambil log aktivitas.' });
    } finally {
        if (connection) connection.release();
    }
};

// 1. Ambil Semua Log untuk Halaman Lengkap (SUDAH DIPERBAIKI)
const getAllLogs = async (req, res) => {
    let connection;
    try {
        connection = await db.getConnection();
        
        // Menggunakan Alias (AS) agar sesuai dengan struktur objek frontend 
        // dan melakukan JOIN agar nama siswanya muncul.
        const query = `
            SELECT 
                el.id, 
                CASE 
                    WHEN el.event = 'EXAM_FINISH' THEN 'success'
                    WHEN el.event = 'VIOLATION_BLUR' THEN 'error'
                    WHEN el.event = 'APP_LOGIN' THEN 'start'
                    WHEN el.event = 'APP_LOGOUT' THEN 'warning'
                    ELSE 'info'
                END AS type, 
                CONCAT(IFNULL(s.nama, 'Sistem'), ' ', LOWER(el.detail)) AS text, 
                DATE_FORMAT(el.created_at, '%Y-%m-%d %H:%i:%s') AS time 
            FROM exam_logs el
            LEFT JOIN users_siswa s ON el.siswa_id = s.id
            ORDER BY el.id DESC
            LIMIT 2000 -- Batasan aman agar server tidak jebol jika log sudah jutaan baris
        `;

        const [rows] = await connection.query(query);
        res.json({ success: true, data: rows });
    } catch (error) {
        console.error("❌ Gagal Get All Logs:", error);
        res.status(500).json({ success: false, message: 'Gagal mengambil data seluruh log.' });
    } finally {
        if (connection) connection.release(); // Pastikan koneksi dikembalikan ke pool
    }
};

// 2. Eksekusi TRUNCATE TABLE (Hapus & Reset ID ke 1)
const truncateLogs = async (req, res) => {
    const connection = await db.getConnection();
    try {
        // 🔥 Perintah sakti Truncate Table
        await connection.query('TRUNCATE TABLE exam_logs');
        
        res.json({ 
            success: true, 
            message: 'Semua data log berhasil dibersihkan dan auto-increment di-reset kembali ke 1!' 
        });
    } catch (error) {
        console.error("❌ Gagal Truncate Logs:", error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

module.exports = { getSiswaLogs, getLivePeserta, getGlobalLogs, getAllLogs, truncateLogs };