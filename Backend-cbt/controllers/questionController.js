const db = require('../config/db');
const xlsx = require('xlsx');
const mammoth = require('mammoth');
const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    HeadingLevel,
    AlignmentType
} = require('docx');
const fs = require('fs');
const path = require('path');

// ============================================================================
// HELPER: STANDARDISASI PATH & URL GAMBAR
// ============================================================================

const normalizeImagePath = (rawPath) => {
    if (!rawPath) return null;
    const str = String(rawPath).trim();
    if (!str) return null;
    if (str.startsWith('data:image')) return str;

    const uploadsIdx = str.indexOf('/uploads/');
    if (uploadsIdx !== -1) {
        return str.substring(uploadsIdx);
    }
    if (str.startsWith('http://') || str.startsWith('https://')) {
        return str;
    }
    if (str.startsWith('uploads/')) {
        return `/${str}`;
    }
    return `/uploads/soal/${str}`;
};

const resolveImageUrl = (imgPath) => {
    if (!imgPath) return null;
    const str = String(imgPath).trim();
    if (!str) return null;
    if (str.startsWith('http://') || str.startsWith('https://') || str.startsWith('data:image')) {
        return str;
    }
    const baseUrl = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
    if (str.startsWith('/')) return `${baseUrl}${str}`;
    if (str.startsWith('uploads/')) return `${baseUrl}/${str}`;
    return `${baseUrl}/uploads/soal/${str}`;
};

const normalizeQuestionType = (rawType) => {
    const val = String(rawType || 'PG').trim().toUpperCase();
    if (val === 'PILIHAN GANDA' || val === 'PG') return 'PG';
    if (val === 'BENAR SALAH' || val === 'BENAR/SALAH' || val === 'BS') return 'BS';
    if (val === 'MENJODOHKAN' || val === 'MATCHING' || val === 'MJ') return 'MJ';
    if (val === 'ESSAY' || val === 'ESAI' || val === 'URAIAN') return 'ESSAY';
    return val;
};

// ============================================================================
// HELPER: BROADCAST REAL-TIME UPDATE SOAL VIA SOCKET.IO
// ============================================================================
const broadcastQuestionUpdate = async (req, connection, questionId) => {
    try {
        const io = req.app.get('io');
        if (!io) return;

        const [qRows] = await connection.query(
            'SELECT id, exam_id, tipe_soal, teks_soal, gambar_soal FROM questions WHERE id = ?',
            [questionId]
        );

        if (qRows.length === 0 || !qRows[0].exam_id) return;

        const q = qRows[0];
        const tipe = normalizeQuestionType(q.tipe_soal);
        let pilihan = [];

        if (tipe === 'MJ') {
            const [mRows] = await connection.query(
                'SELECT id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan FROM question_matchings WHERE question_id = ? ORDER BY id ASC',
                [questionId]
            );
            pilihan = mRows.map(m => ({
                id: m.id,
                kunci_kiri: m.kunci_kiri,
                kunci_kanan: m.kunci_kanan,
                gambar_kiri: resolveImageUrl(m.gambar_kiri),
                gambar_kanan: resolveImageUrl(m.gambar_kanan)
            }));
        } else if (tipe === 'PG' || tipe === 'BS') {
            const [oRows] = await connection.query(
                'SELECT id, teks_opsi, gambar_opsi FROM question_options WHERE question_id = ? ORDER BY id ASC',
                [questionId]
            );
            pilihan = oRows.map(o => ({
                id: o.id,
                teks_opsi: o.teks_opsi,
                gambar_opsi: resolveImageUrl(o.gambar_opsi)
            }));
        } else if (tipe === 'ESSAY') {
            pilihan = [];
        }

        io.to(`exam_${q.exam_id}`).emit('exam:question_updated', {
            exam_id: Number(q.exam_id),
            question_id: Number(q.id),
            tipe_soal: tipe,
            soal: {
                id: Number(q.id),
                teks_soal: q.teks_soal,
                gambar_soal: resolveImageUrl(q.gambar_soal)
            },
            pilihan
        });
    } catch (err) {
        console.error('⚠️ Gagal broadcast update soal via Socket:', err.message);
    }
};

// ============================================================================
// CRUD UTAMA SOAL (PG, BS, MJ, ESSAY)
// ============================================================================
const tambahSoal = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { exam_id, subject_id, tipe_soal, teks_soal, bobot } = req.body;
        const tipe = normalizeQuestionType(tipe_soal);

        let gambarPath = null;
        if (req.files && Array.isArray(req.files)) {
            const fileSoal = req.files.find(f => f.fieldname === 'gambar_soal');
            if (fileSoal) {
                gambarPath = `/uploads/soal/${fileSoal.filename}`;
            }
        } else if (req.file) {
            gambarPath = `/uploads/soal/${req.file.filename}`;
        }

        const [resultSoal] = await connection.query(
            `INSERT INTO questions (exam_id, subject_id, tipe_soal, teks_soal, gambar_soal, bobot) 
             VALUES (?, ?, ?, ?, ?, ?)`,
            [exam_id || null, subject_id, tipe, teks_soal, gambarPath, bobot || 1]
        );
        const questionId = resultSoal.insertId;

        if (tipe === 'PG' || tipe === 'BS') {
            if (req.body.opsi_jawaban) {
                const opsiList = typeof req.body.opsi_jawaban === 'string'
                    ? JSON.parse(req.body.opsi_jawaban)
                    : req.body.opsi_jawaban;

                for (let i = 0; i < opsiList.length; i++) {
                    const opsi = opsiList[i];
                    let gambarOpsiPath = normalizeImagePath(opsi.gambar_opsi);

                    if (req.files && Array.isArray(req.files)) {
                        const fileOpsi = req.files.find(f => f.fieldname === `gambar_opsi_${i}`);
                        if (fileOpsi) {
                            gambarOpsiPath = `/uploads/soal/${fileOpsi.filename}`;
                        }
                    }

                    await connection.query(
                        `INSERT INTO question_options (question_id, teks_opsi, gambar_opsi, is_correct) 
                         VALUES (?, ?, ?, ?)`,
                        [questionId, opsi.teks_opsi || '', gambarOpsiPath, opsi.is_correct ? 1 : 0]
                    );
                }
            }
        } else if (tipe === 'MJ') {
            if (req.body.matchings) {
                const matchingList = typeof req.body.matchings === 'string'
                    ? JSON.parse(req.body.matchings)
                    : req.body.matchings;

                for (let i = 0; i < matchingList.length; i++) {
                    const match = matchingList[i];
                    let gambarKiriPath = normalizeImagePath(match.gambar_kiri);
                    let gambarKananPath = normalizeImagePath(match.gambar_kanan);

                    if (req.files && Array.isArray(req.files)) {
                        const fileKiri = req.files.find(f => f.fieldname === `gambar_kiri_${i}`);
                        if (fileKiri) gambarKiriPath = `/uploads/soal/${fileKiri.filename}`;

                        const fileKanan = req.files.find(f => f.fieldname === `gambar_kanan_${i}`);
                        if (fileKanan) gambarKananPath = `/uploads/soal/${fileKanan.filename}`;
                    }

                    await connection.query(
                        `INSERT INTO question_matchings (question_id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan) 
                         VALUES (?, ?, ?, ?, ?)`,
                        [questionId, match.kunci_kiri || null, match.kunci_kanan || null, gambarKiriPath, gambarKananPath]
                    );
                }
            }
        } else if (tipe === 'ESSAY') {
            const essayPayload = req.body.essay
                ? (typeof req.body.essay === 'string' ? JSON.parse(req.body.essay) : req.body.essay)
                : {};

            const kunciJawaban = essayPayload.kunci_jawaban ?? req.body.kunci_jawaban ?? null;
            const kataKunci = essayPayload.kata_kunci ?? req.body.kata_kunci ?? null;
            const rubrikPenilaian = essayPayload.rubrik_penilaian ?? req.body.rubrik_penilaian ?? null;

            let gambarKunciPath = normalizeImagePath(essayPayload.gambar_kunci ?? req.body.gambar_kunci);
            if (req.files && Array.isArray(req.files)) {
                const fileKunci = req.files.find(f => f.fieldname === 'gambar_kunci');
                if (fileKunci) gambarKunciPath = `/uploads/soal/${fileKunci.filename}`;
            }

            await connection.query(
                `INSERT INTO question_essays (question_id, kunci_jawaban, kata_kunci, rubrik_penilaian, gambar_kunci)
                 VALUES (?, ?, ?, ?, ?)`,
                [questionId, kunciJawaban, kataKunci, rubrikPenilaian, gambarKunciPath]
            );
        }

        await connection.commit();
        res.status(201).json({
            success: true,
            message: 'Soal berhasil ditambahkan!',
            data: { question_id: questionId, gambar: gambarPath }
        });

    } catch (error) {
        await connection.rollback();
        console.error('❌ Error Tambah Soal:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal menambahkan soal.' });
    } finally {
        connection.release();
    }
};

const updateSoal = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const { id } = req.params;
        const { subject_id, tipe_soal, teks_soal, bobot } = req.body;
        const tipe = normalizeQuestionType(tipe_soal);

        let gambarPath = normalizeImagePath(req.body.gambar_lama);
        if (req.files && Array.isArray(req.files)) {
            const fileSoal = req.files.find(f => f.fieldname === 'gambar_soal');
            if (fileSoal) {
                gambarPath = `/uploads/soal/${fileSoal.filename}`;
            }
        }

        await connection.query(
            `UPDATE questions SET subject_id = ?, tipe_soal = ?, teks_soal = ?, gambar_soal = ?, bobot = ? WHERE id = ?`,
            [subject_id, tipe, teks_soal, gambarPath, bobot || 1, id]
        );

        if (tipe === 'PG' || tipe === 'BS') {
            await connection.query('DELETE FROM question_matchings WHERE question_id = ?', [id]);
            await connection.query('DELETE FROM question_essays WHERE question_id = ?', [id]);

            if (req.body.opsi_jawaban) {
                const opsiList = typeof req.body.opsi_jawaban === 'string'
                    ? JSON.parse(req.body.opsi_jawaban)
                    : req.body.opsi_jawaban;

                const [existingOptions] = await connection.query(
                    'SELECT id FROM question_options WHERE question_id = ? ORDER BY id ASC',
                    [id]
                );

                const keptOptionIds = [];

                for (let i = 0; i < opsiList.length; i++) {
                    const opsi = opsiList[i];
                    let gambarOpsiPath = normalizeImagePath(opsi.gambar_opsi || opsi.gambar_lama);

                    if (req.files && Array.isArray(req.files)) {
                        const fileOpsi = req.files.find(f => f.fieldname === `gambar_opsi_${i}`);
                        if (fileOpsi) {
                            gambarOpsiPath = `/uploads/soal/${fileOpsi.filename}`;
                        }
                    }

                    const rawTargetId = opsi.db_id || opsi.id;
                    const targetOptionId = (rawTargetId && !isNaN(Number(rawTargetId)))
                        ? Number(rawTargetId)
                        : (existingOptions[i]?.id || null);

                    if (targetOptionId) {
                        await connection.query(
                            `UPDATE question_options 
                             SET teks_opsi = ?, gambar_opsi = ?, is_correct = ? 
                             WHERE id = ? AND question_id = ?`,
                            [opsi.teks_opsi || '', gambarOpsiPath, opsi.is_correct ? 1 : 0, targetOptionId, id]
                        );
                        keptOptionIds.push(targetOptionId);
                    } else {
                        const [insOpt] = await connection.query(
                            `INSERT INTO question_options (question_id, teks_opsi, gambar_opsi, is_correct) VALUES (?, ?, ?, ?)`,
                            [id, opsi.teks_opsi || '', gambarOpsiPath, opsi.is_correct ? 1 : 0]
                        );
                        keptOptionIds.push(insOpt.insertId);
                    }
                }

                if (keptOptionIds.length > 0) {
                    const ph = keptOptionIds.map(() => '?').join(',');
                    await connection.query(
                        `DELETE FROM question_options WHERE question_id = ? AND id NOT IN (${ph})`,
                        [id, ...keptOptionIds]
                    );
                } else {
                    await connection.query('DELETE FROM question_options WHERE question_id = ?', [id]);
                }
            }
        } else if (tipe === 'MJ') {
            await connection.query('DELETE FROM question_options WHERE question_id = ?', [id]);
            await connection.query('DELETE FROM question_essays WHERE question_id = ?', [id]);
            await connection.query('DELETE FROM question_matchings WHERE question_id = ?', [id]);

            if (req.body.matchings) {
                const matchingList = typeof req.body.matchings === 'string'
                    ? JSON.parse(req.body.matchings)
                    : req.body.matchings;

                for (let i = 0; i < matchingList.length; i++) {
                    const match = matchingList[i];
                    let gambarKiriPath = normalizeImagePath(match.gambar_kiri || match.gambar_kiri_lama);
                    let gambarKananPath = normalizeImagePath(match.gambar_kanan || match.gambar_kanan_lama);

                    if (req.files && Array.isArray(req.files)) {
                        const fileKiri = req.files.find(f => f.fieldname === `gambar_kiri_${i}`);
                        if (fileKiri) gambarKiriPath = `/uploads/soal/${fileKiri.filename}`;

                        const fileKanan = req.files.find(f => f.fieldname === `gambar_kanan_${i}`);
                        if (fileKanan) gambarKananPath = `/uploads/soal/${fileKanan.filename}`;
                    }

                    await connection.query(
                        `INSERT INTO question_matchings (question_id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan) 
                         VALUES (?, ?, ?, ?, ?)`,
                        [id, match.kunci_kiri || null, match.kunci_kanan || null, gambarKiriPath, gambarKananPath]
                    );
                }
            }
        } else if (tipe === 'ESSAY') {
            await connection.query('DELETE FROM question_options WHERE question_id = ?', [id]);
            await connection.query('DELETE FROM question_matchings WHERE question_id = ?', [id]);

            const essayPayload = req.body.essay
                ? (typeof req.body.essay === 'string' ? JSON.parse(req.body.essay) : req.body.essay)
                : {};

            const kunciJawaban = essayPayload.kunci_jawaban ?? req.body.kunci_jawaban ?? null;
            const kataKunci = essayPayload.kata_kunci ?? req.body.kata_kunci ?? null;
            const rubrikPenilaian = essayPayload.rubrik_penilaian ?? req.body.rubrik_penilaian ?? null;

            let gambarKunciPath = normalizeImagePath(essayPayload.gambar_kunci ?? req.body.gambar_kunci_lama);
            if (req.files && Array.isArray(req.files)) {
                const fileKunci = req.files.find(f => f.fieldname === 'gambar_kunci');
                if (fileKunci) gambarKunciPath = `/uploads/soal/${fileKunci.filename}`;
            }

            const [existingEssay] = await connection.query(
                'SELECT id FROM question_essays WHERE question_id = ? LIMIT 1',
                [id]
            );

            if (existingEssay.length > 0) {
                await connection.query(
                    `UPDATE question_essays 
                     SET kunci_jawaban = ?, kata_kunci = ?, rubrik_penilaian = ?, gambar_kunci = ?
                     WHERE question_id = ?`,
                    [kunciJawaban, kataKunci, rubrikPenilaian, gambarKunciPath, id]
                );
            } else {
                await connection.query(
                    `INSERT INTO question_essays (question_id, kunci_jawaban, kata_kunci, rubrik_penilaian, gambar_kunci)
                     VALUES (?, ?, ?, ?, ?)`,
                    [id, kunciJawaban, kataKunci, rubrikPenilaian, gambarKunciPath]
                );
            }
        }

        await connection.commit();
        await broadcastQuestionUpdate(req, connection, id);

        res.json({ success: true, message: 'Soal berhasil diperbarui dan disinkronkan ke peserta!' });

    } catch (error) {
        await connection.rollback();
        console.error('❌ Error Update Soal:', error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

// [DUPLICATE] Gandakan 1 butir soal beserta opsi / pasangan / kunci essay-nya
const duplicateQuestion = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { id } = req.params;
        await connection.beginTransaction();

        const [rows] = await connection.query('SELECT * FROM questions WHERE id = ?', [id]);
        if (rows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Soal yang akan diduplikat tidak ditemukan.' });
        }

        const src = rows[0];
        const tipe = normalizeQuestionType(src.tipe_soal);

        const [insSoal] = await connection.query(
            `INSERT INTO questions (exam_id, subject_id, tipe_soal, teks_soal, gambar_soal, bobot)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [src.exam_id, src.subject_id, tipe, src.teks_soal, src.gambar_soal, src.bobot || 1]
        );
        const newQuestionId = insSoal.insertId;

        if (tipe === 'PG' || tipe === 'BS') {
            const [opts] = await connection.query(
                'SELECT teks_opsi, gambar_opsi, is_correct FROM question_options WHERE question_id = ? ORDER BY id ASC',
                [id]
            );
            for (const o of opts) {
                await connection.query(
                    'INSERT INTO question_options (question_id, teks_opsi, gambar_opsi, is_correct) VALUES (?, ?, ?, ?)',
                    [newQuestionId, o.teks_opsi, o.gambar_opsi, o.is_correct]
                );
            }
        } else if (tipe === 'MJ') {
            const [matches] = await connection.query(
                'SELECT kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan FROM question_matchings WHERE question_id = ? ORDER BY id ASC',
                [id]
            );
            for (const m of matches) {
                await connection.query(
                    'INSERT INTO question_matchings (question_id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan) VALUES (?, ?, ?, ?, ?)',
                    [newQuestionId, m.kunci_kiri, m.kunci_kanan, m.gambar_kiri, m.gambar_kanan]
                );
            }
        } else if (tipe === 'ESSAY') {
            const [essays] = await connection.query(
                'SELECT kunci_jawaban, kata_kunci, rubrik_penilaian, gambar_kunci FROM question_essays WHERE question_id = ? LIMIT 1',
                [id]
            );
            if (essays.length > 0) {
                const e = essays[0];
                await connection.query(
                    'INSERT INTO question_essays (question_id, kunci_jawaban, kata_kunci, rubrik_penilaian, gambar_kunci) VALUES (?, ?, ?, ?, ?)',
                    [newQuestionId, e.kunci_jawaban, e.kata_kunci, e.rubrik_penilaian, e.gambar_kunci]
                );
            }
        }

        await connection.commit();
        res.status(201).json({
            success: true,
            message: 'Butir soal berhasil diduplikat!',
            data: { question_id: newQuestionId }
        });
    } catch (error) {
        await connection.rollback();
        console.error('❌ Error Duplicate Question:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal menduplikat soal.' });
    } finally {
        connection.release();
    }
};

// [BULK DELETE] Hapus banyak soal sekaligus
const bulkDeleteQuestions = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { question_ids } = req.body;
        if (!Array.isArray(question_ids) || question_ids.length === 0) {
            return res.status(400).json({ success: false, message: 'Pilih minimal 1 soal yang akan dihapus.' });
        }

        const numericIds = question_ids.map(Number).filter(Boolean);
        await connection.beginTransaction();

        await connection.query('DELETE FROM question_options WHERE question_id IN (?)', [numericIds]);
        await connection.query('DELETE FROM question_matchings WHERE question_id IN (?)', [numericIds]);
        await connection.query('DELETE FROM question_essays WHERE question_id IN (?)', [numericIds]);
        const [delRes] = await connection.query('DELETE FROM questions WHERE id IN (?)', [numericIds]);

        await connection.commit();
        res.json({
            success: true,
            message: `${delRes.affectedRows} butir soal berhasil dihapus!`
        });
    } catch (error) {
        await connection.rollback();
        console.error('❌ Error Bulk Delete Questions:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal menghapus soal terpilih.' });
    } finally {
        connection.release();
    }
};

// [BULK BOBOT] Perbarui bobot nilai soal secara massal
const bulkUpdateBobot = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { updates } = req.body;
        if (!Array.isArray(updates) || updates.length === 0) {
            return res.status(400).json({ success: false, message: 'Daftar pembaruan bobot tidak boleh kosong.' });
        }

        await connection.beginTransaction();
        let updatedCount = 0;

        for (const item of updates) {
            if (!item.id || item.bobot === undefined || item.bobot === null) continue;
            const [resUpd] = await connection.query(
                'UPDATE questions SET bobot = ? WHERE id = ?',
                [Number(item.bobot), Number(item.id)]
            );
            updatedCount += resUpd.affectedRows;
        }

        await connection.commit();
        res.json({
            success: true,
            message: `Bobot ${updatedCount} butir soal berhasil diperbarui!`
        });
    } catch (error) {
        await connection.rollback();
        console.error('❌ Error Bulk Update Bobot:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal memperbarui bobot soal.' });
    } finally {
        connection.release();
    }
};

// ============================================================================
// IMPORT MASSAL: EXCEL (.xlsx / .xls)
// ============================================================================
const importSoalExcel = async (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: 'Mohon upload file Excel.' });

    const userId = req.user ? req.user.id : 'unknown';
    const { examId } = req.params;
    const connection = await db.getConnection();
    const filePath = req.file.path;

    try {
        await connection.beginTransaction();

        const workbook = xlsx.readFile(filePath);
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const dataSoal = xlsx.utils.sheet_to_json(worksheet);

        let targetSubjectId = null;

        if (examId) {
            const [examData] = await connection.query('SELECT subject_id FROM exams WHERE id = ?', [examId]);
            if (examData.length > 0) {
                targetSubjectId = examData[0].subject_id;
            } else {
                throw new Error('Jadwal Ujian tidak ditemukan di database.');
            }
        }

        const [mapelDb] = await connection.query('SELECT id, nama_mapel FROM subjects');
        const mapMapel = {};
        mapelDb.forEach(m => {
            mapMapel[m.nama_mapel.toUpperCase()] = m.id;
        });

        let importedCount = 0;

        const resolveExcelImage = (rawImg) => {
            if (!rawImg) return null;
            const trimmed = String(rawImg).trim();
            if (!trimmed) return null;
            if (trimmed.startsWith('/') || trimmed.startsWith('http')) {
                return normalizeImagePath(trimmed);
            }
            const safeName = trimmed.replace(/\s+/g, '_');
            return `/uploads/soal/user_${userId}/${safeName}`;
        };

        for (const row of dataSoal) {
            const namaMapelExcel = row['Mata Pelajaran'];
            const subject_id = targetSubjectId
                ? targetSubjectId
                : (namaMapelExcel ? mapMapel[namaMapelExcel.toString().toUpperCase()] : null);

            const rawTipe = row['Tipe Soal'] || row.tipe_soal;
            const teks_soal = row['Teks Soal'] || row.teks_soal;
            const bobot = Number(row['Bobot'] || row.bobot) || 1;
            const gambar_soal = row['Gambar Soal'] || row.gambar_soal;
            const kunci_jawaban = String(row['Kunci Jawaban'] || row.kunci_jawaban || '').trim();
            const kunci_matching = row['Kunci Menjodohkan'] || row.kunci_matching;
            const kata_kunci = row['Kata Kunci'] || row.kata_kunci || null;
            const rubrik_penilaian = row['Rubrik Penilaian'] || row.rubrik_penilaian || null;

            if (!subject_id || !rawTipe) continue;
            const tipe_soal = normalizeQuestionType(rawTipe);

            if ((!teks_soal || String(teks_soal).trim() === '') && !gambar_soal) continue;

            const pathGambar = resolveExcelImage(gambar_soal);

            const [resSoal] = await connection.query(
                `INSERT INTO questions (exam_id, subject_id, tipe_soal, teks_soal, bobot, gambar_soal) VALUES (?, ?, ?, ?, ?, ?)`,
                [examId || null, subject_id, tipe_soal, teks_soal || '', bobot, pathGambar]
            );
            const questionId = resSoal.insertId;
            importedCount += 1;

            if (['PG', 'BS'].includes(tipe_soal)) {
                const opsiData = [
                    { teks: row['Opsi A'], gambar: row['Gambar Opsi A'], abjad: 'A' },
                    { teks: row['Opsi B'], gambar: row['Gambar Opsi B'], abjad: 'B' },
                    { teks: row['Opsi C'], gambar: row['Gambar Opsi C'], abjad: 'C' },
                    { teks: row['Opsi D'], gambar: row['Gambar Opsi D'], abjad: 'D' },
                    { teks: row['Opsi E'], gambar: row['Gambar Opsi E'], abjad: 'E' }
                ];

                for (let i = 0; i < opsiData.length; i++) {
                    const opsi = opsiData[i];
                    const hasTeks = opsi.teks !== undefined && String(opsi.teks).trim() !== '';
                    const hasGambar = opsi.gambar !== undefined && String(opsi.gambar).trim() !== '';

                    if (hasTeks || hasGambar) {
                        const pathGambarOpsi = hasGambar ? resolveExcelImage(opsi.gambar) : null;
                        const isCorrect = opsi.abjad === kunci_jawaban.toUpperCase() ? 1 : 0;

                        await connection.query(
                            `INSERT INTO question_options (question_id, teks_opsi, is_correct, gambar_opsi) VALUES (?, ?, ?, ?)`,
                            [questionId, hasTeks ? String(opsi.teks) : '', isCorrect, pathGambarOpsi]
                        );
                    }
                }
            } else if (tipe_soal === 'MJ' && kunci_matching) {
                const pairs = String(kunci_matching).split('|');
                for (const pair of pairs) {
                    const [rawKiri, rawKanan] = pair.split(':');
                    if (rawKiri || rawKanan) {
                        const kiriStr = (rawKiri || '').trim();
                        const kananStr = (rawKanan || '').trim();
                        const isImgKiri = /\.(png|jpe?g|gif|webp)$/i.test(kiriStr);
                        const isImgKanan = /\.(png|jpe?g|gif|webp)$/i.test(kananStr);

                        await connection.query(
                            `INSERT INTO question_matchings (question_id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan) VALUES (?, ?, ?, ?, ?)`,
                            [
                                questionId,
                                isImgKiri ? null : (kiriStr || null),
                                isImgKanan ? null : (kananStr || null),
                                isImgKiri ? resolveExcelImage(kiriStr) : null,
                                isImgKanan ? resolveExcelImage(kananStr) : null
                            ]
                        );
                    }
                }
            } else if (tipe_soal === 'ESSAY') {
                await connection.query(
                    `INSERT INTO question_essays (question_id, kunci_jawaban, kata_kunci, rubrik_penilaian) VALUES (?, ?, ?, ?)`,
                    [questionId, kunci_jawaban || null, kata_kunci, rubrik_penilaian]
                );
            }
        }

        await connection.commit();
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

        res.status(200).json({
            success: true,
            message: `Import Excel berhasil! ${importedCount} butir soal ditambahkan ke bank soal.`,
            imported_count: importedCount
        });

    } catch (error) {
        await connection.rollback();
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        console.error('❌ Import Excel Error:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal memproses file Excel.' });
    } finally {
        connection.release();
    }
};

// ============================================================================
// HELPER PARSER DOKUMEN WORD (.docx) -> TABEL & TEKS BERNOMOR
// ============================================================================
const decodeHtmlEntities = (str) => {
    if (!str) return '';
    return String(str)
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(dec));
};

const stripHtmlTags = (html) => {
    if (!html) return '';
    return decodeHtmlEntities(
        String(html)
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/p>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n/g, '\n')
        .trim();
};

const extractCellTextAndImages = (cellHtml) => {
    if (!cellHtml) return { text: '', images: [], cleanHtml: '' };
    const images = [];
    const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
    let match;
    while ((match = imgRegex.exec(cellHtml)) !== null) {
        if (match[1]) images.push(normalizeImagePath(match[1]));
    }
    const text = stripHtmlTags(cellHtml);
    return {
        text,
        images,
        cleanHtml: String(cellHtml).trim()
    };
};

const parseWordHtmlToQuestions = (html) => {
    const parsedQuestions = [];

    // 1. PRIORITAS UTAMA: Parsing Tabel Standar Bank Soal Word
    const tableMatches = html.match(/<table[\s\S]*?<\/table>/gi) || [];

    for (const tableHtml of tableMatches) {
        const rowMatches = tableHtml.match(/<tr[\s\S]*?<\/tr>/gi) || [];
        if (rowMatches.length < 2) continue;

        const headerCells = (rowMatches[0].match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map(c =>
            stripHtmlTags(c).toLowerCase()
        );

        const colIdx = {
            tipe: headerCells.findIndex(h => h.includes('tipe') || h.includes('jenis')),
            soal: headerCells.findIndex(h => h.includes('soal') || h.includes('pertanyaan')),
            opsiA: headerCells.findIndex(h => h === 'a' || h.includes('opsi a') || h.includes('kiri')),
            opsiB: headerCells.findIndex(h => h === 'b' || h.includes('opsi b') || h.includes('kanan')),
            opsiC: headerCells.findIndex(h => h === 'c' || h.includes('opsi c')),
            opsiD: headerCells.findIndex(h => h === 'd' || h.includes('opsi d')),
            opsiE: headerCells.findIndex(h => h === 'e' || h.includes('opsi e')),
            kunci: headerCells.findIndex(h => h.includes('kunci')),
            bobot: headerCells.findIndex(h => h.includes('bobot') || h.includes('skor')),
            rubrik: headerCells.findIndex(h => h.includes('rubrik') || h.includes('kata kunci'))
        };

        if (colIdx.soal === -1) continue;

        for (let r = 1; r < rowMatches.length; r++) {
            const rawCells = rowMatches[r].match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || [];
            if (rawCells.length === 0) continue;

            const getCell = (idx) => (idx >= 0 && idx < rawCells.length ? extractCellTextAndImages(rawCells[idx]) : { text: '', images: [], cleanHtml: '' });

            const soalCell = getCell(colIdx.soal);
            const tipeCell = getCell(colIdx.tipe);
            const kunciCell = getCell(colIdx.kunci);
            const bobotCell = getCell(colIdx.bobot);
            const rubrikCell = getCell(colIdx.rubrik);

            if (!soalCell.text && soalCell.images.length === 0) continue;

            const tipe = normalizeQuestionType(tipeCell.text || 'PG');
            const bobot = Number(String(bobotCell.text).replace(/[^\d.]/g, '')) || 1;

            const item = {
                tipe_soal: tipe,
                teks_soal: soalCell.cleanHtml || soalCell.text,
                gambar_soal: null,
                bobot,
                options: [],
                matchings: [],
                essay: null
            };

            if (tipe === 'PG' || tipe === 'BS') {
                const rawOps = [
                    { abjad: 'A', cell: getCell(colIdx.opsiA) },
                    { abjad: 'B', cell: getCell(colIdx.opsiB) },
                    { abjad: 'C', cell: getCell(colIdx.opsiC) },
                    { abjad: 'D', cell: getCell(colIdx.opsiD) },
                    { abjad: 'E', cell: getCell(colIdx.opsiE) }
                ];

                const kunciHuruf = kunciCell.text.trim().toUpperCase();

                rawOps.forEach(({ abjad, cell }) => {
                    if (cell.text || cell.images.length > 0) {
                        item.options.push({
                            teks_opsi: cell.text,
                            gambar_opsi: cell.images[0] || null,
                            is_correct: abjad === kunciHuruf ? 1 : 0
                        });
                    }
                });

                if (tipe === 'BS' && item.options.length === 0) {
                    const isBenar = (kunciHuruf === 'A' || kunciHuruf === 'BENAR' || kunciHuruf === 'TRUE');
                    item.options = [
                        { teks_opsi: 'Benar', gambar_opsi: null, is_correct: isBenar ? 1 : 0 },
                        { teks_opsi: 'Salah', gambar_opsi: null, is_correct: !isBenar ? 1 : 0 }
                    ];
                }
            } else if (tipe === 'MJ') {
                const leftCell = getCell(colIdx.opsiA);
                const rightCell = getCell(colIdx.opsiB);

                if (kunciCell.text && kunciCell.text.includes(':')) {
                    const pairs = kunciCell.text.split(/\||\n/);
                    pairs.forEach(pair => {
                        const [k, v] = pair.split(':');
                        if ((k && k.trim()) || (v && v.trim())) {
                            item.matchings.push({
                                kunci_kiri: (k || '').trim(),
                                kunci_kanan: (v || '').trim(),
                                gambar_kiri: null,
                                gambar_kanan: null
                            });
                        }
                    });
                } else if (leftCell.text || leftCell.images.length > 0 || rightCell.text || rightCell.images.length > 0) {
                    const leftLines = leftCell.text ? leftCell.text.split('\n').map(s => s.trim()).filter(Boolean) : [];
                    const rightLines = rightCell.text ? rightCell.text.split('\n').map(s => s.trim()).filter(Boolean) : [];
                    const maxLen = Math.max(leftLines.length, rightLines.length, leftCell.images.length, rightCell.images.length);

                    for (let idx = 0; idx < maxLen; idx++) {
                        item.matchings.push({
                            kunci_kiri: leftLines[idx] || null,
                            kunci_kanan: rightLines[idx] || null,
                            gambar_kiri: leftCell.images[idx] || null,
                            gambar_kanan: rightCell.images[idx] || null
                        });
                    }
                }
            } else if (tipe === 'ESSAY') {
                item.essay = {
                    kunci_jawaban: kunciCell.text || null,
                    kata_kunci: rubrikCell.text || null,
                    rubrik_penilaian: rubrikCell.text || null,
                    gambar_kunci: kunciCell.images[0] || null
                };
            }

            parsedQuestions.push(item);
        }
    }

    if (parsedQuestions.length > 0) {
        return parsedQuestions;
    }

    // 2. FALLBACK: Parsing Format Teks Bernomor di Word (1. [PG] [Bobot: 2] ... A. ... Kunci: A)
    const plainLines = stripHtmlTags(html).split('\n').map(l => l.trim()).filter(Boolean);
    let current = null;

    const pushCurrent = () => {
        if (current && current.teks_soal) {
            parsedQuestions.push(current);
        }
    };

    for (const line of plainLines) {
        const soalMatch = line.match(/^(\d+)[\.\)]\s*(?:\[(PG|BS|MJ|ESSAY|URAIAN)\])?\s*(?:\[Bobot\s*:\s*(\d+(?:\.\d+)?)\])?\s*(.+)$/i);
        if (soalMatch) {
            pushCurrent();
            const detectedType = normalizeQuestionType(soalMatch[2] || 'PG');
            current = {
                tipe_soal: detectedType,
                teks_soal: `<p>${soalMatch[4].trim()}</p>`,
                gambar_soal: null,
                bobot: Number(soalMatch[3]) || 1,
                options: [],
                matchings: [],
                essay: null
            };
            continue;
        }

        if (!current) continue;

        const optMatch = line.match(/^([A-E])[\.\)]\s*(.+)$/i);
        if (optMatch && (current.tipe_soal === 'PG' || current.tipe_soal === 'BS')) {
            current.options.push({
                abjad: optMatch[1].toUpperCase(),
                teks_opsi: optMatch[2].trim(),
                gambar_opsi: null,
                is_correct: 0
            });
            continue;
        }

        const kunciMatch = line.match(/^Kunci(?:\s*Jawaban)?\s*:\s*(.+)$/i);
        if (kunciMatch) {
            const ans = kunciMatch[1].trim();
            if (current.tipe_soal === 'PG' || current.tipe_soal === 'BS') {
                const ansUpper = ans.toUpperCase();
                current.options = current.options.map(o => ({
                    ...o,
                    is_correct: o.abjad === ansUpper ? 1 : 0
                }));
            } else if (current.tipe_soal === 'MJ') {
                ans.split('|').forEach(pair => {
                    const [k, v] = pair.split(':');
                    if (k && v) {
                        current.matchings.push({
                            kunci_kiri: k.trim(),
                            kunci_kanan: v.trim(),
                            gambar_kiri: null,
                            gambar_kanan: null
                        });
                    }
                });
            } else if (current.tipe_soal === 'ESSAY') {
                current.essay = {
                    kunci_jawaban: ans,
                    kata_kunci: null,
                    rubrik_penilaian: null,
                    gambar_kunci: null
                };
            }
            continue;
        }

        const rubrikMatch = line.match(/^(?:Rubrik|Kata\s*Kunci)\s*:\s*(.+)$/i);
        if (rubrikMatch && current.tipe_soal === 'ESSAY') {
            if (!current.essay) current.essay = { kunci_jawaban: null, kata_kunci: null, rubrik_penilaian: null, gambar_kunci: null };
            current.essay.kata_kunci = rubrikMatch[1].trim();
            current.essay.rubrik_penilaian = rubrikMatch[1].trim();
        }
    }

    pushCurrent();
    return parsedQuestions;
};

// ============================================================================
// IMPORT MASSAL: DOKUMEN WORD (.docx) + EKSTRAKSI GAMBAR OTOMATIS
// ============================================================================
const importSoalWord = async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: 'Mohon unggah dokumen Word (.docx).' });
    }

    const { examId } = req.params;
    const connection = await db.getConnection();
    const filePath = req.file.path;

    try {
        await connection.beginTransaction();

        let targetSubjectId = req.body.subject_id || null;
        if (examId) {
            const [examData] = await connection.query('SELECT subject_id FROM exams WHERE id = ?', [examId]);
            if (examData.length > 0) {
                targetSubjectId = examData[0].subject_id;
            } else {
                throw new Error('Jadwal Ujian tidak ditemukan di database.');
            }
        }

        if (!targetSubjectId) {
            throw new Error('Mata pelajaran tidak ditemukan untuk paket soal ini.');
        }

        const uploadDir = path.join(__dirname, '../public/uploads/soal');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }

        let imageCounter = 0;
        const result = await mammoth.convertToHtml(
            { path: filePath },
            {
                convertImage: mammoth.images.imgElement(async (image) => {
                    const buffer = await image.read();
                    const ext = (image.contentType || 'image/png').split('/')[1]?.replace('jpeg', 'jpg') || 'png';
                    imageCounter += 1;
                    const filename = `word_${Date.now()}_${imageCounter}.${ext}`;
                    fs.writeFileSync(path.join(uploadDir, filename), buffer);
                    return { src: `/uploads/soal/${filename}` };
                })
            }
        );

        const parsedList = parseWordHtmlToQuestions(result.value);

        if (parsedList.length === 0) {
            throw new Error('Tidak ditemukan format soal yang valid di dalam dokumen Word. Gunakan tabel template Word resmi.');
        }

        let importedCount = 0;

        for (const item of parsedList) {
            const [resSoal] = await connection.query(
                `INSERT INTO questions (exam_id, subject_id, tipe_soal, teks_soal, bobot, gambar_soal)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [examId || null, targetSubjectId, item.tipe_soal, item.teks_soal, item.bobot || 1, item.gambar_soal]
            );
            const questionId = resSoal.insertId;
            importedCount += 1;

            if ((item.tipe_soal === 'PG' || item.tipe_soal === 'BS') && Array.isArray(item.options)) {
                for (const opt of item.options) {
                    await connection.query(
                        `INSERT INTO question_options (question_id, teks_opsi, gambar_opsi, is_correct)
                         VALUES (?, ?, ?, ?)`,
                        [questionId, opt.teks_opsi || '', normalizeImagePath(opt.gambar_opsi), opt.is_correct ? 1 : 0]
                    );
                }
            } else if (item.tipe_soal === 'MJ' && Array.isArray(item.matchings)) {
                for (const m of item.matchings) {
                    await connection.query(
                        `INSERT INTO question_matchings (question_id, kunci_kiri, kunci_kanan, gambar_kiri, gambar_kanan)
                         VALUES (?, ?, ?, ?, ?)`,
                        [
                            questionId,
                            m.kunci_kiri || null,
                            m.kunci_kanan || null,
                            normalizeImagePath(m.gambar_kiri),
                            normalizeImagePath(m.gambar_kanan)
                        ]
                    );
                }
            } else if (item.tipe_soal === 'ESSAY') {
                const ess = item.essay || {};
                await connection.query(
                    `INSERT INTO question_essays (question_id, kunci_jawaban, kata_kunci, rubrik_penilaian, gambar_kunci)
                     VALUES (?, ?, ?, ?, ?)`,
                    [
                        questionId,
                        ess.kunci_jawaban || null,
                        ess.kata_kunci || null,
                        ess.rubrik_penilaian || null,
                        normalizeImagePath(ess.gambar_kunci)
                    ]
                );
            }
        }

        await connection.commit();
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

        res.status(200).json({
            success: true,
            message: `Import Word berhasil! ${importedCount} butir soal${imageCounter > 0 ? ` & ${imageCounter} gambar` : ''} berhasil ditambahkan.`,
            imported_count: importedCount,
            extracted_images: imageCounter
        });

    } catch (error) {
        await connection.rollback();
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        console.error('❌ Import Word Error:', error);
        res.status(500).json({ success: false, message: error.message || 'Gagal memproses dokumen Word.' });
    } finally {
        connection.release();
    }
};

// ============================================================================
// UPLOAD GAMBAR MASSAL & DELETE & FETCH SOAL
// ============================================================================
const uploadGambarMassal = (req, res) => {
    if (!req.files || req.files.length === 0) {
        return res.status(400).json({ success: false, message: 'Tidak ada gambar yang diunggah.' });
    }

    res.status(200).json({
        success: true,
        message: `${req.files.length} gambar berhasil diunggah!`,
        data: req.files.map(file => file.filename)
    });
};

const deleteQuestion = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { id } = req.params;
        await connection.beginTransaction();

        await connection.query('DELETE FROM question_options WHERE question_id = ?', [id]);
        await connection.query('DELETE FROM question_matchings WHERE question_id = ?', [id]);
        await connection.query('DELETE FROM question_essays WHERE question_id = ?', [id]);

        const [result] = await connection.query('DELETE FROM questions WHERE id = ?', [id]);

        if (result.affectedRows === 0) {
            throw new Error('Soal tidak ditemukan.');
        }

        await connection.commit();
        res.json({ success: true, message: 'Soal berhasil dihapus!' });
    } catch (error) {
        await connection.rollback();
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

const hydrateQuestionRelations = async (executor, question) => {
    const tipe = normalizeQuestionType(question.tipe_soal);
    question.tipe_soal = tipe;
    question.gambar_soal_url = resolveImageUrl(question.gambar_soal);

    if (tipe === 'PG' || tipe === 'BS') {
        const [options] = await executor.query(
            'SELECT * FROM question_options WHERE question_id = ? ORDER BY id ASC',
            [question.id]
        );
        const mappedOptions = options.map(o => ({
            ...o,
            gambar_opsi_url: resolveImageUrl(o.gambar_opsi)
        }));
        question.options = mappedOptions;
        question.opsi_jawaban = mappedOptions;
    } else if (tipe === 'MJ') {
        const [matchings] = await executor.query(
            'SELECT * FROM question_matchings WHERE question_id = ? ORDER BY id ASC',
            [question.id]
        );
        question.matchings = matchings.map(m => ({
            ...m,
            gambar_kiri_url: resolveImageUrl(m.gambar_kiri),
            gambar_kanan_url: resolveImageUrl(m.gambar_kanan)
        }));
    } else if (tipe === 'ESSAY') {
        const [essays] = await executor.query(
            'SELECT * FROM question_essays WHERE question_id = ? LIMIT 1',
            [question.id]
        );
        const essayData = essays[0] || null;
        question.essay = essayData
            ? { ...essayData, gambar_kunci_url: resolveImageUrl(essayData.gambar_kunci) }
            : null;
        question.kunci_jawaban = essayData?.kunci_jawaban || '';
        question.kata_kunci = essayData?.kata_kunci || '';
        question.rubrik_penilaian = essayData?.rubrik_penilaian || '';
    }

    return question;
};

const getQuestionsBySubject = async (req, res) => {
    try {
        const { subject_id } = req.params;
        const [questions] = await db.query('SELECT * FROM questions WHERE subject_id = ? ORDER BY id ASC', [subject_id]);

        for (let i = 0; i < questions.length; i++) {
            await hydrateQuestionRelations(db, questions[i]);
        }

        res.json({ success: true, data: questions });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const getQuestionsByExam = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { examId } = req.params;
        const [questions] = await connection.query('SELECT * FROM questions WHERE exam_id = ? ORDER BY id ASC', [examId]);

        for (let i = 0; i < questions.length; i++) {
            await hydrateQuestionRelations(connection, questions[i]);
        }

        res.json({ success: true, data: questions });
    } catch (error) {
        console.error('❌ Error Fetch Questions by Exam:', error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
};

const getQuestionById = async (req, res) => {
    try {
        const { id } = req.params;
        const [questions] = await db.query('SELECT * FROM questions WHERE id = ?', [id]);

        if (questions.length === 0) {
            return res.status(404).json({ success: false, message: 'Soal tidak ditemukan.' });
        }

        const question = await hydrateQuestionRelations(db, questions[0]);
        res.json({ success: true, data: question });
    } catch (error) {
        console.error('❌ Error Get Detail Soal:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ============================================================================
// DOWNLOAD TEMPLATE WORD (.docx) — FORMAT TABEL STANDAR PARSER
// ============================================================================
const makeCell = (text, bold = false) => {
    const lines = String(text ?? '').split('\n');
    return new TableCell({
        children: lines.map(
            (line) =>
                new Paragraph({
                    children: [new TextRun({ text: line, bold, size: 18 })],
                    spacing: { after: 60 }
                })
        )
    });
};

const downloadTemplateWord = async (req, res) => {
    try {
        const tableRows = [
            new TableRow({
                tableHeader: true,
                children: [
                    makeCell('Tipe', true),
                    makeCell('Soal', true),
                    makeCell('Opsi A', true),
                    makeCell('Opsi B', true),
                    makeCell('Opsi C', true),
                    makeCell('Opsi D', true),
                    makeCell('Opsi E', true),
                    makeCell('Kunci', true),
                    makeCell('Bobot', true),
                    makeCell('Rubrik', true)
                ]
            }),
            new TableRow({
                children: [
                    makeCell('PG'),
                    makeCell('Organel sel yang berfungsi sebagai tempat respirasi seluler dan penghasil energi (ATP) adalah ....'),
                    makeCell('Ribosom'),
                    makeCell('Mitokondria'),
                    makeCell('Lisosom'),
                    makeCell('Badan Golgi'),
                    makeCell('Retikulum Endoplasma'),
                    makeCell('B'),
                    makeCell('2'),
                    makeCell('')
                ]
            }),
            new TableRow({
                children: [
                    makeCell('BS'),
                    makeCell('Air murni pada tekanan 1 atm mendidih pada suhu 100 derajat Celcius.'),
                    makeCell('Benar'),
                    makeCell('Salah'),
                    makeCell(''),
                    makeCell(''),
                    makeCell(''),
                    makeCell('A'),
                    makeCell('1'),
                    makeCell('')
                ]
            }),
            new TableRow({
                children: [
                    makeCell('MJ'),
                    makeCell('Pasangkan besaran pokok berikut dengan satuan SI yang tepat!'),
                    makeCell('Panjang\nMassa\nWaktu'),
                    makeCell('Meter (m)\nKilogram (kg)\nSekon (s)'),
                    makeCell(''),
                    makeCell(''),
                    makeCell(''),
                    makeCell(''),
                    makeCell('3'),
                    makeCell('')
                ]
            }),
            new TableRow({
                children: [
                    makeCell('ESSAY'),
                    makeCell('Jelaskan perbedaan utama antara sel prokariotik dan sel eukariotik!'),
                    makeCell(''),
                    makeCell(''),
                    makeCell(''),
                    makeCell(''),
                    makeCell(''),
                    makeCell('Sel prokariotik tidak memiliki membran inti sel, sedangkan sel eukariotik memiliki membran inti.'),
                    makeCell('5'),
                    makeCell('membran inti, nukleus, prokariotik, eukariotik')
                ]
            })
        ];

        const doc = new Document({
            sections: [
                {
                    properties: {},
                    children: [
                        new Paragraph({
                            text: 'TEMPLATE IMPORT SOAL CBT (WORD .DOCX)',
                            heading: HeadingLevel.HEADING_1,
                            alignment: AlignmentType.CENTER
                        }),
                        new Paragraph({
                            children: [
                                new TextRun({
                                    text: 'Petunjuk: Isi butir soal pada tabel di bawah ini. Anda dapat menyisipkan (Insert/Paste) gambar langsung di sel Soal, Opsi A–E, maupun Kunci (Essay). Khusus soal Menjodohkan (MJ), pisahkan tiap item dengan Enter (baris baru) di kolom Opsi A (kiri) dan sejajar di kolom Opsi B (kanan), atau tulis format Kiri:Kanan | Kiri:Kanan di kolom Kunci.',
                                    italics: true,
                                    size: 18
                                })
                            ],
                            spacing: { after: 250 }
                        }),
                        new Table({
                            width: { size: 100, type: WidthType.PERCENTAGE },
                            rows: tableRows
                        })
                    ]
                }
            ]
        });

        const buffer = await Packer.toBuffer(doc);
        res.setHeader('Content-Disposition', 'attachment; filename="Template_Import_Soal_CBT.docx"');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        return res.send(buffer);
    } catch (error) {
        console.error('Error generate template Word:', error);
        return res.status(500).json({ success: false, message: 'Gagal membuat template Word (.docx).' });
    }
};

// ============================================================================
// DOWNLOAD TEMPLATE EXCEL (.xlsx) — SELARAS DENGAN importSoalExcel
// ============================================================================
const downloadTemplateExcel = async (req, res) => {
    try {
        const rows = [
            {
                'Tipe Soal': 'PG',
                'Teks Soal': 'Ibukota negara Indonesia yang baru di Kalimantan Timur bernama ....',
                'Gambar Soal': '',
                'Opsi A': 'Balikpapan',
                'Gambar Opsi A': '',
                'Opsi B': 'Samarinda',
                'Gambar Opsi B': '',
                'Opsi C': 'Nusantara',
                'Gambar Opsi C': '',
                'Opsi D': 'Pontianak',
                'Gambar Opsi D': '',
                'Opsi E': 'Banjarmasin',
                'Gambar Opsi E': '',
                'Kunci Jawaban': 'C',
                'Kunci Menjodohkan': '',
                'Kata Kunci': '',
                'Rubrik Penilaian': '',
                'Bobot': 2
            },
            {
                'Tipe Soal': 'BS',
                'Teks Soal': 'Matahari terbit dari arah barat.',
                'Gambar Soal': '',
                'Opsi A': 'Benar',
                'Gambar Opsi A': '',
                'Opsi B': 'Salah',
                'Gambar Opsi B': '',
                'Opsi C': '',
                'Gambar Opsi C': '',
                'Opsi D': '',
                'Gambar Opsi D': '',
                'Opsi E': '',
                'Gambar Opsi E': '',
                'Kunci Jawaban': 'B',
                'Kunci Menjodohkan': '',
                'Kata Kunci': '',
                'Rubrik Penilaian': '',
                'Bobot': 1
            },
            {
                'Tipe Soal': 'MJ',
                'Teks Soal': 'Pasangkan negara berikut dengan ibukotanya!',
                'Gambar Soal': '',
                'Opsi A': '',
                'Gambar Opsi A': '',
                'Opsi B': '',
                'Gambar Opsi B': '',
                'Opsi C': '',
                'Gambar Opsi C': '',
                'Opsi D': '',
                'Gambar Opsi D': '',
                'Opsi E': '',
                'Gambar Opsi E': '',
                'Kunci Jawaban': '',
                'Kunci Menjodohkan': 'Jepang:Tokyo|Korea Selatan:Seoul|Thailand:Bangkok',
                'Kata Kunci': '',
                'Rubrik Penilaian': '',
                'Bobot': 3
            },
            {
                'Tipe Soal': 'ESSAY',
                'Teks Soal': 'Sebutkan 3 faktor yang memengaruhi laju fotosintesis pada tumbuhan hijau!',
                'Gambar Soal': '',
                'Opsi A': '',
                'Gambar Opsi A': '',
                'Opsi B': '',
                'Gambar Opsi B': '',
                'Opsi C': '',
                'Gambar Opsi C': '',
                'Opsi D': '',
                'Gambar Opsi D': '',
                'Opsi E': '',
                'Gambar Opsi E': '',
                'Kunci Jawaban': 'Intensitas cahaya matahari, konsentrasi karbon dioksida (CO2), dan suhu lingkungan.',
                'Kunci Menjodohkan': '',
                'Kata Kunci': 'cahaya, karbon dioksida, CO2, suhu, klorofil',
                'Rubrik Penilaian': 'Skor 5 jika menyebutkan 3 faktor dengan benar; Skor 3 jika 2 faktor; Skor 1 jika 1 faktor.',
                'Bobot': 5
            }
        ];

        const worksheet = xlsx.utils.json_to_sheet(rows);
        const workbook = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(workbook, worksheet, 'Template_Soal');

        const excelBuffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Disposition', 'attachment; filename="Template_Import_Soal_CBT.xlsx"');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return res.send(excelBuffer);
    } catch (error) {
        console.error('Error generate template Excel:', error);
        return res.status(500).json({ success: false, message: 'Gagal membuat template Excel (.xlsx).' });
    }
};

module.exports = {
    tambahSoal,
    updateSoal,
    duplicateQuestion,
    bulkDeleteQuestions,
    bulkUpdateBobot,
    importSoalExcel,
    importSoalWord,
    uploadGambarMassal,
    getQuestionById,
    getQuestionsBySubject,
    getQuestionsByExam,
    deleteQuestion,
    downloadTemplateWord,
    downloadTemplateExcel
};