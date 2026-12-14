const express = require('express');
const router = express.Router();
const multer = require('multer');

// Setup multer untuk membaca file di memory (tanpa disimpan ke disk)
const upload = multer({ storage: multer.memoryStorage() });

// Import Controller
const { 
    getSiswa, createSiswa, updateSiswa, deleteSiswa, importSiswaExcel, upgradeClass 
} = require('../controllers/siswaController');

// Import Middleware Keamanan
const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

// Rute Kenaikan/Pindah Kelas Massal (Posisikan SEBELUM rute /:id)
router.put('/upgrade-class', verifyToken, checkRole('admin'), upgradeClass);

// Rute CRUD Siswa
router.get('/', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getSiswa);
router.post('/', verifyToken, checkRole('admin'), createSiswa);
router.put('/:id', verifyToken, checkRole('admin'), updateSiswa);
router.delete('/:id', verifyToken, checkRole('admin'), deleteSiswa);

// Rute Import Excel
router.post('/import', verifyToken, checkRole('admin'), upload.single('file'), importSiswaExcel);

module.exports = router;