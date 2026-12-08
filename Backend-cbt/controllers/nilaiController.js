const db = require('../config/db');
const { generateDeskripsiKurmer } = require('../utils/generateDeskripsi');

// Helper: Normalisasi Kategori Ujian (PSTS, PSAS, PSAT, PSAJ)
const normalizeBaseExamType = (raw) => {
    const val = String(raw || '').trim().toUpperCase();
    if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
    if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
    if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
    if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
    return 'PSAS';
};

// Helper: Parse JSON kelas_peserta dengan aman
const parseKelasPeserta = (raw) => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.map(String);
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
};

// Helper: Ambil Tahun Ajaran Aktif jika parameter kosong
const resolveAcademicYearId = async (academic_year_id) => {
    if (academic_year_id && academic_year_id !== 'undefined' && academic_year_id !== 'null') {
        return academic_year_id;
    }
    const [rows] = await db.query('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1');
    return rows.length > 0 ? rows[0].id : null;
};

// Helper: Ambil KKM berdasarkan tingkat kelas & tahun ajaran
const resolveKkmValue = async (grade_level, academic_year_id) => {
    const cleanLevel = String(grade_level || '').replace(/[^0-9]/g, '') || String(grade_level || '7').trim();
    const [kkmRows] = await db.query(
        'SELECT kkm_value FROM kkm_settings WHERE TRIM(CAST(grade_level AS CHAR)) = ? AND academic_year_id = ? LIMIT 1',
        [cleanLevel, academic_year_id]
    );
    if (kkmRows.length > 0) return Number(kkmRows[0].kkm_value);

    if (cleanLevel === '7') return 66;
    if (cleanLevel === '8') return 68;
    return 70;
};

// ==========================================
// 1. GET DAFTAR KELAS & MAPEL MURNI DARI JADWAL UJIAN (EXAMS)
// ==========================================
const getAksesPenilaian = async (req, res) => {
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);
    const userRole = req.user?.role;
    const userId = req.user?.id;

    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        // A. Ambil KKM per tingkat
        const [kkmRows] = await db.query(
            'SELECT grade_level, kkm_value FROM kkm_settings WHERE academic_year_id = ?',
            [academic_year_id]
        );
        const kkmMap = { '7': 66, '8': 68, '9': 70 };
        kkmRows.forEach(r => {
            const key = String(r.grade_level).replace(/[^0-9]/g, '') || String(r.grade_level).trim();
            kkmMap[key] = Number(r.kkm_value);
        });

        // B. Ambil semua kelas (kecuali Alumni) & hitung total siswa AKTIF per kelas
        const [allClasses] = await db.query(`
            SELECT id, nama_kelas, tingkat
            FROM classes
            WHERE LOWER(TRIM(nama_kelas)) NOT LIKE '%alumni%'
              AND LOWER(TRIM(COALESCE(tingkat, ''))) NOT LIKE '%alumni%'
            ORDER BY nama_kelas ASC
        `);
        const [siswaCounts] = await db.query(
            `SELECT class_id, COUNT(*) AS total_siswa FROM users_siswa WHERE status = 'Aktif' GROUP BY class_id`
        );
        const totalSiswaMap = {};
        siswaCounts.forEach(r => { totalSiswaMap[String(r.class_id)] = Number(r.total_siswa); });

        // C. Ambil jadwal ujian HANYA dari tabel exams sesuai TA & Tipe Ujian Aktif
        const [exams] = await db.query(`
            SELECT 
                e.id AS exam_id,
                e.subject_id,
                sub.nama_mapel,
                e.kelas_peserta,
                e.guru_id,
                u.nama_lengkap AS guru_utama
            FROM exams e
            JOIN subjects sub ON e.subject_id = sub.id
            JOIN exam_types et ON e.exam_type_id = et.id
            LEFT JOIN users_staff u ON e.guru_id = u.id
            WHERE e.academic_year_id = ?
              AND (
                UPPER(et.kode_ujian) = ?
                OR UPPER(et.nama_ujian) LIKE CONCAT('%', ?, '%')
                OR UPPER(et.nama_ujian) = UPPER(?)
              )
            ORDER BY sub.nama_mapel ASC
        `, [academic_year_id, baseTipe, baseTipe, rawTipeUjian]);

        const examIds = exams.map(e => e.exam_id);

        // D. Ambil detail multi-guru (exam_teachers) & jumlah siswa aktif berstatus 'Selesai'
        const examTeachersMap = {};
        const selesaiMap = {};

        if (examIds.length > 0) {
            const [etRows] = await db.query(`
                SELECT ext.exam_id, ext.teacher_id, ext.class_id, st.nama_lengkap
                FROM exam_teachers ext
                JOIN users_staff st ON ext.teacher_id = st.id
                WHERE ext.exam_id IN (?)
            `, [examIds]);

            etRows.forEach(r => {
                if (!examTeachersMap[r.exam_id]) examTeachersMap[r.exam_id] = [];
                examTeachersMap[r.exam_id].push(r);
            });

            const [doneRows] = await db.query(`
                SELECT se.exam_id, s.class_id, COUNT(DISTINCT se.siswa_id) AS jml_selesai
                FROM student_exams se
                JOIN users_siswa s ON se.siswa_id = s.id
                WHERE se.exam_id IN (?)
                  AND s.status = 'Aktif'
                  AND se.status = 'Selesai'
                GROUP BY se.exam_id, s.class_id
            `, [examIds]);

            doneRows.forEach(r => {
                selesaiMap[`${r.exam_id}_${r.class_id}`] = Number(r.jml_selesai);
            });
        }

        // E. Cek hak akses & petakan murni berdasarkan kelas_peserta pada jadwal ujian
        const isAdminOrKepsek = userRole === 'admin' || userRole === 'kepala_sekolah';

        const [homeroomRows] = !isAdminOrKepsek
            ? await db.query(
                'SELECT class_id FROM homeroom_teachers WHERE teacher_id = ? AND academic_year_id = ?',
                [userId, academic_year_id]
            )
            : [[]];
        const homeroomClassIds = new Set(homeroomRows.map(h => String(h.class_id)));

        const classSubjectsMap = {};
        allClasses.forEach(c => {
            classSubjectsMap[String(c.id)] = new Map();
        });

        exams.forEach(ex => {
            const kelasIds = parseKelasPeserta(ex.kelas_peserta);
            const assignedTeachers = examTeachersMap[ex.exam_id] || [];

            kelasIds.forEach(cidStr => {
                if (!classSubjectsMap[cidStr]) return;

                // Validasi akses: Admin/Kepsek, Guru Pengampu Ujian, atau Wali Kelas khusus PSTS
                const isWaliPsts = baseTipe === 'PSTS' && homeroomClassIds.has(cidStr);
                const isExamTeacher =
                    isAdminOrKepsek ||
                    String(ex.guru_id) === String(userId) ||
                    assignedTeachers.some(
                        t => String(t.teacher_id) === String(userId) && (t.class_id === null || String(t.class_id) === cidStr)
                    );

                if (!isExamTeacher && !isWaliPsts) return;

                // Tentukan nama guru pengampu untuk kelas ini
                const classSpecificTeachers = assignedTeachers.filter(t => String(t.class_id) === cidStr);
                const generalTeachers = assignedTeachers.filter(t => t.class_id === null);
                const guruNames = classSpecificTeachers.length > 0
                    ? [...new Set(classSpecificTeachers.map(t => t.nama_lengkap))].join(', ')
                    : generalTeachers.length > 0
                    ? [...new Set(generalTeachers.map(t => t.nama_lengkap))].join(', ')
                    : (ex.guru_utama || 'Guru Pengampu');

                const selesaiCount = selesaiMap[`${ex.exam_id}_${cidStr}`] || 0;
                const totalSiswa = totalSiswaMap[cidStr] || 0;

                const existing = classSubjectsMap[cidStr].get(String(ex.subject_id));
                if (!existing) {
                    classSubjectsMap[cidStr].set(String(ex.subject_id), {
                        exam_id: ex.exam_id,
                        subject_id: ex.subject_id,
                        nama_mapel: ex.nama_mapel,
                        nama_guru: guruNames,
                        selesai: selesaiCount,
                        total_siswa: totalSiswa,
                        via_wali_kelas: !isExamTeacher && isWaliPsts
                    });
                } else if (selesaiCount > existing.selesai) {
                    existing.selesai = selesaiCount;
                    existing.exam_id = ex.exam_id;
                    existing.nama_guru = guruNames;
                }
            });
        });

        // Hanya kembalikan kelas yang memiliki jadwal ujian yang bisa diakses
        const classesWithSubjects = allClasses
            .map(cls => {
                const subList = Array.from(classSubjectsMap[String(cls.id)].values()).sort((a, b) =>
                    a.nama_mapel.localeCompare(b.nama_mapel)
                );
                return {
                    id: cls.id,
                    nama_kelas: cls.nama_kelas,
                    tingkat: cls.tingkat,
                    total_siswa: totalSiswaMap[String(cls.id)] || 0,
                    subjects: subList
                };
            })
            .filter(c => c.subjects.length > 0);

        res.json({
            success: true,
            is_admin: isAdminOrKepsek,
            classes: classesWithSubjects,
            kkm_map: kkmMap
        });
    } catch (error) {
        console.error('Error getAksesPenilaian:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 2. GET DAFTAR NILAI SISWA + NILAI ASLI CBT
// ==========================================
const getNilaiKelas = async (req, res) => {
    const { class_id, subject_id } = req.query;
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);

    if (!class_id || !subject_id) {
        return res.status(400).json({ success: false, message: 'Parameter kelas dan mata pelajaran wajib diisi.' });
    }

    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        const [classData] = await db.query('SELECT tingkat FROM classes WHERE id = ?', [class_id]);
        const grade_level = classData.length > 0 ? classData[0].tingkat : '7';
        const kkm = await resolveKkmValue(grade_level, academic_year_id);

        const query = `
            SELECT 
                s.id AS siswa_id,
                s.nis,
                s.nisn,
                s.nama AS nama_siswa,
                sg.id AS grade_id,
                sg.nilai_ujian AS saved_nilai_ujian,
                sg.nilai_raport,
                sg.nilai_keterampilan,
                sg.deskripsi_pengetahuan,
                sg.deskripsi_keterampilan,
                (
                    SELECT ROUND(AVG(se.nilai_akhir), 2)
                    FROM student_exams se
                    JOIN exams e ON se.exam_id = e.id
                    JOIN exam_types et ON e.exam_type_id = et.id
                    WHERE se.siswa_id = s.id
                      AND e.subject_id = ?
                      AND e.academic_year_id = ?
                      AND JSON_CONTAINS(e.kelas_peserta, CAST(? AS CHAR))
                      AND (
                        UPPER(et.kode_ujian) = ?
                        OR UPPER(et.nama_ujian) LIKE CONCAT('%', ?, '%')
                        OR UPPER(et.nama_ujian) = UPPER(?)
                      )
                      AND se.status = 'Selesai'
                      AND se.nilai_akhir IS NOT NULL
                ) AS cbt_nilai_asli
            FROM users_siswa s
            LEFT JOIN student_grades sg 
                ON s.id = sg.siswa_id 
                AND sg.subject_id = ? 
                AND sg.academic_year_id = ?
                AND (UPPER(sg.tipe_ujian) = ? OR UPPER(sg.tipe_ujian) LIKE CONCAT('%', ?, '%'))
            WHERE s.class_id = ?
              AND s.status = 'Aktif'
            ORDER BY s.nama ASC
        `;

        const [rows] = await db.query(query, [
            subject_id, academic_year_id, String(class_id), baseTipe, baseTipe, rawTipeUjian,
            subject_id, academic_year_id, baseTipe, baseTipe,
            class_id
        ]);

        const formatted = rows.map(r => {
            const nilaiUjianAsli = r.cbt_nilai_asli !== null
                ? Number(r.cbt_nilai_asli)
                : (r.saved_nilai_ujian !== null ? Number(r.saved_nilai_ujian) : null);

            return {
                siswa_id: r.siswa_id,
                nis: r.nis,
                nisn: r.nisn,
                nama_siswa: r.nama_siswa,
                nilai_ujian: nilaiUjianAsli,
                nilai_raport: r.nilai_raport !== null
                    ? Number(r.nilai_raport)
                    : (nilaiUjianAsli !== null ? Math.round(nilaiUjianAsli) : ''),
                nilai_keterampilan: r.nilai_keterampilan || '',
                deskripsi_pengetahuan: r.deskripsi_pengetahuan || '',
                deskripsi_keterampilan: r.deskripsi_keterampilan || '',
                sudah_tersimpan: r.grade_id !== null
            };
        });

        res.json({
            success: true,
            kkm,
            tipe_ujian: baseTipe,
            data: formatted
        });
    } catch (error) {
        console.error('Error getNilaiKelas:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 3. SIMPAN NILAI SATUAN
// ==========================================
const simpanNilaiGuru = async (req, res) => {
    const {
        siswa_id, subject_id, class_id,
        nilai_ujian = null, nilai_raport, array_tp
    } = req.body;
    const baseTipe = normalizeBaseExamType(req.body.tipe_ujian || 'PSAS');

    try {
        const academic_year_id = await resolveAcademicYearId(req.body.academic_year_id);
        const [classData] = await db.query('SELECT tingkat AS grade_level FROM classes WHERE id = ?', [class_id]);
        const grade_level = classData.length > 0 ? classData[0].grade_level : '7';
        const kkm = await resolveKkmValue(grade_level, academic_year_id);

        const deskripsi_otomatis = baseTipe === 'PSTS'
            ? '-'
            : generateDeskripsiKurmer(nilai_raport, array_tp, kkm);

        const query = `
            INSERT INTO student_grades 
            (siswa_id, subject_id, class_id, academic_year_id, tipe_ujian, nilai_ujian, nilai_raport, deskripsi_pengetahuan)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
            nilai_ujian = COALESCE(VALUES(nilai_ujian), nilai_ujian),
            nilai_raport = VALUES(nilai_raport),
            deskripsi_pengetahuan = VALUES(deskripsi_pengetahuan)
        `;

        await db.query(query, [
            siswa_id, subject_id, class_id, academic_year_id,
            baseTipe, nilai_ujian, nilai_raport, deskripsi_otomatis
        ]);

        res.json({
            success: true,
            message: 'Nilai berhasil disimpan!',
            kkm_yang_dipakai: kkm,
            hasil_deskripsi: deskripsi_otomatis
        });
    } catch (error) {
        console.error('Error Simpan Nilai:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 4. SIMPAN NILAI MASSAL / BULK PER KELAS
// ==========================================
const simpanNilaiBulk = async (req, res) => {
    const {
        subject_id, class_id,
        array_tp = [], grades = []
    } = req.body;
    const baseTipe = normalizeBaseExamType(req.body.tipe_ujian || 'PSAS');

    if (!Array.isArray(grades) || grades.length === 0) {
        return res.status(400).json({ success: false, message: 'Data nilai siswa kosong.' });
    }

    try {
        const academic_year_id = await resolveAcademicYearId(req.body.academic_year_id);
        const [classData] = await db.query('SELECT tingkat AS grade_level FROM classes WHERE id = ?', [class_id]);
        const grade_level = classData.length > 0 ? classData[0].grade_level : '7';
        const kkm = await resolveKkmValue(grade_level, academic_year_id);

        const validTps = Array.isArray(array_tp) ? array_tp.map(t => String(t).trim()).filter(Boolean) : [];

        const values = grades
            .filter(g => g.nilai_raport !== '' && g.nilai_raport !== null && g.nilai_raport !== undefined)
            .map(g => {
                const nilaiRaportBulat = Math.min(100, Math.max(0, Math.round(Number(g.nilai_raport))));
                const nilaiUjianAsli = g.nilai_ujian !== '' && g.nilai_ujian !== null && g.nilai_ujian !== undefined
                    ? Number(g.nilai_ujian)
                    : null;

                let deskripsiFinal = String(g.deskripsi_pengetahuan || '').trim();
                if (baseTipe !== 'PSTS') {
                    if (validTps.length > 0 && (!g.manual_deskripsi || !deskripsiFinal || deskripsiFinal === '-')) {
                        deskripsiFinal = generateDeskripsiKurmer(nilaiRaportBulat, validTps, kkm);
                    } else if (!deskripsiFinal) {
                        deskripsiFinal = '-';
                    }
                } else {
                    deskripsiFinal = '-';
                }

                return [
                    g.siswa_id,
                    subject_id,
                    class_id,
                    academic_year_id,
                    baseTipe,
                    nilaiUjianAsli,
                    nilaiRaportBulat,
                    deskripsiFinal
                ];
            });

        if (values.length === 0) {
            return res.status(400).json({ success: false, message: 'Tidak ada nilai valid untuk disimpan.' });
        }

        const query = `
            INSERT INTO student_grades 
            (siswa_id, subject_id, class_id, academic_year_id, tipe_ujian, nilai_ujian, nilai_raport, deskripsi_pengetahuan)
            VALUES ?
            ON DUPLICATE KEY UPDATE 
            nilai_ujian = COALESCE(VALUES(nilai_ujian), nilai_ujian),
            nilai_raport = VALUES(nilai_raport),
            deskripsi_pengetahuan = VALUES(deskripsi_pengetahuan)
        `;

        await db.query(query, [values]);

        res.json({
            success: true,
            message: `Berhasil menyimpan ${values.length} data nilai ${baseTipe}!`,
            kkm
        });
    } catch (error) {
        console.error('Error Simpan Nilai Bulk:', error);
        res.status(500).json({ success: false, message: 'Gagal menyimpan nilai massal: ' + error.message });
    }
};

// ==========================================
// 5. TERAPKAN DESKRIPSI TP KE SELURUH KELAS PADA MAPEL TERSEBUT
// ==========================================
const terapkanTpMassal = async (req, res) => {
    const { subject_id, class_ids = [], array_tp = [] } = req.body;
    const baseTipe = normalizeBaseExamType(req.body.tipe_ujian || 'PSAS');

    if (baseTipe === 'PSTS') {
        return res.status(400).json({ success: false, message: 'Periode PSTS tidak menggunakan deskripsi capaian kompetensi.' });
    }

    const validTps = Array.isArray(array_tp) ? array_tp.map(t => String(t).trim()).filter(Boolean) : [];
    if (!subject_id || !Array.isArray(class_ids) || class_ids.length === 0 || validTps.length === 0) {
        return res.status(400).json({ success: false, message: 'Parameter mata pelajaran, kelas, dan Tujuan Pembelajaran wajib diisi.' });
    }

    try {
        const academic_year_id = await resolveAcademicYearId(req.body.academic_year_id);

        // Ambil informasi tingkat & nama kelas untuk daftar class_ids
        const [classRows] = await db.query(
            'SELECT id, nama_kelas, tingkat FROM classes WHERE id IN (?)',
            [class_ids]
        );
        const classInfoMap = new Map(classRows.map(c => [String(c.id), c]));

        let totalSiswaUpdated = 0;
        let totalKelasUpdated = 0;
        const upsertValues = [];

        for (const cid of class_ids) {
            const clsInfo = classInfoMap.get(String(cid));
            if (!clsInfo) continue;

            const kkm = await resolveKkmValue(clsInfo.tingkat, academic_year_id);

            // Ambil nilai tersimpan & fallback nilai CBT asli siswa aktif di kelas ini
            const [studentRows] = await db.query(`
                SELECT 
                    s.id AS siswa_id,
                    sg.nilai_ujian AS saved_nilai_ujian,
                    sg.nilai_raport,
                    (
                        SELECT ROUND(AVG(se.nilai_akhir), 2)
                        FROM student_exams se
                        JOIN exams e ON se.exam_id = e.id
                        JOIN exam_types et ON e.exam_type_id = et.id
                        WHERE se.siswa_id = s.id
                          AND e.subject_id = ?
                          AND e.academic_year_id = ?
                          AND JSON_CONTAINS(e.kelas_peserta, CAST(? AS CHAR))
                          AND (
                            UPPER(et.kode_ujian) = ?
                            OR UPPER(et.nama_ujian) LIKE CONCAT('%', ?, '%')
                          )
                          AND se.status = 'Selesai'
                          AND se.nilai_akhir IS NOT NULL
                    ) AS cbt_nilai_asli
                FROM users_siswa s
                LEFT JOIN student_grades sg 
                    ON s.id = sg.siswa_id 
                    AND sg.subject_id = ? 
                    AND sg.academic_year_id = ?
                    AND (UPPER(sg.tipe_ujian) = ? OR UPPER(sg.tipe_ujian) LIKE CONCAT('%', ?, '%'))
                WHERE s.class_id = ?
                  AND s.status = 'Aktif'
            `, [
                subject_id, academic_year_id, String(cid), baseTipe, baseTipe,
                subject_id, academic_year_id, baseTipe, baseTipe,
                cid
            ]);

            let classHasUpdates = false;
            studentRows.forEach(r => {
                const nilaiCbt = r.cbt_nilai_asli !== null
                    ? Number(r.cbt_nilai_asli)
                    : (r.saved_nilai_ujian !== null ? Number(r.saved_nilai_ujian) : null);

                const nilaiRaportFinal = r.nilai_raport !== null
                    ? Math.min(100, Math.max(0, Math.round(Number(r.nilai_raport))))
                    : (nilaiCbt !== null ? Math.min(100, Math.max(0, Math.round(nilaiCbt))) : null);

                if (nilaiRaportFinal === null) return;

                const deskripsiOtomatis = generateDeskripsiKurmer(nilaiRaportFinal, validTps, kkm);
                upsertValues.push([
                    r.siswa_id,
                    subject_id,
                    cid,
                    academic_year_id,
                    baseTipe,
                    nilaiCbt,
                    nilaiRaportFinal,
                    deskripsiOtomatis
                ]);
                totalSiswaUpdated++;
                classHasUpdates = true;
            });

            if (classHasUpdates) totalKelasUpdated++;
        }

        if (upsertValues.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Belum ada siswa yang memiliki nilai ujian atau nilai raport pada kelas-kelas tersebut.'
            });
        }

        const query = `
            INSERT INTO student_grades 
            (siswa_id, subject_id, class_id, academic_year_id, tipe_ujian, nilai_ujian, nilai_raport, deskripsi_pengetahuan)
            VALUES ?
            ON DUPLICATE KEY UPDATE 
            nilai_ujian = COALESCE(VALUES(nilai_ujian), nilai_ujian),
            nilai_raport = VALUES(nilai_raport),
            deskripsi_pengetahuan = VALUES(deskripsi_pengetahuan)
        `;

        await db.query(query, [upsertValues]);

        res.json({
            success: true,
            message: `Berhasil menerapkan & menyimpan deskripsi TP untuk ${totalSiswaUpdated} siswa di ${totalKelasUpdated} kelas!`,
            total_siswa: totalSiswaUpdated,
            total_kelas: totalKelasUpdated
        });
    } catch (error) {
        console.error('Error terapkanTpMassal:', error);
        res.status(500).json({ success: false, message: 'Gagal menerapkan deskripsi TP ke semua kelas: ' + error.message });
    }
};

module.exports = {
    getAksesPenilaian,
    getNilaiKelas,
    simpanNilaiGuru,
    simpanNilaiBulk,
    terapkanTpMassal
};