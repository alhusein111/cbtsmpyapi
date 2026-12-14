import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, BookOpen, Edit, Calendar, Clock, Download, X, Trash2,
  CheckCircle2, XCircle, Search, ArrowUpDown, ChevronUp, ChevronDown,
  ChevronLeft, ChevronRight, FileText, Layers,
  ClipboardCheck, Wand2, CalendarClock, CheckSquare, AlertTriangle,
  Sparkles, RefreshCw, FileCheck2
} from 'lucide-react';
import api from '../../api/axiosConfig';
import { notifySuccess, notifyError, notifyWarning, confirmDelete } from '../../utils/alertHelper';
import { exportSoalKeExcel } from '../../utils/excelTemplates';

// Normalisasi kode jenis ujian sebagai fallback pencocokan teks
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return '';
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return val;
};

// Memisahkan daftar nama guru tanpa memotong gelar akademik (mis. "Ahmad Saepudin, S.Ag")
const parseTeacherNames = (raw) => {
  const str = String(raw || '').trim();
  if (!str || str === '-') return ['-'];
  return str
    .split(/,\s*(?![A-Z][a-zA-Z.]*(?:\s|$))/)
    .map((item) => item.trim())
    .filter(Boolean);
};

// Format tanggal lokal YYYY-MM-DD tanpa konversi UTC (mencegah pergeseran H-1)
const toLocalDateInput = (val) => {
  if (!val) return '';
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

// Format tampilan tanggal Indonesia (mis. 11 Des 2026)
const formatTanggalIndo = (val) => {
  const localIso = toLocalDateInput(val);
  if (!localIso) return 'Belum dijadwalkan';
  const [y, m, d] = localIso.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  return dateObj.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

// Format waktu HH:mm
const formatTimeHHMM = (val) => {
  if (!val) return '';
  const str = String(val).trim();
  const match = str.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return str;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
};

// Hitung waktu selesai otomatis dari waktu mulai + durasi (menit)
const addMinutesToTime = (startTime, durationMinutes) => {
  const formatted = formatTimeHHMM(startTime);
  if (!formatted) return '';
  const [hh, mm] = formatted.split(':').map(Number);
  const totalMins = hh * 60 + mm + (Number(durationMinutes) || 0);
  const endH = Math.floor((totalMins % 1440) / 60);
  const endM = totalMins % 60;
  return `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
};

// Tambah hari ke tanggal YYYY-MM-DD (lokal)
const addDaysToLocalDate = (dateStr, daysToAdd) => {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + daysToAdd);
  return toLocalDateInput(dt);
};

const HARI_OPTIONS = [
  { dayIndex: 1, label: 'Senin' },
  { dayIndex: 2, label: 'Selasa' },
  { dayIndex: 3, label: 'Rabu' },
  { dayIndex: 4, label: 'Kamis' },
  { dayIndex: 5, label: 'Jumat' },
  { dayIndex: 6, label: 'Sabtu' }
];

const ManajemenUjian = () => {
  const navigate = useNavigate();
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);

  // Periode Aktif dari Pengaturan (Terkunci berdasarkan ID dari database)
  const [activeYearId, setActiveYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [activeYearText, setActiveYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');
  const [activeExamTypeId, setActiveExamTypeId] = useState('');
  const [activeExamTypeCode, setActiveExamTypeCode] = useState('');
  const [activeExamTypeName, setActiveExamTypeName] = useState('');

  // State Pencarian, Filter & Paginasi
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSoalStatus, setFilterSoalStatus] = useState('ALL'); // ALL | ADA_SOAL | BELUM_SOAL
  const [filterClass, setFilterClass] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL'); // ALL | AKTIF | NONAKTIF
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  const [masterData, setMasterData] = useState({
    academicYears: [],
    examTypes: [],
    subjects: [],
    classes: [],
    teachers: []
  });

  // Modal Tambah / Edit Jadwal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editId, setEditId] = useState(null);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    academic_year_id: activeYearId || '',
    exam_type_id: '',
    subject_id: '',
    kelas_peserta: [],
    guru_id: '',
    guru_ids: [],
    tanggal_ujian: '',
    waktu_mulai: '07:30',
    waktu_selesai: '09:00',
    durasi: 90,
    min_work_time: 30,
    is_active: 1
  });

  // Modal Pengaturan Jadwal Otomatis (Massal)
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [bulkMode, setBulkMode] = useState('auto_slots'); // 'serentak' | 'auto_slots'
  const [bulkTargetScope, setBulkTargetScope] = useState('ALL'); // 'ALL' | 'TINGKAT' | 'KELAS' | 'CUSTOM'
  const [bulkSelectedTingkat, setBulkSelectedTingkat] = useState('7');
  const [bulkSelectedClass, setBulkSelectedClass] = useState('');
  const [bulkSelectedExamIds, setBulkSelectedExamIds] = useState([]);
  const [bulkSearchMapel, setBulkSearchMapel] = useState('');

  // Parameter Mode Serentak
  const [bulkSingleConfig, setBulkSingleConfig] = useState({
    tanggal_ujian: toLocalDateInput(new Date()),
    waktu_mulai: '07:30',
    waktu_selesai: '09:00',
    durasi: 90,
    min_work_time: 30,
    is_active: 1
  });

  // Parameter Mode Terjadwal Otomatis (Hari & Sesi)
  const [bulkAutoConfig, setBulkAutoConfig] = useState({
    start_date: toLocalDateInput(new Date()),
    allowed_days: [1, 2, 3, 4, 5, 6],
    sessions: [
      { id: 1, nama: 'Sesi 1', waktu_mulai: '07:30', durasi: 90, waktu_selesai: '09:00' },
      { id: 2, nama: 'Sesi 2', waktu_mulai: '09:30', durasi: 90, waktu_selesai: '11:00' }
    ],
    min_work_time: 30,
    is_active: 1
  });

  // Deteksi Role User
  let userRole = localStorage.getItem('role');
  if (!userRole) {
    const userString = localStorage.getItem('user');
    if (userString) {
      try {
        const userData = JSON.parse(userString);
        userRole = userData?.role;
      } catch (e) {
        console.error('Gagal parsing data user');
      }
    }
  }
  const finalRole = userRole ? String(userRole).replace(/['"]/g, '').toLowerCase() : 'tidak_diketahui';

  useEffect(() => {
    const initPage = async () => {
      let currentYearId = localStorage.getItem('activeYearId') || '';
      let directExamTypeId = '';
      let detectedCode = '';
      let detectedName = '';

      try {
        const resAktif = await api.get('/api/settings/aktif');
        if (resAktif.data?.success && resAktif.data?.data) {
          const d = resAktif.data.data;
          if (d.academic_year_id) {
            currentYearId = String(d.academic_year_id);
            setActiveYearId(currentYearId);
            localStorage.setItem('activeYearId', currentYearId);
          }
          if (d.tahun_pelajaran && d.semester) {
            const formattedTA = `${d.tahun_pelajaran} (Semester ${d.semester})`;
            setActiveYearText(formattedTA);
            localStorage.setItem('activeYearText', formattedTA);
          } else if (d.tahun_ajaran) {
            setActiveYearText(d.tahun_ajaran);
          }

          const rawTypeId = d.tipe_ujian_id ?? d.exam_type_id;
          if (rawTypeId !== null && rawTypeId !== undefined && rawTypeId !== '') {
            directExamTypeId = String(rawTypeId);
            setActiveExamTypeId(directExamTypeId);
          }

          detectedCode = String(d.kode_ujian || '').trim();
          detectedName = String(d.tipe_ujian || '').trim();
          setActiveExamTypeCode(detectedCode);
          setActiveExamTypeName(detectedName);
        }
      } catch (error) {
        console.error('Gagal memuat setting periode aktif:', error);
      }

      await fetchExams(currentYearId);
      if (finalRole === 'admin') {
        await fetchMasterData(directExamTypeId, detectedCode, detectedName);
      }
    };

    initPage();
  }, [finalRole]);

  const fetchExams = async (yearIdParam = activeYearId) => {
    try {
      setLoading(true);
      const url = yearIdParam ? `/api/exams?academic_year_id=${yearIdParam}` : '/api/exams';
      const response = await api.get(url);
      if (response.data.success) {
        setExams(response.data.data || []);
      }
    } catch (error) {
      console.error('Gagal mengambil data ujian:', error);
      notifyError('Gagal memuat daftar jadwal ujian.');
    } finally {
      setLoading(false);
    }
  };

  const fetchMasterData = async (
    directId = activeExamTypeId,
    detectedCode = activeExamTypeCode,
    detectedName = activeExamTypeName
  ) => {
    try {
      const [resAY, resET, resSub, resCls, resTch] = await Promise.all([
        api.get('/api/master/academic-years'),
        api.get('/api/master/exam-types'),
        api.get('/api/master/subjects'),
        api.get('/api/master/classes'),
        api.get('/api/master/teachers')
      ]);

      const examTypesList = resET.data.data || [];
      if (!directId && examTypesList.length > 0) {
        const matchedET = examTypesList.find(
          (et) =>
            (detectedCode && String(et.kode_ujian).trim().toUpperCase() === detectedCode.toUpperCase()) ||
            (detectedName && String(et.nama_ujian).trim().toUpperCase() === detectedName.toUpperCase())
        );
        if (matchedET) {
          setActiveExamTypeId(String(matchedET.id));
        }
      }

      setMasterData({
        academicYears: resAY.data.data || [],
        examTypes: examTypesList,
        subjects: resSub.data.data || [],
        classes: resCls.data.data || [],
        teachers: resTch.data.data || []
      });
    } catch (error) {
      console.error('Gagal memuat master data untuk form:', error);
    }
  };

  // Resolusi ID Jenis Ujian Aktif yang konsisten untuk filter maupun modal
  const resolvedActiveExamTypeId = useMemo(() => {
    if (activeExamTypeId) return String(activeExamTypeId);

    const fromMaster = masterData.examTypes.find(
      (et) =>
        (activeExamTypeCode &&
          String(et.kode_ujian).trim().toUpperCase() === activeExamTypeCode.toUpperCase()) ||
        (activeExamTypeName &&
          String(et.nama_ujian).trim().toUpperCase() === activeExamTypeName.toUpperCase())
    );
    if (fromMaster) return String(fromMaster.id);

    const fromExams = exams.find(
      (ex) =>
        (activeExamTypeCode &&
          String(ex.kode_ujian || '').trim().toUpperCase() === activeExamTypeCode.toUpperCase()) ||
        (activeExamTypeName &&
          String(ex.nama_ujian || '').trim().toUpperCase() === activeExamTypeName.toUpperCase())
    );
    return fromExams?.exam_type_id ? String(fromExams.exam_type_id) : '';
  }, [activeExamTypeId, masterData.examTypes, exams, activeExamTypeCode, activeExamTypeName]);

  // Label Jenis Ujian Aktif tanpa pengulangan (mis. PSAS, PSTS Ganjil, PSAT)
  const activeExamTypeDisplay = useMemo(() => {
    const cleanName = String(activeExamTypeName || '').trim();
    const cleanCode = String(activeExamTypeCode || '').trim();

    if (cleanName) return cleanName;
    if (cleanCode && !/^\d+$/.test(cleanCode)) return cleanCode;
    return 'Semua Ujian';
  }, [activeExamTypeCode, activeExamTypeName]);

  const handleExportExcel = async (exam) => {
    try {
      setLoading(true);
      const response = await api.get(`/api/exams/${exam.id}/questions`);
      if (response.data.success) {
        const listSoal = response.data.data || [];
        if (listSoal.length === 0) {
          notifyWarning(`Belum ada soal yang di-input untuk mata pelajaran ${exam.nama_mapel}`);
          return;
        }
        exportSoalKeExcel(exam.nama_mapel || 'Mata Pelajaran', listSoal);
        notifySuccess(`Berhasil mengexport ${listSoal.length} soal untuk backup!`);
      } else {
        notifyError('Gagal memuat data soal dari server.');
      }
    } catch (error) {
      notifyError('Terjadi kesalahan: ' + (error.response?.data?.message || error.message));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckboxChange = (e, classId) => {
    const isChecked = e.target.checked;
    if (isChecked) {
      setFormData((prev) => ({
        ...prev,
        kelas_peserta: [...new Set([...prev.kelas_peserta.map(String), String(classId)])]
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        kelas_peserta: prev.kelas_peserta.filter((id) => String(id) !== String(classId))
      }));
    }
  };

  // Pilih / Hapus seluruh kelas pada 1 tingkat (7 / 8 / 9 / Semua)
  const handleToggleKelasGroup = (classItems) => {
    const groupIds = classItems.map((c) => String(c.id));
    const currentSet = new Set(formData.kelas_peserta.map(String));
    const allSelected = groupIds.every((id) => currentSet.has(id));

    if (allSelected) {
      setFormData((prev) => ({
        ...prev,
        kelas_peserta: prev.kelas_peserta.filter((id) => !groupIds.includes(String(id)))
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        kelas_peserta: [...new Set([...prev.kelas_peserta.map(String), ...groupIds])]
      }));
    }
  };

  // Toggle Multi-Guru Pengampu
  const handleTeacherCheckboxChange = (e, teacherId) => {
    const isChecked = e.target.checked;
    const tidStr = String(teacherId);
    setFormData((prev) => {
      const currentIds = (prev.guru_ids || []).map(String);
      const updatedIds = isChecked
        ? [...new Set([...currentIds, tidStr])]
        : currentIds.filter((id) => id !== tidStr);

      return {
        ...prev,
        guru_ids: updatedIds,
        guru_id: updatedIds.length > 0 ? updatedIds[0] : ''
      };
    });
  };

  const handleOpenAddModal = () => {
    setIsEditMode(false);
    setEditId(null);
    setTeacherSearch('');
    const defaultStart = '07:30';
    const defaultDur = 90;
    setFormData({
      academic_year_id: activeYearId || '',
      exam_type_id: resolvedActiveExamTypeId,
      subject_id: '',
      kelas_peserta: [],
      guru_id: '',
      guru_ids: [],
      tanggal_ujian: toLocalDateInput(new Date()),
      waktu_mulai: defaultStart,
      waktu_selesai: addMinutesToTime(defaultStart, defaultDur),
      durasi: defaultDur,
      min_work_time: 30,
      is_active: 1
    });
    setIsModalOpen(true);
  };

  const handleEditClick = (exam) => {
    setIsEditMode(true);
    setEditId(exam.id);
    setTeacherSearch('');

    const formattedDate = toLocalDateInput(exam.tanggal_ujian);

    const initialGuruIds =
      Array.isArray(exam.guru_ids) && exam.guru_ids.length > 0
        ? exam.guru_ids.map(String)
        : exam.guru_id
          ? [String(exam.guru_id)]
          : [];

    setFormData({
      academic_year_id: exam.academic_year_id ? String(exam.academic_year_id) : activeYearId || '',
      exam_type_id: exam.exam_type_id ? String(exam.exam_type_id) : resolvedActiveExamTypeId,
      subject_id: exam.subject_id ? String(exam.subject_id) : '',
      guru_id: initialGuruIds[0] || '',
      guru_ids: initialGuruIds,
      kelas_peserta: Array.isArray(exam.kelas_peserta)
        ? exam.kelas_peserta.map(String)
        : JSON.parse(exam.kelas_peserta || '[]').map(String),
      tanggal_ujian: formattedDate,
      waktu_mulai: formatTimeHHMM(exam.waktu_mulai),
      waktu_selesai: formatTimeHHMM(exam.waktu_selesai),
      durasi: exam.durasi || 90,
      min_work_time: exam.min_work_time ?? 30,
      is_active: exam.is_active !== undefined ? exam.is_active : 1
    });
    setIsModalOpen(true);
  };

  const handleDeleteExam = async (id) => {
    const isYakin = await confirmDelete('Jadwal ujian beserta soalnya');
    if (isYakin) {
      try {
        const response = await api.delete(`/api/exams/${id}`);
        if (response.data.success) {
          notifySuccess('Ujian berhasil dihapus!');
          fetchExams();
        }
      } catch (error) {
        notifyError('Gagal menghapus: ' + (error.response?.data?.message || error.message));
      }
    }
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    const targetExamTypeId = formData.exam_type_id || resolvedActiveExamTypeId;
    if (!targetExamTypeId) {
      notifyWarning('Jenis ujian aktif belum diatur di menu Pengaturan!');
      return;
    }
    if (!formData.guru_ids || formData.guru_ids.length === 0) {
      notifyWarning('Pilih minimal 1 guru pengampu!');
      return;
    }
    if (formData.kelas_peserta.length === 0) {
      notifyWarning('Pilih minimal 1 kelas peserta!');
      return;
    }
    if (formData.waktu_mulai && formData.waktu_selesai && formData.waktu_selesai <= formData.waktu_mulai) {
      notifyWarning('Waktu selesai harus lebih akhir dari waktu mulai!');
      return;
    }

    const numericGuruIds = formData.guru_ids.map(Number);
    const payload = {
      ...formData,
      exam_type_id: targetExamTypeId,
      guru_id: numericGuruIds[0],
      guru_ids: numericGuruIds,
      kelas_peserta: formData.kelas_peserta.map(Number),
      durasi: Number(formData.durasi) || 90,
      min_work_time: Number(formData.min_work_time) || 0
    };

    try {
      setIsSubmitting(true);
      if (isEditMode) {
        await api.put(`/api/exams/${editId}`, payload);
        notifySuccess('Jadwal ujian berhasil diperbarui!');
      } else {
        await api.post('/api/exams', payload);
        notifySuccess('Jadwal ujian berhasil dibuat!');
      }
      setIsModalOpen(false);
      fetchExams();
    } catch (error) {
      notifyError('Gagal menyimpan jadwal: ' + (error.response?.data?.message || error.message));
    } finally {
      setIsSubmitting(false);
    }
  };

  const getDisplayKelas = (exam) => {
    if (exam.nama_kelas && exam.nama_kelas.trim() !== '') return exam.nama_kelas;
    if (masterData.classes.length > 0 && exam.kelas_peserta) {
      try {
        const parsed = Array.isArray(exam.kelas_peserta)
          ? exam.kelas_peserta
          : JSON.parse(exam.kelas_peserta || '[]');
        const names = parsed
          .map((id) => {
            const match = masterData.classes.find((c) => String(c.id) === String(id));
            return match ? match.nama_kelas : null;
          })
          .filter(Boolean);
        if (names.length > 0) return names.join(', ');
      } catch {
        return '-';
      }
    }
    return '-';
  };

  // Pengelompokan Kelas Master berdasarkan Tingkat (7, 8, 9, Lainnya) untuk Modal Form
  const groupedMasterClasses = useMemo(() => {
    const groups = { '7': [], '8': [], '9': [], Lainnya: [] };
    const sorted = [...masterData.classes].sort((a, b) =>
      String(a.nama_kelas).localeCompare(String(b.nama_kelas), 'id', { numeric: true })
    );
    sorted.forEach((cls) => {
      const name = String(cls.nama_kelas || '').trim();
      if (name.startsWith('7')) groups['7'].push(cls);
      else if (name.startsWith('8')) groups['8'].push(cls);
      else if (name.startsWith('9')) groups['9'].push(cls);
      else groups.Lainnya.push(cls);
    });
    return groups;
  }, [masterData.classes]);

  // Filter Guru pada Modal Form
  const filteredMasterTeachers = useMemo(() => {
    const q = teacherSearch.toLowerCase().trim();
    if (!q) return masterData.teachers;
    return masterData.teachers.filter((t) =>
      String(t.nama_lengkap || '').toLowerCase().includes(q)
    );
  }, [masterData.teachers, teacherSearch]);

  // Data ujian yang terkunci mengikuti Tahun Ajaran Aktif & Jenis Ujian Aktif (berdasarkan ID relasi)
  const displayedExams = useMemo(() => {
    return exams.filter((exam) => {
      const matchYear = activeYearId
        ? String(exam.academic_year_id) === String(activeYearId)
        : true;

      if (!matchYear) return false;

      if (resolvedActiveExamTypeId) {
        return String(exam.exam_type_id) === String(resolvedActiveExamTypeId);
      }

      if (activeExamTypeCode || activeExamTypeName) {
        const exCode = String(exam.kode_ujian || '').trim().toUpperCase();
        const exName = String(exam.nama_ujian || '').trim().toUpperCase();
        const targetCode = activeExamTypeCode.toUpperCase();
        const targetName = activeExamTypeName.toUpperCase();

        if (targetCode && exCode === targetCode) return true;
        if (targetName && exName === targetName) return true;

        const normEx = normalizeBaseExamType(exName || exCode);
        const normTarget = normalizeBaseExamType(targetName || targetCode);
        return Boolean(normTarget && normEx === normTarget);
      }

      return true;
    });
  }, [exams, activeYearId, resolvedActiveExamTypeId, activeExamTypeCode, activeExamTypeName]);

  const uniqueClasses = useMemo(() => {
    return [
      ...new Set(
        displayedExams.flatMap((exam) => {
          const classString = getDisplayKelas(exam);
          if (classString && classString !== '-') {
            return classString.split(',').map((item) => item.trim());
          }
          return [];
        })
      )
    ]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [displayedExams, masterData.classes]);

  // Statistik Ringkas (Otomatis sesuai Periode & Jenis Ujian Aktif)
  const summaryStats = useMemo(() => {
    const totalPaket = displayedExams.length;
    const aktifCount = displayedExams.filter((ex) => Number(ex.is_active) === 1).length;
    const terjadwalCount = displayedExams.filter((ex) => Boolean(toLocalDateInput(ex.tanggal_ujian))).length;
    const belumAdaSoalCount = displayedExams.filter((ex) => (Number(ex.jumlah_soal) || 0) === 0).length;

    return { totalPaket, aktifCount, terjadwalCount, belumAdaSoalCount };
  }, [displayedExams]);

  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc';
    setSortConfig({ key, direction });
  };

  const renderSortIcon = (columnKey) => {
    if (sortConfig.key !== columnKey) {
      return (
        <ArrowUpDown
          size={14}
          className="ml-1.5 inline-block text-slate-300 group-hover:text-slate-500 transition"
        />
      );
    }
    return sortConfig.direction === 'asc' ? (
      <ChevronUp size={14} className="ml-1.5 inline-block text-indigo-600" />
    ) : (
      <ChevronDown size={14} className="ml-1.5 inline-block text-indigo-600" />
    );
  };

  const filteredExams = useMemo(() => {
    return displayedExams.filter((exam) => {
      const searchLower = searchTerm.toLowerCase();
      const matchSearch =
        (exam.nama_mapel && exam.nama_mapel.toLowerCase().includes(searchLower)) ||
        (exam.nama_ujian && exam.nama_ujian.toLowerCase().includes(searchLower)) ||
        (exam.nama_guru && exam.nama_guru.toLowerCase().includes(searchLower));

      const totalSoal = Number(exam.jumlah_soal) || 0;
      const matchSoal =
        filterSoalStatus === 'ALL'
          ? true
          : filterSoalStatus === 'ADA_SOAL'
            ? totalSoal > 0
            : totalSoal === 0;

      const examClassesList = getDisplayKelas(exam)
        .split(',')
        .map((c) => c.trim().toLowerCase());
      const matchClass = filterClass ? examClassesList.includes(filterClass.toLowerCase()) : true;

      const matchStatus =
        filterStatus === 'ALL'
          ? true
          : filterStatus === 'AKTIF'
            ? Number(exam.is_active) === 1
            : Number(exam.is_active) !== 1;

      return matchSearch && matchSoal && matchClass && matchStatus;
    });
  }, [displayedExams, searchTerm, filterSoalStatus, filterClass, filterStatus, masterData.classes]);

  const sortedExams = useMemo(() => {
    const sortableItems = [...filteredExams];
    if (sortConfig.key !== null) {
      sortableItems.sort((a, b) => {
        let aValue = a[sortConfig.key];
        let bValue = b[sortConfig.key];

        if (sortConfig.key === 'waktu_ujian') {
          aValue = `${toLocalDateInput(a.tanggal_ujian)} ${formatTimeHHMM(a.waktu_mulai)}`;
          bValue = `${toLocalDateInput(b.tanggal_ujian)} ${formatTimeHHMM(b.waktu_mulai)}`;
        } else if (sortConfig.key === 'kelas_peserta') {
          aValue = getDisplayKelas(a).toLowerCase();
          bValue = getDisplayKelas(b).toLowerCase();
        }

        if (typeof aValue === 'string') aValue = aValue.toLowerCase();
        if (typeof bValue === 'string') bValue = bValue.toLowerCase();
        if (aValue === undefined || aValue === null) aValue = '';
        if (bValue === undefined || bValue === null) bValue = '';

        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return sortableItems;
  }, [filteredExams, sortConfig, masterData.classes]);

  const isAll = itemsPerPage === 'semua';
  const totalItems = sortedExams.length;
  const totalPages = isAll ? 1 : Math.ceil(totalItems / itemsPerPage);
  const indexOfLastItem = isAll ? totalItems : currentPage * itemsPerPage;
  const indexOfFirstItem = isAll ? 0 : indexOfLastItem - itemsPerPage;
  const currentItems = sortedExams.slice(indexOfFirstItem, indexOfLastItem);

  // ==========================================================================
  // LOGIKA PENGATURAN JADWAL OTOMATIS (MASSAL / BULK SCHEDULER)
  // ==========================================================================
  const bulkBaseExams = useMemo(() => {
    return [...displayedExams].sort((a, b) =>
      String(a.nama_mapel || '').localeCompare(String(b.nama_mapel || ''), 'id', { numeric: true })
    );
  }, [displayedExams]);

  const handleOpenBulkModal = () => {
    setBulkMode('auto_slots');
    setBulkTargetScope('ALL');
    setBulkSelectedTingkat('7');
    setBulkSelectedClass(uniqueClasses[0] || '');
    setBulkSelectedExamIds(bulkBaseExams.map((ex) => String(ex.id)));
    setBulkSearchMapel('');
    setIsBulkModalOpen(true);
  };

  useEffect(() => {
    if (!isBulkModalOpen) return;

    if (bulkTargetScope === 'ALL') {
      setBulkSelectedExamIds(bulkBaseExams.map((ex) => String(ex.id)));
    } else if (bulkTargetScope === 'TINGKAT') {
      const matched = bulkBaseExams.filter((ex) => {
        const kelasStr = getDisplayKelas(ex);
        const tokens = kelasStr.split(',').map((t) => t.trim());
        return tokens.some((t) => t.startsWith(bulkSelectedTingkat));
      });
      setBulkSelectedExamIds(matched.map((ex) => String(ex.id)));
    } else if (bulkTargetScope === 'KELAS') {
      const matched = bulkBaseExams.filter((ex) => {
        const kelasStr = getDisplayKelas(ex);
        const tokens = kelasStr.split(',').map((t) => t.trim().toLowerCase());
        return tokens.includes(String(bulkSelectedClass).toLowerCase());
      });
      setBulkSelectedExamIds(matched.map((ex) => String(ex.id)));
    }
  }, [isBulkModalOpen, bulkTargetScope, bulkSelectedTingkat, bulkSelectedClass, bulkBaseExams]);

  const handleToggleBulkExam = (examId) => {
    const idStr = String(examId);
    setBulkSelectedExamIds((prev) =>
      prev.includes(idStr) ? prev.filter((item) => item !== idStr) : [...prev, idStr]
    );
  };

  const handleToggleBulkDay = (dayIdx) => {
    setBulkAutoConfig((prev) => {
      const exists = prev.allowed_days.includes(dayIdx);
      const nextDays = exists
        ? prev.allowed_days.filter((d) => d !== dayIdx)
        : [...prev.allowed_days, dayIdx].sort();
      return { ...prev, allowed_days: nextDays.length > 0 ? nextDays : [dayIdx] };
    });
  };

  const handleAddBulkSession = () => {
    setBulkAutoConfig((prev) => {
      const last = prev.sessions[prev.sessions.length - 1];
      const nextStart = last ? addMinutesToTime(last.waktu_selesai, 30) : '07:30';
      const dur = 90;
      return {
        ...prev,
        sessions: [
          ...prev.sessions,
          {
            id: Date.now(),
            nama: `Sesi ${prev.sessions.length + 1}`,
            waktu_mulai: nextStart,
            durasi: dur,
            waktu_selesai: addMinutesToTime(nextStart, dur)
          }
        ]
      };
    });
  };

  const handleUpdateBulkSession = (sessionId, field, value) => {
    setBulkAutoConfig((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => {
        if (s.id !== sessionId) return s;
        const updated = { ...s, [field]: value };
        if (field === 'waktu_mulai' || field === 'durasi') {
          updated.waktu_selesai = addMinutesToTime(
            field === 'waktu_mulai' ? value : updated.waktu_mulai,
            field === 'durasi' ? value : updated.durasi
          );
        }
        return updated;
      })
    }));
  };

  const handleRemoveBulkSession = (sessionId) => {
    setBulkAutoConfig((prev) => {
      if (prev.sessions.length <= 1) return prev;
      return {
        ...prev,
        sessions: prev.sessions.filter((s) => s.id !== sessionId)
      };
    });
  };

  const generatedBulkPreview = useMemo(() => {
    const selectedSet = new Set(bulkSelectedExamIds.map(String));
    const targetExams = bulkBaseExams.filter((ex) => selectedSet.has(String(ex.id)));

    if (targetExams.length === 0) return [];

    if (bulkMode === 'serentak') {
      return targetExams.map((ex) => ({
        id: ex.id,
        nama_mapel: ex.nama_mapel,
        kelas_label: getDisplayKelas(ex),
        tanggal_ujian: bulkSingleConfig.tanggal_ujian,
        waktu_mulai: bulkSingleConfig.waktu_mulai,
        waktu_selesai: bulkSingleConfig.waktu_selesai,
        durasi: Number(bulkSingleConfig.durasi) || 90,
        min_work_time: Number(bulkSingleConfig.min_work_time) || 0,
        is_active: Number(bulkSingleConfig.is_active)
      }));
    }

    const startDate = bulkAutoConfig.start_date || toLocalDateInput(new Date());
    const allowedDays =
      bulkAutoConfig.allowed_days.length > 0 ? bulkAutoConfig.allowed_days : [1, 2, 3, 4, 5, 6];
    const sessions = bulkAutoConfig.sessions;

    const validDates = [];
    let dayOffset = 0;
    while (validDates.length < targetExams.length && dayOffset < 120) {
      const candidateStr = addDaysToLocalDate(startDate, dayOffset);
      const [y, m, d] = candidateStr.split('-').map(Number);
      const dow = new Date(y, m - 1, d).getDay();
      if (allowedDays.includes(dow)) {
        validDates.push(candidateStr);
      }
      dayOffset += 1;
    }

    return targetExams.map((ex, idx) => {
      const sessionIdx = idx % sessions.length;
      const dateIdx = Math.floor(idx / sessions.length);
      const chosenDate = validDates[dateIdx] || startDate;
      const chosenSession = sessions[sessionIdx];

      return {
        id: ex.id,
        nama_mapel: ex.nama_mapel,
        kelas_label: getDisplayKelas(ex),
        tanggal_ujian: chosenDate,
        waktu_mulai: chosenSession.waktu_mulai,
        waktu_selesai: chosenSession.waktu_selesai,
        durasi: Number(chosenSession.durasi) || 90,
        min_work_time: Number(bulkAutoConfig.min_work_time) || 0,
        is_active: Number(bulkAutoConfig.is_active)
      };
    });
  }, [
    bulkBaseExams,
    bulkSelectedExamIds,
    bulkMode,
    bulkSingleConfig,
    bulkAutoConfig,
    masterData.classes
  ]);

  const handleSaveBulkSchedule = async () => {
    if (generatedBulkPreview.length === 0) {
      return notifyWarning('Pilih minimal 1 mata pelajaran ujian untuk dijadwalkan.');
    }

    const invalidItem = generatedBulkPreview.find(
      (item) => !item.tanggal_ujian || !item.waktu_mulai || !item.waktu_selesai
    );
    if (invalidItem) {
      return notifyWarning('Pastikan tanggal ujian, waktu mulai, dan waktu selesai sudah terisi lengkap.');
    }

    try {
      setIsBulkSaving(true);
      const res = await api.put('/api/exams/bulk-schedule', {
        schedules: generatedBulkPreview.map((item) => ({
          id: item.id,
          tanggal_ujian: item.tanggal_ujian,
          waktu_mulai: item.waktu_mulai,
          waktu_selesai: item.waktu_selesai,
          durasi: item.durasi,
          min_work_time: item.min_work_time,
          is_active: item.is_active
        }))
      });

      if (res.data?.success) {
        notifySuccess(res.data.message || 'Seluruh jadwal ujian berhasil diatur!');
        setIsBulkModalOpen(false);
        fetchExams();
      }
    } catch (error) {
      notifyError(error.response?.data?.message || 'Gagal menyimpan pengaturan jadwal otomatis.');
    } finally {
      setIsBulkSaving(false);
    }
  };

  const renderPaginationButtons = () => {
    const buttons = [];
    for (let i = 1; i <= totalPages; i++) {
      buttons.push(
        <button
          key={i}
          type="button"
          onClick={() => setCurrentPage(i)}
          className={`w-8 h-8 flex items-center justify-center rounded-lg text-xs font-bold transition ${
            currentPage === i
              ? 'bg-indigo-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          {i}
        </button>
      );
    }
    return buttons;
  };

  return (
    <div className="w-full font-sans text-slate-800">
      {/* ====================================================================
          HEADER & KARTU PERIODE AKTIF (SELARAS DENGAN ANALISISSOAL & HASIL)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="text-indigo-700 shrink-0" size={24} />
            <span>Manajemen Jadwal &amp; Bank Soal Ujian</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Kelola jadwal pelaksanaan ujian, pengampu soal, kelas peserta, dan pengaturan waktu otomatis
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
              <span className="text-sm font-bold text-indigo-900 truncate">{activeYearText}</span>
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
                {activeExamTypeDisplay}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          BARIS AKSI UTAMA (KHUSUS ADMIN)
      ==================================================================== */}
      {finalRole === 'admin' && (
        <div className="flex flex-wrap items-center justify-end gap-2.5 mb-5">
          <button
            type="button"
            onClick={handleOpenBulkModal}
            disabled={bulkBaseExams.length === 0}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 border border-amber-300 rounded-xl font-bold text-xs transition shadow-sm whitespace-nowrap"
          >
            <Wand2 size={16} className="text-amber-600 shrink-0" />
            <span>Atur Jadwal Otomatis (Massal)</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAddModal}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl font-bold text-xs transition shadow-sm whitespace-nowrap"
          >
            <Plus size={16} className="shrink-0" />
            <span>Tambah Jadwal Ujian</span>
          </button>
        </div>
      )}

      {/* ====================================================================
          4 KARTU RINGKASAN STATISTIK PAKET UJIAN
      ==================================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total Paket Ujian
            </span>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{summaryStats.totalPaket}</p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[170px]">
              {activeExamTypeDisplay}
            </p>
          </div>
          <div className="p-2.5 bg-indigo-50 text-indigo-700 rounded-xl">
            <BookOpen size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Sudah Terjadwal
            </span>
            <p className="text-2xl font-extrabold text-blue-700 mt-1">
              {summaryStats.terjadwalCount}
              <span className="text-xs font-semibold text-slate-400">
                /{summaryStats.totalPaket}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Tanggal &amp; jam terpasang</p>
          </div>
          <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl">
            <CalendarClock size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Status Aktif
            </span>
            <p className="text-2xl font-extrabold text-emerald-600 mt-1">
              {summaryStats.aktifCount}
            </p>
            <p className="text-[11px] text-emerald-700 font-medium mt-0.5">
              Tampil di dashboard siswa
            </p>
          </div>
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
            <CheckCircle2 size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Belum Ada Soal
            </span>
            <p className="text-2xl font-extrabold text-rose-600 mt-1">
              {summaryStats.belumAdaSoalCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Perlu input bank soal</p>
          </div>
          <div className="p-2.5 bg-rose-50 text-rose-600 rounded-xl">
            <AlertTriangle size={20} />
          </div>
        </div>
      </div>

      {/* ====================================================================
          FILTER BAR & TABEL DAFTAR JADWAL UJIAN
      ==================================================================== */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center p-4 border-b border-slate-200 gap-3 bg-slate-50/60">
          <div className="flex flex-col sm:flex-row gap-2.5 w-full lg:w-auto flex-wrap">
            <div className="relative w-full sm:w-64">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                placeholder="Cari mapel atau guru..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg text-xs sm:text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition"
              />
            </div>

            {/* Filter Kelengkapan Bank Soal Mapel */}
            <div className="relative w-full sm:w-56">
              <FileCheck2
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <select
                value={filterSoalStatus}
                onChange={(e) => {
                  setFilterSoalStatus(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full pl-9 pr-8 py-2 border border-slate-300 rounded-lg text-xs sm:text-sm appearance-none focus:ring-2 focus:ring-indigo-500 outline-none transition bg-white cursor-pointer font-medium"
              >
                <option value="ALL">Semua Kelengkapan Soal</option>
                <option value="ADA_SOAL">Sudah Ada Soal (&gt; 0)</option>
                <option value="BELUM_SOAL">Belum Ada Soal (0)</option>
              </select>
              <ChevronRight
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 rotate-90 pointer-events-none"
              />
            </div>

            <div className="relative w-full sm:w-44">
              <Layers
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <select
                value={filterClass}
                onChange={(e) => {
                  setFilterClass(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full pl-9 pr-8 py-2 border border-slate-300 rounded-lg text-xs sm:text-sm appearance-none focus:ring-2 focus:ring-indigo-500 outline-none transition bg-white cursor-pointer font-medium"
              >
                <option value="">Semua Kelas</option>
                {uniqueClasses.map((className, index) => (
                  <option key={index} value={className}>
                    Kelas {className}
                  </option>
                ))}
              </select>
              <ChevronRight
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 rotate-90 pointer-events-none"
              />
            </div>

            <select
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 border border-slate-300 rounded-lg text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition bg-white cursor-pointer font-medium"
            >
              <option value="ALL">Semua Status</option>
              <option value="AKTIF">Status: Aktif</option>
              <option value="NONAKTIF">Status: Nonaktif</option>
            </select>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600 justify-end shrink-0">
            <span>Tampilkan:</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(e.target.value === 'semua' ? 'semua' : Number(e.target.value));
                setCurrentPage(1);
              }}
              className="border border-slate-300 rounded-lg py-1.5 px-2 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer bg-white font-semibold"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value="semua">Semua</option>
            </select>
            <span>data</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-xs font-bold tracking-wider">
                <th
                  className="py-3.5 px-4 whitespace-nowrap cursor-pointer hover:bg-slate-100 transition group select-none"
                  onClick={() => handleSort('nama_mapel')}
                >
                  <div className="flex items-center">
                    Mata Pelajaran &amp; Paket {renderSortIcon('nama_mapel')}
                  </div>
                </th>
                <th
                  className="py-3.5 px-4 whitespace-nowrap cursor-pointer hover:bg-slate-100 transition group select-none"
                  onClick={() => handleSort('kelas_peserta')}
                >
                  <div className="flex items-center">
                    Kelas Peserta {renderSortIcon('kelas_peserta')}
                  </div>
                </th>
                <th
                  className="py-3.5 px-4 whitespace-nowrap cursor-pointer hover:bg-slate-100 transition group select-none"
                  onClick={() => handleSort('nama_guru')}
                >
                  <div className="flex items-center">
                    Guru Pengampu {renderSortIcon('nama_guru')}
                  </div>
                </th>
                <th
                  className="py-3.5 px-4 whitespace-nowrap cursor-pointer hover:bg-slate-100 transition group select-none"
                  onClick={() => handleSort('waktu_ujian')}
                >
                  <div className="flex items-center">
                    Jadwal Pelaksanaan {renderSortIcon('waktu_ujian')}
                  </div>
                </th>
                <th
                  className="py-3.5 px-3 text-center whitespace-nowrap cursor-pointer hover:bg-slate-100 transition group select-none"
                  onClick={() => handleSort('is_active')}
                >
                  <div className="flex items-center justify-center">
                    Status {renderSortIcon('is_active')}
                  </div>
                </th>
                <th className="py-3.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="6" className="p-10 text-center text-slate-500">
                    Memuat data jadwal ujian...
                  </td>
                </tr>
              ) : currentItems.length === 0 ? (
                <tr>
                  <td colSpan="6" className="p-10 text-center text-slate-500">
                    {searchTerm || filterSoalStatus !== 'ALL' || filterClass || filterStatus !== 'ALL'
                      ? 'Data tidak ditemukan berdasarkan filter / pencarian Anda.'
                      : `Belum ada jadwal ujian ${activeExamTypeDisplay} untuk Tahun Ajaran ${activeYearText}.`}
                  </td>
                </tr>
              ) : (
                currentItems.map((exam) => {
                  const totalSoal = Number(exam.jumlah_soal) || 0;
                  const guruList = parseTeacherNames(exam.nama_guru);

                  return (
                    <tr key={exam.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4 min-w-[240px]">
                        <div className="font-bold text-indigo-950 mb-0.5">
                          {exam.nama_mapel}
                        </div>
                        <p className="text-xs text-slate-500 mb-1.5 font-medium">
                          {exam.nama_ujian || activeExamTypeDisplay}
                        </p>
                        <div className="flex items-center gap-2">
                          {totalSoal === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-rose-50 text-rose-600 border border-rose-200">
                              Belum Ada Soal (0)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              <FileText size={11} /> {totalSoal} Soal Tersedia
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">
                            • {exam.durasi || 90} mnt
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs font-bold text-slate-700 max-w-[175px]">
                        <div className="flex flex-wrap gap-1">
                          {getDisplayKelas(exam)
                            .split(',')
                            .map((kls, idx) => (
                              <span
                                key={idx}
                                className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded border border-slate-200"
                              >
                                {kls.trim()}
                              </span>
                            ))}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        <div className="flex flex-wrap gap-1 max-w-[220px]">
                          {guruList.map((nama, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-50 text-slate-700 border border-slate-200"
                            >
                              {nama}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-700 mb-1">
                          <Calendar size={13} className="text-indigo-600" />
                          <span>{formatTanggalIndo(exam.tanggal_ujian)}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-500 font-mono">
                          <Clock size={13} className="text-slate-400" />
                          <span>
                            {formatTimeHHMM(exam.waktu_mulai) || '--:--'} -{' '}
                            {formatTimeHHMM(exam.waktu_selesai) || '--:--'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-full ${
                            Number(exam.is_active) === 1
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {Number(exam.is_active) === 1 ? (
                            <CheckCircle2 size={12} />
                          ) : (
                            <XCircle size={12} />
                          )}
                          {Number(exam.is_active) === 1 ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate(`/exams/${exam.id}/questions`)}
                            className="px-3 py-1.5 bg-emerald-100 text-emerald-800 hover:bg-emerald-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <BookOpen size={14} /> Kelola Soal
                          </button>
                          {finalRole === 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEditClick(exam)}
                                className="p-1.5 border border-slate-200 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                                title="Edit Jadwal Ujian"
                              >
                                <Edit size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExam(exam.id)}
                                className="p-1.5 border border-slate-200 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                title="Hapus Jadwal Ujian"
                              >
                                <Trash2 size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportExcel(exam)}
                                className="p-1.5 border border-slate-200 text-slate-600 hover:bg-slate-100 rounded-lg transition"
                                title="Backup Soal ke Excel"
                              >
                                <Download size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!isAll && totalPages > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-3 bg-white">
            <span className="text-xs text-slate-500">
              Menampilkan{' '}
              <span className="font-bold text-slate-700">
                {totalItems === 0 ? 0 : indexOfFirstItem + 1}
              </span>{' '}
              -{' '}
              <span className="font-bold text-slate-700">
                {Math.min(indexOfLastItem, totalItems)}
              </span>{' '}
              dari <span className="font-bold text-slate-700">{totalItems}</span> data
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((prev) => prev - 1)}
                className="p-1.5 text-slate-400 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition"
              >
                <ChevronLeft size={18} />
              </button>
              <div className="flex gap-1 mx-1">{renderPaginationButtons()}</div>
              <button
                type="button"
                disabled={currentPage === totalPages || totalPages === 0}
                onClick={() => setCurrentPage((prev) => prev + 1)}
                className="p-1.5 text-slate-400 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ====================================================================
          MODAL 1: TAMBAH / EDIT JADWAL UJIAN
      ==================================================================== */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-950 via-indigo-900 to-slate-900 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-white/10 rounded-xl">
                  <BookOpen size={20} className="text-amber-300" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold">
                    {isEditMode ? 'Edit Jadwal & Pengaturan Ujian' : 'Buat Jadwal Ujian Baru'}
                  </h2>
                  <p className="text-xs text-indigo-200">
                    Lengkapi identitas paket soal, pengampu, kelas peserta, dan waktu pelaksanaan
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body Form */}
            <form onSubmit={handleSubmitForm} className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
              {/* BAGIAN 1: IDENTITAS PAKET UJIAN */}
              <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200 space-y-3.5">
                <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900 uppercase tracking-wider">
                  <span className="w-5 h-5 rounded-full bg-indigo-900 text-white inline-flex items-center justify-center text-[11px]">
                    1
                  </span>
                  <span>Identitas Paket Ujian</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tahun Pelajaran Aktif
                    </label>
                    <select
                      required
                      disabled
                      value={formData.academic_year_id}
                      onChange={(e) =>
                        setFormData({ ...formData, academic_year_id: e.target.value })
                      }
                      className="w-full border border-slate-300 px-3 py-2 rounded-xl text-xs sm:text-sm bg-slate-100 cursor-not-allowed text-slate-600 font-semibold"
                    >
                      <option value="" disabled>
                        Pilih Tahun Pelajaran
                      </option>
                      {masterData.academicYears.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.tahun_pelajaran} - {item.semester}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Terkunci sesuai Tahun Ajaran Aktif di Pengaturan
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Jenis Ujian Aktif
                    </label>
                    <select
                      required
                      disabled
                      value={formData.exam_type_id || resolvedActiveExamTypeId}
                      onChange={(e) => setFormData({ ...formData, exam_type_id: e.target.value })}
                      className="w-full border border-slate-300 px-3 py-2 rounded-xl text-xs sm:text-sm bg-slate-100 cursor-not-allowed text-slate-600 font-semibold"
                    >
                      <option value="" disabled>
                        {activeExamTypeDisplay}
                      </option>
                      {masterData.examTypes.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.nama_ujian}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Terkunci sesuai Jenis Ujian Aktif di Pengaturan
                    </p>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Mata Pelajaran <span className="text-rose-500">*</span>
                    </label>
                    <select
                      required
                      value={formData.subject_id}
                      onChange={(e) => setFormData({ ...formData, subject_id: e.target.value })}
                      className="w-full border border-slate-300 px-3 py-2.5 rounded-xl text-xs sm:text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white font-bold text-slate-800"
                    >
                      <option value="" disabled>
                        -- Pilih Mata Pelajaran --
                      </option>
                      {masterData.subjects.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.nama_mapel}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* BAGIAN 2: GURU PENGAMPU PAKET SOAL */}
              <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900 uppercase tracking-wider">
                    <span className="w-5 h-5 rounded-full bg-indigo-900 text-white inline-flex items-center justify-center text-[11px]">
                      2
                    </span>
                    <span>Guru Pengampu Paket Soal</span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[11px] font-bold">
                    {(formData.guru_ids || []).length} guru dipilih
                  </span>
                </div>

                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="text"
                    placeholder="Cari nama guru pengampu..."
                    value={teacherSearch}
                    onChange={(e) => setTeacherSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="max-h-36 overflow-y-auto pr-1">
                  {filteredMasterTeachers.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-3">
                      Nama guru tidak ditemukan.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {filteredMasterTeachers.map((item) => {
                        const checked = (formData.guru_ids || [])
                          .map(String)
                          .includes(String(item.id));
                        return (
                          <label
                            key={item.id}
                            className={`flex items-center gap-2.5 cursor-pointer px-3 py-2 rounded-lg border text-xs transition ${
                              checked
                                ? 'bg-indigo-50 border-indigo-400 text-indigo-950 font-bold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4 cursor-pointer shrink-0"
                              checked={checked}
                              onChange={(e) => handleTeacherCheckboxChange(e, item.id)}
                            />
                            <span className="truncate">{item.nama_lengkap}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* BAGIAN 3: KELAS PESERTA UJIAN (DIKELOMPOKKAN PER TINGKAT) */}
              <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900 uppercase tracking-wider">
                    <span className="w-5 h-5 rounded-full bg-indigo-900 text-white inline-flex items-center justify-center text-[11px]">
                      3
                    </span>
                    <span>Kelas Peserta Ujian</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleKelasGroup(masterData.classes)}
                      className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 underline"
                    >
                      {masterData.classes.length > 0 &&
                      masterData.classes.every((c) =>
                        formData.kelas_peserta.map(String).includes(String(c.id))
                      )
                        ? 'Hapus Semua Kelas'
                        : 'Pilih Semua Kelas'}
                    </button>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                      {formData.kelas_peserta.length} kelas
                    </span>
                  </div>
                </div>

                {masterData.classes.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada data kelas...</p>
                ) : (
                  <div className="space-y-2.5">
                    {Object.entries(groupedMasterClasses).map(([tingkat, listKelas]) => {
                      if (listKelas.length === 0) return null;
                      const allTingkatChecked = listKelas.every((c) =>
                        formData.kelas_peserta.map(String).includes(String(c.id))
                      );

                      return (
                        <div
                          key={tingkat}
                          className="bg-white p-2.5 rounded-lg border border-slate-200"
                        >
                          <div className="flex items-center justify-between mb-2 pb-1 border-b border-slate-100">
                            <span className="text-[11px] font-bold text-slate-600 uppercase">
                              {tingkat === 'Lainnya' ? 'Kelas Lainnya' : `Tingkat ${tingkat}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleKelasGroup(listKelas)}
                              className="text-[11px] font-bold text-indigo-600 hover:underline"
                            >
                              {allTingkatChecked ? 'Batal Pilih' : `Pilih Semua ${tingkat}`}
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {listKelas.map((item) => {
                              const isChecked = formData.kelas_peserta
                                .map(String)
                                .includes(String(item.id));
                              return (
                                <label
                                  key={item.id}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
                                    isChecked
                                      ? 'bg-indigo-900 border-indigo-900 text-white'
                                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className="sr-only"
                                    checked={isChecked}
                                    onChange={(e) => handleCheckboxChange(e, item.id)}
                                  />
                                  <span>{item.nama_kelas}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* BAGIAN 4: WAKTU & ATURAN PENGERJAAN */}
              <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900 uppercase tracking-wider">
                    <span className="w-5 h-5 rounded-full bg-indigo-900 text-white inline-flex items-center justify-center text-[11px]">
                      4
                    </span>
                    <span>Waktu &amp; Aturan Pengerjaan</span>
                  </div>

                  {/* Preset Durasi Cepat */}
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500 font-semibold">Preset Durasi:</span>
                    {[60, 90, 120].map((mnt) => (
                      <button
                        key={mnt}
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            durasi: mnt,
                            waktu_selesai: addMinutesToTime(prev.waktu_mulai, mnt)
                          }))
                        }
                        className={`px-2 py-0.5 rounded font-bold border transition ${
                          Number(formData.durasi) === mnt
                            ? 'bg-indigo-100 border-indigo-300 text-indigo-800'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {mnt}m
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tanggal Ujian <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.tanggal_ujian}
                      onChange={(e) =>
                        setFormData({ ...formData, tanggal_ujian: e.target.value })
                      }
                      className="w-full border border-slate-300 px-3 py-2 rounded-xl text-xs sm:text-sm bg-white outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Waktu Mulai <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="time"
                      required
                      value={formData.waktu_mulai}
                      onChange={(e) => {
                        const newStart = e.target.value;
                        setFormData((prev) => ({
                          ...prev,
                          waktu_mulai: newStart,
                          waktu_selesai: addMinutesToTime(newStart, prev.durasi)
                        }));
                      }}
                      className="w-full border border-slate-300 px-3 py-2 rounded-xl text-xs sm:text-sm bg-white outline-none focus:ring-2 focus:ring-indigo-500 font-mono font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Waktu Selesai <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="time"
                      required
                      value={formData.waktu_selesai}
                      onChange={(e) =>
                        setFormData({ ...formData, waktu_selesai: e.target.value })
                      }
                      className="w-full border border-slate-300 px-3 py-2 rounded-xl text-xs sm:text-sm bg-white outline-none focus:ring-2 focus:ring-indigo-500 font-mono font-semibold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Durasi Ujian (Menit)
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={formData.durasi}
                      onChange={(e) => {
                        const newDur = e.target.value;
                        setFormData((prev) => ({
                          ...prev,
                          durasi: newDur,
                          waktu_selesai: addMinutesToTime(prev.waktu_mulai, newDur)
                        }));
                      }}
                      className="w-full border border-slate-300 px-3 py-2 rounded-xl text-xs sm:text-sm bg-white outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Minimal Pengerjaan Sebelum Selesai (Menit)
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={formData.min_work_time}
                      onChange={(e) =>
                        setFormData({ ...formData, min_work_time: e.target.value })
                      }
                      className="w-full border border-slate-300 px-3 py-2 rounded-xl text-xs sm:text-sm bg-white outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-indigo-50/40 transition">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Status Paket Ujian Aktif
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Jika aktif, jadwal ujian akan muncul di ruang peserta didik sesuai waktu yang ditentukan.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    className="w-5 h-5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                    checked={Number(formData.is_active) === 1}
                    onChange={(e) =>
                      setFormData({ ...formData, is_active: e.target.checked ? 1 : 0 })
                    }
                  />
                </label>
              </div>

              {/* Footer Modal */}
              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-sm"
                >
                  {isSubmitting
                    ? 'Menyimpan...'
                    : isEditMode
                      ? 'Simpan Perubahan'
                      : 'Simpan Jadwal Ujian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: PENGATURAN JADWAL OTOMATIS (MASSAL / BULK SCHEDULER)
      ==================================================================== */}
      {isBulkModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
          onClick={() => setIsBulkModalOpen(false)}
        >
          <div
            className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal Bulk */}
            <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-indigo-900 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-amber-400/20 rounded-xl">
                  <Sparkles size={20} className="text-amber-300" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold">
                    Pengaturan Jadwal Ujian Otomatis ({activeExamTypeDisplay})
                  </h2>
                  <p className="text-xs text-indigo-200">
                    Atur tanggal, jam mulai, jam selesai &amp; status aktif sekaligus untuk semua atau sebagian mapel
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body Modal Bulk */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
              {/* PILIHAN MODE PENJADWALAN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setBulkMode('auto_slots')}
                  className={`p-3.5 rounded-xl border text-left transition flex items-start gap-3 ${
                    bulkMode === 'auto_slots'
                      ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`p-2 rounded-lg shrink-0 ${
                      bulkMode === 'auto_slots'
                        ? 'bg-indigo-900 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <CalendarClock size={18} />
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-slate-900">
                      Mode Terjadwal Otomatis (Per Hari &amp; Sesi)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Distribusikan mapel terpilih secara otomatis ke slot hari &amp; sesi ujian (Sesi 1, Sesi 2, dst).
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setBulkMode('serentak')}
                  className={`p-3.5 rounded-xl border text-left transition flex items-start gap-3 ${
                    bulkMode === 'serentak'
                      ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`p-2 rounded-lg shrink-0 ${
                      bulkMode === 'serentak'
                        ? 'bg-indigo-900 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <RefreshCw size={18} />
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-slate-900">
                      Mode Serentak (Satu Tanggal &amp; Jam Sama)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Terapkan satu tanggal, jam mulai, dan jam selesai yang sama persis ke seluruh target terpilih.
                    </p>
                  </div>
                </button>
              </div>

              {/* KONFIGURASI TARGET & PARAMETER WAKTU */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Kiri: Target Mapel / Kelas */}
                <div className="lg:col-span-5 bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <CheckSquare size={14} className="text-indigo-600" />
                      1. Target Paket Ujian
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[11px] font-bold">
                      {bulkSelectedExamIds.length} / {bulkBaseExams.length} mapel
                    </span>
                  </div>

                  {/* Filter Cakupan Cepat */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'ALL', label: 'Semua Mapel' },
                      { id: 'TINGKAT', label: 'Per Tingkat (7/8/9)' },
                      { id: 'KELAS', label: 'Kelas Tertentu' },
                      { id: 'CUSTOM', label: 'Pilih Manual' }
                    ].map((scope) => (
                      <button
                        key={scope.id}
                        type="button"
                        onClick={() => setBulkTargetScope(scope.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                          bulkTargetScope === scope.id
                            ? 'bg-indigo-900 text-white border-indigo-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {scope.label}
                      </button>
                    ))}
                  </div>

                  {bulkTargetScope === 'TINGKAT' && (
                    <div className="flex items-center gap-2 bg-white p-2 rounded-lg border border-slate-200">
                      <span className="text-xs font-semibold text-slate-600">Pilih Tingkat:</span>
                      {['7', '8', '9'].map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setBulkSelectedTingkat(t)}
                          className={`px-3 py-1 rounded-md text-xs font-bold ${
                            bulkSelectedTingkat === t
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          Kelas {t}
                        </button>
                      ))}
                    </div>
                  )}

                  {bulkTargetScope === 'KELAS' && (
                    <select
                      value={bulkSelectedClass}
                      onChange={(e) => setBulkSelectedClass(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-bold outline-none"
                    >
                      {uniqueClasses.map((kls) => (
                        <option key={kls} value={kls}>
                          Kelas {kls}
                        </option>
                      ))}
                    </select>
                  )}

                  {/* Daftar Checkbox Mapel */}
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      placeholder="Filter nama mapel..."
                      value={bulkSearchMapel}
                      onChange={(e) => setBulkSearchMapel(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs outline-none"
                    />
                    <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                      {bulkBaseExams
                        .filter((ex) =>
                          String(ex.nama_mapel || '')
                            .toLowerCase()
                            .includes(bulkSearchMapel.toLowerCase())
                        )
                        .map((ex) => {
                          const checked = bulkSelectedExamIds.includes(String(ex.id));
                          return (
                            <label
                              key={ex.id}
                              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                                checked
                                  ? 'bg-indigo-50/90 border-indigo-300 text-indigo-950 font-semibold'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setBulkTargetScope('CUSTOM');
                                    handleToggleBulkExam(ex.id);
                                  }}
                                  className="rounded text-indigo-600 w-3.5 h-3.5 shrink-0"
                                />
                                <span className="truncate">{ex.nama_mapel}</span>
                              </div>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {getDisplayKelas(ex)}
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                </div>

                {/* Kanan: Pengaturan Waktu & Sesi */}
                <div className="lg:col-span-7 bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3.5">
                  <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Clock size={14} className="text-indigo-600" />
                    2. Aturan Tanggal, Sesi &amp; Durasi
                  </span>

                  {bulkMode === 'serentak' ? (
                    <div className="space-y-3 bg-white p-3.5 rounded-xl border border-slate-200">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Tanggal Ujian
                          </label>
                          <input
                            type="date"
                            value={bulkSingleConfig.tanggal_ujian}
                            onChange={(e) =>
                              setBulkSingleConfig({
                                ...bulkSingleConfig,
                                tanggal_ujian: e.target.value
                              })
                            }
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Waktu Mulai
                          </label>
                          <input
                            type="time"
                            value={bulkSingleConfig.waktu_mulai}
                            onChange={(e) => {
                              const start = e.target.value;
                              setBulkSingleConfig((prev) => ({
                                ...prev,
                                waktu_mulai: start,
                                waktu_selesai: addMinutesToTime(start, prev.durasi)
                              }));
                            }}
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-mono font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Waktu Selesai
                          </label>
                          <input
                            type="time"
                            value={bulkSingleConfig.waktu_selesai}
                            onChange={(e) =>
                              setBulkSingleConfig({
                                ...bulkSingleConfig,
                                waktu_selesai: e.target.value
                              })
                            }
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-mono font-semibold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Durasi (Menit)
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={bulkSingleConfig.durasi}
                            onChange={(e) => {
                              const dur = e.target.value;
                              setBulkSingleConfig((prev) => ({
                                ...prev,
                                durasi: dur,
                                waktu_selesai: addMinutesToTime(prev.waktu_mulai, dur)
                              }));
                            }}
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Min. Pengerjaan (Menit)
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={bulkSingleConfig.min_work_time}
                            onChange={(e) =>
                              setBulkSingleConfig({
                                ...bulkSingleConfig,
                                min_work_time: e.target.value
                              })
                            }
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Status Ujian
                          </label>
                          <select
                            value={bulkSingleConfig.is_active}
                            onChange={(e) =>
                              setBulkSingleConfig({
                                ...bulkSingleConfig,
                                is_active: Number(e.target.value)
                              })
                            }
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-bold bg-white"
                          >
                            <option value={1}>Aktifkan Semua</option>
                            <option value={0}>Nonaktifkan Semua</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 bg-white p-3.5 rounded-xl border border-slate-200">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Tanggal Mulai Ujian
                          </label>
                          <input
                            type="date"
                            value={bulkAutoConfig.start_date}
                            onChange={(e) =>
                              setBulkAutoConfig({ ...bulkAutoConfig, start_date: e.target.value })
                            }
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Min. Pengerjaan (Menit)
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={bulkAutoConfig.min_work_time}
                            onChange={(e) =>
                              setBulkAutoConfig({
                                ...bulkAutoConfig,
                                min_work_time: e.target.value
                              })
                            }
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Status Paket
                          </label>
                          <select
                            value={bulkAutoConfig.is_active}
                            onChange={(e) =>
                              setBulkAutoConfig({
                                ...bulkAutoConfig,
                                is_active: Number(e.target.value)
                              })
                            }
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-bold bg-white"
                          >
                            <option value={1}>Aktifkan Ujian</option>
                            <option value={0}>Nonaktifkan Ujian</option>
                          </select>
                        </div>
                      </div>

                      {/* Pilihan Hari Aktif Ujian */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Hari Pelaksanaan Ujian (Minggu Otomatis Dilewati)
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {HARI_OPTIONS.map((h) => {
                            const active = bulkAutoConfig.allowed_days.includes(h.dayIndex);
                            return (
                              <button
                                key={h.dayIndex}
                                type="button"
                                onClick={() => handleToggleBulkDay(h.dayIndex)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                                  active
                                    ? 'bg-indigo-900 text-white border-indigo-900'
                                    : 'bg-slate-50 text-slate-600 border-slate-200'
                                }`}
                              >
                                {h.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Daftar Sesi Harian */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-600">
                            Slot Sesi Per Hari ({bulkAutoConfig.sessions.length} Sesi/Hari)
                          </span>
                          <button
                            type="button"
                            onClick={handleAddBulkSession}
                            className="text-[11px] font-bold text-indigo-700 hover:underline flex items-center gap-1"
                          >
                            <Plus size={12} /> Tambah Sesi
                          </button>
                        </div>

                        <div className="space-y-2">
                          {bulkAutoConfig.sessions.map((sesi, idx) => (
                            <div
                              key={sesi.id}
                              className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg border border-slate-200 text-xs"
                            >
                              <div className="col-span-3 font-bold text-indigo-900">
                                Sesi {idx + 1}
                              </div>
                              <div className="col-span-3">
                                <input
                                  type="time"
                                  value={sesi.waktu_mulai}
                                  onChange={(e) =>
                                    handleUpdateBulkSession(sesi.id, 'waktu_mulai', e.target.value)
                                  }
                                  className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-mono text-xs"
                                />
                              </div>
                              <div className="col-span-2">
                                <input
                                  type="number"
                                  min="1"
                                  value={sesi.durasi}
                                  onChange={(e) =>
                                    handleUpdateBulkSession(sesi.id, 'durasi', e.target.value)
                                  }
                                  className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs text-center"
                                  title="Durasi (Menit)"
                                />
                              </div>
                              <div className="col-span-3">
                                <input
                                  type="time"
                                  value={sesi.waktu_selesai}
                                  onChange={(e) =>
                                    handleUpdateBulkSession(
                                      sesi.id,
                                      'waktu_selesai',
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-mono text-xs"
                                />
                              </div>
                              <div className="col-span-1 text-right">
                                {bulkAutoConfig.sessions.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveBulkSession(sesi.id)}
                                    className="text-rose-500 hover:text-rose-700 p-1"
                                    title="Hapus Sesi"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* TABEL PRATINJAU HASIL PENJADWALAN OTOMATIS */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                    Pratinjau Jadwal Baru ({generatedBulkPreview.length} Paket Ujian)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Periksa jadwal di bawah sebelum menyimpan
                  </span>
                </div>

                <div className="max-h-52 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold sticky top-0">
                      <tr>
                        <th className="py-2 px-3 w-10 text-center">No</th>
                        <th className="py-2 px-3">Mata Pelajaran</th>
                        <th className="py-2 px-3">Kelas</th>
                        <th className="py-2 px-3">Tanggal Baru</th>
                        <th className="py-2 px-3">Waktu Ujian</th>
                        <th className="py-2 px-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {generatedBulkPreview.length === 0 ? (
                        <tr>
                          <td colSpan="6" className="py-6 text-center text-slate-400">
                            Belum ada mapel ujian yang dipilih.
                          </td>
                        </tr>
                      ) : (
                        generatedBulkPreview.map((row, idx) => (
                          <tr key={row.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 text-center font-semibold text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-800">
                              {row.nama_mapel}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{row.kelas_label}</td>
                            <td className="py-2 px-3 font-semibold text-indigo-800">
                              {formatTanggalIndo(row.tanggal_ujian)}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700">
                              {row.waktu_mulai} - {row.waktu_selesai} ({row.durasi}m)
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  row.is_active === 1
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {row.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer Modal Bulk */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsBulkModalOpen(false)}
                className="px-4 py-2 border border-slate-300 text-slate-600 rounded-xl text-xs font-bold hover:bg-white transition"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBulkSaving || generatedBulkPreview.length === 0}
                onClick={handleSaveBulkSchedule}
                className="inline-flex items-center gap-2 px-5 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-sm"
              >
                <Wand2 size={15} />
                <span>
                  {isBulkSaving
                    ? 'Menyimpan Jadwal...'
                    : `Terapkan & Simpan (${generatedBulkPreview.length} Jadwal)`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManajemenUjian;