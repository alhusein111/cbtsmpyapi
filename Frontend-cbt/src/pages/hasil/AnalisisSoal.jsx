import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  RefreshCw,
  FileSpreadsheet,
  Printer,
  ArrowLeft,
  Users,
  Award,
  Activity,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Search,
  AlertCircle,
  CheckCircle2,
  Loader2,
  BookOpen,
  Filter,
  RotateCcw,
  Target,
  HelpCircle,
  Table2,
  ListChecks,
  X
} from 'lucide-react';
import XLSX from 'xlsx-js-style';
import { toast } from 'sonner';
import api from '../../api/axiosConfig';
import { useSettings } from '../../context/SettingsContext';

const AnalisisSoal = () => {
  const { exam_id: paramExamId } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();

  // State Daftar Ujian & Filter Bertingkat
  const [examList, setExamList] = useState([]);
  const [filterTahunAjaran, setFilterTahunAjaran] = useState('');
  const [filterTipeUjian, setFilterTipeUjian] = useState('');
  const [filterTingkat, setFilterTingkat] = useState('');
  const [defaultTahunAjaran, setDefaultTahunAjaran] = useState('');
  const [defaultTipeUjian, setDefaultTipeUjian] = useState('');

  // State Ujian & Sampel Kelas Terpilih
  const [selectedExamId, setSelectedExamId] = useState(paramExamId ? String(paramExamId) : '');
  const [selectedClassId, setSelectedClassId] = useState('0'); // '0' = Semua Kelas

  // State Data Hasil Analisis
  const [examInfo, setExamInfo] = useState(null);
  const [daftarKelas, setDaftarKelas] = useState([]);
  const [analysisData, setAnalysisData] = useState(null);
  const [lastProcessed, setLastProcessed] = useState(null);
  const [emptyMessage, setEmptyMessage] = useState('');

  // State UI, Tab Aktif, Panduan & Filter Tabel
  const [activeTab, setActiveTab] = useState('butir'); // 'butir' | 'matriks'
  const [showGuide, setShowGuide] = useState(false);
  const [isLoadingExams, setIsLoadingExams] = useState(true);
  const [isLoadingAnalysis, setIsLoadingAnalysis] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [expandedRows, setExpandedRows] = useState({});
  const [filterStatus, setFilterStatus] = useState('ALL'); // ALL | PERTAHANKAN | REVISI | BUANG | SUKAR
  const [searchSoal, setSearchSoal] = useState('');
  const [searchSiswa, setSearchSiswa] = useState('');

  const backendLogoUrl = `${import.meta.env.VITE_API_URL}/uploads/logos/`;

  // Sinkronkan jika URL parameter berubah
  useEffect(() => {
    if (paramExamId) {
      setSelectedExamId(String(paramExamId));
    }
  }, [paramExamId]);

  // 1. Ambil Setting Aktif + Daftar Ujian (Oto-matching Tahun Ajaran & Tipe Ujian Aktif)
  useEffect(() => {
    const fetchInitialData = async () => {
      setIsLoadingExams(true);
      try {
        const [settingRes, examRes] = await Promise.all([
          api.get('/api/settings/aktif'),
          api.get('/api/admin/hasil/daftar-ujian')
        ]);

        const list = examRes.data?.success ? examRes.data.data || [] : [];
        setExamList(list);

        let tahunAktif = '';
        let tipeAktif = '';

        if (settingRes.data?.success && settingRes.data.data) {
          const { tahun_pelajaran, semester, tipe_ujian } = settingRes.data.data;
          tipeAktif = tipe_ujian || '';

          if (tahun_pelajaran) {
            tahunAktif = semester && !tahun_pelajaran.includes('-')
              ? `${tahun_pelajaran} - ${semester}`
              : tahun_pelajaran;
          }

          if (tahunAktif && list.length > 0) {
            const isExact = list.some((e) => e.tahun_ajaran === tahunAktif);
            if (!isExact && tahun_pelajaran) {
              const matched = list.find(
                (e) => e.tahun_ajaran && e.tahun_ajaran.includes(tahun_pelajaran)
              );
              if (matched) tahunAktif = matched.tahun_ajaran;
            }
          }
        }

        // Jika dibuka via URL /hasil/analisis/:exam_id, sesuaikan filter dengan ujian tersebut
        if (paramExamId && list.length > 0) {
          const targetExam = list.find((e) => String(e.id) === String(paramExamId));
          if (targetExam) {
            setFilterTahunAjaran(targetExam.tahun_ajaran || '');
            setFilterTipeUjian(targetExam.tipe_ujian || '');
            setDefaultTahunAjaran(tahunAktif || targetExam.tahun_ajaran || '');
            setDefaultTipeUjian(tipeAktif || targetExam.tipe_ujian || '');
            return;
          }
        }

        setFilterTahunAjaran(tahunAktif || '');
        setDefaultTahunAjaran(tahunAktif || '');
        setFilterTipeUjian(tipeAktif || '');
        setDefaultTipeUjian(tipeAktif || '');
      } catch (err) {
        console.error('Gagal memuat daftar ujian & pengaturan aktif:', err);
        toast.error('Gagal memuat daftar ujian.');
      } finally {
        setIsLoadingExams(false);
      }
    };

    fetchInitialData();
  }, [paramExamId]);

  // Opsi Unik untuk Filter Bertingkat
  const uniqueTahunAjaran = useMemo(
    () => [...new Set(examList.map((e) => e.tahun_ajaran).filter(Boolean))],
    [examList]
  );

  const uniqueTipeUjian = useMemo(
    () => [...new Set(examList.map((e) => e.tipe_ujian).filter(Boolean))],
    [examList]
  );

  // Daftar Ujian Tersaring sesuai Tahun Ajaran, Tipe Ujian, & Tingkat Kelas
  const filteredExamOptions = useMemo(() => {
    return examList.filter((exam) => {
      const matchTahun = filterTahunAjaran ? exam.tahun_ajaran === filterTahunAjaran : true;
      const matchTipe = filterTipeUjian ? exam.tipe_ujian === filterTipeUjian : true;
      const matchTingkat = filterTingkat
        ? String(exam.kelas_peserta) === String(filterTingkat) ||
          (exam.judul && exam.judul.toLowerCase().includes(`kelas ${filterTingkat}`))
        : true;
      return matchTahun && matchTipe && matchTingkat;
    });
  }, [examList, filterTahunAjaran, filterTipeUjian, filterTingkat]);

  // Otomatis pilih ujian pertama yang lolos filter jika pilihan saat ini tidak ada di daftar tersaring
  useEffect(() => {
    if (isLoadingExams) return;
    if (filteredExamOptions.length === 0) {
      if (!paramExamId) {
        setSelectedExamId('');
        setAnalysisData(null);
        setEmptyMessage('Tidak ada jadwal ujian yang sesuai dengan kombinasi filter di atas.');
      }
      return;
    }

    const stillValid = filteredExamOptions.some((e) => String(e.id) === String(selectedExamId));
    if (!stillValid) {
      setSelectedExamId(String(filteredExamOptions[0].id));
      setSelectedClassId('0');
    }
  }, [filteredExamOptions, isLoadingExams]);

  // 2. Ambil data analisis setiap kali ujian atau kelas berubah
  useEffect(() => {
    if (!selectedExamId) return;
    fetchAnalysis(selectedExamId, selectedClassId);
  }, [selectedExamId, selectedClassId]);

  const fetchAnalysis = async (examId, classId) => {
    setIsLoadingAnalysis(true);
    setEmptyMessage('');
    setExpandedRows({});
    try {
      const res = await api.get(`/api/admin/exams/${examId}/analysis`, {
        params: { class_id: classId }
      });

      if (res.data?.success) {
        setExamInfo(res.data.exam || null);
        setDaftarKelas(res.data.daftar_kelas || []);
        setLastProcessed(res.data.last_processed || null);

        if (res.data.data) {
          setAnalysisData(res.data.data);
          setEmptyMessage('');
        } else {
          setAnalysisData(null);
          setEmptyMessage(res.data.empty_message || 'Belum ada data siswa yang selesai mengerjakan ujian.');
        }
      }
    } catch (err) {
      console.error('Error fetch analysis:', err);
      setAnalysisData(null);
      setEmptyMessage(err.response?.data?.message || 'Gagal memuat hasil analisis soal.');
    } finally {
      setIsLoadingAnalysis(false);
    }
  };

  // 3. Tombol Hitung Ulang (Force Recalculate)
  const handleRecalculate = async () => {
    if (!selectedExamId) return;
    setIsRecalculating(true);
    try {
      const res = await api.post('/api/admin/exams/analysis', {
        exam_id: Number(selectedExamId),
        class_id: Number(selectedClassId)
      });

      if (res.data?.success) {
        setAnalysisData(res.data.data);
        setLastProcessed(res.data.last_processed || new Date().toISOString());
        setEmptyMessage('');
        toast.success('Analisis butir soal & matriks siswa berhasil diperbarui!');
      }
    } catch (err) {
      console.error('Error recalculate:', err);
      toast.error(err.response?.data?.message || 'Gagal memproses analisis butir soal.');
    } finally {
      setIsRecalculating(false);
    }
  };

  const handleResetFilters = () => {
    setFilterTahunAjaran(defaultTahunAjaran);
    setFilterTipeUjian(defaultTipeUjian);
    setFilterTingkat('');
    setSelectedClassId('0');
  };

  const toggleRow = (questionId) => {
    setExpandedRows((prev) => ({
      ...prev,
      [questionId]: !prev[questionId]
    }));
  };

  const toggleAllRows = (expand) => {
    if (!analysisData?.butir_soal) return;
    if (!expand) {
      setExpandedRows({});
      return;
    }
    const allOpen = {};
    analysisData.butir_soal.forEach((item) => {
      allOpen[item.question_id] = true;
    });
    setExpandedRows(allOpen);
  };

  // Filter daftar soal di Tab 1
  const filteredSoal = useMemo(() => {
    const list = analysisData?.butir_soal || [];
    return list.filter((item) => {
      const matchSearch =
        !searchSoal ||
        String(item.nomor_soal).includes(searchSoal) ||
        (item.teks_soal && item.teks_soal.toLowerCase().includes(searchSoal.toLowerCase()));

      if (filterStatus === 'PERTAHANKAN') {
        return matchSearch && item.rekomendasi?.startsWith('Pertahankan');
      }
      if (filterStatus === 'REVISI') {
        return matchSearch && item.rekomendasi?.startsWith('Revisi');
      }
      if (filterStatus === 'BUANG') {
        return matchSearch && item.rekomendasi?.startsWith('Buang');
      }
      if (filterStatus === 'SUKAR') {
        return matchSearch && item.kesukaran?.kategori === 'Sukar';
      }
      return matchSearch;
    });
  }, [analysisData, filterStatus, searchSoal]);

  // Filter daftar siswa di Tab 2 (Matriks Skor & Jawaban)
  const filteredMatriksSiswa = useMemo(() => {
    const list = analysisData?.matriks_siswa || [];
    if (!searchSiswa) return list;
    const q = searchSiswa.toLowerCase();
    return list.filter(
      (s) =>
        (s.nama && s.nama.toLowerCase().includes(q)) ||
        (s.nis && String(s.nis).toLowerCase().includes(q)) ||
        (s.kelas && s.kelas.toLowerCase().includes(q))
    );
  }, [analysisData, searchSiswa]);

  // Helper Badge Warna
  const getKesukaranBadge = (kategori) => {
    if (kategori === 'Sukar') return 'bg-rose-50 text-rose-700 border-rose-200';
    if (kategori === 'Mudah') return 'bg-amber-50 text-amber-700 border-amber-200';
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  };

  const getDayaPembedaBadge = (kategori) => {
    if (kategori === 'Sangat Baik' || kategori === 'Baik') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (kategori === 'Cukup') return 'bg-blue-50 text-blue-700 border-blue-200';
    return 'bg-rose-50 text-rose-700 border-rose-200';
  };

  const getRekomendasiBadge = (rekomendasi) => {
    if (rekomendasi?.startsWith('Pertahankan')) return 'bg-emerald-100 text-emerald-800';
    if (rekomendasi?.startsWith('Revisi')) return 'bg-amber-100 text-amber-800';
    return 'bg-rose-100 text-rose-800';
  };

  const formatDateTime = (dateStr) => {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getNamaKelasTerpilih = () => {
    if (String(selectedClassId) === '0') return 'Semua Kelas Peserta';
    const found = daftarKelas.find((k) => String(k.id) === String(selectedClassId));
    return found ? `Kelas ${found.nama_kelas}` : 'Kelas Terpilih';
  };

  // ==========================================================================
  // EXPORT KE EXCEL (.XLSX) — 9 SHEET LENGKAP DENGAN WARNA, BORDER & RUMUS
  // ==========================================================================
  const handleExportExcel = () => {
    if (!analysisData || !examInfo) {
      toast.error('Data analisis belum tersedia untuk diunduh.');
      return;
    }

    const stat = analysisData.statistik_kelas;
    const soalList = analysisData.butir_soal || [];
    const siswaList = analysisData.matriks_siswa || [];
    const namaKelasLabel = getNamaKelasTerpilih();
    const namaSekolah = (settings?.nama_sekolah || 'SMP YAPI AL-HUSAENI').toUpperCase();

    // Definisi Gaya Sel (xlsx-js-style)
    const thinBorder = {
      top: { style: 'thin', color: { rgb: 'CBD5E1' } },
      bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
      left: { style: 'thin', color: { rgb: 'CBD5E1' } },
      right: { style: 'thin', color: { rgb: 'CBD5E1' } }
    };

    const noteBorder = {
      top: { style: 'thin', color: { rgb: '93C5FD' } },
      bottom: { style: 'thin', color: { rgb: '93C5FD' } },
      left: { style: 'thin', color: { rgb: '93C5FD' } },
      right: { style: 'thin', color: { rgb: '93C5FD' } }
    };

    const styleTitle = {
      font: { bold: true, sz: 13, color: { rgb: '1E3A8A' } },
      alignment: { vertical: 'center', horizontal: 'left' }
    };

    const styleSubTitle = {
      font: { bold: true, sz: 10, color: { rgb: '475569' } },
      alignment: { vertical: 'center', horizontal: 'left' }
    };

    const makeHeaderStyle = (bgHex = '1E3A8A') => ({
      font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: bgHex } },
      border: thinBorder,
      alignment: { vertical: 'center', horizontal: 'center', wrapText: true }
    });

    const makeBodyStyle = (rowIdx, align = 'left', bgOverride = null, fontColor = '1E293B', isBold = false) => ({
      font: { bold: isBold, sz: 10, color: { rgb: fontColor } },
      fill: { fgColor: { rgb: bgOverride || (rowIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF') } },
      border: thinBorder,
      alignment: { vertical: 'center', horizontal: align, wrapText: true }
    });

    // Helper membangun sheet bergaya profesional dengan judul, tabel, & blok rumus di bawah tabel
    const buildStyledTableSheet = (
      titleText,
      headers,
      rows,
      colWidths,
      headerBg = '1E3A8A',
      cellStyler = null,
      formulaNotes = []
    ) => {
      const aoa = [
        [titleText],
        [`${namaSekolah} | Mapel: ${examInfo.nama_mapel || '-'} | Ujian: ${examInfo.jenis_ujian || '-'} | Sampel: ${namaKelasLabel}`],
        [],
        headers,
        ...rows
      ];

      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = colWidths.map((w) => ({ wch: w }));
      const rowHeights = [{ hpt: 22 }, { hpt: 18 }, { hpt: 10 }, { hpt: 28 }];
      const merges = [];
      const maxColIdx = Math.max(headers.length - 1, 1);

      // Merge judul atas agar rapi
      merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: maxColIdx } });
      merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: maxColIdx } });

      if (ws['A1']) ws['A1'].s = styleTitle;
      if (ws['A2']) ws['A2'].s = styleSubTitle;

      // Style Header (Baris indeks 3 / Excel Row 4)
      headers.forEach((_, cIdx) => {
        const ref = XLSX.utils.encode_cell({ r: 3, c: cIdx });
        if (ws[ref]) ws[ref].s = makeHeaderStyle(headerBg);
      });

      // Style Data Rows (Mulai indeks 4 / Excel Row 5)
      rows.forEach((rowArr, rIdx) => {
        rowHeights[rIdx + 4] = { hpt: 22 };
        rowArr.forEach((val, cIdx) => {
          const ref = XLSX.utils.encode_cell({ r: rIdx + 4, c: cIdx });
          if (!ws[ref]) ws[ref] = { v: val ?? '', t: typeof val === 'number' ? 'n' : 's' };
          if (cellStyler) {
            ws[ref].s = cellStyler(rIdx, cIdx, val, rowArr);
          } else {
            const defaultAlign = typeof val === 'number' ? 'center' : 'left';
            ws[ref].s = makeBodyStyle(rIdx, defaultAlign);
          }
        });
      });

      // Tambahkan Blok Rumus, Keterangan Simbol & Kriteria Interpretasi di bawah tabel
      if (formulaNotes && formulaNotes.length > 0) {
        const startNoteRow = rows.length + 6; // Beri jeda 2 baris kosong setelah tabel
        rowHeights[startNoteRow - 2] = { hpt: 12 };
        rowHeights[startNoteRow - 1] = { hpt: 12 };

        // Header Blok Keterangan Rumus
        const headerNoteRef = XLSX.utils.encode_cell({ r: startNoteRow, c: 0 });
        ws[headerNoteRef] = {
          v: 'RUMUS PERHITUNGAN, KETERANGAN SIMBOL & KRITERIA INTERPRETASI (PANDUAN GURU)',
          t: 's',
          s: {
            font: { bold: true, sz: 10, color: { rgb: '1E3A8A' } },
            fill: { fgColor: { rgb: 'DBEAFE' } },
            border: noteBorder,
            alignment: { vertical: 'center', horizontal: 'left' }
          }
        };
        for (let c = 1; c <= maxColIdx; c++) {
          const rFill = XLSX.utils.encode_cell({ r: startNoteRow, c });
          ws[rFill] = {
            v: '',
            t: 's',
            s: { fill: { fgColor: { rgb: 'DBEAFE' } }, border: noteBorder }
          };
        }
        merges.push({ s: { r: startNoteRow, c: 0 }, e: { r: startNoteRow, c: maxColIdx } });
        rowHeights[startNoteRow] = { hpt: 24 };

        // Hitung pembagian kolom label vs detail agar teks penjelasan lebar & terbaca utuh
        const labelEndCol = headers.length <= 2 ? 0 : headers.length <= 6 ? 1 : 2;
        const detailStartCol = Math.min(labelEndCol + 1, maxColIdx);

        formulaNotes.forEach(([labelText, detailText], nIdx) => {
          const curRow = startNoteRow + 1 + nIdx;
          const lineCount = Math.max(1, Math.ceil(String(detailText).length / 85));
          rowHeights[curRow] = { hpt: Math.max(24, lineCount * 15 + 6) };

          // Sel Label Komponen
          for (let c = 0; c <= labelEndCol; c++) {
            const cRef = XLSX.utils.encode_cell({ r: curRow, c });
            ws[cRef] = {
              v: c === 0 ? labelText : '',
              t: 's',
              s: {
                font: { bold: true, sz: 9.5, color: { rgb: '0F172A' } },
                fill: { fgColor: { rgb: 'EFF6FF' } },
                border: noteBorder,
                alignment: { vertical: 'center', horizontal: 'left', wrapText: true }
              }
            };
          }
          if (labelEndCol > 0) {
            merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: labelEndCol } });
          }

          // Sel Isi Rumus & Keterangan
          for (let c = detailStartCol; c <= maxColIdx; c++) {
            const cRef = XLSX.utils.encode_cell({ r: curRow, c });
            ws[cRef] = {
              v: c === detailStartCol ? detailText : '',
              t: 's',
              s: {
                font: { bold: false, sz: 9.5, color: { rgb: '1E293B' } },
                fill: { fgColor: { rgb: 'F8FAFC' } },
                border: noteBorder,
                alignment: { vertical: 'center', horizontal: 'left', wrapText: true }
              }
            };
          }
          if (maxColIdx > detailStartCol) {
            merges.push({ s: { r: curRow, c: detailStartCol }, e: { r: curRow, c: maxColIdx } });
          }
        });

        // Perbarui !ref sheet agar mencakup baris keterangan rumus baru
        const lastRowTotal = startNoteRow + formulaNotes.length;
        ws['!ref'] = XLSX.utils.encode_range({
          s: { r: 0, c: 0 },
          e: { r: lastRowTotal, c: maxColIdx }
        });
      }

      ws['!rows'] = rowHeights;
      ws['!merges'] = merges;
      return ws;
    };

    const wb = XLSX.utils.book_new();

    // ------------------------------------------------------------------------
    // SHEET 1: RINGKASAN STATISTIK UJIAN & KKM
    // ------------------------------------------------------------------------
    const ringkasanRows = [
      ['Mata Pelajaran', examInfo.nama_mapel || '-'],
      ['Jenis Ujian', examInfo.jenis_ujian || '-'],
      ['Guru Pengampu', examInfo.nama_guru || '-'],
      ['Tahun Ajaran / Semester', `${examInfo.tahun_ajaran || '-'} (${examInfo.semester || '-'})`],
      ['Kelompok Sampel Analisis', namaKelasLabel],
      ['Waktu Perhitungan', formatDateTime(lastProcessed)],
      ['Jumlah Peserta (N)', `${stat.total_siswa} Siswa (Kelompok Atas/Bawah 27% = ${stat.jumlah_kelompok_27} Siswa)`],
      ['KKM Mata Pelajaran', stat.kkm ?? 75],
      ['Ketuntasan Belajar (>= KKM)', `${stat.jumlah_tuntas_kkm ?? 0} Siswa (${stat.persentase_tuntas_kkm ?? 0}%)`],
      ['Rata-Rata Nilai Kelas (Mean)', stat.rata_rata_nilai],
      ['Nilai Tertinggi / Terendah', `${stat.nilai_tertinggi ?? '-'} / ${stat.nilai_terendah ?? '-'}`],
      ['Varians Total (S²t) & Standar Deviasi (SD)', `Varians: ${stat.varians_total ?? '-'} | SD: ${stat.standar_deviasi}`],
      ['Koefisien Reliabilitas (KR-20)', `${stat.reliabilitas_ujian?.kr_20} — ${stat.reliabilitas_ujian?.kategori}`],
      ['Komposisi Tipe Soal', `Total: ${stat.ringkasan_kualitas?.total_soal} (PG: ${stat.ringkasan_kualitas?.jumlah_pg ?? 0}, BS: ${stat.ringkasan_kualitas?.jumlah_bs ?? 0}, MJ: ${stat.ringkasan_kualitas?.jumlah_mj ?? 0})`],
      ['Validitas Butir (r_pbi >= 0.30)', `Valid: ${stat.ringkasan_kualitas?.valid} Soal | Tidak Valid: ${stat.ringkasan_kualitas?.tidak_valid} Soal`],
      ['Sebaran Tingkat Kesukaran (P)', `Sukar: ${stat.ringkasan_kualitas?.sukar} | Sedang: ${stat.ringkasan_kualitas?.sedang} | Mudah: ${stat.ringkasan_kualitas?.mudah}`],
      ['Rekomendasi Tindak Lanjut', `Pertahankan: ${stat.ringkasan_kualitas?.pertahankan ?? 0} | Revisi: ${stat.ringkasan_kualitas?.revisi ?? 0} | Buang/Ganti: ${stat.ringkasan_kualitas?.buang ?? 0}`]
    ];

    const ws1 = buildStyledTableSheet(
      'RINGKASAN STATISTIK UJIAN & RELIABILITAS TES',
      ['PARAMETER EVALUASI', 'HASIL / KETERANGAN'],
      ringkasanRows,
      [38, 65],
      '1E3A8A',
      (rIdx, cIdx) => makeBodyStyle(rIdx, 'left', null, cIdx === 0 ? '0F172A' : '1E293B', cIdx === 0),
      [
        ['Rata-Rata (Mean / Mt)', 'Rumus: Mt = ΣXi / N | Keterangan: ΣXi = jumlah nilai seluruh peserta ujian, N = jumlah peserta yang menyelesaikan ujian.'],
        ['Standar Deviasi (SD / St)', 'Rumus: St = √[ Σ(Xi - Mt)² / N ] | Mengukur tingkat keragaman/sebaran nilai siswa dari nilai rata-rata kelas.'],
        ['Kelompok Atas & Bawah (27%)', 'Rumus: nA = nB = 27% × N | Peserta diurutkan dari nilai tertinggi ke terendah, lalu diambil 27% teratas dan 27% terbawah untuk menghitung Daya Pembeda.'],
        ['Reliabilitas Tes (KR-20)', 'Rumus: r11 = [k / (k - 1)] × [1 - (Σ(p × q) / S²t)] | Mengukur konsistensi hasil pengukuran tes. Nilai ≥ 0,60 menunjukkan instrumen soal reliabel/konsisten.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws1, 'Ringkasan_Statistik');

    // ------------------------------------------------------------------------
    // SHEET 2: MATRIKS SKOR & JAWABAN PER SISWA (1 = BENAR HIJAU, 0 = SALAH MERAH)
    // ------------------------------------------------------------------------
    const nomorSoalHeaders = soalList.map((q) => `S${q.nomor_soal}`);
    const matriksHeaders = [
      'No',
      'NIS',
      'Nama Siswa',
      'Kelas',
      ...nomorSoalHeaders,
      'Benar',
      'Salah',
      'Skor PG',
      'Skor BS',
      'Skor MJ',
      'Nilai Ujian',
      'Status KKM'
    ];

    const matriksRows = siswaList.map((s, idx) => [
      idx + 1,
      s.nis,
      s.nama,
      s.kelas,
      ...(s.jawaban_status || []),
      s.jumlah_benar,
      s.jumlah_salah,
      s.skor_pg,
      s.skor_bs,
      s.skor_mj,
      s.nilai_akhir,
      s.tuntas ? 'TUNTAS' : 'REMEDIAL'
    ]);

    const totalSoalCount = soalList.length;
    const matriksWidths = [
      5,
      14,
      30,
      11,
      ...Array(totalSoalCount).fill(4.5),
      8,
      8,
      10,
      10,
      10,
      12,
      12
    ];

    const ws2 = buildStyledTableSheet(
      'MATRIKS SKOR & JAWABAN TIAP BUTIR SOAL PER SISWA (1 = BENAR, 0 = SALAH)',
      matriksHeaders,
      matriksRows,
      matriksWidths,
      '0F766E',
      (rIdx, cIdx, val) => {
        if (cIdx >= 4 && cIdx < 4 + totalSoalCount) {
          return val === 1
            ? makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true)
            : makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        if (cIdx === matriksHeaders.length - 1) {
          return val === 'TUNTAS'
            ? makeBodyStyle(rIdx, 'center', 'D1FAE5', '065F46', true)
            : makeBodyStyle(rIdx, 'center', 'FFE4E6', '9F1239', true);
        }
        if (cIdx === matriksHeaders.length - 2) {
          return makeBodyStyle(rIdx, 'center', null, '0F172A', true);
        }
        const align = cIdx === 2 ? 'left' : 'center';
        return makeBodyStyle(rIdx, align);
      },
      [
        ['Kode Jawaban (S1..Sn)', 'Angka 1 (Hijau) = Siswa menjawab benar penuh pada butir soal tersebut | Angka 0 (Merah) = Siswa menjawab salah atau tidak menjawab.'],
        ['Perhitungan Nilai Ujian', 'Rumus: Nilai Ujian = Skor PG + Skor BS + Skor MJ (akumulasi bobot skor dari seluruh tipe soal yang dijawab benar oleh siswa).'],
        ['Ketuntasan KKM', `Kriteria: Status TUNTAS jika Nilai Ujian ≥ KKM (${stat.kkm ?? 75}), dan REMEDIAL jika Nilai Ujian < KKM.`]
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws2, 'Matriks_Jawaban_Siswa');

    // ------------------------------------------------------------------------
    // SHEET 3: ANALISIS KESELURUHAN BUTIR SOAL
    // ------------------------------------------------------------------------
    const allHeaders = [
      'No',
      'Tipe',
      'Ringkasan Butir Soal',
      'Kunci',
      'Benar',
      'Salah',
      'Indeks P',
      'Kategori Kesukaran',
      'Indeks D',
      'Kategori Daya Pembeda',
      'Validitas (r_pbi)',
      'Status Validitas',
      'Sebaran Pengecoh',
      'Rekomendasi Tindak Lanjut'
    ];

    const allRows = soalList.map((item) => {
      const sebaran =
        item.opsi_analisis && item.opsi_analisis.length > 0
          ? item.opsi_analisis
              .map((o) => `${o.kode}${o.is_correct ? '*' : ''}: ${o.total_pilih} (${o.persentase}%)`)
              .join(' | ')
          : 'Pasangan Menjodohkan';
      return [
        item.nomor_soal,
        item.tipe_soal,
        item.teks_soal,
        item.kunci_jawaban,
        item.jumlah_benar,
        item.jumlah_salah,
        item.kesukaran?.indeks,
        item.kesukaran?.kategori,
        item.daya_pembeda?.indeks,
        item.daya_pembeda?.kategori,
        item.validitas?.r_pbi,
        item.validitas?.status,
        sebaran,
        item.rekomendasi
      ];
    });

    const ws3 = buildStyledTableSheet(
      'ANALISIS KESELURUHAN BUTIR SOAL',
      allHeaders,
      allRows,
      [6, 7, 44, 10, 8, 8, 10, 17, 10, 19, 14, 15, 38, 24],
      '1D4ED8',
      (rIdx, cIdx, val) => {
        if (cIdx === allHeaders.length - 1) {
          const str = String(val || '');
          if (str.startsWith('Pertahankan')) return makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true);
          if (str.startsWith('Revisi')) return makeBodyStyle(rIdx, 'center', 'FEF3C7', '92400E', true);
          return makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        const align = cIdx === 2 || cIdx === 12 ? 'left' : 'center';
        return makeBodyStyle(rIdx, align);
      },
      [
        ['1. Tingkat Kesukaran (P)', 'Rumus: P = B / N (untuk MJ: P = ΣSi / (N × Bobot)) | Kriteria: < 0,30 = Sukar | 0,30 – 0,70 = Sedang (Ideal) | > 0,70 = Mudah.'],
        ['2. Daya Pembeda (D)', 'Rumus: D = PA - PB = (BA / nA) - (BB / nB) | Kriteria: ≥ 0,40 = Sangat Baik | 0,30–0,39 = Baik | 0,20–0,29 = Cukup | 0,01–0,19 = Jelek | ≤ 0 = Revisi Total.'],
        ['3. Validitas Butir (r_pbi)', 'Rumus: r_pbi = [(Mp - Mt) / St] × √(p / q) | Kriteria: r_pbi ≥ 0,30 = Valid (sejalan dengan skor total) | r_pbi < 0,30 = Tidak Valid.'],
        ['4. Aturan Tindak Lanjut', 'Pertahankan (Bank Soal): D ≥ 0,20 dan r_pbi ≥ 0,30 | Buang / Ganti Soal: D ≤ 0 atau r_pbi < 0,15 | Revisi Soal / Pengecoh: di luar kedua kriteria tersebut.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws3, 'Analisis_Keseluruhan');

    // ------------------------------------------------------------------------
    // SHEET 4: ANALISIS PER TIPE SOAL (PG, BENAR/SALAH, MENJODOHKAN)
    // ------------------------------------------------------------------------
    const tipeGroups = [
      { kode: 'PG', label: 'PILIHAN GANDA (PG)' },
      { kode: 'BS', label: 'BENAR / SALAH (BS)' },
      { kode: 'MJ', label: 'MENJODOHKAN (MJ)' }
    ];

    const groupedRows = [];
    tipeGroups.forEach((grp) => {
      const items = soalList.filter((s) => s.tipe_soal === grp.kode);
      if (items.length > 0) {
        items.forEach((item) => {
          groupedRows.push([
            grp.label,
            item.nomor_soal,
            item.teks_soal,
            item.kunci_jawaban,
            item.bobot,
            item.jumlah_benar,
            item.jumlah_salah,
            item.kesukaran?.indeks,
            item.daya_pembeda?.indeks,
            item.validitas?.r_pbi,
            item.rekomendasi
          ]);
        });
      }
    });

    const ws4 = buildStyledTableSheet(
      'ANALISIS BUTIR SOAL BERDASARKAN TIPE SOAL (PG, BS, MENJODOHKAN)',
      ['Kelompok Tipe Soal', 'No Soal', 'Ringkasan Soal', 'Kunci', 'Bobot', 'Benar', 'Salah', 'Indeks P', 'Indeks D', 'Validitas', 'Rekomendasi'],
      groupedRows.length > 0 ? groupedRows : [['-', '-', 'Tidak ada data soal', '-', '-', '-', '-', '-', '-', '-', '-']],
      [24, 9, 44, 12, 8, 8, 8, 10, 10, 11, 24],
      '4338CA',
      (rIdx, cIdx) => makeBodyStyle(rIdx, cIdx === 0 || cIdx === 2 ? 'left' : 'center', null, '1E293B', cIdx === 0),
      [
        ['Pilihan Ganda (PG) & Benar/Salah (BS)', 'Penskoran dikotomi (Benar = bobot penuh, Salah = 0). Indeks P = B / N, Daya Pembeda D = PA - PB, dan Validitas menggunakan korelasi Point-Biserial (r_pbi).'],
        ['Menjodohkan (MJ)', 'Mendukung penskoran parsial per pasangan benar. Indeks P dihitung dari rasio total skor diperoleh terhadap skor maksimal: P = ΣSi / (N × Bobot).']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws4, 'Analisis_PG_BS_MJ');

    // ------------------------------------------------------------------------
    // SHEET 5: TINGKAT KESUKARAN (P)
    // ------------------------------------------------------------------------
    const kesukaranRows = soalList.map((item) => [
      item.nomor_soal,
      item.tipe_soal,
      item.teks_soal,
      stat.total_siswa,
      item.jumlah_benar,
      item.jumlah_salah,
      item.kesukaran?.indeks,
      item.kesukaran?.kategori,
      item.kesukaran?.kategori === 'Sukar'
        ? 'Terlalu sukar (< 0.30) — Cek kejelasan soal/materi'
        : item.kesukaran?.kategori === 'Mudah'
        ? 'Terlalu mudah (> 0.70) — Kurang menantang'
        : 'Proporsional (0.30 - 0.70) — Ideal'
    ]);

    const ws5 = buildStyledTableSheet(
      'ANALISIS TINGKAT KESUKARAN BUTIR SOAL (INDEKS P)',
      ['No', 'Tipe', 'Ringkasan Soal', 'Jml Peserta', 'Jml Benar', 'Jml Salah', 'Indeks P', 'Kategori', 'Interpretasi'],
      kesukaranRows,
      [6, 7, 42, 12, 11, 11, 11, 14, 42],
      '0369A1',
      (rIdx, cIdx, val) => {
        if (cIdx === 7) {
          if (val === 'Sukar') return makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
          if (val === 'Mudah') return makeBodyStyle(rIdx, 'center', 'FEF3C7', '92400E', true);
          return makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true);
        }
        return makeBodyStyle(rIdx, cIdx === 2 || cIdx === 8 ? 'left' : 'center');
      },
      [
        ['Rumus Tingkat Kesukaran (P)', 'Untuk soal PG & BS: P = B / N | Untuk soal Menjodohkan (skor parsial): P = ΣSi / (N × Bobot).'],
        ['Keterangan Simbol', 'P = Indeks tingkat kesukaran (rentang 0,00 s.d. 1,00) | B = Jumlah siswa menjawab benar | N = Jumlah total peserta ujian | ΣSi = Total skor yang diperoleh seluruh siswa.'],
        ['Kriteria Interpretasi', 'P < 0,30 : Sukar (terlalu sulit bagi siswa) | 0,30 ≤ P ≤ 0,70 : Sedang (proporsional/ideal) | P > 0,70 : Mudah (hampir semua siswa menjawab benar).']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws5, 'Tingkat_Kesukaran');

    // ------------------------------------------------------------------------
    // SHEET 6: DAYA PEMBEDA (D)
    // ------------------------------------------------------------------------
    const dayaPembedaRows = soalList.map((item) => {
      const kelN = stat.jumlah_kelompok_27 || 1;
      const pa = Number(((item.benar_atas ?? 0) / kelN).toFixed(2));
      const pb = Number(((item.benar_bawah ?? 0) / kelN).toFixed(2));
      return [
        item.nomor_soal,
        item.tipe_soal,
        item.teks_soal,
        kelN,
        item.benar_atas ?? 0,
        pa,
        item.benar_bawah ?? 0,
        pb,
        item.daya_pembeda?.indeks,
        item.daya_pembeda?.kategori
      ];
    });

    const ws6 = buildStyledTableSheet(
      'ANALISIS DAYA PEMBEDA SOAL — KELOMPOK ATAS (27%) VS KELOMPOK BAWAH (27%)',
      ['No', 'Tipe', 'Ringkasan Soal', 'N Kel. 27%', 'Benar Atas', 'Prop. Atas (PA)', 'Benar Bawah', 'Prop. Bawah (PB)', 'Indeks D (PA-PB)', 'Kategori Daya Pembeda'],
      dayaPembedaRows,
      [6, 7, 40, 11, 11, 14, 12, 15, 16, 20],
      '047857',
      (rIdx, cIdx, val) => {
        if (cIdx === 9) {
          if (val === 'Sangat Baik' || val === 'Baik') return makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true);
          if (val === 'Cukup') return makeBodyStyle(rIdx, 'center', 'DBEAFE', '1E40AF', true);
          return makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        return makeBodyStyle(rIdx, cIdx === 2 ? 'left' : 'center');
      },
      [
        ['Rumus Daya Pembeda (D)', 'D = PA - PB = (BA / nA) - (BB / nB), dengan nA = nB = 27% × N (dibulatkan minimal 1 siswa).'],
        ['Keterangan Simbol', 'BA = Jumlah siswa Kelompok Atas (27% nilai tertinggi) yang menjawab benar | BB = Jumlah siswa Kelompok Bawah (27% nilai terendah) yang menjawab benar | PA & PB = Proporsi benar masing-masing kelompok.'],
        ['Kriteria Interpretasi', 'D ≥ 0,40 : Sangat Baik | 0,30 – 0,39 : Baik | 0,20 – 0,29 : Cukup | 0,01 – 0,19 : Jelek | D ≤ 0 : Revisi Total (kelompok bawah lebih banyak benar daripada kelompok atas).']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws6, 'Daya_Pembeda');

    // ------------------------------------------------------------------------
    // SHEET 7: VALIDITAS BUTIR SOAL (POINT-BISERIAL r_pbi)
    // ------------------------------------------------------------------------
    const validitasRows = soalList.map((item) => [
      item.nomor_soal,
      item.tipe_soal,
      item.teks_soal,
      item.validitas?.r_pbi,
      0.30,
      item.validitas?.status,
      item.validitas?.status === 'Valid'
        ? 'Butir soal mampu mengukur kompetensi sesuai skor total tes'
        : 'Korelasi rendah (< 0.30) — Periksa kesesuaian indikator & kunci'
    ]);

    const ws7 = buildStyledTableSheet(
      'ANALISIS VALIDITAS BUTIR SOAL (KORELASI POINT-BISERIAL r_pbi)',
      ['No', 'Tipe', 'Ringkasan Soal', 'Koefisien r_pbi', 'Batas Valid', 'Status Validitas', 'Keterangan'],
      validitasRows,
      [6, 7, 44, 15, 12, 16, 46],
      '6D28D9',
      (rIdx, cIdx, val) => {
        if (cIdx === 5) {
          return val === 'Valid'
            ? makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true)
            : makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        return makeBodyStyle(rIdx, cIdx === 2 || cIdx === 6 ? 'left' : 'center');
      },
      [
        ['Rumus Korelasi Point-Biserial', 'r_pbi = [ (Mp - Mt) / St ] × √(p / q)'],
        ['Keterangan Simbol', `Mp = Rata-rata nilai total siswa yang menjawab benar butir ini | Mt = Rata-rata nilai total seluruh peserta (${stat.rata_rata_nilai}) | St = Standar deviasi total (${stat.standar_deviasi}) | p = Proporsi benar (B/N) | q = 1 - p.`],
        ['Kriteria Validitas', 'r_pbi ≥ 0,30 : Valid (butir soal selaras dengan capaian skor keseluruhan tes) | r_pbi < 0,30 : Tidak Valid (perlu tinjauan kesesuaian materi atau kunci jawaban).']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws7, 'Validitas_Butir');

    // ------------------------------------------------------------------------
    // SHEET 8: RELIABILITAS UJIAN (KR-20)
    // ------------------------------------------------------------------------
    const kr20Rows = soalList.map((item) => [
      item.nomor_soal,
      item.tipe_soal,
      item.jumlah_benar,
      item.jumlah_salah,
      item.proporsi_p ?? item.kesukaran?.indeks,
      item.proporsi_q ?? Number((1 - (item.kesukaran?.indeks || 0)).toFixed(3)),
      item.varians_pq ?? 0
    ]);

    kr20Rows.push(
      ['', '', '', '', '', 'Jumlah Varians Butir (Σ pq)', stat.jumlah_pq ?? '-'],
      ['', '', '', '', '', 'Varians Total Skor Tes (S²t)', stat.varians_total ?? '-'],
      ['', '', '', '', '', 'Koefisien Reliabilitas KR-20', stat.reliabilitas_ujian?.kr_20 ?? 0],
      ['', '', '', '', '', 'Interpretasi Reliabilitas', stat.reliabilitas_ujian?.kategori ?? '-']
    );

    const ws8 = buildStyledTableSheet(
      'PERHITUNGAN RELIABILITAS TES (KUDER-RICHARDSON 20 / KR-20)',
      ['No Soal', 'Tipe', 'Jml Benar', 'Jml Salah', 'Proporsi Benar (p)', 'Proporsi Salah (q = 1-p)', 'Varians Butir (p × q)'],
      kr20Rows,
      [10, 10, 13, 13, 18, 26, 26],
      '1E293B',
      (rIdx, cIdx) => {
        const isSummaryRow = rIdx >= soalList.length;
        if (isSummaryRow) {
          return makeBodyStyle(rIdx, cIdx === 5 ? 'right' : 'center', 'E2E8F0', '0F172A', true);
        }
        return makeBodyStyle(rIdx, 'center');
      },
      [
        ['Rumus Reliabilitas KR-20', 'r11 = [ k / (k - 1) ] × [ 1 - ( Σ(p × q) / S²t ) ]'],
        ['Keterangan Simbol', `k = Jumlah total butir soal (${stat.ringkasan_kualitas?.total_soal}) | p = Proporsi benar (B/N) | q = Proporsi salah (1 - p) | Σ(p × q) = Jumlah varians seluruh butir (${stat.jumlah_pq ?? '-'}) | S²t = Varians total nilai ujian (${stat.varians_total ?? '-'}).`],
        ['Kriteria Konsistensi Tes', '≥ 0,80 : Sangat Tinggi (Konsisten) | 0,60 – 0,79 : Tinggi | 0,40 – 0,59 : Sedang | 0,20 – 0,39 : Rendah | < 0,20 : Sangat Rendah.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws8, 'Reliabilitas_KR20');

    // ------------------------------------------------------------------------
    // SHEET 9: TINDAK LANJUT & EFEKTIVITAS PENGECOH
    // ------------------------------------------------------------------------
    const pengecohRows = soalList.map((item) => {
      const opsiMap = {};
      (item.opsi_analisis || []).forEach((o) => {
        opsiMap[o.kode] = `${o.total_pilih} (${o.persentase}%) [${o.status}]`;
      });
      return [
        item.nomor_soal,
        item.tipe_soal,
        item.kunci_jawaban,
        opsiMap['A'] || '-',
        opsiMap['B'] || '-',
        opsiMap['C'] || '-',
        opsiMap['D'] || '-',
        item.rekomendasi
      ];
    });

    const ws9 = buildStyledTableSheet(
      'REKOMENDASI TINDAK LANJUT & EFEKTIVITAS PENGECOH (DISTRACTOR)',
      ['No', 'Tipe', 'Kunci', 'Opsi A', 'Opsi B', 'Opsi C', 'Opsi D', 'Keputusan Tindak Lanjut'],
      pengecohRows,
      [6, 7, 10, 26, 26, 26, 26, 25],
      'B45309',
      (rIdx, cIdx, val) => {
        if (cIdx === 7) {
          const str = String(val || '');
          if (str.startsWith('Pertahankan')) return makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true);
          if (str.startsWith('Revisi')) return makeBodyStyle(rIdx, 'center', 'FEF3C7', '92400E', true);
          return makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        return makeBodyStyle(rIdx, cIdx <= 2 ? 'center' : 'left');
      },
      [
        ['Rumus Efektivitas Pengecoh', 'Persentase Pemilih Opsi = (Jo / N) × 100% | Jo = Jumlah siswa memilih opsi tersebut, N = Jumlah total peserta ujian.'],
        ['Kriteria Pengecoh (Distractor)', 'Berfungsi: Dipilih minimal ≥ 5% peserta dan lebih banyak dipilih Kelompok Bawah daripada Kelompok Atas | Kurang Berfungsi: Dipilih < 5% peserta (opsi terlalu mencolok salahnya).'],
        ['Keputusan Tindak Lanjut', 'Pertahankan (Bank Soal): D ≥ 0,20 dan r_pbi ≥ 0,30 | Buang / Ganti Soal: D ≤ 0 atau r_pbi < 0,15 | Revisi Soal / Pengecoh: D < 0,20 atau r_pbi < 0,30.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws9, 'Tindak_Lanjut_Pengecoh');

    const safeMapel = (examInfo.nama_mapel || 'Ujian').replace(/[^a-zA-Z0-9]/g, '_');
    const safeKelas = namaKelasLabel.replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `Analisis_Lengkap_${safeMapel}_${safeKelas}.xlsx`);
    toast.success('File Excel analisis lengkap (9 Sheet + Rumus) berhasil diunduh.');
  };

  // ==========================================================================
  // CETAK LAPORAN / EXPORT PDF
  // ==========================================================================
  const handlePrintPDF = () => {
    if (!analysisData) {
      toast.error('Data analisis belum tersedia untuk dicetak.');
      return;
    }
    window.print();
  };

  const stat = analysisData?.statistik_kelas;
  const totalSoalKualitas = stat?.ringkasan_kualitas?.total_soal || 1;
  const pctPertahankan = Math.round(((stat?.ringkasan_kualitas?.pertahankan || 0) / totalSoalKualitas) * 100);
  const pctRevisi = Math.round(((stat?.ringkasan_kualitas?.revisi || 0) / totalSoalKualitas) * 100);
  const pctBuang = Math.max(0, 100 - pctPertahankan - pctRevisi);

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen print:bg-white print:p-0 print:min-h-0">
      {/* ====================================================================
          ATURAN CSS KHUSUS PRINT / EXPORT PDF (BERSIH, UTUH & TIDAK TERPOTONG)
      ==================================================================== */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm 10mm 14mm 10mm;
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-table-analisis {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            font-size: 8.5pt !important;
          }
          .print-table-analisis thead {
            display: table-header-group !important;
          }
          .print-table-analisis th,
          .print-table-analisis td {
            border: 1px solid #cbd5e1 !important;
            padding: 5px 4px !important;
            word-wrap: break-word !important;
            overflow-wrap: break-word !important;
          }
          .print-table-analisis th {
            white-space: normal !important;
            line-height: 1.2 !important;
            font-size: 8pt !important;
            vertical-align: middle !important;
          }
          .print-soal-snippet {
            display: -webkit-box !important;
            -webkit-line-clamp: 3 !important;
            -webkit-box-orient: vertical !important;
            overflow: hidden !important;
            font-size: 8pt !important;
            line-height: 1.25 !important;
          }
        }
      `}</style>

      {/* ====================================================================
          KOP SURAT RESMI (HANYA MUNCUL SAAT PRINT / EXPORT PDF)
      ==================================================================== */}
      <div className="hidden print:block mb-4">
        <div className="flex items-center justify-between border-b-4 border-double border-gray-800 pb-2.5">
          {settings?.logo_sekolah ? (
            <img
              src={`${backendLogoUrl}${settings.logo_sekolah}`}
              alt="Logo"
              className="h-14 w-14 object-contain"
            />
          ) : (
            <div className="w-14" />
          )}
          <div className="text-center flex-1 px-3">
            <h1 className="text-base font-bold uppercase tracking-wide text-gray-900">
              {settings?.nama_sekolah || 'SMP YAPI AL-HUSAENI'}
            </h1>
            <p className="text-[11px] text-gray-700 mt-0.5">
              {settings?.alamat_sekolah || 'Laporan Evaluasi & Analisis Butir Soal Berbasis Komputer (CBT)'}
            </p>
            <h2 className="text-xs font-bold uppercase mt-1.5 underline">
              LAPORAN ANALISIS BUTIR SOAL, VALIDITAS & RELIABILITAS UJIAN
            </h2>
          </div>
          <div className="w-14" />
        </div>

        {examInfo && (
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] mt-3 border border-gray-300 p-2.5 rounded bg-slate-50">
            <div>
              <span className="font-semibold">Mata Pelajaran:</span> {examInfo.nama_mapel || '-'}
            </div>
            <div>
              <span className="font-semibold">Tahun Ajaran:</span> {examInfo.tahun_ajaran || '-'} ({examInfo.semester || '-'})
            </div>
            <div>
              <span className="font-semibold">Jenis Ujian:</span> {examInfo.jenis_ujian || '-'}
            </div>
            <div>
              <span className="font-semibold">Kelompok Kelas:</span> {getNamaKelasTerpilih()}
            </div>
            <div>
              <span className="font-semibold">Guru Pengampu:</span> {examInfo.nama_guru || '-'}
            </div>
            <div>
              <span className="font-semibold">KKM / Ketuntasan:</span> {stat?.kkm ?? 75} ({stat?.persentase_tuntas_kkm ?? 0}% Tuntas)
            </div>
          </div>
        )}
      </div>

      {/* ====================================================================
          HEADER & TOMBOL AKSI (LAYAR WEB — SEJAJAR 1 BARIS RAPI)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-6 print:hidden">
        <div className="flex items-start gap-3 min-w-0">
          {paramExamId && (
            <button
              onClick={() => navigate('/hasil/ujian')}
              className="mt-1 p-2 shrink-0 bg-white border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-100 transition"
              title="Kembali ke Daftar Hasil Ujian"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
              <BarChart3 className="text-blue-600 shrink-0" size={26} />
              <span>Analisis Butir Soal</span>
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
              Evaluasi Tingkat Kesukaran (P), Daya Pembeda (D), Validitas (r_pbi), Matriks Siswa & Reliabilitas (KR-20).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <button
            onClick={() => setShowGuide((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium whitespace-nowrap transition ${
              showGuide
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
            }`}
          >
            <HelpCircle size={16} className="text-amber-600 shrink-0" />
            <span>Panduan & Rumus</span>
          </button>

          <button
            onClick={handleRecalculate}
            disabled={!selectedExamId || isRecalculating || isLoadingAnalysis}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition text-xs sm:text-sm font-medium shadow-sm whitespace-nowrap"
          >
            <RefreshCw size={15} className={`shrink-0 ${isRecalculating ? 'animate-spin' : ''}`} />
            <span>{isRecalculating ? 'Menghitung...' : 'Hitung Ulang'}</span>
          </button>

          <button
            onClick={handleExportExcel}
            disabled={!analysisData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50 transition text-xs sm:text-sm font-medium shadow-sm whitespace-nowrap"
          >
            <FileSpreadsheet size={15} className="shrink-0" />
            <span>Excel (.xlsx)</span>
          </button>

          <button
            onClick={handlePrintPDF}
            disabled={!analysisData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 text-white rounded-xl hover:bg-rose-700 disabled:opacity-50 transition text-xs sm:text-sm font-medium shadow-sm whitespace-nowrap"
          >
            <Printer size={15} className="shrink-0" />
            <span>Cetak PDF</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          PANEL PANDUAN INTERPRETASI & RUMUS ANALISIS BUTIR SOAL UNTUK GURU
      ==================================================================== */}
      {showGuide && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 sm:p-5 mb-6 text-xs text-gray-700 shadow-sm print:hidden">
          <div className="flex items-center justify-between mb-3.5 pb-2.5 border-b border-amber-200">
            <div>
              <h3 className="font-bold text-sm text-amber-950 flex items-center gap-2">
                <HelpCircle size={18} className="text-amber-600 shrink-0" />
                Panduan Rumus, Keterangan Simbol & Interpretasi Analisis Butir Soal untuk Guru
              </h3>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Gunakan acuan formula psikometri berikut untuk membaca asal angka perhitungan dan menentukan tindak lanjut perbaikan soal.
              </p>
            </div>
            <button
              onClick={() => setShowGuide(false)}
              className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg shrink-0"
              title="Tutup Panduan"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {/* 1. Tingkat Kesukaran */}
            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-blue-800 text-xs mb-1.5">1. Tingkat Kesukaran (P)</div>
                <div className="bg-blue-50/80 border border-blue-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-blue-950 mb-2">
                  <div>PG & BS: <b>P = B / N</b></div>
                  <div>Menjodohkan: <b>P = ΣSi / (N × Bobot)</b></div>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> <b>B</b> = jml siswa benar, <b>N</b> = total peserta ujian, <b>ΣSi</b> = total skor diperoleh siswa.
                </p>
              </div>
              <ul className="pt-2 border-t border-gray-100 space-y-0.5 text-[11px] text-gray-700">
                <li>• <b>&lt; 0,30 (Sukar):</b> Terlalu sulit, cek kejelasan soal.</li>
                <li>• <b>0,30 – 0,70 (Sedang):</b> Proporsi soal ideal.</li>
                <li>• <b>&gt; 0,70 (Mudah):</b> Mayoritas siswa menjawab benar.</li>
              </ul>
            </div>

            {/* 2. Daya Pembeda */}
            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-emerald-800 text-xs mb-1.5">2. Daya Pembeda (D)</div>
                <div className="bg-emerald-50/80 border border-emerald-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-emerald-950 mb-2">
                  <div><b>D = PA - PB = (BA / nA) - (BB / nB)</b></div>
                  <div className="text-[10px] text-emerald-800">nA = nB = 27% × N (Kelompok Atas & Bawah)</div>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> <b>BA</b> = benar kelompok atas (27% nilai tertinggi), <b>BB</b> = benar kelompok bawah (27% terendah).
                </p>
              </div>
              <ul className="pt-2 border-t border-gray-100 space-y-0.5 text-[11px] text-gray-700">
                <li>• <b>≥ 0,40:</b> Sangat Baik | <b>0,30 – 0,39:</b> Baik</li>
                <li>• <b>0,20 – 0,29:</b> Cukup (dapat dipakai/revisi ringan)</li>
                <li>• <b>0,01 – 0,19:</b> Jelek | <b>≤ 0:</b> Revisi Total</li>
              </ul>
            </div>

            {/* 3. Validitas Butir */}
            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-purple-800 text-xs mb-1.5">3. Validitas Butir (Point-Biserial)</div>
                <div className="bg-purple-50/80 border border-purple-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-purple-950 mb-2">
                  <b>r_pbi = [ (Mp - Mt) / St ] × √(p / q)</b>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> <b>Mp</b> = rata-rata nilai siswa yang benar pada soal ini, <b>Mt</b> = rata-rata nilai kelas, <b>St</b> = standar deviasi total, <b>p</b> = B/N, <b>q</b> = 1 - p.
                </p>
              </div>
              <ul className="pt-2 border-t border-gray-100 space-y-0.5 text-[11px] text-gray-700">
                <li>• <b>r_pbi ≥ 0,30 (Valid):</b> Butir sejalan dengan skor total tes.</li>
                <li>• <b>r_pbi &lt; 0,30 (Tidak Valid):</b> Korelasi rendah, cek kunci/materi.</li>
              </ul>
            </div>

            {/* 4. Reliabilitas KR-20 */}
            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-slate-800 text-xs mb-1.5">4. Reliabilitas Tes (KR-20)</div>
                <div className="bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-900 mb-2">
                  <b>r11 = [ k / (k - 1) ] × [ 1 - ( Σ(p × q) / S²t ) ]</b>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> <b>k</b> = jumlah total soal, <b>p × q</b> = varians tiap butir soal, <b>S²t</b> = varians total skor ujian seluruh peserta.
                </p>
              </div>
              <ul className="pt-2 border-t border-gray-100 space-y-0.5 text-[11px] text-gray-700">
                <li>• <b>≥ 0,80:</b> Sangat Tinggi | <b>0,60 – 0,79:</b> Tinggi</li>
                <li>• <b>0,40 – 0,59:</b> Sedang | <b>&lt; 0,40:</b> Rendah</li>
              </ul>
            </div>

            {/* 5. Efektivitas Pengecoh */}
            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-teal-800 text-xs mb-1.5">5. Efektivitas Pengecoh (Distractor)</div>
                <div className="bg-teal-50/80 border border-teal-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-teal-950 mb-2">
                  <b>Persentase Opsi = ( Jo / N ) × 100%</b>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> <b>Jo</b> = jumlah peserta yang memilih opsi jawaban tersebut (A/B/C/D), <b>N</b> = total peserta.
                </p>
              </div>
              <ul className="pt-2 border-t border-gray-100 space-y-0.5 text-[11px] text-gray-700">
                <li>• <b>Berfungsi:</b> Dipilih <b>≥ 5%</b> siswa &amp; pemilih Kelompok Bawah &gt; Atas.</li>
                <li>• <b>Kurang Berfungsi:</b> Dipilih <b>&lt; 5%</b> siswa (terlalu mudah ditebak).</li>
              </ul>
            </div>

            {/* 6. Keputusan Tindak Lanjut */}
            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-rose-800 text-xs mb-1.5">6. Aturan Keputusan Tindak Lanjut</div>
                <p className="text-[11px] text-gray-600 leading-relaxed mb-2">
                  Sistem menggabungkan hasil <b>Daya Pembeda (D)</b> dan <b>Validitas (r_pbi)</b> untuk memberikan rekomendasi otomatis:
                </p>
              </div>
              <ul className="pt-2 border-t border-gray-100 space-y-1 text-[11px] text-gray-700">
                <li>• <b className="text-emerald-700">Pertahankan (Bank Soal):</b> Jika <b>D ≥ 0,20</b> dan <b>r_pbi ≥ 0,30</b>.</li>
                <li>• <b className="text-amber-700">Revisi Soal / Pengecoh:</b> Jika <b>r_pbi &lt; 0,30</b> atau <b>D &lt; 0,20</b> (namun D &gt; 0 dan r_pbi ≥ 0,15).</li>
                <li>• <b className="text-rose-700">Buang / Ganti Soal:</b> Jika <b>D ≤ 0</b> atau <b>r_pbi &lt; 0,15</b>.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          FILTER BERTINGKAT (TAHUN AJARAN -> TIPE UJIAN -> TINGKAT -> MAPEL -> KELAS)
      ==================================================================== */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-100 shadow-sm mb-6 print:hidden">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold text-gray-600 uppercase tracking-wider flex items-center gap-1.5">
            <Filter size={14} className="text-blue-600" />
            Filter Jadwal & Sampel Analisis
          </span>
          <button
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 transition"
            title="Kembalikan ke Tahun Ajaran & Tipe Ujian Aktif"
          >
            <RotateCcw size={13} /> Reset ke Pengaturan Aktif
          </button>
        </div>

        {/* Baris Filter 1: Tahun Ajaran, Tipe Ujian, Tingkat Kelas */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
          <div>
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">Tahun Ajaran</label>
            <select
              value={filterTahunAjaran}
              onChange={(e) => setFilterTahunAjaran(e.target.value)}
              disabled={isLoadingExams}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-gray-800 focus:ring-2 focus:ring-blue-500 outline-none bg-slate-50"
            >
              <option value="">Semua Tahun Ajaran</option>
              {uniqueTahunAjaran.map((ta) => (
                <option key={ta} value={ta}>
                  {ta}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">Tipe / Jenis Ujian</label>
            <select
              value={filterTipeUjian}
              onChange={(e) => setFilterTipeUjian(e.target.value)}
              disabled={isLoadingExams}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-gray-800 focus:ring-2 focus:ring-blue-500 outline-none bg-slate-50"
            >
              <option value="">Semua Tipe Ujian</option>
              {uniqueTipeUjian.map((tipe) => (
                <option key={tipe} value={tipe}>
                  {tipe}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">Tingkat Kelas</label>
            <select
              value={filterTingkat}
              onChange={(e) => setFilterTingkat(e.target.value)}
              disabled={isLoadingExams}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-gray-800 focus:ring-2 focus:ring-blue-500 outline-none bg-slate-50"
            >
              <option value="">Semua Tingkat (7, 8, 9)</option>
              <option value="7">Kelas 7</option>
              <option value="8">Kelas 8</option>
              <option value="9">Kelas 9</option>
            </select>
          </div>
        </div>

        {/* Baris Filter 2: Mata Pelajaran / Jadwal Ujian & Sampel Kelas */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-gray-100">
          <div className="md:col-span-7">
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">
              Mata Pelajaran / Jadwal Ujian ({filteredExamOptions.length} tersedia)
            </label>
            <select
              value={selectedExamId}
              onChange={(e) => {
                setSelectedExamId(e.target.value);
                setSelectedClassId('0');
              }}
              disabled={isLoadingExams || filteredExamOptions.length === 0}
              className="w-full border border-blue-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-gray-800 focus:ring-2 focus:ring-blue-500 outline-none bg-blue-50/40"
            >
              {isLoadingExams ? (
                <option value="">Memuat daftar ujian...</option>
              ) : filteredExamOptions.length === 0 ? (
                <option value="">Tidak ada ujian pada filter ini</option>
              ) : (
                filteredExamOptions.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.judul} — {ex.guru || 'Guru'} ({ex.selesai || 0}/{ex.total_peserta || 0} Selesai)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-gray-500 mb-1">
              Sampel Rombel / Kelas Analisis
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              disabled={!selectedExamId || isLoadingAnalysis}
              className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-gray-800 focus:ring-2 focus:ring-blue-500 outline-none bg-slate-50"
            >
              <option value="0">Semua Kelas Peserta (Direkomendasikan untuk Validitas)</option>
              {daftarKelas.map((kls) => (
                <option key={kls.id} value={kls.id}>
                  Kelas {kls.nama_kelas} ({kls.jumlah_selesai || 0} Siswa Selesai)
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* ====================================================================
          KONDISI LOADING / KOSONG
      ==================================================================== */}
      {isLoadingAnalysis ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 flex flex-col items-center justify-center text-blue-600">
          <Loader2 className="animate-spin mb-3" size={38} />
          <p className="text-sm font-medium text-gray-600">Menghitung statistik butir soal, matriks siswa & reliabilitas...</p>
        </div>
      ) : !analysisData ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center flex flex-col items-center">
          <AlertCircle className="text-amber-500 mb-3" size={40} />
          <h3 className="text-lg font-bold text-gray-800">Data Analisis Belum Tersedia</h3>
          <p className="text-sm text-gray-500 max-w-md mt-1">
            {emptyMessage || 'Pilih ujian yang sudah memiliki siswa berstatus Selesai untuk melihat analisis butir soal.'}
          </p>
        </div>
      ) : (
        <>
          {/* ================================================================
              5 KARTU RINGKASAN STATISTIK UJIAN & KKM
          ================================================================ */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6 print:grid-cols-5 print:gap-2 print:mb-3">
            {/* Card 1: Total Sampel */}
            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm print:border-gray-300 print:p-2 print:rounded">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold text-gray-500 uppercase">Sampel Peserta (N)</span>
                <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg print:hidden">
                  <Users size={16} />
                </div>
              </div>
              <div className="text-xl font-bold text-gray-800 print:text-sm">{stat.total_siswa} Siswa</div>
              <p className="text-[11px] text-gray-500 mt-1 print:text-[9px]">
                Kel. Atas/Bawah (27%): <b>{stat.jumlah_kelompok_27}</b>
              </p>
            </div>

            {/* Card 2: Ketuntasan KKM */}
            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm print:border-gray-300 print:p-2 print:rounded">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold text-gray-500 uppercase">Ketuntasan (KKM {stat.kkm ?? 75})</span>
                <div className="p-1.5 bg-teal-50 text-teal-600 rounded-lg print:hidden">
                  <Target size={16} />
                </div>
              </div>
              <div className="text-xl font-bold text-teal-700 print:text-sm">{stat.persentase_tuntas_kkm ?? 0}%</div>
              <p className="text-[11px] text-gray-500 mt-1 print:text-[9px]">
                <b>{stat.jumlah_tuntas_kkm ?? 0}</b> dari {stat.total_siswa} siswa tuntas
              </p>
            </div>

            {/* Card 3: Rata-rata Kelas */}
            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm print:border-gray-300 print:p-2 print:rounded">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold text-gray-500 uppercase">Rata-Rata (Mean)</span>
                <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg print:hidden">
                  <Award size={16} />
                </div>
              </div>
              <div className="text-xl font-bold text-gray-800 print:text-sm">{stat.rata_rata_nilai}</div>
              <p className="text-[11px] text-gray-500 mt-1 print:text-[9px]">
                Min: <b>{stat.nilai_terendah ?? '-'}</b> | Max: <b>{stat.nilai_tertinggi ?? '-'}</b>
              </p>
            </div>

            {/* Card 4: Standar Deviasi */}
            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm print:border-gray-300 print:p-2 print:rounded">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold text-gray-500 uppercase">Standar Deviasi</span>
                <div className="p-1.5 bg-amber-50 text-amber-600 rounded-lg print:hidden">
                  <Activity size={16} />
                </div>
              </div>
              <div className="text-xl font-bold text-gray-800 print:text-sm">{stat.standar_deviasi}</div>
              <p className="text-[11px] text-gray-500 mt-1 print:text-[9px]">Sebaran variasi nilai tes</p>
            </div>

            {/* Card 5: Reliabilitas KR-20 */}
            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm print:border-gray-300 print:p-2 print:rounded">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold text-gray-500 uppercase">Reliabilitas (KR-20)</span>
                <div className="p-1.5 bg-purple-50 text-purple-600 rounded-lg print:hidden">
                  <ShieldCheck size={16} />
                </div>
              </div>
              <div className="text-xl font-bold text-gray-800 print:text-sm">{stat.reliabilitas_ujian?.kr_20}</div>
              <p className="text-[11px] font-semibold text-purple-700 mt-1 truncate print:text-[9px]">
                {stat.reliabilitas_ujian?.kategori}
              </p>
            </div>
          </div>

          {/* ================================================================
              TAB SWITCHER UTAMA: ANALISIS BUTIR SOAL VS MATRIKS JAWABAN SISWA
          ================================================================ */}
          <div className="flex flex-wrap items-center gap-2 mb-4 print:hidden">
            <button
              onClick={() => setActiveTab('butir')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition shadow-sm ${
                activeTab === 'butir'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              <ListChecks size={17} />
              <span>Analisis Butir Soal & Pengecoh ({stat.ringkasan_kualitas?.total_soal})</span>
            </button>

            <button
              onClick={() => setActiveTab('matriks')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition shadow-sm ${
                activeTab === 'matriks'
                  ? 'bg-teal-600 text-white'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              <Table2 size={17} />
              <span>Matriks Skor & Jawaban Siswa ({stat.total_siswa} Peserta)</span>
            </button>
          </div>

          {/* ================================================================
              KONTEN TAB 1: ANALISIS BUTIR SOAL & PENGECOH (JUGA TAMPIL SAAT PRINT)
          ================================================================ */}
          <div className={activeTab === 'butir' ? 'block' : 'hidden print:block'}>
            {/* Visualisasi Kualitas & Filter Tabel Soal */}
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-100 shadow-sm mb-4 space-y-4 print:border-gray-300 print:p-2.5 print:mb-3 print:rounded">
              <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                <div className="w-full lg:w-1/2">
                  <div className="flex justify-between text-xs font-semibold mb-1.5 print:text-[10px]">
                    <span className="text-gray-700 flex items-center gap-1.5">
                      <BookOpen size={15} className="text-blue-600 print:hidden" />
                      Kualitas {stat.ringkasan_kualitas?.total_soal} Butir Soal:
                    </span>
                    <span className="text-gray-500">
                      Layak {pctPertahankan}% • Revisi {pctRevisi}% • Ganti {pctBuang}%
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden flex print:h-2">
                    <div style={{ width: `${pctPertahankan}%` }} className="bg-emerald-500" />
                    <div style={{ width: `${pctRevisi}%` }} className="bg-amber-400" />
                    <div style={{ width: `${pctBuang}%` }} className="bg-rose-500" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs print:text-[10px]">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                    Valid: {stat.ringkasan_kualitas?.valid}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-semibold border border-rose-200">
                    Tidak Valid: {stat.ringkasan_kualitas?.tidak_valid}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-gray-700 font-medium">
                    Sukar: {stat.ringkasan_kualitas?.sukar} | Sedang: {stat.ringkasan_kualitas?.sedang} | Mudah: {stat.ringkasan_kualitas?.mudah}
                  </span>
                </div>
              </div>

              {/* Filter Status & Pencarian Soal */}
              <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3 pt-3 border-t border-gray-100 print:hidden">
                <div className="flex flex-wrap bg-gray-100 p-1 rounded-xl text-xs font-medium gap-1">
                  <button
                    onClick={() => setFilterStatus('ALL')}
                    className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'ALL' ? 'bg-white text-blue-600 shadow-sm font-semibold' : 'text-gray-600'}`}
                  >
                    Semua ({stat.ringkasan_kualitas?.total_soal})
                  </button>
                  <button
                    onClick={() => setFilterStatus('PERTAHANKAN')}
                    className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'PERTAHANKAN' ? 'bg-white text-emerald-600 shadow-sm font-semibold' : 'text-gray-600'}`}
                  >
                    Layak ({stat.ringkasan_kualitas?.pertahankan ?? stat.ringkasan_kualitas?.valid})
                  </button>
                  <button
                    onClick={() => setFilterStatus('REVISI')}
                    className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'REVISI' ? 'bg-white text-amber-600 shadow-sm font-semibold' : 'text-gray-600'}`}
                  >
                    Revisi ({stat.ringkasan_kualitas?.revisi ?? 0})
                  </button>
                  <button
                    onClick={() => setFilterStatus('BUANG')}
                    className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'BUANG' ? 'bg-white text-rose-600 shadow-sm font-semibold' : 'text-gray-600'}`}
                  >
                    Ganti ({stat.ringkasan_kualitas?.buang ?? 0})
                  </button>
                  <button
                    onClick={() => setFilterStatus('SUKAR')}
                    className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'SUKAR' ? 'bg-white text-purple-600 shadow-sm font-semibold' : 'text-gray-600'}`}
                  >
                    Sukar ({stat.ringkasan_kualitas?.sukar})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:w-52">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
                    <input
                      type="text"
                      placeholder="Cari nomor / teks soal..."
                      value={searchSoal}
                      onChange={(e) => setSearchSoal(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 border border-gray-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <button
                    onClick={() => toggleAllRows(Object.keys(expandedRows).length === 0)}
                    className="px-3 py-1.5 border border-gray-200 rounded-xl text-xs font-medium text-gray-600 hover:bg-gray-50"
                  >
                    {Object.keys(expandedRows).length === 0 ? 'Buka Semua Pengecoh' : 'Tutup Pengecoh'}
                  </button>
                </div>
              </div>
            </div>

            {/* Tabel Utama Butir Soal (Proporsional & Muat 100% di PDF) */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden print:border-gray-300 print:rounded-none">
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-left text-xs sm:text-sm text-gray-700 print-table-analisis">
                  <thead className="bg-gray-50 text-gray-700 font-semibold border-b border-gray-200 print:bg-gray-200">
                    <tr>
                      <th className="px-2 py-3 text-center w-12 print:w-[5%]">No</th>
                      <th className="px-3 py-3 min-w-[220px] print:w-[32%]">Butir Soal & Kunci</th>
                      <th className="px-2 py-3 text-center whitespace-nowrap print:whitespace-normal print:w-[8%]">B / S</th>
                      <th className="px-2 py-3 text-center whitespace-nowrap print:whitespace-normal print:w-[13%]">
                        Kesukaran (P)
                      </th>
                      <th className="px-2 py-3 text-center whitespace-nowrap print:whitespace-normal print:w-[14%]">
                        Daya Pembeda (D)
                      </th>
                      <th className="px-2 py-3 text-center whitespace-nowrap print:whitespace-normal print:w-[12%]">
                        Validitas (r_pbi)
                      </th>
                      <th className="px-2 py-3 text-left print:text-center whitespace-nowrap print:whitespace-normal print:w-[16%]">
                        Tindak Lanjut
                      </th>
                      <th className="px-2.5 py-3 text-center print:hidden w-24">Pengecoh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 print:divide-gray-300">
                    {filteredSoal.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-xs text-gray-500">
                          Tidak ada butir soal yang cocok dengan filter pencarian.
                        </td>
                      </tr>
                    ) : (
                      filteredSoal.map((item) => {
                        const isExpanded = !!expandedRows[item.question_id];
                        const hasOpsi = item.opsi_analisis && item.opsi_analisis.length > 0;

                        return (
                          <React.Fragment key={item.question_id}>
                            <tr className="hover:bg-slate-50/80 transition print:break-inside-avoid">
                              <td className="px-2 py-3 text-center font-bold text-gray-800 align-top">
                                {item.nomor_soal}
                              </td>

                              <td className="px-3 py-3 align-top">
                                <div className="flex items-center gap-1.5 mb-1">
                                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-700">
                                    {item.tipe_soal}
                                  </span>
                                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-50 text-blue-700">
                                    Kunci: {item.kunci_jawaban}
                                  </span>
                                </div>
                                <p className="text-xs text-gray-700 line-clamp-2 print-soal-snippet">
                                  {item.teks_soal || '-'}
                                </p>
                              </td>

                              <td className="px-2 py-3 text-center align-top whitespace-nowrap">
                                <span className="font-semibold text-emerald-600">{item.jumlah_benar}</span>
                                <span className="text-gray-400">/</span>
                                <span className="font-semibold text-rose-500">{item.jumlah_salah}</span>
                              </td>

                              <td className="px-2 py-3 text-center align-top">
                                <div className="font-bold text-gray-800">{item.kesukaran?.indeks}</div>
                                <span className={`inline-block mt-0.5 px-2 py-0.5 text-[10px] font-semibold rounded-full border ${getKesukaranBadge(item.kesukaran?.kategori)}`}>
                                  {item.kesukaran?.kategori}
                                </span>
                              </td>

                              <td className="px-2 py-3 text-center align-top">
                                <div className="font-bold text-gray-800">{item.daya_pembeda?.indeks}</div>
                                <span className={`inline-block mt-0.5 px-2 py-0.5 text-[10px] font-semibold rounded-full border ${getDayaPembedaBadge(item.daya_pembeda?.kategori)}`}>
                                  {item.daya_pembeda?.kategori}
                                </span>
                              </td>

                              <td className="px-2 py-3 text-center align-top">
                                <div className="font-bold text-gray-800">{item.validitas?.r_pbi}</div>
                                <span className={`inline-flex items-center gap-0.5 mt-0.5 text-[10px] font-semibold ${item.validitas?.status === 'Valid' ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {item.validitas?.status === 'Valid' ? <CheckCircle2 size={11} className="print:hidden" /> : <AlertCircle size={11} className="print:hidden" />}
                                  {item.validitas?.status}
                                </span>
                              </td>

                              <td className="px-2 py-3 align-top">
                                <span className={`inline-block px-2 py-0.5 text-[10px] font-bold rounded-md ${getRekomendasiBadge(item.rekomendasi)}`}>
                                  {item.rekomendasi}
                                </span>
                              </td>

                              <td className="px-2.5 py-3 text-center align-top print:hidden">
                                {hasOpsi ? (
                                  <button
                                    onClick={() => toggleRow(item.question_id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-blue-50 text-gray-700 hover:text-blue-700 rounded-lg text-xs font-medium transition"
                                  >
                                    <span>Opsi</span>
                                    {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-gray-400">MJ</span>
                                )}
                              </td>
                            </tr>

                            {/* BARIS RINCIAN EFEKTIVITAS PENGECOH (EXPANDABLE) */}
                            {isExpanded && hasOpsi && (
                              <tr className="bg-slate-50/90 print:hidden">
                                <td colSpan={8} className="px-6 py-4">
                                  <div className="text-xs font-bold text-gray-700 mb-2">
                                    Distribusi Jawaban & Analisis Pengecoh — Soal No. {item.nomor_soal}
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                    {item.opsi_analisis.map((opt) => (
                                      <div
                                        key={opt.opsi_id}
                                        className={`p-3 rounded-xl border text-xs flex flex-col justify-between ${
                                          opt.is_correct
                                            ? 'bg-emerald-50/70 border-emerald-300'
                                            : 'bg-white border-gray-200'
                                        }`}
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <div>
                                            <span className={`inline-block font-bold mr-1.5 ${opt.is_correct ? 'text-emerald-700' : 'text-gray-800'}`}>
                                              [{opt.kode}]
                                            </span>
                                            <span className="text-gray-700">{opt.teks_opsi}</span>
                                          </div>
                                          <span className="font-bold text-gray-800 whitespace-nowrap">
                                            {opt.total_pilih} siswa ({opt.persentase}%)
                                          </span>
                                        </div>

                                        <div className="flex items-center justify-between mt-2 pt-2 border-t border-gray-100 text-[11px]">
                                          <span className="text-gray-500">
                                            Kel. Atas: <b>{opt.atas}</b> | Kel. Bawah: <b>{opt.bawah}</b>
                                          </span>
                                          <span
                                            className={`font-semibold ${
                                              opt.is_correct
                                                ? 'text-emerald-700'
                                                : opt.status === 'Berfungsi'
                                                ? 'text-blue-600'
                                                : 'text-amber-600'
                                            }`}
                                          >
                                            {opt.status}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* ================================================================
              KONTEN TAB 2: MATRIKS SKOR & JAWABAN TIAP SOAL PER SISWA
          ================================================================ */}
          {activeTab === 'matriks' && (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden print:hidden">
              <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <h3 className="text-sm font-bold text-gray-800">
                    Matriks Jawaban Butir Soal & Perolehan Skor Siswa
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Kotak <span className="text-emerald-600 font-bold">Hijau (1)</span> = Jawaban Benar,{' '}
                    <span className="text-rose-600 font-bold">Merah (0)</span> = Jawaban Salah. Arahkan kursor ke kotak untuk melihat opsi pilihan siswa.
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
                  <input
                    type="text"
                    placeholder="Cari nama / NIS / kelas siswa..."
                    value={searchSiswa}
                    onChange={(e) => setSearchSiswa(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-gray-700 border-collapse">
                  <thead className="bg-slate-100 text-gray-700 font-bold border-b border-gray-200">
                    <tr>
                      <th className="px-2.5 py-3 text-center sticky left-0 bg-slate-100 z-10 w-10">No</th>
                      <th className="px-3 py-3 sticky left-10 bg-slate-100 z-10 min-w-[180px] border-r border-gray-200">
                        Nama Siswa
                      </th>
                      <th className="px-2.5 py-3 text-center whitespace-nowrap">Kelas</th>
                      {(analysisData.butir_soal || []).map((q) => (
                        <th
                          key={q.question_id}
                          className="px-1.5 py-3 text-center min-w-[30px] border-l border-gray-200/70"
                          title={`Soal No. ${q.nomor_soal} (${q.tipe_soal}) — Kunci: ${q.kunci_jawaban}`}
                        >
                          S{q.nomor_soal}
                        </th>
                      ))}
                      <th className="px-2.5 py-3 text-center bg-emerald-50 text-emerald-800 border-l border-gray-200">
                        Benar
                      </th>
                      <th className="px-2.5 py-3 text-center bg-rose-50 text-rose-800">
                        Salah
                      </th>
                      <th className="px-2.5 py-3 text-center whitespace-nowrap">Skor PG</th>
                      <th className="px-2.5 py-3 text-center whitespace-nowrap">Skor BS</th>
                      <th className="px-2.5 py-3 text-center whitespace-nowrap">Skor MJ</th>
                      <th className="px-3 py-3 text-center bg-blue-50 text-blue-900 whitespace-nowrap">
                        Nilai Ujian
                      </th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredMatriksSiswa.length === 0 ? (
                      <tr>
                        <td
                          colSpan={10 + (analysisData.butir_soal?.length || 0)}
                          className="px-4 py-8 text-center text-gray-500"
                        >
                          Tidak ada data siswa yang cocok dengan pencarian.
                        </td>
                      </tr>
                    ) : (
                      filteredMatriksSiswa.map((siswa, idx) => (
                        <tr key={siswa.student_exam_id} className="hover:bg-slate-50 transition">
                          <td className="px-2.5 py-2.5 text-center font-semibold sticky left-0 bg-white z-10">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5 sticky left-10 bg-white z-10 border-r border-gray-200">
                            <div className="font-semibold text-gray-800 truncate max-w-[200px]" title={siswa.nama}>
                              {siswa.nama}
                            </div>
                            <div className="text-[10px] text-gray-400">NIS: {siswa.nis}</div>
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-medium whitespace-nowrap">
                            {siswa.kelas}
                          </td>

                          {(siswa.jawaban_status || []).map((st, qIdx) => {
                            const kodeJawab = siswa.jawaban_kode?.[qIdx] || '-';
                            return (
                              <td
                                key={qIdx}
                                className="px-1 py-2 text-center border-l border-gray-100"
                                title={`Soal ${qIdx + 1}: ${st === 1 ? 'Benar' : 'Salah'} (Pilihan: ${kodeJawab})`}
                              >
                                <span
                                  className={`inline-flex items-center justify-center w-6 h-6 rounded text-[11px] font-bold ${
                                    st === 1
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : 'bg-rose-100 text-rose-700'
                                  }`}
                                >
                                  {st}
                                </span>
                              </td>
                            );
                          })}

                          <td className="px-2.5 py-2.5 text-center font-bold text-emerald-700 bg-emerald-50/40 border-l border-gray-200">
                            {siswa.jumlah_benar}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-bold text-rose-600 bg-rose-50/40">
                            {siswa.jumlah_salah}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-medium">{siswa.skor_pg}</td>
                          <td className="px-2.5 py-2.5 text-center font-medium">{siswa.skor_bs}</td>
                          <td className="px-2.5 py-2.5 text-center font-medium">{siswa.skor_mj}</td>
                          <td className="px-3 py-2.5 text-center font-extrabold text-blue-900 bg-blue-50/50">
                            {siswa.nilai_akhir}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                siswa.tuntas
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {siswa.tuntas ? 'Tuntas' : 'Remedial'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Info Timestamp di Web */}
          {lastProcessed && (
            <div className="mt-3 text-right text-xs text-gray-400 print:hidden">
              Terakhir dihitung: {formatDateTime(lastProcessed)}
            </div>
          )}

          {/* ================================================================
              KOLOM TANDA TANGAN PENGESAHAN (HANYA MUNCUL SAAT PRINT / PDF)
          ================================================================ */}
          <div className="hidden print:grid grid-cols-2 gap-8 mt-8 text-xs text-gray-800 break-inside-avoid">
            <div className="text-center">
              <p>Mengetahui,</p>
              <p className="font-semibold">Kepala Sekolah</p>
              <div className="h-14" />
              <p className="font-bold underline">
                {settings?.kepala_sekolah_nama || '( ........................................ )'}
              </p>
              {settings?.kepala_sekolah_nip && <p>NIP/NUPTK. {settings.kepala_sekolah_nip}</p>}
            </div>
            <div className="text-center">
              <p>Ciparay, {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
              <p className="font-semibold">Guru Mata Pelajaran</p>
              <div className="h-14" />
              <p className="font-bold underline">{examInfo?.nama_guru || '( ........................................ )'}</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default AnalisisSoal;