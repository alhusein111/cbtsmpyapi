const db = require('../config/db');

// ==========================================
// HELPER: NORMALISASI KATEGORI UJIAN (PSTS, PSAS, PSAT, PSAJ)
// ==========================================
const normalizeBaseExamType = (raw) => {
    const val = String(raw || '').trim().toUpperCase();
    if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
    if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
    if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
    if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
    return 'PSAS';
};

const isDeskripsiValid = (val) => {
    if (val === null || val === undefined) return false;
    const trimmed = String(val).trim();
    return trimmed !== '' && trimmed !== '-';
};

// Evaluasi 3 syarat kelengkapan kewalian per siswa (Prestasi dikecualikan)
const evaluateStudentKewalian = (hr) => {
    if (!hr) {
        return {
            absensi_terisi: false,
            catatan_terisi: false,
            ekskul_terisi: false,
            kewalian_lengkap: false
        };
    }

    const adaCatatan = isDeskripsiValid(hr.catatan_wali_kelas);
    const adaEkskul = Number(hr.jumlah_ekskul) > 0;
    // Absensi dianggap terisi jika wali kelas sudah klik simpan form Absensi & Catatan (is_absensi_saved = 1),
    // ATAU memiliki input S/I/A > 0, ATAU sudah mengisi catatan wali kelas (kompatibilitas data lama)
    const adaAbsensi =
        Number(hr.is_absensi_saved) === 1 ||
        Number(hr.sakit) > 0 ||
        Number(hr.izin) > 0 ||
        Number(hr.alpa) > 0 ||
        adaCatatan;

    return {
        absensi_terisi: adaAbsensi,
        catatan_terisi: adaCatatan,
        ekskul_terisi: adaEkskul,
        kewalian_lengkap: adaAbsensi && adaCatatan && adaEkskul
    };
};

// ==========================================
// HELPER: PASTIKAN KOLOM URUTAN & ALIAS MAPEL TERSEDIA
// ==========================================
let subjectColsChecked = false;
const ensureSubjectRaportColumns = async () => {
    if (subjectColsChecked) return;
    try {
        const [cols] = await db.query(`
            SELECT COLUMN_NAME 
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_SCHEMA = DATABASE() 
              AND TABLE_NAME = 'subjects' 
              AND COLUMN_NAME IN ('urutan_raport', 'nama_alias')
        `);
        const existing = new Set(cols.map(c => c.COLUMN_NAME));
        if (!existing.has('urutan_raport')) {
            await db.query('ALTER TABLE subjects ADD COLUMN urutan_raport INT DEFAULT 999');
        }
        if (!existing.has('nama_alias')) {
            await db.query('ALTER TABLE subjects ADD COLUMN nama_alias VARCHAR(150) NULL');
        }
        subjectColsChecked = true;
    } catch (err) {
        console.error('Warning ensureSubjectRaportColumns:', err.message);
    }
};

// Helper: Pastikan kolom is_absensi_saved tersedia di homeroom_records
let homeroomColsChecked = false;
const ensureHomeroomColumns = async () => {
    if (homeroomColsChecked) return;
    try {
        const [cols] = await db.query(`
            SELECT COLUMN_NAME
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'homeroom_records'
              AND COLUMN_NAME = 'is_absensi_saved'
        `);
        if (cols.length === 0) {
            await db.query('ALTER TABLE homeroom_records ADD COLUMN is_absensi_saved TINYINT(1) NOT NULL DEFAULT 0');
        }
        homeroomColsChecked = true;
    } catch (err) {
        console.error('Warning ensureHomeroomColumns:', err.message);
    }
};

const resolveAcademicYearId = async (academic_year_id) => {
    if (academic_year_id) return academic_year_id;
    const [rows] = await db.query('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1');
    return rows.length > 0 ? rows[0].id : null;
};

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

const formatNamaMapelRaport = (row) => {
    if (row.nama_alias && String(row.nama_alias).trim() !== '') {
        return String(row.nama_alias).trim();
    }
    return String(row.nama_mapel || '').replace(/\s+Kelas\s+[789]$/i, '').trim();
};

const getTerbilangTingkat = (tingkat) => {
    const map = { '7': '7 (Tujuh)', '8': '8 (Delapan)', '9': '9 (Sembilan)', '10': '10 (Sepuluh)' };
    return map[String(tingkat)] || String(tingkat);
};

// Ambil daftar mapel yang diujikan pada kelas & periode aktif, terurut sesuai urutan_raport
const getClassRaportSubjects = async (class_id, academic_year_id, rawTipeUjian) => {
    await ensureSubjectRaportColumns();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);

    const [examRows] = await db.query(`
        SELECT 
            e.id AS exam_id,
            e.subject_id,
            e.kelas_peserta,
            sub.nama_mapel,
            sub.nama_alias,
            COALESCE(sub.urutan_raport, 999) AS urutan_raport
        FROM exams e
        JOIN subjects sub ON e.subject_id = sub.id
        JOIN exam_types et ON e.exam_type_id = et.id
        WHERE e.academic_year_id = ?
          AND (
            UPPER(et.kode_ujian) = ?
            OR UPPER(et.nama_ujian) LIKE CONCAT('%', ?, '%')
            OR UPPER(et.nama_ujian) = UPPER(?)
          )
    `, [academic_year_id, baseTipe, baseTipe, String(rawTipeUjian || '')]);

    const targetClassIdStr = String(class_id);
    const subjectMap = new Map();
    const classExamIds = [];

    examRows.forEach(ex => {
        const kelasIds = parseKelasPeserta(ex.kelas_peserta);
        if (kelasIds.includes(targetClassIdStr)) {
            classExamIds.push(ex.exam_id);
            if (!subjectMap.has(String(ex.subject_id))) {
                subjectMap.set(String(ex.subject_id), {
                    subject_id: ex.subject_id,
                    nama_mapel: ex.nama_mapel,
                    nama_alias: ex.nama_alias,
                    nama_tampil: formatNamaMapelRaport(ex),
                    urutan_raport: Number(ex.urutan_raport) || 999
                });
            }
        }
    });

    // Sertakan mapel yang sudah punya nilai raport valid pada siswa aktif kelas ini
    const [gradeSubs] = await db.query(`
        SELECT DISTINCT 
            sub.id AS subject_id,
            sub.nama_mapel,
            sub.nama_alias,
            COALESCE(sub.urutan_raport, 999) AS urutan_raport
        FROM student_grades g
        JOIN users_siswa s ON g.siswa_id = s.id AND s.class_id = ? AND s.status = 'Aktif'
        JOIN subjects sub ON g.subject_id = sub.id
        WHERE g.academic_year_id = ?
          AND (UPPER(g.tipe_ujian) = ? OR UPPER(g.tipe_ujian) LIKE CONCAT('%', ?, '%'))
          AND g.nilai_raport IS NOT NULL
    `, [class_id, academic_year_id, baseTipe, baseTipe]);

    gradeSubs.forEach(gs => {
        if (!subjectMap.has(String(gs.subject_id))) {
            subjectMap.set(String(gs.subject_id), {
                subject_id: gs.subject_id,
                nama_mapel: gs.nama_mapel,
                nama_alias: gs.nama_alias,
                nama_tampil: formatNamaMapelRaport(gs),
                urutan_raport: Number(gs.urutan_raport) || 999
            });
        }
    });

    const subjects = Array.from(subjectMap.values()).sort((a, b) => {
        if (a.urutan_raport !== b.urutan_raport) return a.urutan_raport - b.urutan_raport;
        return a.subject_id - b.subject_id;
    });

    return { subjects, classExamIds };
};

// ==========================================
// 1. GET DATA CETAK RAPORT (PSTS, PSAS, PSAT, PSAJ)
// ==========================================
const getCetakRaport = async (req, res) => {
    const { siswa_id, class_id, tanggal_pembagian } = req.query;
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);

    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        // 1. Ambil Data Header (Siswa, Kelas, Tahun Ajaran)
        const [studentData] = await db.query(`
            SELECT 
                s.nama AS nama_siswa, s.nis, s.nisn, 
                c.nama_kelas, c.tingkat AS grade_level, 
                ay.tahun_pelajaran AS tahun_ajaran, ay.semester
            FROM users_siswa s
            JOIN classes c ON s.class_id = c.id
            JOIN academic_years ay ON ay.id = ?
            WHERE s.id = ?
        `, [academic_year_id, siswa_id]);

        if (studentData.length === 0) {
            return res.status(404).json({ success: false, message: 'Data siswa tidak ditemukan' });
        }

        const student = studentData[0];
        const fase = 'D';

        // 2. Ambil Setting KKM & Identitas Sekolah Global
        const [kkmData] = await db.query(
            'SELECT kkm_value FROM kkm_settings WHERE grade_level = ? AND academic_year_id = ?',
            [student.grade_level, academic_year_id]
        );
        const kkm = kkmData.length > 0 ? kkmData[0].kkm_value : 66;

        const [globalRows] = await db.query('SELECT setting_key, setting_value FROM settings');
        const globalMap = {};
        globalRows.forEach(r => { globalMap[r.setting_key] = r.setting_value; });

        // 3. Ambil Data Wali Kelas
        const [homeroomTeacher] = await db.query(`
            SELECT t.nama_lengkap AS nama_wali, t.nuptk AS nip 
            FROM homeroom_teachers ht
            JOIN users_staff t ON ht.teacher_id = t.id
            WHERE ht.class_id = ? AND ht.academic_year_id = ?
        `, [class_id, academic_year_id]);
        const waliKelas = homeroomTeacher.length > 0 ? homeroomTeacher[0] : { nama_wali: 'Belum diset', nip: '-' };

        // 4. Ambil Data Kepala Sekolah
        const [kepsekData] = await db.query(`
            SELECT nama_lengkap AS nama_kepsek, nuptk AS nip_kepsek 
            FROM users_staff 
            WHERE role = 'kepala_sekolah'
            LIMIT 1
        `);
        const kepsek = kepsekData.length > 0
            ? kepsekData[0]
            : {
                nama_kepsek: globalMap.kepala_sekolah_nama || 'Kasanudin, S.Pd',
                nip_kepsek: globalMap.kepala_sekolah_nip || '-'
            };

        // 5. Ambil Daftar Mapel Ujian Kelas & Nilai Siswa
        const { subjects } = await getClassRaportSubjects(class_id, academic_year_id, rawTipeUjian);

        const [grades] = await db.query(`
            SELECT 
                subject_id,
                nilai_ujian,
                nilai_raport, 
                nilai_keterampilan,
                deskripsi_pengetahuan,
                deskripsi_keterampilan
            FROM student_grades
            WHERE siswa_id = ? 
              AND academic_year_id = ?
              AND (UPPER(tipe_ujian) = ? OR UPPER(tipe_ujian) LIKE CONCAT('%', ?, '%'))
        `, [siswa_id, academic_year_id, baseTipe, baseTipe]);

        const gradeMap = {};
        grades.forEach(g => { gradeMap[String(g.subject_id)] = g; });

        // Fallback skor asli CBT dari student_exams (mencakup ujian dari kelas asal siswa pindahan)
        const liveCbtMap = {};
        const [cbtRows] = await db.query(`
            SELECT e.subject_id, ROUND(AVG(se.nilai_akhir), 2) AS nilai_cbt
            FROM student_exams se
            JOIN exams e ON se.exam_id = e.id
            JOIN exam_types et ON e.exam_type_id = et.id
            WHERE se.siswa_id = ?
              AND e.academic_year_id = ?
              AND (
                UPPER(et.kode_ujian) = ?
                OR UPPER(et.nama_ujian) LIKE CONCAT('%', ?, '%')
                OR UPPER(et.nama_ujian) = UPPER(?)
              )
              AND se.status = 'Selesai'
              AND se.nilai_akhir IS NOT NULL
            GROUP BY e.subject_id
        `, [siswa_id, academic_year_id, baseTipe, baseTipe, rawTipeUjian]);
        cbtRows.forEach(r => { liveCbtMap[String(r.subject_id)] = Number(r.nilai_cbt); });

        let totalNilai = 0;
        let countMapelTerisi = 0;

        const nilaiProcessed = subjects.map((sub, index) => {
            const g = gradeMap[String(sub.subject_id)];
            const nilaiRaport = g && g.nilai_raport !== null ? Number(g.nilai_raport) : 0;
            const nilaiUjian = liveCbtMap[String(sub.subject_id)] !== undefined
                ? liveCbtMap[String(sub.subject_id)]
                : (g && g.nilai_ujian !== null ? Number(g.nilai_ujian) : null);

            if (g && g.nilai_raport !== null) {
                totalNilai += nilaiRaport;
                countMapelTerisi++;
            }

            const mapelData = {
                no: index + 1,
                subject_id: sub.subject_id,
                mapel: sub.nama_tampil,
                nilai_ujian: nilaiUjian,
                nilai: nilaiRaport,
                nilai_keterampilan: g?.nilai_keterampilan || 0
            };

            if (baseTipe === 'PSTS') {
                mapelData.keterangan = nilaiRaport >= kkm ? 'Tuntas' : 'Tidak Tuntas';
            } else {
                mapelData.capaian_kompetensi = g?.deskripsi_pengetahuan || '-';
                mapelData.deskripsi_keterampilan = g?.deskripsi_keterampilan || '-';
            }
            return mapelData;
        });

        const rataRata = countMapelTerisi > 0
            ? (totalNilai / countMapelTerisi).toFixed(2).replace('.', ',')
            : '0,00';

        // 5b. Hitung Ranking Sekelas berbasis siswa aktif di kelas saat ini
        const [semuaNilaiKelas] = await db.query(`
            SELECT g.siswa_id, SUM(g.nilai_raport) AS total_nilai 
            FROM student_grades g
            JOIN users_siswa s ON g.siswa_id = s.id
            WHERE s.class_id = ?
              AND s.status = 'Aktif'
              AND g.academic_year_id = ?
              AND (UPPER(g.tipe_ujian) = ? OR UPPER(g.tipe_ujian) LIKE CONCAT('%', ?, '%'))
              AND g.nilai_raport IS NOT NULL
            GROUP BY g.siswa_id 
            ORDER BY total_nilai DESC
        `, [class_id, academic_year_id, baseTipe, baseTipe]);

        const rankIndex = semuaNilaiKelas.findIndex(row => Number(row.siswa_id) === Number(siswa_id));
        const rankingSiswa = rankIndex !== -1 ? rankIndex + 1 : '-';

        // 6. Ambil Absensi, Catatan Wali & Keputusan
        const [homeroom] = await db.query(
            'SELECT sakit, izin, alpa, catatan_wali_kelas, status_keputusan, deskripsi_keputusan FROM homeroom_records WHERE siswa_id = ? AND academic_year_id = ?',
            [siswa_id, academic_year_id]
        );
        const absensi = homeroom.length > 0
            ? homeroom[0]
            : { sakit: 0, izin: 0, alpa: 0, catatan_wali_kelas: '', status_keputusan: null, deskripsi_keputusan: null };

        // 7. Ambil Master Ekstrakurikuler + Nilai Siswa
        const [masterEkskul] = await db.query('SELECT id, nama_ekskul FROM extracurriculars ORDER BY id ASC');
        const [studentEkskul] = await db.query(`
            SELECT se.extracurricular_id, se.predikat, se.keterangan
            FROM student_extracurriculars se
            JOIN homeroom_records h ON se.homeroom_record_id = h.id
            WHERE h.siswa_id = ? AND h.academic_year_id = ?
        `, [siswa_id, academic_year_id]);

        const ekskulMap = {};
        studentEkskul.forEach(se => { ekskulMap[se.extracurricular_id] = se; });

        const ekskulFinal = masterEkskul.map((m, idx) => ({
            no: idx + 1,
            nama_ekskul: m.nama_ekskul,
            predikat: ekskulMap[m.id]?.predikat || (baseTipe === 'PSTS' ? '0' : '-'),
            keterangan: ekskulMap[m.id]?.keterangan || ''
        }));

        // 7b. Ambil Prestasi Siswa
        const [prestasi] = await db.query(`
            SELECT jenis_prestasi, keterangan
            FROM student_achievements
            WHERE siswa_id = ? AND academic_year_id = ?
            ORDER BY id ASC
        `, [siswa_id, academic_year_id]);

        // 8. Header Teks Tipe Ujian & Semester
        const upperRaw = rawTipeUjian.toUpperCase();
        const isGanjil = upperRaw.includes('GENAP')
            ? false
            : upperRaw.includes('GANJIL')
                ? true
                : (String(student.semester) === '1' || String(student.semester).toLowerCase() === 'ganjil');

        const semesterLabel = baseTipe === 'PSTS'
            ? (isGanjil ? '1 (Satu) / Ganjil' : '2 (Dua) / Genap')
            : (isGanjil ? '1 (Satu)' : '2 (Dua)');
        const semesterShort = isGanjil ? 'GANJIL' : 'GENAP';

        const teks_tipe_ujian = baseTipe === 'PSTS'
            ? `PENILAIAN SUMATIF TENGAH SEMESTER (PSTS) ${semesterShort}`
            : 'LAPORAN HASIL BELAJAR';

        // 9. Logika Blok Keputusan (Hanya tampil pada PSAT & PSAJ; PSAS & PSTS hidden)
        let blok_keputusan = null;
        if (baseTipe === 'PSAT') {
            const tingkatSekarang = parseInt(student.grade_level, 10) || 7;
            const kelasSelanjutnya = tingkatSekarang + 1;
            blok_keputusan = {
                tampil: true,
                tipe: 'kenaikan_kelas',
                pesan: 'Berdasarkan pencapaian kompetensi pada semester ke-1 dan ke-2, Siswa ditetapkan *)',
                status_db: absensi.status_keputusan || 'Naik',
                deskripsi_db: absensi.deskripsi_keputusan,
                opsi_1: `Naik ke kelas   ${getTerbilangTingkat(kelasSelanjutnya)}`,
                opsi_2: `Tidak Naik Tinggal Di Kelas ${tingkatSekarang}`,
                footnote: '*) Coret yang tidak perlu.'
            };
        } else if (baseTipe === 'PSAJ') {
            const taFormat = student.tahun_ajaran ? student.tahun_ajaran.replace('/', '-') : '';
            blok_keputusan = {
                tampil: true,
                tipe: 'kelulusan',
                pesan: `Berdasarkan kriteria kelulusan pada kurikulum sekolah tahun pelajaran Tahun Ajaran ${taFormat} siswa ditetapkan *)`,
                status_db: absensi.status_keputusan || 'Tuntas',
                deskripsi_db: absensi.deskripsi_keputusan,
                opsi_1: 'Tuntas',
                opsi_2: 'Tidak Tuntas',
                footnote: '*)Coret yang tidak perlu.'
            };
        }

        // 10. Footer & Titimangsa
        const nisn_text = student.nisn ? student.nisn : '-';
        const string_nis_nisn = `${student.nis}/${nisn_text}`;
        const tahunAwal = student.tahun_ajaran ? student.tahun_ajaran.split('/')[0] : new Date().getFullYear();

        const footnote = baseTipe === 'PSTS'
            ? `${student.nis} | ${student.nama_siswa.toUpperCase()} | ${student.nama_kelas} | PSTS ${semesterShort} ${tahunAwal}`
            : `${student.nis} | ${student.nama_siswa.toUpperCase()} | ${student.nama_kelas} | ${baseTipe} ${tahunAwal} | ${isGanjil ? '1 (Satu)' : '2 (Dua)'}`;

        let tgl_cetak_final = '';
        let tanggal_pembagian_iso = '';

        const [dbDate] = await db.query(`
            SELECT tanggal_pembagian 
            FROM report_distribution_dates 
            WHERE academic_year_id = ? 
              AND (
                UPPER(tipe_ujian) = UPPER(?)
                OR UPPER(tipe_ujian) = ?
                OR UPPER(tipe_ujian) LIKE CONCAT('%', ?, '%')
              )
            ORDER BY id DESC
            LIMIT 1
        `, [academic_year_id, rawTipeUjian, baseTipe, baseTipe]);

        if (dbDate.length > 0 && dbDate[0].tanggal_pembagian) {
            const dObj = new Date(dbDate[0].tanggal_pembagian);
            tanggal_pembagian_iso = dObj.toISOString().split('T')[0];
        }

        if (tanggal_pembagian) {
            tgl_cetak_final = tanggal_pembagian;
        } else if (dbDate.length > 0 && dbDate[0].tanggal_pembagian) {
            const dateObj = new Date(dbDate[0].tanggal_pembagian);
            tgl_cetak_final = dateObj.toLocaleDateString('id-ID', {
                day: 'numeric',
                month: 'long',
                year: 'numeric'
            });
        } else {
            tgl_cetak_final = '';
        }

        const responseData = {
            tipe_ujian: baseTipe,
            nama_ujian_lengkap: rawTipeUjian,
            tanggal_pembagian_iso,
            header: {
                nama_siswa: student.nama_siswa.toUpperCase(),
                nis: student.nis,
                nis_nisn: string_nis_nisn,
                nama_sekolah: globalMap.nama_sekolah || 'SMP YAPI AL-HUSAENI',
                alamat: globalMap.alamat_sekolah || 'KP. LEBAKBIRU',
                logo_sekolah: globalMap.logo_sekolah || '',
                kelas: student.nama_kelas,
                fase,
                semester: semesterLabel,
                tahun_ajaran: student.tahun_ajaran,
                tipe_ujian: teks_tipe_ujian
            },
            body: {
                kkm,
                nilai_mapel: nilaiProcessed,
                rata_rata: rataRata,
                ranking: rankingSiswa,
                total_siswa_kelas: semuaNilaiKelas.length,
                absensi: {
                    sakit: absensi.sakit,
                    izin: absensi.izin,
                    alpa: absensi.alpa
                },
                ekskul: ekskulFinal,
                prestasi: prestasi.map((p, i) => ({ no: i + 1, ...p })),
                catatan_wali: absensi.catatan_wali_kelas,
                blok_keputusan
            },
            tanda_tangan: {
                titimangsa: tgl_cetak_final ? `Lebakbiru, ${tgl_cetak_final}` : 'Lebakbiru, ....................................',
                orang_tua: '',
                kepala_sekolah: kepsek.nama_kepsek,
                nip_kepala_sekolah: kepsek.nip_kepsek,
                wali_kelas: waliKelas.nama_wali,
                nip_wali_kelas: waliKelas.nip
            },
            footer: {
                footnote,
                kode_kanan: `C-${student.nis}`
            }
        };

        res.json({ success: true, data: responseData });
    } catch (error) {
        console.error('Error Cetak Raport:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 2. CEK KELENGKAPAN NILAI KELAS (HANYA MAPEL UJIAN KELAS)
// ==========================================
const cekKelengkapanNilai = async (req, res) => {
    const { class_id } = req.query;
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);
    const requiresDeskripsi = baseTipe !== 'PSTS';

    try {
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);
        const { subjects } = await getClassRaportSubjects(class_id, academic_year_id, rawTipeUjian);
        const subjectIds = subjects.map(s => s.subject_id);
        const totalMapel = subjectIds.length;

        const [rekapSiswa] = await db.query(`
            SELECT 
                s.id AS siswa_id, 
                s.nis,
                s.nama AS nama_siswa
            FROM users_siswa s
            WHERE s.class_id = ? AND s.status = 'Aktif'
            ORDER BY s.nama ASC
        `, [class_id]);

        const countByStudent = {};
        if (totalMapel > 0 && rekapSiswa.length > 0) {
            const descCondition = requiresDeskripsi
                ? `AND g.deskripsi_pengetahuan IS NOT NULL AND TRIM(g.deskripsi_pengetahuan) != '' AND TRIM(g.deskripsi_pengetahuan) != '-'`
                : '';

            const [gradeRows] = await db.query(`
                SELECT g.siswa_id, COUNT(DISTINCT g.subject_id) AS mapel_terisi
                FROM student_grades g
                JOIN users_siswa s ON g.siswa_id = s.id
                WHERE s.class_id = ?
                  AND s.status = 'Aktif'
                  AND g.academic_year_id = ?
                  AND (UPPER(g.tipe_ujian) = ? OR UPPER(g.tipe_ujian) LIKE CONCAT('%', ?, '%'))
                  AND g.subject_id IN (?)
                  AND g.nilai_raport IS NOT NULL
                  ${descCondition}
                GROUP BY g.siswa_id
            `, [class_id, academic_year_id, baseTipe, baseTipe, subjectIds]);

            gradeRows.forEach(r => { countByStudent[r.siswa_id] = Number(r.mapel_terisi); });
        }

        const hasilRekap = rekapSiswa.map(siswa => {
            const terisi = countByStudent[siswa.siswa_id] || 0;
            const persentase = totalMapel === 0 ? 0 : Math.round((terisi / totalMapel) * 100);
            return {
                siswa_id: siswa.siswa_id,
                nis: siswa.nis,
                nama_siswa: siswa.nama_siswa,
                mapel_terisi: terisi,
                total_mapel: totalMapel,
                status: totalMapel > 0 && terisi >= totalMapel ? 'Lengkap' : 'Belum Lengkap',
                persentase_selesai: persentase
            };
        });

        const sekelasSelesai = hasilRekap.length > 0 && totalMapel > 0 && hasilRekap.every(s => s.status === 'Lengkap');

        res.json({
            success: true,
            requires_deskripsi: requiresDeskripsi,
            sekelas_siap_cetak: sekelasSelesai,
            data: hasilRekap
        });
    } catch (error) {
        console.error('Error Cek Kelengkapan:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 3. GET CETAK RAPORT SEKELAS (BATCH)
// ==========================================
const getCetakRaportSekelas = async (req, res) => {
    const { class_id, academic_year_id, tipe_ujian = 'PSAS', tanggal_pembagian } = req.query;

    try {
        const [siswaDiKelas] = await db.query(
            "SELECT id, nis, nama FROM users_siswa WHERE class_id = ? AND status = 'Aktif' ORDER BY nama ASC",
            [class_id]
        );

        if (siswaDiKelas.length === 0) {
            return res.status(404).json({ success: false, message: 'Tidak ada siswa di kelas ini' });
        }

        const daftarIdSiswa = siswaDiKelas.map(s => s.id);

        res.json({
            success: true,
            message: 'Berhasil mengambil daftar siswa untuk cetak sekelas',
            total_siswa: daftarIdSiswa.length,
            data_id_siswa: daftarIdSiswa,
            daftar_siswa: siswaDiKelas,
            contoh_url_looping: `/api/raport/cetak?siswa_id={id_dari_array}&class_id=${class_id}&academic_year_id=${academic_year_id}&tipe_ujian=${tipe_ujian}&tanggal_pembagian=${tanggal_pembagian || ''}`
        });
    } catch (error) {
        console.error('Error Cetak Sekelas:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// Helper internal: Ambil daftar class_id binaan jika user adalah guru
const getTeacherHomeroomClassIds = async (userRole, userId, academic_year_id) => {
    if (userRole === 'admin' || userRole === 'kepala_sekolah') {
        return { isFullAccess: true, classIds: null };
    }
    if (userRole === 'guru' && userId) {
        const [rows] = await db.query(
            'SELECT class_id FROM homeroom_teachers WHERE teacher_id = ? AND academic_year_id = ?',
            [userId, academic_year_id]
        );
        return {
            isFullAccess: false,
            classIds: new Set(rows.map(r => String(r.class_id)))
        };
    }
    return { isFullAccess: false, classIds: new Set() };
};

// ==========================================
// 4. MONITORING PROGRES RAPORT (NILAI + DESKRIPSI + KEWALIAN LENGKAP)
// ==========================================
const getMonitoringProgres = async (req, res) => {
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);
    const requiresDeskripsi = baseTipe !== 'PSTS';
    const userRole = req.user?.role;
    const userId = req.user?.id;

    try {
        await ensureHomeroomColumns();
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        // Cek hak akses: hanya Admin, Kepala Sekolah, dan Wali Kelas pada TA aktif
        const accessInfo = await getTeacherHomeroomClassIds(userRole, userId, academic_year_id);
        if (!accessInfo.isFullAccess && accessInfo.classIds.size === 0) {
            return res.status(403).json({
                success: false,
                message: 'Akses ditolak. Halaman ini hanya dapat diakses oleh Admin, Kepala Sekolah, dan Wali Kelas.'
            });
        }

        const [allClasses] = await db.query(`
            SELECT c.id, c.nama_kelas, c.tingkat,
                   (SELECT COUNT(*) FROM users_siswa s WHERE s.class_id = c.id AND s.status = 'Aktif') AS total_siswa,
                   u.nama_lengkap AS nama_wali
            FROM classes c
            LEFT JOIN homeroom_teachers ht ON ht.class_id = c.id AND ht.academic_year_id = ?
            LEFT JOIN users_staff u ON ht.teacher_id = u.id
            WHERE LOWER(TRIM(c.nama_kelas)) NOT LIKE '%alumni%'
              AND LOWER(TRIM(COALESCE(c.tingkat, ''))) NOT LIKE '%alumni%'
            ORDER BY c.nama_kelas ASC
        `, [academic_year_id]);

        // Jika Wali Kelas, filter hanya kelas yang diampunya
        const classes = accessInfo.isFullAccess
            ? allClasses
            : allClasses.filter(c => accessInfo.classIds.has(String(c.id)));

        // Ambil baris nilai terisi berdasarkan kelas aktif siswa saat ini (s.class_id)
        const [gradeRows] = await db.query(`
            SELECT s.class_id, g.subject_id, g.siswa_id, g.nilai_raport, g.deskripsi_pengetahuan
            FROM student_grades g
            JOIN users_siswa s ON g.siswa_id = s.id AND s.status = 'Aktif'
            WHERE g.academic_year_id = ?
              AND (UPPER(g.tipe_ujian) = ? OR UPPER(g.tipe_ujian) LIKE CONCAT('%', ?, '%'))
              AND g.nilai_raport IS NOT NULL
        `, [academic_year_id, baseTipe, baseTipe]);

        const completeStudentsMap = {};
        const nilaiOnlyStudentsMap = {};
        const descStudentsMap = {};

        gradeRows.forEach(g => {
            const key = `${g.class_id}_${g.subject_id}`;
            const stId = String(g.siswa_id);
            const hasDesc = isDeskripsiValid(g.deskripsi_pengetahuan);

            if (!nilaiOnlyStudentsMap[key]) nilaiOnlyStudentsMap[key] = new Set();
            if (!descStudentsMap[key]) descStudentsMap[key] = new Set();
            if (!completeStudentsMap[key]) completeStudentsMap[key] = new Set();

            nilaiOnlyStudentsMap[key].add(stId);
            if (hasDesc) {
                descStudentsMap[key].add(stId);
            }
            if (!requiresDeskripsi || hasDesc) {
                completeStudentsMap[key].add(stId);
            }
        });

        // Ambil detail kewalian setiap siswa aktif (Absensi, Catatan Wali, Ekskul Aktif A/B/C) — Prestasi dikecualikan
        const [homeroomRows] = await db.query(`
            SELECT 
                s.class_id,
                s.id AS siswa_id,
                h.sakit,
                h.izin,
                h.alpa,
                h.catatan_wali_kelas,
                COALESCE(h.is_absensi_saved, 0) AS is_absensi_saved,
                (
                    SELECT COUNT(*) 
                    FROM student_extracurriculars se 
                    WHERE se.homeroom_record_id = h.id 
                      AND se.predikat IN ('A', 'B', 'C')
                ) AS jumlah_ekskul
            FROM users_siswa s
            LEFT JOIN homeroom_records h 
                ON h.siswa_id = s.id 
                AND h.academic_year_id = ?
            WHERE s.status = 'Aktif'
        `, [academic_year_id]);

        const waliStatsByClass = {};
        homeroomRows.forEach(row => {
            if (!waliStatsByClass[row.class_id]) {
                waliStatsByClass[row.class_id] = {
                    lengkap: 0,
                    absensi: 0,
                    catatan: 0,
                    ekskul: 0
                };
            }
            const evalRes = evaluateStudentKewalian(row);
            if (evalRes.absensi_terisi) waliStatsByClass[row.class_id].absensi++;
            if (evalRes.catatan_terisi) waliStatsByClass[row.class_id].catatan++;
            if (evalRes.ekskul_terisi) waliStatsByClass[row.class_id].ekskul++;
            if (evalRes.kewalian_lengkap) waliStatsByClass[row.class_id].lengkap++;
        });

        let totalSlotMapel = 0;
        let totalSlotMapelSelesai = 0;
        const mapelBelumLengkap = [];

        const rekapPerKelas = [];
        for (const cls of classes) {
            const totalSiswa = Number(cls.total_siswa) || 0;
            if (totalSiswa === 0) continue;

            const { subjects: classSubjects } = await getClassRaportSubjects(cls.id, academic_year_id, rawTipeUjian);
            if (classSubjects.length === 0) continue;

            let mapelSelesaiDiKelas = 0;

            classSubjects.forEach(sub => {
                totalSlotMapel++;
                const key = `${cls.id}_${sub.subject_id}`;
                const lengkapCount = completeStudentsMap[key]?.size || 0;
                const nilaiCount = nilaiOnlyStudentsMap[key]?.size || 0;
                const descCount = descStudentsMap[key]?.size || 0;

                if (lengkapCount >= totalSiswa) {
                    mapelSelesaiDiKelas++;
                    totalSlotMapelSelesai++;
                } else {
                    let alasanBelum = 'Nilai Belum Lengkap';
                    if (requiresDeskripsi && nilaiCount >= totalSiswa && descCount < totalSiswa) {
                        alasanBelum = 'Deskripsi Belum Lengkap';
                    } else if (requiresDeskripsi && nilaiCount < totalSiswa && descCount < totalSiswa) {
                        alasanBelum = 'Nilai & Deskripsi Belum Lengkap';
                    }

                    mapelBelumLengkap.push({
                        class_id: cls.id,
                        nama_kelas: cls.nama_kelas,
                        subject_id: sub.subject_id,
                        nama_mapel: sub.nama_tampil,
                        terisi: lengkapCount,
                        nilai_terisi: nilaiCount,
                        deskripsi_terisi: descCount,
                        total_siswa: totalSiswa,
                        alasan_belum: alasanBelum
                    });
                }
            });

            const wStat = waliStatsByClass[cls.id] || { lengkap: 0, absensi: 0, catatan: 0, ekskul: 0 };
            const waliTerisi = wStat.lengkap;
            const persenMapel = Math.round((mapelSelesaiDiKelas / classSubjects.length) * 100);
            const persenWali = Math.min(100, Math.round((waliTerisi / totalSiswa) * 100));

            rekapPerKelas.push({
                class_id: cls.id,
                nama_kelas: cls.nama_kelas,
                tingkat: cls.tingkat,
                nama_wali: cls.nama_wali || 'Belum diset',
                total_siswa: totalSiswa,
                mapel_selesai: mapelSelesaiDiKelas,
                total_mapel: classSubjects.length,
                persen_mapel: persenMapel,
                wali_terisi: waliTerisi,
                wali_absensi_terisi: wStat.absensi,
                wali_catatan_terisi: wStat.catatan,
                wali_ekskul_terisi: wStat.ekskul,
                persen_wali: persenWali
            });
        }

        const overallPersenNilai = totalSlotMapel > 0 ? Math.round((totalSlotMapelSelesai / totalSlotMapel) * 100) : 0;

        res.json({
            success: true,
            is_full_access: accessInfo.isFullAccess,
            tipe_ujian: baseTipe,
            nama_ujian_lengkap: rawTipeUjian,
            requires_deskripsi: requiresDeskripsi,
            summary: {
                overall_persen_nilai: overallPersenNilai,
                total_slot_selesai: totalSlotMapelSelesai,
                total_slot_mapel: totalSlotMapel,
                jumlah_mapel_belum: mapelBelumLengkap.length
            },
            rekap_kelas: rekapPerKelas,
            mapel_belum_lengkap: mapelBelumLengkap
        });
    } catch (error) {
        console.error('Error Monitoring Progres:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 4B. DETAIL MONITORING PER KELAS (POPUP DASHBOARD & MONITORING)
// ==========================================
const getMonitoringDetailKelas = async (req, res) => {
    const { class_id } = req.params;
    const rawTipeUjian = String(req.query.tipe_ujian || 'PSAS').trim();
    const baseTipe = normalizeBaseExamType(rawTipeUjian);
    const requiresDeskripsi = baseTipe !== 'PSTS';
    const userRole = req.user?.role;
    const userId = req.user?.id;

    try {
        await ensureHomeroomColumns();
        const academic_year_id = await resolveAcademicYearId(req.query.academic_year_id);

        // Validasi hak akses kelas untuk guru/wali kelas
        const accessInfo = await getTeacherHomeroomClassIds(userRole, userId, academic_year_id);
        if (!accessInfo.isFullAccess && !accessInfo.classIds.has(String(class_id))) {
            return res.status(403).json({
                success: false,
                message: 'Akses ditolak. Anda hanya dapat melihat progres kelas yang Anda ampu sebagai Wali Kelas.'
            });
        }

        // 1. Info Kelas & Wali Kelas
        const [clsRows] = await db.query(`
            SELECT c.id, c.nama_kelas, c.tingkat, u.nama_lengkap AS nama_wali
            FROM classes c
            LEFT JOIN homeroom_teachers ht ON ht.class_id = c.id AND ht.academic_year_id = ?
            LEFT JOIN users_staff u ON ht.teacher_id = u.id
            WHERE c.id = ?
        `, [academic_year_id, class_id]);

        if (clsRows.length === 0) {
            return res.status(404).json({ success: false, message: 'Kelas tidak ditemukan.' });
        }
        const classInfo = clsRows[0];

        // 2. Daftar Siswa Aktif di Kelas
        const [students] = await db.query(`
            SELECT id, nis, nama
            FROM users_siswa
            WHERE class_id = ? AND status = 'Aktif'
            ORDER BY nama ASC
        `, [class_id]);
        const totalSiswa = students.length;
        const activeStudentIds = new Set(students.map(s => String(s.id)));

        // 3. Daftar Mapel Ujian Kelas, Guru Pengampu & Hak Akses Input Nilai User
        const { subjects, classExamIds } = await getClassRaportSubjects(class_id, academic_year_id, rawTipeUjian);
        const teacherBySubject = {};
        const editableSubjectsByUser = new Set();

        if (classExamIds.length > 0) {
            const [examTeachers] = await db.query(`
                SELECT 
                    e.subject_id,
                    e.guru_id AS main_teacher_id,
                    ext.teacher_id AS ext_teacher_id,
                    ext.class_id AS assigned_class_id,
                    st_ext.nama_lengkap AS guru_ext,
                    st_main.nama_lengkap AS guru_main
                FROM exams e
                LEFT JOIN exam_teachers ext ON ext.exam_id = e.id AND (ext.class_id = ? OR ext.class_id IS NULL)
                LEFT JOIN users_staff st_ext ON ext.teacher_id = st_ext.id
                LEFT JOIN users_staff st_main ON e.guru_id = st_main.id
                WHERE e.id IN (?)
            `, [class_id, classExamIds]);

            examTeachers.forEach(row => {
                const key = String(row.subject_id);
                if (!teacherBySubject[key]) teacherBySubject[key] = { specific: new Set(), general: new Set() };

                // Cek apakah user login adalah pengampu mapel di kelas ini
                if (
                    String(row.main_teacher_id) === String(userId) ||
                    String(row.ext_teacher_id) === String(userId)
                ) {
                    editableSubjectsByUser.add(key);
                }

                if (row.guru_ext) {
                    if (String(row.assigned_class_id) === String(class_id)) {
                        teacherBySubject[key].specific.add(row.guru_ext);
                    } else {
                        teacherBySubject[key].general.add(row.guru_ext);
                    }
                } else if (row.guru_main) {
                    teacherBySubject[key].general.add(row.guru_main);
                }
            });
        }

        // 4. Data Nilai & Deskripsi Terisi per Mapel & per Siswa
        const [gradeRows] = await db.query(`
            SELECT g.siswa_id, g.subject_id, g.nilai_raport, g.deskripsi_pengetahuan
            FROM student_grades g
            JOIN users_siswa s ON g.siswa_id = s.id
            WHERE s.class_id = ?
              AND s.status = 'Aktif'
              AND g.academic_year_id = ?
              AND (UPPER(g.tipe_ujian) = ? OR UPPER(g.tipe_ujian) LIKE CONCAT('%', ?, '%'))
              AND g.nilai_raport IS NOT NULL
        `, [class_id, academic_year_id, baseTipe, baseTipe]);

        const nilaiSetBySubject = {};
        const descSetBySubject = {};
        const completeSetBySubject = {};

        const nilaiMapelByStudent = {};
        const descMapelByStudent = {};
        const completeMapelByStudent = {};

        gradeRows.forEach(g => {
            const uKey = String(g.siswa_id);
            if (!activeStudentIds.has(uKey)) return;

            const sKey = String(g.subject_id);
            const hasDesc = isDeskripsiValid(g.deskripsi_pengetahuan);
            const isItemComplete = !requiresDeskripsi || hasDesc;

            if (!nilaiSetBySubject[sKey]) nilaiSetBySubject[sKey] = new Set();
            if (!descSetBySubject[sKey]) descSetBySubject[sKey] = new Set();
            if (!completeSetBySubject[sKey]) completeSetBySubject[sKey] = new Set();

            if (!nilaiMapelByStudent[uKey]) nilaiMapelByStudent[uKey] = new Set();
            if (!descMapelByStudent[uKey]) descMapelByStudent[uKey] = new Set();
            if (!completeMapelByStudent[uKey]) completeMapelByStudent[uKey] = new Set();

            nilaiSetBySubject[sKey].add(uKey);
            nilaiMapelByStudent[uKey].add(sKey);

            if (hasDesc) {
                descSetBySubject[sKey].add(uKey);
                descMapelByStudent[uKey].add(sKey);
            }

            if (isItemComplete) {
                completeSetBySubject[sKey].add(uKey);
                completeMapelByStudent[uKey].add(sKey);
            }
        });

        const isWaliOfThisClass = !accessInfo.isFullAccess && accessInfo.classIds.has(String(class_id));

        const detailMapel = subjects.map((sub, idx) => {
            const sKey = String(sub.subject_id);
            const nilaiTerisi = nilaiSetBySubject[sKey]?.size || 0;
            const descTerisi = descSetBySubject[sKey]?.size || 0;
            const lengkapTerisi = completeSetBySubject[sKey]?.size || 0;

            const tEntry = teacherBySubject[sKey];
            let guruNama = '-';
            if (tEntry) {
                const chosen = tEntry.specific.size > 0 ? Array.from(tEntry.specific) : Array.from(tEntry.general);
                if (chosen.length > 0) guruNama = chosen.join(', ');
            }

            const isMapelLengkap = totalSiswa > 0 && lengkapTerisi >= totalSiswa;
            let statusLabel = 'Lengkap';
            if (!isMapelLengkap) {
                if (requiresDeskripsi && nilaiTerisi >= totalSiswa && descTerisi < totalSiswa) {
                    statusLabel = 'Deskripsi Belum Lengkap';
                } else {
                    statusLabel = 'Belum Lengkap';
                }
            }

            // Sinkron dengan nilaiController.js: Admin/Kepsek, Guru Pengampu mapel ini, atau Wali Kelas saat PSTS
            const canInputNilai =
                accessInfo.isFullAccess ||
                editableSubjectsByUser.has(sKey) ||
                (baseTipe === 'PSTS' && isWaliOfThisClass);

            return {
                no: idx + 1,
                subject_id: sub.subject_id,
                nama_mapel: sub.nama_tampil,
                guru_pengampu: guruNama,
                terisi: lengkapTerisi,
                nilai_terisi: nilaiTerisi,
                deskripsi_terisi: descTerisi,
                requires_deskripsi: requiresDeskripsi,
                total_siswa: totalSiswa,
                persentase: totalSiswa > 0 ? Math.min(100, Math.round((lengkapTerisi / totalSiswa) * 100)) : 0,
                status: isMapelLengkap ? 'Lengkap' : 'Belum Lengkap',
                status_detail: statusLabel,
                can_input_nilai: canInputNilai
            };
        });

        // 5. Data Kewalian per Siswa (Absensi, Catatan Wali, Ekskul Aktif A/B/C) — Prestasi dikecualikan
        const [hrRows] = await db.query(`
            SELECT 
                h.id, h.siswa_id, h.sakit, h.izin, h.alpa, h.catatan_wali_kelas,
                COALESCE(h.is_absensi_saved, 0) AS is_absensi_saved,
                (
                    SELECT COUNT(*) 
                    FROM student_extracurriculars se 
                    WHERE se.homeroom_record_id = h.id 
                      AND se.predikat IN ('A', 'B', 'C')
                ) AS jumlah_ekskul
            FROM homeroom_records h
            JOIN users_siswa s ON h.siswa_id = s.id
            WHERE s.class_id = ? AND s.status = 'Aktif' AND h.academic_year_id = ?
        `, [class_id, academic_year_id]);

        const hrByStudent = {};
        hrRows.forEach(hr => { hrByStudent[String(hr.siswa_id)] = hr; });

        let siswaAbsensiTerisi = 0;
        let siswaCatatanTerisi = 0;
        let siswaEkskulTerisi = 0;
        let siswaKewalianLengkap = 0;

        const detailSiswa = students.map((st, idx) => {
            const uKey = String(st.id);
            const hr = hrByStudent[uKey];
            const mapelLengkapCount = completeMapelByStudent[uKey]?.size || 0;
            const mapelNilaiCount = nilaiMapelByStudent[uKey]?.size || 0;
            const mapelDescCount = descMapelByStudent[uKey]?.size || 0;

            const evalWali = evaluateStudentKewalian(hr);

            if (evalWali.absensi_terisi) siswaAbsensiTerisi++;
            if (evalWali.catatan_terisi) siswaCatatanTerisi++;
            if (evalWali.ekskul_terisi) siswaEkskulTerisi++;
            if (evalWali.kewalian_lengkap) siswaKewalianLengkap++;

            return {
                no: idx + 1,
                siswa_id: st.id,
                nis: st.nis,
                nama_siswa: st.nama,
                mapel_terisi: mapelLengkapCount,
                mapel_nilai_terisi: mapelNilaiCount,
                mapel_deskripsi_terisi: mapelDescCount,
                total_mapel: subjects.length,
                nilai_lengkap: subjects.length > 0 && mapelLengkapCount >= subjects.length,
                absensi_terisi: evalWali.absensi_terisi,
                catatan_terisi: evalWali.catatan_terisi,
                ekskul_terisi: evalWali.ekskul_terisi,
                kewalian_lengkap: evalWali.kewalian_lengkap,
                sakit: hr?.sakit ?? 0,
                izin: hr?.izin ?? 0,
                alpa: hr?.alpa ?? 0
            };
        });

        res.json({
            success: true,
            tipe_ujian: baseTipe,
            requires_deskripsi: requiresDeskripsi,
            kelas: {
                class_id: classInfo.id,
                nama_kelas: classInfo.nama_kelas,
                tingkat: classInfo.tingkat,
                nama_wali: classInfo.nama_wali || 'Belum diset',
                total_siswa: totalSiswa
            },
            ringkasan_kewalian: {
                kewalian_lengkap: siswaKewalianLengkap,
                absensi_terisi: siswaAbsensiTerisi,
                catatan_terisi: siswaCatatanTerisi,
                ekskul_terisi: siswaEkskulTerisi,
                total_siswa: totalSiswa
            },
            detail_mapel: detailMapel,
            detail_siswa: detailSiswa
        });
    } catch (error) {
        console.error('Error getMonitoringDetailKelas:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ==========================================
// 5. GET & SAVE PENGATURAN URUTAN & ALIAS MAPEL RAPORT
// ==========================================
const getMapelRaportSettings = async (req, res) => {
    try {
        await ensureSubjectRaportColumns();
        const [rows] = await db.query(`
            SELECT 
                id,
                nama_mapel,
                nama_alias,
                COALESCE(urutan_raport, 999) AS urutan_raport
            FROM subjects
            ORDER BY COALESCE(urutan_raport, 999) ASC, id ASC
        `);
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const saveMapelRaportSettings = async (req, res) => {
    const { items } = req.body;
    if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, message: 'Format data tidak valid.' });
    }

    try {
        await ensureSubjectRaportColumns();
        for (const item of items) {
            const urutan = item.urutan_raport !== '' && item.urutan_raport !== null ? Number(item.urutan_raport) : 999;
            const alias = item.nama_alias && String(item.nama_alias).trim() !== '' ? String(item.nama_alias).trim() : null;
            await db.query(
                'UPDATE subjects SET urutan_raport = ?, nama_alias = ? WHERE id = ?',
                [urutan, alias, item.id]
            );
        }
        res.json({ success: true, message: 'Urutan dan nama alias mapel raport berhasil disimpan!' });
    } catch (error) {
        console.error('Error saveMapelRaportSettings:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    getCetakRaport,
    cekKelengkapanNilai,
    getCetakRaportSekelas,
    getMonitoringProgres,
    getMonitoringDetailKelas,
    getMapelRaportSettings,
    saveMapelRaportSettings
};