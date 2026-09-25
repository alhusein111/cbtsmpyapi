const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');

// 1. IMPORT CONTROLLER (Tambahkan getActiveSettings & setActiveExamType)
const { 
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
    getActiveSettings,   // 👈 TAMBAHAN BARU
    setActiveExamType    // 👈 TAMBAHAN BARU
} = require('../controllers/settingsController');

const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

// ==========================================
// ⚙️ KONFIGURASI MULTER UNTUK UPLOAD LOGO
// ==========================================
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'public/uploads/logos/'); 
    },
    filename: function (req, file, cb) {
        cb(null, 'logo-' + Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

// ==========================================
// 🏫 ROUTE PENGATURAN GLOBAL (SEKOLAH & KEPSEK)
// ==========================================
router.get('/', getGlobalSettings); 
router.post('/', verifyToken, checkRole('admin'), upload.single('logo_sekolah'), saveGlobalSettings);

// ==========================================
// 🎯 ROUTE PENGATURAN AKTIF & TIPE UJIAN (BARU)
// ==========================================
// Get status aktif (Tahun Ajaran & Tipe Ujian Aktif) - Dipakai untuk Default Filter Frontend
router.get('/aktif', verifyToken, getActiveSettings);

// Set Tipe Ujian Aktif (Hanya bisa dilakukan oleh Admin)
router.put('/ujian/:id/aktif', verifyToken, checkRole('admin'), setActiveExamType);

// ==========================================
// 📊 ROUTE MASTER KKM
// ==========================================
router.get('/kkm', verifyToken, getKkmSettings);
router.post('/kkm', verifyToken, checkRole('admin'), saveKkmSetting);
router.put('/kkm/:id', verifyToken, checkRole('admin'), updateKkmSetting);
router.delete('/kkm/:id', verifyToken, checkRole('admin'), deleteKkmSetting);

// ==========================================
// 🧑‍🏫 ROUTE MASTER WALI KELAS
// ==========================================
router.get('/wali-kelas', verifyToken, getHomeroomTeachers);
router.post('/wali-kelas', verifyToken, checkRole('admin'), saveHomeroomTeacher);

// ==========================================
// 📅 ROUTE PENGATURAN TANGGAL CETAK RAPOR
// ==========================================
router.get('/raport-dates', verifyToken, getReportDates);
router.post('/raport-dates', verifyToken, checkRole('admin'), saveReportDate);
router.put('/raport-dates/:id', verifyToken, checkRole('admin'), updateReportDate);
router.delete('/raport-dates/:id', verifyToken, checkRole('admin'), deleteReportDate);

module.exports = router;