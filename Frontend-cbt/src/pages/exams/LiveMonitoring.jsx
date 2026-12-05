import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axiosConfig';
import { 
  Activity, Users, CheckSquare, AlertTriangle, ClipboardList,
  Search, LayoutGrid, List, Clock, Eye, ArrowRightCircle, 
  CheckCircle2, Unlock, ChevronLeft, ChevronRight, Calendar,
  Filter, RotateCcw, ArrowUpDown, ShieldAlert
} from 'lucide-react';
import Swal from 'sweetalert2';

const LiveMonitoring = ({ socket, examId = 1 }) => { 
  // --- HELPER UNTUK FORMAT TANGGAL HARI INI (LOCAL TIME) ---
  const getTodayDateString = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // --- STATE DASAR ---
  const [viewMode, setViewMode] = useState('grid');
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(getTodayDateString());
  const navigate = useNavigate();

  const [stats, setStats] = useState({
    siswaLogin: 0,
    ujianAktif: 0,
    submitHariIni: 0,
    pelanggaran: 0
  });

  const [peserta, setPeserta] = useState([]);
  const [logs, setLogs] = useState([]);

  // --- STATE SORTIR & SELEKSI MASSAL ---
  const [sortConfig, setSortConfig] = useState({ key: 'prioritas', direction: 'asc' });
  const [selectedPeserta, setSelectedPeserta] = useState([]);

  // --- STATE FILTER LENGKAP ---
  const [searchTerm, setSearchTerm] = useState('');
  const [kelasFilter, setKelasFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | Mengerjakan | Terkunci | Selesai | Login | Belum Login
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(12);

  // --- STATE & LOGIC TRAFFIC AKTIVITAS ---
  const [trafficData, setTrafficData] = useState(Array(20).fill(0));
  const [trafficStartTime, setTrafficStartTime] = useState('');
  const lastLogIdRef = useRef(null);
  const isInitialLoad = useRef(true);

  useEffect(() => {
    if (!selectedDate) return;
    isInitialLoad.current = true;

    const savedTraffic = localStorage.getItem(`cbt_traffic_data_${selectedDate}`);
    if (savedTraffic) {
      setTrafficData(JSON.parse(savedTraffic));
    } else {
      setTrafficData(Array(20).fill(0));
    }

    const savedTime = localStorage.getItem(`cbt_traffic_start_time_${selectedDate}`);
    if (savedTime) {
      setTrafficStartTime(savedTime);
    } else {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      setTrafficStartTime(timeStr);
      localStorage.setItem(`cbt_traffic_start_time_${selectedDate}`, timeStr);
    }

    setTimeout(() => {
      isInitialLoad.current = false;
    }, 100);
  }, [selectedDate]);

  useEffect(() => {
    if (isInitialLoad.current || !selectedDate) return;
    localStorage.setItem(`cbt_traffic_data_${selectedDate}`, JSON.stringify(trafficData));
  }, [trafficData, selectedDate]);

  useEffect(() => {
    const interval = setInterval(() => {
      setTrafficData(prevData => [...prevData.slice(1), 0]);
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (logs && logs.length > 0) {
      if (lastLogIdRef.current === null) {
        lastLogIdRef.current = logs[0].id;
        return;
      }

      const newLogs = logs.filter(log => log.id > lastLogIdRef.current);
      if (newLogs.length > 0) {
        lastLogIdRef.current = logs[0].id;
        setTrafficData(prevData => {
          const newData = [...prevData];
          newData[newData.length - 1] += newLogs.length;
          return newData;
        });
      }
    }
  }, [logs]);

  const maxTraffic = Math.max(...trafficData, 5);

  // --- FETCH DATA (REST API DENGAN FILTER TANGGAL) ---
  const fetchMonitoringData = async () => {
    try {
      setIsLoading(true);
      const response = await api.get(`/api/admin/monitoring?date=${selectedDate}`);
      const payload = response.data?.data || response.data;

      if (payload) {
        if (payload.stats) setStats(payload.stats);
        if (payload.peserta) setPeserta(payload.peserta);
        if (payload.logs) setLogs(payload.logs);
      }
    } catch (error) {
      console.error("❌ [REST API] Gagal mengambil data Live Monitoring:", error);
    } finally {
      window.setTimeout(() => {
        setIsLoading(false);
      }, 50);
    }
  };

  // --- SOCKET LISTENERS & TRIGGER FETCH DATA (DEBOUNCE ANTI-SPAM API) ---
  const silentRefreshTimerRef = useRef(null);

  useEffect(() => {
    fetchMonitoringData();

    if (!socket) return;

    const joinStaffRoom = () => {
      socket.emit('staff:join');
    };
    joinStaffRoom();
    socket.on('connect', joinStaffRoom);

    const handleSilentRefresh = () => {
      if (selectedDate !== getTodayDateString()) return;
      if (silentRefreshTimerRef.current) return;

      silentRefreshTimerRef.current = setTimeout(() => {
        silentRefreshTimerRef.current = null;
        api.get(`/api/admin/monitoring?date=${selectedDate}`).then((response) => {
          const payload = response.data?.data || response.data;
          if (payload) {
            if (payload.stats) setStats(payload.stats);
            if (payload.peserta) setPeserta(payload.peserta);
            if (payload.logs) setLogs(payload.logs);
          }
        }).catch(err => console.error(err));
      }, 2500);
    };

    const handleProgressUpdate = (dataUpdate) => {
      if (selectedDate !== getTodayDateString()) return;
      setPeserta((prevPeserta) =>
        prevPeserta.map((p) => {
          if (String(p.siswa_id) === String(dataUpdate.siswa_id)) {
            return {
              ...p,
              status: p.status === 'Login' || p.status === 'Belum Login' ? 'Mengerjakan' : p.status,
              terjawab: dataUpdate.terjawab,
              total_soal: dataUpdate.total_soal || p.total_soal
            };
          }
          return p;
        })
      );
    };

    const handleLiveLog = (newLog) => {
      if (selectedDate !== getTodayDateString() || !newLog) return;
      setLogs((prev) => [newLog, ...prev.slice(0, 19)]);
    };

    socket.on('peserta:update', handleSilentRefresh);
    socket.on('stats:refresh', handleSilentRefresh);
    socket.on('stats:update', (newStats) => {
      if (selectedDate === getTodayDateString() && newStats) setStats(newStats);
    });
    socket.on('log:new', handleLiveLog);
    socket.on('peserta:progress_update', handleProgressUpdate);

    return () => {
      if (silentRefreshTimerRef.current) {
        clearTimeout(silentRefreshTimerRef.current);
        silentRefreshTimerRef.current = null;
      }
      socket.off('connect', joinStaffRoom);
      socket.off('peserta:update', handleSilentRefresh);
      socket.off('stats:refresh', handleSilentRefresh);
      socket.off('stats:update');
      socket.off('log:new', handleLiveLog);
      socket.off('peserta:progress_update', handleProgressUpdate);
    };
  }, [socket, selectedDate]);

  useEffect(() => {
    setSelectedPeserta([]);
  }, [selectedDate]);

  useEffect(() => {
    setCurrentPage(1);
    setSelectedPeserta([]);
  }, [searchTerm, kelasFilter, statusFilter, itemsPerPage]);

  // --- HELPER FUNCTIONS ---
  const getInitials = (name) => {
    if (!name) return 'U';
    const words = name.trim().split(' ');
    if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  const getAvatarColor = (name) => {
    const colors = ['bg-blue-600', 'bg-emerald-600', 'bg-amber-500', 'bg-rose-600', 'bg-indigo-600', 'bg-cyan-600', 'bg-violet-600'];
    const index = (name?.length || 0) % colors.length;
    return colors[index];
  };

  const handleAksiPeserta = async (studentExamId, siswaId, actionType) => {
    try {
      if (actionType === 'buka-kunci') {
        await api.post('/api/admin/exams/reset-siswa', { student_exam_id: studentExamId });
        await fetchMonitoringData();
      } else if (actionType === 'reset-login') {
        const konfirmasi = await Swal.fire({
          title: 'Reset Device?',
          text: 'Ini akan menghapus sesi perangkat siswa. Siswa harus login ulang dari awal. Lanjutkan?',
          icon: 'warning',
          showCancelButton: true,
          confirmButtonColor: '#d33',
          cancelButtonColor: '#3085d6',
          confirmButtonText: 'Ya, Reset!'
        });

        if (konfirmasi.isConfirmed) {
          await api.post('/api/admin/peserta/reset-login', { id: siswaId });
          await fetchMonitoringData();
          Swal.fire('Berhasil!', 'Device siswa berhasil di-reset.', 'success');
        }
      } else if (actionType === 'paksa-selesai') {
        const konfirmasi = await Swal.fire({
          title: 'Paksa Selesai Ujian?',
          text: 'Ujian siswa ini akan dihentikan paksa dan nilainya akan langsung dihitung. Lanjutkan?',
          icon: 'warning',
          showCancelButton: true,
          confirmButtonColor: '#f59e0b',
          cancelButtonColor: '#64748b',
          confirmButtonText: 'Ya, Paksa Selesai!'
        });

        if (konfirmasi.isConfirmed) {
          await api.post('/api/admin/exams/force-finish', {
            student_exam_id: studentExamId,
            siswa_id: siswaId
          });
          await fetchMonitoringData();
          Swal.fire('Berhasil!', 'Ujian berhasil dihentikan secara paksa.', 'success');
        }
      } else {
        await api.post(`/api/admin/peserta/${actionType}`, { id: siswaId });
        await fetchMonitoringData();
      }
    } catch (error) {
      console.error(`❌ Gagal: ${actionType}`, error);
      Swal.fire('Gagal!', `Terjadi kesalahan saat memproses ${actionType}.`, 'error');
    }
  };

  // --- LOGIC AKSI MASSAL (BULK ACTION) ---
  const handleBulkBukaKunci = async () => {
    const targets = selectedPeserta.filter(p => p.status === 'Terkunci' && p.student_exam_id);
    if (targets.length === 0) {
      Swal.fire('Info', 'Tidak ada siswa terpilih yang berstatus sedang Terkunci/Diblokir.', 'info');
      return;
    }

    const konfirmasi = await Swal.fire({
      title: `Buka Kunci Massal (${targets.length} Siswa)?`,
      text: 'Semua siswa terpilih yang terkunci akan dibuka ujiannya agar bisa kembali melanjutkan. Lanjutkan?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3b82f6',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Buka Kunci Massal!',
      cancelButtonText: 'Batal'
    });

    if (konfirmasi.isConfirmed) {
      Swal.fire({
        title: 'Memproses...',
        text: 'Sedang membuka kunci pengerjaan siswa',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
      });

      try {
        await Promise.all(targets.map(p =>
          api.post('/api/admin/exams/reset-siswa', { student_exam_id: p.student_exam_id })
        ));
        await fetchMonitoringData();
        setSelectedPeserta([]);
        Swal.fire('Berhasil!', `${targets.length} akun siswa berhasil dibuka kuncinya!`, 'success');
      } catch (error) {
        console.error(error);
        Swal.fire('Gagal!', 'Terjadi kesalahan saat membuka kunci massal.', 'error');
      }
    }
  };

  const handleBulkResetDevice = async () => {
    const targets = selectedPeserta.filter(p => ['Login', 'Mengerjakan'].includes(p.status) && p.siswa_id);
    if (targets.length === 0) {
      Swal.fire('Info', 'Tidak ada siswa terpilih yang berstatus aktif Login/Mengerjakan.', 'info');
      return;
    }

    const konfirmasi = await Swal.fire({
      title: `Reset Device Massal (${targets.length} Siswa)?`,
      text: 'Semua sesi perangkat siswa terpilih akan di-reset. Mereka harus melakukan login ulang. Lanjutkan?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Reset Massal!',
      cancelButtonText: 'Batal'
    });

    if (konfirmasi.isConfirmed) {
      Swal.fire({
        title: 'Memproses...',
        text: 'Sedang me-reset session login siswa',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
      });

      try {
        await Promise.all(targets.map(p =>
          api.post('/api/admin/peserta/reset-login', { id: p.siswa_id })
        ));
        await fetchMonitoringData();
        setSelectedPeserta([]);
        Swal.fire('Berhasil!', `${targets.length} device siswa berhasil di-reset!`, 'success');
      } catch (error) {
        console.error(error);
        Swal.fire('Gagal!', 'Terjadi kesalahan saat melakukan reset device massal.', 'error');
      }
    }
  };

  // --- LOGIC SELEKSI DATA ---
  const handleSelectRow = (p) => {
    const key = p.student_exam_id ? `exam_${p.student_exam_id}` : `siswa_${p.siswa_id}`;
    setSelectedPeserta(prev =>
      prev.some(item => (item.student_exam_id ? `exam_${item.student_exam_id}` : `siswa_${item.siswa_id}`) === key)
        ? prev.filter(item => (item.student_exam_id ? `exam_${item.student_exam_id}` : `siswa_${item.siswa_id}`) !== key)
        : [...prev, p]
    );
  };

  const handleSelectAll = () => {
    if (selectedPeserta.length === filteredData.length) {
      setSelectedPeserta([]);
    } else {
      setSelectedPeserta(filteredData);
    }
  };

  // --- LOGIC SORTIR ---
  const requestSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const getSortIcon = (key) => {
    if (sortConfig.key !== key) return ' ⇅';
    return sortConfig.direction === 'asc' ? ' ▲' : ' ▼';
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Selesai':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
            <span>✔</span> Selesai
          </span>
        );
      case 'Mengerjakan':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Mengerjakan
          </span>
        );
      case 'Terkunci':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200 animate-pulse whitespace-nowrap">
            <span>🔒</span> Terkunci
          </span>
        );
      case 'Login':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span> Standby
          </span>
        );
      case 'Belum Login':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span> Belum Login
          </span>
        );
    }
  };

  const getStatusProgressBarColor = (status) => {
    if (status === 'Selesai') return 'bg-blue-600';
    if (status === 'Terkunci') return 'bg-rose-600';
    if (status === 'Login') return 'bg-indigo-400';
    if (status === 'Belum Login') return 'bg-slate-300';
    return 'bg-emerald-500';
  };

  // --- DEDUPLIKASI & HITUNG JUMLAH PER STATUS ---
  const uniquePeserta = useMemo(() => {
    const map = new Map();
    peserta.forEach(p => {
      const uniqueKey = p.student_exam_id ? `exam_${p.student_exam_id}` : `siswa_${p.siswa_id}`;
      if (uniqueKey) {
        map.set(uniqueKey, p);
      }
    });
    return Array.from(map.values());
  }, [peserta]);

  const daftarKelas = useMemo(() => {
    const classes = uniquePeserta.map(p => p.kelas).filter(Boolean);
    return [...new Set(classes)].sort();
  }, [uniquePeserta]);

  // Hitung jumlah siswa per kategori status (memperhatikan filter kelas jika dipilih)
  const statusCounts = useMemo(() => {
    const baseList = kelasFilter
      ? uniquePeserta.filter(p => p.kelas === kelasFilter)
      : uniquePeserta;

    const counts = {
      ALL: baseList.length,
      Mengerjakan: 0,
      Terkunci: 0,
      Selesai: 0,
      Login: 0,
      'Belum Login': 0
    };

    baseList.forEach(p => {
      const st = p.status || 'Belum Login';
      if (counts[st] !== undefined) {
        counts[st] += 1;
      } else {
        counts['Belum Login'] += 1;
      }
    });

    return counts;
  }, [uniquePeserta, kelasFilter]);

  const statusTabs = [
    { id: 'ALL', label: 'Semua', count: statusCounts.ALL, activeClass: 'bg-slate-800 text-white border-slate-800', badgeClass: 'bg-slate-700 text-slate-100' },
    { id: 'Mengerjakan', label: 'Mengerjakan', count: statusCounts.Mengerjakan, activeClass: 'bg-emerald-600 text-white border-emerald-600', badgeClass: 'bg-emerald-100 text-emerald-800' },
    { id: 'Terkunci', label: 'Diblokir / Terkunci', count: statusCounts.Terkunci, activeClass: 'bg-rose-600 text-white border-rose-600', badgeClass: 'bg-rose-100 text-rose-800' },
    { id: 'Selesai', label: 'Selesai', count: statusCounts.Selesai, activeClass: 'bg-blue-600 text-white border-blue-600', badgeClass: 'bg-blue-100 text-blue-800' },
    { id: 'Login', label: 'Login (Standby)', count: statusCounts.Login, activeClass: 'bg-indigo-600 text-white border-indigo-600', badgeClass: 'bg-indigo-100 text-indigo-800' },
    { id: 'Belum Login', label: 'Belum Login', count: statusCounts['Belum Login'], activeClass: 'bg-slate-600 text-white border-slate-600', badgeClass: 'bg-slate-200 text-slate-700' },
  ];

  // --- FILTERING & SORTING ---
  const filteredData = useMemo(() => {
    let result = uniquePeserta.filter(p => {
      const nama = p.nama ? p.nama.toLowerCase() : '';
      const idSiswa = p.id ? p.id.toString().toLowerCase() : '';
      const kelas = p.kelas ? p.kelas.toLowerCase() : '';
      const search = searchTerm.toLowerCase().trim();

      const matchSearch = !search || nama.includes(search) || idSiswa.includes(search) || kelas.includes(search);
      const matchKelas = kelasFilter ? p.kelas === kelasFilter : true;
      const matchStatus = statusFilter === 'ALL' ? true : (p.status || 'Belum Login') === statusFilter;

      return matchSearch && matchKelas && matchStatus;
    });

    const statusPriority = {
      'Terkunci': 1,
      'Mengerjakan': 2,
      'Login': 3,
      'Selesai': 4,
      'Belum Login': 5
    };

    if (sortConfig.key) {
      result.sort((a, b) => {
        let aValue, bValue;

        if (sortConfig.key === 'prioritas') {
          const pA = statusPriority[a.status] || 99;
          const pB = statusPriority[b.status] || 99;
          if (pA !== pB) return pA - pB;
          return (a.nama || '').localeCompare(b.nama || '');
        } else if (sortConfig.key === 'nama') {
          aValue = a.nama?.toLowerCase() || '';
          bValue = b.nama?.toLowerCase() || '';
        } else if (sortConfig.key === 'status') {
          aValue = a.status || '';
          bValue = b.status || '';
        } else if (sortConfig.key === 'progress') {
          const totalA = a.total_soal || a.totalSoal || 1;
          const totalB = b.total_soal || b.totalSoal || 1;
          aValue = a.terjawab ? (a.terjawab / totalA) : 0;
          bValue = b.terjawab ? (b.terjawab / totalB) : 0;
        } else if (sortConfig.key === 'waktu') {
          aValue = a.status === 'Selesai' ? (a.lama_pengerjaan || '') : (a.sisaWaktu || '');
          bValue = b.status === 'Selesai' ? (b.lama_pengerjaan || '') : (b.sisaWaktu || '');
        } else {
          aValue = a[sortConfig.key] || '';
          bValue = b[sortConfig.key] || '';
        }

        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }

    return result;
  }, [uniquePeserta, searchTerm, kelasFilter, statusFilter, sortConfig]);

  const hasActiveFilter = searchTerm !== '' || kelasFilter !== '' || statusFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearchTerm('');
    setKelasFilter('');
    setStatusFilter('ALL');
    setSortConfig({ key: 'prioritas', direction: 'asc' });
  };

  const totalPages = itemsPerPage === 'All' ? 1 : Math.ceil(filteredData.length / itemsPerPage);
  const startIndex = itemsPerPage === 'All' ? 0 : (currentPage - 1) * itemsPerPage;
  const paginatedData = itemsPerPage === 'All'
    ? filteredData
    : filteredData.slice(startIndex, startIndex + itemsPerPage);

  return (
    <div className="flex flex-col lg:flex-row gap-6 animate-in fade-in duration-500">
      
      {/* KIRI: AREA UTAMA */}
      <div className="flex-1 min-w-0 space-y-5">
        
        {/* HEADER & FILTER TANGGAL */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-800 tracking-tight">
                Monitoring Real-time
              </h1>
              {selectedDate === getTodayDateString() && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] bg-rose-600 text-white font-bold uppercase tracking-wider animate-pulse shadow-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-white"></span> Live
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Sesi Ujian: <span className="font-semibold text-slate-700">{selectedDate === getTodayDateString() ? 'Hari Ini' : selectedDate}</span>
            </p>
          </div>
          
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 w-full sm:w-auto">
            <Calendar size={16} className="text-slate-500 shrink-0" />
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">Tanggal:</span>
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="text-xs sm:text-sm font-bold text-slate-700 bg-transparent outline-none cursor-pointer w-full sm:w-auto"
            />
          </div>
        </div>

        {/* STATS CARDS (RESPONSIF 2 KOLOM DI MOBILE, 4 KOLOM DI DESKTOP) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div
            onClick={() => setStatusFilter('ALL')}
            className="cursor-pointer bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 hover:border-blue-300 shadow-sm transition-all flex flex-col justify-between"
          >
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Siswa Login</p>
                <h3 className="text-2xl sm:text-3xl font-black text-blue-900 mt-1">{stats?.siswaLogin || 0}</h3>
              </div>
              <div className="p-2 bg-blue-50 rounded-xl text-blue-700 shrink-0">
                <Users size={18} strokeWidth={2.5} />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3 truncate">Total perangkat aktif</p>
          </div>

          <div
            onClick={() => setStatusFilter('Mengerjakan')}
            className="cursor-pointer bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 hover:border-emerald-300 shadow-sm transition-all flex flex-col justify-between"
          >
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Mengerjakan</p>
                <h3 className="text-2xl sm:text-3xl font-black text-emerald-600 mt-1">{stats?.ujianAktif || 0}</h3>
              </div>
              <div className="p-2 bg-emerald-50 rounded-xl text-emerald-700 shrink-0">
                <ClipboardList size={18} strokeWidth={2.5} />
              </div>
            </div>
            <p className="text-[11px] text-emerald-600 font-medium mt-3 truncate">Klik untuk filter aktif</p>
          </div>

          <div
            onClick={() => setStatusFilter('Selesai')}
            className="cursor-pointer bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 hover:border-blue-300 shadow-sm transition-all flex flex-col justify-between"
          >
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Submit Ujian</p>
                <h3 className="text-2xl sm:text-3xl font-black text-blue-900 mt-1">{stats?.submitHariIni || 0}</h3>
              </div>
              <div className="p-2 bg-blue-50 rounded-xl text-blue-700 shrink-0">
                <CheckSquare size={18} strokeWidth={2.5} />
              </div>
            </div>
            <div className="mt-3">
              <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 mb-1">
                <span>Selesai</span>
                <span className="text-slate-700">
                  {stats?.siswaLogin > 0 ? Math.min(100, (stats.submitHariIni / stats.siswaLogin) * 100).toFixed(0) : 0}%
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5">
                <div className="bg-blue-800 h-1.5 rounded-full transition-all" style={{ width: `${stats?.siswaLogin > 0 ? Math.min(100, (stats.submitHariIni / stats.siswaLogin) * 100) : 0}%` }}></div>
              </div>
            </div>
          </div>

          <div
            onClick={() => setStatusFilter('Terkunci')}
            className={`cursor-pointer bg-white rounded-2xl p-4 sm:p-5 border transition-all shadow-sm flex flex-col justify-between ${
              statusCounts.Terkunci > 0 ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200 hover:border-rose-300'
            }`}
          >
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">Pelanggaran / Blokir</p>
                <h3 className="text-2xl sm:text-3xl font-black text-rose-600 mt-1">{stats?.pelanggaran || 0}</h3>
              </div>
              <div className="p-2 bg-rose-50 rounded-xl text-rose-600 shrink-0">
                <AlertTriangle size={18} strokeWidth={2.5} />
              </div>
            </div>
            <p className="text-[11px] font-semibold text-rose-600 mt-3 truncate">
              {statusCounts.Terkunci > 0 ? `${statusCounts.Terkunci} siswa sedang terkunci` : 'Status aman terkendali'}
            </p>
          </div>
        </div>

        {/* PANEL FILTER LENGKAP (STATUS PILLS + PENCARIAN + KELAS + URUTKAN) */}
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          
          {/* BARIS 1: QUICK FILTER STATUS (SCROLLABLE HORIZONTAL DI MOBILE) */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 mr-1 shrink-0">
              <Filter size={14} />
              <span>Status:</span>
            </div>

            {statusTabs.map((tab) => {
              const isActive = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? `${tab.activeClass} shadow-sm`
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                      isActive ? 'bg-white/20 text-white' : tab.badgeClass
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* BARIS 2: SEARCH, FILTER KELAS, URUTKAN, JUMLAH BARIS & VIEW MODE */}
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5 pt-3 border-t border-slate-100">
            
            {/* Input Pencarian */}
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="text"
                placeholder="Cari nama siswa, NIS, atau kelas..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-700 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
              />
            </div>

            {/* Kontrol Dropdown & Tombol */}
            <div className="flex flex-wrap items-center gap-2">
              
              {/* Filter Kelas */}
              {daftarKelas.length > 0 && (
                <select
                  value={kelasFilter}
                  onChange={(e) => setKelasFilter(e.target.value)}
                  className="text-xs sm:text-sm px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-blue-500 font-medium text-slate-700 flex-1 sm:flex-initial"
                >
                  <option value="">Semua Kelas</option>
                  {daftarKelas.map(k => (
                    <option key={k} value={k}>Kelas {k}</option>
                  ))}
                </select>
              )}

              {/* Urutkan */}
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 flex-1 sm:flex-initial">
                <ArrowUpDown size={14} className="text-slate-400 shrink-0" />
                <select
                  value={`${sortConfig.key}_${sortConfig.direction}`}
                  onChange={(e) => {
                    const [key, direction] = e.target.value.split('_');
                    setSortConfig({ key, direction });
                  }}
                  className="text-xs sm:text-sm bg-transparent outline-none font-medium text-slate-700 cursor-pointer w-full"
                >
                  <option value="prioritas_asc">Prioritas (Terkunci Dulu)</option>
                  <option value="nama_asc">Nama (A - Z)</option>
                  <option value="nama_desc">Nama (Z - A)</option>
                  <option value="progress_desc">Progres Tertinggi</option>
                  <option value="progress_asc">Progres Terendah</option>
                  <option value="waktu_asc">Sisa Waktu Terkecil</option>
                </select>
              </div>

              {/* Jumlah Tampil */}
              <select
                value={itemsPerPage}
                onChange={(e) => setItemsPerPage(e.target.value === 'All' ? 'All' : Number(e.target.value))}
                className="text-xs sm:text-sm px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none cursor-pointer font-semibold text-slate-700"
                title="Jumlah data per halaman"
              >
                <option value={12}>12 / hal</option>
                <option value={24}>24 / hal</option>
                <option value={60}>60 / hal</option>
                <option value="All">Semua</option>
              </select>

              {/* Tombol Reset Filter */}
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors whitespace-nowrap"
                >
                  <RotateCcw size={13} />
                  <span>Reset</span>
                </button>
              )}

              {/* Switch Grid / Table */}
              <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 ml-auto sm:ml-0">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  title="Tampilan Kartu"
                  className={`p-1.5 rounded-lg transition-colors ${viewMode === 'grid' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  <LayoutGrid size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  title="Tampilan Tabel"
                  className={`p-1.5 rounded-lg transition-colors ${viewMode === 'table' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  <List size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* BANNER AKSI MASSAL / BULK ACTIONS */}
        {selectedPeserta.length > 0 && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900 text-white p-4 rounded-2xl shadow-lg animate-in fade-in slide-in-from-top-3 duration-200">
            <div className="flex items-center gap-2.5">
              <div className="w-2.5 h-2.5 rounded-full bg-blue-400 animate-pulse shrink-0"></div>
              <p className="text-xs sm:text-sm font-medium">
                Terpilih: <span className="font-bold text-blue-400">{selectedPeserta.length}</span> siswa
              </p>
            </div>
            <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={handleBulkBukaKunci}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-xl transition shadow-sm"
              >
                <Unlock size={13} /> Buka Kunci Massal
              </button>
              <button
                onClick={handleBulkResetDevice}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-slate-700 hover:bg-slate-600 text-white border border-slate-600 rounded-xl transition shadow-sm"
              >
                Reset Device Massal
              </button>
              <button
                onClick={() => setSelectedPeserta([])}
                className="text-xs text-slate-300 hover:text-white font-medium underline px-2 py-1"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {/* CONTENT SISWA */}
        {isLoading ? (
          <div className="py-12 text-center text-sm text-slate-500 animate-pulse font-medium bg-white rounded-2xl border border-slate-200">
            Memuat data monitoring dari server...
          </div>
        ) : viewMode === 'grid' ? (

          /* GRID VIEW (RAPI DI MOBILE MAUPUN WEB) */
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {paginatedData.length > 0 ? (
              paginatedData.map((p) => {
                const totalSoal = p.total_soal || p.totalSoal || 1;
                let progressPct = p.terjawab ? Math.round((p.terjawab / totalSoal) * 100) : 0;
                if (p.status === 'Selesai' || progressPct > 100) {
                  progressPct = 100;
                }
                const displayWaktu = p.status === 'Selesai'
                  ? (p.lama_pengerjaan || 'Selesai')
                  : (p.sisaWaktu || '-');

                const pesertaKey = p.student_exam_id ? `exam_${p.student_exam_id}` : `siswa_${p.siswa_id}`;
                const isChecked = selectedPeserta.some((item) => {
                  const itemKey = item.student_exam_id ? `exam_${item.student_exam_id}` : `siswa_${item.siswa_id}`;
                  return itemKey === pesertaKey;
                });

                return (
                  <div
                    key={pesertaKey}
                    className={`bg-white p-4 sm:p-5 rounded-2xl border transition-all flex flex-col justify-between gap-4 shadow-sm hover:shadow-md ${
                      p.status === 'Terkunci'
                        ? 'border-rose-300 bg-rose-50/25'
                        : 'border-slate-200'
                    } ${isChecked ? 'ring-2 ring-blue-500' : ''}`}
                  >
                    {/* CARD HEADER */}
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleSelectRow(p)}
                          className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                        />

                        <div
                          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full shrink-0 flex items-center justify-center text-white font-bold text-xs sm:text-sm shadow-inner ${getAvatarColor(p.nama)}`}
                        >
                          {getInitials(p.nama)}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p
                            className="font-bold text-slate-800 text-sm leading-snug line-clamp-2 break-words"
                            title={p.nama}
                          >
                            {p.nama || 'Tanpa Nama'}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="text-[11px] text-slate-500 font-mono">
                              {p.id || '-'}
                            </span>
                            {p.kelas && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-slate-100 text-slate-600">
                                {p.kelas}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {getStatusBadge(p.status)}
                      </div>
                    </div>

                    {/* PROGRESS BAR */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-500 font-medium">
                          Progres ({p.terjawab || 0}/{totalSoal} soal)
                        </span>
                        <span className="font-bold text-slate-800">{progressPct}%</span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 ${getStatusProgressBarColor(p.status)}`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>

                    {/* INFO WAKTU + TOMBOL AKSI */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 font-mono">
                          <Clock size={13} className="text-slate-400 shrink-0" />
                          <span>{p.status === 'Belum Login' ? 'Belum Mulai' : displayWaktu}</span>
                        </div>

                        {p.status === 'Selesai' && p.waktu_selesai_pengerjaan && (
                          <p className="text-[10px] text-blue-700 font-medium truncate">
                            Selesai:{' '}
                            {new Date(p.waktu_selesai_pengerjaan).toLocaleString('id-ID', {
                              dateStyle: 'short',
                              timeStyle: 'short'
                            })}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto">
                        {p.status === 'Selesai' && (
                          <button
                            type="button"
                            onClick={() => navigate(`/hasil/siswa-detail/${p.student_exam_id || p.id}`)}
                            className="px-2.5 py-1.5 text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-200 whitespace-nowrap"
                          >
                            Lihat Hasil
                          </button>
                        )}

                        {p.status === 'Terkunci' && (
                          <button
                            type="button"
                            onClick={() => handleAksiPeserta(p.student_exam_id, p.siswa_id, 'buka-kunci')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 rounded-lg shadow-sm transition-colors whitespace-nowrap"
                          >
                            <Unlock size={13} />
                            <span>Buka Kunci</span>
                          </button>
                        )}

                        {['Login', 'Mengerjakan'].includes(p.status) && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleAksiPeserta(p.student_exam_id, p.siswa_id, 'reset-login')}
                              className="px-2.5 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-800 hover:text-white rounded-lg transition-colors whitespace-nowrap"
                            >
                              Reset Device
                            </button>

                            {p.status === 'Mengerjakan' && (
                              <button
                                type="button"
                                onClick={() => handleAksiPeserta(p.student_exam_id, p.siswa_id, 'paksa-selesai')}
                                className="px-2.5 py-1.5 text-xs font-semibold bg-amber-100 text-amber-800 hover:bg-amber-600 hover:text-white rounded-lg transition-colors whitespace-nowrap"
                              >
                                Paksa Selesai
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="col-span-full py-12 px-4 text-center bg-white rounded-2xl border border-slate-200 space-y-3">
                <ShieldAlert size={32} className="mx-auto text-slate-300" />
                <p className="text-sm text-slate-600 font-medium">
                  {hasActiveFilter
                    ? 'Tidak ada siswa yang sesuai dengan kriteria filter saat ini.'
                    : 'Tidak ada aktivitas ujian pada tanggal yang dipilih.'}
                </p>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-slate-800 text-white rounded-xl hover:bg-slate-700 transition"
                  >
                    <RotateCcw size={13} /> Tampilkan Semua Siswa
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (

          /* TABLE / LIST VIEW */
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 select-none">
                  <tr>
                    <th className="px-4 py-3.5 w-[1%]">
                      <input
                        type="checkbox"
                        checked={filteredData.length > 0 && selectedPeserta.length === filteredData.length}
                        onChange={handleSelectAll}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </th>
                    <th
                      className="px-4 py-3.5 font-bold cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap"
                      onClick={() => requestSort('nama')}
                    >
                      Siswa {getSortIcon('nama')}
                    </th>
                    <th
                      className="px-4 py-3.5 font-bold cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap"
                      onClick={() => requestSort('status')}
                    >
                      Status {getSortIcon('status')}
                    </th>
                    <th
                      className="px-4 py-3.5 font-bold cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap"
                      onClick={() => requestSort('progress')}
                    >
                      Progres {getSortIcon('progress')}
                    </th>
                    <th
                      className="px-4 py-3.5 font-bold cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap"
                      onClick={() => requestSort('waktu')}
                    >
                      Waktu {getSortIcon('waktu')}
                    </th>
                    <th className="px-4 py-3.5 font-bold text-right whitespace-nowrap">
                      Aksi
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {paginatedData.length > 0 ? (
                    paginatedData.map((p) => {
                      const totalSoal = p.total_soal || p.totalSoal || 1;
                      let progressPct = p.terjawab ? Math.round((p.terjawab / totalSoal) * 100) : 0;
                      if (p.status === 'Selesai' || progressPct > 100) {
                        progressPct = 100;
                      }

                      const displayWaktu = p.status === 'Selesai'
                        ? (p.lama_pengerjaan || 'Selesai')
                        : (p.sisaWaktu || '-');

                      const pesertaKey = p.student_exam_id ? `exam_${p.student_exam_id}` : `siswa_${p.siswa_id}`;
                      const isChecked = selectedPeserta.some((item) => {
                        const itemKey = item.student_exam_id ? `exam_${item.student_exam_id}` : `siswa_${item.siswa_id}`;
                        return itemKey === pesertaKey;
                      });

                      return (
                        <tr
                          key={pesertaKey}
                          className={`transition-colors ${
                            isChecked
                              ? 'bg-blue-50/40'
                              : p.status === 'Terkunci'
                              ? 'bg-rose-50/25'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="px-4 py-3.5 w-[1%]">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleSelectRow(p)}
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                          </td>

                          <td className="px-4 py-3.5 min-w-[200px]">
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-white font-bold text-xs shadow-inner ${getAvatarColor(p.nama)}`}
                              >
                                {getInitials(p.nama)}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-800 text-xs sm:text-sm leading-snug line-clamp-1">
                                  {p.nama || 'Tanpa Nama'}
                                </p>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span className="text-[11px] text-slate-500 font-mono">{p.id || '-'}</span>
                                  {p.kelas && (
                                    <span className="px-1.5 py-0.2 text-[10px] font-semibold rounded bg-slate-100 text-slate-600">
                                      {p.kelas}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {getStatusBadge(p.status)}
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div className="w-20 sm:w-24 h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full transition-all duration-500 ${getStatusProgressBarColor(p.status)}`}
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                              <span className="text-xs font-bold text-slate-700">
                                {progressPct}% <span className="text-[10px] font-normal text-slate-400">({p.terjawab || 0}/{totalSoal})</span>
                              </span>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                            <div>{displayWaktu}</div>
                            {p.status === 'Selesai' && p.waktu_selesai_pengerjaan && (
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {new Date(p.waktu_selesai_pengerjaan).toLocaleString('id-ID', {
                                  dateStyle: 'short',
                                  timeStyle: 'short'
                                })}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <div className="flex justify-end gap-1.5">
                              {p.status === 'Selesai' && (
                                <button
                                  type="button"
                                  onClick={() => navigate(`/hasil/siswa-detail/${p.student_exam_id || p.id}`)}
                                  className="px-2.5 py-1.5 text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-200"
                                >
                                  Lihat Hasil
                                </button>
                              )}

                              {p.status === 'Terkunci' && (
                                <button
                                  type="button"
                                  onClick={() => handleAksiPeserta(p.student_exam_id, p.siswa_id, 'buka-kunci')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 rounded-lg shadow-sm transition-colors"
                                >
                                  <Unlock size={13} />
                                  Buka Kunci
                                </button>
                              )}

                              {['Login', 'Mengerjakan'].includes(p.status) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleAksiPeserta(p.student_exam_id, p.siswa_id, 'reset-login')}
                                    className="px-2.5 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
                                  >
                                    Reset Device
                                  </button>

                                  {p.status === 'Mengerjakan' && (
                                    <button
                                      type="button"
                                      onClick={() => handleAksiPeserta(p.student_exam_id, p.siswa_id, 'paksa-selesai')}
                                      className="px-2.5 py-1.5 text-xs font-semibold bg-amber-100 text-amber-800 hover:bg-amber-600 hover:text-white rounded-lg transition-colors"
                                    >
                                      Paksa Selesai
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="6" className="px-6 py-12 text-center text-sm text-slate-500 font-medium">
                        {hasActiveFilter
                          ? 'Tidak ada siswa yang sesuai dengan kriteria filter saat ini.'
                          : 'Tidak ada aktivitas ujian pada tanggal yang dipilih.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* FOOTER PAGINATION */}
        {!isLoading && filteredData.length > 0 && (
          <div className="p-4 border border-slate-200 rounded-2xl flex flex-col sm:flex-row justify-between items-center gap-3 bg-white shadow-sm">
            <span className="text-xs sm:text-sm text-slate-500 text-center sm:text-left">
              Menampilkan <strong className="text-slate-700">{startIndex + 1}</strong> - <strong className="text-slate-700">{itemsPerPage === 'All' ? filteredData.length : Math.min(startIndex + itemsPerPage, filteredData.length)}</strong> dari <strong className="text-slate-700">{filteredData.length}</strong> siswa
            </span>

            {itemsPerPage !== 'All' && totalPages > 1 && (
              <div className="flex items-center gap-1 flex-wrap justify-center">
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 text-slate-500 hover:text-slate-800 disabled:opacity-30 transition"
                >
                  <ChevronLeft size={18} />
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1).map(num => {
                  if (totalPages > 7 && (num < currentPage - 2 || num > currentPage + 2) && num !== 1 && num !== totalPages) {
                    if (num === currentPage - 3 || num === currentPage + 3) return <span key={num} className="text-slate-400 px-1">...</span>;
                    return null;
                  }

                  return (
                    <button
                      key={num}
                      onClick={() => setCurrentPage(num)}
                      className={`min-w-8 h-8 px-2 flex items-center justify-center rounded-lg text-xs sm:text-sm font-semibold transition ${
                        currentPage === num
                          ? 'bg-slate-800 text-white shadow-sm'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}

                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="p-1.5 text-slate-500 hover:text-slate-800 disabled:opacity-30 transition"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* KANAN: SIDEBAR WIDGETS */}
      <div className="w-full lg:w-80 shrink-0 space-y-5">
        
        {/* TRAFFIC CHART */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden">
          <div className="absolute inset-x-0 top-16 bottom-14 flex flex-col justify-between px-5">
            <div className="border-t border-slate-100 w-full h-px"></div>
            <div className="border-t border-slate-100 w-full h-px"></div>
          </div>

          <div className="flex justify-between items-center mb-6 relative z-10">
            <h3 className="font-bold text-sm text-slate-800">Traffic Aktivitas</h3>
            <div className={`p-1.5 rounded-full ${trafficData[trafficData.length - 1] > 0 ? 'bg-emerald-100 text-emerald-600 animate-pulse' : 'bg-slate-100 text-slate-400'}`}>
              <Activity size={16} />
            </div>
          </div>
          
          <div className="flex items-end gap-1.5 sm:gap-2 h-32 w-full pt-4 relative z-10">
            {trafficData.map((h, i) => {
              const heightPercentage = Math.max((h / maxTraffic) * 100, 5);
              return (
                <div key={i} className="flex-1 flex flex-col justify-end items-center group relative h-full" title={`${h} aktivitas`}>
                  <div className="absolute -top-7 bg-slate-800 text-white text-[10px] px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-20 whitespace-nowrap shadow-sm">
                    {h} Aktivitas
                  </div>

                  <div
                    className={`w-full rounded-t-sm transition-all duration-300 relative z-10 ${
                      i === trafficData.length - 1
                        ? h > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-emerald-300'
                        : h > 0
                          ? 'bg-blue-400 group-hover:bg-blue-500'
                          : 'bg-slate-100 group-hover:bg-slate-200'
                    }`}
                    style={{ height: `${heightPercentage}%` }}
                  ></div>
                </div>
              );
            })}
          </div>
          
          <div className="flex justify-between mt-2 text-[10px] text-slate-500 font-bold uppercase tracking-wider relative z-10">
            <span>{trafficStartTime || "08:00"}</span>
            <span className="text-emerald-600 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> LIVE NOW
            </span>
          </div>
        </div>

        {/* ACTIVITY LOGS */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex-1">
          <div className="flex justify-between items-center mb-5">
            <h3 className="font-bold text-sm text-slate-800">Log Aktivitas</h3>
            <button
              onClick={() => navigate('/admin/logs')}
              className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 transition-all"
            >
              Lihat Semua <Eye size={13} />
            </button>
          </div>
          
          <div className="space-y-4 max-h-125 overflow-y-auto pr-1">
            {logs.length > 0 ? logs.map((log) => (
              <div key={log.id || Math.random()} className="flex items-start gap-3">
                <div className={`mt-0.5 w-6 h-6 rounded-full shrink-0 flex items-center justify-center bg-slate-50 border border-slate-100 ${
                  log.type === 'start' ? 'text-emerald-500' :
                  log.type === 'warning' ? 'text-amber-500' :
                  log.type === 'error' ? 'text-rose-500' : 'text-blue-500'
                }`}>
                  {log.type === 'start' ? <ArrowRightCircle size={14} /> :
                   log.type === 'warning' ? <div className="w-2.5 h-2.5 rounded-full bg-amber-500" /> :
                   log.type === 'error' ? <AlertTriangle size={13} /> :
                   <CheckCircle2 size={14} />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-700 font-medium leading-relaxed break-words">{log.text}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">{log.time}</p>
                </div>
              </div>
            )) : (
              <p className="text-xs text-slate-400 text-center py-6">Belum ada aktivitas terekam.</p>
            )}
          </div>
        </div>
        
      </div>
    </div>
  );
};

export default LiveMonitoring;