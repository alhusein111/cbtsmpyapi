import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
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
  AlertTriangle,
  CheckCircle2,
  Loader2,
  BookOpen,
  Calendar,
  ClipboardCheck,
  Layers,
  Target,
  HelpCircle,
  Table2,
  ListChecks,
  Eye,
  FileText,
  X
} from 'lucide-react';
import XLSX from 'xlsx-js-style';
import { toast } from 'sonner';
import api from '../../api/axiosConfig';
import { useSettings } from '../../context/SettingsContext';

// Normalisasi kategori ujian agar konsisten dengan KehadiranUjian & CetakRaport
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return 'PSAS';
};

// Helper: Memecah array menjadi beberapa potongan untuk cetak matriks lebar di kertas A4 Landscape
const chunkArray = (arr, size) => {
  const result = [];
  for (let i = 0; i < arr.length; i += size) {
    result.push({
      startIdx: i,
      items: arr.slice(i, i + size)
    });
  }
  return result;
};

const AnalisisSoal = () => {
  const { exam_id: paramExamId } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();

  // State Tahun Ajaran & Jenis Ujian Aktif (Terkunci dari Pengaturan -> Jenis Ujian)
  const [academicYearId, setAcademicYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [academicYearText, setAcademicYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');
  const [tipeUjianBadge, setTipeUjianBadge] = useState('PSAS');
  const [rawTipeUjian, setRawTipeUjian] = useState('');
  const [settingsReady, setSettingsReady] = useState(false);

  // State Daftar Ujian & Filter Tingkat
  const [examList, setExamList] = useState([]);
  const [filterTingkat, setFilterTingkat] = useState('Semua');
  const [selectedExamId, setSelectedExamId] = useState(paramExamId ? String(paramExamId) : '');
  const [selectedClassId, setSelectedClassId] = useState('0'); // '0' = Semua Kelas

  // State Data Hasil Analisis
  const [examInfo, setExamInfo] = useState(null);
  const [daftarKelas, setDaftarKelas] = useState([]);
  const [analysisData, setAnalysisData] = useState(null);
  const [lastProcessed, setLastProcessed] = useState(null);
  const [emptyMessage, setEmptyMessage] = useState('');

  // State UI, Tab Aktif, Panduan, Modal Detail & Print Preview
  const [activeTab, setActiveTab] = useState('butir'); // 'butir' | 'matriks'
  const [showGuide, setShowGuide] = useState(false);
  const [isLoadingExams, setIsLoadingExams] = useState(true);
  const [isLoadingAnalysis, setIsLoadingAnalysis] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [expandedRows, setExpandedRows] = useState({});
  const [filterStatus, setFilterStatus] = useState('ALL'); // ALL | PERTAHANKAN | REVISI | BUANG | SUKAR
  const [searchSoal, setSearchSoal] = useState('');
  const [searchSiswa, setSearchSiswa] = useState('');
  const [selectedStudentMatrix, setSelectedStudentMatrix] = useState(null);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printMode, setPrintMode] = useState('butir'); // 'butir' | 'matriks'

  useEffect(() => {
    if (paramExamId) {
      setSelectedExamId(String(paramExamId));
    }
  }, [paramExamId]);

  // 1. Ambil Pengaturan Tahun Ajaran Aktif & Jenis Ujian Aktif (Terkunci)
  useEffect(() => {
    const fetchActiveSettings = async () => {
      try {
        const resAktif = await api.get('/api/settings/aktif');
        if (resAktif.data?.success && resAktif.data?.data) {
          const d = resAktif.data.data;

          if (d.academic_year_id) {
            setAcademicYearId(String(d.academic_year_id));
            localStorage.setItem('activeYearId', String(d.academic_year_id));
          }

          if (d.tahun_pelajaran && d.semester) {
            const formattedTA = `${d.tahun_pelajaran} (Semester ${d.semester})`;
            setAcademicYearText(formattedTA);
            localStorage.setItem('activeYearText', formattedTA);
          } else if (d.tahun_ajaran) {
            setAcademicYearText(d.tahun_ajaran);
          }

          const detectedLabel = d.tipe_ujian || d.kode_ujian || 'PSAS';
          setTipeUjianBadge(normalizeBaseExamType(detectedLabel));
          setRawTipeUjian(detectedLabel);
        }
      } catch (err) {
        console.error('Error mengambil pengaturan aktif:', err);
      } finally {
        setSettingsReady(true);
      }
    };

    fetchActiveSettings();
  }, []);

  // 2. Muat Daftar Jadwal Ujian Khusus Periode Aktif
  useEffect(() => {
    if (!settingsReady) return;

    const fetchExamsForPeriod = async () => {
      setIsLoadingExams(true);
      try {
        const params = {};
        if (!paramExamId) {
          if (academicYearId) params.academic_year_id = academicYearId;
          if (rawTipeUjian) params.tipe_ujian = rawTipeUjian;
        }

        const examRes = await api.get('/api/admin/hasil/daftar-ujian', { params });
        const list = examRes.data?.success ? examRes.data.data || [] : [];
        setExamList(list);

        if (list.length > 0) {
          if (paramExamId) {
            setSelectedExamId(String(paramExamId));
          } else {
            const stillExists = list.some((e) => String(e.id) === String(selectedExamId));
            if (!stillExists) {
              setSelectedExamId(String(list[0].id));
              setSelectedClassId('0');
            }
          }
        } else if (!paramExamId) {
          setSelectedExamId('');
          setAnalysisData(null);
          setEmptyMessage(`Tidak ada jadwal ujian untuk periode ${rawTipeUjian || tipeUjianBadge}.`);
        }
      } catch (err) {
        console.error('Gagal memuat daftar ujian:', err);
        toast.error('Gagal memuat daftar jadwal ujian.');
      } finally {
        setIsLoadingExams(false);
      }
    };

    fetchExamsForPeriod();
  }, [settingsReady, academicYearId, rawTipeUjian, paramExamId]);

  // Filter daftar ujian berdasarkan Tingkat Kelas (Semua / 7 / 8 / 9)
  const filteredExamOptions = useMemo(() => {
    if (filterTingkat === 'Semua') return examList;
    return examList.filter((exam) => {
      const byField = String(exam.kelas_peserta || '').includes(filterTingkat);
      const byTitle = String(exam.judul || '').toLowerCase().includes(`kelas ${filterTingkat}`);
      const byMapel = String(exam.mapel || '').toLowerCase().includes(`kelas ${filterTingkat}`);
      return byField || byTitle || byMapel;
    });
  }, [examList, filterTingkat]);

  // Sinkronkan ujian terpilih jika filter tingkat berubah
  useEffect(() => {
    if (isLoadingExams || paramExamId) return;
    if (filteredExamOptions.length === 0) {
      setSelectedExamId('');
      setAnalysisData(null);
      setEmptyMessage(`Tidak ada jadwal ujian Tingkat ${filterTingkat} pada periode ${rawTipeUjian || tipeUjianBadge}.`);
      return;
    }

    const stillValid = filteredExamOptions.some((e) => String(e.id) === String(selectedExamId));
    if (!stillValid) {
      setSelectedExamId(String(filteredExamOptions[0].id));
      setSelectedClassId('0');
    }
  }, [filteredExamOptions, isLoadingExams, filterTingkat, paramExamId]);

  // 3. Ambil data analisis setiap kali ujian atau sampel kelas berubah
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

  // 4. Tombol Hitung Ulang (Force Recalculate)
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
      if ((item.opsi_analisis && item.opsi_analisis.length > 0) || item.tipe_soal === 'ESSAY') {
        allOpen[item.question_id] = true;
      }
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

  const stat = analysisData?.statistik_kelas;
  const hasEssay = Boolean(stat?.has_essay || (stat?.ringkasan_kualitas?.jumlah_essay || 0) > 0);
  const ungradedEssayCount = Number(stat?.siswa_belum_dikoreksi_essay || 0);
  const reliabilitasLabel = stat?.reliabilitas_ujian?.metode || 'KR-20';

  // ==========================================================================
  // EXPORT KE EXCEL (.XLSX) — 9 SHEET LENGKAP DENGAN WARNA, BORDER & RUMUS
  // ==========================================================================
  const handleExportExcel = () => {
    if (!analysisData || !examInfo) {
      toast.error('Data analisis belum tersedia untuk diunduh.');
      return;
    }

    const soalList = analysisData.butir_soal || [];
    const siswaList = analysisData.matriks_siswa || [];
    const namaKelasLabel = getNamaKelasTerpilih();
    const namaSekolah = (settings?.nama_sekolah || 'SMP YAPI AL-HUSAENI').toUpperCase();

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
      font: { bold: true, sz: 13, color: { rgb: '1E1B4B' } },
      alignment: { vertical: 'center', horizontal: 'left' }
    };

    const styleSubTitle = {
      font: { bold: true, sz: 10, color: { rgb: '475569' } },
      alignment: { vertical: 'center', horizontal: 'left' }
    };

    const makeHeaderStyle = (bgHex = '1E1B4B') => ({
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

    const buildStyledTableSheet = (
      titleText,
      headers,
      rows,
      colWidths,
      headerBg = '1E1B4B',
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

      merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: maxColIdx } });
      merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: maxColIdx } });

      if (ws['A1']) ws['A1'].s = styleTitle;
      if (ws['A2']) ws['A2'].s = styleSubTitle;

      headers.forEach((_, cIdx) => {
        const ref = XLSX.utils.encode_cell({ r: 3, c: cIdx });
        if (ws[ref]) ws[ref].s = makeHeaderStyle(headerBg);
      });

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

      if (formulaNotes && formulaNotes.length > 0) {
        const startNoteRow = rows.length + 6;
        rowHeights[startNoteRow - 2] = { hpt: 12 };
        rowHeights[startNoteRow - 1] = { hpt: 12 };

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

        const labelEndCol = headers.length <= 2 ? 0 : headers.length <= 6 ? 1 : 2;
        const detailStartCol = Math.min(labelEndCol + 1, maxColIdx);

        formulaNotes.forEach(([labelText, detailText], nIdx) => {
          const curRow = startNoteRow + 1 + nIdx;
          const lineCount = Math.max(1, Math.ceil(String(detailText).length / 85));
          rowHeights[curRow] = { hpt: Math.max(24, lineCount * 15 + 6) };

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

    // SHEET 1: RINGKASAN STATISTIK UJIAN & KKM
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
      [`Koefisien Reliabilitas (${reliabilitasLabel})`, `${stat.reliabilitas_ujian?.kr_20} — ${stat.reliabilitas_ujian?.kategori}`],
      [
        'Komposisi Tipe Soal',
        `Total: ${stat.ringkasan_kualitas?.total_soal} (PG: ${stat.ringkasan_kualitas?.jumlah_pg ?? 0}, BS: ${stat.ringkasan_kualitas?.jumlah_bs ?? 0}, MJ: ${stat.ringkasan_kualitas?.jumlah_mj ?? 0}, ESSAY: ${stat.ringkasan_kualitas?.jumlah_essay ?? 0})`
      ],
      ...(hasEssay
        ? [
            [
              'Status Koreksi Jawaban Essay',
              ungradedEssayCount > 0
                ? `Perhatian: Masih ada ${ungradedEssayCount} siswa belum dikoreksi (skor sementara dianggap 0)`
                : 'Seluruh jawaban esai peserta telah dikoreksi'
            ]
          ]
        : []),
      ['Validitas Butir (>= 0.30)', `Valid: ${stat.ringkasan_kualitas?.valid} Soal | Tidak Valid: ${stat.ringkasan_kualitas?.tidak_valid} Soal`],
      ['Sebaran Tingkat Kesukaran (P)', `Sukar: ${stat.ringkasan_kualitas?.sukar} | Sedang: ${stat.ringkasan_kualitas?.sedang} | Mudah: ${stat.ringkasan_kualitas?.mudah}`],
      ['Rekomendasi Tindak Lanjut', `Pertahankan: ${stat.ringkasan_kualitas?.pertahankan ?? 0} | Revisi: ${stat.ringkasan_kualitas?.revisi ?? 0} | Buang/Ganti: ${stat.ringkasan_kualitas?.buang ?? 0}`]
    ];

    const ws1 = buildStyledTableSheet(
      'RINGKASAN STATISTIK UJIAN & RELIABILITAS TES',
      ['PARAMETER EVALUASI', 'HASIL / KETERANGAN'],
      ringkasanRows,
      [38, 68],
      '1E1B4B',
      (rIdx, cIdx) => makeBodyStyle(rIdx, 'left', null, cIdx === 0 ? '0F172A' : '1E293B', cIdx === 0),
      [
        ['Rata-Rata (Mean / Mt)', 'Rumus: Mt = ΣXi / N | Keterangan: ΣXi = jumlah nilai seluruh peserta ujian, N = jumlah peserta yang menyelesaikan ujian.'],
        ['Standar Deviasi (SD / St)', 'Rumus: St = √[ Σ(Xi - Mt)² / N ] | Mengukur tingkat keragaman/sebaran nilai siswa dari nilai rata-rata kelas.'],
        ['Kelompok Atas & Bawah (27%)', 'Rumus: nA = nB = 27% × N | Peserta diurutkan dari nilai tertinggi ke terendah, lalu diambil 27% teratas dan 27% terbawah untuk menghitung Daya Pembeda.'],
        [
          `Reliabilitas Tes (${reliabilitasLabel})`,
          hasEssay
            ? "Rumus Cronbach's Alpha: α = [k / (k - 1)] × [1 - (ΣS²i / S²t)] | Digunakan pada paket tes yang memuat soal Uraian/Essay."
            : 'Rumus KR-20: r11 = [k / (k - 1)] × [1 - (Σ(p × q) / S²t)] | Mengukur konsistensi hasil pengukuran tes objektif.'
        ]
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws1, 'Ringkasan_Statistik');

    // SHEET 2: MATRIKS SKOR & JAWABAN PER SISWA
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
      ...(hasEssay ? ['Skor Essay'] : []),
      'Nilai Ujian',
      'Status KKM'
    ];

    const matriksRows = siswaList.map((s, idx) => {
      const cellValues = soalList.map((q, qIdx) => {
        if (q.tipe_soal === 'ESSAY') {
          const isGraded = s.jawaban_graded?.[qIdx] !== false;
          if (!isGraded) return '?';
          return s.jawaban_skor?.[qIdx] ?? 0;
        }
        return s.jawaban_status?.[qIdx] ?? 0;
      });

      return [
        idx + 1,
        s.nis,
        s.nama,
        s.kelas,
        ...cellValues,
        s.jumlah_benar,
        s.jumlah_salah,
        s.skor_pg,
        s.skor_bs,
        s.skor_mj,
        ...(hasEssay ? [s.skor_essay ?? 0] : []),
        s.nilai_akhir,
        s.tuntas ? 'TUNTAS' : 'REMEDIAL'
      ];
    });

    const totalSoalCount = soalList.length;
    const matriksWidths = [
      5,
      14,
      30,
      11,
      ...Array(totalSoalCount).fill(5.5),
      8,
      8,
      10,
      10,
      10,
      ...(hasEssay ? [11] : []),
      12,
      12
    ];

    const ws2 = buildStyledTableSheet(
      'MATRIKS SKOR & JAWABAN TIAP BUTIR SOAL PER SISWA',
      matriksHeaders,
      matriksRows,
      matriksWidths,
      '0F766E',
      (rIdx, cIdx, val) => {
        if (cIdx >= 4 && cIdx < 4 + totalSoalCount) {
          const qObj = soalList[cIdx - 4];
          if (qObj?.tipe_soal === 'ESSAY') {
            if (val === '?') return makeBodyStyle(rIdx, 'center', 'FEF3C7', '92400E', true);
            const numVal = Number(val || 0);
            const maxB = Number(qObj.bobot || 1);
            if (numVal >= maxB && maxB > 0) return makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true);
            if (numVal > 0) return makeBodyStyle(rIdx, 'center', 'E0F2FE', '075985', true);
            return makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
          }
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
        return makeBodyStyle(rIdx, cIdx === 2 ? 'left' : 'center');
      },
      [
        ['Kode Jawaban Objektif (PG/BS/MJ)', 'Angka 1 (Hijau) = Siswa menjawab benar penuh | Angka 0 (Merah) = Siswa menjawab salah atau tidak menjawab.'],
        ...(hasEssay
          ? [['Skor Butir Essay (S1..Sn)', 'Menampilkan perolehan skor esai siswa: Hijau = Skor Penuh, Biru = Skor Parsial, Merah = Skor 0, Kuning (?) = Belum Dikoreksi (skor sementara 0).']]
          : []),
        ['Perhitungan Nilai Ujian', `Rumus: Nilai Ujian = (Total Skor Diperoleh / Total Bobot Soal) × 100.`],
        ['Ketuntasan KKM', `Kriteria: Status TUNTAS jika Nilai Ujian ≥ KKM (${stat.kkm ?? 75}), dan REMEDIAL jika Nilai Ujian < KKM.`]
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws2, 'Matriks_Jawaban_Siswa');

    // SHEET 3: ANALISIS KESELURUHAN BUTIR SOAL
    const allHeaders = [
      'No',
      'Tipe',
      'Ringkasan Butir Soal',
      'Kunci',
      'Benar / Rata² Skor',
      'Salah / Bobot',
      'Indeks P',
      'Kategori Kesukaran',
      'Indeks D',
      'Kategori Daya Pembeda',
      'Validitas (r)',
      'Status Validitas',
      'Sebaran Pengecoh / Keterangan Rubrik',
      'Rekomendasi Tindak Lanjut'
    ];

    const allRows = soalList.map((item) => {
      let sebaran = 'Pasangan Menjodohkan';
      if (item.tipe_soal === 'ESSAY') {
        const es = item.essay_analisis || {};
        sebaran = `Rata² Skor: ${es.rata_skor ?? item.rata_skor}/${item.bobot} | Penuh: ${es.skor_penuh_count ?? 0}, Parsial: ${es.skor_parsial_count ?? 0}, Nol: ${es.skor_nol_count ?? 0}${
          (es.belum_dikoreksi_count || 0) > 0 ? `, Belum Koreksi: ${es.belum_dikoreksi_count}` : ''
        }`;
      } else if (item.opsi_analisis && item.opsi_analisis.length > 0) {
        sebaran = item.opsi_analisis
          .map((o) => `${o.kode}${o.is_correct ? '*' : ''}: ${o.total_pilih} (${o.persentase}%)`)
          .join(' | ');
      }

      return [
        item.nomor_soal,
        item.tipe_soal,
        item.teks_soal,
        item.kunci_jawaban,
        item.tipe_soal === 'ESSAY' ? `Rata² ${item.rata_skor}` : item.jumlah_benar,
        item.tipe_soal === 'ESSAY' ? `Max ${item.bobot}` : item.jumlah_salah,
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
      [6, 8, 44, 13, 14, 12, 10, 17, 10, 19, 13, 15, 42, 24],
      '1D4ED8',
      (rIdx, cIdx, val) => {
        if (cIdx === allHeaders.length - 1) {
          const str = String(val || '');
          if (str.startsWith('Pertahankan')) return makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true);
          if (str.startsWith('Revisi')) return makeBodyStyle(rIdx, 'center', 'FEF3C7', '92400E', true);
          return makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        return makeBodyStyle(rIdx, cIdx === 2 || cIdx === 12 ? 'left' : 'center');
      },
      [
        ['1. Tingkat Kesukaran (P)', 'PG & BS: P = B / N | Essay & MJ: P = ΣSi / (N × Bobot) | Kriteria: < 0,30 = Sukar | 0,30 – 0,70 = Sedang (Ideal) | > 0,70 = Mudah.'],
        ['2. Daya Pembeda (D)', 'PG & BS: D = PA - PB = (BA / nA) - (BB / nB) | Essay: D = (Rata² Atas - Rata² Bawah) / Bobot | Kriteria: ≥ 0,40 = Sangat Baik | 0,30–0,39 = Baik | 0,20–0,29 = Cukup | 0,01–0,19 = Jelek | ≤ 0 = Revisi Total.'],
        ['3. Validitas Butir (r)', 'PG & BS menggunakan Point-Biserial (r_pbi); Essay menggunakan Korelasi Product-Moment Pearson (r_xy) antara skor soal dan nilai total | Kriteria: r ≥ 0,30 = Valid.'],
        ['4. Aturan Tindak Lanjut', 'Pertahankan (Bank Soal): D ≥ 0,20 dan r ≥ 0,30 | Buang / Ganti Soal: D ≤ 0 atau r < 0,15 | Revisi Soal / Pengecoh / Rubrik: di luar kedua kriteria tersebut.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws3, 'Analisis_Keseluruhan');

    // SHEET 4: ANALISIS PER TIPE SOAL (PG, BS, MJ, ESSAY)
    const tipeGroups = [
      { kode: 'PG', label: 'PILIHAN GANDA (PG)' },
      { kode: 'BS', label: 'BENAR / SALAH (BS)' },
      { kode: 'MJ', label: 'MENJODOHKAN (MJ)' },
      { kode: 'ESSAY', label: 'URAIAN / ESSAY' }
    ];

    const groupedRows = [];
    tipeGroups.forEach((grp) => {
      const items = soalList.filter((s) => s.tipe_soal === grp.kode);
      items.forEach((item) => {
        groupedRows.push([
          grp.label,
          item.nomor_soal,
          item.teks_soal,
          item.kunci_jawaban,
          item.bobot,
          item.tipe_soal === 'ESSAY' ? `Rata² ${item.rata_skor}` : item.jumlah_benar,
          item.tipe_soal === 'ESSAY' ? '-' : item.jumlah_salah,
          item.kesukaran?.indeks,
          item.daya_pembeda?.indeks,
          item.validitas?.r_pbi,
          item.rekomendasi
        ]);
      });
    });

    const ws4 = buildStyledTableSheet(
      'ANALISIS BUTIR SOAL BERDASARKAN TIPE SOAL (PG, BS, MENJODOHKAN, ESSAY)',
      ['Kelompok Tipe Soal', 'No Soal', 'Ringkasan Soal', 'Kunci', 'Bobot', 'Benar / Rata²', 'Salah', 'Indeks P', 'Indeks D', 'Validitas', 'Rekomendasi'],
      groupedRows.length > 0 ? groupedRows : [['-', '-', 'Tidak ada data soal', '-', '-', '-', '-', '-', '-', '-', '-']],
      [24, 9, 44, 14, 8, 13, 8, 10, 10, 11, 24],
      '4338CA',
      (rIdx, cIdx) => makeBodyStyle(rIdx, cIdx === 0 || cIdx === 2 ? 'left' : 'center', null, '1E293B', cIdx === 0),
      [
        ['Pilihan Ganda (PG) & Benar/Salah (BS)', 'Penskoran dikotomi (Benar = bobot penuh, Salah = 0). Indeks P = B / N, Daya Pembeda D = PA - PB, dan Validitas menggunakan korelasi Point-Biserial (r_pbi).'],
        ['Menjodohkan (MJ) & Uraian (ESSAY)', 'Mendukung penskoran bertingkat/parsial sesuai bobot. Indeks P = ΣSi / (N × Bobot), Daya Pembeda D = (Rata² Atas - Rata² Bawah) / Bobot, dan Validitas menggunakan korelasi Product-Moment Pearson (r_xy).']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws4, 'Analisis_PG_BS_MJ_Essay');

    // SHEET 5: TINGKAT KESUKARAN (P)
    const kesukaranRows = soalList.map((item) => [
      item.nomor_soal,
      item.tipe_soal,
      item.teks_soal,
      stat.total_siswa,
      item.tipe_soal === 'ESSAY' ? `Rata² ${item.rata_skor}/${item.bobot}` : item.jumlah_benar,
      item.tipe_soal === 'ESSAY' ? '-' : item.jumlah_salah,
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
      ['No', 'Tipe', 'Ringkasan Soal', 'Jml Peserta', 'Benar / Rata²', 'Jml Salah', 'Indeks P', 'Kategori', 'Interpretasi'],
      kesukaranRows,
      [6, 8, 42, 12, 15, 11, 11, 14, 42],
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
        ['Rumus Tingkat Kesukaran (P)', 'Untuk soal PG & BS: P = B / N | Untuk soal Essay & Menjodohkan (skor parsial): P = ΣSi / (N × Bobot).'],
        ['Keterangan Simbol', 'P = Indeks tingkat kesukaran (rentang 0,00 s.d. 1,00) | B = Jumlah siswa menjawab benar | N = Jumlah total peserta ujian | ΣSi = Total skor yang diperoleh seluruh siswa.'],
        ['Kriteria Interpretasi', 'P < 0,30 : Sukar (terlalu sulit bagi siswa) | 0,30 ≤ P ≤ 0,70 : Sedang (proporsional/ideal) | P > 0,70 : Mudah (hampir semua siswa menjawab benar).']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws5, 'Tingkat_Kesukaran');

    // SHEET 6: DAYA PEMBEDA (D)
    const dayaPembedaRows = soalList.map((item) => {
      const kelN = stat.jumlah_kelompok_27 || 1;
      const isEssay = item.tipe_soal === 'ESSAY';
      const pa = isEssay
        ? Number(((item.essay_analisis?.rata_skor_atas || 0) / (item.bobot || 1)).toFixed(2))
        : Number(((item.benar_atas ?? 0) / kelN).toFixed(2));
      const pb = isEssay
        ? Number(((item.essay_analisis?.rata_skor_bawah || 0) / (item.bobot || 1)).toFixed(2))
        : Number(((item.benar_bawah ?? 0) / kelN).toFixed(2));
      return [
        item.nomor_soal,
        item.tipe_soal,
        item.teks_soal,
        kelN,
        isEssay ? `Rata² ${item.essay_analisis?.rata_skor_atas ?? 0}` : (item.benar_atas ?? 0),
        pa,
        isEssay ? `Rata² ${item.essay_analisis?.rata_skor_bawah ?? 0}` : (item.benar_bawah ?? 0),
        pb,
        item.daya_pembeda?.indeks,
        item.daya_pembeda?.kategori
      ];
    });

    const ws6 = buildStyledTableSheet(
      'ANALISIS DAYA PEMBEDA SOAL — KELOMPOK ATAS (27%) VS KELOMPOK BAWAH (27%)',
      ['No', 'Tipe', 'Ringkasan Soal', 'N Kel. 27%', 'Atas (B / Rata²)', 'Prop. Atas (PA)', 'Bawah (B / Rata²)', 'Prop. Bawah (PB)', 'Indeks D (PA-PB)', 'Kategori Daya Pembeda'],
      dayaPembedaRows,
      [6, 8, 40, 11, 14, 14, 15, 15, 16, 20],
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
        ['Rumus Daya Pembeda (D)', 'Objektif: D = PA - PB = (BA / nA) - (BB / nB) | Essay: D = (Rata² Skor Atas - Rata² Skor Bawah) / Bobot, dengan nA = nB = 27% × N.'],
        ['Keterangan Simbol', 'BA = benar Kelompok Atas (27% nilai tertinggi) | BB = benar Kelompok Bawah (27% terendah) | PA & PB = Proporsi capaian masing-masing kelompok.'],
        ['Kriteria Interpretasi', 'D ≥ 0,40 : Sangat Baik | 0,30 – 0,39 : Baik | 0,20 – 0,29 : Cukup | 0,01 – 0,19 : Jelek | D ≤ 0 : Revisi Total.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws6, 'Daya_Pembeda');

    // SHEET 7: VALIDITAS BUTIR SOAL
    const validitasRows = soalList.map((item) => [
      item.nomor_soal,
      item.tipe_soal,
      item.teks_soal,
      item.validitas?.metode || (item.tipe_soal === 'ESSAY' ? 'Pearson r_xy' : 'Point-Biserial'),
      item.validitas?.r_pbi,
      0.30,
      item.validitas?.status,
      item.validitas?.status === 'Valid'
        ? 'Butir soal mampu mengukur kompetensi sesuai skor total tes'
        : 'Korelasi rendah (< 0.30) — Periksa kesesuaian indikator, kunci, atau rubrik'
    ]);

    const ws7 = buildStyledTableSheet(
      'ANALISIS VALIDITAS BUTIR SOAL (POINT-BISERIAL & PEARSON PRODUCT-MOMENT)',
      ['No', 'Tipe', 'Ringkasan Soal', 'Metode Korelasi', 'Koefisien (r)', 'Batas Valid', 'Status Validitas', 'Keterangan'],
      validitasRows,
      [6, 8, 42, 16, 13, 12, 16, 46],
      '6D28D9',
      (rIdx, cIdx, val) => {
        if (cIdx === 6) {
          return val === 'Valid'
            ? makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true)
            : makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        return makeBodyStyle(rIdx, cIdx === 2 || cIdx === 7 ? 'left' : 'center');
      },
      [
        ['Rumus Validitas Butir', 'PG & BS: r_pbi = [(Mp - Mt) / St] × √(p / q) | Essay & MJ: r_xy = [N·ΣXY - (ΣX)(ΣY)] / √([N·ΣX² - (ΣX)²][N·ΣY² - (ΣY)²]).'],
        ['Keterangan Simbol', `Mp = Rata-rata nilai total siswa benar | Mt = Rata-rata nilai kelas (${stat.rata_rata_nilai}) | St = Standar deviasi total (${stat.standar_deviasi}) | X = skor butir soal, Y = nilai total ujian.`],
        ['Kriteria Validitas', 'r ≥ 0,30 : Valid (butir soal selaras dengan capaian skor keseluruhan tes) | r < 0,30 : Tidak Valid (perlu tinjauan kesesuaian materi, kunci, atau rubrik penilaian).']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws7, 'Validitas_Butir');

    // SHEET 8: RELIABILITAS UJIAN (KR-20 / CRONBACH'S ALPHA)
    const kr20Rows = soalList.map((item) => [
      item.nomor_soal,
      item.tipe_soal,
      item.tipe_soal === 'ESSAY' ? `Rata² ${item.rata_skor}` : item.jumlah_benar,
      item.tipe_soal === 'ESSAY' ? `Max ${item.bobot}` : item.jumlah_salah,
      item.proporsi_p ?? item.kesukaran?.indeks,
      item.proporsi_q ?? Number((1 - (item.kesukaran?.indeks || 0)).toFixed(3)),
      item.varians_pq ?? 0
    ]);

    kr20Rows.push(
      ['', '', '', '', '', hasEssay ? 'Jumlah Varians Butir (Σ S²i)' : 'Jumlah Varians Butir (Σ pq)', stat.jumlah_pq ?? '-'],
      ['', '', '', '', '', 'Varians Total Skor Tes (S²t)', stat.varians_total ?? '-'],
      ['', '', '', '', '', `Koefisien Reliabilitas (${reliabilitasLabel})`, stat.reliabilitas_ujian?.kr_20 ?? 0],
      ['', '', '', '', '', 'Interpretasi Reliabilitas', stat.reliabilitas_ujian?.kategori ?? '-']
    );

    const ws8 = buildStyledTableSheet(
      `PERHITUNGAN RELIABILITAS TES (${reliabilitasLabel.toUpperCase()})`,
      [
        'No Soal',
        'Tipe',
        hasEssay ? 'Benar / Rata²' : 'Jml Benar',
        hasEssay ? 'Salah / Bobot' : 'Jml Salah',
        'Proporsi (P)',
        'Proporsi (1 - P)',
        hasEssay ? 'Varians Butir (S²i)' : 'Varians Butir (p × q)'
      ],
      kr20Rows,
      [10, 10, 14, 14, 16, 26, 26],
      '1E293B',
      (rIdx, cIdx) => {
        const isSummaryRow = rIdx >= soalList.length;
        if (isSummaryRow) {
          return makeBodyStyle(rIdx, cIdx === 5 ? 'right' : 'center', 'E2E8F0', '0F172A', true);
        }
        return makeBodyStyle(rIdx, 'center');
      },
      [
        [
          `Rumus Reliabilitas (${reliabilitasLabel})`,
          hasEssay
            ? "α = [ k / (k - 1) ] × [ 1 - ( ΣS²i / S²t ) ] (Cronbach's Alpha untuk tes campuran/uraian)"
            : 'r11 = [ k / (k - 1) ] × [ 1 - ( Σ(p × q) / S²t ) ] (KR-20 untuk tes objektif)'
        ],
        ['Keterangan Simbol', `k = Jumlah total butir soal (${stat.ringkasan_kualitas?.total_soal}) | ΣS²i atau Σ(p×q) = Jumlah varians seluruh butir (${stat.jumlah_pq ?? '-'}) | S²t = Varians total nilai ujian (${stat.varians_total ?? '-'}).`],
        ['Kriteria Konsistensi Tes', '≥ 0,80 : Sangat Tinggi (Konsisten) | 0,60 – 0,79 : Tinggi | 0,40 – 0,59 : Sedang | 0,20 – 0,39 : Rendah | < 0,20 : Sangat Rendah.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws8, 'Reliabilitas_Tes');

    // SHEET 9: TINDAK LANJUT & EFEKTIVITAS PENGECOH / RUBRIK ESSAY
    const hasOpsiE = soalList.some((item) => (item.opsi_analisis || []).some((o) => o.kode === 'E'));
    const pengecohHeaders = hasOpsiE
      ? ['No', 'Tipe', 'Kunci', 'Opsi A / Kunci Esai', 'Opsi B / Rubrik', 'Opsi C', 'Opsi D', 'Opsi E', 'Keputusan Tindak Lanjut']
      : ['No', 'Tipe', 'Kunci', 'Opsi A / Kunci Esai', 'Opsi B / Rubrik', 'Opsi C', 'Opsi D', 'Keputusan Tindak Lanjut'];

    const pengecohRows = soalList.map((item) => {
      if (item.tipe_soal === 'ESSAY') {
        const es = item.essay_analisis || {};
        const baseRow = [
          item.nomor_soal,
          item.tipe_soal,
          item.kunci_jawaban,
          `Kunci: ${es.kunci_jawaban || '-'}`,
          `Rubrik: ${es.rubrik_penilaian || '-'}`,
          `Kata Kunci: ${es.kata_kunci || '-'}`,
          `Rata² Skor: ${es.rata_skor ?? item.rata_skor}/${item.bobot}`
        ];
        if (hasOpsiE) baseRow.push('-');
        baseRow.push(item.rekomendasi);
        return baseRow;
      }

      const opsiMap = {};
      (item.opsi_analisis || []).forEach((o) => {
        opsiMap[o.kode] = `${o.total_pilih} (${o.persentase}%) [${o.status}]`;
      });
      const baseRow = [
        item.nomor_soal,
        item.tipe_soal,
        item.kunci_jawaban,
        opsiMap['A'] || '-',
        opsiMap['B'] || '-',
        opsiMap['C'] || '-',
        opsiMap['D'] || '-'
      ];
      if (hasOpsiE) baseRow.push(opsiMap['E'] || '-');
      baseRow.push(item.rekomendasi);
      return baseRow;
    });

    const pengecohWidths = hasOpsiE
      ? [6, 8, 13, 25, 25, 24, 24, 24, 25]
      : [6, 8, 13, 27, 27, 26, 26, 25];

    const ws9 = buildStyledTableSheet(
      'REKOMENDASI TINDAK LANJUT, EFEKTIVITAS PENGECOH & RUBRIK ESSAY',
      pengecohHeaders,
      pengecohRows,
      pengecohWidths,
      'B45309',
      (rIdx, cIdx, val) => {
        if (cIdx === pengecohHeaders.length - 1) {
          const str = String(val || '');
          if (str.startsWith('Pertahankan')) return makeBodyStyle(rIdx, 'center', 'DCFCE7', '166534', true);
          if (str.startsWith('Revisi')) return makeBodyStyle(rIdx, 'center', 'FEF3C7', '92400E', true);
          return makeBodyStyle(rIdx, 'center', 'FEE2E2', '991B1B', true);
        }
        return makeBodyStyle(rIdx, cIdx <= 2 ? 'center' : 'left');
      },
      [
        ['Efektivitas Pengecoh (PG/BS)', 'Persentase Pemilih Opsi = (Jo / N) × 100% | Berfungsi: Dipilih ≥ 5% peserta & pemilih Kelompok Bawah > Atas | Kurang Berfungsi: Dipilih < 5%.'],
        ['Evaluasi Rubrik Essay', 'Menampilkan referensi kunci jawaban, kata kunci, rubrik penilaian, dan rata-rata capaian skor siswa terhadap bobot maksimal butir soal.'],
        ['Keputusan Tindak Lanjut', 'Pertahankan (Bank Soal): D ≥ 0,20 dan r ≥ 0,30 | Buang / Ganti Soal: D ≤ 0 atau r < 0,15 | Revisi Soal / Pengecoh / Rubrik: di luar kedua kriteria tersebut.']
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws9, 'Tindak_Lanjut_Pengecoh');

    const safeMapel = (examInfo.nama_mapel || 'Ujian').replace(/[^a-zA-Z0-9]/g, '_');
    const safeKelas = namaKelasLabel.replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `Analisis_Lengkap_${safeMapel}_${safeKelas}.xlsx`);
    toast.success('File Excel analisis lengkap (9 Sheet + Rumus) berhasil diunduh.');
  };

  // ==========================================================================
  // BUKA PRINT PREVIEW MODAL (PORTAL KE document.body -> BEBAS HALAMAN KOSONG)
  // ==========================================================================
  const handleOpenPrintPreview = () => {
    if (!analysisData) {
      toast.error('Data analisis belum tersedia untuk dicetak.');
      return;
    }
    setPrintMode(activeTab === 'matriks' ? 'matriks' : 'butir');
    setShowPrintPreview(true);
  };

  const totalSoalKualitas = stat?.ringkasan_kualitas?.total_soal || 1;
  const pctPertahankan = Math.round(((stat?.ringkasan_kualitas?.pertahankan || 0) / totalSoalKualitas) * 100);
  const pctRevisi = Math.round(((stat?.ringkasan_kualitas?.revisi || 0) / totalSoalKualitas) * 100);
  const pctBuang = Math.max(0, 100 - pctPertahankan - pctRevisi);

  // URL Logo Sekolah dengan fallback aman
  const baseUrl = import.meta.env.VITE_API_URL || api.defaults.baseURL || '';
  const logoUrl = settings?.logo_sekolah ? `${baseUrl}/uploads/logos/${settings.logo_sekolah}` : '';

  const tanggalCetakIndo = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  // Potong kolom soal per 25 nomor untuk Print Preview Matriks Landscape agar tidak meluber ke kanan
  const soalChunks = useMemo(() => {
    return chunkArray(analysisData?.butir_soal || [], 25);
  }, [analysisData]);

  // Komponen Kop Sekolah untuk Print Preview
  const renderKopSurat = (subJudul) => (
    <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-3 mb-4">
      {logoUrl && (
        <img
          src={logoUrl}
          alt="Logo Sekolah"
          className="w-14 h-14 object-contain shrink-0"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      )}
      <div className="flex-1 text-center">
        <h2 className="text-base sm:text-lg font-extrabold uppercase tracking-wide text-slate-900">
          {settings?.nama_sekolah || 'SMP YAPI AL-HUSAENI'}
        </h2>
        {settings?.alamat_sekolah && (
          <p className="text-[11px] text-slate-600 mt-0.5">{settings.alamat_sekolah}</p>
        )}
        <p className="text-xs font-bold uppercase tracking-wider text-slate-800 mt-1">
          {subJudul}
        </p>
      </div>
    </div>
  );

  // Komponen Tanda Tangan Pengesahan untuk Print Preview
  const renderTandaTangan = () => (
    <div className="grid grid-cols-2 gap-8 mt-6 text-[11px] text-slate-800 break-inside-avoid">
      <div className="text-center">
        <p>Mengetahui,</p>
        <p className="font-bold">Kepala Sekolah</p>
        <div className="h-14" />
        <p className="font-bold underline">
          {settings?.kepala_sekolah_nama || '........................................'}
        </p>
        {settings?.kepala_sekolah_nip && (
          <p className="text-slate-600">NIP. {settings.kepala_sekolah_nip}</p>
        )}
      </div>
      <div className="text-center">
        <p>Ciparay, {tanggalCetakIndo}</p>
        <p className="font-bold">Guru Mata Pelajaran</p>
        <div className="h-14" />
        <p className="font-bold underline">
          {examInfo?.nama_guru || '........................................'}
        </p>
      </div>
    </div>
  );

  return (
    <div className="w-full font-sans text-slate-800">
      {/* ====================================================================
          HEADER & KARTU STATUS AKTIF (TERKUNCI DARI PENGATURAN)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div className="flex items-start gap-3 min-w-0">
          {paramExamId && (
            <button
              type="button"
              onClick={() => navigate('/hasil/ujian')}
              className="mt-1 p-2 shrink-0 bg-white border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-100 transition shadow-xs"
              title="Kembali ke Daftar Hasil Ujian"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="text-indigo-700 shrink-0" size={24} />
              <span>Analisis Butir Soal &amp; Kualitas Tes</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Evaluasi Tingkat Kesukaran (P), Daya Pembeda (D), Validitas Butir, Matriks Siswa &amp; Reliabilitas Tes
            </p>
          </div>
        </div>

        {/* Kartu Tahun Ajaran & Jenis Ujian Aktif (Terkunci Sama Persis dengan Halaman Lain) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto">
          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-indigo-100 p-2 rounded-lg text-indigo-600">
              <Calendar size={20} />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                TAHUN AJARAN AKTIF
              </span>
              <span className="text-sm font-bold text-indigo-900">
                {examInfo?.tahun_ajaran && paramExamId
                  ? `${examInfo.tahun_ajaran}${examInfo.semester ? ` (Semester ${examInfo.semester})` : ''}`
                  : academicYearText}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-emerald-100 p-2 rounded-lg text-emerald-700">
              <ClipboardCheck size={20} />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                JENIS UJIAN AKTIF
              </span>
              <span className="text-sm font-bold text-emerald-800">
                {examInfo?.jenis_ujian && paramExamId
                  ? normalizeBaseExamType(examInfo.jenis_ujian)
                  : tipeUjianBadge}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          BARIS AKSI: PANDUAN RUMUS, HITUNG ULANG, EXPORT EXCEL & PRINT PREVIEW
      ==================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-5">
        <button
          type="button"
          onClick={() => setShowGuide((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition shadow-xs ${
            showGuide
              ? 'bg-amber-100 border-amber-300 text-amber-900'
              : 'bg-amber-50/80 border-amber-200 text-amber-800 hover:bg-amber-100'
          }`}
        >
          <HelpCircle size={15} className="text-amber-600 shrink-0" />
          <span>{showGuide ? 'Sembunyikan Panduan & Rumus' : 'Panduan Rumus & Interpretasi'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRecalculate}
            disabled={!selectedExamId || isRecalculating || isLoadingAnalysis}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl transition text-xs font-bold shadow-sm whitespace-nowrap"
          >
            <RefreshCw size={15} className={`shrink-0 ${isRecalculating ? 'animate-spin' : ''}`} />
            <span>{isRecalculating ? 'Menghitung...' : 'Hitung Ulang'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!analysisData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl transition text-xs font-bold shadow-sm whitespace-nowrap"
          >
            <FileSpreadsheet size={15} className="shrink-0" />
            <span>Export Excel (9 Sheet)</span>
          </button>

          <button
            type="button"
            onClick={handleOpenPrintPreview}
            disabled={!analysisData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-900 border border-indigo-200 rounded-xl transition text-xs font-bold shadow-xs whitespace-nowrap"
          >
            <Printer size={15} className="shrink-0" />
            <span>Print Preview</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          PANEL PANDUAN INTERPRETASI & RUMUS ANALISIS BUTIR SOAL UNTUK GURU
      ==================================================================== */}
      {showGuide && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 sm:p-5 mb-5 text-xs text-slate-700 shadow-sm">
          <div className="flex items-center justify-between mb-3.5 pb-2.5 border-b border-amber-200">
            <div>
              <h3 className="font-bold text-sm text-amber-950 flex items-center gap-2">
                <HelpCircle size={18} className="text-amber-600 shrink-0" />
                Panduan Rumus, Keterangan Simbol &amp; Interpretasi Analisis Butir Soal
              </h3>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Acuan formula psikometri untuk soal Objektif (PG, BS, MJ) dan soal Uraian / Essay.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="p-1.5 text-amber-700 hover:bg-amber-100 rounded-lg shrink-0"
              title="Tutup Panduan"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-blue-800 text-xs mb-1.5">1. Tingkat Kesukaran (P)</div>
                <div className="bg-blue-50/80 border border-blue-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-blue-950 mb-2">
                  <div>PG &amp; BS: <b>P = B / N</b></div>
                  <div>Essay &amp; MJ: <b>P = ΣSi / (N × Bobot)</b></div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> <b>B</b> = jml siswa benar, <b>N</b> = total peserta ujian, <b>ΣSi</b> = total skor diperoleh siswa.
                </p>
              </div>
              <ul className="pt-2 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-700">
                <li>• <b>&lt; 0,30 (Sukar):</b> Terlalu sulit, cek kejelasan soal.</li>
                <li>• <b>0,30 – 0,70 (Sedang):</b> Proporsi soal ideal.</li>
                <li>• <b>&gt; 0,70 (Mudah):</b> Mayoritas siswa menjawab benar.</li>
              </ul>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-emerald-800 text-xs mb-1.5">2. Daya Pembeda (D)</div>
                <div className="bg-emerald-50/80 border border-emerald-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-emerald-950 mb-2">
                  <div>Objektif: <b>D = PA - PB = (BA/nA) - (BB/nB)</b></div>
                  <div>Essay: <b>D = (Rata² Atas - Rata² Bawah) / Bobot</b></div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> Membandingkan capaian Kelompok Atas (27% nilai tertinggi) vs Kelompok Bawah (27% terendah).
                </p>
              </div>
              <ul className="pt-2 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-700">
                <li>• <b>≥ 0,40:</b> Sangat Baik | <b>0,30 – 0,39:</b> Baik</li>
                <li>• <b>0,20 – 0,29:</b> Cukup (dapat dipakai/revisi ringan)</li>
                <li>• <b>0,01 – 0,19:</b> Jelek | <b>≤ 0:</b> Revisi Total</li>
              </ul>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-purple-800 text-xs mb-1.5">3. Validitas Butir (r)</div>
                <div className="bg-purple-50/80 border border-purple-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-purple-950 mb-2">
                  <div>PG &amp; BS: <b>r_pbi = [(Mp - Mt) / St] × √(p / q)</b></div>
                  <div>Essay: <b>Pearson r_xy (Skor Soal vs Total)</b></div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> Mengukur korelasi skor butir soal terhadap nilai akhir ujian siswa.
                </p>
              </div>
              <ul className="pt-2 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-700">
                <li>• <b>r ≥ 0,30 (Valid):</b> Butir sejalan dengan skor total tes.</li>
                <li>• <b>r &lt; 0,30 (Tidak Valid):</b> Korelasi rendah, cek kunci/rubrik.</li>
              </ul>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-slate-800 text-xs mb-1.5">4. Reliabilitas Tes (KR-20 &amp; Alpha)</div>
                <div className="bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-slate-900 mb-2">
                  <div>Objektif: <b>KR-20 = [k/(k-1)] × [1 - (Σpq / S²t)]</b></div>
                  <div>Dengan Essay: <b>α = [k/(k-1)] × [1 - (ΣS²i / S²t)]</b></div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> Otomatis memakai <b>Cronbach&apos;s Alpha (α)</b> saat soal memuat Uraian/Essay.
                </p>
              </div>
              <ul className="pt-2 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-700">
                <li>• <b>≥ 0,80:</b> Sangat Tinggi | <b>0,60 – 0,79:</b> Tinggi</li>
                <li>• <b>0,40 – 0,59:</b> Sedang | <b>&lt; 0,40:</b> Rendah</li>
              </ul>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-teal-800 text-xs mb-1.5">5. Pengecoh (PG/BS) &amp; Rubrik (Essay)</div>
                <div className="bg-teal-50/80 border border-teal-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-teal-950 mb-2">
                  <b>Persentase Opsi = ( Jo / N ) × 100%</b>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed mb-2">
                  <b>Keterangan:</b> Untuk soal PG/BS memeriksa sebaran pengecoh (≥ 5%); untuk Essay menampilkan kunci jawaban &amp; rubrik penskoran.
                </p>
              </div>
              <ul className="pt-2 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-700">
                <li>• <b>Berfungsi:</b> Dipilih <b>≥ 5%</b> siswa &amp; pemilih Kel. Bawah &gt; Atas.</li>
                <li>• <b>Kurang Berfungsi:</b> Dipilih <b>&lt; 5%</b> siswa.</li>
              </ul>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-100 flex flex-col justify-between">
              <div>
                <div className="font-bold text-rose-800 text-xs mb-1.5">6. Aturan Keputusan Tindak Lanjut</div>
                <p className="text-[11px] text-slate-600 leading-relaxed mb-2">
                  Sistem menggabungkan hasil <b>Daya Pembeda (D)</b> dan <b>Validitas (r)</b> untuk rekomendasi otomatis:
                </p>
              </div>
              <ul className="pt-2 border-t border-slate-100 space-y-1 text-[11px] text-slate-700">
                <li>• <b className="text-emerald-700">Pertahankan (Bank Soal):</b> Jika <b>D ≥ 0,20</b> dan <b>r ≥ 0,30</b>.</li>
                <li>• <b className="text-amber-700">Revisi Soal / Pengecoh / Rubrik:</b> Jika <b>r &lt; 0,30</b> atau <b>D &lt; 0,20</b> (namun D &gt; 0 dan r ≥ 0,15).</li>
                <li>• <b className="text-rose-700">Buang / Ganti Soal:</b> Jika <b>D ≤ 0</b> atau <b>r &lt; 0,15</b>.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          FILTER JADWAL UJIAN & SAMPEL ROMBEL (KHUSUS PERIODE AKTIF)
      ==================================================================== */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm mb-5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          {!paramExamId && (
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Tingkat
              </label>
              <select
                value={filterTingkat}
                onChange={(e) => setFilterTingkat(e.target.value)}
                disabled={isLoadingExams}
                className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none bg-slate-50 cursor-pointer"
              >
                <option value="Semua">Semua Tingkat</option>
                <option value="7">Tingkat 7</option>
                <option value="8">Tingkat 8</option>
                <option value="9">Tingkat 9</option>
              </select>
            </div>
          )}

          <div className={paramExamId ? 'md:col-span-7' : 'md:col-span-6'}>
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
              Mata Pelajaran / Jadwal Ujian ({rawTipeUjian || tipeUjianBadge})
            </label>
            <div className="relative">
              <BookOpen size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-indigo-600 pointer-events-none" />
              <select
                value={selectedExamId}
                onChange={(e) => {
                  setSelectedExamId(e.target.value);
                  setSelectedClassId('0');
                }}
                disabled={isLoadingExams || filteredExamOptions.length === 0}
                className="w-full pl-10 pr-4 py-2.5 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs sm:text-sm font-bold text-indigo-950 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
              >
                {isLoadingExams ? (
                  <option value="">Memuat daftar jadwal ujian...</option>
                ) : filteredExamOptions.length === 0 ? (
                  <option value="">Tidak ada jadwal ujian pada periode ini</option>
                ) : (
                  filteredExamOptions.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.mapel || ex.judul} — Guru: {ex.guru || '-'} ({ex.selesai || 0}/{ex.total_peserta || 0} Selesai)
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className={paramExamId ? 'md:col-span-5' : 'md:col-span-4'}>
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
              Sampel Rombel / Kelas Analisis
            </label>
            <div className="relative">
              <Layers size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                disabled={!selectedExamId || isLoadingAnalysis}
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
              >
                <option value="0">Semua Kelas Peserta (Direkomendasikan)</option>
                {daftarKelas.map((kls) => (
                  <option key={kls.id} value={kls.id}>
                    Kelas {kls.nama_kelas} ({kls.jumlah_selesai || 0} Siswa Selesai)
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          KONDISI LOADING / KOSONG
      ==================================================================== */}
      {isLoadingAnalysis ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center text-indigo-600 shadow-sm">
          <Loader2 className="animate-spin mb-3" size={38} />
          <p className="text-sm font-semibold text-slate-600">
            Menghitung statistik butir soal, matriks siswa &amp; reliabilitas...
          </p>
        </div>
      ) : !analysisData ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center flex flex-col items-center shadow-sm">
          <AlertCircle className="text-amber-500 mb-3" size={40} />
          <h3 className="text-lg font-bold text-slate-800">Data Analisis Belum Tersedia</h3>
          <p className="text-sm text-slate-500 max-w-md mt-1">
            {emptyMessage || 'Pilih jadwal ujian yang sudah memiliki peserta berstatus Selesai untuk melihat analisis butir soal.'}
          </p>
        </div>
      ) : (
        <>
          {/* ================================================================
              BANNER PERINGATAN JAWABAN ESSAY BELUM DIKOREKSI
          ================================================================ */}
          {ungradedEssayCount > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 mb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-amber-100 text-amber-700 rounded-xl shrink-0 mt-0.5">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-amber-950">
                    Perhatian: Masih ada {ungradedEssayCount} siswa yang jawaban esainya belum dikoreksi
                  </p>
                  <p className="text-[11px] sm:text-xs text-amber-800 mt-0.5">
                    Sistem tetap memproses analisis butir soal dengan menganggap skor esai yang belum dikoreksi sementara bernilai <b>0</b>.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate(`/hasil/koreksi-essay/${selectedExamId}`)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs transition shrink-0"
              >
                <FileText size={14} />
                <span>Koreksi Esai</span>
              </button>
            </div>
          )}

          {/* ================================================================
              5 KARTU RINGKASAN STATISTIK UJIAN & KKM
          ================================================================ */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 mb-5">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold text-slate-500 uppercase">Sampel Peserta (N)</span>
                <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg">
                  <Users size={16} />
                </div>
              </div>
              <div className="text-xl font-extrabold text-slate-800">{stat.total_siswa} Siswa</div>
              <p className="text-[11px] text-slate-500 mt-1">
                Kel. Atas/Bawah (27%): <b>{stat.jumlah_kelompok_27}</b>
              </p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-teal-200 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold text-teal-700 uppercase">Ketuntasan (KKM {stat.kkm ?? 75})</span>
                <div className="p-1.5 bg-teal-50 text-teal-600 rounded-lg">
                  <Target size={16} />
                </div>
              </div>
              <div className="text-xl font-extrabold text-teal-700">{stat.persentase_tuntas_kkm ?? 0}%</div>
              <p className="text-[11px] text-slate-500 mt-1">
                <b>{stat.jumlah_tuntas_kkm ?? 0}</b> dari {stat.total_siswa} siswa tuntas
              </p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold text-emerald-700 uppercase">Rata-Rata (Mean)</span>
                <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg">
                  <Award size={16} />
                </div>
              </div>
              <div className="text-xl font-extrabold text-slate-800">{stat.rata_rata_nilai}</div>
              <p className="text-[11px] text-slate-500 mt-1">
                Min: <b>{stat.nilai_terendah ?? '-'}</b> | Max: <b>{stat.nilai_tertinggi ?? '-'}</b>
              </p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold text-amber-700 uppercase">Standar Deviasi</span>
                <div className="p-1.5 bg-amber-50 text-amber-600 rounded-lg">
                  <Activity size={16} />
                </div>
              </div>
              <div className="text-xl font-extrabold text-slate-800">{stat.standar_deviasi}</div>
              <p className="text-[11px] text-slate-500 mt-1">Sebaran variasi nilai tes</p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-purple-200 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold text-purple-700 uppercase">
                  Reliabilitas ({reliabilitasLabel})
                </span>
                <div className="p-1.5 bg-purple-50 text-purple-600 rounded-lg">
                  <ShieldCheck size={16} />
                </div>
              </div>
              <div className="text-xl font-extrabold text-slate-800">{stat.reliabilitas_ujian?.kr_20}</div>
              <p className="text-[11px] font-bold text-purple-700 mt-1 truncate">
                {stat.reliabilitas_ujian?.kategori}
              </p>
            </div>
          </div>

          {/* ================================================================
              TAB SWITCHER UTAMA: ANALISIS BUTIR SOAL VS MATRIKS JAWABAN SISWA
          ================================================================ */}
          <div className="grid grid-cols-1 sm:inline-flex gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm mb-5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('butir')}
              className={`flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                activeTab === 'butir'
                  ? 'bg-indigo-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <ListChecks size={16} className="shrink-0" />
              <span>
                Analisis Butir Soal {hasEssay ? '& Rubrik' : '& Pengecoh'} ({stat.ringkasan_kualitas?.total_soal})
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('matriks')}
              className={`flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                activeTab === 'matriks'
                  ? 'bg-indigo-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Table2 size={16} className="shrink-0" />
              <span>Matriks Skor &amp; Jawaban Siswa ({stat.total_siswa} Peserta)</span>
            </button>
          </div>

          {/* ================================================================
              KONTEN TAB 1: ANALISIS BUTIR SOAL, PENGECOH & RUBRIK ESSAY
          ================================================================ */}
          {activeTab === 'butir' && (
            <div>
              {/* Visualisasi Kualitas & Filter Tabel Soal */}
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm mb-4 space-y-4">
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                  <div className="w-full lg:w-1/2">
                    <div className="flex justify-between text-xs font-bold mb-1.5">
                      <span className="text-slate-700 flex items-center gap-1.5">
                        <BookOpen size={15} className="text-indigo-600" />
                        Kualitas {stat.ringkasan_kualitas?.total_soal} Butir Soal:
                      </span>
                      <span className="text-slate-500">
                        Layak {pctPertahankan}% • Revisi {pctRevisi}% • Ganti {pctBuang}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                      <div style={{ width: `${pctPertahankan}%` }} className="bg-emerald-500" />
                      <div style={{ width: `${pctRevisi}%` }} className="bg-amber-400" />
                      <div style={{ width: `${pctBuang}%` }} className="bg-rose-500" />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {hasEssay && (
                      <span className="px-2.5 py-1 rounded-full bg-violet-50 text-violet-700 font-bold border border-violet-200">
                        Essay: {stat.ringkasan_kualitas?.jumlah_essay} Soal
                      </span>
                    )}
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
                      Valid: {stat.ringkasan_kualitas?.valid}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-bold border border-rose-200">
                      Tidak Valid: {stat.ringkasan_kualitas?.tidak_valid}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold">
                      Sukar: {stat.ringkasan_kualitas?.sukar} | Sedang: {stat.ringkasan_kualitas?.sedang} | Mudah: {stat.ringkasan_kualitas?.mudah}
                    </span>
                  </div>
                </div>

                {/* Filter Status & Pencarian Soal */}
                <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3 pt-3 border-t border-slate-100">
                  <div className="flex flex-wrap bg-slate-100 p-1 rounded-xl text-xs font-semibold gap-1">
                    <button
                      type="button"
                      onClick={() => setFilterStatus('ALL')}
                      className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'ALL' ? 'bg-white text-indigo-900 shadow-xs font-bold' : 'text-slate-600'}`}
                    >
                      Semua ({stat.ringkasan_kualitas?.total_soal})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterStatus('PERTAHANKAN')}
                      className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'PERTAHANKAN' ? 'bg-white text-emerald-700 shadow-xs font-bold' : 'text-slate-600'}`}
                    >
                      Layak ({stat.ringkasan_kualitas?.pertahankan ?? stat.ringkasan_kualitas?.valid})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterStatus('REVISI')}
                      className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'REVISI' ? 'bg-white text-amber-700 shadow-xs font-bold' : 'text-slate-600'}`}
                    >
                      Revisi ({stat.ringkasan_kualitas?.revisi ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterStatus('BUANG')}
                      className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'BUANG' ? 'bg-white text-rose-700 shadow-xs font-bold' : 'text-slate-600'}`}
                    >
                      Ganti ({stat.ringkasan_kualitas?.buang ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterStatus('SUKAR')}
                      className={`px-3 py-1.5 rounded-lg transition ${filterStatus === 'SUKAR' ? 'bg-white text-purple-700 shadow-xs font-bold' : 'text-slate-600'}`}
                    >
                      Sukar ({stat.ringkasan_kualitas?.sukar})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:w-52">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                      <input
                        type="text"
                        placeholder="Cari nomor / teks soal..."
                        value={searchSoal}
                        onChange={(e) => setSearchSoal(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleAllRows(Object.keys(expandedRows).length === 0)}
                      className="px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                    >
                      {Object.keys(expandedRows).length === 0
                        ? (hasEssay ? 'Buka Semua Detail' : 'Buka Semua Pengecoh')
                        : 'Tutup Detail'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Tabel Utama Butir Soal */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="max-h-[68vh] overflow-auto">
                  <table className="w-full text-left text-xs sm:text-sm text-slate-700 border-collapse">
                    <thead className="sticky top-0 z-20 bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                      <tr>
                        <th className="px-2.5 py-3 text-center w-12">No</th>
                        <th className="px-3 py-3 min-w-[240px]">Butir Soal &amp; Kunci</th>
                        <th className="px-2.5 py-3 text-center whitespace-nowrap">
                          {hasEssay ? 'B/S • Rata²' : 'B / S'}
                        </th>
                        <th className="px-2.5 py-3 text-center whitespace-nowrap">Kesukaran (P)</th>
                        <th className="px-2.5 py-3 text-center whitespace-nowrap">Daya Pembeda (D)</th>
                        <th className="px-2.5 py-3 text-center whitespace-nowrap">Validitas (r)</th>
                        <th className="px-3 py-3 text-left whitespace-nowrap">Tindak Lanjut</th>
                        <th className="px-2.5 py-3 text-center w-24">
                          {hasEssay ? 'Detail' : 'Pengecoh'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSoal.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-500">
                            Tidak ada butir soal yang cocok dengan filter pencarian.
                          </td>
                        </tr>
                      ) : (
                        filteredSoal.map((item) => {
                          const isExpanded = !!expandedRows[item.question_id];
                          const isEssay = item.tipe_soal === 'ESSAY';
                          const hasOpsi = item.opsi_analisis && item.opsi_analisis.length > 0;
                          const canExpand = hasOpsi || isEssay;

                          return (
                            <React.Fragment key={item.question_id}>
                              <tr className="hover:bg-indigo-50/30 transition">
                                <td className="px-2.5 py-3 text-center font-bold text-slate-800 align-top">
                                  {item.nomor_soal}
                                </td>

                                <td className="px-3 py-3 align-top">
                                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                    <span
                                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                                        isEssay
                                          ? 'bg-violet-100 text-violet-800'
                                          : 'bg-slate-100 text-slate-700'
                                      }`}
                                    >
                                      {item.tipe_soal}
                                    </span>
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-50 text-indigo-700">
                                      Kunci: {item.kunci_jawaban}
                                    </span>
                                    {isEssay && (
                                      <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-slate-100 text-slate-600">
                                        Bobot: {item.bobot}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-700 line-clamp-2">
                                    {item.teks_soal || '-'}
                                  </p>
                                </td>

                                <td className="px-2.5 py-3 text-center align-top whitespace-nowrap">
                                  {isEssay ? (
                                    <div>
                                      <div className="font-extrabold text-violet-700">
                                        {item.rata_skor ?? 0} <span className="text-[10px] font-normal text-slate-400">/ {item.bobot}</span>
                                      </div>
                                      <div className="text-[10px] text-slate-500">Rata² Skor</div>
                                    </div>
                                  ) : (
                                    <>
                                      <span className="font-bold text-emerald-600">{item.jumlah_benar}</span>
                                      <span className="text-slate-400"> / </span>
                                      <span className="font-bold text-rose-500">{item.jumlah_salah}</span>
                                    </>
                                  )}
                                </td>

                                <td className="px-2.5 py-3 text-center align-top">
                                  <div className="font-extrabold text-slate-800">{item.kesukaran?.indeks}</div>
                                  <span className={`inline-block mt-0.5 px-2 py-0.5 text-[10px] font-bold rounded-full border ${getKesukaranBadge(item.kesukaran?.kategori)}`}>
                                    {item.kesukaran?.kategori}
                                  </span>
                                </td>

                                <td className="px-2.5 py-3 text-center align-top">
                                  <div className="font-extrabold text-slate-800">{item.daya_pembeda?.indeks}</div>
                                  <span className={`inline-block mt-0.5 px-2 py-0.5 text-[10px] font-bold rounded-full border ${getDayaPembedaBadge(item.daya_pembeda?.kategori)}`}>
                                    {item.daya_pembeda?.kategori}
                                  </span>
                                </td>

                                <td className="px-2.5 py-3 text-center align-top">
                                  <div className="font-extrabold text-slate-800">{item.validitas?.r_pbi}</div>
                                  <span className={`inline-flex items-center gap-0.5 mt-0.5 text-[10px] font-bold ${item.validitas?.status === 'Valid' ? 'text-emerald-600' : 'text-rose-600'}`}>
                                    {item.validitas?.status === 'Valid' ? <CheckCircle2 size={11} /> : <AlertCircle size={11} />}
                                    {item.validitas?.status}
                                  </span>
                                </td>

                                <td className="px-3 py-3 align-top">
                                  <span className={`inline-block px-2.5 py-1 text-[10px] font-bold rounded-lg ${getRekomendasiBadge(item.rekomendasi)}`}>
                                    {item.rekomendasi}
                                  </span>
                                </td>

                                <td className="px-2.5 py-3 text-center align-top">
                                  {canExpand ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleRow(item.question_id)}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                                        isEssay
                                          ? 'bg-violet-50 hover:bg-violet-100 text-violet-800'
                                          : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700'
                                      }`}
                                    >
                                      <span>{isEssay ? 'Rubrik' : 'Opsi'}</span>
                                      {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                    </button>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 font-medium">MJ</span>
                                  )}
                                </td>
                              </tr>

                              {/* BARIS RINCIAN EFEKTIVITAS PENGECOH (PG & BS) */}
                              {isExpanded && hasOpsi && (
                                <tr className="bg-slate-50/90">
                                  <td colSpan={8} className="px-6 py-4">
                                    <div className="text-xs font-bold text-slate-700 mb-2">
                                      Distribusi Jawaban &amp; Analisis Pengecoh — Soal No. {item.nomor_soal}
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                      {item.opsi_analisis.map((opt) => (
                                        <div
                                          key={opt.opsi_id}
                                          className={`p-3 rounded-xl border text-xs flex flex-col justify-between ${
                                            opt.is_correct
                                              ? 'bg-emerald-50/70 border-emerald-300'
                                              : 'bg-white border-slate-200'
                                          }`}
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div>
                                              <span className={`inline-block font-bold mr-1.5 ${opt.is_correct ? 'text-emerald-700' : 'text-slate-800'}`}>
                                                [{opt.kode}]
                                              </span>
                                              <span className="text-slate-700">{opt.teks_opsi}</span>
                                            </div>
                                            <span className="font-bold text-slate-800 whitespace-nowrap">
                                              {opt.total_pilih} siswa ({opt.persentase}%)
                                            </span>
                                          </div>

                                          <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 text-[11px]">
                                            <span className="text-slate-500">
                                              Kel. Atas: <b>{opt.atas}</b> | Kel. Bawah: <b>{opt.bawah}</b>
                                            </span>
                                            <span
                                              className={`font-bold ${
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

                              {/* BARIS RINCIAN KUNCI, RUBRIK & STATISTIK SKOR (ESSAY) */}
                              {isExpanded && isEssay && item.essay_analisis && (
                                <tr className="bg-violet-50/40">
                                  <td colSpan={8} className="px-6 py-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                      <div className="text-xs font-bold text-violet-950 flex items-center gap-1.5">
                                        <FileText size={14} className="text-violet-600" />
                                        <span>Referensi Kunci Jawaban, Rubrik &amp; Sebaran Skor — Soal Essay No. {item.nomor_soal}</span>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                          Skor Penuh: {item.essay_analisis.skor_penuh_count}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">
                                          Parsial: {item.essay_analisis.skor_parsial_count}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                                          Skor 0: {item.essay_analisis.skor_nol_count}
                                        </span>
                                        {item.essay_analisis.belum_dikoreksi_count > 0 && (
                                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                            Belum Koreksi: {item.essay_analisis.belum_dikoreksi_count}
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                                      <div className="bg-white p-3 rounded-xl border border-violet-100">
                                        <div className="text-[10px] font-bold uppercase text-violet-700 mb-1">
                                          Kunci Jawaban Referensi
                                        </div>
                                        <p className="text-slate-700 whitespace-pre-line">
                                          {item.essay_analisis.kunci_jawaban || '-'}
                                        </p>
                                      </div>

                                      <div className="bg-white p-3 rounded-xl border border-violet-100">
                                        <div className="text-[10px] font-bold uppercase text-indigo-700 mb-1">
                                          Kata Kunci &amp; Rubrik Penilaian
                                        </div>
                                        {item.essay_analisis.kata_kunci && item.essay_analisis.kata_kunci !== '-' && (
                                          <p className="text-[11px] text-indigo-900 font-semibold mb-1">
                                            Kata Kunci: {item.essay_analisis.kata_kunci}
                                          </p>
                                        )}
                                        <p className="text-slate-700 whitespace-pre-line">
                                          {item.essay_analisis.rubrik_penilaian || '-'}
                                        </p>
                                      </div>

                                      <div className="bg-white p-3 rounded-xl border border-violet-100 flex flex-col justify-between">
                                        <div>
                                          <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                                            Perbandingan Kelompok Atas vs Bawah
                                          </div>
                                          <p className="text-slate-700">
                                            Rata-rata Kelas: <b>{item.essay_analisis.rata_skor}</b> / {item.essay_analisis.bobot_maks}
                                          </p>
                                          <p className="text-emerald-700 mt-0.5">
                                            Rata-rata Kel. Atas (27%): <b>{item.essay_analisis.rata_skor_atas}</b>
                                          </p>
                                          <p className="text-rose-700 mt-0.5">
                                            Rata-rata Kel. Bawah (27%): <b>{item.essay_analisis.rata_skor_bawah}</b>
                                          </p>
                                        </div>
                                      </div>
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
          )}

          {/* ================================================================
              KONTEN TAB 2: MATRIKS SKOR & JAWABAN TIAP SOAL PER SISWA
          ================================================================ */}
          {activeTab === 'matriks' && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-slate-50/60">
                <div>
                  <h3 className="text-sm font-bold text-slate-800">
                    Matriks Jawaban Butir Soal &amp; Perolehan Skor Siswa
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Objektif: <span className="text-emerald-600 font-bold">Hijau (1)</span> = Benar,{' '}
                    <span className="text-rose-600 font-bold">Merah (0)</span> = Salah.
                    {hasEssay && (
                      <>
                        {' '}• Essay: <span className="text-emerald-600 font-bold">Hijau</span> = Skor Penuh,{' '}
                        <span className="text-sky-600 font-bold">Biru</span> = Parsial,{' '}
                        <span className="text-rose-600 font-bold">Merah (0)</span> = Nol,{' '}
                        <span className="text-amber-600 font-bold">Kuning (?)</span> = Belum Dikoreksi.
                      </>
                    )}{' '}
                    Klik baris siswa untuk rincian lengkap.
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                  <input
                    type="text"
                    placeholder="Cari nama / NIS / kelas siswa..."
                    value={searchSiswa}
                    onChange={(e) => setSearchSiswa(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Kontainer Scroll dengan Header Sticky Atas & Kiri (Freeze Panes) */}
              <div className="max-h-[68vh] overflow-auto relative">
                <table className="w-full text-left text-xs text-slate-700 border-separate border-spacing-0">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-bold">
                      <th className="sticky top-0 left-0 z-30 bg-slate-100 px-2.5 py-3 text-center w-10 min-w-[40px] border-b border-r border-slate-200">
                        No
                      </th>
                      <th className="sticky top-0 left-[40px] z-30 bg-slate-100 px-3 py-3 min-w-[185px] max-w-[195px] border-b border-r border-slate-300 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]">
                        Nama Siswa
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-100 px-2.5 py-3 text-center whitespace-nowrap border-b border-r border-slate-200">
                        Kelas
                      </th>
                      {(analysisData.butir_soal || []).map((q) => (
                        <th
                          key={q.question_id}
                          className={`sticky top-0 z-20 px-1.5 py-3 text-center min-w-[34px] border-b border-r border-slate-200 ${
                            q.tipe_soal === 'ESSAY' ? 'bg-violet-100 text-violet-950' : 'bg-slate-100'
                          }`}
                          title={`Soal No. ${q.nomor_soal} (${q.tipe_soal}) — Bobot: ${q.bobot}`}
                        >
                          S{q.nomor_soal}
                        </th>
                      ))}
                      <th className="sticky top-0 z-20 bg-emerald-100 px-2.5 py-3 text-center text-emerald-900 border-b border-r border-slate-200">
                        Benar
                      </th>
                      <th className="sticky top-0 z-20 bg-rose-100 px-2.5 py-3 text-center text-rose-900 border-b border-r border-slate-200">
                        Salah
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-100 px-2.5 py-3 text-center whitespace-nowrap border-b border-r border-slate-200">
                        Skor PG
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-100 px-2.5 py-3 text-center whitespace-nowrap border-b border-r border-slate-200">
                        Skor BS
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-100 px-2.5 py-3 text-center whitespace-nowrap border-b border-r border-slate-200">
                        Skor MJ
                      </th>
                      {hasEssay && (
                        <th className="sticky top-0 z-20 bg-violet-100 px-2.5 py-3 text-center text-violet-950 whitespace-nowrap border-b border-r border-slate-200">
                          Skor Essay
                        </th>
                      )}
                      <th className="sticky top-0 z-20 bg-indigo-100 px-3 py-3 text-center text-indigo-950 whitespace-nowrap border-b border-r border-slate-200">
                        Nilai
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-100 px-3 py-3 text-center whitespace-nowrap border-b border-slate-200">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMatriksSiswa.length === 0 ? (
                      <tr>
                        <td
                          colSpan={(hasEssay ? 11 : 10) + (analysisData.butir_soal?.length || 0)}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          Tidak ada data siswa yang cocok dengan pencarian.
                        </td>
                      </tr>
                    ) : (
                      filteredMatriksSiswa.map((siswa, idx) => (
                        <tr
                          key={siswa.student_exam_id}
                          onClick={() => setSelectedStudentMatrix(siswa)}
                          className="group hover:bg-indigo-50/40 transition cursor-pointer"
                          title={`Klik untuk rincian jawaban ${siswa.nama}`}
                        >
                          <td className="sticky left-0 z-10 bg-white group-hover:bg-indigo-50/40 px-2.5 py-2.5 text-center font-semibold border-b border-r border-slate-200 w-10 min-w-[40px]">
                            {idx + 1}
                          </td>
                          <td className="sticky left-[40px] z-10 bg-white group-hover:bg-indigo-50/40 px-3 py-2.5 border-b border-r border-slate-300 min-w-[185px] max-w-[195px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-slate-800 group-hover:text-indigo-900 truncate" title={siswa.nama}>
                                {siswa.nama}
                              </span>
                              <Eye size={12} className="text-slate-300 group-hover:text-indigo-600 shrink-0" />
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                              <span>NIS: {siswa.nis}</span>
                              {(siswa.essay_belum_dikoreksi || 0) > 0 && (
                                <span className="font-sans px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded font-bold">
                                  Esai belum koreksi
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap border-b border-r border-slate-100">
                            {siswa.kelas}
                          </td>

                          {(analysisData.butir_soal || []).map((q, qIdx) => {
                            const st = siswa.jawaban_status?.[qIdx] ?? 0;
                            const kodeJawab = siswa.jawaban_kode?.[qIdx] || '-';

                            if (q.tipe_soal === 'ESSAY') {
                              const isGraded = siswa.jawaban_graded?.[qIdx] !== false;
                              const skorItem = Number(siswa.jawaban_skor?.[qIdx] ?? 0);
                              const maxBobot = Number(q.bobot || 1);

                              let badgeClass = 'bg-rose-100 text-rose-700';
                              let displayText = '0';
                              let tooltipText = `Soal Essay ${q.nomor_soal}: Skor 0 / ${maxBobot}`;

                              if (!isGraded) {
                                badgeClass = 'bg-amber-100 text-amber-800 border border-amber-300';
                                displayText = '?';
                                tooltipText = `Soal Essay ${q.nomor_soal}: Belum dikoreksi (skor sementara 0)`;
                              } else if (skorItem >= maxBobot && maxBobot > 0) {
                                badgeClass = 'bg-emerald-100 text-emerald-700';
                                displayText = String(skorItem);
                                tooltipText = `Soal Essay ${q.nomor_soal}: Skor Penuh (${skorItem}/${maxBobot})`;
                              } else if (skorItem > 0) {
                                badgeClass = 'bg-sky-100 text-sky-700';
                                displayText = String(skorItem);
                                tooltipText = `Soal Essay ${q.nomor_soal}: Skor Parsial (${skorItem}/${maxBobot})`;
                              }

                              return (
                                <td
                                  key={q.question_id}
                                  className="px-1 py-2 text-center border-b border-r border-slate-100"
                                  title={tooltipText}
                                >
                                  <span
                                    className={`inline-flex items-center justify-center min-w-[26px] h-6 px-1 rounded text-[11px] font-bold ${badgeClass}`}
                                  >
                                    {displayText}
                                  </span>
                                </td>
                              );
                            }

                            return (
                              <td
                                key={q.question_id}
                                className="px-1 py-2 text-center border-b border-r border-slate-100"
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

                          <td className="px-2.5 py-2.5 text-center font-bold text-emerald-700 bg-emerald-50/40 border-b border-r border-slate-100">
                            {siswa.jumlah_benar}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-bold text-rose-600 bg-rose-50/40 border-b border-r border-slate-100">
                            {siswa.jumlah_salah}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-medium border-b border-r border-slate-100">
                            {siswa.skor_pg}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-medium border-b border-r border-slate-100">
                            {siswa.skor_bs}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-medium border-b border-r border-slate-100">
                            {siswa.skor_mj}
                          </td>
                          {hasEssay && (
                            <td className="px-2.5 py-2.5 text-center font-bold text-violet-800 bg-violet-50/40 border-b border-r border-slate-100">
                              {siswa.skor_essay ?? 0}
                            </td>
                          )}
                          <td className="px-3 py-2.5 text-center font-extrabold text-indigo-950 bg-indigo-50/50 border-b border-r border-slate-100">
                            {siswa.nilai_akhir}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap border-b border-slate-100">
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
            <div className="mt-3 text-right text-xs text-slate-400">
              Terakhir dihitung: {formatDateTime(lastProcessed)}
            </div>
          )}
        </>
      )}

      {/* ====================================================================
          MODAL 1: RINCIAN JAWABAN PER SISWA (KLIK BARIS DI TAB MATRIKS)
      ==================================================================== */}
      {selectedStudentMatrix && analysisData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
          onClick={() => setSelectedStudentMatrix(null)}
        >
          <div
            className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-950 to-indigo-900 text-white flex justify-between items-center shrink-0">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold">{selectedStudentMatrix.nama}</h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/15 text-indigo-100">
                    Kelas {selectedStudentMatrix.kelas}
                  </span>
                </div>
                <p className="text-xs text-indigo-200 mt-0.5">
                  NIS: <strong>{selectedStudentMatrix.nis}</strong> • Nilai Akhir:{' '}
                  <strong>{selectedStudentMatrix.nilai_akhir}</strong> (KKM: {selectedStudentMatrix.kkm}) • Peringkat{' '}
                  <strong>#{selectedStudentMatrix.peringkat}</strong>
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedStudentMatrix(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200 shrink-0 text-center">
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Jawaban Benar</p>
                <p className="text-lg font-black text-emerald-700">{selectedStudentMatrix.jumlah_benar}</p>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <p className="text-[10px] font-bold text-slate-400 uppercase">
                  {hasEssay ? 'Skor Essay' : 'Jawaban Salah'}
                </p>
                <p className={`text-lg font-black ${hasEssay ? 'text-violet-700' : 'text-rose-600'}`}>
                  {hasEssay ? (selectedStudentMatrix.skor_essay ?? 0) : selectedStudentMatrix.jumlah_salah}
                </p>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Nilai Ujian</p>
                <p className="text-lg font-black text-indigo-900">{selectedStudentMatrix.nilai_akhir}</p>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Status KKM</p>
                <p className={`text-sm font-black mt-1 ${selectedStudentMatrix.tuntas ? 'text-emerald-700' : 'text-rose-600'}`}>
                  {selectedStudentMatrix.tuntas ? 'TUNTAS' : 'REMEDIAL'}
                </p>
              </div>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-4">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                      <th className="py-2.5 px-3 text-center w-12">No</th>
                      <th className="py-2.5 px-3 text-center w-16">Tipe</th>
                      <th className="py-2.5 px-3">Ringkasan Soal</th>
                      <th className="py-2.5 px-3 text-center">Kunci</th>
                      <th className="py-2.5 px-3 text-center">Jawaban / Skor</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(analysisData.butir_soal || []).map((q, qIdx) => {
                      const isEssay = q.tipe_soal === 'ESSAY';
                      const isBenar = selectedStudentMatrix.jawaban_status?.[qIdx] === 1;
                      const kodeSiswa = selectedStudentMatrix.jawaban_kode?.[qIdx] || '-';
                      const isGraded = selectedStudentMatrix.jawaban_graded?.[qIdx] !== false;
                      const skorItem = Number(selectedStudentMatrix.jawaban_skor?.[qIdx] ?? 0);

                      return (
                        <tr key={q.question_id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 text-center font-bold text-slate-700">{q.nomor_soal}</td>
                          <td className="py-2 px-3 text-center font-semibold text-slate-500">{q.tipe_soal}</td>
                          <td className="py-2 px-3 text-slate-700 line-clamp-1">{q.teks_soal || '-'}</td>
                          <td className="py-2 px-3 text-center font-bold text-indigo-700">{q.kunci_jawaban}</td>
                          <td className="py-2 px-3 text-center font-bold text-slate-800">{kodeSiswa}</td>
                          <td className="py-2 px-3 text-center">
                            {isEssay ? (
                              !isGraded ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                  Belum Koreksi (0)
                                </span>
                              ) : skorItem >= Number(q.bobot || 1) ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                  Skor Penuh
                                </span>
                              ) : skorItem > 0 ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-700">
                                  Parsial
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                  Skor 0
                                </span>
                              )
                            ) : isBenar ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                Benar (1)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                Salah (0)
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Bagian Rincian Teks Jawaban Essay Siswa */}
              {hasEssay && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold text-violet-950 uppercase tracking-wider flex items-center gap-1.5">
                    <FileText size={14} className="text-violet-600" />
                    <span>Rincian Jawaban Esai / Uraian Siswa</span>
                  </h4>
                  {(analysisData.butir_soal || []).map((q, qIdx) => {
                    if (q.tipe_soal !== 'ESSAY') return null;
                    const teksJawab = selectedStudentMatrix.jawaban_teks?.[qIdx] || '';
                    const isGraded = selectedStudentMatrix.jawaban_graded?.[qIdx] !== false;
                    const skorItem = Number(selectedStudentMatrix.jawaban_skor?.[qIdx] ?? 0);

                    return (
                      <div key={q.question_id} className="p-3.5 rounded-xl border border-violet-200 bg-violet-50/30 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800">
                            Soal No. {q.nomor_soal}: {q.teks_soal}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-violet-100 text-violet-900 font-bold shrink-0">
                            {isGraded ? `Skor: ${skorItem} / ${q.bobot}` : 'Belum Dikoreksi (0)'}
                          </span>
                        </div>
                        <div className="bg-white p-2.5 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-line">
                          <span className="block text-[10px] font-bold uppercase text-slate-400 mb-0.5">
                            Jawaban Siswa:
                          </span>
                          {teksJawab || <em className="text-slate-400">Tidak dijawab oleh siswa</em>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedStudentMatrix(null)}
                className="px-4 py-1.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-lg text-xs font-bold transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: PRINT PREVIEW PDF (PORTAL KE document.body -> BEBAS HALAMAN KOSONG)
      ==================================================================== */}
      {showPrintPreview && analysisData && createPortal(
        <div className="analisis-print-portal fixed inset-0 z-[9999] bg-slate-900/80 backdrop-blur-xs flex flex-col">
          <style>{`
            @media print {
              #root {
                display: none !important;
              }
              html, body {
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
                height: auto !important;
                overflow: visible !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .analisis-print-portal {
                position: static !important;
                inset: auto !important;
                display: block !important;
                background: #ffffff !important;
                height: auto !important;
                overflow: visible !important;
              }
              .analisis-print-scroll {
                display: block !important;
                padding: 0 !important;
                overflow: visible !important;
              }
              .analisis-print-sheet {
                width: 100% !important;
                max-width: none !important;
                margin: 0 !important;
                padding: 0 !important;
                box-shadow: none !important;
                border: none !important;
              }
              .analisis-page-break {
                page-break-before: always;
                break-before: page;
              }
              table.analisis-print-table thead {
                display: table-header-group;
              }
              table.analisis-print-table tr {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              @page {
                size: ${printMode === 'matriks' ? 'A4 landscape' : 'A4 portrait'};
                margin: 10mm;
              }
            }
          `}</style>

          {/* Toolbar Atas Print Preview (Hilang saat dicetak) */}
          <div className="bg-slate-900 text-white px-4 sm:px-6 py-3 flex flex-wrap justify-between items-center gap-3 border-b border-slate-700 print:hidden shrink-0">
            <div className="flex items-center gap-3">
              <Printer size={18} className="text-indigo-400" />
              <div>
                <p className="text-sm font-bold">Pratinjau Cetak / Simpan PDF</p>
                <p className="text-[11px] text-slate-400">
                  {printMode === 'butir'
                    ? `Format A4 Portrait • Laporan Analisis Butir Soal (${stat.ringkasan_kualitas?.total_soal} Soal)`
                    : `Format A4 Landscape • Matriks Skor & Jawaban Siswa (${stat.total_siswa} Peserta)`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-slate-800 p-1 rounded-lg border border-slate-700 text-xs">
                <button
                  type="button"
                  onClick={() => setPrintMode('butir')}
                  className={`px-2.5 py-1 rounded-md font-bold transition ${
                    printMode === 'butir' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Analisis Butir (Portrait)
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode('matriks')}
                  className={`px-2.5 py-1 rounded-md font-bold transition ${
                    printMode === 'matriks' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Matriks Siswa (Landscape)
                </button>
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold shadow-sm transition"
              >
                <Printer size={15} />
                <span>Cetak / Simpan PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPrintPreview(false)}
                className="flex items-center gap-1 px-3 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg text-xs font-bold transition"
              >
                <X size={15} />
                <span>Tutup</span>
              </button>
            </div>
          </div>

          {/* Area Kertas A4 Preview */}
          <div className="analisis-print-scroll flex-1 overflow-auto p-4 sm:p-8 flex flex-col items-center gap-6">
            {printMode === 'butir' ? (
              /* MODE 1: LAPORAN ANALISIS BUTIR SOAL (A4 PORTRAIT) */
              <div className="analisis-print-sheet bg-white text-slate-900 shadow-2xl border border-slate-300 p-6 sm:p-8 w-[210mm] h-fit">
                {renderKopSurat('LAPORAN ANALISIS BUTIR SOAL, VALIDITAS & RELIABILITAS UJIAN')}

                {/* Metadata Ujian */}
                <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-[11px] mb-3 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Mata Pelajaran:</span>
                    <span className="font-bold">{examInfo?.nama_mapel || '-'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Tahun Ajaran:</span>
                    <span className="font-bold">{examInfo?.tahun_ajaran || '-'} ({examInfo?.semester || '-'})</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Jenis Evaluasi:</span>
                    <span className="font-bold">{examInfo?.jenis_ujian || '-'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Sampel Analisis:</span>
                    <span className="font-bold">{getNamaKelasTerpilih()} ({stat.total_siswa} Siswa)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Guru Pengampu:</span>
                    <span className="font-bold">{examInfo?.nama_guru || '-'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">KKM / Ketuntasan:</span>
                    <span className="font-bold">{stat.kkm ?? 75} ({stat.jumlah_tuntas_kkm ?? 0} Tuntas / {stat.persentase_tuntas_kkm ?? 0}%)</span>
                  </div>
                </div>

                {ungradedEssayCount > 0 && (
                  <div className="mb-2.5 px-2.5 py-1.5 rounded border border-amber-400 bg-amber-50 text-[10px] font-semibold text-amber-950">
                    Catatan: Masih terdapat {ungradedEssayCount} siswa yang jawaban esainya belum dikoreksi (skor sementara dihitung 0).
                  </div>
                )}

                {/* 5 Ringkasan Statistik Ujian */}
                <div className="grid grid-cols-5 gap-2 mb-3 text-center text-[10px]">
                  <div className="border border-slate-300 rounded p-1.5 bg-slate-50/70">
                    <div className="text-slate-500 font-semibold">Sampel (N)</div>
                    <div className="font-extrabold text-xs mt-0.5">{stat.total_siswa} Siswa</div>
                    <div className="text-[9px] text-slate-500">Kel. 27%: {stat.jumlah_kelompok_27}</div>
                  </div>
                  <div className="border border-slate-300 rounded p-1.5 bg-slate-50/70">
                    <div className="text-slate-500 font-semibold">Rata-Rata (Mean)</div>
                    <div className="font-extrabold text-xs mt-0.5">{stat.rata_rata_nilai}</div>
                    <div className="text-[9px] text-slate-500">Min {stat.nilai_terendah} / Max {stat.nilai_tertinggi}</div>
                  </div>
                  <div className="border border-slate-300 rounded p-1.5 bg-slate-50/70">
                    <div className="text-slate-500 font-semibold">Standar Deviasi</div>
                    <div className="font-extrabold text-xs mt-0.5">{stat.standar_deviasi}</div>
                    <div className="text-[9px] text-slate-500">Varians: {stat.varians_total}</div>
                  </div>
                  <div className="border border-slate-300 rounded p-1.5 bg-slate-50/70">
                    <div className="text-slate-500 font-semibold">Reliabilitas ({reliabilitasLabel})</div>
                    <div className="font-extrabold text-xs mt-0.5">{stat.reliabilitas_ujian?.kr_20}</div>
                    <div className="text-[9px] text-slate-600 font-semibold">{stat.reliabilitas_ujian?.kategori}</div>
                  </div>
                  <div className="border border-slate-300 rounded p-1.5 bg-slate-50/70">
                    <div className="text-slate-500 font-semibold">Kualitas Soal</div>
                    <div className="font-extrabold text-xs mt-0.5">{stat.ringkasan_kualitas?.valid}/{stat.ringkasan_kualitas?.total_soal} Valid</div>
                    <div className="text-[9px] text-slate-500">Layak: {stat.ringkasan_kualitas?.pertahankan} Soal</div>
                  </div>
                </div>

                {/* Tabel Analisis Butir Soal */}
                <table className="analisis-print-table w-full border-collapse border border-slate-400 text-[9.5px]">
                  <thead>
                    <tr className="bg-slate-200 text-slate-900 font-bold">
                      <th className="border border-slate-400 py-1.5 px-1 text-center w-7">No</th>
                      <th className="border border-slate-400 py-1.5 px-1 text-center w-10">Tipe</th>
                      <th className="border border-slate-400 py-1.5 px-2 text-left">Ringkasan Butir Soal</th>
                      <th className="border border-slate-400 py-1.5 px-1 text-center w-12">Kunci</th>
                      <th className="border border-slate-400 py-1.5 px-1 text-center w-14">B/S • Rata²</th>
                      <th className="border border-slate-400 py-1.5 px-1 text-center w-16">Kesukaran (P)</th>
                      <th className="border border-slate-400 py-1.5 px-1 text-center w-16">Daya Beda (D)</th>
                      <th className="border border-slate-400 py-1.5 px-1 text-center w-16">Validitas (r)</th>
                      <th className="border border-slate-400 py-1.5 px-1.5 text-center w-24">Tindak Lanjut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSoal.map((item) => (
                      <tr key={item.question_id}>
                        <td className="border border-slate-400 py-1 px-1 text-center font-bold">{item.nomor_soal}</td>
                        <td className="border border-slate-400 py-1 px-1 text-center">{item.tipe_soal}</td>
                        <td className="border border-slate-400 py-1 px-2">
                          <div className="line-clamp-2">{item.teks_soal || '-'}</div>
                        </td>
                        <td className="border border-slate-400 py-1 px-1 text-center font-bold">{item.kunci_jawaban}</td>
                        <td className="border border-slate-400 py-1 px-1 text-center">
                          {item.tipe_soal === 'ESSAY'
                            ? `${item.rata_skor}/${item.bobot}`
                            : `${item.jumlah_benar}/${item.jumlah_salah}`}
                        </td>
                        <td className="border border-slate-400 py-1 px-1 text-center">
                          <div className="font-bold">{item.kesukaran?.indeks}</div>
                          <div className="text-[8.5px] text-slate-600">{item.kesukaran?.kategori}</div>
                        </td>
                        <td className="border border-slate-400 py-1 px-1 text-center">
                          <div className="font-bold">{item.daya_pembeda?.indeks}</div>
                          <div className="text-[8.5px] text-slate-600">{item.daya_pembeda?.kategori}</div>
                        </td>
                        <td className="border border-slate-400 py-1 px-1 text-center">
                          <div className="font-bold">{item.validitas?.r_pbi}</div>
                          <div className="text-[8.5px] text-slate-600">{item.validitas?.status}</div>
                        </td>
                        <td className="border border-slate-400 py-1 px-1.5 text-center font-semibold">
                          {item.rekomendasi}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <p className="text-[8.5px] text-slate-500 mt-1.5">
                  Keterangan: P = Tingkat Kesukaran (&lt;0,30 Sukar; 0,30–0,70 Sedang; &gt;0,70 Mudah) | D = Daya Pembeda (≥0,20 Layak) | r = Validitas Butir (≥0,30 Valid).
                </p>

                {renderTandaTangan()}
              </div>
            ) : (
              /* MODE 2: MATRIKS SKOR & JAWABAN SISWA (A4 LANDSCAPE — TERBAGI PER 25 SOAL AGAR PAS) */
              soalChunks.map((chunk, cIdx) => (
                <div
                  key={chunk.startIdx}
                  className={`analisis-print-sheet bg-white text-slate-900 shadow-2xl border border-slate-300 p-6 sm:p-8 w-[297mm] h-fit ${
                    cIdx > 0 ? 'analisis-page-break' : ''
                  }`}
                >
                  {renderKopSurat(
                    `MATRIKS SKOR & JAWABAN SISWA (${examInfo?.jenis_ujian || tipeUjianBadge}) — SOAL NO. ${chunk.startIdx + 1} S.D. ${chunk.startIdx + chunk.items.length}`
                  )}

                  <div className="grid grid-cols-3 gap-4 text-[10.5px] mb-3 bg-slate-50 p-2 rounded-lg border border-slate-200">
                    <div>
                      <span className="text-slate-500">Mata Pelajaran: </span>
                      <span className="font-bold">{examInfo?.nama_mapel || '-'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Sampel Kelas: </span>
                      <span className="font-bold">{getNamaKelasTerpilih()}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">KKM / Rata-Rata: </span>
                      <span className="font-bold">{stat.kkm ?? 75} / {stat.rata_rata_nilai}</span>
                    </div>
                  </div>

                  <table className="analisis-print-table w-full border-collapse border border-slate-400 text-[9px]">
                    <thead>
                      <tr className="bg-slate-200 text-slate-900 font-bold">
                        <th className="border border-slate-400 py-1 px-1 text-center w-6">No</th>
                        <th className="border border-slate-400 py-1 px-1.5 text-left">Nama Siswa</th>
                        <th className="border border-slate-400 py-1 px-1 text-center w-11">Kelas</th>
                        {chunk.items.map((q) => (
                          <th key={q.question_id} className="border border-slate-400 py-1 px-0.5 text-center w-6">
                            {q.nomor_soal}
                          </th>
                        ))}
                        {cIdx === soalChunks.length - 1 && (
                          <>
                            <th className="border border-slate-400 py-1 px-1 text-center w-9">B/S</th>
                            {hasEssay && (
                              <th className="border border-slate-400 py-1 px-1 text-center w-11">Esai</th>
                            )}
                            <th className="border border-slate-400 py-1 px-1 text-center w-11">Nilai</th>
                            <th className="border border-slate-400 py-1 px-1 text-center w-14">Status</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatriksSiswa.map((s, idx) => (
                        <tr key={s.student_exam_id}>
                          <td className="border border-slate-400 py-1 px-1 text-center">{idx + 1}</td>
                          <td className="border border-slate-400 py-1 px-1.5 font-semibold truncate max-w-[170px]">{s.nama}</td>
                          <td className="border border-slate-400 py-1 px-1 text-center font-bold">{s.kelas}</td>
                          {chunk.items.map((q, offset) => {
                            const absIdx = chunk.startIdx + offset;
                            if (q.tipe_soal === 'ESSAY') {
                              const isGraded = s.jawaban_graded?.[absIdx] !== false;
                              const skorItem = Number(s.jawaban_skor?.[absIdx] ?? 0);
                              const maxB = Number(q.bobot || 1);
                              const cellClass = !isGraded
                                ? 'bg-amber-50 text-amber-800'
                                : skorItem >= maxB
                                ? 'bg-emerald-50 text-emerald-800'
                                : skorItem > 0
                                ? 'bg-sky-50 text-sky-800'
                                : 'bg-rose-50 text-rose-700';
                              return (
                                <td
                                  key={q.question_id}
                                  className={`border border-slate-400 py-1 px-0.5 text-center font-bold ${cellClass}`}
                                >
                                  {isGraded ? skorItem : '?'}
                                </td>
                              );
                            }

                            const st = s.jawaban_status?.[absIdx] ?? 0;
                            return (
                              <td
                                key={q.question_id}
                                className={`border border-slate-400 py-1 px-0.5 text-center font-bold ${
                                  st === 1 ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {st}
                              </td>
                            );
                          })}
                          {cIdx === soalChunks.length - 1 && (
                            <>
                              <td className="border border-slate-400 py-1 px-1 text-center">
                                {s.jumlah_benar}/{s.jumlah_salah}
                              </td>
                              {hasEssay && (
                                <td className="border border-slate-400 py-1 px-1 text-center font-semibold">
                                  {s.skor_essay ?? 0}
                                </td>
                              )}
                              <td className="border border-slate-400 py-1 px-1 text-center font-bold">
                                {s.nilai_akhir}
                              </td>
                              <td className="border border-slate-400 py-1 px-1 text-center font-bold">
                                {s.tuntas ? 'Tuntas' : 'Remedial'}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <p className="text-[8.5px] text-slate-500 mt-1.5">
                    Keterangan: Objektif (<strong>1</strong> = Benar, <strong>0</strong> = Salah/Kosong)
                    {hasEssay ? ' | Essay (Angka = Skor diperoleh, ? = Belum dikoreksi)' : ''}.
                  </p>

                  {cIdx === soalChunks.length - 1 && renderTandaTangan()}
                </div>
              ))
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default AnalisisSoal;