const express = require('express');
const router = express.Router();
const {
    getCetakRaport,
    cekKelengkapanNilai,
    getCetakRaportSekelas,
    getMonitoringProgres,
    getMonitoringDetailKelas,
    getMapelRaportSettings,
    saveMapelRaportSettings
} = require('../controllers/raportController');
const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

router.get('/cetak', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getCetakRaport);
router.get('/kelengkapan', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), cekKelengkapanNilai);
router.get('/cetak-sekelas', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getCetakRaportSekelas);
router.get('/monitoring', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getMonitoringProgres);
router.get('/monitoring/kelas/:class_id', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getMonitoringDetailKelas);
router.get('/mapel-settings', verifyToken, checkRole('admin', 'guru', 'kepala_sekolah'), getMapelRaportSettings);
router.put('/mapel-settings', verifyToken, checkRole('admin', 'kepala_sekolah'), saveMapelRaportSettings);

module.exports = router;