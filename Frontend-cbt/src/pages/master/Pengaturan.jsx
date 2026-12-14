import React, { useState, useEffect, useMemo } from 'react';
import { useSettings } from '../../context/SettingsContext';
import {
  User, Shield, Calendar, FileText, Megaphone, Plus, Edit, Trash2,
  Save, X, Search, ChevronLeft, ChevronRight, Building2, UserCheck,
  Image as ImageIcon, Target, CalendarDays, Database, DownloadCloud,
  UploadCloud, AlertOctagon, Filter, Settings, ClipboardCheck
} from 'lucide-react';
import api from '../../api/axiosConfig';
import { Toaster, toast } from 'sonner';
import Swal from 'sweetalert2';

// --- Komponen Switch Toggle Elegan (Multi/On-Off) ---
const Switch = ({ checked, onChange }) => (
  <button
    type="button"
    onClick={onChange}
    className={`w-10 h-5 flex items-center rounded-full p-0.5 cursor-pointer transition-colors ${
      checked ? 'bg-indigo-600' : 'bg-slate-300'
    }`}
  >
    <div
      className={`bg-white w-4 h-4 rounded-full shadow-sm transform transition-transform ${
        checked ? 'translate-x-5' : ''
      }`}
    />
  </button>
);

// --- Komponen Radio Button Eksklusif (Single-Select Jenis Ujian) ---
const ActiveRadio = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="radio"
    aria-checked={checked}
    onClick={onChange}
    title={checked ? 'Jenis ujian ini sedang aktif' : 'Klik untuk mengaktifkan jenis ujian ini'}
    className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[11px] font-bold transition-all cursor-pointer ${
      checked
        ? 'bg-emerald-50 border-emerald-300 text-emerald-700 shadow-2xs'
        : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700'
    }`}
  >
    <span
      className={`w-4 h-4 rounded-full flex items-center justify-center border transition-all ${
        checked
          ? 'border-emerald-600 bg-emerald-600'
          : 'border-slate-300 bg-white'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full bg-white transition-transform ${
          checked ? 'scale-100' : 'scale-0'
        }`}
      />
    </span>
    <span>{label}</span>
  </button>
);

const Pengaturan = () => {
  const { activeYear, activeYearId } = useSettings();
  const [activeTab, setActiveTab] = useState('profil');

  // --- Ambil Role User ---
  const currentUser = JSON.parse(localStorage.getItem('user')) || {};
  const userId = currentUser.id || 1;
  const userRole = currentUser.role?.toLowerCase() || 'guru';

  // --- Indikator Periode Aktif (Real-time Header) ---
  const [activeYearDisplay, setActiveYearDisplay] = useState(
    activeYear || localStorage.getItem('activeYearText') || 'Memuat...'
  );
  const [activeExamDisplay, setActiveExamDisplay] = useState(
    localStorage.getItem('activeExamType') || 'Memuat...'
  );

  // ==========================================
  // 🗃️ DEKLARASI STATE
  // ==========================================
  const [profile, setProfile] = useState({ username: '', nuptk: '', nama_lengkap: '', role: '' });
  const [passwords, setPasswords] = useState({ password_baru: '', konfirmasi: '' });
  const [academicYears, setAcademicYears] = useState([]);
  const [examTypes, setExamTypes] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [kkms, setKkms] = useState([]);
  const [raportDates, setRaportDates] = useState([]);

  // --- STATE PENGATURAN GLOBAL SEKOLAH ---
  const [globalSettings, setGlobalSettings] = useState({
    nama_sekolah: '',
    alamat_sekolah: '',
    kepala_sekolah_nama: '',
    kepala_sekolah_nip: ''
  });
  const [logoFile, setLogoFile] = useState(null);
  const [currentLogo, setCurrentLogo] = useState('');

  // --- STATE MODAL CRUD ---
  const [modalType, setModalType] = useState(null);
  const [isEdit, setIsEdit] = useState(false);
  const [editId, setEditId] = useState(null);
  const [formData, setFormData] = useState({});

  // --- STATE FILTER BERTINGKAT & PAGINASI PROGRESIF ---
  const [searchTerm, setSearchTerm] = useState('');
  const [secondaryFilter, setSecondaryFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // --- STATE KHUSUS BACKUP / RESTORE DATABASE ---
  const [restoreFile, setRestoreFile] = useState(null);
  const [isProcessingDb, setIsProcessingDb] = useState(false);

  // ==========================================
  // ⚡ HOOKS & EFEK SAMPING (useEffect)
  // ==========================================
  useEffect(() => {
    if (activeYear && activeYear !== 'Memuat...') {
      setActiveYearDisplay(activeYear);
    }
  }, [activeYear]);

  useEffect(() => {
    const fetchActiveStatus = async () => {
      try {
        const res = await api.get('/api/settings/aktif');
        if (res.data?.success && res.data?.data) {
          const d = res.data.data;
          if (d.tahun_pelajaran && d.semester) {
            setActiveYearDisplay(`${d.tahun_pelajaran} (Semester ${d.semester})`);
          }
          const cleanExam = String(d.tipe_ujian || '').trim();
          const cleanCode = String(d.kode_ujian || '').trim();
          setActiveExamDisplay(
            cleanExam || (cleanCode && !/^\d+$/.test(cleanCode) ? cleanCode : 'Belum Diatur')
          );
        }
      } catch (err) {
        console.error('Gagal memuat status aktif:', err);
      }
    };
    fetchActiveStatus();
  }, []);

  useEffect(() => {
    setSearchTerm('');
    setSecondaryFilter('ALL');
    setCurrentPage(1);
    setItemsPerPage(10);
  }, [activeTab]);

  useEffect(() => {
    fetchProfile();
    if (userRole === 'admin') {
      if (activeTab === 'akademik') fetchAcademicYears();
      if (activeTab === 'ujian') fetchExamTypes();
      if (activeTab === 'sekolah') fetchGlobalSettings();
      if (activeTab === 'kkm') fetchKkms();
      if (activeTab === 'raport') {
        fetchRaportDates();
        fetchAcademicYears();
        fetchExamTypes();
      }
      if (activeTab === 'pengumuman') {
        fetchAnnouncements();
        fetchAcademicYears();
      }
    }
  }, [activeTab, userRole]);

  // ==========================================
  // 🔄 FUNGSI FETCH (GET DATA DARI API)
  // ==========================================
  const fetchProfile = async () => {
    try {
      const res = await api.get('/api/staff');
      if (res.data.success) {
        const myProfile = res.data.data.find((user) => user.id === userId);
        if (myProfile) setProfile(myProfile);
      }
    } catch (err) {
      console.error('Gagal load profil', err);
    }
  };

  const fetchGlobalSettings = async () => {
    try {
      const res = await api.get('/api/settings');
      if (res.data.success) {
        setGlobalSettings({
          nama_sekolah: res.data.data.nama_sekolah || '',
          alamat_sekolah: res.data.data.alamat_sekolah || '',
          kepala_sekolah_nama: res.data.data.kepala_sekolah_nama || '',
          kepala_sekolah_nip: res.data.data.kepala_sekolah_nip || ''
        });
        setCurrentLogo(res.data.data.logo_sekolah || '');
        if (res.data.activeYear) setActiveYearDisplay(res.data.activeYear);
      }
    } catch (err) {
      console.error('Gagal load pengaturan sekolah', err);
    }
  };

  const fetchAcademicYears = async () => {
    try {
      const res = await api.get('/api/master/academic-years');
      if (res.data.success) {
        setAcademicYears(res.data.data);
        const activeYearObj = res.data.data.find(
          (ay) => ay.is_active === 1 || ay.is_active === true
        );
        if (activeYearObj) {
          const formatted = `${activeYearObj.tahun_pelajaran} (Semester ${activeYearObj.semester})`;
          localStorage.setItem('activeYearId', activeYearObj.id);
          localStorage.setItem('activeYearText', formatted);
          setActiveYearDisplay(formatted);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchExamTypes = async () => {
    try {
      const res = await api.get('/api/master/exam-types');
      if (res.data.success) {
        setExamTypes(res.data.data);
        const activeExamObj = res.data.data.find(
          (et) => et.is_active === 1 || et.is_active === true
        );
        if (activeExamObj) {
          localStorage.setItem('activeExamType', activeExamObj.nama_ujian || '');
          localStorage.setItem('activeExamCode', activeExamObj.kode_ujian || '');
          setActiveExamDisplay(activeExamObj.nama_ujian || activeExamObj.kode_ujian || 'Aktif');
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchAnnouncements = async () => {
    try {
      const res = await api.get('/api/master/announcements');
      if (res.data.success) setAnnouncements(res.data.data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchKkms = async () => {
    if (!activeYearId) return;
    try {
      const res = await api.get(`/api/settings/kkm?academic_year_id=${activeYearId}`);
      if (res.data.success) setKkms(res.data.data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchRaportDates = async () => {
    try {
      const res = await api.get('/api/settings/raport-dates');
      if (res.data.success) setRaportDates(res.data.data);
    } catch (err) {
      console.error(err);
    }
  };

  // ==========================================
  // 💾 HANDLER SUBMIT (UPDATE / CREATE / DELETE)
  // ==========================================
  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    try {
      const res = await api.put(`/api/staff/${userId}`, profile);
      if (res.data.success) {
        toast.success('Profil berhasil diperbarui!');
        fetchProfile();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Gagal update profil');
    }
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    if (passwords.password_baru !== passwords.konfirmasi) {
      return toast.error('Password dan konfirmasi tidak cocok!');
    }
    try {
      const payload = { ...profile, password: passwords.password_baru };
      const res = await api.put(`/api/staff/${userId}`, payload);
      if (res.data.success) {
        toast.success('Password berhasil diperbarui!');
        setPasswords({ password_baru: '', konfirmasi: '' });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Gagal ganti password');
    }
  };

  const handleSaveGlobalSettings = async (e) => {
    e.preventDefault();
    const submitData = new FormData();
    submitData.append('nama_sekolah', globalSettings.nama_sekolah);
    submitData.append('alamat_sekolah', globalSettings.alamat_sekolah);
    submitData.append('kepala_sekolah_nama', globalSettings.kepala_sekolah_nama);
    submitData.append('kepala_sekolah_nip', globalSettings.kepala_sekolah_nip);
    if (logoFile) submitData.append('logo_sekolah', logoFile);

    try {
      const response = await api.post('/api/settings', submitData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (response.data.success) {
        toast.success('Pengaturan Global berhasil disimpan!');
        fetchGlobalSettings();
        setLogoFile(null);
        setTimeout(() => window.location.reload(), 1500);
      }
    } catch {
      toast.error('Gagal menyimpan pengaturan sekolah.');
    }
  };

  const handleToggleAcademicYear = async (ay) => {
    try {
      const nextStatus = ay.is_active === 1 || ay.is_active === true ? 0 : 1;
      const res = await api.put(`/api/master/academic-years/${ay.id}`, {
        tahun_pelajaran: ay.tahun_pelajaran,
        semester: ay.semester,
        is_active: nextStatus
      });
      if (res.data.success) {
        toast.success('Status semester aktif diperbarui!');
        fetchAcademicYears();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Gagal mengubah status semester');
    }
  };

  const handleCrudSubmit = async (e) => {
    e.preventDefault();
    try {
      let endpoint = '';
      let payload = { ...formData };

      if (modalType === 'akademik') endpoint = '/api/master/academic-years';
      else if (modalType === 'ujian') endpoint = '/api/master/exam-types';
      else if (modalType === 'pengumuman') endpoint = '/api/master/announcements';
      else if (modalType === 'kkm') {
        endpoint = '/api/settings/kkm';
        payload.academic_year_id = activeYearId;
      } else if (modalType === 'raport') {
        endpoint = '/api/settings/raport-dates';
        payload.academic_year_id = payload.academic_year_id || activeYearId;
      }

      const res = isEdit
        ? await api.put(`${endpoint}/${editId}`, payload)
        : await api.post(endpoint, payload);

      if (res.data.success) {
        toast.success(res.data.message || `Data ${modalType} berhasil disimpan!`);
        closeModal();
        if (modalType === 'akademik') fetchAcademicYears();
        if (modalType === 'ujian') fetchExamTypes();
        if (modalType === 'pengumuman') fetchAnnouncements();
        if (modalType === 'kkm') fetchKkms();
        if (modalType === 'raport') fetchRaportDates();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || `Gagal menyimpan data ${modalType}`);
    }
  };

  const handleDelete = async (type, id) => {
    const result = await Swal.fire({
      title: 'Apakah Anda yakin?',
      text: 'Data yang dihapus tidak dapat dikembalikan!',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#312e81',
      cancelButtonColor: '#ef4444',
      confirmButtonText: 'Ya, hapus!',
      cancelButtonText: 'Batal'
    });

    if (!result.isConfirmed) return;

    try {
      let endpoint = '';
      if (type === 'akademik') endpoint = `/api/master/academic-years/${id}`;
      else if (type === 'ujian') endpoint = `/api/master/exam-types/${id}`;
      else if (type === 'pengumuman') endpoint = `/api/master/announcements/${id}`;
      else if (type === 'kkm') endpoint = `/api/settings/kkm/${id}`;
      else if (type === 'raport') endpoint = `/api/settings/raport-dates/${id}`;

      const res = await api.delete(endpoint);
      if (res.data.success) {
        toast.success(res.data.message || 'Data berhasil dihapus');
        if (type === 'akademik') fetchAcademicYears();
        if (type === 'ujian') fetchExamTypes();
        if (type === 'pengumuman') fetchAnnouncements();
        if (type === 'kkm') fetchKkms();
        if (type === 'raport') fetchRaportDates();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Gagal menghapus data');
    }
  };

  const handleSetActiveTipe = async (et) => {
    if (et.is_active === 1 || et.is_active === true) return;
    try {
      const res = await api.put(`/api/settings/ujian/${et.id}/aktif`);
      if (res.data.success) {
        toast.success(`Jenis ujian "${et.nama_ujian}" ditetapkan sebagai aktif!`);
        localStorage.setItem('activeExamType', et.nama_ujian || '');
        localStorage.setItem('activeExamCode', et.kode_ujian || '');
        setActiveExamDisplay(et.nama_ujian || et.kode_ujian || 'Aktif');
        fetchExamTypes();
      }
    } catch {
      toast.error('Gagal mengubah status jenis ujian.');
    }
  };

  // --- FUNGSI BACKUP (DOWNLOAD SQL) ---
  const handleBackupDatabase = async () => {
    try {
      setIsProcessingDb(true);
      toast.loading('Sedang meng-generate file backup database...', { id: 'backup' });

      const response = await api.get('/api/admin/database/backup', { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');

      link.href = url;
      link.setAttribute('download', `Backup_CBT_${new Date().toISOString().split('T')[0]}.sql`);
      document.body.appendChild(link);
      link.click();

      toast.success('Backup database berhasil diunduh!', { id: 'backup' });
    } catch {
      toast.error('Gagal melakukan backup database.', { id: 'backup' });
    } finally {
      setIsProcessingDb(false);
    }
  };

  // --- FUNGSI RESTORE (UPLOAD SQL) ---
  const handleRestoreDatabase = async () => {
    if (!restoreFile) return toast.warning('Pilih file backup (.sql) terlebih dahulu!');

    const konfirmasi = await Swal.fire({
      title: 'PERINGATAN KERAS!',
      html: 'Meng-import database akan <b>MENGHAPUS & MENIMPA</b> seluruh data CBT yang ada saat ini dengan data dari file backup.<br/><br/>Apakah Anda benar-benar yakin?',
      icon: 'error',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#312e81',
      confirmButtonText: 'Ya, Timpa Database!',
      cancelButtonText: 'Batal Aman'
    });

    if (konfirmasi.isConfirmed) {
      const fd = new FormData();
      fd.append('file', restoreFile);

      setIsProcessingDb(true);
      toast.loading('Sedang memulihkan database, jangan tutup halaman ini...', { id: 'restore' });

      try {
        const response = await api.post('/api/admin/database/restore', fd, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });

        if (response.data.success) {
          Swal.fire(
            'Berhasil!',
            'Database telah berhasil dipulihkan. Sistem akan dimuat ulang.',
            'success'
          ).then(() => {
            localStorage.clear();
            window.location.href = '/login';
          });
        }
      } catch (error) {
        toast.error(error.response?.data?.message || 'Gagal merestore database!', { id: 'restore' });
      } finally {
        setIsProcessingDb(false);
      }
    }
  };

  // ==========================================
  // 🎛️ KONTROL MODAL UTILITY
  // ==========================================
  const openModal = (type, data = null) => {
    setModalType(type);
    setIsEdit(!!data);
    setEditId(data ? data.id : null);

    if (type === 'akademik') {
      setFormData(data || { tahun_pelajaran: '', semester: 'Ganjil', is_active: 0 });
    } else if (type === 'ujian') {
      setFormData(data || { kode_ujian: '', nama_ujian: '' });
    } else if (type === 'kkm') {
      setFormData(data || { grade_level: '', kkm_value: '' });
    } else if (type === 'raport') {
      const activeYearObj = academicYears.find(
        (ay) => ay.is_active === 1 || ay.is_active === true
      );
      const defaultExamLabel = examTypes.length > 0 ? examTypes[0].nama_ujian : 'PSAS';
      setFormData(
        data
          ? {
              ...data,
              academic_year_id: data.academic_year_id || (activeYearObj ? activeYearObj.id : '')
            }
          : {
              tipe_ujian: defaultExamLabel,
              tanggal_pembagian: '',
              academic_year_id: activeYearObj ? activeYearObj.id : ''
            }
      );
    } else if (type === 'pengumuman') {
      const activeYearObj = academicYears.find(
        (ay) => ay.is_active === 1 || ay.is_active === true
      );
      setFormData(
        data || {
          tipe: 'pengumuman',
          judul: '',
          isi: '',
          target_class_id: '',
          academic_year_id: activeYearObj ? activeYearObj.id : ''
        }
      );
    }
  };

  const closeModal = () => {
    setModalType(null);
    setFormData({});
  };

  const formatSemesterLabel = (sem) => {
    if (String(sem) === '1' || String(sem).toLowerCase() === 'ganjil') return '1 (Ganjil)';
    if (String(sem) === '2' || String(sem).toLowerCase() === 'genap') return '2 (Genap)';
    return sem || '-';
  };

  // ==========================================
  // 🔍 FILTER BERTINGKAT & PAGINASI PROGRESIF
  // ==========================================
  const applyPagination = (data) => {
    const totalItems = data.length;
    if (itemsPerPage === 'all') {
      return {
        data,
        totalPages: 1,
        totalItems,
        startIndex: totalItems > 0 ? 1 : 0,
        endIndex: totalItems
      };
    }
    const perPage = Number(itemsPerPage);
    const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
    const safePage = Math.min(currentPage, totalPages);
    const startIdx = (safePage - 1) * perPage;
    const paginatedData = data.slice(startIdx, startIdx + perPage);
    return {
      data: paginatedData,
      totalPages,
      totalItems,
      startIndex: totalItems > 0 ? startIdx + 1 : 0,
      endIndex: Math.min(startIdx + perPage, totalItems)
    };
  };

  const searchData = (data, fields) =>
    data.filter((item) =>
      fields.some((field) =>
        String(item[field] || '')
          .toLowerCase()
          .includes(searchTerm.toLowerCase())
      )
    );

  const filteredAkademik = useMemo(() => {
    let list = academicYears;
    if (secondaryFilter !== 'ALL') {
      list = list.filter(
        (ay) => String(ay.semester).toLowerCase() === secondaryFilter.toLowerCase()
      );
    }
    return searchData(list, ['tahun_pelajaran', 'semester']);
  }, [academicYears, secondaryFilter, searchTerm]);

  const filteredUjian = useMemo(() => {
    let list = examTypes;
    if (secondaryFilter === 'ACTIVE') list = list.filter((et) => Boolean(et.is_active));
    if (secondaryFilter === 'INACTIVE') list = list.filter((et) => !et.is_active);
    return searchData(list, ['kode_ujian', 'nama_ujian']);
  }, [examTypes, secondaryFilter, searchTerm]);

  const filteredKkm = useMemo(() => {
    let list = kkms;
    if (secondaryFilter !== 'ALL') {
      list = list.filter((k) => String(k.grade_level) === secondaryFilter);
    }
    return searchData(list, ['grade_level', 'kkm_value']);
  }, [kkms, secondaryFilter, searchTerm]);

  const filteredRaport = useMemo(() => {
    let list = raportDates;
    if (secondaryFilter !== 'ALL') {
      list = list.filter((r) => String(r.academic_year_id) === secondaryFilter);
    }
    return searchData(list, ['tipe_ujian', 'tahun_pelajaran', 'semester', 'tanggal_pembagian']);
  }, [raportDates, secondaryFilter, searchTerm]);

  const filteredPengumuman = useMemo(() => {
    let list = announcements;
    if (secondaryFilter !== 'ALL') {
      list = list.filter((an) => an.tipe === secondaryFilter);
    }
    return searchData(list, ['judul', 'tipe', 'tahun_pelajaran']);
  }, [announcements, secondaryFilter, searchTerm]);

  const resAkademik = applyPagination(filteredAkademik);
  const resUjian = applyPagination(filteredUjian);
  const resKkm = applyPagination(filteredKkm);
  const resRaport = applyPagination(filteredRaport);
  const resPengumuman = applyPagination(filteredPengumuman);

  const renderTieredFilter = () => {
    if (activeTab === 'akademik') {
      return (
        <select
          value={secondaryFilter}
          onChange={(e) => {
            setSecondaryFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="ALL">Semua Semester</option>
          <option value="Ganjil">Semester Ganjil</option>
          <option value="Genap">Semester Genap</option>
        </select>
      );
    }
    if (activeTab === 'ujian') {
      return (
        <select
          value={secondaryFilter}
          onChange={(e) => {
            setSecondaryFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="ALL">Semua Status</option>
          <option value="ACTIVE">Status: Aktif</option>
          <option value="INACTIVE">Status: Nonaktif</option>
        </select>
      );
    }
    if (activeTab === 'kkm') {
      return (
        <select
          value={secondaryFilter}
          onChange={(e) => {
            setSecondaryFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="ALL">Semua Tingkat</option>
          <option value="7">Kelas 7</option>
          <option value="8">Kelas 8</option>
          <option value="9">Kelas 9</option>
        </select>
      );
    }
    if (activeTab === 'raport') {
      return (
        <select
          value={secondaryFilter}
          onChange={(e) => {
            setSecondaryFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="ALL">Semua Tahun Pelajaran</option>
          {academicYears.map((ay) => (
            <option key={ay.id} value={String(ay.id)}>
              {ay.tahun_pelajaran} ({ay.semester})
            </option>
          ))}
        </select>
      );
    }
    if (activeTab === 'pengumuman') {
      return (
        <select
          value={secondaryFilter}
          onChange={(e) => {
            setSecondaryFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="ALL">Semua Kategori</option>
          <option value="pengumuman">Pengumuman</option>
          <option value="tata_tertib">Tata Tertib</option>
        </select>
      );
    }
    return null;
  };

  const renderTableControls = () => (
    <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3 px-5 py-3.5 bg-slate-50/70 border-b border-slate-200">
      {/* Kiri: Paginasi Bertingkat */}
      <div className="flex items-center gap-2 text-xs text-slate-600">
        <span>Tampilkan</span>
        <select
          value={itemsPerPage}
          onChange={(e) => {
            setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value));
            setCurrentPage(1);
          }}
          className="bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value={5}>5</option>
          <option value={10}>10</option>
          <option value={25}>25</option>
          <option value={50}>50</option>
          <option value={100}>100</option>
          <option value="all">Semua</option>
        </select>
        <span>baris</span>
      </div>

      {/* Kanan: Filter Bertingkat + Pencarian */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="flex items-center gap-1.5">
          <Filter size={14} className="text-slate-400 shrink-0 hidden sm:block" />
          {renderTieredFilter()}
        </div>

        <div className="relative w-full sm:w-56">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Cari data..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full pl-8 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>
    </div>
  );

  const renderPagination = (paginationMeta) => {
    const { totalPages, totalItems, startIndex, endIndex } = paginationMeta;
    if (totalItems === 0) return null;

    const pages = [];
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || (i >= currentPage - 1 && i <= currentPage + 1)) {
        pages.push(i);
      } else if (pages[pages.length - 1] !== '...') {
        pages.push('...');
      }
    }

    return (
      <div className="flex flex-col sm:flex-row justify-between items-center gap-3 px-5 py-3.5 border-t border-slate-200 bg-white text-xs text-slate-500">
        <span>
          Menampilkan <strong className="text-slate-700">{startIndex}</strong> –{' '}
          <strong className="text-slate-700">{endIndex}</strong> dari{' '}
          <strong className="text-slate-700">{totalItems}</strong> data
        </span>

        {itemsPerPage !== 'all' && totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-600 transition"
            >
              <ChevronLeft size={15} />
            </button>

            {pages.map((p, idx) =>
              p === '...' ? (
                <span key={`dots-${idx}`} className="px-2 text-slate-400">
                  ...
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => setCurrentPage(p)}
                  className={`min-w-[28px] h-7 px-2 rounded-lg font-bold transition ${
                    currentPage === p
                      ? 'bg-indigo-900 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {p}
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-600 transition"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    );
  };

  // --- FILTER MENU BERDASARKAN ROLE ---
  const allTabs = [
    { id: 'profil', label: 'Profil Pengguna', icon: User, roles: ['admin', 'guru'] },
    { id: 'keamanan', label: 'Keamanan Akun', icon: Shield, roles: ['admin', 'guru'] },
    { id: 'sekolah', label: 'Identitas Sekolah', icon: Building2, roles: ['admin'] },
    { id: 'akademik', label: 'Tahun Pelajaran', icon: Calendar, roles: ['admin'] },
    { id: 'ujian', label: 'Jenis Ujian', icon: FileText, roles: ['admin'] },
    { id: 'kkm', label: 'Data KKM', icon: Target, roles: ['admin'] },
    { id: 'raport', label: 'Jadwal Raport', icon: CalendarDays, roles: ['admin'] },
    { id: 'pengumuman', label: 'Pengumuman', icon: Megaphone, roles: ['admin'] },
    { id: 'database', label: 'Backup & Restore', icon: Database, roles: ['admin'] }
  ];

  const menuTabs = allTabs.filter((tab) => tab.roles.includes(userRole));
  const labelClass = 'block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5';
  const inputClass =
    'w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none bg-slate-50 focus:bg-white transition-all';

  return (
    <div className="w-full font-sans text-slate-800 relative">
      <Toaster position="top-right" richColors />

      {/* ====================================================================
          1. HEADER & KARTU STATUS PERIODE AKTIF (SELARAS ANALISISSOAL.JSX)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Settings className="text-indigo-700 shrink-0" size={24} />
            <span>Pengaturan Sistem &amp; Konfigurasi</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {userRole === 'admin'
              ? 'Kelola profil akun, identitas sekolah, tahun ajaran aktif, jenis ujian, KKM, dan cadangan database'
              : 'Kelola informasi profil dan keamanan sandi akun Anda'}
          </p>
        </div>

        {/* 2 Kartu Indikator Status Aktif */}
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
                {activeYearDisplay}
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
                {activeExamDisplay}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          2. TAB SWITCHER KAPSUL UTAMA (SELARAS ANALISISSOAL.JSX)
      ==================================================================== */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm mb-5 overflow-x-auto">
        <div className="inline-flex items-center gap-1 min-w-max">
          {menuTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const isDb = tab.id === 'database';

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                  isActive
                    ? isDb
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'bg-indigo-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon size={16} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ====================================================================
          3. KONTEN UTAMA PER TAB
      ==================================================================== */}
      <div className="w-full space-y-5">
        {/* TAB: PROFIL PENGGUNA */}
        {activeTab === 'profil' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6">
            <div className="border-b border-slate-200 pb-4 mb-5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">Profil Pengguna</h2>
                <p className="text-xs text-slate-500">Perbarui informasi dasar akun Anda.</p>
              </div>
              <button
                type="button"
                onClick={handleUpdateProfile}
                className="px-4 py-2.5 bg-indigo-900 text-white rounded-xl hover:bg-indigo-800 transition text-xs font-bold flex items-center gap-1.5 shadow-sm"
              >
                <Save size={15} /> Simpan Profil
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Nama Lengkap</label>
                <input
                  type="text"
                  value={profile.nama_lengkap}
                  onChange={(e) => setProfile({ ...profile, nama_lengkap: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Username</label>
                <input
                  type="text"
                  value={profile.username}
                  onChange={(e) => setProfile({ ...profile, username: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>NUPTK / ID Pegawai</label>
                <input
                  type="text"
                  value={profile.nuptk || ''}
                  onChange={(e) => setProfile({ ...profile, nuptk: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hak Akses (Role)</label>
                <input
                  type="text"
                  value={profile.role}
                  disabled
                  className="w-full bg-slate-100 border border-slate-300 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm text-slate-500 cursor-not-allowed outline-none uppercase font-bold"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB: KEAMANAN */}
        {activeTab === 'keamanan' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 max-w-2xl">
            <div className="border-b border-slate-200 pb-4 mb-5">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Keamanan Akun</h2>
              <p className="text-xs text-slate-500">Ganti kata sandi akun Anda secara berkala.</p>
            </div>
            <form onSubmit={handleUpdatePassword} className="space-y-4">
              <div>
                <label className={labelClass}>Password Baru</label>
                <input
                  type="password"
                  required
                  value={passwords.password_baru}
                  onChange={(e) => setPasswords({ ...passwords, password_baru: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Konfirmasi Password Baru</label>
                <input
                  type="password"
                  required
                  value={passwords.konfirmasi}
                  onChange={(e) => setPasswords({ ...passwords, konfirmasi: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="pt-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-indigo-900 text-white font-bold rounded-xl hover:bg-indigo-800 transition text-xs flex items-center gap-1.5 shadow-sm"
                >
                  <Shield size={15} /> Perbarui Sandi
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB: IDENTITAS SEKOLAH (HANYA ADMIN) */}
        {userRole === 'admin' && activeTab === 'sekolah' && (
          <form onSubmit={handleSaveGlobalSettings} className="space-y-5">
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <Building2 className="text-indigo-700" size={18} />
                <h2 className="text-base font-bold text-slate-900">Identitas Satuan Pendidikan</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-4">
                  <div>
                    <label className={labelClass}>Nama Sekolah</label>
                    <input
                      type="text"
                      value={globalSettings.nama_sekolah}
                      onChange={(e) =>
                        setGlobalSettings({ ...globalSettings, nama_sekolah: e.target.value })
                      }
                      className={inputClass}
                      required
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Alamat Lengkap Sekolah</label>
                    <textarea
                      value={globalSettings.alamat_sekolah}
                      onChange={(e) =>
                        setGlobalSettings({ ...globalSettings, alamat_sekolah: e.target.value })
                      }
                      rows="3"
                      className={inputClass}
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Logo Sekolah (Untuk Kop Laporan &amp; Kartu)</label>
                  <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 mt-2 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                    <div className="w-20 h-20 bg-white border border-slate-200 rounded-xl flex items-center justify-center overflow-hidden shrink-0">
                      {currentLogo ? (
                        <img
                          src={`${import.meta.env.VITE_API_URL}/uploads/logos/${currentLogo}`}
                          alt="Logo"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <ImageIcon size={28} className="text-slate-400" />
                      )}
                    </div>
                    <div className="w-full">
                      <input
                        type="file"
                        accept="image/png, image/jpeg"
                        onChange={(e) => setLogoFile(e.target.files[0])}
                        className="text-xs file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-800 hover:file:bg-indigo-100 cursor-pointer w-full mb-1.5"
                      />
                      <p className="text-[11px] text-slate-500">
                        Format: JPG atau PNG transparan. Rasio ideal 1:1.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <UserCheck className="text-indigo-700" size={18} />
                <h2 className="text-base font-bold text-slate-900">Data Kepala Sekolah</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Nama Lengkap &amp; Gelar</label>
                  <input
                    type="text"
                    value={globalSettings.kepala_sekolah_nama}
                    onChange={(e) =>
                      setGlobalSettings({ ...globalSettings, kepala_sekolah_nama: e.target.value })
                    }
                    placeholder="Contoh: Dr. H. Budi, M.Pd."
                    className={inputClass}
                    required
                  />
                </div>
                <div>
                  <label className={labelClass}>NIP / NUPTK</label>
                  <input
                    type="text"
                    value={globalSettings.kepala_sekolah_nip}
                    onChange={(e) =>
                      setGlobalSettings({ ...globalSettings, kepala_sekolah_nip: e.target.value })
                    }
                    placeholder="Contoh: 19700101 199512 1 001"
                    className={inputClass}
                    required
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition shadow-sm"
              >
                <Save size={16} /> Simpan Pengaturan Sekolah
              </button>
            </div>
          </form>
        )}

        {/* TAB: AKADEMIK (HANYA ADMIN) */}
        {userRole === 'admin' && activeTab === 'akademik' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Tahun Pelajaran</h2>
                <p className="text-xs text-slate-500">
                  Daftar tahun ajaran dan semester aktif sistem.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openModal('akademik')}
                className="px-4 py-2 bg-indigo-900 text-white rounded-xl flex items-center gap-1.5 text-xs font-bold hover:bg-indigo-800 transition shrink-0 shadow-sm"
              >
                <Plus size={15} /> Tambah Data
              </button>
            </div>
            {renderTableControls()}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-xs font-bold tracking-wider">
                    <th className="py-3.5 px-4 whitespace-nowrap w-12 text-center">No</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Tahun Pelajaran</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Semester</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-center">Status Aktif</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-center w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {resAkademik.data.length > 0 ? (
                    resAkademik.data.map((ay, idx) => (
                      <tr key={ay.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap text-center text-slate-500 font-medium">
                          {resAkademik.startIndex + idx}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-bold text-slate-800">
                          {ay.tahun_pelajaran}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                          {ay.semester}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-center gap-2">
                            <Switch
                              checked={ay.is_active === 1 || ay.is_active === true}
                              onChange={() => handleToggleAcademicYear(ay)}
                            />
                            <span
                              className={`text-[11px] font-bold ${
                                ay.is_active ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                            >
                              {ay.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openModal('akademik', ay)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                              title="Edit"
                            >
                              <Edit size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete('akademik', ay.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              title="Hapus"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="py-8 text-center text-slate-400">
                        Tidak ada data tahun pelajaran ditemukan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {renderPagination(resAkademik)}
          </div>
        )}

        {/* TAB: UJIAN (HANYA ADMIN — RADIO BUTTON EKSKLUSIF) */}
        {userRole === 'admin' && activeTab === 'ujian' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Jenis Ujian</h2>
                <p className="text-xs text-slate-500">
                  Pilih satu jenis ujian aktif sebagai acuan jadwal ujian, analisis soal, dan hasil ujian.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openModal('ujian')}
                className="px-4 py-2 bg-indigo-900 text-white rounded-xl flex items-center gap-1.5 text-xs font-bold hover:bg-indigo-800 transition shrink-0 shadow-sm"
              >
                <Plus size={15} /> Tambah Jenis
              </button>
            </div>
            {renderTableControls()}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-xs font-bold tracking-wider">
                    <th className="py-3.5 px-4 whitespace-nowrap w-12 text-center">No</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Kode Ujian</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Nama Ujian</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-center">Status Aktif</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-center w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {resUjian.data.length > 0 ? (
                    resUjian.data.map((et, index) => {
                      const isExamActive = et.is_active === 1 || et.is_active === true;
                      return (
                        <tr
                          key={et.id}
                          className={`transition-colors ${
                            isExamActive
                              ? 'bg-emerald-50/35 hover:bg-emerald-50/60'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="py-3 px-4 whitespace-nowrap text-center text-slate-500 font-medium">
                            {resUjian.startIndex + index}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-bold text-slate-800">
                            {et.kode_ujian}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-700 font-semibold">
                            {et.nama_ujian}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-center">
                            <ActiveRadio
                              checked={isExamActive}
                              label={isExamActive ? 'Aktif' : 'Nonaktif'}
                              onChange={() => handleSetActiveTipe(et)}
                            />
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-center">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openModal('ujian', et)}
                                className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                                title="Edit"
                              >
                                <Edit size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete('ujian', et.id)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                title="Hapus"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="5" className="py-8 text-center text-slate-400">
                        Tidak ada data jenis ujian ditemukan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {renderPagination(resUjian)}
          </div>
        )}

        {/* TAB: KKM (HANYA ADMIN) */}
        {userRole === 'admin' && activeTab === 'kkm' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Kriteria Ketuntasan Minimal (KKM / KKTP)
                </h2>
                <p className="text-xs text-slate-500">
                  Standar ketuntasan nilai per tingkat kelas pada tahun ajaran aktif.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openModal('kkm')}
                className="px-4 py-2 bg-indigo-900 text-white rounded-xl flex items-center gap-1.5 text-xs font-bold hover:bg-indigo-800 transition shrink-0 shadow-sm"
              >
                <Plus size={15} /> Tambah KKM
              </button>
            </div>
            {renderTableControls()}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-xs font-bold tracking-wider">
                    <th className="py-3.5 px-4 whitespace-nowrap w-12 text-center">No</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Tingkat Kelas</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Nilai KKM / KKTP</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-center w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {resKkm.data.length > 0 ? (
                    resKkm.data.map((k, idx) => (
                      <tr key={k.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap text-center text-slate-500 font-medium">
                          {resKkm.startIndex + idx}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-bold text-slate-800">
                          Kelas {k.grade_level}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-md font-bold">
                            {k.kkm_value}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openModal('kkm', k)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                              title="Edit"
                            >
                              <Edit size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete('kkm', k.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              title="Hapus"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="4" className="py-8 text-center text-slate-400">
                        Tidak ada data KKM ditemukan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {renderPagination(resKkm)}
          </div>
        )}

        {/* TAB: JADWAL RAPORT (HANYA ADMIN) */}
        {userRole === 'admin' && activeTab === 'raport' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Jadwal Pembagian Raport</h2>
                <p className="text-xs text-slate-500">
                  Arsip resmi titimangsa pembagian raport lintas tahun ajaran.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openModal('raport')}
                className="px-4 py-2 bg-indigo-900 text-white rounded-xl flex items-center gap-1.5 text-xs font-bold hover:bg-indigo-800 transition shrink-0 shadow-sm"
              >
                <Plus size={15} /> Set Jadwal
              </button>
            </div>
            {renderTableControls()}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-xs font-bold tracking-wider">
                    <th className="py-3.5 px-4 whitespace-nowrap w-12 text-center">No</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Tahun Pelajaran</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Semester</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Jenis Ujian</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Tanggal Pembagian</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-center w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {resRaport.data.length > 0 ? (
                    resRaport.data.map((r, idx) => {
                      const ayObj = academicYears.find(
                        (ay) => Number(ay.id) === Number(r.academic_year_id)
                      );
                      return (
                        <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap text-center text-slate-500 font-medium">
                            {resRaport.startIndex + idx}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-bold text-slate-800">
                            {r.tahun_pelajaran || ayObj?.tahun_pelajaran || '-'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                            {formatSemesterLabel(r.semester || r.semester_tahun || ayObj?.semester)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 font-bold uppercase">
                              {r.tipe_ujian}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-700 font-medium">
                            {new Date(r.tanggal_pembagian).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric'
                            })}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-center">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openModal('raport', r)}
                                className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                                title="Edit"
                              >
                                <Edit size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete('raport', r.id)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                title="Hapus"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="6" className="py-8 text-center text-slate-400">
                        Belum ada jadwal pembagian raport.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {renderPagination(resRaport)}
          </div>
        )}

        {/* TAB: PENGUMUMAN (HANYA ADMIN) */}
        {userRole === 'admin' && activeTab === 'pengumuman' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Pengumuman &amp; Tata Tertib
                </h2>
                <p className="text-xs text-slate-500">
                  Informasi yang ditampilkan kepada peserta ujian.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openModal('pengumuman')}
                className="px-4 py-2 bg-indigo-900 text-white rounded-xl flex items-center gap-1.5 text-xs font-bold hover:bg-indigo-800 transition shrink-0 shadow-sm"
              >
                <Plus size={15} /> Buat Baru
              </button>
            </div>
            {renderTableControls()}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-xs font-bold tracking-wider">
                    <th className="py-3.5 px-4 whitespace-nowrap w-12 text-center">No</th>
                    <th className="py-3.5 px-4 whitespace-nowrap w-32">Kategori</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Judul</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Tahun Pelajaran</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-center w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {resPengumuman.data.length > 0 ? (
                    resPengumuman.data.map((an, idx) => (
                      <tr key={an.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap text-center text-slate-500 font-medium">
                          {resPengumuman.startIndex + idx}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                              an.tipe === 'tata_tertib'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {an.tipe.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-bold text-slate-800 max-w-xs truncate">
                          {an.judul}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                          {an.tahun_pelajaran ? `${an.tahun_pelajaran} - ${an.semester}` : '-'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openModal('pengumuman', an)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                              title="Edit"
                            >
                              <Edit size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete('pengumuman', an.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              title="Hapus"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="py-8 text-center text-slate-400">
                        Tidak ada pengumuman ditemukan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {renderPagination(resPengumuman)}
          </div>
        )}

        {/* TAB: BACKUP & RESTORE DATABASE (HANYA ADMIN) */}
        {activeTab === 'database' && userRole === 'admin' && (
          <div className="space-y-5">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
              <h2 className="text-base font-bold text-slate-900">Pemeliharaan Database</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Backup dan pulihkan seluruh data aplikasi CBT &amp; E-Raport melalui file SQL.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* CARD BACKUP */}
              <div className="bg-white border border-emerald-200 rounded-2xl p-5 shadow-sm relative overflow-hidden group">
                <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                  <DownloadCloud size={84} className="text-emerald-600" />
                </div>
                <h3 className="text-base font-bold text-emerald-800 flex items-center gap-2 mb-2 relative z-10">
                  <DownloadCloud size={18} /> Export (Backup)
                </h3>
                <p className="text-xs text-slate-600 mb-5 relative z-10 leading-relaxed">
                  Unduh seluruh data aplikasi (Siswa, Guru, Soal, Ujian, Nilai) menjadi satu file{' '}
                  <strong>.sql</strong> untuk cadangan keamanan server.
                </p>
                <button
                  type="button"
                  onClick={handleBackupDatabase}
                  disabled={isProcessingDb}
                  className="relative z-10 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center gap-2 disabled:opacity-50"
                >
                  {isProcessingDb ? 'Memproses...' : 'Download Backup (.sql)'}
                </button>
              </div>

              {/* CARD RESTORE */}
              <div className="bg-white border border-rose-200 rounded-2xl p-5 shadow-sm relative overflow-hidden group">
                <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                  <UploadCloud size={84} className="text-rose-600" />
                </div>
                <h3 className="text-base font-bold text-rose-800 flex items-center gap-2 mb-2 relative z-10">
                  <UploadCloud size={18} /> Import (Restore)
                </h3>
                <p className="text-xs text-slate-600 mb-3 relative z-10">
                  Pulihkan data dari file <strong>.sql</strong>.
                  <span className="text-rose-600 font-bold flex items-center gap-1 mt-1.5 bg-rose-50 px-2.5 py-1 rounded-lg w-fit">
                    <AlertOctagon size={13} /> Peringatan: Data saat ini akan ditimpa!
                  </span>
                </p>

                <div className="relative z-10 space-y-2.5">
                  <input
                    type="file"
                    accept=".sql"
                    onChange={(e) => setRestoreFile(e.target.files[0])}
                    className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-rose-50 file:text-rose-700 hover:file:bg-rose-100 cursor-pointer border border-slate-300 rounded-xl bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={handleRestoreDatabase}
                    disabled={isProcessingDb || !restoreFile}
                    className="w-full px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    Mulai Restore Database
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ================= MODAL CRUD GLOBAL ================= */}
      {modalType && userRole === 'admin' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={closeModal}
        >
          <div
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-950 via-indigo-900 to-slate-900 text-white flex justify-between items-center">
              <h2 className="text-base font-bold capitalize">
                {isEdit ? 'Edit' : 'Tambah'} {modalType.replace('_', ' ')}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg transition"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCrudSubmit} className="p-5 space-y-4">
              {modalType === 'akademik' && (
                <>
                  <div>
                    <label className={labelClass}>Tahun Pelajaran</label>
                    <input
                      type="text"
                      value={formData.tahun_pelajaran || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, tahun_pelajaran: e.target.value })
                      }
                      placeholder="Cth: 2026/2027"
                      required
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Semester</label>
                    <select
                      value={formData.semester || 'Ganjil'}
                      onChange={(e) => setFormData({ ...formData, semester: e.target.value })}
                      className={inputClass}
                    >
                      <option value="Ganjil">Ganjil</option>
                      <option value="Genap">Genap</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-3 pt-1">
                    <Switch
                      checked={formData.is_active === 1 || formData.is_active === true}
                      onChange={() =>
                        setFormData({ ...formData, is_active: formData.is_active === 1 ? 0 : 1 })
                      }
                    />
                    <span
                      className="text-xs font-bold text-slate-700 cursor-pointer"
                      onClick={() =>
                        setFormData({ ...formData, is_active: formData.is_active === 1 ? 0 : 1 })
                      }
                    >
                      Jadikan Semester Aktif
                    </span>
                  </div>
                </>
              )}

              {modalType === 'ujian' && (
                <>
                  <div>
                    <label className={labelClass}>Kode Ujian</label>
                    <input
                      type="text"
                      value={formData.kode_ujian || ''}
                      onChange={(e) => setFormData({ ...formData, kode_ujian: e.target.value })}
                      placeholder="Cth: PSTS / PSAS"
                      required
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Nama Ujian</label>
                    <input
                      type="text"
                      value={formData.nama_ujian || ''}
                      onChange={(e) => setFormData({ ...formData, nama_ujian: e.target.value })}
                      placeholder="Cth: Penilaian Sumatif Akhir Semester"
                      required
                      className={inputClass}
                    />
                  </div>
                </>
              )}

              {modalType === 'kkm' && (
                <>
                  <div>
                    <label className={labelClass}>Tingkat Kelas</label>
                    <select
                      value={formData.grade_level || ''}
                      onChange={(e) => setFormData({ ...formData, grade_level: e.target.value })}
                      required
                      className={inputClass}
                    >
                      <option value="">Pilih Kelas...</option>
                      {['7', '8', '9'].map((num) => (
                        <option key={num} value={num}>
                          Kelas {num}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Nilai KKM / KKTP</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={formData.kkm_value || ''}
                      onChange={(e) => setFormData({ ...formData, kkm_value: e.target.value })}
                      placeholder="Cth: 66"
                      required
                      className={inputClass}
                    />
                  </div>
                </>
              )}

              {modalType === 'raport' && (
                <>
                  <div>
                    <label className={labelClass}>Tahun Pelajaran &amp; Semester</label>
                    <select
                      value={formData.academic_year_id || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, academic_year_id: e.target.value })
                      }
                      required
                      className={inputClass}
                    >
                      <option value="">Pilih Tahun Pelajaran...</option>
                      {academicYears.map((ay) => (
                        <option key={ay.id} value={ay.id}>
                          {ay.tahun_pelajaran} - Semester {ay.semester}{' '}
                          {ay.is_active ? '(Aktif)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Jenis Ujian Raport</label>
                    <select
                      value={formData.tipe_ujian || ''}
                      onChange={(e) => setFormData({ ...formData, tipe_ujian: e.target.value })}
                      required
                      className={inputClass}
                    >
                      <option value="">Pilih Jenis Ujian...</option>
                      {examTypes.length > 0 ? (
                        examTypes.map((et) => (
                          <option key={et.id} value={et.nama_ujian}>
                            {et.nama_ujian}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="PSTS">PSTS</option>
                          <option value="PSAS">PSAS</option>
                          <option value="PSAT">PSAT</option>
                          <option value="PSAJ">PSAJ</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Tanggal Pembagian Raport</label>
                    <input
                      type="date"
                      value={
                        formData.tanggal_pembagian
                          ? formData.tanggal_pembagian.toString().substring(0, 10)
                          : ''
                      }
                      onChange={(e) =>
                        setFormData({ ...formData, tanggal_pembagian: e.target.value })
                      }
                      required
                      className={inputClass}
                    />
                  </div>
                </>
              )}

              {modalType === 'pengumuman' && (
                <>
                  <div>
                    <label className={labelClass}>Kategori</label>
                    <select
                      value={formData.tipe || 'pengumuman'}
                      onChange={(e) => setFormData({ ...formData, tipe: e.target.value })}
                      className={inputClass}
                    >
                      <option value="pengumuman">Pengumuman</option>
                      <option value="tata_tertib">Tata Tertib</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Judul</label>
                    <input
                      type="text"
                      value={formData.judul || ''}
                      onChange={(e) => setFormData({ ...formData, judul: e.target.value })}
                      required
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Tahun Pelajaran (Opsional)</label>
                    <select
                      value={formData.academic_year_id || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, academic_year_id: e.target.value })
                      }
                      className={inputClass}
                    >
                      <option value="">Pilih Tahun Pelajaran...</option>
                      {academicYears.map((ay) => (
                        <option key={ay.id} value={ay.id}>
                          {ay.tahun_pelajaran} - {ay.semester}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Isi Pesan</label>
                    <textarea
                      rows="4"
                      value={formData.isi || ''}
                      onChange={(e) => setFormData({ ...formData, isi: e.target.value })}
                      required
                      className={inputClass}
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-50 text-xs font-bold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-900 text-white rounded-xl flex items-center gap-1.5 hover:bg-indigo-800 text-xs font-bold transition shadow-sm"
                >
                  <Save size={14} /> {isEdit ? 'Simpan Perubahan' : 'Tambah Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Pengaturan;