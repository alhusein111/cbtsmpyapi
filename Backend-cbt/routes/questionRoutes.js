const express = require('express');
const router = express.Router();

const { 
    tambahSoal, 
    importSoalExcel, 
    importSoalWord,
    uploadGambarMassal, 
    getQuestionsBySubject,
    deleteQuestion, 
    updateSoal,
    duplicateQuestion,
    bulkDeleteQuestions,
    bulkUpdateBobot,
    getQuestionById,
    downloadTemplateWord,
    downloadTemplateExcel
} = require('../controllers/questionController');

const { verifyToken, checkRole } = require('../middlewares/authMiddleware');
const { uploadSoal, uploadExcel, uploadWord, uploadBulkGambar } = require('../middlewares/uploadMiddleware'); 

// --- RUTE API SOAL ---

// Route 0: Download Template Import Soal (WAJIB di atas rute dinamis /:id)
router.get('/template-word', verifyToken, checkRole('admin', 'guru'), downloadTemplateWord);
router.get('/template-excel', verifyToken, checkRole('admin', 'guru'), downloadTemplateExcel);

// Route 1: Tambah Manual + Upload Gambar
router.post('/tambah', verifyToken, checkRole('admin', 'guru'), uploadSoal.any(), tambahSoal);

// Route 2: Import Massal via Excel & Dokumen Word (.docx)
router.post('/import-excel/:examId', verifyToken, checkRole('admin', 'guru'), uploadExcel.single('file_excel'), importSoalExcel);
router.post('/import-word/:examId', verifyToken, checkRole('admin', 'guru'), uploadWord.single('file_word'), importSoalWord);

// Route 3: Upload Banyak Gambar Sekaligus
router.post('/upload-gambar-massal', verifyToken, checkRole('admin', 'guru'), uploadBulkGambar.array('gambar_massal', 50), uploadGambarMassal);

// Route 4: Operasi Massal (Hapus Terpilih & Atur Bobot Massal) — Letakkan SEBELUM /:id
router.post('/bulk-delete', verifyToken, checkRole('admin', 'guru'), bulkDeleteQuestions);
router.put('/bulk-bobot', verifyToken, checkRole('admin', 'guru'), bulkUpdateBobot);

// Route 5: Ambil Soal Berdasarkan Mata Pelajaran
router.get('/mapel/:subject_id', verifyToken, checkRole('admin', 'guru'), getQuestionsBySubject);

// Route 6: Duplikat 1 Soal beserta Opsi / Pasangan / Kunci Essay-nya
router.post('/:id/duplicate', verifyToken, checkRole('admin', 'guru'), duplicateQuestion);

// Route 7: Ambil DETAIL 1 SOAL untuk fitur EDIT
router.get('/:id', verifyToken, checkRole('admin', 'guru'), getQuestionById);

// Route 8: Update Soal
router.put('/:id', verifyToken, checkRole('admin', 'guru'), uploadSoal.any(), updateSoal);

// Route 9: Hapus Soal
router.delete('/:id', verifyToken, checkRole('admin', 'guru'), deleteQuestion); 

module.exports = router;