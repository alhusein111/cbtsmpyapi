const { getDashboardStats } = require('../utils/statsHelper');
const db = require('../config/db'); 
const express = require('express');
const router = express.Router();
const multer = require('multer');

const databaseController = require('../controllers/databaseController');

// ==========================================
// 1. IMPORT CONTROLLERS & DB
// ==========================================
const adminCtrl = require('../controllers/adminExamController');
const analysisCtrl = require('../controllers/analysisController');
const monitoringController = require('../controllers/monitoringController');

// ==========================================
// 2. IMPORT MIDDLEWARE (SATPAM)
// ==========================================
const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

const hasilController = require('../controllers/hasilController');



// ==========================================
// 4. PASANG SATPAM GLOBAL DI SINI
// ==========================================
router.use(verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'));

// ---------------------------------------------------------
// Semua rute di bawah ini AMAN dan HANYA BISA DIAKSES oleh Admin/Guru
// ---------------------------------------------------------

router.get('/dashboard', adminCtrl.getDashboardAdmin);

// 🔒 TAMBAHKAN checkRole('admin') DI SINI BIAR GURU DITOLAK
router.post('/exams/reset-siswa', checkRole('admin'), adminCtrl.resetSiswaUjian); 

// 🔥 RUTE BARU: PAKSA SELESAI (HANYA ADMIN)
router.post('/exams/force-finish', checkRole('admin'), adminCtrl.forceFinishUjian);

// ✅ Biarkan yang ini tanpa checkRole khusus agar Guru & Admin tetap bisa akses
router.post('/peserta/reset-login', adminCtrl.resetLoginDevice);

// Endpoint Log Siswa
router.get('/monitoring/log/:exam_id/:siswa_id', checkRole('admin'), monitoringController.getSiswaLogs);

// ✅ [DATA REAL] ENDPOINT MONITORING YANG SUDAH TERFILTER TANGGAL & MENCEGAH DUPLIKASI HISTORI
router.get('/monitoring', async (req, res) => {
    try {
        const targetDate = req.query.date || new Date().toISOString().split('T')[0];
        const dashboardData = await getDashboardStats(db);

        // OPTIMASI: Gunakan 1 LEFT JOIN agregasi (menggantikan 4 subquery per baris siswa)
        const [pesertaRows] = await db.query(`
            SELECT 
                s.nis AS id, 
                s.id AS siswa_id,
                se.id AS student_exam_id, 
                s.nama, 
                c.nama_kelas AS kelas,
                se.waktu_selesai_pengerjaan, 
                CASE 
                    WHEN se.status = 'Terkunci' OR s.is_locked = 1 THEN 'Terkunci'
                    WHEN se.status = 'Selesai' THEN 'Selesai'
                    WHEN se.status = 'Mengerjakan' THEN 'Mengerjakan'
                    WHEN s.is_login = 1 THEN 'Login'
                    ELSE 'Belum Login'
                END AS status,
                
                IFNULL(ans.terjawab, 0) AS terjawab, 
                IFNULL(ans.total_soal, 1) AS total_soal, 
                
                IFNULL(ROUND((IFNULL(ans.terjawab, 0) * 100.0) / NULLIF(ans.total_soal, 0)), 0) AS progress,

                CASE 
                    WHEN se.status = 'Selesai' AND se.waktu_selesai_pengerjaan IS NOT NULL 
                    THEN TIME_FORMAT(TIMEDIFF(se.waktu_selesai_pengerjaan, se.waktu_mulai_pengerjaan), '%H:%i:%s')
                    ELSE NULL 
                END AS lama_pengerjaan,

                CASE 
                    WHEN se.status IN ('Mengerjakan', 'Login', 'Terkunci') AND se.waktu_mulai_pengerjaan IS NOT NULL THEN
                        GREATEST(0, (e.durasi * 60) - TIMESTAMPDIFF(SECOND, se.waktu_mulai_pengerjaan, NOW()))
                    ELSE 0
                END AS sisa_waktu_detik

            FROM users_siswa s
            LEFT JOIN classes c ON s.class_id = c.id
            LEFT JOIN student_exams se ON s.id = se.siswa_id AND (DATE(se.waktu_mulai_pengerjaan) = ? OR DATE(se.waktu_selesai_pengerjaan) = ?)
            LEFT JOIN exams e ON se.exam_id = e.id 
            LEFT JOIN (
                SELECT 
                    student_exam_id,
                    COUNT(id) AS total_soal,
                    SUM(CASE WHEN opsi_id IS NOT NULL OR (jawaban_matching IS NOT NULL AND jawaban_matching != '') THEN 1 ELSE 0 END) AS terjawab
                FROM student_answers
                GROUP BY student_exam_id
            ) ans ON ans.student_exam_id = se.id
            WHERE (se.id IS NOT NULL OR (? = CURDATE() AND s.status = 'Aktif'))
            ORDER BY se.waktu_mulai_pengerjaan DESC, s.nama ASC
        `, [targetDate, targetDate, targetDate]);

        const [logRows] = await db.query(`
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
                DATE_FORMAT(el.created_at, '%H:%i') AS time 
            FROM exam_logs el
            LEFT JOIN users_siswa s ON el.siswa_id = s.id 
            WHERE DATE(el.created_at) = ?
            ORDER BY el.created_at DESC 
            LIMIT 20
        `, [targetDate]);

        const formatSisaWaktu = (seconds) => {
            if (seconds <= 0) return "00:00:00";
            const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
            const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
            const s = (seconds % 60).toString().padStart(2, '0');
            return `${h}:${m}:${s}`;
        };

        const pesertaFormatted = pesertaRows.map(p => ({
            ...p,
            sisaWaktu: formatSisaWaktu(p.sisa_waktu_detik)
        }));

        res.status(200).json({
            success: true,
            data: {
                stats: dashboardData.stats, 
                peserta: pesertaFormatted,
                logs: logRows,
                traffic: [10, 20, 45, 80, 95, 60, 30, 15, 5]
            }
        });

    } catch (error) {
        console.error('Error fetch live monitoring:', error);
        res.status(500).json({ message: 'Terjadi kesalahan saat mengambil data database' });
    }
});

// Endpoint untuk mengambil token
router.get('/tokens', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT token_masuk, token_keluar FROM system_tokens WHERE id = 1');
        
        if (rows.length > 0) {
            res.json({
                token_masuk: rows[0].token_masuk,
                token_keluar: rows[0].token_keluar
            });
        } else {
            res.status(404).json({ message: 'Token belum di-generate oleh sistem' });
        }
    } catch (error) {
        console.error('Error fetching tokens:', error);
        res.status(500).json({ error: 'Terjadi kesalahan pada server' });
    }
});

// ==========================================
// --- RUTE HASIL UJIAN & ANALISIS SOAL ---
// ==========================================
router.get('/hasil/daftar-ujian', hasilController.getDaftarUjian);
router.get('/hasil/kelas/:exam_id', hasilController.getHasilKelas);
router.get('/hasil/siswa-detail/:student_exam_id', hasilController.getDetailSiswaUjian);
router.get('/hasil/kehadiran/:exam_id', hasilController.getKehadiranUjian);
router.get('/hasil/rekap-global', hasilController.getRekapMatriksGlobal);

// Rute Analisis Butir Soal (Aman karena sudah melewati verifyToken)
router.get('/exams/:exam_id/analysis', analysisCtrl.getAnalysisReport);
router.post('/exams/analysis', analysisCtrl.generateAnalysis);

// KUNCI UNTUK ADMIN
router.delete('/hasil/kelas/reset/:student_exam_id', checkRole('admin'), hasilController.resetUjianSiswa);

router.get('/logs', checkRole('admin'), monitoringController.getAllLogs);
router.delete('/logs/truncate', checkRole('admin'), monitoringController.truncateLogs);

// ==========================================
// 💽 RUTE SYSTEM MAINTENANCE (BACKUP & RESTORE DB)
// ==========================================
// Setup penyimpanan sementara untuk file SQL yang diupload
const uploadTemp = multer({ dest: 'public/uploads/temp/' }); // Pastikan folder public/uploads/temp ada

// Harus diproteksi checkRole('admin') agar guru tidak bisa akses!
router.get('/database/backup', checkRole('admin'), databaseController.backupDatabase);
router.post('/database/restore', checkRole('admin'), uploadTemp.single('file'), databaseController.restoreDatabase);

// ==========================================
// --- RUTE HASIL UJIAN ---
// ==========================================
router.get('/hasil/daftar-ujian', hasilController.getDaftarUjian);
router.get('/hasil/kelas/:exam_id', hasilController.getHasilKelas);
router.get('/hasil/siswa-detail/:student_exam_id', hasilController.getDetailSiswaUjian);
router.get('/hasil/kehadiran/:exam_id', hasilController.getKehadiranUjian);
router.get('/hasil/rekap-global', hasilController.getRekapMatriksGlobal); // <-- TAMBAHKAN BARIS INI


module.exports = router;