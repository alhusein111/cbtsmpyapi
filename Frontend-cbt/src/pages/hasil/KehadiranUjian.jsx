import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, CheckCircle2, Clock, AlertCircle, FileSpreadsheet, 
  Search, Filter, Calendar, BookOpen, Layers, ChevronLeft, ChevronRight,
  ArrowUpDown, ArrowUp, ArrowDown, LayoutGrid, ListChecks, AlertTriangle
} from 'lucide-react';
import api from '../../api/axiosConfig';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';

// Helper: Kamus Otomatis Singkatan/Inisial Mapel (tanpa perlu ubah tabel subjects)
const getInisialMapel = (namaMapel = '') => {
  const upper = namaMapel.toUpperCase().trim();
  const kamus = {
    'PENDIDIKAN AGAMA ISLAM': 'PAI',
    'PENDIDIKAN AGAMA ISLAM DAN BUDI PEKERTI': 'PAI',
    'PENDIDIKAN PANCASILA': 'PPKN',
    'PENDIDIKAN PANCASILA DAN KEWARGANEGARAAN': 'PPKN',
    'PPKN': 'PPKN',
    'BAHASA INDONESIA': 'B.IND',
    'BAHASA INGGRIS': 'B.ING',
    'BAHASA SUNDA': 'B.SUN',
    'BAHASA ARAB': 'B.ARB',
    'MATEMATIKA': 'MTK',
    'ILMU PENGETAHUAN ALAM': 'IPA',
    'ILMU PENGETAHUAN SOSIAL': 'IPS',
    'INFORMATIKA': 'INF',
    'TEKNOLOGI INFORMASI DAN KOMUNIKASI': 'TIK',
    'SENI BUDAYA': 'SBK',
    'SENI RUPA': 'SENI',
    'PENDIDIKAN JASMANI OLAHRAGA DAN KESEHATAN': 'PJOK',
    'PJOK': 'PJOK',
    'PRAKARYA': 'PKY',
    'BIMBINGAN KONSELING': 'BK',
    'TAHFIDZ': 'THFZ',
    'AQIDAH AKHLAK': 'AQD',
    'FIQIH': 'FQH',
    'AL-QURAN HADITS': 'QRH',
    'SEJARAH KEBUDAYAAN ISLAM': 'SKI'
  };

  if (kamus[upper]) return kamus[upper];

  const words = upper.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    return words.map(w => w[0]).join('').substring(0, 5);
  }
  return upper.substring(0, 5);
};

// Komponen indikator sortir pada header tabel
const SortIcon = ({ columnKey, sortConfig }) => {
  if (sortConfig.key !== columnKey) {
    return <ArrowUpDown size={13} className="text-slate-400 opacity-60 shrink-0" />;
  }
  return sortConfig.direction === 'asc' 
    ? <ArrowUp size={13} className="text-indigo-600 shrink-0" /> 
    : <ArrowDown size={13} className="text-indigo-600 shrink-0" />;
};

const KehadiranUjian = () => {
  // Mode Tab: 'matriks_global' (model REKAP PSAS) | 'per_mapel' (monitoring per mapel)
  const [activeTab, setActiveTab] = useState('matriks_global');

  // Data master jadwal ujian dari API
  const [daftarUjian, setDaftarUjian] = useState([]);
  const [loadingUjian, setLoadingUjian] = useState(true);

  // Filter Global (Tahun Ajaran & Jenis Ujian)
  const activeYearId = localStorage.getItem('activeYearId') || '';
  const activeYearText = localStorage.getItem('activeYearText') || 'Semua Tahun Ajaran';
  const [filterJenisUjian, setFilterJenisUjian] = useState('');

  // =========================================================================
  // STATE UNTUK TAB 1: MONITORING PER MATA PELAJARAN
  // =========================================================================
  const [selectedExamId, setSelectedExamId] = useState('');
  const [infoUjian, setInfoUjian] = useState(null);
  const [dataPeserta, setDataPeserta] = useState([]);
  const [loadingPeserta, setLoadingPeserta] = useState(false);

  const [filterKelasTab1, setFilterKelasTab1] = useState('Semua');
  const [filterStatusTab1, setFilterStatusTab1] = useState('Semua');
  const [searchTab1, setSearchTab1] = useState('');
  const [sortTab1, setSortTab1] = useState({ key: 'kelas', direction: 'asc' });
  const [pageTab1, setPageTab1] = useState(1);
  const [limitTab1, setLimitTab1] = useState(15);

  // =========================================================================
  // STATE UNTUK TAB 2: REKAP MATRIKS GLOBAL (MODEL REKAP PSAS)
  // =========================================================================
  const [mapelList, setMapelList] = useState([]);
  const [siswaMatriks, setSiswaMatriks] = useState([]);
  const [loadingMatriks, setLoadingMatriks] = useState(false);

  const [filterKelasTab2, setFilterKelasTab2] = useState('Semua');
  const [filterKondisiTab2, setFilterKondisiTab2] = useState('Semua');
  const [searchTab2, setSearchTab2] = useState('');
  const [sortTab2, setSortTab2] = useState({ key: 'kelas', direction: 'asc' });
  const [pageTab2, setPageTab2] = useState(1);
  const [limitTab2, setLimitTab2] = useState(15);

  // 1. Inisialisasi daftar jadwal ujian & jenis ujian aktif (PSAS)
  useEffect(() => {
    const initData = async () => {
      try {
        setLoadingUjian(true);
        const [resUjian, resSetting] = await Promise.all([
          api.get('/api/admin/hasil/daftar-ujian'),
          api.get('/api/settings/aktif').catch(() => ({ data: { success: false } }))
        ]);

        let listUjian = [];
        if (resUjian.data.success) {
          listUjian = resUjian.data.data || [];
          if (activeYearId) {
            listUjian = listUjian.filter(u => String(u.academic_year_id) === String(activeYearId));
          }
          setDaftarUjian(listUjian);
        }

        let defaultJenis = '';
        if (resSetting.data?.success && resSetting.data?.data?.tipe_ujian) {
          defaultJenis = resSetting.data.data.tipe_ujian;
          setFilterJenisUjian(defaultJenis);
        }

        const ujianCocok = defaultJenis 
          ? listUjian.filter(u => u.tipe_ujian === defaultJenis) 
          : listUjian;

        if (ujianCocok.length > 0) {
          setSelectedExamId(String(ujianCocok[0].id));
        }
      } catch (error) {
        console.error('Gagal memuat daftar ujian:', error);
        toast.error('Gagal memuat daftar jadwal ujian.');
      } finally {
        setLoadingUjian(false);
      }
    };

    initData();
  }, [activeYearId]);

  const listJenisUjianUnik = useMemo(() => {
    return [...new Set(daftarUjian.map(u => u.tipe_ujian))].filter(Boolean);
  }, [daftarUjian]);

  const filteredDaftarUjian = useMemo(() => {
    if (!filterJenisUjian) return daftarUjian;
    return daftarUjian.filter(u => u.tipe_ujian === filterJenisUjian);
  }, [daftarUjian, filterJenisUjian]);

  const handleChangeJenisUjian = (newJenis) => {
    setFilterJenisUjian(newJenis);
    const listBaru = newJenis ? daftarUjian.filter(u => u.tipe_ujian === newJenis) : daftarUjian;
    if (listBaru.length > 0) {
      setSelectedExamId(String(listBaru[0].id));
    } else {
      setSelectedExamId('');
      setDataPeserta([]);
      setInfoUjian(null);
    }
  };

  // 2. Fetch Data Tab 1 (Per Mapel)
  useEffect(() => {
    const fetchKehadiran = async () => {
      if (!selectedExamId) return;
      try {
        setLoadingPeserta(true);
        const response = await api.get(`/api/admin/hasil/kehadiran/${selectedExamId}`);
        if (response.data.success) {
          setInfoUjian(response.data.data.info_ujian);
          setDataPeserta(response.data.data.peserta);
          setFilterKelasTab1('Semua');
          setFilterStatusTab1('Semua');
          setSearchTab1('');
          setPageTab1(1);
        }
      } catch (error) {
        console.error('Gagal memuat kehadiran peserta:', error);
      } finally {
        setLoadingPeserta(false);
      }
    };
    fetchKehadiran();
  }, [selectedExamId]);

  // 3. Fetch Data Tab 2 (Matriks Global)
  useEffect(() => {
    const fetchMatriksGlobal = async () => {
      if (loadingUjian) return;
      try {
        setLoadingMatriks(true);
        const params = new URLSearchParams();
        if (activeYearId) params.append('academic_year_id', activeYearId);
        if (filterJenisUjian) params.append('tipe_ujian', filterJenisUjian);

        const response = await api.get(`/api/admin/hasil/rekap-global?${params.toString()}`);
        if (response.data.success) {
          setMapelList(response.data.data.mapel_list || []);
          setSiswaMatriks(response.data.data.siswa_list || []);
          setFilterKelasTab2('Semua');
          setPageTab2(1);
        }
      } catch (error) {
        console.error('Gagal memuat matriks global:', error);
        toast.error('Gagal memuat data rekap matriks global.');
      } finally {
        setLoadingMatriks(false);
      }
    };
    fetchMatriksGlobal();
  }, [activeYearId, filterJenisUjian, loadingUjian]);

  // =========================================================================
  // LOGIKA FILTER, SORTIR & PAGINASI TAB 1
  // =========================================================================
  const handleSortTab1 = (key) => {
    setSortTab1(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const listKelasTab1 = useMemo(() => {
    return [...new Set(dataPeserta.map(p => p.kelas))].filter(Boolean).sort();
  }, [dataPeserta]);

  const { processedTab1, statsTab1 } = useMemo(() => {
    const byKelas = filterKelasTab1 === 'Semua' 
      ? dataPeserta 
      : dataPeserta.filter(p => p.kelas === filterKelasTab1);

    const stats = {
      total_peserta: byKelas.length,
      sudah_selesai: byKelas.filter(p => p.status_kehadiran === 'Sudah Selesai').length,
      belum_submit: byKelas.filter(p => p.status_kehadiran === 'Belum Submit').length,
      belum_ikut: byKelas.filter(p => p.status_kehadiran === 'Belum Ikut Ujian').length,
    };

    const searched = byKelas.filter(p => {
      const matchStatus = filterStatusTab1 === 'Semua' ? true : p.status_kehadiran === filterStatusTab1;
      const q = searchTab1.toLowerCase();
      const matchSearch = 
        (p.nama && p.nama.toLowerCase().includes(q)) ||
        (p.nis && String(p.nis).toLowerCase().includes(q));
      return matchStatus && matchSearch;
    });

    const sorted = [...searched].sort((a, b) => {
      const valA = a[sortTab1.key] ?? '';
      const valB = b[sortTab1.key] ?? '';
      if (valA < valB) return sortTab1.direction === 'asc' ? -1 : 1;
      if (valA > valB) return sortTab1.direction === 'asc' ? 1 : -1;
      return 0;
    });

    return { processedTab1: sorted, statsTab1: stats };
  }, [dataPeserta, filterKelasTab1, filterStatusTab1, searchTab1, sortTab1]);

  const isAllTab1 = limitTab1 === 'ALL';
  const totalPagesTab1 = isAllTab1 ? 1 : (Math.ceil(processedTab1.length / limitTab1) || 1);
  const startIdxTab1 = isAllTab1 ? 0 : (pageTab1 - 1) * limitTab1;
  const paginatedTab1 = isAllTab1 ? processedTab1 : processedTab1.slice(startIdxTab1, startIdxTab1 + limitTab1);

  useEffect(() => { setPageTab1(1); }, [filterKelasTab1, filterStatusTab1, searchTab1, limitTab1]);

  // =========================================================================
  // LOGIKA FILTER, HEADER DINAMIS, SORTIR & PAGINASI TAB 2 (MATRIKS GLOBAL)
  // =========================================================================
  const handleSortTab2 = (key) => {
    setSortTab2(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const listKelasTab2 = useMemo(() => {
    return [...new Set(siswaMatriks.map(s => s.kelas))].filter(Boolean).sort();
  }, [siswaMatriks]);

  const { processedTab2, statsTab2, activeMapelList } = useMemo(() => {
    const byKelas = filterKelasTab2 === 'Semua'
      ? siswaMatriks
      : siswaMatriks.filter(s => s.kelas === filterKelasTab2);

    // Filter kolom mapel secara dinamis: jika pilih kelas tertentu (misal 7A),
    // hanya tampilkan mapel yang memang dijadwalkan untuk kelas tersebut
    const visibleMapels = filterKelasTab2 === 'Semua'
      ? mapelList
      : mapelList.filter(m =>
          byKelas.some(s => s.nilai_mapel[m.subject_id] && s.nilai_mapel[m.subject_id].status !== 'TIDAK_ADA')
        );

    const stats = {
      total_siswa: byKelas.length,
      tuntas_semua: byKelas.filter(s => s.total_bermasalah === 0).length,
      ada_remedial: byKelas.filter(s => s.total_remedial > 0).length,
      ada_belum_ujian: byKelas.filter(s => (s.total_belum_ujian + s.total_belum_submit) > 0).length,
    };

    const filtered = byKelas.filter(s => {
      if (filterKondisiTab2 === 'BERMASALAH' && s.total_bermasalah === 0) return false;
      if (filterKondisiTab2 === 'BELUM_UJIAN' && (s.total_belum_ujian + s.total_belum_submit) === 0) return false;
      if (filterKondisiTab2 === 'REMEDIAL' && s.total_remedial === 0) return false;

      const q = searchTab2.toLowerCase();
      return (
        (s.nama && s.nama.toLowerCase().includes(q)) ||
        (s.nis && String(s.nis).toLowerCase().includes(q))
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      let valA, valB;
      if (sortTab2.key.startsWith('mapel_')) {
        const subId = sortTab2.key.replace('mapel_', '');
        const getScoreWeight = (cell) => {
          if (!cell || cell.status === 'TIDAK_ADA') return -3;
          if (cell.status === 'BELUM_UJIAN') return -2;
          if (cell.status === 'BELUM_SUBMIT') return -1;
          return Number(cell.nilai ?? 0);
        };
        valA = getScoreWeight(a.nilai_mapel[subId]);
        valB = getScoreWeight(b.nilai_mapel[subId]);
      } else {
        valA = a[sortTab2.key] ?? '';
        valB = b[sortTab2.key] ?? '';
      }

      if (valA < valB) return sortTab2.direction === 'asc' ? -1 : 1;
      if (valA > valB) return sortTab2.direction === 'asc' ? 1 : -1;
      return 0;
    });

    return { processedTab2: sorted, statsTab2: stats, activeMapelList: visibleMapels };
  }, [siswaMatriks, mapelList, filterKelasTab2, filterKondisiTab2, searchTab2, sortTab2]);

  const isAllTab2 = limitTab2 === 'ALL';
  const totalPagesTab2 = isAllTab2 ? 1 : (Math.ceil(processedTab2.length / limitTab2) || 1);
  const startIdxTab2 = isAllTab2 ? 0 : (pageTab2 - 1) * limitTab2;
  const paginatedTab2 = isAllTab2 ? processedTab2 : processedTab2.slice(startIdxTab2, startIdxTab2 + limitTab2);

  useEffect(() => { setPageTab2(1); }, [filterKelasTab2, filterKondisiTab2, searchTab2, limitTab2]);

  // =========================================================================
  // FUNGSI EXPORT EXCEL
  // =========================================================================
  const formatWaktu = (dateString) => {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  };

  // Export Tab 1 (Per Mapel)
  const handleExportTab1 = () => {
    if (processedTab1.length === 0) return toast.warning('Tidak ada data untuk diexport!');
    try {
      const namaMapel = infoUjian?.mapel || 'Ujian';
      const jenis = infoUjian?.jenis_ujian || filterJenisUjian || '';
      const labelKelas = filterKelasTab1 === 'Semua' ? 'Semua Kelas' : `Kelas ${filterKelasTab1}`;

      const infoHeader = [
        [`REKAP KEHADIRAN PESERTA UJIAN (${jenis.toUpperCase()})`],
        [`Mata Pelajaran: ${namaMapel}`],
        [`Tahun Ajaran: ${activeYearText} | Kelas: ${labelKelas}`],
        []
      ];
      const tableHeaders = [['No', 'NIS', 'Nama Siswa', 'Kelas', 'Status Kehadiran', 'Keterangan', 'Mulai', 'Selesai']];
      const tableBody = processedTab1.map((s, idx) => [
        idx + 1, s.nis || '-', s.nama || '-', s.kelas || '-',
        s.status_kehadiran, s.keterangan_detail,
        formatWaktu(s.waktu_mulai_pengerjaan), formatWaktu(s.waktu_selesai_pengerjaan)
      ]);

      const ws = XLSX.utils.aoa_to_sheet([...infoHeader, ...tableHeaders, ...tableBody]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `Kehadiran_${filterKelasTab1}`.substring(0, 31));
      XLSX.writeFile(wb, `Kehadiran_${jenis}_${namaMapel.replace(/\s+/g, '_')}.xlsx`);
      toast.success('File Excel berhasil diunduh!');
    } catch (err) {
      toast.error('Gagal mengexport Excel.');
    }
  };

  // Export Tab 2 (Matriks Global Multi-Sheet per Kelas)
  const handleExportTab2 = () => {
    if (processedTab2.length === 0) return toast.warning('Tidak ada data untuk diexport!');
    try {
      const jenis = filterJenisUjian || 'UJIAN';
      const wb = XLSX.utils.book_new();

      const kelasGroups = {};
      processedTab2.forEach(siswa => {
        const kls = siswa.kelas || 'Tanpa_Kelas';
        if (!kelasGroups[kls]) kelasGroups[kls] = [];
        kelasGroups[kls].push(siswa);
      });

      Object.keys(kelasGroups).sort().forEach(namaKelas => {
        const listSiswaKelas = kelasGroups[namaKelas];

        // Ambil mapel khusus untuk kelas ini saja agar kolom Excel per sheet bersih
        const mapelKelasIni = mapelList.filter(m =>
          listSiswaKelas.some(s => s.nilai_mapel[m.subject_id] && s.nilai_mapel[m.subject_id].status !== 'TIDAK_ADA')
        );

        const headerMapel = mapelKelasIni.map(m => getInisialMapel(m.nama_mapel));
        const tableHeaders = [
          'No', 'NIS', 'Nama Siswa', 'Kelas',
          ...headerMapel,
          'Tuntas', 'Remedial', 'Belum Submit', 'Belum Ujian', 'Total Tanggungan'
        ];

        const infoHeader = [
          [`REKAPITULASI ${jenis.toUpperCase()} - KELAS ${namaKelas}`],
          [`Tahun Ajaran: ${activeYearText}`],
          [`Keterangan Sel: Angka = Nilai Selesai | BELUM UJIAN = Belum Masuk | BELUM SUBMIT = Masih Proses`],
          []
        ];

        const bodyRows = listSiswaKelas.map((s, idx) => {
          const mapelCells = mapelKelasIni.map(m => {
            const cell = s.nilai_mapel[m.subject_id];
            if (!cell || cell.status === 'TIDAK_ADA') return '-';
            if (cell.status === 'BELUM_UJIAN') return 'BELUM UJIAN';
            if (cell.status === 'BELUM_SUBMIT') return `BELUM SUBMIT (${cell.label})`;
            if (cell.status === 'REMEDIAL') return `${cell.nilai} (REMED)`;
            return cell.nilai;
          });

          return [
            idx + 1,
            s.nis || '-',
            s.nama || '-',
            s.kelas || '-',
            ...mapelCells,
            s.total_tuntas,
            s.total_remedial,
            s.total_belum_submit,
            s.total_belum_ujian,
            s.total_bermasalah
          ];
        });

        const ws = XLSX.utils.aoa_to_sheet([...infoHeader, tableHeaders, ...bodyRows]);
        const safeSheetName = `Kelas ${namaKelas}`.replace(/[\\/?*[\]]/g, '').substring(0, 31);
        XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
      });

      const suffix = filterKelasTab2 === 'Semua' ? 'Semua_Kelas' : `Kelas_${filterKelasTab2}`;
      XLSX.writeFile(wb, `REKAP_${jenis}_${suffix}.xlsx`);
      toast.success('File Excel Matriks berhasil diunduh!');
    } catch (err) {
      console.error(err);
      toast.error('Gagal mengexport Excel Matriks.');
    }
  };

  return (
    <div className="w-full font-sans text-slate-800">
      
      {/* =====================================================================
          BAGIAN ATAS (IKUT TERGULIR HILANG SAAT SCROLL KE BAWAH)
      ===================================================================== */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-800">
            Monitoring & Rekap Kehadiran Ujian
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Pantau progres peserta ujian per mata pelajaran maupun rekap matriks global untuk susulan/remedial
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          {/* Filter Jenis Ujian (Mengunci PSAS / PSTS / PSAT agar tidak tercampur) */}
          <div className="flex items-center gap-2 bg-white border border-slate-200 px-3 py-2 rounded-xl shadow-sm flex-1 sm:flex-initial">
            <Filter size={15} className="text-indigo-600 shrink-0" />
            <span className="text-xs font-bold text-slate-400 uppercase">Jenis:</span>
            <select
              value={filterJenisUjian}
              onChange={(e) => handleChangeJenisUjian(e.target.value)}
              disabled={loadingUjian}
              className="text-xs font-bold text-indigo-900 bg-transparent outline-none cursor-pointer w-full sm:w-auto"
            >
              <option value="">Semua Jenis</option>
              {listJenisUjianUnik.map((jenis, idx) => (
                <option key={idx} value={jenis}>{jenis}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-white border border-slate-200 px-3.5 py-1.5 rounded-xl shadow-sm flex-1 sm:flex-initial">
            <Calendar size={16} className="text-indigo-600 shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">TAHUN AJARAN</span>
              <span className="text-xs font-bold text-indigo-900 truncate">{activeYearText}</span>
            </div>
          </div>
        </div>
      </div>

      {/* NAVIGASI MODE TAB (IKUT TERGULIR HILANG SAAT SCROLL KE BAWAH) */}
      <div className="grid grid-cols-1 sm:inline-flex gap-2 mb-5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm w-full sm:w-auto">
        <button
          onClick={() => setActiveTab('matriks_global')}
          className={`flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
            activeTab === 'matriks_global'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <LayoutGrid size={16} className="shrink-0" />
          <span>Rekap Matriks Global (Susulan & Remedial)</span>
        </button>

        <button
          onClick={() => setActiveTab('per_mapel')}
          className={`flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
            activeTab === 'per_mapel'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ListChecks size={16} className="shrink-0" />
          <span>Monitoring Per Mata Pelajaran</span>
        </button>
      </div>

      {/* =====================================================================
          KONTEN TAB 2: REKAP MATRIKS GLOBAL (MODEL REKAP PSAS + FREEZE PANES)
      ===================================================================== */}
      {activeTab === 'matriks_global' && (
        <div>
          {/* 4 Kartu Statistik (Ikut tergulir hilang saat scroll ke bawah) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-5">
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Users size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase truncate">Total Siswa</p>
                <p className="text-xl sm:text-2xl font-bold text-slate-800">{statsTab2.total_siswa}</p>
              </div>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-emerald-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-emerald-700 uppercase truncate">Tuntas Semua</p>
                <p className="text-xl sm:text-2xl font-bold text-emerald-600">{statsTab2.tuntas_semua}</p>
              </div>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-amber-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-amber-700 uppercase truncate">Ada Remedial</p>
                <p className="text-xl sm:text-2xl font-bold text-amber-600">{statsTab2.ada_remedial}</p>
              </div>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-rose-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertCircle size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-rose-700 uppercase truncate">Belum Ujian</p>
                <p className="text-xl sm:text-2xl font-bold text-rose-600">{statsTab2.ada_belum_ujian}</p>
              </div>
            </div>
          </div>

          {/* KONTAINER TABEL UTAMA */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
            
            {/* FREEZE LAYER 1: TOOLBAR FILTER & LEGENDA (MENEMPEL DI ATAS SAAT DI-SCROLL) */}
            <div className="sticky top-0 z-30 bg-white rounded-t-2xl border-b border-slate-200 shadow-xs">
              <div className="p-3.5 sm:p-4 bg-slate-50/95 backdrop-blur-xs rounded-t-2xl flex flex-col xl:flex-row justify-between items-stretch xl:items-center gap-3">
                
                {/* Grup Filter Kiri */}
                <div className="grid grid-cols-1 sm:grid-cols-3 xl:flex xl:flex-wrap items-center gap-2.5">
                  {/* Pencarian */}
                  <div className="relative w-full xl:w-52">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Cari nama / NIS..."
                      value={searchTab2}
                      onChange={(e) => setSearchTab2(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  {/* Filter Kelas */}
                  <div className="relative w-full xl:w-40">
                    <Layers size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <select
                      value={filterKelasTab2}
                      onChange={(e) => setFilterKelasTab2(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm font-medium text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                    >
                      <option value="Semua">Semua Kelas</option>
                      {listKelasTab2.map(k => (
                        <option key={k} value={k}>Kelas {k}</option>
                      ))}
                    </select>
                  </div>

                  {/* Filter Kondisi Siswa */}
                  <div className="relative w-full xl:w-56">
                    <Filter size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <select
                      value={filterKondisiTab2}
                      onChange={(e) => setFilterKondisiTab2(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm font-semibold text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                    >
                      <option value="Semua">Semua Siswa</option>
                      <option value="BERMASALAH">⚠️ Siswa Bermasalah</option>
                      <option value="BELUM_UJIAN">🔴 Belum Ujian / Submit</option>
                      <option value="REMEDIAL">🟠 Nilai Remedial (&lt; KKM)</option>
                    </select>
                  </div>
                </div>

                {/* Grup Aksi Kanan (Baris & Export Excel) */}
                <div className="flex items-center justify-between sm:justify-end gap-2.5">
                  <div className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-600">
                    <span>Baris:</span>
                    <select
                      value={limitTab2}
                      onChange={(e) => setLimitTab2(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                      className="border border-slate-300 rounded-lg py-1.5 px-2 bg-white font-medium outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value={15}>15</option>
                      <option value={30}>30</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value="ALL">Semua</option>
                    </select>
                  </div>

                  <button
                    onClick={handleExportTab2}
                    disabled={processedTab2.length === 0}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition text-xs sm:text-sm font-semibold shadow-sm shrink-0"
                  >
                    <FileSpreadsheet size={16} />
                    <span>Export Excel</span>
                  </button>
                </div>
              </div>

              {/* Legenda Warna */}
              <div className="px-4 py-2 bg-white border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] sm:text-xs text-slate-600">
                <span className="font-bold text-slate-700">Keterangan:</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Tuntas (≥ KKM)</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span> Remedial (&lt; KKM)</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span> Belum Submit</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span> Belum Ujian</span>
                {filterKelasTab2 !== 'Semua' && (
                  <span className="ml-auto text-indigo-700 font-semibold">
                    Menampilkan {activeMapelList.length} mapel khusus Kelas {filterKelasTab2}
                  </span>
                )}
              </div>
            </div>

            {/* FREEZE LAYER 2: AREA TABEL SCROLL VERTIKAL & HORIZONTAL */}
            <div className="max-h-[68vh] overflow-auto relative">
              <table className="w-full text-left border-separate border-spacing-0 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 uppercase font-bold select-none">
                    {/* Kolom 1: No (Freeze Desktop) */}
                    <th className="sticky top-0 z-20 md:z-30 md:left-0 bg-slate-100 p-3 text-center w-10 min-w-[40px] border-b border-r border-slate-200">
                      No
                    </th>
                    
                    {/* Kolom 2: NIS (Freeze Desktop) */}
                    <th 
                      onClick={() => handleSortTab2('nis')}
                      className="sticky top-0 z-20 md:z-30 md:left-[40px] bg-slate-100 p-3 cursor-pointer hover:bg-slate-200 transition w-24 min-w-[96px] border-b border-r border-slate-200 whitespace-nowrap"
                    >
                      <div className="flex items-center gap-1">NIS <SortIcon columnKey="nis" sortConfig={sortTab2} /></div>
                    </th>

                    {/* Kolom 3: Nama Siswa (Freeze Mobile di left-0 & Desktop di left-136px) */}
                    <th 
                      onClick={() => handleSortTab2('nama')}
                      className="sticky top-0 left-0 md:left-[136px] z-30 bg-slate-100 p-3 cursor-pointer hover:bg-slate-200 transition w-40 min-w-[150px] max-w-[160px] md:w-52 md:min-w-[208px] md:max-w-[208px] border-b border-r border-slate-300 md:border-slate-200 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] md:shadow-none"
                    >
                      <div className="flex items-center gap-1">Nama Siswa <SortIcon columnKey="nama" sortConfig={sortTab2} /></div>
                    </th>

                    {/* Kolom 4: Kelas (Freeze Desktop di left-344px) */}
                    <th 
                      onClick={() => handleSortTab2('kelas')}
                      className="sticky top-0 z-20 md:z-30 md:left-[344px] bg-slate-100 p-3 cursor-pointer hover:bg-slate-200 transition w-20 min-w-[80px] border-b border-r border-slate-300 whitespace-nowrap md:shadow-[3px_0_6px_-2px_rgba(0,0,0,0.1)]"
                    >
                      <div className="flex items-center gap-1">Kelas <SortIcon columnKey="kelas" sortConfig={sortTab2} /></div>
                    </th>

                    {/* Kolom Dinamis Mata Pelajaran (Sesuai Filter Kelas) */}
                    {activeMapelList.map(m => {
                      const sortKey = `mapel_${m.subject_id}`;
                      return (
                        <th
                          key={m.subject_id}
                          onClick={() => handleSortTab2(sortKey)}
                          title={m.nama_mapel}
                          className="sticky top-0 z-20 bg-slate-100 p-2.5 text-center cursor-pointer hover:bg-indigo-100 transition border-b border-r border-slate-200 min-w-[74px]"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>{getInisialMapel(m.nama_mapel)}</span>
                            <SortIcon columnKey={sortKey} sortConfig={sortTab2} />
                          </div>
                        </th>
                      );
                    })}

                    {/* Kolom Ringkasan Tanggungan di Kanan */}
                    <th 
                      onClick={() => handleSortTab2('total_tuntas')}
                      className="sticky top-0 z-20 bg-emerald-100 p-3 text-center cursor-pointer hover:bg-emerald-200/80 transition border-b border-r border-slate-200 text-emerald-900 whitespace-nowrap"
                    >
                      <div className="flex items-center justify-center gap-1">Tuntas <SortIcon columnKey="total_tuntas" sortConfig={sortTab2} /></div>
                    </th>

                    <th 
                      onClick={() => handleSortTab2('total_bermasalah')}
                      className="sticky top-0 z-20 bg-rose-100 p-3 text-center cursor-pointer hover:bg-rose-200/80 transition border-b border-slate-200 text-rose-900 whitespace-nowrap"
                    >
                      <div className="flex items-center justify-center gap-1">Tanggungan <SortIcon columnKey="total_bermasalah" sortConfig={sortTab2} /></div>
                    </th>
                  </tr>
                </thead>

                <tbody className="text-xs">
                  {loadingMatriks || loadingUjian ? (
                    <tr>
                      <td colSpan={6 + activeMapelList.length} className="p-10 text-center text-slate-500 text-sm font-medium">
                        Menyusun matriks rekapitulasi mata pelajaran...
                      </td>
                    </tr>
                  ) : paginatedTab2.length === 0 ? (
                    <tr>
                      <td colSpan={6 + activeMapelList.length} className="p-10 text-center text-slate-500 text-sm">
                        Tidak ada data siswa yang sesuai dengan filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedTab2.map((siswa, idx) => (
                      <tr key={siswa.siswa_id} className="group hover:bg-slate-50 transition">
                        {/* Freeze Kolom 1: No */}
                        <td className="md:sticky md:left-0 z-10 bg-white group-hover:bg-slate-50 p-2.5 text-center text-slate-500 border-b border-r border-slate-100 w-10 min-w-[40px]">
                          {startIdxTab2 + idx + 1}
                        </td>

                        {/* Freeze Kolom 2: NIS */}
                        <td className="md:sticky md:left-[40px] z-10 bg-white group-hover:bg-slate-50 p-2.5 font-mono text-slate-600 border-b border-r border-slate-100 w-24 min-w-[96px] whitespace-nowrap">
                          {siswa.nis || '-'}
                        </td>

                        {/* Freeze Kolom 3: Nama Siswa (Aktif di Mobile & Desktop) */}
                        <td 
                          title={siswa.nama}
                          className="sticky left-0 md:left-[136px] z-10 bg-white group-hover:bg-slate-50 p-2.5 font-semibold text-slate-800 border-b border-r border-slate-300 md:border-slate-100 w-40 min-w-[150px] max-w-[160px] md:w-52 md:min-w-[208px] md:max-w-[208px] truncate shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] md:shadow-none"
                        >
                          {siswa.nama}
                        </td>

                        {/* Freeze Kolom 4: Kelas */}
                        <td className="md:sticky md:left-[344px] z-10 bg-white group-hover:bg-slate-50 p-2.5 font-bold text-slate-700 border-b border-r border-slate-300 w-20 min-w-[80px] whitespace-nowrap md:shadow-[3px_0_6px_-2px_rgba(0,0,0,0.08)]">
                          {siswa.kelas}
                        </td>

                        {/* Sel Nilai/Status per Mapel */}
                        {activeMapelList.map(m => {
                          const cell = siswa.nilai_mapel[m.subject_id];
                          if (!cell || cell.status === 'TIDAK_ADA') {
                            return (
                              <td key={m.subject_id} className="p-2 text-center text-slate-300 border-b border-r border-slate-100">
                                -
                              </td>
                            );
                          }
                          if (cell.status === 'TUNTAS') {
                            return (
                              <td key={m.subject_id} className="p-1.5 text-center border-b border-r border-slate-100 bg-emerald-50/40 whitespace-nowrap">
                                <span className="inline-block px-2 py-0.5 rounded font-bold bg-emerald-100 text-emerald-700">
                                  ✓ {cell.nilai}
                                </span>
                              </td>
                            );
                          }
                          if (cell.status === 'REMEDIAL') {
                            return (
                              <td key={m.subject_id} title={`Remedial (KKM: ${siswa.kkm})`} className="p-1.5 text-center border-b border-r border-slate-100 bg-amber-50/50 whitespace-nowrap">
                                <span className="inline-block px-2 py-0.5 rounded font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                  {cell.nilai}
                                </span>
                              </td>
                            );
                          }
                          if (cell.status === 'BELUM_SUBMIT') {
                            return (
                              <td key={m.subject_id} title={`Status: ${cell.label}`} className="p-1.5 text-center border-b border-r border-slate-100 bg-blue-50/50 whitespace-nowrap">
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-700">
                                  Proses
                                </span>
                              </td>
                            );
                          }
                          return (
                            <td key={m.subject_id} title="Belum Ikut Ujian" className="p-1.5 text-center border-b border-r border-slate-100 bg-rose-50/50 whitespace-nowrap">
                              <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700">
                                Kosong
                              </span>
                            </td>
                          );
                        })}

                        {/* Kolom Jumlah Tuntas */}
                        <td className="p-2.5 text-center font-bold text-emerald-700 bg-emerald-50/30 border-b border-r border-slate-100 whitespace-nowrap">
                          {siswa.total_tuntas} / {siswa.total_terjadwal}
                        </td>

                        {/* Kolom Jumlah Tanggungan Bermasalah */}
                        <td className="p-2.5 text-center bg-rose-50/30 border-b border-slate-100 whitespace-nowrap">
                          {siswa.total_bermasalah === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                              Aman
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-600 text-white">
                              {siswa.total_bermasalah} Mapel
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Paginasi Tab 2 */}
            <div className="p-3.5 sm:p-4 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-3 bg-white rounded-b-2xl text-xs sm:text-sm">
              <span className="text-slate-500 text-center sm:text-left">
                Menampilkan <span className="font-semibold text-slate-800">{processedTab2.length === 0 ? 0 : startIdxTab2 + 1}</span> - <span className="font-semibold text-slate-800">{isAllTab2 ? processedTab2.length : Math.min(startIdxTab2 + limitTab2, processedTab2.length)}</span> dari <span className="font-semibold text-slate-800">{processedTab2.length}</span> siswa
              </span>

              {!isAllTab2 && totalPagesTab2 > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPageTab2(p => Math.max(1, p - 1))}
                    disabled={pageTab2 === 1}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="px-3 py-1 text-xs font-bold text-slate-700">
                    Hal {pageTab2} / {totalPagesTab2}
                  </span>
                  <button
                    onClick={() => setPageTab2(p => Math.min(totalPagesTab2, p + 1))}
                    disabled={pageTab2 === totalPagesTab2}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          KONTEN TAB 1: MONITORING PER MATA PELAJARAN (TETAP DIPERTAHANKAN)
      ===================================================================== */}
      {activeTab === 'per_mapel' && (
        <div>
          {/* Dropdown Pilih Mata Pelajaran */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm mb-5 flex flex-col md:flex-row justify-between items-stretch md:items-end gap-3.5">
            <div className="w-full md:flex-1">
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Pilih Mata Pelajaran / Jadwal Ujian
              </label>
              <div className="relative">
                <BookOpen size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-indigo-600 pointer-events-none" />
                <select
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  disabled={loadingUjian || filteredDaftarUjian.length === 0}
                  className="w-full pl-10 pr-4 py-2.5 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs sm:text-sm font-bold text-indigo-950 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                >
                  {filteredDaftarUjian.length === 0 ? (
                    <option value="">Tidak ada jadwal ujian untuk kategori ini</option>
                  ) : (
                    filteredDaftarUjian.map((ujian) => (
                      <option key={ujian.id} value={ujian.id}>
                        {ujian.mapel} — ({ujian.tipe_ujian}) | Guru: {ujian.guru || '-'}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <button
              onClick={handleExportTab1}
              disabled={processedTab1.length === 0}
              className="flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50 transition text-xs sm:text-sm font-semibold shadow-sm shrink-0"
            >
              <FileSpreadsheet size={18} /> Export Excel Mapel
            </button>
          </div>

          {/* 4 Kartu Statistik Tab 1 */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-5">
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Users size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase truncate">Total Peserta</p>
                <p className="text-xl sm:text-2xl font-bold text-slate-800">{statsTab1.total_peserta}</p>
              </div>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-emerald-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-emerald-700 uppercase truncate">Sudah Selesai</p>
                <p className="text-xl sm:text-2xl font-bold text-emerald-600">{statsTab1.sudah_selesai}</p>
              </div>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-amber-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Clock size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-amber-700 uppercase truncate">Belum Submit</p>
                <p className="text-xl sm:text-2xl font-bold text-amber-600">{statsTab1.belum_submit}</p>
              </div>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-rose-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertCircle size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-rose-700 uppercase truncate">Belum Ikut Ujian</p>
                <p className="text-xl sm:text-2xl font-bold text-rose-600">{statsTab1.belum_ikut}</p>
              </div>
            </div>
          </div>

          {/* Tabel Tab 1 */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-3.5 sm:p-4 border-b border-slate-200 bg-slate-50/50 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:flex-wrap gap-2.5">
                <div className="relative w-full lg:w-60">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Cari nama atau NIS..."
                    value={searchTab1}
                    onChange={(e) => setSearchTab1(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>

                <div className="relative w-full lg:w-40">
                  <Layers size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <select
                    value={filterKelasTab1}
                    onChange={(e) => setFilterKelasTab1(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm font-medium text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                  >
                    <option value="Semua">Semua Kelas</option>
                    {listKelasTab1.map(kelas => (
                      <option key={kelas} value={kelas}>Kelas {kelas}</option>
                    ))}
                  </select>
                </div>

                <div className="relative w-full lg:w-48">
                  <Filter size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <select
                    value={filterStatusTab1}
                    onChange={(e) => setFilterStatusTab1(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm font-medium text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                  >
                    <option value="Semua">Semua Status</option>
                    <option value="Belum Ikut Ujian">Belum Ikut Ujian</option>
                    <option value="Belum Submit">Belum Submit</option>
                    <option value="Sudah Selesai">Sudah Selesai</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 text-xs sm:text-sm text-slate-600">
                <span>Baris:</span>
                <select
                  value={limitTab1}
                  onChange={(e) => setLimitTab1(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                  className="border border-slate-300 rounded-lg py-1.5 px-2.5 bg-white font-medium outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value={15}>15</option>
                  <option value={30}>30</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value="ALL">Semua</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase tracking-wider font-semibold select-none">
                    <th className="p-3.5 w-12 text-center">No</th>
                    <th onClick={() => handleSortTab1('nis')} className="p-3.5 cursor-pointer hover:bg-slate-100 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">NIS <SortIcon columnKey="nis" sortConfig={sortTab1} /></div>
                    </th>
                    <th onClick={() => handleSortTab1('nama')} className="p-3.5 cursor-pointer hover:bg-slate-100 transition min-w-[160px]">
                      <div className="flex items-center gap-1">Nama Siswa <SortIcon columnKey="nama" sortConfig={sortTab1} /></div>
                    </th>
                    <th onClick={() => handleSortTab1('kelas')} className="p-3.5 cursor-pointer hover:bg-slate-100 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">Kelas <SortIcon columnKey="kelas" sortConfig={sortTab1} /></div>
                    </th>
                    <th onClick={() => handleSortTab1('status_kehadiran')} className="p-3.5 cursor-pointer hover:bg-slate-100 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">Status Kehadiran <SortIcon columnKey="status_kehadiran" sortConfig={sortTab1} /></div>
                    </th>
                    <th onClick={() => handleSortTab1('keterangan_detail')} className="p-3.5 cursor-pointer hover:bg-slate-100 transition whitespace-nowrap">
                      <div className="flex items-center gap-1">Keterangan <SortIcon columnKey="keterangan_detail" sortConfig={sortTab1} /></div>
                    </th>
                    <th onClick={() => handleSortTab1('waktu_mulai_pengerjaan')} className="p-3.5 text-center cursor-pointer hover:bg-slate-100 transition whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">Mulai / Selesai <SortIcon columnKey="waktu_mulai_pengerjaan" sortConfig={sortTab1} /></div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {loadingPeserta || loadingUjian ? (
                    <tr>
                      <td colSpan="7" className="p-10 text-center text-slate-500 font-medium">
                        Memuat data kehadiran siswa...
                      </td>
                    </tr>
                  ) : paginatedTab1.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="p-10 text-center text-slate-500">
                        Tidak ada data siswa yang sesuai dengan filter yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    paginatedTab1.map((siswa, idx) => {
                      const isSelesai = siswa.status_kehadiran === 'Sudah Selesai';
                      const isBelumSubmit = siswa.status_kehadiran === 'Belum Submit';

                      return (
                        <tr 
                          key={siswa.siswa_id} 
                          className={`transition ${
                            isSelesai 
                              ? 'bg-emerald-50/20 hover:bg-emerald-50/50' 
                              : isBelumSubmit 
                                ? 'bg-amber-50/20 hover:bg-amber-50/50' 
                                : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="p-3.5 text-center font-medium text-slate-500">{startIdxTab1 + idx + 1}</td>
                          <td className="p-3.5 text-slate-600 font-mono text-xs whitespace-nowrap">{siswa.nis || '-'}</td>
                          <td className="p-3.5 font-semibold text-slate-800">
                            <div className="flex items-center gap-2">
                              <span>{siswa.nama}</span>
                              {isSelesai && <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />}
                            </div>
                          </td>
                          <td className="p-3.5 font-medium text-slate-700 whitespace-nowrap">{siswa.kelas}</td>
                          <td className="p-3.5 whitespace-nowrap">
                            {isSelesai ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 size={13} /> Sudah Selesai
                              </span>
                            ) : isBelumSubmit ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-700 border border-amber-200">
                                <Clock size={13} /> Belum Submit
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                <AlertCircle size={13} /> Belum Ikut Ujian
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 text-xs text-slate-600 font-medium whitespace-nowrap">{siswa.keterangan_detail}</td>
                          <td className="p-3.5 text-center text-xs text-slate-500 font-mono whitespace-nowrap">
                            {formatWaktu(siswa.waktu_mulai_pengerjaan)} / {formatWaktu(siswa.waktu_selesai_pengerjaan)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-3.5 sm:p-4 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-3 bg-white text-xs sm:text-sm">
              <span className="text-slate-500 text-center sm:text-left">
                Menampilkan <span className="font-semibold text-slate-800">{processedTab1.length === 0 ? 0 : startIdxTab1 + 1}</span> - <span className="font-semibold text-slate-800">{isAllTab1 ? processedTab1.length : Math.min(startIdxTab1 + limitTab1, processedTab1.length)}</span> dari <span className="font-semibold text-slate-800">{processedTab1.length}</span> siswa
              </span>

              {!isAllTab1 && totalPagesTab1 > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPageTab1(p => Math.max(1, p - 1))}
                    disabled={pageTab1 === 1}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="px-3 py-1 text-xs font-bold text-slate-700">
                    Hal {pageTab1} / {totalPagesTab1}
                  </span>
                  <button
                    onClick={() => setPageTab1(p => Math.min(totalPagesTab1, p + 1))}
                    disabled={pageTab1 === totalPagesTab1}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default KehadiranUjian;