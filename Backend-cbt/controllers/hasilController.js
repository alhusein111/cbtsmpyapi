const db = require('../config/db');

// Helper: Parsing kolom JSON kelas_peserta menjadi array string ID kelas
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

// Helper: Hitung durasi pengerjaan dalam format teks ringkas
const formatDurasiPengerjaan = (mulai, selesai) => {
  if (!mulai || !selesai) return '-';
  const diffMs = new Date(selesai) - new Date(mulai);
  if (Number.isNaN(diffMs) || diffMs <= 0) return '< 1 Menit';
  const totalMenit = Math.max(1, Math.round(diffMs / 60000));
  return `${totalMenit} Menit`;
};

// Helper: Format jawaban menjodohkan (MJ) dari JSON/string menjadi teks terbaca
const formatJawabanMatching = (raw, pasanganList = []) => {
  if (!raw) return 'Tidak Dijawab';
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .map((pair, idx) => {
          const kiri = pair.kiri || pair.left || pasanganList[idx]?.kiri || `Item ${idx + 1}`;
          const kanan = pair.kanan || pair.right || pair.jawaban || '-';
          return `${kiri} → ${kanan}`;
        })
        .join('; ');
    }
    if (parsed && typeof parsed === 'object') {
      const entries = Object.entries(parsed);
      if (entries.length === 0) return 'Tidak Dijawab';
      return entries
        .map(([kiriKey, kananVal]) => {
          const matchById = pasanganList.find((p) => String(p.id) === String(kiriKey));
          const labelKiri = matchById ? matchById.kiri : kiriKey;
          return `${labelKiri} → ${kananVal || '-'}`;
        })
        .join('; ');
    }
  } catch {
    return String(raw);
  }
  return 'Tidak Dijawab';
};

const hasilController = {
  // 1. AMBIL DAFTAR UJIAN (Kompatibel untuk DaftarHasilUjian, AnalisisSoal & KehadiranUjian)
  getDaftarUjian: async (req, res) => {
    try {
      const role = req.user?.role || 'admin';
      const userId = req.user?.id || req.user?.userId;
      const { academic_year_id, exam_type_id, tipe_ujian, kelas_id, tingkat } = req.query;

      let query = `
        SELECT 
          e.id, 
          CONCAT('Ujian ', s.nama_mapel) AS judul,
          e.tanggal_ujian AS tanggal, 
          e.durasi,
          e.kelas_peserta, 
          e.exam_type_id,
          et.nama_ujian AS tipe_ujian,
          ay.id AS academic_year_id,
          CONCAT(ay.tahun_pelajaran, ' - ', ay.semester) AS tahun_ajaran,
          s.nama_mapel AS mapel,
          COALESCE(u.nama_lengkap, 'Admin') AS guru, 
          (SELECT COUNT(*) FROM student_exams WHERE exam_id = e.id) AS total_peserta,
          (SELECT COUNT(*) FROM student_exams WHERE exam_id = e.id AND status = 'Selesai') AS selesai
        FROM exams e
        JOIN subjects s ON e.subject_id = s.id
        LEFT JOIN users_staff u ON e.guru_id = u.id 
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
        WHERE 1=1
      `;

      const queryParams = [];

      if (role !== 'admin' && role !== 'kepala_sekolah' && userId) {
        query += ` AND e.guru_id = ?`;
        queryParams.push(userId);
      }

      if (academic_year_id && academic_year_id !== 'ALL') {
        query += ` AND e.academic_year_id = ?`;
        queryParams.push(academic_year_id);
      }

      if (exam_type_id && exam_type_id !== 'ALL') {
        query += ` AND e.exam_type_id = ?`;
        queryParams.push(exam_type_id);
      } else if (tipe_ujian && tipe_ujian !== 'ALL') {
        query += ` AND (et.nama_ujian = ? OR et.nama_ujian LIKE CONCAT('%', ?, '%'))`;
        queryParams.push(tipe_ujian, tipe_ujian);
      }

      query += ` ORDER BY e.tanggal_ujian DESC, e.id DESC`;

      const [rows] = await db.query(query, queryParams);

      const [allClasses] = await db.query(
        `SELECT id, nama_kelas, tingkat FROM classes ORDER BY tingkat ASC, nama_kelas ASC`
      );
      const classMap = new Map();
      allClasses.forEach((c) => {
        classMap.set(String(c.id), c);
      });

      let enrichedRows = rows.map((row) => {
        const classIds = parseKelasPeserta(row.kelas_peserta);
        const daftar_kelas = classIds
          .map((cid) => classMap.get(String(cid)))
          .filter(Boolean)
          .map((c) => ({
            id: Number(c.id),
            nama_kelas: c.nama_kelas,
            tingkat: String(c.tingkat)
          }));

        const daftar_tingkat = [...new Set(daftar_kelas.map((c) => String(c.tingkat)))].sort();
        const kelas_label = daftar_kelas.map((c) => c.nama_kelas).join(', ');

        return {
          ...row,
          daftar_kelas,
          daftar_tingkat,
          kelas_label
        };
      });

      if (kelas_id && kelas_id !== 'ALL') {
        enrichedRows = enrichedRows.filter((r) =>
          r.daftar_kelas.some((c) => String(c.id) === String(kelas_id))
        );
      }

      if (tingkat && tingkat !== 'ALL') {
        enrichedRows = enrichedRows.filter((r) =>
          r.daftar_tingkat.includes(String(tingkat))
        );
      }

      res.json({ success: true, data: enrichedRows });
    } catch (error) {
      console.error('🔴 ERROR DB di getDaftarUjian:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mengambil daftar ujian. Cek terminal backend!',
        error: error.message
      });
    }
  },

  // 2. DETAIL HASIL PER KELAS (Selaras dengan HasilKelas.jsx & DaftarHasilUjian.jsx)
  getHasilKelas: async (req, res) => {
    const { exam_id } = req.params;

    try {
      // Ambil metadata paket ujian terlebih dahulu agar tetap tersedia walau belum ada siswa selesai
      const [examRows] = await db.query(
        `
        SELECT 
          e.id,
          CONCAT('Ujian ', sub.nama_mapel) AS judul,
          sub.nama_mapel AS mapel,
          COALESCE(u.nama_lengkap, 'Admin') AS guru,
          COALESCE(et.nama_ujian, '-') AS tipe_ujian,
          CONCAT(ay.tahun_pelajaran, ' - Semester ', ay.semester) AS tahun_ajaran,
          e.tanggal_ujian AS tanggal,
          e.durasi
        FROM exams e
        LEFT JOIN subjects sub ON e.subject_id = sub.id
        LEFT JOIN users_staff u ON e.guru_id = u.id
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
        WHERE e.id = ?
        `,
        [exam_id]
      );

      if (examRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Data ujian tidak ditemukan.' });
      }

      const ujianInfo = examRows[0];

      const [hasilRows] = await db.query(
        `
        SELECT 
          s.nis,
          s.id AS siswa_id,
          s.nama,
          c.nama_kelas AS kelas,
          c.tingkat AS grade_level,
          se.id AS student_exam_id,
          se.nilai_akhir,
          se.waktu_mulai_pengerjaan,
          se.waktu_selesai_pengerjaan,
          COALESCE(ks.kkm_value, 75) AS kkm,
          (SELECT COUNT(*) FROM student_answers sa WHERE sa.student_exam_id = se.id AND sa.is_correct = 1) AS jumlah_benar,
          (SELECT COUNT(*) FROM student_answers sa WHERE sa.student_exam_id = se.id AND (sa.is_correct = 0 OR sa.is_correct IS NULL)) AS jumlah_salah,
          CASE 
            WHEN se.nilai_akhir >= COALESCE(ks.kkm_value, 75) THEN 'Lulus'
            ELSE 'Remedial'
          END AS status
        FROM student_exams se
        JOIN exams ex ON se.exam_id = ex.id
        JOIN users_siswa s ON se.siswa_id = s.id
        LEFT JOIN classes c ON s.class_id = c.id
        LEFT JOIN kkm_settings ks ON ks.grade_level = c.tingkat AND ks.academic_year_id = ex.academic_year_id
        WHERE se.exam_id = ? AND se.status = 'Selesai'
        ORDER BY se.nilai_akhir DESC, s.nama ASC
        `,
        [exam_id]
      );

      if (hasilRows.length === 0) {
        return res.json({
          success: true,
          data: {
            ujian: ujianInfo,
            statistik: {
              kkm_digunakan: 75,
              mapel: ujianInfo.mapel || '-',
              rata_rata: 0,
              tertinggi: 0,
              terendah: 0,
              lulus: 0,
              remedial: 0,
              total_siswa: 0,
              total_selesai: 0,
              persentase_lulus: 0
            },
            siswa: []
          }
        });
      }

      const KKM = Number(hasilRows[0].kkm) || 75;
      const totalSiswa = hasilRows.length;
      const lulusCount = hasilRows.filter((h) => h.status === 'Lulus').length;
      const remedialCount = totalSiswa - lulusCount;

      const scores = hasilRows.map((h) => Number(h.nilai_akhir) || 0);
      const totalNilai = scores.reduce((sum, val) => sum + val, 0);
      const rataRata = Number((totalNilai / totalSiswa).toFixed(2));
      const tertinggi = Math.max(...scores);
      const terendah = Math.min(...scores);

      const hasilWithRank = hasilRows.map((item, index) => ({
        ...item,
        kelas: item.kelas || '-',
        durasi_pengerjaan: formatDurasiPengerjaan(
          item.waktu_mulai_pengerjaan,
          item.waktu_selesai_pengerjaan
        ),
        rank: index + 1
      }));

      res.json({
        success: true,
        data: {
          ujian: ujianInfo,
          statistik: {
            kkm_digunakan: KKM,
            mapel: ujianInfo.mapel || '-',
            kelas_terdeteksi: hasilRows[0].grade_level,
            total_siswa: totalSiswa,
            total_selesai: totalSiswa,
            rata_rata: rataRata,
            tertinggi,
            terendah,
            lulus: lulusCount,
            remedial: remedialCount,
            persentase_lulus: totalSiswa > 0 ? Math.round((lulusCount / totalSiswa) * 100) : 0
          },
          siswa: hasilWithRank
        }
      });
    } catch (error) {
      console.error('🔴 ERROR DETAIL di getHasilKelas:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mengambil data hasil ujian',
        error: error.message
      });
    }
  },

  // 3. DETAIL JAWABAN SISWA (Selaras dengan DetailSiswa.jsx untuk tipe soal PG, BS & MJ)
  getDetailSiswaUjian: async (req, res) => {
    const { student_exam_id } = req.params;

    try {
      const [headerRows] = await db.query(
        `
        SELECT 
          se.id AS student_exam_id,
          se.exam_id,
          se.nilai_akhir,
          se.waktu_mulai_pengerjaan AS waktu_mulai,
          se.waktu_selesai_pengerjaan AS waktu_selesai,
          s.nis,
          s.nama AS nama_siswa,
          c.nama_kelas AS kelas,
          c.tingkat,
          sub.nama_mapel AS mapel,
          CONCAT('Ujian ', sub.nama_mapel) AS judul,
          COALESCE(u.nama_lengkap, 'Admin') AS guru,
          COALESCE(et.nama_ujian, 'Ujian CBT') AS tipe_ujian,
          CONCAT(ay.tahun_pelajaran, ' - Semester ', ay.semester) AS tahun_ajaran,
          COALESCE(ks.kkm_value, 75) AS kkm
        FROM student_exams se
        JOIN exams ex ON se.exam_id = ex.id
        JOIN users_siswa s ON se.siswa_id = s.id
        LEFT JOIN classes c ON s.class_id = c.id
        LEFT JOIN subjects sub ON ex.subject_id = sub.id
        LEFT JOIN users_staff u ON ex.guru_id = u.id
        LEFT JOIN exam_types et ON ex.exam_type_id = et.id
        LEFT JOIN academic_years ay ON ex.academic_year_id = ay.id
        LEFT JOIN kkm_settings ks ON ks.grade_level = c.tingkat AND ks.academic_year_id = ex.academic_year_id
        WHERE se.id = ?
        `,
        [student_exam_id]
      );

      if (headerRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Data detail siswa tidak ditemukan' });
      }

      const header = headerRows[0];

      // Ambil daftar jawaban siswa beserta detail butir soal & opsi terpilih
      const [jawabanRows] = await db.query(
        `
        SELECT 
          sa.id,
          sa.question_id,
          sa.nomor_urut,
          sa.opsi_id,
          sa.jawaban_matching,
          sa.is_correct,
          q.tipe_soal,
          q.teks_soal AS pertanyaan,
          qo_selected.teks_opsi AS selected_opsi_text
        FROM student_answers sa
        JOIN questions q ON sa.question_id = q.id
        LEFT JOIN question_options qo_selected ON sa.opsi_id = qo_selected.id
        WHERE sa.student_exam_id = ?
        ORDER BY sa.nomor_urut ASC, sa.id ASC
        `,
        [student_exam_id]
      );

      const questionIds = [...new Set(jawabanRows.map((j) => j.question_id))];
      const correctOptionsMap = new Map();
      const matchingsMap = new Map();

      if (questionIds.length > 0) {
        const placeholders = questionIds.map(() => '?').join(',');

        // Ambil kunci jawaban PG & BS
        const [correctOptions] = await db.query(
          `
          SELECT question_id, teks_opsi
          FROM question_options
          WHERE question_id IN (${placeholders}) AND is_correct = 1
          ORDER BY id ASC
          `,
          questionIds
        );

        correctOptions.forEach((opt) => {
          const existing = correctOptionsMap.get(opt.question_id) || [];
          existing.push(opt.teks_opsi || 'Opsi Benar');
          correctOptionsMap.set(opt.question_id, existing);
        });

        // Ambil pasangan kunci jawaban Menjodohkan (MJ)
        const [matchingRows] = await db.query(
          `
          SELECT id, question_id, kunci_kiri, kunci_kanan
          FROM question_matchings
          WHERE question_id IN (${placeholders})
          ORDER BY id ASC
          `,
          questionIds
        );

        matchingRows.forEach((m) => {
          const existing = matchingsMap.get(m.question_id) || [];
          existing.push({ id: m.id, kiri: m.kunci_kiri, kanan: m.kunci_kanan });
          matchingsMap.set(m.question_id, existing);
        });
      }

      const formattedJawaban = jawabanRows.map((row, idx) => {
        const tipe = String(row.tipe_soal || 'PG').toUpperCase();
        let studentAnswerText = 'Tidak Dijawab';
        let kunciJawabanText = '-';

        if (tipe === 'MJ') {
          const pairs = matchingsMap.get(row.question_id) || [];
          studentAnswerText = formatJawabanMatching(row.jawaban_matching, pairs);
          kunciJawabanText =
            pairs.length > 0
              ? pairs.map((p) => `${p.kiri} → ${p.kanan}`).join('; ')
              : '-';
        } else {
          studentAnswerText = row.opsi_id
            ? row.selected_opsi_text || `Opsi #${row.opsi_id}`
            : 'Tidak Dijawab';
          const kunciList = correctOptionsMap.get(row.question_id) || [];
          kunciJawabanText = kunciList.length > 0 ? kunciList.join(', ') : '-';
        }

        return {
          id: row.id,
          question_id: row.question_id,
          nomor: row.nomor_urut || idx + 1,
          tipe_soal: tipe,
          pertanyaan: row.pertanyaan || '-',
          student_answer: studentAnswerText,
          kunci_jawaban: kunciJawabanText,
          is_correct: Number(row.is_correct) === 1 ? 1 : 0
        };
      });

      const totalSoal = formattedJawaban.length;
      const totalBenar = formattedJawaban.filter((j) => j.is_correct === 1).length;
      const totalSalah = Math.max(0, totalSoal - totalBenar);

      res.json({
        success: true,
        data: {
          ...header,
          kkm: Number(header.kkm) || 75,
          nilai_akhir: Number(header.nilai_akhir || 0),
          total_soal: totalSoal,
          total_benar: totalBenar,
          total_salah: totalSalah,
          jawaban: formattedJawaban
        }
      });
    } catch (error) {
      console.error('🔴 ERROR di getDetailSiswaUjian:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mengambil detail jawaban siswa',
        error: error.message
      });
    }
  },

  // 4. RESET UJIAN SISWA
  resetUjianSiswa: async (req, res) => {
    const { student_exam_id } = req.params;

    try {
      await db.query(`DELETE FROM student_answers WHERE student_exam_id = ?`, [student_exam_id]);
      await db.query(`DELETE FROM student_exams WHERE id = ?`, [student_exam_id]);

      res.json({ success: true, message: 'Ujian siswa berhasil direset. Siswa bisa ujian kembali!' });
    } catch (error) {
      console.error('🔴 ERROR di resetUjianSiswa:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal mereset ujian siswa',
        error: error.message
      });
    }
  },

  // 5. MONITORING KEHADIRAN PESERTA UJIAN (SUDAH SELESAI, BELUM SUBMIT, BELUM UJIAN)
  getKehadiranUjian: async (req, res) => {
    const { exam_id } = req.params;
    const role = req.user?.role || 'admin';
    const userId = req.user?.id || req.user?.userId;

    try {
      let examQuery = `
        SELECT e.id, e.kelas_peserta, e.guru_id, e.tanggal_ujian, e.waktu_mulai, e.waktu_selesai,
               s.nama_mapel, et.nama_ujian AS jenis_ujian,
               COALESCE(u.nama_lengkap, '-') AS guru,
               CONCAT(ay.tahun_pelajaran, ' - ', ay.semester) AS tahun_ajaran
        FROM exams e
        JOIN subjects s ON e.subject_id = s.id
        LEFT JOIN users_staff u ON e.guru_id = u.id
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        LEFT JOIN academic_years ay ON e.academic_year_id = ay.id
        WHERE e.id = ?
      `;
      const examParams = [exam_id];

      if (role !== 'admin' && role !== 'kepala_sekolah' && userId) {
        examQuery += ` AND e.guru_id = ?`;
        examParams.push(userId);
      }

      const [examRows] = await db.query(examQuery, examParams);

      if (examRows.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'Jadwal ujian tidak ditemukan atau Anda tidak memiliki akses ke kelas ini.'
        });
      }

      const exam = examRows[0];
      const kelasPesertaJson =
        typeof exam.kelas_peserta === 'string'
          ? exam.kelas_peserta
          : JSON.stringify(exam.kelas_peserta || []);

      const [pesertaRows] = await db.query(
        `
        SELECT 
          s.id AS siswa_id,
          s.nis,
          s.no_peserta,
          s.nama,
          c.nama_kelas AS kelas,
          se.id AS student_exam_id,
          se.status AS raw_status,
          se.waktu_mulai_pengerjaan,
          se.waktu_selesai_pengerjaan,
          se.nilai_akhir,
          CASE 
            WHEN se.status = 'Selesai' THEN 'Sudah Selesai'
            WHEN se.id IS NOT NULL THEN 'Belum Submit'
            ELSE 'Belum Ikut Ujian'
          END AS status_kehadiran,
          CASE 
            WHEN se.status = 'Selesai' THEN 'Selesai'
            WHEN se.status = 'Terkunci' THEN 'Terkunci (Pelanggaran)'
            WHEN se.status = 'Mengerjakan' THEN 'Sedang Mengerjakan'
            WHEN se.status = 'Login' THEN 'Standby di Arena'
            ELSE 'Belum Masuk Ujian'
          END AS keterangan_detail
        FROM users_siswa s
        JOIN classes c ON s.class_id = c.id
        LEFT JOIN student_exams se ON se.siswa_id = s.id AND se.exam_id = ?
        WHERE s.status = 'Aktif' 
          AND JSON_CONTAINS(?, CAST(s.class_id AS CHAR))
        ORDER BY c.nama_kelas ASC, s.nama ASC
        `,
        [exam_id, kelasPesertaJson]
      );

      const totalPeserta = pesertaRows.length;
      const sudahSelesai = pesertaRows.filter((p) => p.status_kehadiran === 'Sudah Selesai').length;
      const belumSubmit = pesertaRows.filter((p) => p.status_kehadiran === 'Belum Submit').length;
      const belumIkut = pesertaRows.filter((p) => p.status_kehadiran === 'Belum Ikut Ujian').length;

      res.json({
        success: true,
        data: {
          info_ujian: {
            id: exam.id,
            mapel: exam.nama_mapel,
            guru: exam.guru,
            jenis_ujian: exam.jenis_ujian,
            tahun_ajaran: exam.tahun_ajaran,
            tanggal: exam.tanggal_ujian
          },
          statistik: {
            total_peserta: totalPeserta,
            sudah_selesai: sudahSelesai,
            belum_submit: belumSubmit,
            belum_ikut: belumIkut
          },
          peserta: pesertaRows
        }
      });
    } catch (error) {
      console.error('🔴 ERROR di getKehadiranUjian:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal memuat data kehadiran ujian',
        error: error.message
      });
    }
  },

  // 6. REKAP MATRIKS GLOBAL LINTAS MAPEL (MODEL REKAP PSAS UNTUK PANITIA & REMEDIAL)
  getRekapMatriksGlobal: async (req, res) => {
    const { academic_year_id, exam_type_id, tipe_ujian, class_id } = req.query;
    const role = req.user?.role || 'admin';
    const userId = req.user?.id || req.user?.userId;

    try {
      let examQuery = `
        SELECT e.id, e.subject_id, e.kelas_peserta, e.guru_id,
               s.nama_mapel, et.nama_ujian AS tipe_ujian
        FROM exams e
        JOIN subjects s ON e.subject_id = s.id
        LEFT JOIN exam_types et ON e.exam_type_id = et.id
        WHERE 1=1
      `;
      const examParams = [];

      if (academic_year_id && academic_year_id !== 'ALL') {
        examQuery += ` AND e.academic_year_id = ?`;
        examParams.push(academic_year_id);
      }
      if (exam_type_id && exam_type_id !== 'ALL') {
        examQuery += ` AND e.exam_type_id = ?`;
        examParams.push(exam_type_id);
      } else if (tipe_ujian && tipe_ujian !== 'ALL') {
        examQuery += ` AND (et.nama_ujian = ? OR et.nama_ujian LIKE CONCAT('%', ?, '%'))`;
        examParams.push(tipe_ujian, tipe_ujian);
      }
      if (role !== 'admin' && role !== 'kepala_sekolah' && userId) {
        examQuery += ` AND e.guru_id = ?`;
        examParams.push(userId);
      }

      examQuery += ` ORDER BY s.id ASC`;
      const [exams] = await db.query(examQuery, examParams);

      if (exams.length === 0) {
        return res.json({
          success: true,
          data: { mapel_list: [], siswa_list: [] }
        });
      }

      const mapelMap = new Map();
      exams.forEach((ex) => {
        if (!mapelMap.has(ex.subject_id)) {
          mapelMap.set(ex.subject_id, {
            subject_id: ex.subject_id,
            nama_mapel: ex.nama_mapel
          });
        }
      });
      const mapelList = Array.from(mapelMap.values());

      let siswaQuery = `
        SELECT s.id AS siswa_id, s.nis, s.no_peserta, s.nama, 
               s.class_id, c.nama_kelas AS kelas, c.tingkat
        FROM users_siswa s
        JOIN classes c ON s.class_id = c.id
        WHERE s.status = 'Aktif'
      `;
      const siswaParams = [];

      if (class_id && class_id !== 'ALL') {
        siswaQuery += ` AND s.class_id = ?`;
        siswaParams.push(class_id);
      }

      siswaQuery += ` ORDER BY c.tingkat ASC, c.nama_kelas ASC, s.nama ASC`;
      const [siswaRows] = await db.query(siswaQuery, siswaParams);

      const [kkmRows] = await db.query(
        `SELECT grade_level, kkm_value FROM kkm_settings WHERE academic_year_id = ?`,
        [academic_year_id || 0]
      );
      const kkmMap = {};
      kkmRows.forEach((k) => {
        kkmMap[k.grade_level] = Number(k.kkm_value);
      });

      const examIds = exams.map((e) => e.id);
      const placeholders = examIds.map(() => '?').join(',');
      const [studentExamRows] = await db.query(
        `
        SELECT exam_id, siswa_id, status, nilai_akhir,
               waktu_mulai_pengerjaan, waktu_selesai_pengerjaan
        FROM student_exams
        WHERE exam_id IN (${placeholders})
        `,
        examIds
      );

      const seLookup = {};
      studentExamRows.forEach((se) => {
        seLookup[`${se.exam_id}_${se.siswa_id}`] = se;
      });

      const examsParsed = exams.map((ex) => ({
        ...ex,
        kelasIds: parseKelasPeserta(ex.kelas_peserta)
      }));

      let allowedClassIds = null;
      if (role !== 'admin' && role !== 'kepala_sekolah') {
        allowedClassIds = new Set();
        examsParsed.forEach((ex) => ex.kelasIds.forEach((cid) => allowedClassIds.add(cid)));
      }

      const siswaList = [];

      for (const siswa of siswaRows) {
        const classIdStr = String(siswa.class_id);
        if (allowedClassIds && !allowedClassIds.has(classIdStr)) {
          continue;
        }

        const kkmSiswa = kkmMap[siswa.tingkat] ?? 75;
        const nilaiMapel = {};
        let totalTuntas = 0;
        let totalRemedial = 0;
        let totalBelumSubmit = 0;
        let totalBelumUjian = 0;
        let totalTerjadwal = 0;

        for (const mapel of mapelList) {
          const matchingExam = examsParsed.find(
            (ex) => ex.subject_id === mapel.subject_id && ex.kelasIds.includes(classIdStr)
          );

          if (!matchingExam) {
            nilaiMapel[mapel.subject_id] = {
              status: 'TIDAK_ADA',
              nilai: null,
              label: '-',
              waktu_mulai: null,
              waktu_selesai: null
            };
            continue;
          }

          totalTerjadwal++;
          const se = seLookup[`${matchingExam.id}_${siswa.siswa_id}`];

          if (!se) {
            totalBelumUjian++;
            nilaiMapel[mapel.subject_id] = {
              status: 'BELUM_UJIAN',
              nilai: null,
              label: 'Belum Ujian',
              waktu_mulai: null,
              waktu_selesai: null
            };
          } else if (se.status !== 'Selesai') {
            totalBelumSubmit++;
            nilaiMapel[mapel.subject_id] = {
              status: 'BELUM_SUBMIT',
              nilai: null,
              label: se.status,
              waktu_mulai: se.waktu_mulai_pengerjaan,
              waktu_selesai: se.waktu_selesai_pengerjaan
            };
          } else {
            const skor = Number(se.nilai_akhir ?? 0);
            if (skor >= kkmSiswa) {
              totalTuntas++;
              nilaiMapel[mapel.subject_id] = {
                status: 'TUNTAS',
                nilai: skor,
                label: String(skor),
                waktu_mulai: se.waktu_mulai_pengerjaan,
                waktu_selesai: se.waktu_selesai_pengerjaan
              };
            } else {
              totalRemedial++;
              nilaiMapel[mapel.subject_id] = {
                status: 'REMEDIAL',
                nilai: skor,
                label: String(skor),
                waktu_mulai: se.waktu_mulai_pengerjaan,
                waktu_selesai: se.waktu_selesai_pengerjaan
              };
            }
          }
        }

        if (totalTerjadwal > 0) {
          siswaList.push({
            siswa_id: siswa.siswa_id,
            nis: siswa.nis,
            no_peserta: siswa.no_peserta,
            nama: siswa.nama,
            kelas: siswa.kelas,
            tingkat: siswa.tingkat,
            kkm: kkmSiswa,
            nilai_mapel: nilaiMapel,
            total_terjadwal: totalTerjadwal,
            total_tuntas: totalTuntas,
            total_remedial: totalRemedial,
            total_belum_submit: totalBelumSubmit,
            total_belum_ujian: totalBelumUjian,
            total_bermasalah: totalRemedial + totalBelumSubmit + totalBelumUjian
          });
        }
      }

      res.json({
        success: true,
        data: {
          mapel_list: mapelList,
          siswa_list: siswaList
        }
      });
    } catch (error) {
      console.error('🔴 ERROR di getRekapMatriksGlobal:', error);
      res.status(500).json({
        success: false,
        message: 'Gagal memuat rekap matriks global',
        error: error.message
      });
    }
  }
};

module.exports = hasilController;