const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');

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
    getActiveSettings,
    setActiveExamType
} = require('../controllers/settingsController');

const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

// ==========================================
// ⚙️ KONFIGURASI MULTER UNTUK UPLOAD LOGO
// ==========================================
const uploadDir = 'public/uploads/logos/';
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const allowedMimeTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const allowedExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, 'logo-' + Date.now() + ext);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 2 * 1024 * 1024 }, // Maksimal 2 MB
    fileFilter: function (req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase();
        if (allowedMimeTypes.has(file.mimetype) && allowedExtensions.has(ext)) {
            return cb(null, true);
        }
        cb(new Error('Format logo tidak didukung. Gunakan file PNG, JPG, JPEG, atau WEBP (maks. 2 MB).'));
    }
});

const handleLogoUpload = (req, res, next) => {
    upload.single('logo_sekolah')(req, res, (err) => {
        if (err) {
            return res.status(400).json({ success: false, message: err.message });
        }
        next();
    });
};

// ==========================================
// 🏫 ROUTE PENGATURAN GLOBAL (SEKOLAH & KEPSEK)
// ==========================================
router.get('/', getGlobalSettings);
router.post('/', verifyToken, checkRole('admin'), handleLogoUpload, saveGlobalSettings);

// ==========================================
// 🎯 ROUTE PENGATURAN AKTIF & TIPE UJIAN
// ==========================================
router.get('/aktif', verifyToken, getActiveSettings);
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