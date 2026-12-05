const express = require('express');
const router = express.Router();

const { 
    prefetchSoal,
    mulaiUjian, 
    syncAnswers,
    getSoalByNomor, 
    saveJawaban, 
    getNavigasiSoal, 
    selesaiUjian,
    lockSesiUjian 
} = require('../controllers/studentExamController'); 

const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

// Endpoint pra-unduh & pembaruan paket soal sebelum ujian dimulai (Method: GET)
router.get('/:exam_id/prefetch', verifyToken, checkRole('siswa'), prefetchSoal);

// Endpoint untuk memulai ujian sekaligus mengunduh seluruh soal (Method: POST)
router.post('/start', verifyToken, checkRole('siswa'), mulaiUjian);

// Endpoint batch sync jawaban (Method: PUT)
router.put('/sync-answers', verifyToken, checkRole('siswa'), syncAnswers);

// Endpoint fallback ambil data soal per nomor (Method: GET)
router.get('/:student_exam_id/soal/:nomor_urut', verifyToken, checkRole('siswa'), getSoalByNomor);

// Endpoint fallback simpan jawaban satuan (Method: PUT)
router.put('/save-answer', verifyToken, checkRole('siswa'), saveJawaban);

// Endpoint fallback Peta Navigasi Soal (Method: GET)
router.get('/:student_exam_id/navigasi', verifyToken, checkRole('siswa'), getNavigasiSoal);

// Endpoint untuk mengakhiri ujian & hitung nilai (Method: POST)
router.post('/finish', verifyToken, checkRole('siswa'), selesaiUjian);

// Lock sesi ujian karena pelanggaran (Method: POST)
router.post('/lock-ujian', verifyToken, checkRole('siswa'), lockSesiUjian);

// Endpoint untuk mendapatkan waktu server (Method: GET)
router.get('/server-time', (req, res) => {
    res.json({
        success: true,
        serverTime: new Date().toISOString() 
    });
});

module.exports = router;