const express = require('express');
const router = express.Router();

const { 
    tambahSoal, 
    importSoalExcel, 
    uploadGambarMassal, 
    getQuestionsBySubject,
    deleteQuestion, 
    updateSoal,
    getQuestionById 
    // getQuestionsByExam dihapus dari sini karena sudah dilayani di examRoutes.js
} = require('../controllers/questionController');

const { verifyToken, checkRole } = require('../middlewares/authMiddleware');
const { uploadSoal, uploadExcel, uploadBulkGambar } = require('../middlewares/uploadMiddleware'); 

// --- RUTE API SOAL ---

// Route 1: Tambah Manual + Upload Gambar
router.post('/tambah', verifyToken, checkRole('admin', 'guru'), uploadSoal.any(), tambahSoal);

// Route 2: Import Massal via Excel
router.post('/import-excel/:examId', verifyToken, checkRole('admin', 'guru'), uploadExcel.single('file_excel'), importSoalExcel);

// Route 3: Upload Banyak Gambar Sekaligus
router.post('/upload-gambar-massal', verifyToken, checkRole('admin', 'guru'), uploadBulkGambar.array('gambar_massal', 50), uploadGambarMassal);

// Route 4: Ambil Soal Berdasarkan Mata Pelajaran
router.get('/mapel/:subject_id', verifyToken, checkRole('admin', 'guru'), getQuestionsBySubject);

// Route 5: Ambil DETAIL 1 SOAL untuk fitur EDIT
router.get('/:id', verifyToken, checkRole('admin', 'guru'), getQuestionById);

// Route 6: Update Soal
router.put('/:id', verifyToken, checkRole('admin', 'guru'), uploadSoal.any(), updateSoal);

// Route 7: Hapus Soal (Selalu letakkan Delete di urutan bawah operasi ID)
router.delete('/:id', verifyToken, checkRole('admin', 'guru'), deleteQuestion); 

module.exports = router;