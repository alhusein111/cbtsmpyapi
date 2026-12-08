const express = require('express');
const router = express.Router();
const {
    getHomeroomTeachers,
    assignHomeroomTeacher,
    removeHomeroomTeacher,
    getMyHomeroomClasses,
    getHomeroomData,
    saveHomeroomData,
    getLegerData,
    getExtracurricularList,
    getStudentExtracurriculars,
    saveStudentExtracurriculars,
    getStudentAchievements,
    addStudentAchievement,
    deleteStudentAchievement
} = require('../controllers/homeroomController');
const { verifyToken, checkRole } = require('../middlewares/authMiddleware');

// Plotting Wali Kelas
router.get('/teachers', verifyToken, getHomeroomTeachers);
router.post('/teachers', verifyToken, checkRole('admin'), assignHomeroomTeacher);
router.delete('/teachers/:id', verifyToken, checkRole('admin'), removeHomeroomTeacher);
router.get('/my-classes', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), getMyHomeroomClasses);

// Kewalian (Absensi, Catatan, Keputusan)
router.get('/data', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), getHomeroomData);
router.post('/data', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), saveHomeroomData);

// Leger / DKN
router.get('/leger', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), getLegerData);

// Ekstrakurikuler
router.get('/ekskul/list', verifyToken, getExtracurricularList);
router.get('/ekskul/student', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), getStudentExtracurriculars);
router.post('/ekskul/student', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), saveStudentExtracurriculars);

// Prestasi Siswa
router.get('/achievements', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), getStudentAchievements);
router.post('/achievements', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), addStudentAchievement);
router.delete('/achievements/:id', verifyToken, checkRole('guru', 'admin', 'kepala_sekolah'), deleteStudentAchievement);

module.exports = router;