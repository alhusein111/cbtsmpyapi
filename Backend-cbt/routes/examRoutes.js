const express = require('express');
const router = express.Router();
const {
    getExams,
    getExamById,
    createExam,
    exportNilaiExcel,
    updateExam,
    bulkUpdateSchedule,
    deleteExam
} = require('../controllers/examController');
const { getQuestionsByExam } = require('../controllers/questionController');
const { verifyToken } = require('../middlewares/authMiddleware');

router.get('/', verifyToken, getExams);
router.post('/', verifyToken, createExam);

// Rute spesifik dan nested diletakkan SEBELUM /:id
router.put('/bulk-schedule', verifyToken, bulkUpdateSchedule);
router.get('/export/:exam_id', verifyToken, exportNilaiExcel);
router.get('/:examId/questions', verifyToken, getQuestionsByExam);

// Rute dengan parameter /:id diletakkan di PALING BAWAH
router.get('/:id', verifyToken, getExamById);
router.put('/:id', verifyToken, updateExam);
router.delete('/:id', verifyToken, deleteExam);

module.exports = router;