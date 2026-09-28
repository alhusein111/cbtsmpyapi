const { getDashboardStats } = require('../utils/statsHelper');
const { insertExamLog } = require('../utils/logger');
const db = require('../config/db');

// --- API PENAMPIL TOKEN (Task 3) ---
const getCurrentTokens = async (req, res) => {
    try {
        const [rows] = await db.query('SELECT token_masuk, token_keluar, last_updated FROM system_tokens WHERE id = 1');
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Token belum digenerate.' });
        }
        res.json({ success: true, data: rows[0] });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// --- FITUR RESET / RESUME: Implementasi Buka Kunci ---
const resetSiswaUjian = async (req, res) => {
    const { student_exam_id } = req.body; 

    // ✅ VALIDASI: Pastikan ID terkirim
    if (!student_exam_id) {
        return res.status(400).json({ success: false, message: 'ID Ujian tidak ditemukan di request.' });
    }

    try {
        // 1. Cari ID siswa BERIKUT NAMA berdasarkan ujian yang terkunci
        const [examRows] = await db.query(`
            SELECT se.siswa_id, u.nama 
            FROM student_exams se 
            JOIN users_siswa u ON se.siswa_id = u.id 
            WHERE se.id = ?`, 
        [student_exam_id]);
        
        if (examRows.length === 0) {
            return res.status(404).json({ success: false, message: 'Data ujian tidak ditemukan.' });
        }

        const siswaId = examRows[0].siswa_id;
        const namaSiswa = examRows[0].nama; // ✅ DAPATKAN NAMA

        // 2. Buka Kunci & Paksa Logout
        await db.query(
            'UPDATE users_siswa SET is_locked = 0, is_login = 0, device_id = NULL WHERE id = ?', 
            [siswaId]
        );

        // 3. Reset Status Ujian jadi 'Login'
        await db.query(
            `UPDATE student_exams SET status = 'Login' WHERE id = ?`, 
            [student_exam_id]
        );

        // ✅ TAMBAHAN: Catat ke tabel exam_logs menggunakan NAMA
        const logText = `Admin membuka kunci ujian (Reset Sesi) untuk [${namaSiswa}]`;
        await db.query(
            `INSERT INTO exam_logs (siswa_id, event, detail, created_at) VALUES (?, 'ADMIN_ACTION', ?, NOW())`,
            [siswaId, logText]
        );

        // 4. Trigger Socket ke Frontend
        const io = req.app.get('io');
        if (io) {
            io.emit(`force_logout:${siswaId}`); 
            io.emit('peserta:update', { id: siswaId, status: 'Login' }); 
            io.emit('stats:refresh');

            // ✅ Kirim log nama ini ke Command Center
            io.to('staff_room').emit('staff:log_new', {
                type: 'ADMIN_ACTION',
                text: logText,
                siswa_id: siswaId,
                time: new Date()
            });
        }

        res.json({ 
            success: true, 
            message: 'Status ujian berhasil di-reset. Kunci dibuka, siswa silahkan login kembali.' 
        });
        
    } catch (error) {
        // ✅ PERBAIKAN: Console log agar mudah di-debug jika terjadi error di server
        console.error('❌ Error di resetSiswaUjian:', error);
        res.status(500).json({ success: false, message: 'Terjadi kesalahan pada server saat membuka kunci.' });
    }
};

const resetLoginDevice = async (req, res) => {
    try {
        const { id } = req.body; // Ini adalah siswa_id

        if (!id) {
            return res.status(400).json({ success: false, message: 'ID Siswa diperlukan.' });
        }

        // Kosongkan device_id, set is_login = 0, is_locked = 0
        const [result] = await db.query(
            'UPDATE users_siswa SET device_id = NULL, is_login = 0, is_locked = 0 WHERE id = ?',
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'Siswa tidak ditemukan.' });
        }

        // (Opsional) Emit socket biar siswa langsung ter-logout dari device lamanya
        const io = req.app.get('io');
        if (io) {
            io.emit(`force_logout:${id}`);
        }

        res.json({ success: true, message: 'Device berhasil di-reset. Siswa bisa login di perangkat baru.' });
    } catch (error) {
        console.error('❌ Error Reset Device:', error);
        res.status(500).json({ success: false, message: 'Server error saat reset device.' });
    }
};


// --- API DASHBOARD ADMIN ---
const getDashboardAdmin = async (req, res) => {
    try {
        // ✅ 1. Panggil Helper Statistik
        const dashboardData = await getDashboardStats(db);

        // ✅ 2. Query tambahan khusus halaman ini (Grafik Batang Nilai)
        const [barData] = await db.query(`
            SELECT m.nama_mapel AS mapel, ROUND(IFNULL(AVG(se.nilai_akhir), 0), 2) AS nilai
            FROM student_exams se
            JOIN exams e ON se.exam_id = e.id
            JOIN subjects m ON e.subject_id = m.id
            WHERE se.status = 'Selesai'
            GROUP BY m.id
        `);

        res.json({
            success: true,
            stats: dashboardData.stats,
            grafik_ujian: dashboardData.grafik_ujian,
            grafik_nilai: barData.length > 0 ? barData : []
        });

    } catch (error) {
        console.error('❌ Error Get Dashboard Admin:', error);
        res.status(500).json({ success: false, message: 'Terjadi kesalahan saat memuat dashboard admin.' });
    }
};

// ============================================================================
// FUNGSI ADMIN: PAKSA SELESAI UJIAN (FORCE FINISH WITH SCORE CALCULATION)
// ============================================================================
const forceFinishUjian = async (req, res) => {
    const { student_exam_id, siswa_id } = req.body;

    if (!student_exam_id || !siswa_id) {
        return res.status(400).json({ success: false, message: 'ID Ujian dan ID Siswa wajib dikirim.' });
    }

    const connection = await db.getConnection();

    try {
        // 1. Cek Sesi Ujian Siswa
        const [examSession] = await connection.query(
            `SELECT se.*, e.id AS exam_id 
             FROM student_exams se 
             JOIN exams e ON se.exam_id = e.id
             WHERE se.id = ? AND se.siswa_id = ?`,
            [student_exam_id, siswa_id]
        );

        if (examSession.length === 0) {
            return res.status(404).json({ success: false, message: 'Sesi ujian siswa tidak ditemukan.' });
        }

        if (examSession[0].status === 'Selesai') {
            return res.status(400).json({ success: false, message: 'Ujian siswa ini sudah dalam status Selesai.' });
        }

        await connection.beginTransaction();

        // 2. Ambil Lembar Jawaban & Detail Soal
        const [dataPenilaian] = await connection.query(`
            SELECT sa.id AS answer_id, sa.question_id, sa.opsi_id AS jawaban_siswa_pg, sa.jawaban_matching AS jawaban_siswa_mj,
                   q.tipe_soal AS question_type, q.bobot
            FROM student_answers sa 
            JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = ?
        `, [student_exam_id]);

        let totalPoinSiswa = 0;
        let totalPoinMaksimal = 0;

        // 3. Kalkulasi Nilai per Soal (Persis seperti studentExamController.js)
        for (const item of dataPenilaian) {
            let poinSoal = 0;
            const bobot = item.bobot || 1; 
            totalPoinMaksimal += bobot;
            const type = item.question_type ? item.question_type.toLowerCase() : '';

            // --- A. OPSI PILIHAN GANDA / BENAR SALAH ---
            if (['pg', 'bs', 'pilihan_ganda', 'benar_salah'].includes(type)) {
                const [kunciPG] = await connection.query(
                    'SELECT id FROM question_options WHERE question_id = ? AND is_correct = 1 LIMIT 1', 
                    [item.question_id]
                );
                
                const kunciBenar = kunciPG.length > 0 ? kunciPG[0].id : null;
                if (item.jawaban_siswa_pg == kunciBenar && kunciBenar !== null) {
                    poinSoal = bobot;
                }
            } 
            // --- B. OPSI MENJODOHKAN (MATCHING) ---
            else if (['mj', 'menjodohkan', 'matching'].includes(type)) {
                const [kunciMJ] = await connection.query(
                    'SELECT kunci_kiri, kunci_kanan FROM question_matchings WHERE question_id = ?', 
                    [item.question_id]
                );
                
                try {
                    const strip = (str) => str ? String(str).replace(/<[^>]*>?/gm, '').trim() : '';
                    const kunciArray = kunciMJ.map(k => `\({strip(k.kunci_kiri)}:\){strip(k.kunci_kanan)}`);
                    
                    const jawabanSiswaStr = item.jawaban_siswa_mj ? String(item.jawaban_siswa_mj) : '';
                    if (jawabanSiswaStr) {
                        const jawabSiswaArray = jawabanSiswaStr.split('|').map(j => j.trim());

                        if (kunciArray.length > 0 && jawabSiswaArray.length > 0) {
                            let benar = 0;
                            jawabSiswaArray.forEach(j => { 
                                if (kunciArray.includes(j)) benar++; 
                            });
                            poinSoal = (benar / kunciArray.length) * bobot; 
                        }
                    }
                } catch (e) { 
                    console.error("❌ Format jawaban matching error saat force finish:", e);
                    poinSoal = 0; 
                }
            }

            // Update poin per butir soal
            const isCorrect = poinSoal === bobot ? 1 : 0;
            await connection.query(
                'UPDATE student_answers SET is_correct = ?, score = ? WHERE id = ?', 
                [isCorrect, poinSoal, item.answer_id]
            );
            
            totalPoinSiswa += poinSoal;
        }

        // 4. Hitung Nilai Akhir & Struk Receipt
        let nilaiAkhir = totalPoinMaksimal > 0 ? (totalPoinSiswa / totalPoinMaksimal) * 100 : 0;
        const receiptCode = 'RCP-' + Date.now() + Math.floor(Math.random() * 1000);

        // 5. Update Status Ujian menjadi 'Selesai'
        await connection.query(
            `UPDATE student_exams 
             SET status = 'Selesai', waktu_selesai_pengerjaan = NOW(), nilai_akhir = ?, receipt_code = ? 
             WHERE id = ?`,
            [nilaiAkhir.toFixed(2), receiptCode, student_exam_id]
        );

        await connection.commit();

        // 6. Ambil Nama Siswa & Catat ke Exam Logs
        const [siswaRows] = await connection.query('SELECT nama FROM users_siswa WHERE id = ?', [siswa_id]);
        const namaSiswa = siswaRows.length > 0 ? siswaRows[0].nama : 'Siswa';
        
        await insertExamLog(
            siswa_id, 
            examSession[0].exam_id, 
            'ADMIN_ACTION', 
            `Ujian dihentikan paksa oleh Admin (Siswa: \({namaSiswa} | Nilai:\){nilaiAkhir.toFixed(2)})`
        );

        // 7. Socket.io Events
        const io = req.app.get('io');
        if (io) {
            // A. Tendang/Selesaikan UI Siswa secara realtime
            io.emit('exam:force_finished', { 
                siswa_id: siswa_id, 
                student_exam_id: student_exam_id 
            }); 

            // B. Update Dashboard & Live Monitoring Admin
            const dashboardData = await getDashboardStats(connection);
            if (dashboardData) {
                io.emit('dashboard:update', dashboardData);
                io.emit('stats:update', dashboardData.stats);
            }

            io.emit('peserta:update', { 
                id: siswa_id.toString(), 
                status: 'Selesai',
                progress: 100,
                sisaWaktu: '-'
            }); 

            const timeNow = new Date().toLocaleTimeString('en-US', { hour12: true, hour: '2-digit', minute: '2-digit' });
            io.emit('log:new', {
                id: Date.now(),
                type: 'warning',
                text: `Admin menghentikan ujian ${namaSiswa} secara paksa.`,
                time: timeNow
            });

            io.emit('stats:refresh');
        }

        return res.json({ 
            success: true, 
            message: `Ujian \({namaSiswa} berhasil dihentikan secara paksa. Nilai (\){nilaiAkhir.toFixed(2)}) berhasil tersimpan.`,
            data: { nilai_akhir: nilaiAkhir.toFixed(2), receipt_code: receiptCode }
        });

    } catch (error) {
        if (connection && connection.rollback) await connection.rollback();
        console.error('❌ Error di forceFinishUjian:', error);
        return res.status(500).json({ success: false, message: 'Terjadi kesalahan server saat memaksa selesai ujian.' });
    } finally {
        if (connection) connection.release();
    }
};

module.exports = { 
    getCurrentTokens, 
    resetSiswaUjian, 
    getDashboardAdmin,
    resetLoginDevice,
    forceFinishUjian // 🔥 Tambahkan ini di sini
};