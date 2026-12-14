import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axiosConfig';
import XLSX from 'xlsx-js-style';
import {
  Search, Filter, Calendar, Clock, Users, ChevronRight,
  Download, Eye, BarChart2, AlertCircle, BookOpen,
  LayoutGrid, List, CheckCircle, Table2, Layers, RotateCcw,
  ClipboardCheck, FileSpreadsheet, Edit3
} from 'lucide-react';
import { notifySuccess, notifyWarning, notifyError } from '../../utils/alertHelper';

// Normalisasi kategori ujian agar konsisten dengan AnalisisSoal & halaman hasil lainnya
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return 'Semua Jenis Ujian';
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return raw;
};

const DaftarHasilUjian = () => {
  const navigate = useNavigate();

  // State Pengaturan Aktif (Dari /api/settings/aktif)
  const [activeSettings, setActiveSettings] = useState({
    academic_year_id: null,
    tahun_ajaran: localStorage.getItem('activeYearText') || 'Memuat...',
    tipe_ujian_id: null,
    tipe_ujian: 'Memuat...',
    raw_tipe_ujian: '',
    kode_ujian: ''
  });

  // State Data & UI
  const [exams, setExams] = useState([]);
  const [essayInfoMap, setEssayInfoMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState(null);
  const [viewMode, setViewMode] = useState('card');

  // State Filter & Pencarian
  const [searchTerm, setSearchTerm] = useState('');
  const [filterTingkat, setFilterTingkat] = useState('ALL');
  const [filterRombel, setFilterRombel] = useState('ALL');
  const [filterMapel, setFilterMapel] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [showFilters, setShowFilters] = useState(false);

  // 1. Fetch Pengaturan Aktif lalu Muat Daftar Ujian pada Periode Aktif
  useEffect(() => {
    let isMounted = true;

    const initData = async () => {
      try {
        setLoading(true);
        const settingsRes = await api.get('/api/settings/aktif');
        const cfg = settingsRes.data?.data || {};

        if (!isMounted) return;

        const tahunLabel =
          cfg.tahun_pelajaran && cfg.semester
            ? `${cfg.tahun_pelajaran} (Semester ${cfg.semester})`
            : cfg.tahun_ajaran ||
              (cfg.tahun_pelajaran ? cfg.tahun_pelajaran : 'Belum diatur');

        const rawTipe = cfg.tipe_ujian || cfg.kode_ujian || '';
        const normalizedTipe = rawTipe ? normalizeBaseExamType(rawTipe) : 'Semua Jenis Ujian';

        const resolvedSettings = {
          academic_year_id: cfg.academic_year_id || null,
          tahun_ajaran: tahunLabel,
          tipe_ujian_id: cfg.tipe_ujian_id || null,
          tipe_ujian: normalizedTipe,
          raw_tipe_ujian: rawTipe,
          kode_ujian: cfg.kode_ujian || ''
        };
        setActiveSettings(resolvedSettings);

        const params = {};
        if (resolvedSettings.academic_year_id) {
          params.academic_year_id = resolvedSettings.academic_year_id;
        }
        if (resolvedSettings.tipe_ujian_id) {
          params.exam_type_id = resolvedSettings.tipe_ujian_id;
        } else if (rawTipe) {
          params.tipe_ujian = rawTipe;
        }

        const ujianRes = await api.get('/api/admin/hasil/daftar-ujian', { params });
        if (isMounted && ujianRes.data?.success) {
          const examList = ujianRes.data.data || [];
          setExams(examList);

          // Jika endpoint daftar-ujian belum menyertakan metadata esai, cek secara paralel di latar belakang
          const needEssayLookup = examList.filter(
            (ex) => ex.jumlah_soal_essay === undefined && ex.has_essay === undefined
          );

          if (needEssayLookup.length > 0) {
            Promise.allSettled(
              needEssayLookup.map((ex) => api.get(`/api/admin/hasil/koreksi-essay/${ex.id}`))
            ).then((results) => {
              if (!isMounted) return;
              const nextMap = {};
              results.forEach((r, idx) => {
                const exId = needEssayLookup[idx].id;
                if (r.status === 'fulfilled' && r.value?.data?.success) {
                  const payload = r.value.data.data || {};
                  const soalEssay = Array.isArray(payload.soal_essay) ? payload.soal_essay : [];
                  const siswaArr = Array.isArray(payload.siswa) ? payload.siswa : [];
                  const siswaBelum = siswaArr.filter(
                    (st) => Number(st.essay_belum_dikoreksi || 0) > 0
                  ).length;

                  nextMap[exId] = {
                    jumlah_soal_essay: soalEssay.length,
                    siswa_belum_dikoreksi: siswaBelum
                  };
                }
              });
              setEssayInfoMap((prev) => ({ ...prev, ...nextMap }));
            });
          }
        }
      } catch (err) {
        console.error('Error fetch daftar ujian:', err);
        if (isMounted) notifyError('Gagal memuat daftar hasil ujian.');
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    initData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Reset filter rombel saat filter tingkat berubah
  useEffect(() => {
    setFilterRombel('ALL');
  }, [filterTingkat]);

  // Helper Format Tanggal
  const formatTanggal = (dateString) => {
    if (!dateString) return '-';
    const options = { day: 'numeric', month: 'short', year: 'numeric' };
    return new Date(dateString).toLocaleDateString('id-ID', options);
  };

  // Gabungkan info jumlah soal esai & siswa belum dikoreksi ke daftar ujian
  const enrichedExams = useMemo(() => {
    return exams.map((exam) => {
      const lookup = essayInfoMap[exam.id] || {};
      const jumlahSoalEssay = Number(
        exam.jumlah_soal_essay ?? lookup.jumlah_soal_essay ?? (exam.has_essay ? 1 : 0)
      );
      const siswaBelumDikoreksi = Number(
        exam.siswa_belum_dikoreksi ??
          exam.essay_belum_dikoreksi ??
          lookup.siswa_belum_dikoreksi ??
          0
      );

      return {
        ...exam,
        jumlah_soal_essay: jumlahSoalEssay,
        siswa_belum_dikoreksi: siswaBelumDikoreksi
      };
    });
  }, [exams, essayInfoMap]);

  // Daftar Opsi Unik untuk Filter
  const uniqueMapel = useMemo(
    () => [...new Set(enrichedExams.map((e) => e.mapel).filter(Boolean))],
    [enrichedExams]
  );

  const uniqueRombel = useMemo(() => {
    const map = new Map();
    enrichedExams.forEach((exam) => {
      (exam.daftar_kelas || []).forEach((cls) => {
        if (filterTingkat === 'ALL' || String(cls.tingkat) === String(filterTingkat)) {
          map.set(String(cls.id), cls);
        }
      });
    });
    return Array.from(map.values()).sort((a, b) =>
      String(a.nama_kelas).localeCompare(String(b.nama_kelas), 'id', { numeric: true })
    );
  }, [enrichedExams, filterTingkat]);

  // Logika Filter Data
  const filteredExams = useMemo(() => {
    return enrichedExams.filter((exam) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        (exam.judul && exam.judul.toLowerCase().includes(q)) ||
        (exam.mapel && exam.mapel.toLowerCase().includes(q)) ||
        (exam.guru && exam.guru.toLowerCase().includes(q)) ||
        (exam.kelas_label && exam.kelas_label.toLowerCase().includes(q));

      const tingkatList = (exam.daftar_tingkat || []).map(String);
      const matchTingkat =
        filterTingkat === 'ALL' || tingkatList.includes(String(filterTingkat));

      const kelasIdList = (exam.daftar_kelas || []).map((c) => String(c.id));
      const matchRombel =
        filterRombel === 'ALL' || kelasIdList.includes(String(filterRombel));

      const matchMapel = filterMapel === 'ALL' || exam.mapel === filterMapel;

      const total = Number(exam.total_peserta) || 0;
      const selesai = Number(exam.selesai) || 0;
      const isSelesaiSemua = total > 0 && selesai === total;
      const isBelumUjian = total === 0;

      let matchStatus = true;
      if (filterStatus === 'SELESAI') matchStatus = isSelesaiSemua;
      if (filterStatus === 'PROSES') matchStatus = !isSelesaiSemua && !isBelumUjian;
      if (filterStatus === 'BELUM') matchStatus = isBelumUjian;
      if (filterStatus === 'PENDING_ESSAY') {
        matchStatus = exam.jumlah_soal_essay > 0 && exam.siswa_belum_dikoreksi > 0;
      }

      return matchSearch && matchTingkat && matchRombel && matchMapel && matchStatus;
    });
  }, [enrichedExams, searchTerm, filterTingkat, filterRombel, filterMapel, filterStatus]);

  // Ringkasan Statistik Dinamis
  const summaryStats = useMemo(() => {
    const totalUjian = filteredExams.length;
    const totalPeserta = filteredExams.reduce((acc, e) => acc + (Number(e.total_peserta) || 0), 0);
    const totalSelesai = filteredExams.reduce((acc, e) => acc + (Number(e.selesai) || 0), 0);
    const persentase = totalPeserta > 0 ? Math.round((totalSelesai / totalPeserta) * 100) : 0;
    const totalPendingEssay = filteredExams.reduce(
      (acc, e) => acc + (Number(e.siswa_belum_dikoreksi) || 0),
      0
    );
    return { totalUjian, totalPeserta, totalSelesai, persentase, totalPendingEssay };
  }, [filteredExams]);

  const activeFilterCount = [
    filterTingkat !== 'ALL',
    filterRombel !== 'ALL',
    filterMapel !== 'ALL',
    filterStatus !== 'ALL'
  ].filter(Boolean).length;

  // Styling standar Excel (xlsx-js-style)
  const excelStyles = {
    title: {
      font: { name: 'Arial', sz: 14, bold: true, color: { rgb: '1E293B' } },
      alignment: { horizontal: 'left', vertical: 'center' }
    },
    subtitle: {
      font: { name: 'Arial', sz: 10, italic: true, color: { rgb: '475569' } },
      alignment: { horizontal: 'left', vertical: 'center' }
    },
    header: {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '1E293B' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: {
        top: { style: 'thin', color: { rgb: 'CBD5E1' } },
        bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
        right: { style: 'thin', color: { rgb: 'CBD5E1' } }
      }
    },
    cellCenter: {
      font: { name: 'Arial', sz: 10, color: { rgb: '1E293B' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: {
        top: { style: 'thin', color: { rgb: 'E2E8F0' } },
        bottom: { style: 'thin', color: { rgb: 'E2E8F0' } },
        left: { style: 'thin', color: { rgb: 'E2E8F0' } },
        right: { style: 'thin', color: { rgb: 'E2E8F0' } }
      }
    },
    cellLeft: {
      font: { name: 'Arial', sz: 10, color: { rgb: '1E293B' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: {
        top: { style: 'thin', color: { rgb: 'E2E8F0' } },
        bottom: { style: 'thin', color: { rgb: 'E2E8F0' } },
        left: { style: 'thin', color: { rgb: 'E2E8F0' } },
        right: { style: 'thin', color: { rgb: 'E2E8F0' } }
      }
    }
  };

  // Fungsi Export Rekap Daftar Ujian ke Excel (.xlsx)
  const handleExportDaftarExcel = () => {
    if (filteredExams.length === 0) {
      return notifyWarning('Tidak ada data ujian untuk diekspor!');
    }

    const wsData = [
      [{ v: 'REKAPITULASI DAFTAR HASIL UJIAN', s: excelStyles.title }],
      [{ v: `Tahun Ajaran: ${activeSettings.tahun_ajaran} | Jenis Ujian: ${activeSettings.tipe_ujian}`, s: excelStyles.subtitle }],
      [],
      [
        { v: 'No', s: excelStyles.header },
        { v: 'Mata Pelajaran', s: excelStyles.header },
        { v: 'Judul Ujian', s: excelStyles.header },
        { v: 'Kelas Peserta', s: excelStyles.header },
        { v: 'Guru Pengampu', s: excelStyles.header },
        { v: 'Tanggal Ujian', s: excelStyles.header },
        { v: 'Durasi (Menit)', s: excelStyles.header },
        { v: 'Total Peserta', s: excelStyles.header },
        { v: 'Sudah Selesai', s: excelStyles.header },
        { v: 'Status Pelaksanaan', s: excelStyles.header }
      ]
    ];

    filteredExams.forEach((exam, idx) => {
      const total = Number(exam.total_peserta) || 0;
      const selesai = Number(exam.selesai) || 0;
      const isDone = total > 0 && selesai === total;
      const statusLabel =
        total === 0 ? 'Belum Mulai' : isDone ? 'Selesai Semua' : 'Sedang Berjalan';

      const statusStyle = {
        ...excelStyles.cellCenter,
        font: {
          name: 'Arial',
          sz: 10,
          bold: true,
          color: { rgb: isDone ? '047857' : total === 0 ? '64748B' : 'B45309' }
        },
        fill: {
          fgColor: { rgb: isDone ? 'ECFDF5' : total === 0 ? 'F8FAFC' : 'FFFBEB' }
        }
      };

      wsData.push([
        { v: idx + 1, s: excelStyles.cellCenter },
        { v: exam.mapel || '-', s: excelStyles.cellLeft },
        { v: exam.judul || '-', s: excelStyles.cellLeft },
        { v: exam.kelas_label || '-', s: excelStyles.cellLeft },
        { v: exam.guru || '-', s: excelStyles.cellLeft },
        { v: formatTanggal(exam.tanggal), s: excelStyles.cellCenter },
        { v: Number(exam.durasi) || 0, s: excelStyles.cellCenter },
        { v: total, s: excelStyles.cellCenter },
        { v: selesai, s: excelStyles.cellCenter },
        { v: statusLabel, s: statusStyle }
      ]);
    });

    const worksheet = XLSX.utils.aoa_to_sheet(wsData);
    worksheet['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 9 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 9 } }
    ];
    worksheet['!cols'] = [
      { wch: 5 },
      { wch: 24 },
      { wch: 28 },
      { wch: 22 },
      { wch: 26 },
      { wch: 16 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 }
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Daftar Hasil Ujian');

    const safeExamName = (activeSettings.kode_ujian || activeSettings.tipe_ujian || 'Ujian')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `Rekap_Daftar_Ujian_${safeExamName}_${new Date().toISOString().split('T')[0]}.xlsx`;

    XLSX.writeFile(workbook, fileName);
    notifySuccess('Rekap daftar ujian berhasil diekspor ke Excel!');
  };

  // Fungsi Download Excel Hasil per Ujian
  const handleDownloadExcelPerUjian = async (exam) => {
    try {
      setDownloadingId(exam.id);
      const response = await api.get(`/api/admin/hasil/kelas/${exam.id}`);

      if (response.data?.success) {
        const siswaList = response.data.data?.siswa || [];
        const stats = response.data.data?.statistik || {};

        if (siswaList.length === 0) {
          notifyWarning(`Belum ada siswa yang menyelesaikan ujian "${exam.judul}".`);
          return;
        }

        const wsData = [
          [{ v: `DAFTAR NILAI HASIL UJIAN - ${(exam.mapel || exam.judul).toUpperCase()}`, s: excelStyles.title }],
          [{ v: `Tahun Ajaran: ${activeSettings.tahun_ajaran} | Jenis Ujian: ${activeSettings.tipe_ujian} | KKM: ${stats.kkm_digunakan || 75}`, s: excelStyles.subtitle }],
          [],
          [
            { v: 'Peringkat', s: excelStyles.header },
            { v: 'NIS', s: excelStyles.header },
            { v: 'Nama Siswa', s: excelStyles.header },
            { v: 'Kelas', s: excelStyles.header },
            { v: 'Benar', s: excelStyles.header },
            { v: 'Salah', s: excelStyles.header },
            { v: 'Nilai Akhir', s: excelStyles.header },
            { v: 'Status', s: excelStyles.header }
          ]
        ];

        siswaList.forEach((s) => {
          const isLulus = String(s.status || '').toUpperCase() === 'LULUS';
          const statusLabel = isLulus ? 'LULUS' : 'REMEDIAL';
          const statusStyle = {
            ...excelStyles.cellCenter,
            font: {
              name: 'Arial',
              sz: 10,
              bold: true,
              color: { rgb: isLulus ? '047857' : 'BE123C' }
            },
            fill: {
              fgColor: { rgb: isLulus ? 'ECFDF5' : 'FFF1F2' }
            }
          };

          wsData.push([
            { v: s.rank, s: excelStyles.cellCenter },
            { v: s.nis || '-', s: excelStyles.cellCenter },
            { v: s.nama, s: excelStyles.cellLeft },
            { v: s.kelas || '-', s: excelStyles.cellCenter },
            { v: Number(s.jumlah_benar || 0), s: excelStyles.cellCenter },
            { v: Number(s.jumlah_salah || 0), s: excelStyles.cellCenter },
            { v: Number(s.nilai_akhir || 0), s: { ...excelStyles.cellCenter, font: { name: 'Arial', sz: 10, bold: true } } },
            { v: statusLabel, s: statusStyle }
          ]);
        });

        const worksheet = XLSX.utils.aoa_to_sheet(wsData);
        worksheet['!merges'] = [
          { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
          { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } }
        ];
        worksheet['!cols'] = [
          { wch: 11 },
          { wch: 16 },
          { wch: 32 },
          { wch: 13 },
          { wch: 10 },
          { wch: 10 },
          { wch: 14 },
          { wch: 14 }
        ];

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Hasil Ujian');

        const safeTitle = (exam.mapel || exam.judul).replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, '_');
        const fileName = `Hasil_${safeTitle}_${new Date().toISOString().split('T')[0]}.xlsx`;

        XLSX.writeFile(workbook, fileName);
        notifySuccess(`Hasil ujian "${exam.mapel}" berhasil diunduh!`);
      }
    } catch (error) {
      console.error('Gagal download excel:', error);
      notifyError('Terjadi kesalahan saat mengunduh file Excel.');
    } finally {
      setDownloadingId(null);
    }
  };

  const resetAllFilters = () => {
    setSearchTerm('');
    setFilterTingkat('ALL');
    setFilterRombel('ALL');
    setFilterMapel('ALL');
    setFilterStatus('ALL');
  };

  return (
    <div className="w-full font-sans text-slate-800">
      {/* ====================================================================
          HEADER & KARTU PERIODE AKTIF (SELARAS DENGAN ANALISISSOAL.JSX)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Hasil Ujian &amp; Evaluasi
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Pantau hasil nilai peserta ujian, progres pengerjaan, koreksi esai, dan analisis butir soal pada periode aktif.
          </p>
        </div>

        {/* Kartu Tahun Ajaran & Jenis Ujian Aktif */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto">
          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-indigo-100 p-2 rounded-lg text-indigo-600 shrink-0">
              <Calendar size={20} />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                TAHUN AJARAN AKTIF
              </span>
              <span className="text-sm font-bold text-indigo-900 truncate">
                {activeSettings.tahun_ajaran}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-emerald-100 p-2 rounded-lg text-emerald-700 shrink-0">
              <ClipboardCheck size={20} />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                JENIS UJIAN AKTIF
              </span>
              <span className="text-sm font-bold text-emerald-800 truncate">
                {activeSettings.tipe_ujian}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          BARIS AKSI: REKAP MATRIKS & EXPORT EXCEL (RAPI & SEJAJAR)
      ==================================================================== */}
      <div className="flex flex-wrap items-center justify-end gap-2.5 mb-5">
        <button
          type="button"
          onClick={() => navigate('/hasil/kehadiran', { state: { defaultTab: 'global' } })}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl transition text-xs font-bold shadow-sm whitespace-nowrap"
        >
          <Table2 size={15} className="shrink-0" />
          <span>Rekap Matriks</span>
        </button>

        <button
          type="button"
          onClick={handleExportDaftarExcel}
          disabled={loading}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl transition text-xs font-bold shadow-sm whitespace-nowrap"
        >
          <FileSpreadsheet size={15} className="shrink-0" />
          <span>Export Excel</span>
        </button>
      </div>

      {/* KARTU RINGKASAN STATISTIK */}
      {!loading && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <Layers size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Jadwal Ujian</p>
              <p className="text-lg font-extrabold text-slate-800">{summaryStats.totalUjian} Mapel</p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Users size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Peserta Masuk</p>
              <p className="text-lg font-extrabold text-slate-800">{summaryStats.totalPeserta} Siswa</p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <CheckCircle size={20} />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Sudah Selesai Ujian</p>
              <div className="flex items-baseline gap-2">
                <p className="text-lg font-extrabold text-emerald-700">{summaryStats.totalSelesai} Siswa</p>
                <span className="text-xs font-bold text-slate-400">({summaryStats.persentase}%)</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SEARCH BAR, VIEW TOGGLE & FILTER */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-6">
        <div className="flex flex-col md:flex-row gap-3 justify-between items-center">
          {/* Input Pencarian */}
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3.5 top-2.5 text-slate-400" size={17} />
            <input
              type="text"
              placeholder="Cari mata pelajaran, kelas, atau guru pengampu..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs sm:text-sm focus:bg-white focus:ring-2 focus:ring-indigo-400 outline-none transition"
            />
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end">
            {/* Tombol Filter */}
            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold border transition ${
                showFilters || activeFilterCount > 0
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Filter size={15} />
              <span>Filter</span>
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-indigo-900 text-white text-[10px]">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"
                title="Reset semua filter"
              >
                <RotateCcw size={14} />
              </button>
            )}

            {/* View Toggle (Card vs Table) */}
            <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('card')}
                className={`p-1.5 rounded-md transition flex items-center gap-1.5 text-xs font-bold ${
                  viewMode === 'card'
                    ? 'bg-white text-indigo-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Tampilan Kartu"
              >
                <LayoutGrid size={15} />
                <span className="hidden sm:inline">Kartu</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-md transition flex items-center gap-1.5 text-xs font-bold ${
                  viewMode === 'table'
                    ? 'bg-white text-indigo-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Tampilan Tabel"
              >
                <List size={15} />
                <span className="hidden sm:inline">Tabel</span>
              </button>
            </div>
          </div>
        </div>

        {/* Panel Filter Lanjutan (Tingkat, Rombel, Mapel, Status) */}
        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 mt-4 border-t border-slate-100">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Tingkat Kelas</label>
              <select
                value={filterTingkat}
                onChange={(e) => setFilterTingkat(e.target.value)}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
              >
                <option value="ALL">Semua Tingkat</option>
                <option value="7">Kelas 7</option>
                <option value="8">Kelas 8</option>
                <option value="9">Kelas 9</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Rombel / Kelas</label>
              <select
                value={filterRombel}
                onChange={(e) => setFilterRombel(e.target.value)}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
              >
                <option value="ALL">Semua Rombel</option>
                {uniqueRombel.map((cls) => (
                  <option key={cls.id} value={String(cls.id)}>
                    {cls.nama_kelas}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Mata Pelajaran</label>
              <select
                value={filterMapel}
                onChange={(e) => setFilterMapel(e.target.value)}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
              >
                <option value="ALL">Semua Mapel</option>
                {uniqueMapel.map((mapel, i) => (
                  <option key={i} value={mapel}>{mapel}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Status Pelaksanaan</label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
              >
                <option value="ALL">Semua Status</option>
                <option value="SELESAI">Selesai Semua</option>
                <option value="PROSES">Sedang Berjalan</option>
                <option value="BELUM">Belum Ada Peserta</option>
                <option value="PENDING_ESSAY">Perlu Koreksi Esai</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* KONTEN UTAMA */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-xl border border-slate-200 shadow-sm">
          <div className="w-9 h-9 border-4 border-indigo-200 border-t-indigo-800 rounded-full animate-spin mb-3"></div>
          <p className="text-slate-500 text-xs sm:text-sm font-medium">Memuat daftar hasil ujian...</p>
        </div>
      ) : filteredExams.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-12 text-center">
          <AlertCircle className="w-11 h-11 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-700">Tidak Ada Data Ujian</h3>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            Belum ada ujian ditemukan untuk periode <strong>{activeSettings.tipe_ujian}</strong> ({activeSettings.tahun_ajaran}).
          </p>
          {(searchTerm || activeFilterCount > 0) && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-4 px-4 py-2 bg-indigo-50 text-indigo-800 text-xs font-bold rounded-lg hover:bg-indigo-100 transition"
            >
              Reset Filter Pencarian
            </button>
          )}
        </div>
      ) : viewMode === 'card' ? (
        /* ==================== MODE 1: CARD VIEW ==================== */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredExams.map((exam) => {
            const total = Number(exam.total_peserta) || 0;
            const selesai = Number(exam.selesai) || 0;
            const persentaseSelesai = total > 0 ? Math.round((selesai / total) * 100) : 0;
            const isSelesaiSemua = total > 0 && selesai === total;
            const hasEssay = exam.jumlah_soal_essay > 0;
            const hasPendingEssay = hasEssay && exam.siswa_belum_dikoreksi > 0;

            return (
              <div
                key={exam.id}
                className="bg-white rounded-xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group"
              >
                <div className="p-5">
                  <div className="flex justify-between items-start gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-100">
                        <BookOpen size={13} />
                        {exam.mapel || 'Umum'}
                      </span>
                      {exam.tipe_ujian && (
                        <span className="px-2 py-1 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600">
                          {exam.tipe_ujian}
                        </span>
                      )}
                      {hasEssay && (
                        <span
                          className={`px-2 py-1 rounded-md text-[10px] font-bold ${
                            hasPendingEssay
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {hasPendingEssay
                            ? `Esai: ${exam.siswa_belum_dikoreksi} Perlu Koreksi`
                            : `${exam.jumlah_soal_essay} Esai (Selesai)`}
                        </span>
                      )}
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                        isSelesaiSemua
                          ? 'bg-emerald-100 text-emerald-700'
                          : total === 0
                            ? 'bg-slate-100 text-slate-500'
                            : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {isSelesaiSemua ? 'Selesai Semua' : total === 0 ? 'Belum Mulai' : 'Berjalan'}
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-slate-900 mb-1 line-clamp-1 group-hover:text-indigo-800 transition-colors">
                    {exam.judul}
                  </h3>
                  <p className="text-xs text-slate-500 mb-3">
                    Guru: <span className="font-semibold text-slate-700">{exam.guru || 'Admin'}</span>
                  </p>

                  {/* Badge Rombel Peserta */}
                  <div className="flex flex-wrap gap-1 mb-4">
                    {(exam.daftar_kelas || []).length > 0 ? (
                      exam.daftar_kelas.map((cls) => (
                        <span
                          key={cls.id}
                          className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-semibold"
                        >
                          {cls.nama_kelas}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">Kelas belum ditentukan</span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-100 mb-4">
                    <div className="flex items-center gap-1.5">
                      <Calendar size={14} className="text-slate-400 shrink-0" />
                      <span>{formatTanggal(exam.tanggal)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock size={14} className="text-slate-400 shrink-0" />
                      <span>{exam.durasi} Menit</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center text-xs mb-1.5">
                      <span className="font-medium text-slate-600 flex items-center gap-1.5">
                        <Users size={14} className="text-indigo-600" />
                        Peserta Selesai
                      </span>
                      <span className="font-bold text-slate-800">
                        {selesai} / {total} ({persentaseSelesai}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                      <div
                        className={`h-2 rounded-full transition-all duration-500 ${
                          isSelesaiSemua ? 'bg-emerald-500' : 'bg-indigo-600'
                        }`}
                        style={{ width: `${persentaseSelesai}%` }}
                      ></div>
                    </div>
                  </div>
                </div>

                {/* Tombol Aksi Card */}
                <div className="bg-slate-50 px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigate('/hasil/kehadiran', { state: { selectedExamId: exam.id } })}
                    className="p-2 text-amber-600 hover:bg-amber-50 rounded-lg border border-transparent hover:border-amber-200 transition"
                    title="Cek Kehadiran & Status Siswa"
                  >
                    <CheckCircle size={17} />
                  </button>

                  {hasEssay && (
                    <button
                      type="button"
                      onClick={() => navigate(`/hasil/koreksi-essay/${exam.id}`)}
                      className={`p-2 rounded-lg border transition ${
                        hasPendingEssay
                          ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                          : 'text-slate-600 hover:text-amber-800 hover:bg-amber-50 border-transparent hover:border-amber-200'
                      }`}
                      title="Koreksi & Penilaian Soal Esai"
                    >
                      <Edit3 size={17} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => navigate(`/hasil/analisis/${exam.id}`)}
                    className="p-2 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg border border-transparent hover:border-indigo-100 transition"
                    title="Analisis Butir Soal"
                  >
                    <BarChart2 size={17} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadExcelPerUjian(exam)}
                    disabled={downloadingId === exam.id}
                    className="p-2 text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg border border-transparent hover:border-emerald-100 transition disabled:opacity-50"
                    title="Download Hasil Excel"
                  >
                    {downloadingId === exam.id ? (
                      <div className="w-4 h-4 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <Download size={17} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate(`/hasil/kelas/${exam.id}`)}
                    className="flex-1 flex items-center justify-center gap-1.5 bg-indigo-900 hover:bg-indigo-800 text-white py-2 px-3 rounded-lg text-xs font-bold transition shadow-xs"
                  >
                    <Eye size={15} />
                    <span>Lihat Hasil</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ==================== MODE 2: TABLE VIEW ==================== */
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold tracking-wider">
                  <th className="py-3.5 px-4 text-center w-12">No</th>
                  <th className="py-3.5 px-4">Mata Pelajaran &amp; Guru</th>
                  <th className="py-3.5 px-4">Rombel Peserta</th>
                  <th className="py-3.5 px-4">Tanggal &amp; Waktu</th>
                  <th className="py-3.5 px-4 w-48">Progres Peserta</th>
                  <th className="py-3.5 px-4 text-center">Status</th>
                  <th className="py-3.5 px-4 text-center w-60">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExams.map((exam, index) => {
                  const total = Number(exam.total_peserta) || 0;
                  const selesai = Number(exam.selesai) || 0;
                  const persentaseSelesai = total > 0 ? Math.round((selesai / total) * 100) : 0;
                  const isSelesaiSemua = total > 0 && selesai === total;
                  const hasEssay = exam.jumlah_soal_essay > 0;
                  const hasPendingEssay = hasEssay && exam.siswa_belum_dikoreksi > 0;

                  return (
                    <tr key={exam.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4 text-center font-medium text-slate-500">
                        {index + 1}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="inline-block px-2 py-0.5 bg-indigo-50 text-indigo-800 font-bold text-[11px] rounded">
                            {exam.mapel || 'Umum'}
                          </span>
                          {exam.tipe_ujian && (
                            <span className="inline-block px-1.5 py-0.5 bg-slate-100 text-slate-600 font-semibold text-[10px] rounded">
                              {exam.tipe_ujian}
                            </span>
                          )}
                          {hasEssay && (
                            <span
                              className={`inline-block px-1.5 py-0.5 font-bold text-[10px] rounded ${
                                hasPendingEssay
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {hasPendingEssay
                                ? `Koreksi Esai (${exam.siswa_belum_dikoreksi})`
                                : `${exam.jumlah_soal_essay} Esai`}
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-slate-800 text-sm">{exam.judul}</div>
                        <div className="text-[11px] text-slate-500">Pengampu: {exam.guru || 'Admin'}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1 max-w-[200px]">
                          {(exam.daftar_kelas || []).length > 0 ? (
                            exam.daftar_kelas.map((cls) => (
                              <span
                                key={cls.id}
                                className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold"
                              >
                                {cls.nama_kelas}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-600">
                        <div className="flex items-center gap-1.5 font-medium">
                          <Calendar size={13} className="text-slate-400" />
                          <span>{formatTanggal(exam.tanggal)}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1">
                          <Clock size={12} />
                          <span>{exam.durasi} Menit</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex justify-between text-[11px] font-bold text-slate-700 mb-1">
                          <span>{selesai} / {total} Siswa</span>
                          <span>{persentaseSelesai}%</span>
                        </div>
                        <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-1.5 rounded-full ${
                              isSelesaiSemua ? 'bg-emerald-500' : 'bg-indigo-600'
                            }`}
                            style={{ width: `${persentaseSelesai}%` }}
                          ></div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            isSelesaiSemua
                              ? 'bg-emerald-100 text-emerald-700'
                              : total === 0
                                ? 'bg-slate-100 text-slate-500'
                                : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {isSelesaiSemua ? 'Selesai Semua' : total === 0 ? 'Belum Mulai' : 'Berjalan'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate('/hasil/kehadiran', { state: { selectedExamId: exam.id } })}
                            className="w-8 h-8 flex items-center justify-center text-amber-600 bg-amber-50 hover:bg-amber-100 rounded-lg transition"
                            title="Cek Kehadiran"
                          >
                            <CheckCircle size={15} />
                          </button>

                          {hasEssay && (
                            <button
                              type="button"
                              onClick={() => navigate(`/hasil/koreksi-essay/${exam.id}`)}
                              className={`w-8 h-8 flex items-center justify-center rounded-lg transition ${
                                hasPendingEssay
                                  ? 'bg-amber-200 hover:bg-amber-300 text-amber-950'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800'
                              }`}
                              title="Koreksi & Penilaian Soal Esai"
                            >
                              <Edit3 size={15} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => navigate(`/hasil/analisis/${exam.id}`)}
                            className="w-8 h-8 flex items-center justify-center text-slate-600 bg-slate-100 hover:bg-indigo-100 hover:text-indigo-700 rounded-lg transition"
                            title="Analisis Butir Soal"
                          >
                            <BarChart2 size={15} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadExcelPerUjian(exam)}
                            disabled={downloadingId === exam.id}
                            className="w-8 h-8 flex items-center justify-center text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition disabled:opacity-50"
                            title="Download Excel"
                          >
                            {downloadingId === exam.id ? (
                              <div className="w-3.5 h-3.5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
                            ) : (
                              <Download size={15} />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => navigate(`/hasil/kelas/${exam.id}`)}
                            className="h-8 flex items-center gap-1 bg-indigo-900 hover:bg-indigo-800 text-white px-2.5 rounded-lg text-xs font-bold transition shadow-xs whitespace-nowrap"
                          >
                            <Eye size={13} />
                            <span>Hasil</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default DaftarHasilUjian;