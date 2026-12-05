const express = require('express');
const router = express.Router();
const { getDashboardSiswa, getWeeklyExamsSiswa } = require('../controllers/studentDashboardController');
const { verifyToken, checkRole, checkSiswaActive } = require('../middlewares/authMiddleware');

// Endpoint Khusus untuk Auto-Check Status dari Frontend
router.get('/check-status', verifyToken, checkRole('siswa'), checkSiswaActive, (req, res) => {
    res.json({ success: true, active: true });
});

// Endpoint Dashboard Siswa
router.get('/dashboard', verifyToken, checkRole('siswa'), checkSiswaActive, getDashboardSiswa);

// Endpoint Jadwal Ujian Hari Ini
router.get('/exams', verifyToken, checkRole('siswa'), checkSiswaActive, getDashboardSiswa);

// Endpoint Jadwal Ujian 1 Minggu Penuh (Untuk Popup Download Soal)
router.get('/exams/weekly', verifyToken, checkRole('siswa'), checkSiswaActive, getWeeklyExamsSiswa);

module.exports = router;