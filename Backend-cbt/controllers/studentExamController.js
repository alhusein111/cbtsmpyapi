const { getDashboardStats } = require('../utils/statsHelper');
const db = require('../config/db');
const { insertExamLog } = require('../utils/logger');

const shuffleArray = (array) => {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
};

const getFixImageUrl = () => {
    const baseUrl = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
    return (path) => {
        if (!path) return null;
        if (path.startsWith('http') || path.startsWith('data:image')) return path;
        return path.startsWith('/') ? `${baseUrl}${path}` : `${baseUrl}/${path}`;
    };
};

// Helper: Cek apakah classId siswa terdaftar dalam kelas_peserta ujian
const isClassAllowed = (kelasPesertaRaw, studentClassId) => {
    try {
        const parsed = typeof kelasPesertaRaw === 'string' ? JSON.parse(kelasPesertaRaw) : kelasPesertaRaw;
        return Array.isArray(parsed) && parsed.some(k => String(k) === String(studentClassId));
    } catch (e) {
        return false;
    }
};

// Helper: Evaluasi jadwal ujian server-side (BELUM_MULAI | BERLANGSUNG | BERAKHIR)
const evaluateExamSchedule = (exam) => {
    if (!exam || !exam.tanggal_ujian || !exam.waktu_mulai) {
        return { state: 'BERLANGSUNG', dateStr: null };
    }

    try {
        const datePart = exam.tanggal_ujian instanceof Date
            ? `${exam.tanggal_ujian.getFullYear()}-${String(exam.tanggal_ujian.getMonth() + 1).padStart(2, '0')}-${String(exam.tanggal_ujian.getDate()).padStart(2, '0')}`
            : String(exam.tanggal_ujian).split('T')[0];

        const [year, month, day] = datePart.split('-').map(Number);
        const [startH, startM, startS = 0] = String(exam.waktu_mulai).split(':').map(Number);
        const startDt = new Date(year, month - 1, day, startH, startM, startS);
        const now = new Date();

        if (now < startDt) {
            return { state: 'BELUM_MULAI', dateStr: datePart };
        }

        if (exam.waktu_selesai) {
            const [endH, endM, endS = 59] = String(exam.waktu_selesai).split(':').map(Number);
            const endDt = new Date(year, month - 1, day, endH, endM, endS);
            if (now > endDt) {
                return { state: 'BERAKHIR', dateStr: datePart };
            }
        }

        return { state: 'BERLANGSUNG', dateStr: datePart };
    } catch (e) {
        return { state: 'BERLANGSUNG', dateStr: null };
    }
};

// Helper: Ambil seluruh paket soal + opsi + jawaban tersimpan siswa dalam 1x query batch
const buildFullExamPayload = async (connection, studentExamId) => {
    const fixImageUrl = getFixImageUrl();

    const [answerRows] = await connection.query(
        `SELECT sa.nomor_urut, sa.question_id, sa.opsi_id, sa.jawaban_matching, sa.is_doubt,
                q.teks_soal, q.gambar_soal, q.tipe_soal
         FROM student_answers sa
         JOIN questions q ON sa.question_id = q.id
         WHERE sa.student_exam_id = ?
         ORDER BY sa.nomor_urut ASC`,
        [studentExamId]
    );

    if (answerRows.length === 0) return [];

    const questionIds = answerRows.map(r => r.question_id);
    const placeholders = questionIds.map(() => '?').join(',');

    const [allOptions] = await connection.query(
        `SELECT id, question_id, teks_opsi, gambar_opsi 
         FROM question_options 
         WHERE question_id IN (${placeholders})`,
        questionIds
    );

    const [allMatchings] = await connection.query(
        `SELECT id, question_id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan 
         FROM question_matchings 
         WHERE question_id IN (${placeholders})`,
        questionIds
    );

    const optionsByQuestion = {};
    allOptions.forEach(opt => {
        if (!optionsByQuestion[opt.question_id]) optionsByQuestion[opt.question_id] = [];
        optionsByQuestion[opt.question_id].push({
            id: opt.id,
            teks_opsi: opt.teks_opsi,
            gambar_opsi: fixImageUrl(opt.gambar_opsi)
        });
    });

    const matchingsByQuestion = {};
    allMatchings.forEach(m => {
        if (!matchingsByQuestion[m.question_id]) matchingsByQuestion[m.question_id] = [];
        matchingsByQuestion[m.question_id].push({
            id: m.id,
            kunci_kiri: m.kunci_kiri,
            kunci_kanan: m.kunci_kanan,
            gambar_kiri: fixImageUrl(m.gambar_kiri),
            gambar_kanan: fixImageUrl(m.gambar_kanan)
        });
    });

    return answerRows.map(row => {
        const tipe = (row.tipe_soal || 'PG').toUpperCase();
        let pilihan = [];

        if (tipe === 'MJ' || tipe === 'MATCHING' || tipe === 'MENJODOHKAN') {
            pilihan = matchingsByQuestion[row.question_id] || [];
        } else {
            pilihan = shuffleArray(optionsByQuestion[row.question_id] || []);
        }

        return {
            nomor_urut: row.nomor_urut,
            tipe_soal: row.tipe_soal,
            soal: {
                id: row.question_id,
                teks_soal: row.teks_soal,
                gambar_soal: fixImageUrl(row.gambar_soal)
            },
            pilihan,
            jawaban_tersimpan: {
                opsi_id: row.opsi_id || null,
                jawaban_matching: row.jawaban_matching || null
            },
            ragu_ragu: row.is_doubt === 1
        };
    });
};

// ============================================================================
// 0. PRA-UNDUH & UPDATE PAKET SOAL SEBELUM UJIAN DIMULAI (STATUS 'Login', TANPA TIMER)
// ============================================================================
const prefetchSoal = async (req, res) => {
    const { exam_id } = req.params;
    const siswaId = req.user.id;

    if (!exam_id) {
        return res.status(400).json({ success: false, message: 'ID Ujian tidak valid.' });
    }

    const connection = await db.getConnection();

    try {
        const [siswaData] = await connection.query(`
            SELECT us.class_id, us.nama AS nama_siswa, us.nis, us.no_peserta, c.nama_kelas 
            FROM users_siswa us
            LEFT JOIN classes c ON CAST(us.class_id AS CHAR) = CAST(c.id AS CHAR)
            WHERE us.id = ?
        `, [siswaId]);

        if (siswaData.length === 0) {
            return res.status(404).json({ success: false, message: 'Data siswa tidak ditemukan.' });
        }

        const siswa = siswaData[0];

        const [examData] = await connection.query(`
            SELECT e.id, e.subject_id, e.kelas_peserta, e.tanggal_ujian, e.waktu_mulai, e.waktu_selesai,
                   e.durasi, e.min_work_time,
                   et.nama_ujian AS jenis_ujian, s.nama_mapel
            FROM exams e
            LEFT JOIN exam_types et ON e.exam_type_id = et.id
            LEFT JOIN subjects s ON e.subject_id = s.id
            WHERE e.id = ? AND e.is_active = 1
        `, [exam_id]);

        if (examData.length === 0 || !isClassAllowed(examData[0].kelas_peserta, siswa.class_id)) {
            return res.status(404).json({ success: false, message: 'Jadwal ujian tidak ditemukan atau bukan untuk kelas Anda.' });
        }

        const exam = examData[0];
        const schedule = evaluateExamSchedule(exam);

        if (schedule.state === 'BERAKHIR') {
            return res.status(403).json({
                success: false,
                message: 'Waktu ujian untuk jadwal ini sudah berakhir. Paket soal tidak dapat diunduh lagi.'
            });
        }

        const [existing] = await connection.query(
            'SELECT id, status, last_question_id FROM student_exams WHERE siswa_id = ? AND exam_id = ?',
            [siswaId, exam_id]
        );

        let studentExamId;

        if (existing.length > 0) {
            if (['Selesai', 'Terkunci'].includes(existing[0].status)) {
                return res.status(403).json({
                    success: false,
                    message: `Status ujian Anda sudah ${existing[0].status}.`
                });
            }
            studentExamId = existing[0].id;

            // Sinkronkan jika ada penambahan soal baru oleh guru pada bank soal ujian ini
            const [allBankQ] = await connection.query('SELECT id FROM questions WHERE exam_id = ?', [exam_id]);
            const [existingAnsQ] = await connection.query(
                'SELECT question_id, nomor_urut FROM student_answers WHERE student_exam_id = ? ORDER BY nomor_urut ASC',
                [studentExamId]
            );
            const existingSet = new Set(existingAnsQ.map(r => r.question_id));
            const newQuestions = allBankQ.filter(q => !existingSet.has(q.id));

            if (newQuestions.length > 0) {
                let nextNo = existingAnsQ.length > 0 ? Math.max(...existingAnsQ.map(r => r.nomor_urut)) + 1 : 1;
                const extraValues = shuffleArray(newQuestions).map(q => [studentExamId, q.id, nextNo++]);
                await connection.query(
                    'INSERT INTO student_answers (student_exam_id, question_id, nomor_urut) VALUES ?',
                    [extraValues]
                );
            }
        } else {
            await connection.beginTransaction();

            // Gunakan status valid ENUM 'Login' dan waktu_mulai_pengerjaan = NULL (timer belum mulai)
            const [resHeader] = await connection.query(
                `INSERT INTO student_exams (siswa_id, exam_id, status, waktu_mulai_pengerjaan) 
                 VALUES (?, ?, 'Login', NULL)`,
                [siswaId, exam_id]
            );
            studentExamId = resHeader.insertId;

            const [questions] = await connection.query(
                'SELECT id FROM questions WHERE exam_id = ?',
                [exam_id]
            );

            if (questions.length === 0) {
                await connection.rollback();
                return res.status(404).json({ success: false, message: 'Bank soal untuk jadwal ini masih kosong.' });
            }

            const shuffled = shuffleArray(questions);
            const values = shuffled.map((q, i) => [studentExamId, q.id, i + 1]);

            await connection.query(
                'INSERT INTO student_answers (student_exam_id, question_id, nomor_urut) VALUES ?',
                [values]
            );

            await connection.commit();
        }

        const daftarSoal = await buildFullExamPayload(connection, studentExamId);

        return res.json({
            success: true,
            message: 'Paket soal berhasil diunduh ke perangkat.',
            data: {
                student_exam_id: studentExamId,
                siswa_id: siswaId,
                exam_id: Number(exam_id),
                last_question_id: existing[0]?.last_question_id || null,
                sisa_waktu: exam.durasi * 60,
                daftar_soal: daftarSoal,
                jenis_ujian: exam.jenis_ujian,
                nama_mapel: exam.nama_mapel,
                nama_siswa: siswa.nama_siswa,
                nis: siswa.nis,
                no_peserta: siswa.no_peserta,
                kelas: siswa.nama_kelas,
                tanggal_ujian: schedule.dateStr || exam.tanggal_ujian,
                waktu_mulai: exam.waktu_mulai,
                waktu_selesai: exam.waktu_selesai,
                durasi: exam.durasi,
                durasi_total: exam.durasi * 60,
                min_work_time: exam.min_work_time
            }
        });
    } catch (error) {
        if (connection && connection.rollback) await connection.rollback();
        console.error('❌ Error Prefetch Soal:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal mengunduh paket soal.' });
    } finally {
        if (connection) connection.release();
    }
};

// ============================================================================
// 1. MULAI / LANJUTKAN UJIAN (SEKALI DOWNLOAD + UPDATE VERSI SOAL TERBARU)
// ============================================================================
const mulaiUjian = async (req, res) => {
    const { exam_id } = req.body;
    const siswaId = req.user.id;

    if (!exam_id) {
        return res.status(400).json({ success: false, message: 'ID Ujian tidak ditemukan di Body!' });
    }

    const connection = await db.getConnection();

    try {
        const [siswaData] = await connection.query(`
            SELECT us.class_id, us.nama AS nama_siswa, us.nis, us.no_peserta, c.nama_kelas 
            FROM users_siswa us
            LEFT JOIN classes c ON CAST(us.class_id AS CHAR) = CAST(c.id AS CHAR)
            WHERE us.id = ?
        `, [siswaId]);

        if (siswaData.length === 0) throw new Error("Data siswa tidak ditemukan.");

        const siswa = siswaData[0];

        const [examData] = await connection.query(`
            SELECT e.id, e.subject_id, e.kelas_peserta, e.tanggal_ujian, e.waktu_mulai, e.waktu_selesai,
                   e.durasi, e.min_work_time,
                   et.nama_ujian AS jenis_ujian, s.nama_mapel
            FROM exams e
            LEFT JOIN exam_types et ON e.exam_type_id = et.id
            LEFT JOIN subjects s ON e.subject_id = s.id
            WHERE e.id = ? AND e.is_active = 1
        `, [exam_id]);

        if (examData.length === 0 || !isClassAllowed(examData[0].kelas_peserta, siswa.class_id)) {
            return res.status(404).json({ success: false, message: 'Ujian tidak aktif, ID salah, atau Anda bukan peserta ujian ini!' });
        }

        const exam = examData[0];
        const schedule = evaluateExamSchedule(exam);

        if (schedule.state === 'BELUM_MULAI') {
            return res.status(403).json({
                success: false,
                message: `Ujian belum dimulai. Jadwal mulai pukul ${String(exam.waktu_mulai).substring(0, 5)} WIB.`
            });
        }

        const headerInfo = {
            siswa_id: siswaId,
            exam_id: Number(exam_id),
            jenis_ujian: exam.jenis_ujian,
            nama_mapel: exam.nama_mapel,
            nama_siswa: siswa.nama_siswa,
            nis: siswa.nis,
            no_peserta: siswa.no_peserta,
            kelas: siswa.nama_kelas,
            tanggal_ujian: schedule.dateStr || exam.tanggal_ujian,
            waktu_mulai: exam.waktu_mulai,
            waktu_selesai: exam.waktu_selesai,
            durasi: exam.durasi,
            durasi_total: exam.durasi * 60,
            min_work_time: exam.min_work_time
        };

        const [existing] = await connection.query(
            'SELECT id, status, waktu_mulai_pengerjaan, last_question_id FROM student_exams WHERE siswa_id = ? AND exam_id = ?',
            [siswaId, exam_id]
        );

        if (existing.length > 0) {
            if (['Selesai', 'Terkunci'].includes(existing[0].status)) {
                return res.status(403).json({
                    success: false,
                    message: `Anda tidak dapat masuk. Status ujian Anda saat ini: ${existing[0].status}`
                });
            }

            const isFirstStartFromPrefetch =
                !existing[0].waktu_mulai_pengerjaan ||
                ['Login', 'Belum Login'].includes(existing[0].status);

            // Jika jadwal sudah berakhir dan siswa belum pernah mulai mengerjakan (baru pra-unduh), blokir akses masuk
            if (schedule.state === 'BERAKHIR' && isFirstStartFromPrefetch) {
                return res.status(403).json({
                    success: false,
                    expired: true,
                    message: 'Waktu ujian telah berakhir! Anda tidak dapat memulai ujian yang sudah melewati batas jadwal.'
                });
            }

            if (isFirstStartFromPrefetch) {
                await connection.query(
                    'UPDATE student_exams SET status = "Mengerjakan", waktu_mulai_pengerjaan = NOW() WHERE id = ?',
                    [existing[0].id]
                );
            } else {
                await connection.query(
                    'UPDATE student_exams SET status = "Mengerjakan" WHERE id = ?',
                    [existing[0].id]
                );
            }

            let sisaWaktu = exam.durasi * 60;
            if (schedule.state === 'BERAKHIR') {
                // Jika masuk kembali setelah waktu jadwal habis untuk mengirim jawaban tertunda, set sisaWaktu = 0
                sisaWaktu = 0;
            } else if (!isFirstStartFromPrefetch && existing[0].waktu_mulai_pengerjaan) {
                const waktuMulaiDB = new Date(existing[0].waktu_mulai_pengerjaan);
                const selisihDetik = Math.floor((new Date() - waktuMulaiDB) / 1000);
                sisaWaktu = Math.max(0, (exam.durasi * 60) - selisihDetik);
            }

            const daftarSoal = await buildFullExamPayload(connection, existing[0].id);

            await insertExamLog(
                siswaId,
                exam_id,
                isFirstStartFromPrefetch ? 'EXAM_START' : 'EXAM_RESUME',
                isFirstStartFromPrefetch
                    ? `${siswa.nama_siswa} memulai pengerjaan ujian`
                    : `${siswa.nama_siswa} kembali masuk (melanjutkan) pengerjaan ujian`
            );

            const io = req.app.get('io');
            if (io) {
                io.to('staff_room').emit('peserta:update', { siswa_id: siswaId, status: 'Mengerjakan' });
                io.to('staff_room').emit('stats:refresh');
            }

            return res.json({
                success: true,
                message: isFirstStartFromPrefetch ? 'Ujian berhasil dimulai' : 'Melanjutkan ujian...',
                data: {
                    student_exam_id: existing[0].id,
                    last_question_id: existing[0].last_question_id,
                    sisa_waktu: sisaWaktu,
                    schedule_expired: schedule.state === 'BERAKHIR',
                    daftar_soal: daftarSoal,
                    ...headerInfo
                }
            });
        }

        // Jika belum ada record sama sekali dan jadwal sudah berakhir, tolak memulai ujian baru
        if (schedule.state === 'BERAKHIR') {
            return res.status(403).json({
                success: false,
                expired: true,
                message: 'Waktu ujian telah berakhir! Anda tidak dapat memulai ujian ini.'
            });
        }

        await connection.beginTransaction();

        const [resHeader] = await connection.query(
            `INSERT INTO student_exams (siswa_id, exam_id, status, waktu_mulai_pengerjaan) 
             VALUES (?, ?, 'Mengerjakan', NOW())`,
            [siswaId, exam_id]
        );

        const newId = resHeader.insertId;

        const [questions] = await connection.query(
            'SELECT id FROM questions WHERE exam_id = ?',
            [exam_id]
        );

        if (questions.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Bank soal untuk jadwal ujian ini masih kosong!' });
        }

        const shuffled = shuffleArray(questions);
        const values = shuffled.map((q, i) => [newId, q.id, i + 1]);

        await connection.query(
            'INSERT INTO student_answers (student_exam_id, question_id, nomor_urut) VALUES ?',
            [values]
        );

        await connection.commit();

        const daftarSoal = await buildFullExamPayload(connection, newId);

        await insertExamLog(siswaId, exam_id, 'EXAM_START', `${siswa.nama_siswa} memulai pengerjaan ujian`);

        const io = req.app.get('io');
        if (io) {
            io.to('staff_room').emit('peserta:update', { siswa_id: siswaId, status: 'Mengerjakan' });
            io.to('staff_room').emit('stats:refresh');
        }

        return res.json({
            success: true,
            message: 'Ujian berhasil dimulai',
            data: {
                student_exam_id: newId,
                last_question_id: null,
                sisa_waktu: exam.durasi * 60,
                schedule_expired: false,
                daftar_soal: daftarSoal,
                ...headerInfo
            }
        });

    } catch (error) {
        if (connection && connection.rollback) await connection.rollback();
        console.error('❌ ERROR FATAL MULAI UJIAN:', error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        if (connection) connection.release();
    }
};

// ============================================================================
// 2. BATCH SYNC JAWABAN (RINGAN CPU & REAL-TIME KE LIVE MONITORING)
// ============================================================================
const syncAnswers = async (req, res) => {
    const siswaId = req.user.id;
    const { student_exam_id, answers, last_question_id } = req.body;

    if (!student_exam_id || !Array.isArray(answers)) {
        return res.status(400).json({ success: false, message: 'Payload sinkronisasi tidak valid.' });
    }

    if (answers.length === 0) {
        return res.json({ success: true, message: 'Tidak ada perubahan untuk disinkronkan.' });
    }

    const connection = await db.getConnection();

    try {
        const [examSession] = await connection.query(
            `SELECT se.status, se.waktu_mulai_pengerjaan, e.is_active 
             FROM student_exams se
             JOIN exams e ON se.exam_id = e.id
             WHERE se.id = ? AND se.siswa_id = ?`,
            [student_exam_id, siswaId]
        );

        if (examSession.length === 0) return res.status(403).json({ success: false, message: 'Sesi ujian tidak valid.' });
        if (examSession[0].is_active === 0) return res.status(403).json({ success: false, message: 'Ujian dinonaktifkan Admin.' });
        if (!['Mengerjakan', 'Login', 'Belum Login'].includes(examSession[0].status)) {
            return res.status(403).json({ success: false, message: `Status ujian: ${examSession[0].status}` });
        }

        await connection.beginTransaction();

        if (['Login', 'Belum Login'].includes(examSession[0].status)) {
            await connection.query(
                `UPDATE student_exams 
                 SET status = 'Mengerjakan', waktu_mulai_pengerjaan = IFNULL(waktu_mulai_pengerjaan, NOW()) 
                 WHERE id = ?`,
                [student_exam_id]
            );
        }

        for (const ans of answers) {
            if (!ans.question_id) continue;
            const doubtValue = (ans.is_doubt === true || ans.is_doubt === 'true' || ans.is_doubt === 1) ? 1 : 0;
            let finalMatching = null;
            if (ans.jawaban_matching) {
                finalMatching = typeof ans.jawaban_matching === 'object'
                    ? JSON.stringify(ans.jawaban_matching)
                    : String(ans.jawaban_matching);
            }

            await connection.query(
                `UPDATE student_answers 
                 SET opsi_id = ?, jawaban_matching = ?, is_doubt = ? 
                 WHERE student_exam_id = ? AND question_id = ?`,
                [ans.opsi_id || null, finalMatching, doubtValue, student_exam_id, ans.question_id]
            );
        }

        const lastQId = last_question_id || answers[answers.length - 1]?.question_id;
        if (lastQId) {
            await connection.query(
                `UPDATE student_exams SET last_question_id = ? WHERE id = ?`,
                [lastQId, student_exam_id]
            );
        }

        const [countData] = await connection.query(
            `SELECT 
                COUNT(id) AS total_soal,
                SUM(CASE WHEN opsi_id IS NOT NULL OR (jawaban_matching IS NOT NULL AND jawaban_matching != '') THEN 1 ELSE 0 END) AS total_terjawab
             FROM student_answers 
             WHERE student_exam_id = ?`,
            [student_exam_id]
        );

        await connection.commit();

        const terjawab = Number(countData[0]?.total_terjawab || 0);
        const totalSoal = Number(countData[0]?.total_soal || 1);

        const io = req.app.get('io');
        if (io) {
            io.to('staff_room').emit('peserta:progress_update', {
                siswa_id: siswaId,
                student_exam_id: Number(student_exam_id),
                terjawab,
                total_soal: totalSoal
            });
        }

        res.json({
            success: true,
            message: `${answers.length} jawaban tersinkron.`,
            data: { terjawab, total_soal: totalSoal }
        });
    } catch (error) {
        if (connection && connection.rollback) await connection.rollback();
        console.error('❌ Error Batch Sync:', error);
        res.status(500).json({ success: false, message: 'Gagal menyinkronkan jawaban.' });
    } finally {
        if (connection) connection.release();
    }
};

// Fallback: Get soal satuan
const getSoalByNomor = async (req, res) => {
    const { student_exam_id, nomor_urut } = req.params;
    const siswaId = req.user.id;
    const connection = await db.getConnection();
    const fixImageUrl = getFixImageUrl();

    try {
        const [examSession] = await connection.query(
            `SELECT se.status, e.is_active 
             FROM student_exams se
             JOIN exams e ON se.exam_id = e.id
             WHERE se.id = ? AND se.siswa_id = ?`,
            [student_exam_id, siswaId]
        );

        if (examSession.length === 0) return res.status(403).json({ success: false, message: 'Akses ditolak! Sesi ujian tidak valid.' });
        if (examSession[0].is_active === 0) return res.status(403).json({ success: false, message: 'Ujian telah dinonaktifkan oleh Admin.' });
        if (examSession[0].status !== 'Mengerjakan') return res.status(403).json({ success: false, message: `Tidak dapat memuat soal. Status ujian: ${examSession[0].status}` });

        const [answerData] = await connection.query(
            'SELECT question_id, opsi_id, jawaban_matching, is_doubt FROM student_answers WHERE student_exam_id = ? AND nomor_urut = ?',
            [student_exam_id, nomor_urut]
        );

        if (answerData.length === 0) return res.status(404).json({ success: false, message: 'Nomor soal tidak ditemukan!' });

        const { question_id, opsi_id: jawaban_pg, jawaban_matching, is_doubt } = answerData[0];

        const [questionData] = await connection.query(
            'SELECT id, teks_soal, gambar_soal, tipe_soal FROM questions WHERE id = ?',
            [question_id]
        );

        if (questionData.length === 0) return res.status(404).json({ success: false, message: 'Data soal induk tidak ditemukan!' });

        const soal = questionData[0];
        let pilihan = [];

        if (soal.tipe_soal === 'MJ') {
            const [matchingData] = await connection.query(
                'SELECT id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan FROM question_matchings WHERE question_id = ?',
                [question_id]
            );
            pilihan = matchingData.map(match => ({
                ...match,
                gambar_kiri: fixImageUrl(match.gambar_kiri),
                gambar_kanan: fixImageUrl(match.gambar_kanan)
            }));
        } else {
            const [optionsData] = await connection.query(
                'SELECT id, teks_opsi, gambar_opsi FROM question_options WHERE question_id = ?',
                [question_id]
            );
            const formattedOptions = optionsData.map(opt => ({
                ...opt,
                gambar_opsi: fixImageUrl(opt.gambar_opsi)
            }));
            pilihan = shuffleArray(formattedOptions);
        }

        res.json({
            success: true,
            data: {
                nomor_urut: parseInt(nomor_urut),
                tipe_soal: soal.tipe_soal,
                soal: {
                    id: soal.id,
                    teks_soal: soal.teks_soal,
                    gambar_soal: fixImageUrl(soal.gambar_soal)
                },
                pilihan,
                jawaban_tersimpan: {
                    opsi_id: jawaban_pg || null,
                    jawaban_matching: jawaban_matching || null
                },
                ragu_ragu: is_doubt === 1
            }
        });
    } catch (error) {
        console.error('❌ Error Ambil Soal:', error);
        res.status(500).json({ success: false, message: 'Terjadi kesalahan saat memuat soal.' });
    } finally {
        if (connection) connection.release();
    }
};

const saveJawaban = async (req, res) => {
    req.body.answers = [{
        question_id: req.body.question_id,
        opsi_id: req.body.opsi_id,
        jawaban_matching: req.body.jawaban_matching,
        is_doubt: req.body.is_doubt
    }];
    return syncAnswers(req, res);
};

const getNavigasiSoal = async (req, res) => {
    const { student_exam_id } = req.params;
    const siswaId = req.user.id;
    const connection = await db.getConnection();

    try {
        const [examSession] = await connection.query(
            'SELECT status, last_question_id FROM student_exams WHERE id = ? AND siswa_id = ?',
            [student_exam_id, siswaId]
        );

        if (examSession.length === 0) return res.status(403).json({ success: false, message: 'Akses ditolak! Sesi ujian tidak valid.' });

        const [answers] = await connection.query(
            `SELECT question_id, nomor_urut, opsi_id, jawaban_matching, is_doubt 
             FROM student_answers WHERE student_exam_id = ? ORDER BY nomor_urut ASC`,
            [student_exam_id]
        );

        const petaSoal = answers.map(ans => {
            const isAnswered = ans.opsi_id !== null || (ans.jawaban_matching !== null && ans.jawaban_matching !== '[]' && ans.jawaban_matching !== '');
            return {
                nomor_urut: ans.nomor_urut,
                question_id: ans.question_id,
                sudah_dijawab: isAnswered,
                ragu_ragu: ans.is_doubt === 1
            };
        });

        res.json({
            success: true,
            data: {
                student_exam_id: parseInt(student_exam_id),
                last_question_id: examSession[0].last_question_id,
                peta_soal: petaSoal
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Terjadi kesalahan memuat peta soal.' });
    } finally {
        if (connection) connection.release();
    }
};

const getUpdatedDashboardData = async (connection) => {
    try {
        return await getDashboardStats(connection);
    } catch (error) {
        console.error("❌ Gagal menarik data socket:", error);
        return null;
    }
};

// ============================================================================
// 3. SELESAI UJIAN (TERIMA SALINAN JAWABAN LOKAL + PENILAIAN MASSAL DI MEMORI)
// ============================================================================
const selesaiUjian = async (req, res) => {
    const { student_exam_id, token_keluar_input, keterangan, final_answers } = req.body;
    const siswaId = req.user.id;
    const connection = await db.getConnection();

    try {
        if (token_keluar_input !== 'FORCE_SUBMIT') {
            if (!token_keluar_input) {
                return res.status(400).json({ success: false, message: 'Token keluar wajib diisi!' });
            }

            const [sysToken] = await connection.query('SELECT token_keluar FROM system_tokens WHERE id = 1');
            if (sysToken.length === 0) {
                return res.status(500).json({ success: false, message: 'Sistem token belum dikonfigurasi.' });
            }

            if (token_keluar_input.toUpperCase() !== sysToken[0].token_keluar.toUpperCase()) {
                return res.status(400).json({ success: false, message: 'Token keluar salah atau sudah kedaluwarsa!' });
            }
        }

        const [examSession] = await connection.query(
            `SELECT se.*, e.min_work_time 
             FROM student_exams se JOIN exams e ON se.exam_id = e.id
             WHERE se.id = ? AND se.siswa_id = ?`,
            [student_exam_id, siswaId]
        );

        if (examSession.length === 0) return res.status(404).json({ success: false, message: 'Sesi ujian tidak ditemukan.' });
        if (examSession[0].status === 'Selesai') {
            return res.json({ success: true, already_finished: true, message: 'Ujian ini sudah diselesaikan.' });
        }

        const minWorkTime = examSession[0].min_work_time || 0;
        if (examSession[0].waktu_mulai_pengerjaan) {
            const waktuMulaiSiswa = new Date(examSession[0].waktu_mulai_pengerjaan);
            const selisihMenit = (new Date() - waktuMulaiSiswa) / (1000 * 60);

            if (token_keluar_input !== 'FORCE_SUBMIT' && minWorkTime > 0 && selisihMenit < minWorkTime) {
                const sisaWaktu = Math.ceil(minWorkTime - selisihMenit);
                return res.status(403).json({
                    success: false,
                    message: `Minimal waktu pengerjaan ${minWorkTime} menit. Tunggu ${sisaWaktu} menit lagi.`
                });
            }
        }

        await connection.beginTransaction();

        if (Array.isArray(final_answers) && final_answers.length > 0) {
            for (const ans of final_answers) {
                if (!ans.question_id) continue;
                const doubtValue = (ans.is_doubt === true || ans.is_doubt === 'true' || ans.is_doubt === 1) ? 1 : 0;
                const finalMatching = ans.jawaban_matching
                    ? (typeof ans.jawaban_matching === 'object' ? JSON.stringify(ans.jawaban_matching) : String(ans.jawaban_matching))
                    : null;

                await connection.query(
                    `UPDATE student_answers 
                     SET opsi_id = ?, jawaban_matching = ?, is_doubt = ? 
                     WHERE student_exam_id = ? AND question_id = ?`,
                    [ans.opsi_id || null, finalMatching, doubtValue, student_exam_id, ans.question_id]
                );
            }
        }

        const [dataPenilaian] = await connection.query(`
            SELECT sa.id AS answer_id, sa.question_id, sa.opsi_id AS jawaban_siswa_pg, sa.jawaban_matching AS jawaban_siswa_mj,
                   q.tipe_soal AS question_type, q.bobot
            FROM student_answers sa JOIN questions q ON sa.question_id = q.id
            WHERE sa.student_exam_id = ?
        `, [student_exam_id]);

        const qIds = dataPenilaian.map(d => d.question_id);
        const correctPgMap = {};
        const correctMjMap = {};

        if (qIds.length > 0) {
            const ph = qIds.map(() => '?').join(',');
            const [allKunciPG] = await connection.query(
                `SELECT question_id, id FROM question_options WHERE question_id IN (${ph}) AND is_correct = 1`,
                qIds
            );
            allKunciPG.forEach(k => {
                correctPgMap[k.question_id] = k.id;
            });

            const [allKunciMJ] = await connection.query(
                `SELECT question_id, kunci_kiri, kunci_kanan FROM question_matchings WHERE question_id IN (${ph})`,
                qIds
            );
            allKunciMJ.forEach(k => {
                if (!correctMjMap[k.question_id]) correctMjMap[k.question_id] = [];
                correctMjMap[k.question_id].push(k);
            });
        }

        let totalPoinSiswa = 0;
        let totalPoinMaksimal = 0;

        for (const item of dataPenilaian) {
            let poinSoal = 0;
            const bobot = item.bobot || 1;
            totalPoinMaksimal += bobot;
            const type = item.question_type ? item.question_type.toLowerCase() : '';

            if (type === 'pg' || type === 'bs' || type === 'pilihan_ganda' || type === 'benar_salah') {
                const kunciBenar = correctPgMap[item.question_id] || null;
                if (item.jawaban_siswa_pg == kunciBenar && kunciBenar !== null) {
                    poinSoal = bobot;
                }
            } else if (type === 'mj' || type === 'menjodohkan' || type === 'matching') {
                const kunciMJ = correctMjMap[item.question_id] || [];
                try {
                    const kunciArray = kunciMJ.map(k => {
                        const strip = (str) => str ? String(str).replace(/<[^>]*>?/gm, '').trim() : '';
                        return `${strip(k.kunci_kiri)}:${strip(k.kunci_kanan)}`;
                    });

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
                    poinSoal = 0;
                }
            }

            const isEssay = ['essay', 'uraian'].includes(type);
            const isCorrect = isEssay ? null : (poinSoal === bobot ? 1 : 0);
            await connection.query(
                'UPDATE student_answers SET is_correct = ?, score = ? WHERE id = ?',
                [isCorrect, poinSoal, item.answer_id]
            );
            totalPoinSiswa += poinSoal;
        }

        const nilaiAkhir = totalPoinMaksimal > 0 ? (totalPoinSiswa / totalPoinMaksimal) * 100 : 0;
        const receiptCode = 'RCP-' + Date.now() + Math.floor(Math.random() * 1000);

        await connection.query(
            `UPDATE student_exams 
             SET status = 'Selesai', 
                 waktu_mulai_pengerjaan = IFNULL(waktu_mulai_pengerjaan, NOW()),
                 waktu_selesai_pengerjaan = NOW(), 
                 nilai_akhir = ?, 
                 receipt_code = ? 
             WHERE id = ?`,
            [nilaiAkhir.toFixed(2), receiptCode, student_exam_id]
        );

        await connection.commit();

        const [siswa] = await connection.query('SELECT nama FROM users_siswa WHERE id = ?', [siswaId]);
        const namaSiswa = siswa.length > 0 ? siswa[0].nama : `Siswa`;

        const defaultKeterangan = token_keluar_input === 'FORCE_SUBMIT'
            ? `${namaSiswa} mengalami Waktu Habis / Force Submit`
            : `${namaSiswa} menyelesaikan ujian secara normal`;
        await insertExamLog(siswaId, examSession[0].exam_id, 'EXAM_FINISH', keterangan || defaultKeterangan);

        const io = req.app.get('io');
        if (io) {
            const dashboardData = await getUpdatedDashboardData(connection);
            if (dashboardData) {
                io.to('staff_room').emit('dashboard:update', dashboardData);
                io.to('staff_room').emit('stats:update', dashboardData.stats);
                io.to('staff_room').emit('peserta:update', {
                    id: siswaId.toString(),
                    siswa_id: siswaId,
                    status: 'Selesai',
                    progress: 100,
                    sisaWaktu: '-'
                });

                const timeNow = new Date().toLocaleTimeString('en-US', { hour12: true, hour: '2-digit', minute: '2-digit' });
                io.to('staff_room').emit('log:new', {
                    id: Date.now(),
                    type: 'success',
                    text: `${namaSiswa} telah menyelesaikan ujian.`,
                    time: timeNow
                });
            }
        }

        res.json({
            success: true,
            message: 'Ujian berhasil diselesaikan!',
            data: { nilai_akhir: nilaiAkhir.toFixed(2), receipt_code: receiptCode }
        });

    } catch (error) {
        if (connection && connection.rollback) await connection.rollback();
        console.error("Error submit ujian:", error);
        res.status(500).json({ success: false, message: 'Gagal menyelesaikan ujian.' });
    } finally {
        if (connection) connection.release();
    }
};

// ============================================================================
// 4. KUNCI SESI UJIAN (PELANGGARAN REAL-TIME)
// ============================================================================
const lockSesiUjian = async (req, res) => {
    const { student_exam_id } = req.body;
    const siswaId = req.user.id;
    const connection = await db.getConnection();

    try {
        const [examSession] = await connection.query(
            'SELECT exam_id, status FROM student_exams WHERE id = ? AND siswa_id = ?',
            [student_exam_id, siswaId]
        );

        if (examSession.length === 0) {
            return res.status(404).json({ success: false, message: 'Sesi ujian tidak ditemukan.' });
        }

        if (['Mengerjakan', 'Login', 'Belum Login'].includes(examSession[0].status)) {
            await connection.query(
                `UPDATE student_exams SET status = 'Terkunci' WHERE id = ?`,
                [student_exam_id]
            );

            const [siswaTarget] = await connection.query('SELECT nama FROM users_siswa WHERE id = ?', [siswaId]);
            const namaSiswa = siswaTarget.length > 0 ? siswaTarget[0].nama : `Siswa`;

            await insertExamLog(
                siswaId,
                examSession[0].exam_id,
                'VIOLATION_BLUR',
                `Sistem mengunci ujian karena ${namaSiswa} terdeteksi berpindah tab atau keluar fullscreen.`
            );

            const io = req.app.get('io');
            if (io) {
                const dashboardData = await getUpdatedDashboardData(connection);
                if (dashboardData) {
                    io.to('staff_room').emit('dashboard:update', dashboardData);
                    io.to('staff_room').emit('stats:update', dashboardData.stats);
                    io.to('staff_room').emit('peserta:update', {
                        id: siswaId.toString(),
                        siswa_id: siswaId,
                        status: 'Terkunci'
                    });

                    const timeNow = new Date().toLocaleTimeString('en-US', { hour12: true, hour: '2-digit', minute: '2-digit' });
                    io.to('staff_room').emit('log:new', {
                        id: Date.now(),
                        type: 'error',
                        text: `Pelanggaran: Sistem mengunci ujian ${namaSiswa} karena berpindah tab atau keluar fullscreen.`,
                        time: timeNow
                    });
                }
            }
        }

        res.json({ success: true, message: 'Sesi ujian telah dikunci karena pelanggaran.' });

    } catch (error) {
        console.error('❌ Error Kunci Ujian:', error);
        res.status(500).json({ success: false, message: 'Gagal mengunci ujian.' });
    } finally {
        if (connection) connection.release();
    }
};

module.exports = {
    prefetchSoal,
    mulaiUjian,
    syncAnswers,
    getSoalByNomor,
    saveJawaban,
    getNavigasiSoal,
    selesaiUjian,
    lockSesiUjian
};