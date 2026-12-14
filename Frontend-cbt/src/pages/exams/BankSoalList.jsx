import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Plus,
  Edit,
  Trash2,
  FileText,
  Upload,
  Download,
  FileSpreadsheet,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Calendar,
  ClipboardCheck,
  Printer,
  Copy,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Layers,
  Scale,
  HelpCircle,
  X,
  Eye,
  EyeOff,
  CheckSquare,
  Link2,
  Sparkles,
  Users
} from 'lucide-react';
import Swal from 'sweetalert2';
import { toast } from 'sonner';
import api from '../../api/axiosConfig';
import { useSettings } from '../../context/SettingsContext';
import { downloadTemplateSoal, exportSoalKeExcel } from '../../utils/excelTemplates';

// Normalisasi kategori ujian agar 100% selaras dengan AnalisisSoal.jsx
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return '';
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return val;
};

// Sanitasi HTML agar spasi non-breaking (&nbsp;) dan inline white-space:nowrap tidak membuat teks meluber ke kanan
const sanitizeHtmlForWrap = (html) => {
  if (!html) return '';
  return String(html)
    .replace(/&nbsp;|\u00A0/gi, ' ')
    .replace(/white-space\s*:\s*(nowrap|pre|pre-wrap)\s*;?/gi, 'white-space: normal;');
};

// Bersihkan tag HTML menjadi teks biasa & deteksi apakah terdapat elemen <img>
const parseSoalContent = (html) => {
  if (!html) return { text: '', hasInlineImg: false };
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const hasInlineImg = doc.querySelectorAll('img').length > 0;
    const text = (doc.body.textContent || doc.body.innerText || '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { text, hasInlineImg };
  } catch {
    const hasInlineImg = /<img\b/i.test(html);
    const text = String(html)
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|\u00A0/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { text, hasInlineImg };
  }
};

const BankSoalList = () => {
  const { examId } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();

  // Data Ujian & Bank Soal
  const [examInfo, setExamInfo] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);

  // Periode Aktif (Sama persis seperti AnalisisSoal.jsx)
  const [activeYearText, setActiveYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');
  const [tipeUjianBadge, setTipeUjianBadge] = useState('PSAS');

  // Filter, Pencarian & Paginasi
  const [searchTerm, setSearchTerm] = useState('');
  const [filterTipe, setFilterTipe] = useState('ALL'); // ALL | PG | BS | MJ | ESSAY
  const [filterValidasi, setFilterValidasi] = useState('ALL'); // ALL | SIAP | BERMASALAH
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  // UI Interaktif: Expandable Row, Seleksi Massal, Panduan, Modal Import, Modal Bobot & Print Preview
  const [expandedRows, setExpandedRows] = useState({});
  const [selectedIds, setSelectedIds] = useState([]);
  const [showGuide, setShowGuide] = useState(false);

  const [isModalImportOpen, setIsModalImportOpen] = useState(false);
  const [importType, setImportType] = useState('word'); // 'word' | 'excel'
  const [importFile, setImportFile] = useState(null);
  const [isImporting, setIsImporting] = useState(false);

  const [isBobotModalOpen, setIsBobotModalOpen] = useState(false);
  const [bobotMode, setBobotMode] = useState('distribute_100'); // 'distribute_100' | 'fixed_value'
  const [fixedBobotValue, setFixedBobotValue] = useState(2);
  const [bobotTarget, setBobotTarget] = useState('ALL'); // 'ALL' | 'SELECTED'
  const [isSavingBobot, setIsSavingBobot] = useState(false);

  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [showPrintAnswerKey, setShowPrintAnswerKey] = useState(true);

  const baseUrl = useMemo(() => {
    const raw = import.meta.env.VITE_API_URL || api.defaults.baseURL || 'http://localhost:5000';
    return String(raw).replace(/\/api\/?$/, '').replace(/\/$/, '');
  }, []);

  const getImageUrl = (filename) => {
    if (!filename) return null;
    if (filename.startsWith('http://') || filename.startsWith('https://') || filename.startsWith('data:image')) {
      return filename;
    }
    if (filename.startsWith('/')) return `${baseUrl}${filename}`;
    if (filename.startsWith('uploads/')) return `${baseUrl}/${filename}`;
    return `${baseUrl}/uploads/soal/${filename}`;
  };

  // Fetch Detail Ujian & Daftar Butir Soal
  const fetchExamInfo = async () => {
    try {
      const res = await api.get(`/api/exams/${examId}`);
      if (res.data?.success && res.data?.data) {
        setExamInfo(res.data.data);
      }
    } catch (error) {
      console.error('Gagal mengambil detail jadwal ujian:', error);
    }
  };

  const fetchQuestions = async () => {
    try {
      setLoading(true);
      const res = await api.get(`/api/exams/${examId}/questions`);
      if (res.data?.success) {
        setQuestions(res.data.data || []);
        setSelectedIds([]);
      }
    } catch (error) {
      console.error('Gagal mengambil data soal:', error);
      toast.error('Gagal memuat daftar soal dari server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const resAktif = await api.get('/api/settings/aktif');
        if (resAktif.data?.success && resAktif.data?.data) {
          const d = resAktif.data.data;

          if (d.tahun_pelajaran && d.semester) {
            const formattedTA = `${d.tahun_pelajaran} (Semester ${d.semester})`;
            setActiveYearText(formattedTA);
            localStorage.setItem('activeYearText', formattedTA);
          } else if (d.tahun_ajaran) {
            setActiveYearText(d.tahun_ajaran);
          }

          if (d.tipe_ujian) {
            setTipeUjianBadge(normalizeBaseExamType(d.tipe_ujian));
          }
        }
      } catch {
        // Fallback ke examInfo / localStorage
      }
      await Promise.all([fetchExamInfo(), fetchQuestions()]);
    };
    if (examId) init();
  }, [examId]);

  // Perkaya setiap soal dengan informasi validasi kunci, media & nomor urut asli
  const enrichedQuestions = useMemo(() => {
    const abjad = ['A', 'B', 'C', 'D', 'E', 'F'];

    return questions.map((q, idx) => {
      const tipe = String(q.tipe_soal || 'PG').toUpperCase();
      const { text: cleanText, hasInlineImg } = parseSoalContent(q.teks_soal);
      const hasAttachmentImg = Boolean(q.gambar_soal);
      const hasMedia = hasInlineImg || hasAttachmentImg;

      let kunciLabel = '-';
      let isValid = true;
      let issueMessage = '';

      if (tipe === 'PG' || tipe === 'BS') {
        const opts = Array.isArray(q.options) ? q.options : [];
        const correctIndices = opts
          .map((o, i) => (o.is_correct === 1 || o.is_correct === true || String(o.is_correct) === '1' ? abjad[i] : null))
          .filter(Boolean);

        if (opts.length < 2) {
          isValid = false;
          issueMessage = 'Opsi jawaban kurang dari 2';
        } else if (correctIndices.length === 0) {
          isValid = false;
          issueMessage = 'Kunci jawaban belum dipilih';
        } else {
          kunciLabel = correctIndices.join(', ');
        }
      } else if (tipe === 'MJ') {
        const matches = Array.isArray(q.matchings) ? q.matchings : [];
        if (matches.length === 0) {
          isValid = false;
          issueMessage = 'Pasangan menjodohkan kosong';
        } else {
          kunciLabel = `${matches.length} Pasangan`;
        }
      } else if (tipe === 'ESSAY') {
        const essayObj = q.essay || {};
        const kunciRef = String(essayObj.kunci_jawaban ?? q.kunci_jawaban ?? '').trim();
        const rubrikRef = String(essayObj.rubrik_penilaian ?? q.rubrik_penilaian ?? '').trim();
        const gambarKunci = essayObj.gambar_kunci || q.gambar_kunci;

        if (!kunciRef && !rubrikRef && !gambarKunci) {
          isValid = false;
          issueMessage = 'Kunci referensi / rubrik essay belum diisi';
        } else {
          kunciLabel = 'Kunci Referensi';
        }
      }

      if (!cleanText && !hasMedia) {
        isValid = false;
        issueMessage = issueMessage || 'Teks & gambar soal kosong';
      }

      return {
        ...q,
        nomor_urut: idx + 1,
        tipe_normalized: tipe,
        cleanText,
        safeHtml: sanitizeHtmlForWrap(q.teks_soal),
        hasMedia,
        kunciLabel,
        isValid,
        issueMessage
      };
    });
  }, [questions]);

  // Statistik Ringkas (4 Kartu KPI)
  const summaryStats = useMemo(() => {
    const total = enrichedQuestions.length;
    const pgCount = enrichedQuestions.filter((q) => q.tipe_normalized === 'PG').length;
    const bsCount = enrichedQuestions.filter((q) => q.tipe_normalized === 'BS').length;
    const mjCount = enrichedQuestions.filter((q) => q.tipe_normalized === 'MJ').length;
    const essayCount = enrichedQuestions.filter((q) => q.tipe_normalized === 'ESSAY').length;
    const totalBobot = enrichedQuestions.reduce((acc, q) => acc + (Number(q.bobot) || 0), 0);
    const validCount = enrichedQuestions.filter((q) => q.isValid).length;
    const issueCount = total - validCount;
    const mediaCount = enrichedQuestions.filter((q) => q.hasMedia).length;

    return {
      total,
      pgCount,
      bsCount,
      mjCount,
      essayCount,
      totalBobot: Number(totalBobot.toFixed(2)),
      validCount,
      issueCount,
      mediaCount
    };
  }, [enrichedQuestions]);

  // Filter & Pencarian Soal
  const filteredQuestions = useMemo(() => {
    const searchLower = searchTerm.toLowerCase().trim();
    return enrichedQuestions.filter((q) => {
      const matchSearch =
        !searchLower ||
        String(q.nomor_urut) === searchLower ||
        q.cleanText.toLowerCase().includes(searchLower) ||
        q.tipe_normalized.toLowerCase().includes(searchLower) ||
        q.kunciLabel.toLowerCase().includes(searchLower);

      const matchTipe = filterTipe === 'ALL' ? true : q.tipe_normalized === filterTipe;
      const matchValid =
        filterValidasi === 'ALL'
          ? true
          : filterValidasi === 'SIAP'
            ? q.isValid
            : !q.isValid;

      return matchSearch && matchTipe && matchValid;
    });
  }, [enrichedQuestions, searchTerm, filterTipe, filterValidasi]);

  // Paginasi
  const isAll = itemsPerPage === 'semua';
  const totalItems = filteredQuestions.length;
  const totalPages = isAll ? 1 : Math.ceil(totalItems / itemsPerPage);
  const indexOfLastItem = isAll ? totalItems : currentPage * itemsPerPage;
  const indexOfFirstItem = isAll ? 0 : indexOfLastItem - itemsPerPage;
  const currentItems = filteredQuestions.slice(indexOfFirstItem, indexOfLastItem);

  const getPageNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = [1];
    if (currentPage > 3) pages.push('...');
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (currentPage < totalPages - 2) pages.push('...');
    pages.push(totalPages);
    return pages;
  };

  // Expand / Collapse Rincian Soal & Opsi
  const toggleRow = (id) => {
    setExpandedRows((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleAllExpanded = (expand) => {
    if (!expand) {
      setExpandedRows({});
      return;
    }
    const map = {};
    currentItems.forEach((q) => {
      map[q.id] = true;
    });
    setExpandedRows(map);
  };

  // Seleksi Massal
  const handleToggleSelectAll = (checked) => {
    if (checked) {
      const pageIds = currentItems.map((q) => q.id);
      setSelectedIds((prev) => [...new Set([...prev, ...pageIds])]);
    } else {
      const pageIdSet = new Set(currentItems.map((q) => q.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
    }
  };

  const handleToggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Aksi: Hapus 1 Soal
  const handleDelete = async (questionId) => {
    const result = await Swal.fire({
      title: 'Hapus Butir Soal?',
      text: 'Butir soal beserta opsi jawabannya akan dihapus permanen!',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      try {
        await api.delete(`/api/questions/${questionId}`);
        setQuestions((prev) => prev.filter((q) => q.id !== questionId));
        setSelectedIds((prev) => prev.filter((id) => id !== questionId));
        toast.success('Butir soal berhasil dihapus!');
      } catch (error) {
        toast.error(error.response?.data?.message || 'Gagal menghapus soal.');
      }
    }
  };

  // Aksi: Hapus Massal Terpilih
  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;

    const result = await Swal.fire({
      title: `Hapus ${selectedIds.length} Soal Terpilih?`,
      text: 'Seluruh soal yang dicentang akan dihapus permanen dan tidak dapat dikembalikan.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: `Ya, Hapus (${selectedIds.length})`,
      cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      try {
        const res = await api.post('/api/questions/bulk-delete', {
          question_ids: selectedIds
        });
        if (res.data?.success) {
          toast.success(res.data.message || 'Soal terpilih berhasil dihapus!');
          fetchQuestions();
        }
      } catch (error) {
        toast.error(error.response?.data?.message || 'Gagal menghapus soal terpilih.');
      }
    }
  };

  // Aksi: Duplikat 1 Soal
  const handleDuplicate = async (questionId) => {
    const toastId = toast.loading('Menduplikat butir soal...');
    try {
      const res = await api.post(`/api/questions/${questionId}/duplicate`);
      if (res.data?.success) {
        toast.success('Butir soal berhasil diduplikat!', { id: toastId });
        fetchQuestions();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Gagal menduplikat soal.', { id: toastId });
    }
  };

  // Aksi: Simpan Pengaturan Bobot Massal
  const handleSaveBulkBobot = async (e) => {
    e.preventDefault();
    const targetList =
      bobotTarget === 'SELECTED' && selectedIds.length > 0
        ? enrichedQuestions.filter((q) => selectedIds.includes(q.id))
        : enrichedQuestions;

    if (targetList.length === 0) {
      return toast.warning('Tidak ada soal target untuk diatur bobotnya.');
    }

    let updates = [];
    if (bobotMode === 'distribute_100') {
      const count = targetList.length;
      const baseWeight = Math.floor((100 / count) * 100) / 100;
      const remainder = Number((100 - baseWeight * count).toFixed(2));

      updates = targetList.map((q, idx) => ({
        id: q.id,
        bobot: idx === count - 1 ? Number((baseWeight + remainder).toFixed(2)) : baseWeight
      }));
    } else {
      const val = Number(fixedBobotValue);
      if (!val || val <= 0) {
        return toast.warning('Masukkan nilai bobot minimal lebih dari 0.');
      }
      updates = targetList.map((q) => ({
        id: q.id,
        bobot: val
      }));
    }

    try {
      setIsSavingBobot(true);
      const res = await api.put('/api/questions/bulk-bobot', { updates });
      if (res.data?.success) {
        toast.success(res.data.message || 'Bobot soal berhasil diperbarui!');
        setIsBobotModalOpen(false);
        fetchQuestions();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Gagal memperbarui bobot massal.');
    } finally {
      setIsSavingBobot(false);
    }
  };

  // Aksi: Export Backup Soal ke Excel
  const handleExportBackup = () => {
    if (questions.length === 0) {
      return toast.warning('Belum ada butir soal untuk di-export.');
    }
    exportSoalKeExcel(examInfo?.nama_mapel || 'Mata_Pelajaran', questions);
    toast.success(`Berhasil mengunduh backup ${questions.length} butir soal!`);
  };

  // Aksi: Unduh Template Word (.docx)
  const handleDownloadTemplateWord = async () => {
    const toastId = toast.loading('Menyiapkan template Word (.docx)...');
    try {
      const res = await api.get('/api/questions/template-word', { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      const safeMapel = String(examInfo?.nama_mapel || 'Mapel_Ujian').replace(/\s+/g, '_');
      link.setAttribute('download', `Template_Soal_Word_${safeMapel}.docx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Template Word (.docx) berhasil diunduh!', { id: toastId });
    } catch (error) {
      console.error('Gagal mengunduh template Word:', error);
      toast.error('Gagal mengunduh template Word (.docx).', { id: toastId });
    }
  };

  // Aksi: Import Soal dari Word (.docx) atau Excel (.xlsx / .xls)
  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!importFile) {
      return toast.warning(
        importType === 'word'
          ? 'Pilih dokumen Word (.docx) terlebih dahulu!'
          : 'Pilih file Excel (.xlsx / .xls) terlebih dahulu!'
      );
    }

    const dataForm = new FormData();
    const isWord = importType === 'word';
    dataForm.append(isWord ? 'file_word' : 'file_excel', importFile);
    dataForm.append('exam_id', examId);

    const endpoint = isWord
      ? `/api/questions/import-word/${examId}`
      : `/api/questions/import-excel/${examId}`;

    const toastId = toast.loading(
      isWord ? 'Sedang membaca dokumen Word & mengekstrak gambar...' : 'Sedang mengimpor butir soal...'
    );
    setIsImporting(true);

    try {
      const response = await api.post(endpoint, dataForm, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (response.data.success) {
        toast.success(response.data.message || 'Soal berhasil diimpor!', { id: toastId });
        setIsModalImportOpen(false);
        setImportFile(null);
        fetchQuestions();
      } else {
        toast.error(response.data.message || 'Import gagal.', { id: toastId });
      }
    } catch (error) {
      toast.error(
        error.response?.data?.message || (isWord ? 'Gagal mengimpor dokumen Word!' : 'Gagal mengimpor file Excel!'),
        { id: toastId }
      );
    } finally {
      setIsImporting(false);
    }
  };

  const renderTipeBadge = (tipe) => {
    if (tipe === 'PG') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 text-[11px] font-bold rounded-md bg-blue-50 text-blue-700 border border-blue-200">
          Pilihan Ganda
        </span>
      );
    }
    if (tipe === 'BS') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 text-[11px] font-bold rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
          Benar / Salah
        </span>
      );
    }
    if (tipe === 'ESSAY') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 text-[11px] font-bold rounded-md bg-purple-50 text-purple-700 border border-purple-200">
          Uraian / Essay
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 text-[11px] font-bold rounded-md bg-amber-50 text-amber-700 border border-amber-200">
        Menjodohkan
      </span>
    );
  };

  // URL Logo Sekolah untuk Print Preview
  const logoUrl = settings?.logo_sekolah ? `${baseUrl}/uploads/logos/${settings.logo_sekolah}` : '';
  const tanggalCetakIndo = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const displayYear = examInfo?.tahun_pelajaran
    ? `${examInfo.tahun_pelajaran}${examInfo.semester ? ` (Semester ${examInfo.semester})` : ''}`
    : activeYearText;

  const displayJenisUjian = examInfo?.nama_ujian
    ? normalizeBaseExamType(examInfo.nama_ujian)
    : tipeUjianBadge;

  const allCurrentPageSelected =
    currentItems.length > 0 && currentItems.every((q) => selectedIds.includes(q.id));

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen font-sans text-slate-800">
      {/* ====================================================================
          HEADER & KARTU STATUS AKTIF (SELARAS DENGAN ANALISISSOAL.JSX)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/exams')}
            className="mt-1 p-2 shrink-0 bg-white border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-100 transition shadow-xs"
            title="Kembali ke Manajemen Jadwal Ujian"
          >
            <ArrowLeft size={18} />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
                <BookOpen className="text-indigo-700 shrink-0" size={24} />
                <span>Bank Soal Ujian {examInfo?.nama_mapel ? `— ${examInfo.nama_mapel}` : ''}</span>
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
              {examInfo?.nama_kelas && (
                <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                  <Layers size={13} className="text-indigo-600" />
                  Kelas: {examInfo.nama_kelas}
                </span>
              )}
              {examInfo?.nama_guru && (
                <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                  <Users size={13} className="text-indigo-600" />
                  Pengampu: {examInfo.nama_guru}
                </span>
              )}
              {examInfo?.durasi && (
                <span className="text-slate-500">
                  Durasi: <b>{examInfo.durasi} menit</b>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Kartu Tahun Ajaran & Jenis Ujian Aktif */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto">
          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-indigo-100 p-2 rounded-lg text-indigo-600">
              <Calendar size={20} />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                TAHUN AJARAN AKTIF
              </span>
              <span className="text-sm font-bold text-indigo-900">{displayYear}</span>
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
              <span className="text-sm font-bold text-emerald-800">{displayJenisUjian}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          BARIS AKSI UTAMA: PANDUAN, ATUR BOBOT, EXPORT, PRINT, IMPORT & TAMBAH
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
          <span>{showGuide ? 'Sembunyikan Panduan Soal' : 'Panduan Penulisan & Bobot'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setBobotTarget(selectedIds.length > 0 ? 'SELECTED' : 'ALL');
              setIsBobotModalOpen(true);
            }}
            disabled={questions.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-300 rounded-xl transition text-xs font-bold shadow-xs whitespace-nowrap"
          >
            <Scale size={15} className="text-indigo-600 shrink-0" />
            <span>Atur Bobot Massal</span>
          </button>

          <button
            type="button"
            onClick={handleExportBackup}
            disabled={questions.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl transition text-xs font-bold shadow-sm whitespace-nowrap"
          >
            <FileSpreadsheet size={15} className="shrink-0" />
            <span>Export Excel</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPrintPreview(true)}
            disabled={questions.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-900 border border-indigo-200 rounded-xl transition text-xs font-bold shadow-xs whitespace-nowrap"
          >
            <Printer size={15} className="shrink-0" />
            <span>Print Naskah</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportFile(null);
              setIsModalImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl transition text-xs font-bold shadow-xs whitespace-nowrap"
          >
            <Upload size={15} className="text-amber-600 shrink-0" />
            <span>Import Word / Excel</span>
          </button>

          <button
            type="button"
            onClick={() => navigate(`/exams/${examId}/questions/create`)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl transition text-xs font-bold shadow-sm whitespace-nowrap"
          >
            <Plus size={16} className="shrink-0" />
            <span>Tambah Soal Baru</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          PANEL PANDUAN PENULISAN & PEMBOBOTAN SOAL (COLLAPSIBLE)
      ==================================================================== */}
      {showGuide && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 sm:p-5 mb-5 text-xs text-slate-700 shadow-sm">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-amber-200">
            <h3 className="font-bold text-sm text-amber-950 flex items-center gap-2">
              <HelpCircle size={17} className="text-amber-600 shrink-0" />
              Panduan Penyusunan Butir Soal, Kunci Jawaban &amp; Skala Bobot
            </h3>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="p-1 text-amber-700 hover:bg-amber-100 rounded-lg"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="bg-white p-3.5 rounded-xl border border-amber-100">
              <p className="font-bold text-indigo-900 mb-1">1. Tipe Butir Soal (PG, BS, MJ, ESSAY)</p>
              <ul className="space-y-1 text-[11px] text-slate-600">
                <li>• <b>Pilihan Ganda (PG):</b> Mendukung 2 s.d. 5 opsi (A–E) beserta gambar di tiap opsi.</li>
                <li>• <b>Benar / Salah (BS):</b> Pilihan dikotomi (Opsi A = Benar, Opsi B = Salah).</li>
                <li>• <b>Menjodohkan (MJ):</b> Pasangan teks/gambar kiri &amp; kanan (penilaian parsial).</li>
                <li>• <b>Uraian / Essay (ESSAY):</b> Jawaban terbuka dengan kunci referensi &amp; rubrik penskoran.</li>
              </ul>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-100">
              <p className="font-bold text-emerald-800 mb-1">2. Aturan Total Bobot Nilai</p>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Agar nilai akhir peserta langsung berada pada skala <b>0 – 100</b>, pastikan total akumulasi bobot seluruh butir soal berjumlah <b>100</b>. Gunakan tombol <b>Atur Bobot Massal</b> untuk membagi bobot 100 secara otomatis.
              </p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-100">
              <p className="font-bold text-amber-800 mb-1">3. Import Massal Word (.docx) &amp; Excel</p>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Gunakan <b>Template Word (.docx)</b> jika soal memiliki banyak gambar tertanam atau simbol persamaan (otomatis diekstrak), atau gunakan <b>Template Excel (.xlsx)</b> untuk import data tabular cepat.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          4 KARTU RINGKASAN STATISTIK BANK SOAL (KPI CARDS)
      ==================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total Butir Soal
            </span>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{summaryStats.total} Soal</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              PG: <b>{summaryStats.pgCount}</b> • BS: <b>{summaryStats.bsCount}</b> • MJ: <b>{summaryStats.mjCount}</b> • Essay: <b>{summaryStats.essayCount}</b>
            </p>
          </div>
          <div className="p-2.5 bg-indigo-50 text-indigo-700 rounded-xl">
            <FileText size={20} />
          </div>
        </div>

        <div
          className={`bg-white p-4 rounded-2xl border shadow-sm flex items-center justify-between ${
            summaryStats.total > 0 && Math.abs(summaryStats.totalBobot - 100) < 0.01
              ? 'border-emerald-200'
              : 'border-amber-200'
          }`}
        >
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total Akumulasi Bobot
            </span>
            <p
              className={`text-2xl font-extrabold mt-1 ${
                summaryStats.total > 0 && Math.abs(summaryStats.totalBobot - 100) < 0.01
                  ? 'text-emerald-700'
                  : 'text-amber-700'
              }`}
            >
              {summaryStats.totalBobot}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {summaryStats.total === 0
                ? 'Belum ada soal'
                : Math.abs(summaryStats.totalBobot - 100) < 0.01
                  ? 'Ideal (Skala Nilai 100)'
                  : 'Disarankan total = 100'}
            </p>
          </div>
          <div className="p-2.5 bg-amber-50 text-amber-700 rounded-xl">
            <Scale size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Validasi Kunci &amp; Media
            </span>
            <p className="text-2xl font-extrabold text-emerald-700 mt-1">
              {summaryStats.validCount}
              <span className="text-xs font-semibold text-slate-400">/{summaryStats.total} Siap</span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {summaryStats.issueCount > 0 ? (
                <span className="text-rose-600 font-bold">{summaryStats.issueCount} soal perlu cek kunci</span>
              ) : (
                <span>{summaryStats.mediaCount} soal bergambar</span>
              )}
            </p>
          </div>
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
            <CheckCircle2 size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Status Paket Ujian
            </span>
            <p
              className={`text-lg font-extrabold mt-1.5 ${
                Number(examInfo?.is_active) === 1 ? 'text-emerald-700' : 'text-slate-600'
              }`}
            >
              {Number(examInfo?.is_active) === 1 ? 'Aktif / Tayang' : 'Nonaktif / Draft'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[180px]">
              {examInfo?.nama_ujian || displayJenisUjian}
            </p>
          </div>
          <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl">
            <Sparkles size={20} />
          </div>
        </div>
      </div>

      {/* ====================================================================
          BAR AKSI MASSAL (MUNCUL SAAT ADA SOAL YANG DICENTANG)
      ==================================================================== */}
      {selectedIds.length > 0 && (
        <div className="mb-4 px-4 py-3 bg-indigo-950 text-white rounded-2xl shadow-md flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold">
            <CheckSquare size={18} className="text-amber-300" />
            <span>{selectedIds.length} butir soal dipilih</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBobotTarget('SELECTED');
                setIsBobotModalOpen(true);
              }}
              className="px-3 py-1.5 bg-white/15 hover:bg-white/25 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            >
              <Scale size={14} /> Ubah Bobot Terpilih
            </button>
            <button
              type="button"
              onClick={handleBulkDelete}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            >
              <Trash2 size={14} /> Hapus Terpilih
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 text-indigo-200 hover:text-white text-xs font-semibold"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          FILTER BAR & TABEL DAFTAR BUTIR SOAL
      ==================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Filter & Search Header */}
        <div className="p-4 border-b border-slate-200 bg-slate-50/60 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Tab Filter Tipe Soal */}
            <div className="flex flex-wrap bg-slate-200/70 p-1 rounded-xl text-xs font-semibold gap-1">
              {[
                { id: 'ALL', label: `Semua (${summaryStats.total})` },
                { id: 'PG', label: `PG (${summaryStats.pgCount})` },
                { id: 'BS', label: `BS (${summaryStats.bsCount})` },
                { id: 'MJ', label: `MJ (${summaryStats.mjCount})` },
                { id: 'ESSAY', label: `Essay (${summaryStats.essayCount})` }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFilterTipe(tab.id);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg transition ${
                    filterTipe === tab.id
                      ? 'bg-white text-indigo-900 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Filter Validasi Kunci */}
            <select
              value={filterValidasi}
              onChange={(e) => {
                setFilterValidasi(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="ALL">Semua Kelengkapan</option>
              <option value="SIAP">Siap Uji ({summaryStats.validCount})</option>
              <option value="BERMASALAH">Perlu Cek Kunci ({summaryStats.issueCount})</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-end">
            <div className="relative flex-1 sm:w-64">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari nomor, teks soal, atau kunci..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-xs bg-white outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={() => toggleAllExpanded(Object.keys(expandedRows).length === 0)}
              disabled={currentItems.length === 0}
              className="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 rounded-xl text-xs font-semibold text-slate-700 transition whitespace-nowrap"
            >
              {Object.keys(expandedRows).length === 0 ? 'Buka Semua Rincian' : 'Tutup Rincian'}
            </button>

            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <span>Tampil:</span>
              <select
                value={itemsPerPage}
                onChange={(e) => {
                  setItemsPerPage(e.target.value === 'semua' ? 'semua' : Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="border border-slate-300 rounded-xl py-1.5 px-2 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer bg-white font-bold"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value="semua">Semua</option>
              </select>
            </div>
          </div>
        </div>

        {/* Tabel Butir Soal */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 text-xs font-bold uppercase tracking-wider">
                <th className="py-3.5 px-3 text-center w-10">
                  <input
                    type="checkbox"
                    checked={allCurrentPageSelected}
                    onChange={(e) => handleToggleSelectAll(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 cursor-pointer"
                    title="Pilih semua soal di halaman ini"
                  />
                </th>
                <th className="py-3.5 px-2.5 text-center w-12">No</th>
                <th className="py-3.5 px-3 w-36">Tipe Soal</th>
                <th className="py-3.5 px-4 min-w-[280px]">Pertanyaan / Cuplikan Soal</th>
                <th className="py-3.5 px-3 text-center whitespace-nowrap">Kunci Jawaban</th>
                <th className="py-3.5 px-3 text-center w-20">Bobot</th>
                <th className="py-3.5 px-4 text-center w-44">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-slate-500">
                    Memuat daftar butir soal...
                  </td>
                </tr>
              ) : currentItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-12 text-center text-slate-500">
                    {searchTerm || filterTipe !== 'ALL' || filterValidasi !== 'ALL' ? (
                      <p>Tidak ditemukan butir soal yang sesuai dengan filter pencarian Anda.</p>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-3">
                        <FileText size={44} className="text-slate-300" />
                        <p className="text-base font-bold text-slate-700">
                          Belum ada butir soal untuk jadwal ujian ini.
                        </p>
                        <p className="text-xs text-slate-500 max-w-md">
                          Tambahkan soal secara manual satu per satu atau import sekaligus menggunakan dokumen Word (.docx) atau template Excel.
                        </p>
                        <div className="flex flex-wrap gap-2 mt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setImportFile(null);
                              setIsModalImportOpen(true);
                            }}
                            className="px-4 py-2 bg-amber-50 text-amber-900 border border-amber-300 rounded-xl hover:bg-amber-100 transition text-xs font-bold"
                          >
                            Import Word / Excel
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/exams/${examId}/questions/create`)}
                            className="px-4 py-2 bg-indigo-900 text-white rounded-xl hover:bg-indigo-800 transition text-xs font-bold"
                          >
                            Buat Soal Pertama
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                currentItems.map((q) => {
                  const isExpanded = !!expandedRows[q.id];
                  const isChecked = selectedIds.includes(q.id);
                  const previewSnippet =
                    q.cleanText.length > 130 ? `${q.cleanText.substring(0, 130)}...` : q.cleanText;

                  return (
                    <React.Fragment key={q.id}>
                      <tr
                        className={`transition ${
                          isChecked ? 'bg-indigo-50/60' : 'hover:bg-slate-50/90'
                        }`}
                      >
                        <td className="py-3.5 px-3 text-center align-top">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleSelectOne(q.id)}
                            className="w-4 h-4 rounded text-indigo-600 cursor-pointer mt-0.5"
                          />
                        </td>

                        <td className="py-3.5 px-2.5 text-center align-top font-extrabold text-slate-700">
                          {q.nomor_urut}
                        </td>

                        <td className="py-3.5 px-3 align-top">
                          <div className="flex flex-col items-start gap-1.5">
                            {renderTipeBadge(q.tipe_normalized)}
                            {q.hasMedia && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                                <ImageIcon size={11} /> Ada Gambar
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top text-xs sm:text-sm text-slate-700">
                          {previewSnippet ? (
                            <p className="leading-relaxed text-slate-800">{previewSnippet}</p>
                          ) : q.hasMedia ? (
                            <p className="italic text-indigo-700 font-medium">
                              [Soal Berbasis Gambar — Klik tombol Rincian untuk melihat gambar soal]
                            </p>
                          ) : (
                            <p className="italic text-rose-500">[Teks soal kosong]</p>
                          )}

                          {!q.isValid && (
                            <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                              <AlertCircle size={12} />
                              <span>{q.issueMessage}</span>
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-3 text-center align-top whitespace-nowrap">
                          {q.isValid ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold ${
                                q.tipe_normalized === 'ESSAY'
                                  ? 'bg-purple-50 text-purple-800 border-purple-200'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              }`}
                            >
                              <CheckCircle2
                                size={12}
                                className={q.tipe_normalized === 'ESSAY' ? 'text-purple-600' : 'text-emerald-600'}
                              />
                              {q.kunciLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">
                              Belum Ada
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 text-center align-top">
                          <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-extrabold text-xs">
                            {q.bobot || 1}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-center align-top whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleRow(q.id)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition ${
                                isExpanded
                                  ? 'bg-indigo-900 text-white'
                                  : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-800'
                              }`}
                              title="Lihat Rincian Soal & Opsi Jawaban"
                            >
                              <span>Rincian</span>
                              {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDuplicate(q.id)}
                              className="p-1.5 border border-slate-200 text-slate-600 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200 rounded-lg transition"
                              title="Duplikat Butir Soal"
                            >
                              <Copy size={15} />
                            </button>

                            <button
                              type="button"
                              onClick={() => navigate(`/exams/${examId}/questions/${q.id}/edit`)}
                              className="p-1.5 border border-slate-200 text-blue-600 hover:bg-blue-50 hover:border-blue-200 rounded-lg transition"
                              title="Edit Butir Soal"
                            >
                              <Edit size={15} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDelete(q.id)}
                              className="p-1.5 border border-slate-200 text-rose-600 hover:bg-rose-50 hover:border-rose-200 rounded-lg transition"
                              title="Hapus Butir Soal"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* BARIS EXPANDABLE: RINCIAN LENGKAP SOAL, GAMBAR & KUNCI JAWABAN */}
                      {isExpanded && (
                        <tr className="bg-slate-50/95">
                          <td colSpan={7} className="px-6 py-4 border-b border-slate-200">
                            <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                <span className="text-xs font-extrabold text-indigo-950 uppercase tracking-wider">
                                  Pratinjau Lengkap Butir Soal No. {q.nomor_urut} ({q.tipe_normalized})
                                </span>
                                <span className="text-xs font-bold text-slate-500">
                                  Bobot Nilai: <b className="text-slate-800">{q.bobot || 1}</b>
                                </span>
                              </div>

                              {/* Gambar lampiran soal jika ada */}
                              {q.gambar_soal && (
                                <div>
                                  <img
                                    src={getImageUrl(q.gambar_soal)}
                                    alt={`Gambar Soal ${q.nomor_urut}`}
                                    className="max-h-48 rounded-lg border border-slate-200 object-contain"
                                  />
                                </div>
                              )}

                              {/* Teks Soal Full HTML */}
                              <div
                                className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-normal break-words [&_img]:max-h-56 [&_img]:rounded-lg [&_img]:my-2 [&_*]:whitespace-normal [&_*]:break-words"
                                dangerouslySetInnerHTML={{
                                  __html: q.safeHtml || '<i class="text-slate-400">Tidak ada teks soal</i>'
                                }}
                              />

                              {/* Daftar Opsi untuk PG & BS */}
                              {(q.tipe_normalized === 'PG' || q.tipe_normalized === 'BS') &&
                                Array.isArray(q.options) && (
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
                                    {q.options.map((opt, optIdx) => {
                                      const huruf = String.fromCharCode(65 + optIdx);
                                      const isBenar =
                                        opt.is_correct === 1 ||
                                        opt.is_correct === true ||
                                        String(opt.is_correct) === '1';

                                      return (
                                        <div
                                          key={opt.id || optIdx}
                                          className={`p-2.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                                            isBenar
                                              ? 'bg-emerald-50/90 border-emerald-400 text-emerald-950 font-semibold'
                                              : 'bg-slate-50/60 border-slate-200 text-slate-700'
                                          }`}
                                        >
                                          <div className="flex items-start gap-2 min-w-0">
                                            <span
                                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                                isBenar
                                                  ? 'bg-emerald-600 text-white'
                                                  : 'bg-white border border-slate-300 text-slate-600'
                                              }`}
                                            >
                                              {huruf}
                                            </span>
                                            <div className="min-w-0">
                                              <p className="whitespace-normal break-words">
                                                {String(opt.teks_opsi || '-').replace(/\u00A0/g, ' ')}
                                              </p>
                                              {opt.gambar_opsi && (
                                                <img
                                                  src={getImageUrl(opt.gambar_opsi)}
                                                  alt={`Opsi ${huruf}`}
                                                  className="mt-1.5 max-h-24 rounded border border-slate-200 object-contain"
                                                />
                                              )}
                                            </div>
                                          </div>

                                          {isBenar && (
                                            <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                                              Kunci Benar
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                              {/* Pasangan Jawaban untuk MJ */}
                              {q.tipe_normalized === 'MJ' && Array.isArray(q.matchings) && (
                                <div className="space-y-1.5 pt-2">
                                  {q.matchings.map((m, mIdx) => (
                                    <div
                                      key={m.id || mIdx}
                                      className="grid grid-cols-11 gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs"
                                    >
                                      <div className="col-span-5 font-semibold text-slate-800 flex items-center gap-2 min-w-0">
                                        {m.gambar_kiri && (
                                          <img
                                            src={getImageUrl(m.gambar_kiri)}
                                            alt="Kiri"
                                            className="h-10 w-10 object-cover rounded border shrink-0"
                                          />
                                        )}
                                        <span className="whitespace-normal break-words">{m.kunci_kiri || '-'}</span>
                                      </div>
                                      <div className="col-span-1 flex justify-center text-indigo-500">
                                        <Link2 size={15} />
                                      </div>
                                      <div className="col-span-5 font-semibold text-emerald-800 flex items-center gap-2 min-w-0">
                                        {m.gambar_kanan && (
                                          <img
                                            src={getImageUrl(m.gambar_kanan)}
                                            alt="Kanan"
                                            className="h-10 w-10 object-cover rounded border shrink-0"
                                          />
                                        )}
                                        <span className="whitespace-normal break-words">{m.kunci_kanan || '-'}</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Pedoman Koreksi & Kunci Jawaban untuk ESSAY */}
                              {q.tipe_normalized === 'ESSAY' && (
                                <div className="mt-2 p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 space-y-2 text-xs">
                                  <div className="font-bold text-purple-950 flex items-center gap-1.5">
                                    <CheckCircle2 size={14} className="text-purple-700" />
                                    <span>Pedoman Koreksi &amp; Kunci Jawaban Essay</span>
                                  </div>

                                  {(q.essay?.kunci_jawaban || q.kunci_jawaban) && (
                                    <div>
                                      <span className="font-bold text-slate-700">Kunci Referensi: </span>
                                      <span className="text-slate-800 whitespace-pre-line">
                                        {q.essay?.kunci_jawaban || q.kunci_jawaban}
                                      </span>
                                    </div>
                                  )}

                                  {(q.essay?.kata_kunci || q.kata_kunci) && (
                                    <div>
                                      <span className="font-bold text-slate-700">Kata Kunci: </span>
                                      <span className="inline-block px-2 py-0.5 bg-white border border-purple-200 rounded text-purple-900 font-medium">
                                        {q.essay?.kata_kunci || q.kata_kunci}
                                      </span>
                                    </div>
                                  )}

                                  {(q.essay?.rubrik_penilaian || q.rubrik_penilaian) && (
                                    <div>
                                      <span className="font-bold text-slate-700">Rubrik Penskoran: </span>
                                      <span className="text-slate-700">
                                        {q.essay?.rubrik_penilaian || q.rubrik_penilaian}
                                      </span>
                                    </div>
                                  )}

                                  {q.essay?.gambar_kunci && (
                                    <div className="pt-1">
                                      <img
                                        src={getImageUrl(q.essay.gambar_kunci)}
                                        alt="Gambar Kunci Essay"
                                        className="max-h-36 rounded-lg border border-purple-200 bg-white p-1"
                                      />
                                    </div>
                                  )}
                                </div>
                              )}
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

        {/* Footer Paginasi */}
        {!isAll && totalPages > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center text-xs gap-3 bg-white">
            <div className="text-slate-500">
              Menampilkan{' '}
              <span className="font-bold text-slate-800">
                {totalItems === 0 ? 0 : indexOfFirstItem + 1}
              </span>{' '}
              -{' '}
              <span className="font-bold text-slate-800">
                {Math.min(indexOfLastItem, totalItems)}
              </span>{' '}
              dari <span className="font-bold text-slate-800">{totalItems}</span> butir soal
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((prev) => prev - 1)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <ChevronLeft size={16} />
              </button>

              <div className="flex items-center gap-1 mx-1">
                {getPageNumbers().map((num, idx) =>
                  num === '...' ? (
                    <span key={`ellipsis-${idx}`} className="px-1.5 text-slate-400">
                      ...
                    </span>
                  ) : (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setCurrentPage(num)}
                      className={`w-8 h-8 flex items-center justify-center rounded-lg text-xs font-bold transition ${
                        currentPage === num
                          ? 'bg-indigo-900 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {num}
                    </button>
                  )
                )}
              </div>

              <button
                type="button"
                disabled={currentPage === totalPages || totalPages === 0}
                onClick={() => setCurrentPage((prev) => prev + 1)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ====================================================================
          MODAL 1: IMPORT BANK SOAL (WORD .DOCX & EXCEL .XLSX)
      ==================================================================== */}
      {isModalImportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => setIsModalImportOpen(false)}
        >
          <div
            className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-950 to-indigo-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                {importType === 'word' ? (
                  <FileText size={20} className="text-amber-300" />
                ) : (
                  <FileSpreadsheet size={20} className="text-amber-300" />
                )}
                <h3 className="text-base font-bold">
                  Import Bank Soal ({importType === 'word' ? 'Dokumen Word' : 'Excel'})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalImportOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X size={16} />
              </button>
            </div>

            {/* Switcher Format Word (.docx) / Excel (.xlsx) */}
            <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setImportType('word');
                  setImportFile(null);
                }}
                className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition ${
                  importType === 'word'
                    ? 'border-indigo-700 text-indigo-900 bg-white'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <FileText size={15} />
                <span>Dokumen Word (.docx)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportType('excel');
                  setImportFile(null);
                }}
                className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition ${
                  importType === 'excel'
                    ? 'border-emerald-600 text-emerald-800 bg-white'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <FileSpreadsheet size={15} />
                <span>Spreadsheet Excel (.xlsx)</span>
              </button>
            </div>

            <form onSubmit={handleImportSubmit} className="p-6 space-y-5">
              {importType === 'word' ? (
                <>
                  <div className="bg-indigo-50/70 border border-indigo-200 p-4 rounded-xl flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-indigo-950">
                        Gunakan Template Tabel Word Resmi
                      </p>
                      <p className="text-[11px] text-indigo-700 mt-0.5">
                        Mendukung PG, BS, Menjodohkan, Essay &amp; ekstraksi gambar langsung dari Word.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadTemplateWord}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white text-indigo-700 text-xs font-bold rounded-xl border border-indigo-200 shadow-xs hover:bg-indigo-900 hover:text-white transition whitespace-nowrap shrink-0"
                    >
                      <Download size={14} /> Template .docx
                    </button>
                  </div>

                  <div className="p-6 border-2 border-dashed border-indigo-200 rounded-2xl bg-slate-50/70 flex flex-col items-center justify-center text-center">
                    <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center shadow-xs border border-slate-200 mb-3">
                      <Upload size={26} className="text-indigo-700" />
                    </div>
                    <p className="text-sm font-bold text-slate-800 mb-1">
                      Pilih Dokumen Microsoft Word (.docx)
                    </p>
                    <p className="text-xs text-slate-500 mb-4">
                      Gambar di dalam tabel soal atau opsi akan otomatis diekstrak ke server (Maks. 15 MB).
                    </p>
                    <input
                      key="input-word"
                      type="file"
                      accept=".docx"
                      onChange={(e) => setImportFile(e.target.files[0])}
                      className="text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-900 file:text-white hover:file:bg-indigo-800 cursor-pointer text-slate-600 w-full max-w-xs"
                      required
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="bg-indigo-50/70 border border-indigo-200 p-4 rounded-xl flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-indigo-950">
                        Gunakan Format Template Excel Resmi
                      </p>
                      <p className="text-[11px] text-indigo-700 mt-0.5">
                        Mendukung Pilihan Ganda (Opsi A–E), Benar/Salah, Menjodohkan, dan Essay.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadTemplateSoal(examInfo?.nama_mapel || 'Mapel_Ujian')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white text-indigo-700 text-xs font-bold rounded-xl border border-indigo-200 shadow-xs hover:bg-indigo-900 hover:text-white transition whitespace-nowrap shrink-0"
                    >
                      <Download size={14} /> Template .xlsx
                    </button>
                  </div>

                  <div className="p-6 border-2 border-dashed border-indigo-200 rounded-2xl bg-slate-50/70 flex flex-col items-center justify-center text-center">
                    <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center shadow-xs border border-slate-200 mb-3">
                      <Upload size={26} className="text-indigo-700" />
                    </div>
                    <p className="text-sm font-bold text-slate-800 mb-1">
                      Pilih Berkas Excel (.xlsx atau .xls)
                    </p>
                    <p className="text-xs text-slate-500 mb-4">
                      Pastikan kolom Tipe Soal, Teks Soal, dan Kunci Jawaban terisi sesuai format.
                    </p>
                    <input
                      key="input-excel"
                      type="file"
                      accept=".xlsx, .xls"
                      onChange={(e) => setImportFile(e.target.files[0])}
                      className="text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-900 file:text-white hover:file:bg-indigo-800 cursor-pointer text-slate-600 w-full max-w-xs"
                      required
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalImportOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isImporting}
                  className="px-5 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm transition"
                >
                  {isImporting ? 'Mengimpor...' : 'Mulai Import Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: PENGATURAN BOBOT NILAI MASSAL
      ==================================================================== */}
      {isBobotModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => setIsBobotModalOpen(false)}
        >
          <div
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-950 to-indigo-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <Scale size={20} className="text-amber-300" />
                <h3 className="text-base font-bold">Atur Bobot Nilai Massal</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBobotModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveBulkBobot} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Target Butir Soal
                </label>
                <select
                  value={bobotTarget}
                  onChange={(e) => setBobotTarget(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="ALL">Seluruh Butir Soal ({questions.length} Soal)</option>
                  {selectedIds.length > 0 && (
                    <option value="SELECTED">Hanya Soal Terpilih ({selectedIds.length} Soal)</option>
                  )}
                </select>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">
                  Metode Pembagian Bobot
                </label>

                <label
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                    bobotMode === 'distribute_100'
                      ? 'bg-indigo-50 border-indigo-400'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="bobotMode"
                    checked={bobotMode === 'distribute_100'}
                    onChange={() => setBobotMode('distribute_100')}
                    className="mt-0.5 text-indigo-600"
                  />
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Bagi Rata ke Total 100 (Direkomendasikan)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Otomatis menghitung bobot per soal agar jumlah skor maksimal = 100.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                    bobotMode === 'fixed_value'
                      ? 'bg-indigo-50 border-indigo-400'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="bobotMode"
                    checked={bobotMode === 'fixed_value'}
                    onChange={() => setBobotMode('fixed_value')}
                    className="mt-0.5 text-indigo-600"
                  />
                  <div className="flex-1">
                    <p className="text-xs font-bold text-slate-900">
                      Tetapkan Nilai Bobot Sama
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 mb-2">
                      Berikan nilai bobot yang sama persis untuk setiap soal target.
                    </p>
                    {bobotMode === 'fixed_value' && (
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        value={fixedBobotValue}
                        onChange={(e) => setFixedBobotValue(e.target.value)}
                        className="w-28 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-bold bg-white"
                      />
                    )}
                  </div>
                </label>
              </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBobotModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingBobot}
                  className="px-5 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm"
                >
                  {isSavingBobot ? 'Menyimpan...' : 'Terapkan Bobot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: PRINT PREVIEW NASKAH SOAL & KUNCI JAWABAN (PORTAL)
      ==================================================================== */}
      {showPrintPreview &&
        createPortal(
          <div className="banksoal-print-portal fixed inset-0 z-[9999] bg-slate-900/80 backdrop-blur-xs flex flex-col">
            <style>{`
              .banksoal-print-sheet,
              .banksoal-print-sheet * {
                box-sizing: border-box;
              }
              .banksoal-print-html,
              .banksoal-print-html * {
                white-space: normal !important;
                word-wrap: break-word !important;
                overflow-wrap: break-word !important;
                word-break: normal !important;
                max-width: 100% !important;
              }
              .banksoal-print-html p,
              .banksoal-print-html div,
              .banksoal-print-html span {
                display: inline !important;
              }
              .banksoal-print-html p + p {
                display: block !important;
                margin-top: 4px;
              }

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
                .banksoal-print-portal {
                  position: static !important;
                  inset: auto !important;
                  display: block !important;
                  background: #ffffff !important;
                  height: auto !important;
                  overflow: visible !important;
                }
                .banksoal-print-scroll {
                  display: block !important;
                  padding: 0 !important;
                  overflow: visible !important;
                }
                .banksoal-print-sheet {
                  width: 100% !important;
                  max-width: none !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  box-shadow: none !important;
                  border: none !important;
                }
                .soal-print-item {
                  break-inside: avoid;
                  page-break-inside: avoid;
                }
                @page {
                  size: A4 portrait;
                  margin: 12mm;
                }
              }
            `}</style>

            {/* Toolbar Print Preview */}
            <div className="bg-slate-900 text-white px-4 sm:px-6 py-3 flex flex-wrap justify-between items-center gap-3 border-b border-slate-700 print:hidden shrink-0">
              <div className="flex items-center gap-3">
                <Printer size={18} className="text-indigo-400" />
                <div>
                  <p className="text-sm font-bold">Pratinjau Cetak Naskah Soal Ujian</p>
                  <p className="text-[11px] text-slate-400">
                    Format A4 Portrait • {enrichedQuestions.length} Butir Soal
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPrintAnswerKey((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition ${
                    showPrintAnswerKey
                      ? 'bg-emerald-950/80 border-emerald-600 text-emerald-300'
                      : 'bg-slate-800 border-slate-600 text-slate-300'
                  }`}
                >
                  {showPrintAnswerKey ? <Eye size={14} /> : <EyeOff size={14} />}
                  <span>{showPrintAnswerKey ? 'Kunci Jawaban: Tampil' : 'Kunci Jawaban: Sembunyi'}</span>
                </button>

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

            {/* Kertas A4 Preview */}
            <div className="banksoal-print-scroll flex-1 overflow-auto p-4 sm:p-8 flex justify-center">
              <div className="banksoal-print-sheet bg-white text-slate-900 shadow-2xl border border-slate-300 p-6 sm:p-8 w-full max-w-[210mm] h-fit">
                {/* Kop Sekolah */}
                <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-3 mb-4">
                  {logoUrl && (
                    <img
                      src={logoUrl}
                      alt="Logo Sekolah"
                      className="w-14 h-14 object-contain shrink-0"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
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
                      NASKAH SOAL {examInfo?.nama_ujian || displayJenisUjian}
                    </p>
                  </div>
                </div>

                {/* Metadata Naskah */}
                <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-[11px] mb-4 bg-slate-50 p-2.5 rounded-lg border border-slate-300">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Mata Pelajaran:</span>
                    <span className="font-bold text-right">{examInfo?.nama_mapel || '-'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Tahun Pelajaran:</span>
                    <span className="font-bold text-right">{displayYear}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Kelas Peserta:</span>
                    <span className="font-bold text-right">{examInfo?.nama_kelas || '-'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Jumlah Soal / Durasi:</span>
                    <span className="font-bold text-right">
                      {enrichedQuestions.length} Soal ({examInfo?.durasi || 90} Menit)
                    </span>
                  </div>
                </div>

                {/* Daftar Soal */}
                <div className="space-y-4 text-xs text-slate-900">
                  {enrichedQuestions.map((q) => (
                    <div key={q.id} className="soal-print-item border-b border-slate-200 pb-3 w-full">
                      <div className="flex items-start gap-2.5 w-full">
                        <span className="font-bold shrink-0 w-6">{q.nomor_urut}.</span>
                        <div className="flex-1 min-w-0 max-w-full">
                          {q.gambar_soal && (
                            <img
                              src={getImageUrl(q.gambar_soal)}
                              alt={`Soal ${q.nomor_urut}`}
                              className="max-h-40 mb-2 rounded border border-slate-200 object-contain"
                            />
                          )}
                          <div
                            className="banksoal-print-html leading-relaxed whitespace-normal break-words [&_img]:max-h-44 [&_img]:my-1.5"
                            dangerouslySetInnerHTML={{ __html: q.safeHtml || '-' }}
                          />

                          {(q.tipe_normalized === 'PG' || q.tipe_normalized === 'BS') &&
                            Array.isArray(q.options) && (
                              <div className="mt-2 space-y-1 pl-1 w-full">
                                {q.options.map((opt, oIdx) => {
                                  const huruf = String.fromCharCode(65 + oIdx);
                                  const isBenar =
                                    opt.is_correct === 1 ||
                                    opt.is_correct === true ||
                                    String(opt.is_correct) === '1';

                                  return (
                                    <div
                                      key={opt.id || oIdx}
                                      className={`flex items-start gap-2 w-full ${
                                        showPrintAnswerKey && isBenar
                                          ? 'font-bold text-emerald-800'
                                          : 'text-slate-800'
                                      }`}
                                    >
                                      <span className="shrink-0">{huruf}.</span>
                                      <div className="flex-1 min-w-0 whitespace-normal break-words">
                                        <span>{String(opt.teks_opsi || '-').replace(/\u00A0/g, ' ')}</span>
                                        {showPrintAnswerKey && isBenar && (
                                          <span className="ml-2 text-[10px] px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded font-bold inline-block">
                                            [KUNCI]
                                          </span>
                                        )}
                                        {opt.gambar_opsi && (
                                          <img
                                            src={getImageUrl(opt.gambar_opsi)}
                                            alt={`Opsi ${huruf}`}
                                            className="mt-1 max-h-20 object-contain block"
                                          />
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                          {q.tipe_normalized === 'MJ' && Array.isArray(q.matchings) && (
                            <div className="mt-2 border border-slate-300 rounded overflow-hidden w-full">
                              <table className="w-full table-fixed border-collapse text-[11px]">
                                <thead>
                                  <tr className="bg-slate-100 border-b border-slate-300 font-bold">
                                    <th className="py-1 px-2 text-left border-r border-slate-300 w-1/2">
                                      Premis / Pernyataan Kiri
                                    </th>
                                    <th className="py-1 px-2 text-left w-1/2">
                                      Pasangan / Jawaban Kanan
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {q.matchings.map((m, mIdx) => (
                                    <tr key={m.id || mIdx} className="border-b border-slate-200 last:border-b-0">
                                      <td className="py-1 px-2 border-r border-slate-300 whitespace-normal break-words">
                                        {m.kunci_kiri || '-'}
                                      </td>
                                      <td className="py-1 px-2 font-semibold whitespace-normal break-words">
                                        {showPrintAnswerKey ? m.kunci_kanan || '-' : '....................'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {q.tipe_normalized === 'ESSAY' && (
                            <div className="mt-2 w-full">
                              {showPrintAnswerKey ? (
                                <div className="p-2 rounded bg-purple-50 border border-purple-200 text-[11px] text-purple-950 space-y-1">
                                  <div>
                                    <b>[KUNCI REFERENSI]:</b>{' '}
                                    {q.essay?.kunci_jawaban || q.kunci_jawaban || '-'}
                                  </div>
                                  {(q.essay?.rubrik_penilaian || q.rubrik_penilaian) && (
                                    <div>
                                      <b>Rubrik:</b> {q.essay?.rubrik_penilaian || q.rubrik_penilaian}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="mt-2 space-y-3 pt-1">
                                  <div className="border-b border-dotted border-slate-400 h-4" />
                                  <div className="border-b border-dotted border-slate-400 h-4" />
                                  <div className="border-b border-dotted border-slate-400 h-4" />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Tanda Tangan Pengesahan */}
                <div className="grid grid-cols-2 gap-8 mt-8 text-[11px] text-slate-800 soal-print-item">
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
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default BankSoalList;