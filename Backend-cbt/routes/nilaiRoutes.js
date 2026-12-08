const express = require('express');
const router = express.Router();
const {
    getAksesPenilaian,
    getNilaiKelas,
    simpanNilaiGuru,
    simpanNilaiBulk,
    terapkanTpMassal
} = require('../controllers/nilaiController');
const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

router.get('/akses', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getAksesPenilaian);
router.get('/kelas', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getNilaiKelas);
router.post('/simpan', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), simpanNilaiGuru);
router.post('/simpan-bulk', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), simpanNilaiBulk);
router.post('/terapkan-tp-massal', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), terapkanTpMassal);

module.exports = router;