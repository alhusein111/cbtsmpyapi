import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { 
  Users, CheckCircle2, Clock, AlertCircle, FileSpreadsheet, 
  Search, Filter, Calendar, BookOpen, Layers, ChevronLeft, ChevronRight,
  ArrowUpDown, ArrowUp, ArrowDown, LayoutGrid, ListChecks, AlertTriangle,
  ClipboardCheck, RefreshCw, Printer, Copy, Check, X, Eye, ArrowLeft
} from 'lucide-react';
import api from '../../api/axiosConfig';
import XLSX from 'xlsx-js-style';
import { toast } from 'sonner';

// Helper: Pembulatan angka bersih maksimal 2 digit di belakang koma
const formatAngka = (val) => {
  if (val === null || val === undefined || val === '') return '-';
  const num = Number(val);
  if (Number.isNaN(num)) return val;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

// Normalisasi kategori ujian agar konsisten dengan CetakRaport & MonitoringRaport
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return 'PSAS';
};

// Helper: Kamus Otomatis Singkatan/Inisial Mapel
const getInisialMapel = (namaMapel = '') => {
  const upper = namaMapel.toUpperCase().replace(/\s+KELAS\s+[789]$/i, '').trim();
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
    "AL-QUR'AN HADITS": 'QRH',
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

const SortIcon = ({ columnKey, sortConfig }) => {
  if (sortConfig.key !== columnKey) {
    return <ArrowUpDown size={13} className="text-slate-400 opacity-60 shrink-0" />;
  }
  return sortConfig.direction === 'asc' 
    ? <ArrowUp size={13} className="text-indigo-600 shrink-0" /> 
    : <ArrowDown size={13} className="text-indigo-600 shrink-0" />;
};

const KehadiranUjian = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const incomingExamId = location.state?.selectedExamId ? String(location.state.selectedExamId) : '';
  const incomingTab = location.state?.defaultTab;

  // Mode Tab: 'matriks_global' | 'per_mapel'
  const [activeTab, setActiveTab] = useState(() => {
    if (incomingExamId || incomingTab === 'per_mapel') return 'per_mapel';
    return 'matriks_global';
  });

  // State Tahun Ajaran & Jenis Ujian Aktif (Terkunci dari Pengaturan -> Jenis Ujian)
  const [academicYearId, setAcademicYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [academicYearText, setAcademicYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');
  const [examTypeId, setExamTypeId] = useState('');
  const [tipeUjianBadge, setTipeUjianBadge] = useState('PSAS');
  const [rawTipeUjian, setRawTipeUjian] = useState('');
  const [settingsReady, setSettingsReady] = useState(false);

  // Identitas Sekolah untuk Print Preview PDF
  const [schoolInfo, setSchoolInfo] = useState({
    nama_sekolah: 'SMP YAPI AL-HUSAENI',
    alamat_sekolah: '',
    kepala_sekolah_nama: '',
    kepala_sekolah_nip: '',
    logo_sekolah: ''
  });

  // Data master jadwal ujian dari API
  const [daftarUjian, setDaftarUjian] = useState([]);
  const [loadingUjian, setLoadingUjian] = useState(true);

  // =========================================================================
  // STATE TAB 1: MONITORING PER MATA PELAJARAN
  // =========================================================================
  const [selectedExamId, setSelectedExamId] = useState(incomingExamId);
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
  // STATE TAB 2: REKAP MATRIKS GLOBAL (MODEL REKAP PSAS)
  // =========================================================================
  const [mapelList, setMapelList] = useState([]);
  const [siswaMatriks, setSiswaMatriks] = useState([]);
  const [loadingMatriks, setLoadingMatriks] = useState(false);

  const [filterTingkatTab2, setFilterTingkatTab2] = useState('Semua');
  const [filterKelasTab2, setFilterKelasTab2] = useState('Semua');
  const [filterKondisiTab2, setFilterKondisiTab2] = useState('Semua');
  const [searchTab2, setSearchTab2] = useState('');
  const [sortTab2, setSortTab2] = useState({ key: 'kelas', direction: 'asc' });
  const [pageTab2, setPageTab2] = useState(1);
  const [limitTab2, setLimitTab2] = useState(15);

  // State Fitur Tambahan: Copy WA, Popup Detail Siswa & Modal Print Preview PDF
  const [copiedWa, setCopiedWa] = useState(false);
  const [selectedStudentDetail, setSelectedStudentDetail] = useState(null);
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Sinkronkan jika pengguna berpindah dari DaftarHasilUjian dengan state baru
  useEffect(() => {
    if (location.state?.selectedExamId) {
      setActiveTab('per_mapel');
      setSelectedExamId(String(location.state.selectedExamId));
    } else if (location.state?.defaultTab === 'global') {
      setActiveTab('matriks_global');
    }
  }, [location.state]);

  // 1. Ambil Pengaturan Tahun Ajaran Aktif, Jenis Ujian Aktif & Identitas Sekolah
  useEffect(() => {
    const fetchActiveSettings = async () => {
      try {
        const [resAktif, resGlobal] = await Promise.all([
          api.get('/api/settings/aktif'),
          api.get('/api/settings').catch(() => ({ data: { success: false } }))
        ]);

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

          if (d.tipe_ujian_id) {
            setExamTypeId(String(d.tipe_ujian_id));
          }

          const detectedLabel = d.tipe_ujian || d.kode_ujian || 'PSAS';
          setTipeUjianBadge(normalizeBaseExamType(detectedLabel));
          setRawTipeUjian(detectedLabel);
        }

        if (resGlobal.data?.success && resGlobal.data?.data) {
          setSchoolInfo(prev => ({ ...prev, ...resGlobal.data.data }));
        }
      } catch (err) {
        console.error('Error mengambil pengaturan aktif:', err);
      } finally {
        setSettingsReady(true);
      }
    };

    fetchActiveSettings();
  }, []);

  // 2. Muat Daftar Ujian & Matriks Global setelah Setting Aktif siap
  const loadAllPeriodData = async () => {
    if (!settingsReady) return;

    try {
      setLoadingUjian(true);
      setLoadingMatriks(true);

      const params = {};
      if (academicYearId) params.academic_year_id = academicYearId;
      if (examTypeId) {
        params.exam_type_id = examTypeId;
      } else if (rawTipeUjian) {
        params.tipe_ujian = rawTipeUjian;
      }

      const [resUjian, resMatriks] = await Promise.all([
        api.get('/api/admin/hasil/daftar-ujian', { params }),
        api.get('/api/admin/hasil/rekap-global', { params })
      ]);

      if (resUjian.data?.success) {
        const listUjian = resUjian.data.data || [];
        setDaftarUjian(listUjian);

        if (listUjian.length > 0) {
          const preferredId = selectedExamId || incomingExamId;
          const stillExists = listUjian.some(u => String(u.id) === String(preferredId));
          if (stillExists) {
            setSelectedExamId(String(preferredId));
          } else {
            setSelectedExamId(String(listUjian[0].id));
          }
        } else {
          setSelectedExamId('');
          setDataPeserta([]);
          setInfoUjian(null);
        }
      }

      if (resMatriks.data?.success) {
        setMapelList(resMatriks.data.data.mapel_list || []);
        setSiswaMatriks(resMatriks.data.data.siswa_list || []);
      }
    } catch (error) {
      console.error('Gagal memuat data kehadiran ujian:', error);
      toast.error('Gagal memuat data monitoring kehadiran ujian.');
    } finally {
      setLoadingUjian(false);
      setLoadingMatriks(false);
    }
  };

  useEffect(() => {
    if (settingsReady) {
      loadAllPeriodData();
    }
  }, [settingsReady, academicYearId, examTypeId, rawTipeUjian]);

  // 3. Fetch Data Tab 1 (Per Mapel) saat selectedExamId berubah
  const fetchKehadiranPerMapel = async (examIdToLoad = selectedExamId) => {
    if (!examIdToLoad) return;
    try {
      setLoadingPeserta(true);
      const response = await api.get(`/api/admin/hasil/kehadiran/${examIdToLoad}`);
      if (response.data?.success) {
        setInfoUjian(response.data.data.info_ujian);
        setDataPeserta(response.data.data.peserta || []);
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

  useEffect(() => {
    if (selectedExamId) {
      fetchKehadiranPerMapel(selectedExamId);
    }
  }, [selectedExamId]);

  const handleRefreshAll = async () => {
    await loadAllPeriodData();
    if (selectedExamId) {
      await fetchKehadiranPerMapel(selectedExamId);
    }
    toast.success('Data kehadiran ujian berhasil diperbarui.');
  };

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
    const source = filterTingkatTab2 === 'Semua'
      ? siswaMatriks
      : siswaMatriks.filter(s => String(s.tingkat) === String(filterTingkatTab2));
    return [...new Set(source.map(s => s.kelas))].filter(Boolean).sort();
  }, [siswaMatriks, filterTingkatTab2]);

  const { processedTab2, statsTab2, activeMapelList } = useMemo(() => {
    const byTingkat = filterTingkatTab2 === 'Semua'
      ? siswaMatriks
      : siswaMatriks.filter(s => String(s.tingkat) === String(filterTingkatTab2));

    const byKelas = filterKelasTab2 === 'Semua'
      ? byTingkat
      : byTingkat.filter(s => s.kelas === filterKelasTab2);

    const visibleMapels = (filterKelasTab2 === 'Semua' && filterTingkatTab2 === 'Semua')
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
  }, [siswaMatriks, mapelList, filterTingkatTab2, filterKelasTab2, filterKondisiTab2, searchTab2, sortTab2]);

  // Pengelompokan data per kelas untuk Print Preview PDF
  const printClassGroups = useMemo(() => {
    const groups = {};
    processedTab2.forEach(siswa => {
      const kls = siswa.kelas || 'Tanpa Kelas';
      if (!groups[kls]) groups[kls] = [];
      groups[kls].push(siswa);
    });

    return Object.keys(groups).sort().map(namaKelas => {
      const siswaKelas = groups[namaKelas];
      const mapelKelas = mapelList.filter(m =>
        siswaKelas.some(s => s.nilai_mapel[m.subject_id] && s.nilai_mapel[m.subject_id].status !== 'TIDAK_ADA')
      );
      return {
        namaKelas,
        siswaList: siswaKelas,
        mapelList: mapelKelas,
        tuntasCount: siswaKelas.filter(s => s.total_bermasalah === 0).length,
        susulanCount: siswaKelas.filter(s => (s.total_belum_ujian + s.total_belum_submit) > 0).length
      };
    });
  }, [processedTab2, mapelList]);

  const isAllTab2 = limitTab2 === 'ALL';
  const totalPagesTab2 = isAllTab2 ? 1 : (Math.ceil(processedTab2.length / limitTab2) || 1);
  const startIdxTab2 = isAllTab2 ? 0 : (pageTab2 - 1) * limitTab2;
  const paginatedTab2 = isAllTab2 ? processedTab2 : processedTab2.slice(startIdxTab2, startIdxTab2 + limitTab2);

  useEffect(() => { setPageTab2(1); }, [filterTingkatTab2, filterKelasTab2, filterKondisiTab2, searchTab2, limitTab2]);

  // =========================================================================
  // FITUR SALIN WA: KHUSUS BELUM UJIAN / BELUM SUBMIT DENGAN PEMBATAS KELAS
  // =========================================================================
  const handleCopySusulanWa = async () => {
    const labelPeriode = rawTipeUjian || tipeUjianBadge;
    const divider = '━━━━━━━━━━━━━━━━━━━━';

    if (activeTab === 'per_mapel') {
      const belumSelesaiList = processedTab1.filter(p => p.status_kehadiran !== 'Sudah Selesai');
      if (belumSelesaiList.length === 0) {
        return toast.warning('Semua peserta pada filter ini sudah selesai ujian!');
      }

      const grouped = {};
      belumSelesaiList.forEach(p => {
        const kls = p.kelas || 'Tanpa Kelas';
        if (!grouped[kls]) grouped[kls] = [];
        const tag = p.status_kehadiran === 'Belum Submit' ? ' _(Belum Submit)_' : '';
        grouped[kls].push(`${grouped[kls].length + 1}. ${p.nama}${tag}`);
      });

      const kelasKeys = Object.keys(grouped).sort();
      const lines = [
        `📋 *DAFTAR SUSULAN UJIAN (BELUM UJIAN)*`,
        `Periode : *${labelPeriode}*`,
        `Mapel   : *${infoUjian?.mapel || '-'}*`,
        `Total   : *${belumSelesaiList.length} Siswa*`,
        divider
      ];

      kelasKeys.forEach((kls, i) => {
        lines.push(`🏫 *KELAS ${kls}* (${grouped[kls].length} siswa)`);
        lines.push(...grouped[kls]);
        if (i < kelasKeys.length - 1) {
          lines.push(divider);
        }
      });

      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        setCopiedWa(true);
        toast.success('Daftar susulan (belum ujian) berhasil disalin untuk WhatsApp!');
        setTimeout(() => setCopiedWa(false), 2500);
      } catch {
        toast.error('Gagal menyalin ke clipboard.');
      }
      return;
    }

    const siswaBelumUjian = processedTab2.filter(
      s => (s.total_belum_ujian + s.total_belum_submit) > 0
    );

    if (siswaBelumUjian.length === 0) {
      return toast.warning('Tidak ada siswa yang belum ujian pada filter ini!');
    }

    const grouped = {};
    siswaBelumUjian.forEach(s => {
      const kls = s.kelas || 'Tanpa Kelas';
      if (!grouped[kls]) grouped[kls] = [];
      const susulanMapel = [];

      activeMapelList.forEach(m => {
        const cell = s.nilai_mapel[m.subject_id];
        if (!cell) return;
        const shortName = getInisialMapel(m.nama_alias || m.nama_mapel);
        if (cell.status === 'BELUM_UJIAN') {
          susulanMapel.push(shortName);
        } else if (cell.status === 'BELUM_SUBMIT') {
          susulanMapel.push(`${shortName} [Belum Submit]`);
        }
      });

      if (susulanMapel.length > 0) {
        grouped[kls].push(
          `${grouped[kls].length + 1}. *${s.nama}*\n    ↳ Mapel: ${susulanMapel.join(', ')}`
        );
      }
    });

    const kelasKeys = Object.keys(grouped).sort();
    const lines = [
      `📋 *DAFTAR PESERTA SUSULAN (BELUM UJIAN)*`,
      `Periode : *${labelPeriode}* (${academicYearText})`,
      `Total   : *${siswaBelumUjian.length} Siswa*`,
      divider
    ];

    kelasKeys.forEach((kls, i) => {
      lines.push(`🏫 *KELAS ${kls}* (${grouped[kls].length} siswa)`);
      lines.push(...grouped[kls]);
      if (i < kelasKeys.length - 1) {
        lines.push(divider);
      }
    });

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedWa(true);
      toast.success('Daftar siswa belum ujian berhasil disalin untuk WhatsApp!');
      setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      toast.error('Gagal menyalin ke clipboard.');
    }
  };

  // =========================================================================
  // FUNGSI EXPORT EXCEL BERWARNA & RAPI (MENGGUNAKAN xlsx-js-style)
  // =========================================================================
  const formatWaktu = (dateString) => {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  };

  const borderThin = {
    top: { style: 'thin', color: { rgb: 'CBD5E1' } },
    bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
    right: { style: 'thin', color: { rgb: 'CBD5E1' } }
  };

  const styleTitle = {
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: '1E1B4B' } },
    alignment: { vertical: 'center' }
  };

  const styleSubtitle = {
    font: { name: 'Calibri', sz: 10, color: { rgb: '475569' } },
    alignment: { vertical: 'center' }
  };

  const styleHeaderDark = {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb: '1E1B4B' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: borderThin
  };

  const styleHeaderEmerald = {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { fgColor: { rgb: 'D1FAE5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: borderThin
  };

  const styleHeaderRose = {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '9F1239' } },
    fill: { fgColor: { rgb: 'FFE4E6' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: borderThin
  };

  // Export Tab 1 (Per Mapel) dengan Style
  const handleExportTab1 = () => {
    if (processedTab1.length === 0) return toast.warning('Tidak ada data untuk diexport!');
    try {
      const namaMapel = infoUjian?.mapel || 'Ujian';
      const jenis = infoUjian?.jenis_ujian || rawTipeUjian || tipeUjianBadge;
      const labelKelas = filterKelasTab1 === 'Semua' ? 'Semua Kelas' : `Kelas ${filterKelasTab1}`;

      const aoa = [
        [{ v: `REKAP KEHADIRAN PESERTA UJIAN (${jenis.toUpperCase()})`, s: styleTitle }],
        [{ v: `Mata Pelajaran: ${namaMapel} | Guru: ${infoUjian?.guru || '-'}`, s: styleSubtitle }],
        [{ v: `Tahun Ajaran: ${academicYearText} | Filter: ${labelKelas}`, s: styleSubtitle }],
        [],
        ['No', 'NIS', 'Nama Siswa', 'Kelas', 'Status Kehadiran', 'Keterangan', 'Mulai', 'Selesai'].map(h => ({
          v: h,
          s: styleHeaderDark
        }))
      ];

      processedTab1.forEach((s, idx) => {
        const isSelesai = s.status_kehadiran === 'Sudah Selesai';
        const isSubmit = s.status_kehadiran === 'Belum Submit';
        const rowBg = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';

        const statusStyle = isSelesai
          ? { font: { bold: true, color: { rgb: '166534' }, sz: 10 }, fill: { fgColor: { rgb: 'DCFCE7' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: borderThin }
          : isSubmit
            ? { font: { bold: true, color: { rgb: '1E40AF' }, sz: 10 }, fill: { fgColor: { rgb: 'DBEAFE' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: borderThin }
            : { font: { bold: true, color: { rgb: '9F1239' }, sz: 10 }, fill: { fgColor: { rgb: 'FFE4E6' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: borderThin };

        const baseCell = (align = 'left', bold = false) => ({
          font: { name: 'Calibri', sz: 10, bold, color: { rgb: '1E293B' } },
          fill: { fgColor: { rgb: rowBg } },
          alignment: { horizontal: align, vertical: 'center' },
          border: borderThin
        });

        aoa.push([
          { v: idx + 1, t: 'n', s: baseCell('center', true) },
          { v: s.nis || '-', s: baseCell('center') },
          { v: s.nama || '-', s: baseCell('left', true) },
          { v: s.kelas || '-', s: baseCell('center', true) },
          { v: s.status_kehadiran, s: statusStyle },
          { v: s.keterangan_detail || '-', s: baseCell('left') },
          { v: formatWaktu(s.waktu_mulai_pengerjaan), s: baseCell('center') },
          { v: formatWaktu(s.waktu_selesai_pengerjaan), s: baseCell('center') }
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = [
        { wch: 6 },
        { wch: 15 },
        { wch: 34 },
        { wch: 12 },
        { wch: 20 },
        { wch: 24 },
        { wch: 11 },
        { wch: 11 }
      ];
      ws['!rows'] = [{ hpt: 22 }, { hpt: 18 }, { hpt: 18 }, { hpt: 10 }, { hpt: 26 }];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `Kehadiran_${filterKelasTab1}`.substring(0, 31));
      XLSX.writeFile(wb, `Kehadiran_${jenis}_${namaMapel.replace(/\s+/g, '_')}.xlsx`);
      toast.success('File Excel berwarna berhasil diunduh!');
    } catch (err) {
      console.error(err);
      toast.error('Gagal mengexport Excel.');
    }
  };

  // Export Tab 2 (Matriks Global Multi-Sheet per Kelas) dengan Warna Status
  const handleExportTab2 = () => {
    if (processedTab2.length === 0) return toast.warning('Tidak ada data untuk diexport!');
    try {
      const jenis = rawTipeUjian || tipeUjianBadge || 'UJIAN';
      const wb = XLSX.utils.book_new();

      const kelasGroups = {};
      processedTab2.forEach(siswa => {
        const kls = siswa.kelas || 'Tanpa_Kelas';
        if (!kelasGroups[kls]) kelasGroups[kls] = [];
        kelasGroups[kls].push(siswa);
      });

      Object.keys(kelasGroups).sort().forEach(namaKelas => {
        const listSiswaKelas = kelasGroups[namaKelas];

        const mapelKelasIni = mapelList.filter(m =>
          listSiswaKelas.some(s => s.nilai_mapel[m.subject_id] && s.nilai_mapel[m.subject_id].status !== 'TIDAK_ADA')
        );

        const headerRow = [
          { v: 'No', s: styleHeaderDark },
          { v: 'NIS', s: styleHeaderDark },
          { v: 'Nama Siswa', s: styleHeaderDark },
          { v: 'Kelas', s: styleHeaderDark },
          ...mapelKelasIni.map(m => ({ v: getInisialMapel(m.nama_alias || m.nama_mapel), s: styleHeaderDark })),
          { v: 'Tuntas', s: styleHeaderEmerald },
          { v: 'Remedial', s: styleHeaderDark },
          { v: 'Belum Submit', s: styleHeaderDark },
          { v: 'Belum Ujian', s: styleHeaderDark },
          { v: 'Tanggungan', s: styleHeaderRose }
        ];

        const aoa = [
          [{ v: `REKAPITULASI KEHADIRAN & KETUNTASAN ${jenis.toUpperCase()} - KELAS ${namaKelas}`, s: styleTitle }],
          [{ v: `Tahun Ajaran: ${academicYearText} | KKM Tingkat: ${listSiswaKelas[0]?.kkm ?? 75}`, s: styleSubtitle }],
          [{ v: `Legenda Warna: Hijau = Tuntas (≥ KKM) | Kuning = Remedial (< KKM) | Biru = Belum Submit | Merah Muda = Belum Ujian`, s: styleSubtitle }],
          [],
          headerRow
        ];

        listSiswaKelas.forEach((s, idx) => {
          const rowBg = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
          const baseCell = (align = 'left', bold = false) => ({
            font: { name: 'Calibri', sz: 10, bold, color: { rgb: '1E293B' } },
            fill: { fgColor: { rgb: rowBg } },
            alignment: { horizontal: align, vertical: 'center' },
            border: borderThin
          });

          const mapelCells = mapelKelasIni.map(m => {
            const cell = s.nilai_mapel[m.subject_id];
            if (!cell || cell.status === 'TIDAK_ADA') {
              return { v: '-', s: baseCell('center') };
            }
            if (cell.status === 'TUNTAS') {
              return {
                v: formatAngka(cell.nilai),
                t: 'n',
                s: {
                  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '166534' } },
                  fill: { fgColor: { rgb: 'DCFCE7' } },
                  alignment: { horizontal: 'center', vertical: 'center' },
                  border: borderThin
                }
              };
            }
            if (cell.status === 'REMEDIAL') {
              return {
                v: formatAngka(cell.nilai),
                t: 'n',
                s: {
                  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '92400E' } },
                  fill: { fgColor: { rgb: 'FEF3C7' } },
                  alignment: { horizontal: 'center', vertical: 'center' },
                  border: borderThin
                }
              };
            }
            if (cell.status === 'BELUM_SUBMIT') {
              return {
                v: 'PROSES',
                s: {
                  font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: '1E40AF' } },
                  fill: { fgColor: { rgb: 'DBEAFE' } },
                  alignment: { horizontal: 'center', vertical: 'center' },
                  border: borderThin
                }
              };
            }
            return {
              v: 'KOSONG',
              s: {
                font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: '9F1239' } },
                fill: { fgColor: { rgb: 'FFE4E6' } },
                alignment: { horizontal: 'center', vertical: 'center' },
                border: borderThin
              }
            };
          });

          const tanggunganStyle = s.total_bermasalah === 0
            ? { font: { bold: true, color: { rgb: '166534' }, sz: 10 }, fill: { fgColor: { rgb: 'DCFCE7' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: borderThin }
            : { font: { bold: true, color: { rgb: '9F1239' }, sz: 10 }, fill: { fgColor: { rgb: 'FFE4E6' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: borderThin };

          aoa.push([
            { v: idx + 1, t: 'n', s: baseCell('center', true) },
            { v: s.nis || '-', s: baseCell('center') },
            { v: s.nama || '-', s: baseCell('left', true) },
            { v: s.kelas || '-', s: baseCell('center', true) },
            ...mapelCells,
            { v: `${s.total_tuntas}/${s.total_terjadwal}`, s: baseCell('center', true) },
            { v: s.total_remedial, t: 'n', s: baseCell('center') },
            { v: s.total_belum_submit, t: 'n', s: baseCell('center') },
            { v: s.total_belum_ujian, t: 'n', s: baseCell('center') },
            { v: s.total_bermasalah === 0 ? 'AMAN' : `${s.total_bermasalah} Mapel`, s: tanggunganStyle }
          ]);
        });

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [
          { wch: 6 },
          { wch: 15 },
          { wch: 32 },
          { wch: 10 },
          ...mapelKelasIni.map(() => ({ wch: 10 })),
          { wch: 11 },
          { wch: 10 },
          { wch: 13 },
          { wch: 12 },
          { wch: 14 }
        ];
        ws['!rows'] = [{ hpt: 22 }, { hpt: 18 }, { hpt: 18 }, { hpt: 10 }, { hpt: 26 }];

        const safeSheetName = `Kelas ${namaKelas}`.replace(/[\\/?*[\]]/g, '').substring(0, 31);
        XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
      });

      const suffix = filterKelasTab2 === 'Semua' ? 'Semua_Kelas' : `Kelas_${filterKelasTab2}`;
      XLSX.writeFile(wb, `REKAP_${jenis}_${suffix}.xlsx`);
      toast.success('File Excel Matriks berwarna berhasil diunduh!');
    } catch (err) {
      console.error(err);
      toast.error('Gagal mengexport Excel Matriks.');
    }
  };

  // URL Logo Sekolah untuk Print Preview
  const logoUrl = useMemo(() => {
    const raw = schoolInfo.logo_sekolah;
    if (!raw) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) return raw;
    const baseUrl = api.defaults.baseURL || '';
    if (raw.startsWith('/')) return `${baseUrl}${raw}`;
    return `${baseUrl}/uploads/${raw}`;
  }, [schoolInfo.logo_sekolah]);

  const tanggalCetakIndo = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  // Komponen Kop Sekolah yang dipakai ulang di Print Preview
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
          {schoolInfo.nama_sekolah || 'SMP YAPI AL-HUSAENI'}
        </h2>
        {schoolInfo.alamat_sekolah && (
          <p className="text-[11px] text-slate-600 mt-0.5">{schoolInfo.alamat_sekolah}</p>
        )}
        <p className="text-xs font-bold uppercase tracking-wider text-slate-800 mt-1">
          {subJudul}
        </p>
      </div>
    </div>
  );

  // Komponen Tanda Tangan yang dipakai ulang di Print Preview
  const renderTandaTangan = (labelKanan, namaKanan = '') => (
    <div className="grid grid-cols-2 gap-8 mt-6 text-[11px] break-inside-avoid">
      <div className="text-center">
        <p>Mengetahui,</p>
        <p className="font-bold">Kepala Sekolah</p>
        <div className="h-14" />
        <p className="font-bold underline">{schoolInfo.kepala_sekolah_nama || '........................................'}</p>
        {schoolInfo.kepala_sekolah_nip && (
          <p className="text-slate-600">NIP. {schoolInfo.kepala_sekolah_nip}</p>
        )}
      </div>

      <div className="text-center">
        <p>Ciparay, {tanggalCetakIndo}</p>
        <p className="font-bold">{labelKanan}</p>
        <div className="h-14" />
        <p className="font-bold underline">
          {namaKanan || '........................................'}
        </p>
      </div>
    </div>
  );

  return (
    <div className="w-full font-sans text-slate-800">
      
      {/* =====================================================================
          HEADER & KARTU STATUS AKTIF (TERKUNCI DARI PENGATURAN)
      ===================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate('/hasil/ujian')}
            className="mt-0.5 p-2 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl text-slate-600 transition shadow-2xs shrink-0"
            title="Kembali ke Daftar Hasil Ujian"
          >
            <ArrowLeft size={19} />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              Monitoring &amp; Rekap Kehadiran Ujian
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Pantau progres peserta ujian per mata pelajaran maupun rekap matriks global untuk susulan/remedial
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto">
          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-indigo-100 p-2 rounded-lg text-indigo-600">
              <Calendar size={20} />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                TAHUN AJARAN AKTIF
              </span>
              <span className="text-sm font-bold text-indigo-900">{academicYearText}</span>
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
                {tipeUjianBadge}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={loadingUjian || loadingMatriks}
            className="px-4 py-2.5 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition shrink-0"
            title="Muat Ulang Data Kehadiran"
          >
            <RefreshCw size={15} className={loadingUjian || loadingMatriks ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* NAVIGASI MODE TAB */}
      <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 mb-5">
        <div className="grid grid-cols-1 sm:inline-flex gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('matriks_global')}
            className={`flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === 'matriks_global'
                ? 'bg-indigo-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <LayoutGrid size={16} className="shrink-0" />
            <span>Rekap Matriks Global (Susulan &amp; Remedial)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('per_mapel')}
            className={`flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === 'per_mapel'
                ? 'bg-indigo-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ListChecks size={16} className="shrink-0" />
            <span>Monitoring Per Mata Pelajaran</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopySusulanWa}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold transition shadow-xs"
            title="Salin daftar siswa yang belum ujian format WhatsApp"
          >
            {copiedWa ? <Check size={15} /> : <Copy size={15} />}
            <span>{copiedWa ? 'Tersalin!' : 'Salin Belum Ujian (WA)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPrintPreview(true)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-xl text-xs font-bold transition shadow-xs"
            title="Pratinjau Cetak / Simpan PDF"
          >
            <Printer size={15} />
            <span>Print Preview</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          KONTEN TAB 2: REKAP MATRIKS GLOBAL (MODEL REKAP PSAS + FREEZE PANES)
      ===================================================================== */}
      {activeTab === 'matriks_global' && (
        <div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-5">
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3 sm:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Users size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase truncate">Total Peserta</p>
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

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
            <div className="sticky top-0 z-30 bg-white rounded-t-2xl border-b border-slate-200 shadow-xs">
              <div className="p-3.5 sm:p-4 bg-slate-50/95 backdrop-blur-xs rounded-t-2xl flex flex-col xl:flex-row justify-between items-stretch xl:items-center gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:flex xl:flex-wrap items-center gap-2.5">
                  <div className="relative w-full xl:w-48">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Cari nama / NIS..."
                      value={searchTab2}
                      onChange={(e) => setSearchTab2(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  <div className="relative w-full xl:w-36">
                    <select
                      value={filterTingkatTab2}
                      onChange={(e) => {
                        setFilterTingkatTab2(e.target.value);
                        setFilterKelasTab2('Semua');
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm font-medium text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                    >
                      <option value="Semua">Semua Tingkat</option>
                      <option value="7">Tingkat 7</option>
                      <option value="8">Tingkat 8</option>
                      <option value="9">Tingkat 9</option>
                    </select>
                  </div>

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

                  <div className="relative w-full xl:w-52">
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
                    type="button"
                    onClick={handleExportTab2}
                    disabled={processedTab2.length === 0}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition text-xs sm:text-sm font-semibold shadow-sm shrink-0"
                  >
                    <FileSpreadsheet size={16} />
                    <span>Export Excel</span>
                  </button>
                </div>
              </div>

              <div className="px-4 py-2 bg-white border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] sm:text-xs text-slate-600">
                <span className="font-bold text-slate-700">Keterangan:</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Tuntas (≥ KKM)</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span> Remedial (&lt; KKM)</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span> Belum Submit</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span> Belum Ujian</span>
                <span className="ml-auto text-slate-400 italic hidden md:inline">
                  Klik baris siswa untuk rincian per mata pelajaran
                </span>
              </div>
            </div>

            <div className="max-h-[68vh] overflow-auto relative">
              <table className="w-full text-left border-separate border-spacing-0 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 uppercase font-bold select-none">
                    <th className="sticky top-0 z-20 md:z-30 md:left-0 bg-slate-100 p-3 text-center w-10 min-w-[40px] border-b border-r border-slate-200">
                      No
                    </th>
                    <th 
                      onClick={() => handleSortTab2('nis')}
                      className="sticky top-0 z-20 md:z-30 md:left-[40px] bg-slate-100 p-3 cursor-pointer hover:bg-slate-200 transition w-24 min-w-[96px] border-b border-r border-slate-200 whitespace-nowrap"
                    >
                      <div className="flex items-center gap-1">NIS <SortIcon columnKey="nis" sortConfig={sortTab2} /></div>
                    </th>
                    <th 
                      onClick={() => handleSortTab2('nama')}
                      className="sticky top-0 left-0 md:left-[136px] z-30 bg-slate-100 p-3 cursor-pointer hover:bg-slate-200 transition w-40 min-w-[150px] max-w-[160px] md:w-52 md:min-w-[208px] md:max-w-[208px] border-b border-r border-slate-300 md:border-slate-200 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] md:shadow-none"
                    >
                      <div className="flex items-center gap-1">Nama Siswa <SortIcon columnKey="nama" sortConfig={sortTab2} /></div>
                    </th>
                    <th 
                      onClick={() => handleSortTab2('kelas')}
                      className="sticky top-0 z-20 md:z-30 md:left-[344px] bg-slate-100 p-3 cursor-pointer hover:bg-slate-200 transition w-20 min-w-[80px] border-b border-r border-slate-300 whitespace-nowrap md:shadow-[3px_0_6px_-2px_rgba(0,0,0,0.1)]"
                    >
                      <div className="flex items-center gap-1">Kelas <SortIcon columnKey="kelas" sortConfig={sortTab2} /></div>
                    </th>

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
                            <span>{getInisialMapel(m.nama_alias || m.nama_mapel)}</span>
                            <SortIcon columnKey={sortKey} sortConfig={sortTab2} />
                          </div>
                        </th>
                      );
                    })}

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
                        Menyusun matriks rekapitulasi mata pelajaran ({tipeUjianBadge})...
                      </td>
                    </tr>
                  ) : paginatedTab2.length === 0 ? (
                    <tr>
                      <td colSpan={6 + activeMapelList.length} className="p-10 text-center text-slate-500 text-sm">
                        Tidak ada data peserta ujian untuk periode <strong>{rawTipeUjian || tipeUjianBadge}</strong> yang sesuai dengan filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedTab2.map((siswa, idx) => (
                      <tr
                        key={siswa.siswa_id}
                        onClick={() => setSelectedStudentDetail(siswa)}
                        className="group hover:bg-indigo-50/40 transition cursor-pointer"
                        title={`Klik untuk melihat rincian mapel ${siswa.nama}`}
                      >
                        <td className="md:sticky md:left-0 z-10 bg-white group-hover:bg-indigo-50/40 p-2.5 text-center text-slate-500 border-b border-r border-slate-100 w-10 min-w-[40px]">
                          {startIdxTab2 + idx + 1}
                        </td>
                        <td className="md:sticky md:left-[40px] z-10 bg-white group-hover:bg-indigo-50/40 p-2.5 font-mono text-slate-600 border-b border-r border-slate-100 w-24 min-w-[96px] whitespace-nowrap">
                          {siswa.nis || '-'}
                        </td>
                        <td 
                          title={siswa.nama}
                          className="sticky left-0 md:left-[136px] z-10 bg-white group-hover:bg-indigo-50/40 p-2.5 font-semibold text-slate-800 group-hover:text-indigo-900 border-b border-r border-slate-300 md:border-slate-100 w-40 min-w-[150px] max-w-[160px] md:w-52 md:min-w-[208px] md:max-w-[208px] truncate shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] md:shadow-none"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate">{siswa.nama}</span>
                            <Eye size={12} className="text-slate-300 group-hover:text-indigo-600 shrink-0" />
                          </div>
                        </td>
                        <td className="md:sticky md:left-[344px] z-10 bg-white group-hover:bg-indigo-50/40 p-2.5 font-bold text-slate-700 border-b border-r border-slate-300 w-20 min-w-[80px] whitespace-nowrap md:shadow-[3px_0_6px_-2px_rgba(0,0,0,0.08)]">
                          {siswa.kelas}
                        </td>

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
                                  ✓ {formatAngka(cell.nilai)}
                                </span>
                              </td>
                            );
                          }
                          if (cell.status === 'REMEDIAL') {
                            return (
                              <td key={m.subject_id} title={`Remedial (KKM: ${siswa.kkm})`} className="p-1.5 text-center border-b border-r border-slate-100 bg-amber-50/50 whitespace-nowrap">
                                <span className="inline-block px-2 py-0.5 rounded font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                  {formatAngka(cell.nilai)}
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

                        <td className="p-2.5 text-center font-bold text-emerald-700 bg-emerald-50/30 border-b border-r border-slate-100 whitespace-nowrap">
                          {siswa.total_tuntas} / {siswa.total_terjadwal}
                        </td>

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

            <div className="p-3.5 sm:p-4 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-3 bg-white rounded-b-2xl text-xs sm:text-sm">
              <span className="text-slate-500 text-center sm:text-left">
                Menampilkan <span className="font-semibold text-slate-800">{processedTab2.length === 0 ? 0 : startIdxTab2 + 1}</span> - <span className="font-semibold text-slate-800">{isAllTab2 ? processedTab2.length : Math.min(startIdxTab2 + limitTab2, processedTab2.length)}</span> dari <span className="font-semibold text-slate-800">{processedTab2.length}</span> siswa
              </span>

              {!isAllTab2 && totalPagesTab2 > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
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
                    type="button"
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
          KONTEN TAB 1: MONITORING PER MATA PELAJARAN
      ===================================================================== */}
      {activeTab === 'per_mapel' && (
        <div>
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm mb-5 flex flex-col md:flex-row justify-between items-stretch md:items-end gap-3.5">
            <div className="w-full md:flex-1">
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Pilih Mata Pelajaran / Jadwal Ujian ({rawTipeUjian || tipeUjianBadge})
              </label>
              <div className="relative">
                <BookOpen size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-indigo-600 pointer-events-none" />
                <select
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  disabled={loadingUjian || daftarUjian.length === 0}
                  className="w-full pl-10 pr-4 py-2.5 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs sm:text-sm font-bold text-indigo-950 focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                >
                  {daftarUjian.length === 0 ? (
                    <option value="">Tidak ada jadwal ujian untuk periode {rawTipeUjian || tipeUjianBadge}</option>
                  ) : (
                    daftarUjian.map((ujian) => (
                      <option key={ujian.id} value={ujian.id}>
                        {ujian.mapel} — ({ujian.tipe_ujian}) | Guru: {ujian.guru || '-'}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selectedExamId && (
                <button
                  type="button"
                  onClick={() => navigate(`/hasil/kelas/${selectedExamId}`)}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-indigo-50 text-indigo-900 border border-indigo-200 rounded-xl hover:bg-indigo-100 transition text-xs sm:text-sm font-bold"
                >
                  <Eye size={16} /> Lihat Nilai
                </button>
              )}

              <button
                type="button"
                onClick={handleExportTab1}
                disabled={processedTab1.length === 0}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50 transition text-xs sm:text-sm font-semibold shadow-sm"
              >
                <FileSpreadsheet size={18} /> Export Excel Mapel
              </button>
            </div>
          </div>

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
                    type="button"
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
                    type="button"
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

      {/* =====================================================================
          MODAL 1: POPUP RINCIAN KEHADIRAN & NILAI PER SISWA
      ===================================================================== */}
      {selectedStudentDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
          onClick={() => setSelectedStudentDetail(null)}
        >
          <div
            className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-950 to-indigo-900 text-white flex justify-between items-center shrink-0">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold">{selectedStudentDetail.nama}</h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/15 text-indigo-100">
                    Kelas {selectedStudentDetail.kelas}
                  </span>
                </div>
                <p className="text-xs text-indigo-200 mt-0.5">
                  NIS: <strong>{selectedStudentDetail.nis || '-'}</strong> • KKM Tingkat:{' '}
                  <strong>{formatAngka(selectedStudentDetail.kkm)}</strong> • Periode <strong>{rawTipeUjian || tipeUjianBadge}</strong>
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedStudentDetail(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200 shrink-0">
              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Tuntas (≥ KKM)</p>
                <p className="text-lg font-black text-emerald-700 mt-0.5">
                  {selectedStudentDetail.total_tuntas} <span className="text-xs font-normal text-slate-400">Mapel</span>
                </p>
              </div>

              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Remedial (&lt; KKM)</p>
                <p className="text-lg font-black text-amber-600 mt-0.5">
                  {selectedStudentDetail.total_remedial} <span className="text-xs font-normal text-slate-400">Mapel</span>
                </p>
              </div>

              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Belum Submit</p>
                <p className="text-lg font-black text-blue-600 mt-0.5">
                  {selectedStudentDetail.total_belum_submit} <span className="text-xs font-normal text-slate-400">Mapel</span>
                </p>
              </div>

              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Belum Ujian</p>
                <p className="text-lg font-black text-rose-600 mt-0.5">
                  {selectedStudentDetail.total_belum_ujian} <span className="text-xs font-normal text-slate-400">Mapel</span>
                </p>
              </div>
            </div>

            <div className="overflow-y-auto flex-1 p-4">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                      <th className="py-2.5 px-3 w-10 text-center">No</th>
                      <th className="py-2.5 px-3">Mata Pelajaran</th>
                      <th className="py-2.5 px-3 text-center">Nilai</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-3 text-center">Waktu Pengerjaan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mapelList
                      .filter(m => {
                        const cell = selectedStudentDetail.nilai_mapel[m.subject_id];
                        return cell && cell.status !== 'TIDAK_ADA';
                      })
                      .map((m, idx) => {
                        const cell = selectedStudentDetail.nilai_mapel[m.subject_id];
                        const selisihKkm = cell.nilai !== null
                          ? formatAngka(Number(cell.nilai) - Number(selectedStudentDetail.kkm))
                          : 0;

                        return (
                          <tr key={m.subject_id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 text-center text-slate-500">{idx + 1}</td>
                            <td className="py-2.5 px-3 font-bold text-slate-800">{m.nama_mapel}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                              {cell.nilai !== null ? formatAngka(cell.nilai) : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {cell.status === 'TUNTAS' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                  Tuntas
                                </span>
                              )}
                              {cell.status === 'REMEDIAL' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                  Remedial ({selisihKkm} poin)
                                </span>
                              )}
                              {cell.status === 'BELUM_SUBMIT' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700">
                                  Belum Submit ({cell.label})
                                </span>
                              )}
                              {cell.status === 'BELUM_UJIAN' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                  Belum Ujian (Susulan)
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-500">
                              {formatWaktu(cell.waktu_mulai)} / {formatWaktu(cell.waktu_selesai)}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedStudentDetail(null)}
                className="px-4 py-1.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-lg text-xs font-bold transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: PRINT PREVIEW PDF (PORTAL KE document.body -> BEBAS HALAMAN KOSONG)
      ===================================================================== */}
      {showPrintPreview && createPortal(
        <div className="kehadiran-print-portal fixed inset-0 z-[9999] bg-slate-900/80 backdrop-blur-xs flex flex-col">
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
              .kehadiran-print-portal {
                position: static !important;
                inset: auto !important;
                display: block !important;
                background: #ffffff !important;
                height: auto !important;
                overflow: visible !important;
              }
              .kehadiran-print-scroll {
                display: block !important;
                padding: 0 !important;
                overflow: visible !important;
              }
              .kehadiran-print-sheet {
                width: 100% !important;
                max-width: none !important;
                margin: 0 !important;
                padding: 0 !important;
                box-shadow: none !important;
                border: none !important;
              }
              .kehadiran-class-page-break {
                page-break-before: always;
                break-before: page;
              }
              table.kehadiran-print-table thead {
                display: table-header-group;
              }
              table.kehadiran-print-table tr {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              @page {
                size: ${activeTab === 'matriks_global' ? 'A4 landscape' : 'A4 portrait'};
                margin: 10mm;
              }
            }
          `}</style>

          {/* Toolbar Atas Print Preview */}
          <div className="bg-slate-900 text-white px-4 sm:px-6 py-3 flex flex-wrap justify-between items-center gap-3 border-b border-slate-700 print:hidden shrink-0">
            <div className="flex items-center gap-3">
              <Printer size={18} className="text-indigo-400" />
              <div>
                <p className="text-sm font-bold">Pratinjau Cetak / Simpan PDF</p>
                <p className="text-[11px] text-slate-400">
                  {activeTab === 'matriks_global'
                    ? `Format A4 Landscape • ${printClassGroups.length} Kelas (${processedTab2.length} Peserta)`
                    : `Format A4 Portrait • Daftar Hadir ${infoUjian?.mapel || '-'} (${processedTab1.length} Peserta)`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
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
          <div className="kehadiran-print-scroll flex-1 overflow-auto p-4 sm:p-8 flex flex-col items-center gap-6">
            {activeTab === 'matriks_global' ? (
              printClassGroups.length === 0 ? (
                <div className="bg-white p-10 rounded-xl text-slate-500 text-sm">
                  Tidak ada data untuk dicetak.
                </div>
              ) : (
                printClassGroups.map((group, gIdx) => (
                  <div
                    key={group.namaKelas}
                    className={`kehadiran-print-sheet bg-white text-slate-900 shadow-2xl border border-slate-300 p-6 sm:p-8 w-[297mm] h-fit ${
                      gIdx > 0 ? 'kehadiran-class-page-break' : ''
                    }`}
                  >
                    {renderKopSurat(`REKAPITULASI KEHADIRAN & KETUNTASAN ${rawTipeUjian || tipeUjianBadge}`)}

                    <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-[11px] mb-3 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Tahun Ajaran:</span>
                        <span className="font-bold">{academicYearText}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Jenis Evaluasi:</span>
                        <span className="font-bold">{rawTipeUjian || tipeUjianBadge}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Kelas:</span>
                        <span className="font-bold">Kelas {group.namaKelas}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Ringkasan Peserta:</span>
                        <span className="font-bold">
                          {group.siswaList.length} Siswa (Tuntas: {group.tuntasCount} | Susulan: {group.susulanCount})
                        </span>
                      </div>
                    </div>

                    <table className="kehadiran-print-table w-full border-collapse border border-slate-400 text-[10px]">
                      <thead>
                        <tr className="bg-slate-200 text-slate-900 font-bold">
                          <th className="border border-slate-400 py-1.5 px-1 text-center w-7">No</th>
                          <th className="border border-slate-400 py-1.5 px-1.5 text-center w-20">NIS</th>
                          <th className="border border-slate-400 py-1.5 px-2 text-left">Nama Siswa</th>
                          {group.mapelList.map(m => (
                            <th key={m.subject_id} className="border border-slate-400 py-1.5 px-1 text-center">
                              {getInisialMapel(m.nama_alias || m.nama_mapel)}
                            </th>
                          ))}
                          <th className="border border-slate-400 py-1.5 px-1 text-center w-12">Tuntas</th>
                          <th className="border border-slate-400 py-1.5 px-1 text-center w-14">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.siswaList.map((s, idx) => (
                          <tr key={s.siswa_id}>
                            <td className="border border-slate-400 py-1 px-1 text-center">{idx + 1}</td>
                            <td className="border border-slate-400 py-1 px-1.5 text-center font-mono">{s.nis || '-'}</td>
                            <td className="border border-slate-400 py-1 px-2 font-semibold">{s.nama}</td>
                            {group.mapelList.map(m => {
                              const cell = s.nilai_mapel[m.subject_id];
                              if (!cell || cell.status === 'TIDAK_ADA') {
                                return <td key={m.subject_id} className="border border-slate-400 py-1 px-1 text-center text-slate-400">-</td>;
                              }
                              if (cell.status === 'TUNTAS') {
                                return <td key={m.subject_id} className="border border-slate-400 py-1 px-1 text-center font-semibold">{formatAngka(cell.nilai)}</td>;
                              }
                              if (cell.status === 'REMEDIAL') {
                                return <td key={m.subject_id} className="border border-slate-400 py-1 px-1 text-center font-bold bg-amber-100">{formatAngka(cell.nilai)}*</td>;
                              }
                              return <td key={m.subject_id} className="border border-slate-400 py-1 px-1 text-center font-bold bg-rose-100 text-rose-800">BL</td>;
                            })}
                            <td className="border border-slate-400 py-1 px-1 text-center font-bold">
                              {s.total_tuntas}/{s.total_terjadwal}
                            </td>
                            <td className="border border-slate-400 py-1 px-1 text-center font-bold">
                              {s.total_bermasalah === 0 ? 'Aman' : `${s.total_bermasalah} Mpl`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <p className="text-[9px] text-slate-500 mt-1.5">
                      Catatan: Angka bertanda (*) = Nilai di bawah KKM (Remedial). Kode <strong>BL</strong> = Belum Ujian / Belum Submit (Susulan).
                    </p>

                    {renderTandaTangan('Ketua Panitia Ujian / Kurikulum')}
                  </div>
                ))
              )
            ) : (
              /* MODE TAB 1: DAFTAR HADIR PER MATA PELAJARAN (A4 PORTRAIT) */
              <div className="kehadiran-print-sheet bg-white text-slate-900 shadow-2xl border border-slate-300 p-6 sm:p-8 w-[210mm] h-fit">
                {renderKopSurat(`DAFTAR HADIR & BERITA ACARA PESERTA ${rawTipeUjian || tipeUjianBadge}`)}

                <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-[11px] mb-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Tahun Ajaran:</span>
                    <span className="font-bold">{academicYearText}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Jenis Evaluasi:</span>
                    <span className="font-bold">{rawTipeUjian || tipeUjianBadge}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Mata Pelajaran:</span>
                    <span className="font-bold">{infoUjian?.mapel || '-'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ringkasan Kehadiran:</span>
                    <span className="font-bold">
                      Selesai: {statsTab1.sudah_selesai} | Belum: {statsTab1.belum_submit + statsTab1.belum_ikut} dari {statsTab1.total_peserta}
                    </span>
                  </div>
                </div>

                <table className="kehadiran-print-table w-full border-collapse border border-slate-400 text-[11px]">
                  <thead>
                    <tr className="bg-slate-200 text-slate-900 font-bold">
                      <th className="border border-slate-400 py-2 px-2 text-center w-10">No</th>
                      <th className="border border-slate-400 py-2 px-2.5 text-center w-28">NIS</th>
                      <th className="border border-slate-400 py-2 px-3 text-left">Nama Siswa</th>
                      <th className="border border-slate-400 py-2 px-2 text-center w-16">Kelas</th>
                      <th className="border border-slate-400 py-2 px-2.5 text-center w-32">Status</th>
                      <th className="border border-slate-400 py-2 px-2.5 text-center w-28">Waktu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {processedTab1.map((s, idx) => (
                      <tr key={s.siswa_id}>
                        <td className="border border-slate-400 py-1.5 px-2 text-center">{idx + 1}</td>
                        <td className="border border-slate-400 py-1.5 px-2.5 text-center font-mono">{s.nis || '-'}</td>
                        <td className="border border-slate-400 py-1.5 px-3 font-semibold">{s.nama}</td>
                        <td className="border border-slate-400 py-1.5 px-2 text-center font-bold">{s.kelas}</td>
                        <td className="border border-slate-400 py-1.5 px-2.5 text-center font-bold">
                          {s.status_kehadiran}
                        </td>
                        <td className="border border-slate-400 py-1.5 px-2.5 text-center font-mono text-[10px]">
                          {formatWaktu(s.waktu_mulai_pengerjaan)} - {formatWaktu(s.waktu_selesai_pengerjaan)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {renderTandaTangan(
                  'Guru Mata Pelajaran',
                  infoUjian?.guru && infoUjian.guru !== '-' ? infoUjian.guru : ''
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

    </div>
  );
};

export default KehadiranUjian;