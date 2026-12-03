import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Download, Edit, Trash2, Users, CheckCircle, MoreHorizontal, XCircle, Search,
  Upload, FileSpreadsheet, ChevronLeft, ChevronRight, CheckSquare, 
  ArrowUpDown, ArrowUp, ArrowDown, RefreshCcw, GraduationCap, Loader2, CheckCircle2
} from 'lucide-react';
import Swal from 'sweetalert2';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';

import Button from '../../components/Button';
import Modal from '../../components/Modal'; 
import api from '../../api/axiosConfig'; 
import { downloadTemplateSiswa } from '../../utils/excelTemplates';

const ENDPOINT = '/api/siswa'; 

const ManajemenSiswa = () => {
  const currentUser = JSON.parse(localStorage.getItem('user')) || {};
  const userRole = currentUser.role?.toLowerCase() || 'guru';

  // ==========================================
  // 1. STATE DATA
  // ==========================================
  const [siswa, setSiswa] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [classes, setClasses] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // STATE MODALS & FORM
  const [isModalFormOpen, setIsModalFormOpen] = useState(false);
  const [isModalImportOpen, setIsModalImportOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editId, setEditId] = useState(null);
  const [formData, setFormData] = useState({
    nis: '', nisn: '', no_peserta: '', nama: '', class_id: '', is_locked: 0, status: 'Aktif'
  });
  const [importFile, setImportFile] = useState(null);

  // STATE ANIMASI IMPORT
  const [importStage, setImportStage] = useState('idle'); // 'idle' | 'uploading' | 'syncing' | 'done'
  const [importProgress, setImportProgress] = useState(0);
  const progressTimerRef = useRef(null);

  // STATE PENCARIAN, FILTER, PAGINASI, SORTIR
  const [searchTerm, setSearchTerm] = useState('');
  const [filterKelas, setFilterKelas] = useState('Semua Kelas');
  const [filterStatus, setFilterStatus] = useState('Aktif'); // Default tampilkan siswa Aktif, bisa diubah ke Semua / Lulus / Keluar
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });

  // STATE CHECKBOX / BULK ACTIONS
  const [selectedSiswa, setSelectedSiswa] = useState([]);
  const [targetClassId, setTargetClassId] = useState('');

  // ==========================================
  // 2. API CALLS (FETCH DATA)
  // ==========================================
  const fetchSiswa = async () => {
    setIsLoading(true);
    try {
      const response = await api.get(ENDPOINT);
      if (response.data.success) setSiswa(response.data.data);
    } catch (error) {
      toast.error('Gagal mengambil data siswa dari server.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchClasses = async () => {
    try {
      const response = await api.get('/api/master/classes'); 
      if (response.data.success) setClasses(response.data.data);
    } catch (error) {
      console.error('Error fetching data kelas:', error);
    }
  };

  useEffect(() => {
    fetchSiswa();
    fetchClasses(); 
    return () => {
      if (progressTimerRef.current) clearInterval(progressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setCurrentPage(1);
    setSelectedSiswa([]); 
    setTargetClassId(''); 
  }, [searchTerm, filterKelas, filterStatus, itemsPerPage]);

  // ==========================================
  // 3. LOGIKA FILTER, SORTIR & PAGINASI
  // ==========================================
  const filteredSiswa = useMemo(() => {
    return siswa.filter(item => {
      const matchSearch = (item.nama?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
                          (item.nis?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
                          (item.nisn?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
                          (item.no_peserta?.toLowerCase() || '').includes(searchTerm.toLowerCase());
      
      let matchKelas = true;
      if (filterKelas !== 'Semua Kelas') {
        matchKelas = String(item.class_id) === String(filterKelas);
      }

      let matchStatus = true;
      if (filterStatus !== 'Semua Status') {
        const itemStatus = item.status || item.status_akademik || 'Aktif';
        matchStatus = itemStatus === filterStatus;
      }

      return matchSearch && matchKelas && matchStatus;
    });
  }, [siswa, searchTerm, filterKelas, filterStatus]);

  const sortedSiswa = useMemo(() => {
    let sortableItems = [...filteredSiswa];
    if (sortConfig.key !== null) {
      sortableItems.sort((a, b) => {
        let aValue = a[sortConfig.key] ?? '';
        let bValue = b[sortConfig.key] ?? '';

        if (!isNaN(aValue) && !isNaN(bValue) && aValue !== '' && bValue !== '') {
          aValue = Number(aValue);
          bValue = Number(bValue);
        } else {
          aValue = String(aValue).toLowerCase();
          bValue = String(bValue).toLowerCase();
        }

        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return sortableItems;
  }, [filteredSiswa, sortConfig]);

  const totalItems = sortedSiswa.length;
  const isAll = itemsPerPage === 'all';
  const totalPages = isAll ? 1 : (Math.ceil(totalItems / itemsPerPage) || 1);
  const startIndex = isAll ? 0 : (currentPage - 1) * itemsPerPage;
  const endIndex = isAll ? totalItems : Math.min(startIndex + itemsPerPage, totalItems);
  const currentItems = sortedSiswa.slice(startIndex, endIndex);

  // ==========================================
  // 4. HANDLERS UI, SORTIR & BADGE
  // ==========================================
  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc';
    setSortConfig({ key, direction });
  };

  const getSortIcon = (key) => {
    if (sortConfig.key !== key) return <ArrowUpDown size={14} className="text-slate-300 inline ml-1 opacity-50 group-hover:opacity-100 transition-opacity" />;
    if (sortConfig.direction === 'asc') return <ArrowUp size={14} className="text-blue-600 inline ml-1" />;
    return <ArrowDown size={14} className="text-blue-600 inline ml-1" />;
  };

  const renderStatusBadge = (statusVal) => {
    const stat = statusVal || 'Aktif';
    switch(stat) {
      case 'Aktif': return <span className="bg-emerald-100 text-emerald-700 px-3 py-1 text-xs font-semibold rounded-full border border-emerald-200">AKTIF</span>;
      case 'Lulus': return <span className="bg-blue-100 text-blue-700 px-3 py-1 text-xs font-semibold rounded-full border border-blue-200">LULUS</span>;
      case 'Keluar': return <span className="bg-rose-100 text-rose-700 px-3 py-1 text-xs font-semibold rounded-full border border-rose-200">KELUAR</span>;
      default: return <span className="bg-slate-100 text-slate-700 px-3 py-1 text-xs font-semibold rounded-full border border-slate-200">{stat.toUpperCase()}</span>;
    }
  };

  // ==========================================
  // 5. HANDLERS CHECKBOX & BULK ACTIONS
  // ==========================================
  const handleSelectAll = (e) => {
    if (e.target.checked) setSelectedSiswa(currentItems.map(item => item.id));
    else setSelectedSiswa([]);
  };

  const handleSelectRow = (id) => {
    setSelectedSiswa(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
  };

  const handleBulkDelete = async () => {
    const result = await Swal.fire({
      title: `Nonaktifkan (Keluar) ${selectedSiswa.length} Siswa?`,
      text: "Status akademik siswa akan diubah menjadi Keluar (riwayat nilai tetap aman).",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444', cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Ubah ke Keluar!', cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      const toastId = toast.loading('Sedang memperbarui data massal...');
      try {
        await Promise.all(selectedSiswa.map(id => api.delete(`${ENDPOINT}/${id}`)));
        toast.success(`${selectedSiswa.length} siswa berhasil diubah statusnya menjadi Keluar!`, { id: toastId });
        setSelectedSiswa([]); fetchSiswa(); 
      } catch (error) { toast.error('Gagal memproses beberapa atau semua data!', { id: toastId }); }
    }
  };

  const handleBulkStatusUpdate = async (newLocked) => {
    const actionText = newLocked === 1 ? 'Kunci Akun' : 'Aktifkan Akun & Status';
    const result = await Swal.fire({
      title: `${actionText} (${selectedSiswa.length} Siswa)?`,
      text: newLocked === 0 
        ? "Status akademik siswa terpilih juga akan dikembalikan menjadi Aktif."
        : "Akun siswa terpilih akan dikunci sementara.",
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: newLocked === 1 ? '#ef4444' : '#10b981', cancelButtonColor: '#64748b',
      confirmButtonText: `Ya, Lanjutkan!`, cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      const toastId = toast.loading(`Sedang memproses ${selectedSiswa.length} siswa...`);
      try {
        await Promise.all(selectedSiswa.map(id => {
          const existingData = siswa.find(s => s.id === id);
          return api.put(`${ENDPOINT}/${id}`, { 
            ...existingData, 
            is_locked: newLocked,
            status: newLocked === 0 ? 'Aktif' : (existingData.status || 'Aktif')
          });
        }));
        toast.success(`${selectedSiswa.length} akun siswa berhasil diperbarui!`, { id: toastId });
        setSelectedSiswa([]); fetchSiswa(); 
      } catch (error) { toast.error('Gagal memperbarui status akun!', { id: toastId }); }
    }
  };

  const handleBulkLuluskan = async () => {
    const result = await Swal.fire({
      title: `Luluskan ${selectedSiswa.length} Siswa?`,
      text: "Status akademik siswa diubah menjadi Lulus dan akun otomatis dikunci.",
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#3b82f6', cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Luluskan!', cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      const toastId = toast.loading('Sedang memproses kelulusan massal...');
      try {
        await Promise.all(selectedSiswa.map(id => {
          const existingData = siswa.find(s => s.id === id);
          return api.put(`${ENDPOINT}/${id}`, { ...existingData, status: 'Lulus', is_locked: 1 });
        }));
        toast.success(`${selectedSiswa.length} siswa berhasil diluluskan!`, { id: toastId });
        setSelectedSiswa([]); fetchSiswa(); 
      } catch (error) { toast.error('Gagal memproses kelulusan siswa!', { id: toastId }); }
    }
  };

  const handleBulkUpgradeClass = async () => {
    if (!targetClassId) return toast.warning('Pilih kelas tujuan terlebih dahulu pada dropdown!');
    const targetClassName = classes.find(c => String(c.id) === String(targetClassId))?.nama_kelas || 'Kelas Baru';

    const result = await Swal.fire({
      title: `Pindahkan ${selectedSiswa.length} Siswa?`,
      text: `Data siswa yang dicentang akan dipindahkan ke ${targetClassName}.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#2563eb', cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Pindahkan!', cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      const toastId = toast.loading('Sedang memindahkan kelas siswa...');
      try {
        const response = await api.put(`${ENDPOINT}/upgrade-class`, { studentIds: selectedSiswa, newClassId: targetClassId });
        if (response.data.success) {
          toast.success(response.data.message || 'Siswa berhasil dipindahkan!', { id: toastId });
          setSelectedSiswa([]); setTargetClassId(''); fetchSiswa(); 
        } else { toast.error(response.data.message || 'Gagal memindahkan siswa.', { id: toastId }); }
      } catch (error) { toast.error(error.response?.data?.message || 'Terjadi kesalahan server!', { id: toastId }); }
    }
  };

  const handleBulkResetDevice = async () => {
    const result = await Swal.fire({
      title: `Reset Device ${selectedSiswa.length} Siswa?`,
      text: "Semua siswa yang dicentang akan dikeluarkan dari perangkat mereka saat ini dan bisa login kembali.",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3b82f6', cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Reset Massal!', cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      const toastId = toast.loading('Sedang me-reset device siswa...');
      try {
        await Promise.all(selectedSiswa.map(id => api.post('/api/admin/peserta/reset-login', { id: id })));
        toast.success(`${selectedSiswa.length} device siswa berhasil di-reset!`, { id: toastId });
        setSelectedSiswa([]); fetchSiswa(); 
      } catch (error) { toast.error('Gagal me-reset beberapa device!', { id: toastId }); }
    }
  };

  // ==========================================
  // 6. HANDLERS NORMAL (CRUD, EXPORT & IMPORT)
  // ==========================================
  const handleResetDevice = async (id) => {
    const result = await Swal.fire({
      title: 'Reset Login/Device?',
      text: "Siswa akan bisa login kembali di perangkat baru.",
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#3b82f6', cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Reset!', cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      try {
        const res = await api.post('/api/admin/peserta/reset-login', { id: id });
        if (res.data.success) {
          toast.success('Device siswa berhasil di-reset!');
          fetchSiswa();
        }
      } catch (error) { toast.error(error.response?.data?.message || 'Gagal reset device!'); }
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    let parsedValue = value;
    
    if (name === 'class_id' || name === 'is_locked') {
      parsedValue = Number(value);
    }

    // Jika status akademik diubah ke Keluar/Lulus, otomatis set kunci akun = 1; jika Aktif, buka kunci = 0
    if (name === 'status') {
      setFormData(prev => ({
        ...prev,
        status: value,
        is_locked: value === 'Aktif' ? 0 : 1
      }));
      return;
    }
    
    setFormData({ ...formData, [name]: parsedValue });
  };

  const handleOpenAdd = () => {
    setIsEditMode(false);
    setFormData({ nis: '', nisn: '', no_peserta: '', nama: '', class_id: '', is_locked: 0, status: 'Aktif' });
    setIsModalFormOpen(true);
  };

  const handleOpenEdit = (item) => {
    setIsEditMode(true);
    setEditId(item.id);
    setFormData({ 
      nis: item.nis, 
      nisn: item.nisn || '', 
      no_peserta: item.no_peserta, 
      nama: item.nama, 
      class_id: item.class_id, 
      is_locked: item.is_locked || 0,
      status: item.status || item.status_akademik || 'Aktif'
    });
    setIsModalFormOpen(true);
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    
    try {
      let response;
      if (isEditMode) response = await api.put(`${ENDPOINT}/${editId}`, formData);
      else response = await api.post(ENDPOINT, formData);

      if (response.data.success) {
        toast.success(response.data.message || 'Data siswa berhasil disimpan!');
        setIsModalFormOpen(false); 
        fetchSiswa(); 
      } else toast.error(response.data.message || 'Gagal menyimpan data siswa.');
    } catch (error) { 
      toast.error(error.response?.data?.message || 'Terjadi kesalahan pada server!'); 
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    const result = await Swal.fire({
      title: 'Nonaktifkan Siswa (Keluar)?', 
      text: "Status siswa akan diubah menjadi Keluar (dapat diaktifkan kembali melalui filter status Keluar).", 
      icon: 'warning',
      showCancelButton: true, confirmButtonColor: '#ef4444', cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Ubah ke Keluar!', cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      try {
        const response = await api.delete(`${ENDPOINT}/${id}`);
        if (response.data.success) { toast.success(response.data.message || 'Status diubah ke Keluar!'); fetchSiswa(); }
      } catch (error) { toast.error('Gagal memperbarui status siswa!'); }
    }
  };

  // Export Excel sesuai format Template Import agar mudah ganti No Peserta lalu Import ulang
  const handleExportExcel = () => {
    if (sortedSiswa.length === 0) return toast.warning('Tidak ada data siswa untuk diexport.');
    try {
      const rows = sortedSiswa.map(s => ({
        'NIS': s.nis || '',
        'NISN': s.nisn || '',
        'No Peserta': s.no_peserta || '',
        'Nama Siswa': s.nama || '',
        'Kelas': s.nama_kelas || '',
        'Status (0=Aktif, 1=Terkunci)': s.is_locked ? 1 : 0,
        'Status Akademik': s.status || 'Aktif'
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');
      XLSX.writeFile(wb, `Data_Siswa_${filterStatus.replace(/\s+/g, '_')}.xlsx`);
      toast.success('File Excel data siswa berhasil diunduh!');
    } catch (err) {
      toast.error('Gagal mengexport data siswa.');
    }
  };

  const openImportModal = () => {
    setImportFile(null);
    setImportStage('idle');
    setImportProgress(0);
    setIsModalImportOpen(true);
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!importFile) return toast.warning('Pilih file Excel terlebih dahulu!');
    if (isSubmitting) return;

    setIsSubmitting(true);
    setImportStage('uploading');
    setImportProgress(15);

    // Simulasi progres halus saat server memproses transaksi Excel
    progressTimerRef.current = setInterval(() => {
      setImportProgress(prev => {
        if (prev >= 45 && prev < 85) {
          setImportStage('syncing');
        }
        if (prev >= 90) return 90;
        return prev + Math.floor(Math.random() * 12) + 4;
      });
    }, 300);

    const dataForm = new FormData(); 
    dataForm.append('file', importFile);

    try {
      const response = await api.post(`${ENDPOINT}/import`, dataForm, { 
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      clearInterval(progressTimerRef.current);

      if (response.data.success) {
        setImportStage('done');
        setImportProgress(100);
        toast.success(response.data.message || 'Data & nomor peserta berhasil disinkronkan!');
        fetchSiswa();

        setTimeout(() => {
          setIsModalImportOpen(false);
          setImportFile(null);
          setImportStage('idle');
          setImportProgress(0);
          setIsSubmitting(false);
        }, 1200);
      } else {
        setImportStage('idle');
        setImportProgress(0);
        setIsSubmitting(false);
        toast.error(response.data.message || 'Gagal mengimpor data.');
      }
    } catch (error) { 
      clearInterval(progressTimerRef.current);
      setImportStage('idle');
      setImportProgress(0);
      setIsSubmitting(false);
      toast.error(error.response?.data?.message || 'Gagal mengimpor file Excel!'); 
    }
  };

  const getStatusPill = (isLogin, isLocked) => {
    if (isLocked === true || isLocked == 1) return <span className="bg-rose-100 text-rose-700 px-3 py-1 text-xs font-semibold rounded-full border border-rose-200">TERKUNCI</span>;
    if (isLogin === true || isLogin == 1) return <span className="bg-emerald-100 text-emerald-700 px-3 py-1 text-xs font-semibold rounded-full border border-emerald-200">AKTIF / ONLINE</span>;
    return <span className="bg-slate-100 text-slate-600 px-3 py-1 text-xs font-semibold rounded-full border border-slate-200">AKTIF / OFFLINE</span>;
  };

  // Hitung statistik khusus siswa berstatus Aktif agar akurat
  const siswaAktifList = useMemo(() => siswa.filter(s => (s.status || 'Aktif') === 'Aktif'), [siswa]);

  // ==========================================
  // 7. RENDER UI
  // ==========================================
  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-10">
      
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Manajemen Siswa</h1>
          <p className="text-sm text-slate-500 mt-1">Portal Akademik / Daftar Siswa</p>
        </div>
        
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {userRole === 'admin' && (
            <Button variant="primary" className="flex items-center gap-2 bg-slate-800 hover:bg-slate-900 text-white shadow-md rounded-xl px-5" onClick={handleOpenAdd}>
              <Users size={18} /> Tambah Siswa Baru
            </Button>
          )}
        </div>
      </div>

      {/* STATS CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-6 rounded-2xl border border-slate-200 flex items-center gap-5 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center"><Users size={24} /></div>
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">SISWA AKTIF</p>
            <p className="text-2xl font-black text-slate-800">{siswaAktifList.length}</p>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl border border-slate-200 flex items-center gap-5 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center"><CheckCircle size={24} /></div>
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">ONLINE / AKTIF</p>
            <p className="text-2xl font-black text-emerald-600">{siswaAktifList.filter(s => s.is_login && (!s.is_locked || s.is_locked == 0)).length}</p>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl border border-slate-200 flex items-center gap-5 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center"><MoreHorizontal size={24} /></div>
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">OFFLINE / AKTIF</p>
            <p className="text-2xl font-black text-amber-600">{siswaAktifList.filter(s => !s.is_login && (!s.is_locked || s.is_locked == 0)).length}</p>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl border border-slate-200 flex items-center gap-5 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center"><XCircle size={24} /></div>
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">LULUS / KELUAR</p>
            <p className="text-2xl font-black text-rose-600">{siswa.filter(s => (s.status || 'Aktif') !== 'Aktif').length}</p>
          </div>
        </div>
      </div>

      {/* TABLE SECTION */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        
        {/* Table Toolbar */}
        <div className="p-5 border-b border-slate-100 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 bg-slate-50/50">
          
          <div className="flex flex-col sm:flex-row items-center gap-3 w-full xl:w-auto">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                placeholder="Cari nama, NIS, No. Peserta..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-blue-500 shadow-sm" 
              />
            </div>
            
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-sm text-slate-500 hidden sm:block">Filter:</span>
              <select 
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-700 focus:outline-none focus:border-blue-500 shadow-sm font-medium cursor-pointer"
              >
                <option value="Semua Kelas">Semua Kelas</option>
                {classes.map(c => <option key={c.id} value={c.id}>{c.nama_kelas}</option>)}
              </select>
            </div>

            {/* Filter Status Akademik (Aktif / Lulus / Keluar / Semua) */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select 
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-700 focus:outline-none focus:border-blue-500 shadow-sm font-semibold cursor-pointer"
              >
                <option value="Aktif">Status: Aktif</option>
                <option value="Keluar">Status: Keluar</option>
                <option value="Lulus">Status: Lulus</option>
                <option value="Semua Status">Semua Status</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full xl:w-auto mt-2 xl:mt-0">
            {userRole === 'admin' && (
              <Button variant="outline" className="flex items-center gap-2 text-sm py-2 shadow-sm border-slate-200 bg-white w-full sm:w-auto justify-center" onClick={openImportModal}>
                <Upload size={16} /> Import / Update No. Peserta
              </Button>
            )}
            <Button variant="outline" onClick={handleExportExcel} className="flex items-center gap-2 text-sm py-2 shadow-sm border-slate-200 bg-white w-full sm:w-auto justify-center">
              <Download size={16} /> Export
            </Button>
          </div>
        </div>

        {/* PANEL BULK ACTIONS */}
        {selectedSiswa.length > 0 && userRole === 'admin' && (
          <div className="bg-blue-50 px-5 py-3 border-b border-blue-100 flex flex-col md:flex-row items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-2 text-blue-800 font-semibold text-sm">
              <CheckSquare size={18} />
              <span>{selectedSiswa.length} Siswa Terpilih</span>
            </div>
            
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 bg-white rounded-lg border border-blue-200 p-1 shadow-sm">
                <select 
                  value={targetClassId}
                  onChange={(e) => setTargetClassId(e.target.value)}
                  className="text-xs border-none bg-transparent outline-none cursor-pointer text-slate-700 px-2 font-medium min-w-30"
                >
                  <option value="">-- Pilih Kelas Baru --</option>
                  {classes.map(c => <option key={c.id} value={c.id}>{c.nama_kelas}</option>)}
                </select>
                <button onClick={handleBulkUpgradeClass} className="px-3 py-1 text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 rounded-md transition-colors">
                  Pindah Kelas
                </button>
              </div>

              <span className="hidden md:block w-px h-6 bg-blue-200 mx-1"></span>

              <button onClick={() => handleBulkStatusUpdate(0)} className="px-3 py-1.5 text-xs font-bold bg-emerald-100 text-emerald-700 hover:bg-emerald-200 rounded-lg transition-colors border border-emerald-200">
                Aktifkan
              </button>
              <button onClick={() => handleBulkStatusUpdate(1)} className="px-3 py-1.5 text-xs font-bold bg-rose-100 text-rose-700 hover:bg-rose-200 rounded-lg transition-colors border border-rose-200">
                Kunci Akun
              </button>

              <button onClick={handleBulkLuluskan} className="px-3 py-1.5 text-xs font-bold bg-blue-100 text-blue-700 hover:bg-blue-200 rounded-lg transition-colors border border-blue-200 flex items-center gap-1.5">
                <GraduationCap size={14} /> Luluskan
              </button>
              
              <button onClick={handleBulkResetDevice} className="px-3 py-1.5 text-xs font-bold bg-sky-100 text-sky-700 hover:bg-sky-200 rounded-lg transition-colors border border-sky-200 flex items-center gap-1.5">
                <RefreshCcw size={14} /> Reset Device
              </button>

              <button onClick={handleBulkDelete} className="px-3 py-1.5 text-xs font-bold bg-white text-red-600 hover:bg-red-50 rounded-lg transition-colors border border-red-200 shadow-sm flex items-center gap-1.5">
                <Trash2 size={14} /> Keluarkan
              </button>
            </div>
          </div>
        )}

        {/* Table List */}
        <div className="overflow-x-auto min-h-75">
          <table className="w-full text-left text-sm text-slate-700 min-w-max">
            <thead className="bg-white text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200 select-none">
              <tr>
                <th scope="col" className="px-4 py-4 sm:px-6 sm:py-5 w-12 whitespace-nowrap">
                  <input 
                    type="checkbox" 
                    onChange={handleSelectAll}
                    checked={currentItems.length > 0 && selectedSiswa.length === currentItems.length}
                    className="rounded text-blue-600 focus:ring-blue-500 border-slate-300 cursor-pointer w-4 h-4" 
                  />
                </th>
                <th scope="col" className="px-4 py-4 sm:px-6 sm:py-5 whitespace-nowrap cursor-pointer hover:bg-slate-50 group" onClick={() => handleSort('nisn')}>
                  ID / NISN {getSortIcon('nisn')}
                </th>
                <th scope="col" className="px-4 py-4 sm:px-6 sm:py-5 whitespace-nowrap cursor-pointer hover:bg-slate-50 group" onClick={() => handleSort('nama')}>
                  NAMA LENGKAP {getSortIcon('nama')}
                </th>
                <th scope="col" className="px-4 py-4 sm:px-6 sm:py-5 whitespace-nowrap cursor-pointer hover:bg-slate-50 group" onClick={() => handleSort('class_id')}>
                  KELAS {getSortIcon('class_id')}
                </th>
                <th scope="col" className="px-4 py-4 sm:px-6 sm:py-5 whitespace-nowrap cursor-pointer hover:bg-slate-50 group" onClick={() => handleSort('status')}>
                  AKADEMIK {getSortIcon('status')}
                </th>
                <th scope="col" className="px-4 py-4 sm:px-6 sm:py-5 whitespace-nowrap cursor-pointer hover:bg-slate-50 group" onClick={() => handleSort('is_login')}>
                  STATUS LOGIN {getSortIcon('is_login')}
                </th>
                {userRole === 'admin' && (
                  <th scope="col" className="px-4 py-4 sm:px-6 sm:py-5 text-right whitespace-nowrap">AKSI</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr><td colSpan={userRole === 'admin' ? 7 : 6} className="text-center py-10 text-slate-500">Memuat data...</td></tr>
              ) : currentItems.length === 0 ? (
                <tr><td colSpan={userRole === 'admin' ? 7 : 6} className="text-center py-10 text-slate-500">Tidak ada data siswa yang ditemukan.</td></tr>
              ) : (
                currentItems.map((item) => (
                  <tr key={item.id} className={`hover:bg-slate-50 transition-colors ${selectedSiswa.includes(item.id) ? 'bg-blue-50/30' : ''}`}>
                    <td className="px-4 py-3 sm:px-6 sm:py-4 whitespace-nowrap">
                      <input 
                        type="checkbox" 
                        checked={selectedSiswa.includes(item.id)}
                        onChange={() => handleSelectRow(item.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer w-4 h-4" 
                      />
                    </td>
                    <td className="px-4 py-3 sm:px-6 sm:py-4 whitespace-nowrap">
                      <p className="font-semibold text-slate-600">{item.nisn || '-'}</p>
                    </td>
                    <td className="px-4 py-3 sm:px-6 sm:py-4 whitespace-nowrap min-w-[250px]">
                      <div className="flex items-center gap-3">
                        <img src={`https://api.dicebear.com/7.x/initials/svg?seed=${item.nama}&backgroundColor=0f172a,2563eb,059669&textColor=ffffff`} alt={item.nama} className="w-10 h-10 rounded-full shadow-sm" />
                        <div>
                          <p className="font-bold text-slate-800 text-sm">{item.nama}</p>
                          <p className="text-[11px] text-slate-500 font-medium">
                            NIS: <span className="font-semibold text-slate-700">{item.nis}</span> &bull; No.Ujian: <span className="font-bold text-indigo-600">{item.no_peserta}</span>
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 sm:px-6 sm:py-4 font-semibold text-slate-600 whitespace-nowrap">{item.nama_kelas || `ID: ${item.class_id}`}</td>
                    
                    <td className="px-4 py-3 sm:px-6 sm:py-4 whitespace-nowrap">
                      {renderStatusBadge(item.status)}
                    </td>
                    
                    <td className="px-4 py-3 sm:px-6 sm:py-4 whitespace-nowrap">
                      {getStatusPill(item.is_login, item.is_locked)}
                    </td>
                    {userRole === 'admin' && (
                      <td className="px-4 py-3 sm:px-6 sm:py-4 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => handleResetDevice(item.id)} className="p-2 text-slate-400 hover:text-sky-600 hover:bg-sky-50 rounded-lg transition-colors" title="Reset Device Login">
                            <RefreshCcw size={16} />
                          </button>
                          <button onClick={() => handleOpenEdit(item)} className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                            <Edit size={16} />
                          </button>
                          <button onClick={() => handleDelete(item.id)} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="Nonaktifkan (Keluar)">
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginasi */}
        {!isLoading && totalItems > 0 && (
          <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-4 bg-white text-sm text-slate-500">
            <div className="flex items-center gap-3">
              <select 
                value={itemsPerPage} 
                onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="border border-slate-200 rounded-md px-2 py-1 outline-none focus:border-blue-500 cursor-pointer text-slate-600 bg-white"
              >
                <option value={10}>10 Baris</option>
                <option value={20}>20 Baris</option>
                <option value={50}>50 Baris</option>
                <option value="all">Semua</option>
              </select>
              <span>Menampilkan {startIndex + 1} - {endIndex} dari {totalItems} siswa</span>
            </div>

            <div className="flex items-center gap-1">
              <button 
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1.5 text-slate-400 hover:text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-md hover:bg-slate-50 transition-colors"
              >
                <ChevronLeft size={18} />
              </button>
              
              {Array.from({ length: totalPages }).map((_, idx) => {
                const pageNum = idx + 1;
                if (
                  totalPages <= 5 || 
                  pageNum === 1 || 
                  pageNum === totalPages || 
                  (pageNum >= currentPage - 1 && pageNum <= currentPage + 1)
                ) {
                  return (
                    <button
                      key={idx}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`w-8 h-8 rounded-md flex items-center justify-center font-medium transition-colors ${
                        currentPage === pageNum 
                          ? 'bg-slate-800 text-white shadow-sm' 
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                } else if (pageNum === currentPage - 2 || pageNum === currentPage + 2) {
                  return <span key={idx} className="px-1 text-slate-400">...</span>;
                }
                return null;
              })}

              <button 
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-1.5 text-slate-400 hover:text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-md hover:bg-slate-50 transition-colors"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL FORM (ADD/EDIT) */}
      <Modal isOpen={isModalFormOpen} onClose={() => !isSubmitting && setIsModalFormOpen(false)} title={isEditMode ? "Edit Data Siswa" : "Tambah Siswa Baru"}>
        <form onSubmit={handleSubmitForm} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-bold text-slate-700">NIS <span className="text-red-500">*</span></label>
              <input type="text" name="nis" value={formData.nis} onChange={handleChange} placeholder="Nomor Induk Siswa" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 transition-all shadow-sm" required />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-bold text-slate-700">NISN</label>
              <input type="text" name="nisn" value={formData.nisn} onChange={handleChange} placeholder="Nomor Induk Siswa Nasional" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 transition-all shadow-sm" />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-bold text-slate-700">No Peserta Ujian <span className="text-red-500">*</span></label>
              <input type="text" name="no_peserta" value={formData.no_peserta} onChange={handleChange} placeholder="Contoh: 01-123-456" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 transition-all shadow-sm" required />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-bold text-slate-700">Kelas <span className="text-red-500">*</span></label>
              <select name="class_id" value={formData.class_id} onChange={handleChange} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 transition-all shadow-sm font-medium" required>
                <option value="">-- Pilih Kelas --</option>
                {classes.map(c => (
                  <option key={c.id} value={c.id}>{c.nama_kelas} (Tingkat {c.tingkat})</option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label className="text-sm font-bold text-slate-700">Nama Lengkap <span className="text-red-500">*</span></label>
              <input type="text" name="nama" value={formData.nama} onChange={handleChange} placeholder="Nama lengkap sesuai ijazah" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 transition-all shadow-sm" required />
            </div>

            {/* DROPDOWN STATUS AKADEMIK (Sesuai ENUM DB: Aktif, Lulus, Keluar) */}
            <div className="md:col-span-1 space-y-1.5">
              <label className="text-sm font-bold text-slate-700">Status Akademik <span className="text-red-500">*</span></label>
              <select name="status" value={formData.status} onChange={handleChange} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 transition-all shadow-sm font-medium" required>
                <option value="Aktif">Aktif</option>
                <option value="Lulus">Lulus</option>
                <option value="Keluar">Keluar</option>
              </select>
            </div>

            <div className="md:col-span-1 space-y-1.5">
              <label className="text-sm font-bold text-slate-700">Status Akun <span className="text-red-500">*</span></label>
              <select name="is_locked" value={formData.is_locked} onChange={handleChange} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:bg-white focus:border-blue-500 transition-all shadow-sm font-medium" required>
                <option value={0}>Aktif (Bisa Login)</option>
                <option value={1}>Terkunci (Tidak Bisa Login)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-5 border-t border-slate-100">
            <Button type="button" variant="outline" className="border-slate-200" disabled={isSubmitting} onClick={() => setIsModalFormOpen(false)}>Batal</Button>
            <Button type="submit" variant="primary" disabled={isSubmitting} className="bg-blue-600 hover:bg-blue-700 text-white shadow-md disabled:opacity-70 disabled:cursor-not-allowed">
              {isSubmitting ? 'Menyimpan...' : 'Simpan Data'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL IMPORT EXCEL + ANIMASI PROGRESS */}
      <Modal isOpen={isModalImportOpen} onClose={() => !isSubmitting && setIsModalImportOpen(false)} title="Import & Update No. Peserta Siswa (Excel)">
        <form onSubmit={handleImportSubmit} className="space-y-5">
          <div className="bg-blue-50/70 border border-blue-100 p-4 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-blue-900">Pembaruan Otomatis Berdasarkan NIS</p>
              <p className="text-xs text-blue-700 mt-0.5">
                Urutan baris di Excel boleh acak. Jika NIS cocok, <b>No. Peserta</b> langsung diperbarui ke versi terbaru tanpa menghapus riwayat nilai.
              </p>
            </div>
            <button 
              type="button" 
              onClick={downloadTemplateSiswa} 
              disabled={isSubmitting}
              className="flex items-center gap-2 px-3 py-2 bg-white text-blue-600 text-xs font-bold rounded-lg border border-blue-200 shadow-sm hover:bg-blue-600 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Download size={14} /> Template Excel
            </button>
          </div>

          {/* AREA UPLOAD ATAU ANIMASI PROSES IMPORT */}
          {importStage === 'idle' ? (
            <div className="p-8 border-2 border-dashed border-blue-200 rounded-2xl bg-blue-50/40 hover:bg-blue-50/70 transition-colors flex flex-col items-center justify-center text-center">
              <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-sm mb-4 animate-bounce">
                 <FileSpreadsheet size={32} className="text-blue-600" />
              </div>
              <p className="text-sm font-bold text-slate-800 mb-1">
                {importFile ? importFile.name : 'Pilih File Excel (.xlsx, .xls)'}
              </p>
              <p className="text-xs text-slate-500 mb-5">
                Pastikan kolom NIS, No Peserta, Nama Siswa, dan Kelas terisi lengkap.
              </p>
              <input 
                type="file" 
                accept=".xlsx, .xls"
                onChange={(e) => setImportFile(e.target.files[0])}
                disabled={isSubmitting}
                className="text-sm file:mr-4 file:py-2.5 file:px-5 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-700 cursor-pointer text-slate-500 w-full max-w-xs"
                required
              />
            </div>
          ) : (
            <div className="p-7 border border-indigo-100 rounded-2xl bg-gradient-to-br from-indigo-50/80 via-white to-blue-50/80 flex flex-col items-center text-center space-y-4 animate-in fade-in zoom-in-95 duration-300">
              {importStage === 'done' ? (
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-sm animate-bounce">
                  <CheckCircle2 size={36} />
                </div>
              ) : (
                <div className="relative w-16 h-16 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full border-4 border-indigo-200 border-t-indigo-600 animate-spin"></div>
                  <FileSpreadsheet size={24} className="text-indigo-600 animate-pulse" />
                </div>
              )}

              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800">
                  {importStage === 'uploading' && 'Membaca & Memvalidasi File Excel...'}
                  {importStage === 'syncing' && 'Menyinkronkan NIS & Rotasi Nomor Peserta...'}
                  {importStage === 'done' && 'Sinkronisasi Data Siswa Selesai!'}
                </p>
                <p className="text-xs text-slate-500">
                  {importFile?.name}
                </p>
              </div>

              {/* Progress Bar */}
              <div className="w-full max-w-md space-y-1.5">
                <div className="w-full h-3 bg-slate-200/80 rounded-full overflow-hidden p-0.5">
                  <div 
                    className={`h-full rounded-full transition-all duration-300 ease-out ${
                      importStage === 'done' ? 'bg-emerald-500' : 'bg-gradient-to-r from-blue-600 to-indigo-600'
                    }`}
                    style={{ width: `${importProgress}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                  <span>{importStage === 'done' ? 'Selesai' : 'Mohon tunggu...'}</span>
                  <span>{importProgress}%</span>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-3">
            <Button type="button" variant="outline" className="border-slate-200" disabled={isSubmitting} onClick={() => setIsModalImportOpen(false)}>Batal</Button>
            <Button type="submit" variant="primary" disabled={isSubmitting || !importFile} className="bg-blue-600 hover:bg-blue-700 text-white shadow-md disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2">
              {isSubmitting && <Loader2 size={16} className="animate-spin" />}
              {isSubmitting ? 'Memproses...' : 'Mulai Import & Update'}
            </Button>
          </div>
        </form>
      </Modal>

    </div>
  );
};

export default ManajemenSiswa;