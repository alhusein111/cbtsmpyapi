import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../../api/axiosConfig';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import XLSX from 'xlsx-js-style';
import Swal from 'sweetalert2';
import {
  ArrowLeft, Printer, Search, RotateCcw,
  Eye, Award, Users, CheckCircle, XCircle,
  Trophy, BarChart2, Calendar, ClipboardCheck,
  FileSpreadsheet, X, Edit3, Clock, AlertCircle
} from 'lucide-react';
import { notifySuccess, notifyWarning, notifyError } from '../../utils/alertHelper';

// Normalisasi kategori ujian agar konsisten dengan DaftarHasilUjian & AnalisisSoal
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return '-';
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return raw;
};

const HasilKelas = () => {
  const { exam_id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth() || {};
  const { settings: globalSettings } = useSettings() || {};

  const isAdmin = user?.role === 'admin';

  // State Data Utama
  const [data, setData] = useState(null);
  const [essayMeta, setEssayMeta] = useState({
    jumlah_soal_essay: 0,
    by_student_exam_id: {}
  });
  const [schoolSettings, setSchoolSettings] = useState({});
  const [activeSettings, setActiveSettings] = useState({
    tahun_ajaran: localStorage.getItem('activeYearText') || 'Memuat...',
    tipe_ujian: 'Memuat...'
  });
  const [loading, setLoading] = useState(true);

  // State Filter & Pencarian
  const [searchTerm, setSearchTerm] = useState('');
  const [filterKelas, setFilterKelas] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');

  // State Print Preview Modal
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Helper Format Angka 2 Desimal (tanpa .00 jika bulat)
  const formatAngka = (val) => {
    const num = Number(val);
    if (Number.isNaN(num)) return '0';
    return Number.isInteger(num) ? String(num) : num.toFixed(2);
  };

  // Helper Resolusi Logo Sekolah (Selaras dengan path /uploads/logos/ di AnalisisSoal.jsx)
  const resolveLogoUrl = (logoPath) => {
    if (!logoPath) return '';
    const cleanPath = String(logoPath).trim();
    if (
      cleanPath.startsWith('http://') ||
      cleanPath.startsWith('https://') ||
      cleanPath.startsWith('data:')
    ) {
      return cleanPath;
    }

    const baseUrl = (import.meta.env.VITE_API_URL || api.defaults?.baseURL || '').replace(/\/$/, '');

    if (cleanPath.startsWith('/uploads/')) {
      return `${baseUrl}${cleanPath}`;
    }
    if (cleanPath.startsWith('uploads/')) {
      return `${baseUrl}/${cleanPath}`;
    }
    if (cleanPath.startsWith('/')) {
      return `${baseUrl}/uploads/logos${cleanPath}`;
    }
    return `${baseUrl}/uploads/logos/${cleanPath}`;
  };

  // Fetch Data Hasil Ujian, Status Koreksi Esai, Pengaturan Sekolah & Periode Aktif
  const fetchDetailHasil = async () => {
    try {
      setLoading(true);
      const [hasilRes, koreksiRes, schoolRes, activeRes] = await Promise.all([
        api.get(`/api/admin/hasil/kelas/${exam_id}`),
        api.get(`/api/admin/hasil/koreksi-essay/${exam_id}`).catch(() => ({ data: {} })),
        api.get('/api/settings').catch(() => ({ data: {} })),
        api.get('/api/settings/aktif').catch(() => ({ data: {} }))
      ]);

      if (hasilRes.data?.success) {
        setData(hasilRes.data.data);
      }

      // Sinkronkan metadata soal esai & status koreksi per siswa
      const kPayload = koreksiRes.data?.data || {};
      const soalEssayArr = Array.isArray(kPayload.soal_essay) ? kPayload.soal_essay : [];
      const siswaEssayArr = Array.isArray(kPayload.siswa) ? kPayload.siswa : [];
      const byStudentMap = {};

      siswaEssayArr.forEach((st) => {
        byStudentMap[Number(st.student_exam_id)] = {
          essay_belum_dikoreksi: Number(st.essay_belum_dikoreksi || 0),
          is_fully_graded: Boolean(st.is_fully_graded)
        };
      });

      const fallbackEssayCount = Number(
        hasilRes.data?.data?.statistik?.jumlah_soal_essay ?? soalEssayArr.length ?? 0
      );

      setEssayMeta({
        jumlah_soal_essay: soalEssayArr.length > 0 ? soalEssayArr.length : fallbackEssayCount,
        by_student_exam_id: byStudentMap
      });

      const sData = schoolRes.data?.data || schoolRes.data || {};
      setSchoolSettings(sData);

      const aData = activeRes.data?.data || {};
      const ujianData = hasilRes.data?.data?.ujian || {};

      const formattedTA =
        aData.tahun_pelajaran && aData.semester
          ? `${aData.tahun_pelajaran} (Semester ${aData.semester})`
          : aData.tahun_ajaran ||
            ujianData.tahun_ajaran ||
            localStorage.getItem('activeYearText') ||
            '-';

      const rawTipe =
        aData.tipe_ujian ||
        aData.kode_ujian ||
        ujianData.tipe_ujian ||
        '';

      setActiveSettings({
        tahun_ajaran: formattedTA,
        tipe_ujian: normalizeBaseExamType(rawTipe)
      });
    } catch (error) {
      console.error('Error fetch hasil kelas:', error);
      notifyError('Gagal memuat detail hasil ujian kelas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetailHasil();
  }, [exam_id]);

  // Gabungkan data siswa dengan status koreksi esai
  const enrichedSiswaList = useMemo(() => {
    if (!data?.siswa) return [];
    return data.siswa.map((s) => {
      const meta = essayMeta.by_student_exam_id[Number(s.student_exam_id)];
      const pendingCount =
        s.essay_belum_dikoreksi !== undefined
          ? Number(s.essay_belum_dikoreksi)
          : meta
            ? meta.essay_belum_dikoreksi
            : 0;
      const isEssayGraded =
        essayMeta.jumlah_soal_essay === 0
          ? true
          : s.is_fully_graded !== undefined
            ? Boolean(s.is_fully_graded)
            : pendingCount === 0;

      return {
        ...s,
        essay_belum_dikoreksi: pendingCount,
        is_essay_graded: isEssayGraded
      };
    });
  }, [data, essayMeta]);

  // Ringkasan koreksi esai pada ujian ini
  const essaySummary = useMemo(() => {
    const jumlahSoalEssay = essayMeta.jumlah_soal_essay;
    const siswaBelumDikoreksi = enrichedSiswaList.filter(
      (s) => s.essay_belum_dikoreksi > 0
    ).length;
    const totalButirBelumDikoreksi = enrichedSiswaList.reduce(
      (acc, s) => acc + Number(s.essay_belum_dikoreksi || 0),
      0
    );

    return {
      hasEssay: jumlahSoalEssay > 0,
      jumlahSoalEssay,
      siswaBelumDikoreksi,
      totalButirBelumDikoreksi
    };
  }, [enrichedSiswaList, essayMeta.jumlah_soal_essay]);

  // Daftar Kelas Unik dari Peserta yang Selesai
  const uniqueKelas = useMemo(() => {
    if (enrichedSiswaList.length === 0) return [];
    const list = [...new Set(enrichedSiswaList.map((s) => s.kelas).filter(Boolean))];
    return list.sort((a, b) => String(a).localeCompare(String(b), 'id', { numeric: true }));
  }, [enrichedSiswaList]);

  // Filter Data Siswa
  const filteredSiswa = useMemo(() => {
    return enrichedSiswaList.filter((s) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        (s.nama && s.nama.toLowerCase().includes(q)) ||
        (s.nis && s.nis.toLowerCase().includes(q)) ||
        (s.kelas && s.kelas.toLowerCase().includes(q));
      const matchKelas = filterKelas === 'ALL' || s.kelas === filterKelas;

      let matchStatus = true;
      if (filterStatus === 'PENDING_ESSAY') {
        matchStatus = s.essay_belum_dikoreksi > 0;
      } else if (filterStatus !== 'ALL') {
        matchStatus =
          String(s.status || '').toLowerCase() === String(filterStatus).toLowerCase();
      }

      return matchSearch && matchKelas && matchStatus;
    });
  }, [enrichedSiswaList, searchTerm, filterKelas, filterStatus]);

  // Statistik Dinamis (Mengikuti filter kelas jika dipilih)
  const displayedStats = useMemo(() => {
    if (!data?.statistik) return {};
    if (filterKelas === 'ALL' && filterStatus === 'ALL' && !searchTerm) {
      return data.statistik;
    }

    const kkm = Number(data.statistik.kkm_digunakan) || 75;
    const list = filteredSiswa;
    if (list.length === 0) {
      return {
        rata_rata: 0,
        tertinggi: 0,
        terendah: 0,
        lulus: 0,
        remedial: 0,
        total_selesai: 0,
        kkm_digunakan: kkm
      };
    }

    const scores = list.map((s) => Number(s.nilai_akhir || 0));
    const total = scores.reduce((acc, v) => acc + v, 0);
    const lulus = list.filter((s) => Number(s.nilai_akhir || 0) >= kkm).length;

    return {
      rata_rata: Number((total / list.length).toFixed(2)),
      tertinggi: Math.max(...scores),
      terendah: Math.min(...scores),
      lulus,
      remedial: list.length - lulus,
      total_selesai: list.length,
      kkm_digunakan: kkm
    };
  }, [data, filteredSiswa, filterKelas, filterStatus, searchTerm]);

  // Fungsi Reset Ujian Siswa (Khusus Admin)
  const handleResetUjian = async (studentExamId, namaSiswa) => {
    const confirm = await Swal.fire({
      title: 'Reset Ujian Siswa?',
      html: `Anda yakin ingin mereset hasil ujian milik <b>${namaSiswa}</b>?<br/><span class="text-xs text-rose-600">Seluruh jawaban & nilai siswa ini akan terhapus permanen dan siswa harus mengerjakan ulang.</span>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Reset Ujian!',
      cancelButtonText: 'Batal'
    });

    if (confirm.isConfirmed) {
      try {
        const res = await api.delete(`/api/admin/hasil/kelas/reset/${studentExamId}`);
        if (res.data?.success) {
          notifySuccess(res.data.message || `Ujian milik ${namaSiswa} berhasil di-reset.`);
          fetchDetailHasil();
        }
      } catch (err) {
        notifyError(err.response?.data?.message || 'Gagal mereset ujian siswa.');
      }
    }
  };

  // Fungsi Export Excel dengan Styling (xlsx-js-style)
  const handleExportExcel = () => {
    if (!data || filteredSiswa.length === 0) {
      return notifyWarning('Tidak ada data hasil siswa untuk diekspor!');
    }

    const ujian = data.ujian || {};
    const stats = displayedStats;
    const kelasLabel = filterKelas === 'ALL' ? 'Semua Kelas' : filterKelas;
    const judulUjian = ujian.judul || `Ujian ${stats.mapel || 'CBT'}`;

    const styles = {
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

    const wsData = [
      [{ v: `DAFTAR NILAI HASIL UJIAN - ${(ujian.mapel || stats.mapel || judulUjian).toUpperCase()}`, s: styles.title }],
      [{ v: `Tahun Ajaran: ${activeSettings.tahun_ajaran} | Jenis Ujian: ${activeSettings.tipe_ujian} | Kelas: ${kelasLabel} | KKM: ${stats.kkm_digunakan}`, s: styles.subtitle }],
      [{ v: `Guru Pengampu: ${ujian.guru || '-'} | Rata-rata: ${formatAngka(stats.rata_rata)} | Lulus: ${stats.lulus} | Remedial: ${stats.remedial}`, s: styles.subtitle }],
      [],
      [
        { v: 'Peringkat', s: styles.header },
        { v: 'NIS', s: styles.header },
        { v: 'Nama Lengkap Siswa', s: styles.header },
        { v: 'Kelas', s: styles.header },
        { v: 'Durasi', s: styles.header },
        { v: 'Benar', s: styles.header },
        { v: 'Salah', s: styles.header },
        { v: 'Nilai Akhir', s: styles.header },
        { v: 'Status KKM', s: styles.header }
      ]
    ];

    filteredSiswa.forEach((s) => {
      const hasPending = s.essay_belum_dikoreksi > 0;
      const isLulus = String(s.status || '').toLowerCase() === 'lulus';
      const statusText = hasPending
        ? 'MENUNGGU KOREKSI'
        : isLulus
          ? 'LULUS'
          : 'REMEDIAL';

      const statusStyle = {
        ...styles.cellCenter,
        font: {
          name: 'Arial',
          sz: 10,
          bold: true,
          color: { rgb: hasPending ? 'B45309' : isLulus ? '047857' : 'BE123C' }
        },
        fill: {
          fgColor: { rgb: hasPending ? 'FFFBEB' : isLulus ? 'ECFDF5' : 'FFF1F2' }
        }
      };

      wsData.push([
        { v: s.rank, s: styles.cellCenter },
        { v: s.nis || '-', s: styles.cellCenter },
        { v: s.nama, s: styles.cellLeft },
        { v: s.kelas || '-', s: styles.cellCenter },
        { v: s.durasi_pengerjaan || '-', s: styles.cellCenter },
        { v: Number(s.jumlah_benar || 0), s: styles.cellCenter },
        { v: Number(s.jumlah_salah || 0), s: styles.cellCenter },
        { v: Number(s.nilai_akhir || 0), s: { ...styles.cellCenter, font: { name: 'Arial', sz: 10, bold: true } } },
        { v: statusText, s: statusStyle }
      ]);
    });

    const worksheet = XLSX.utils.aoa_to_sheet(wsData);
    worksheet['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 8 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: 8 } }
    ];
    worksheet['!cols'] = [
      { wch: 11 },
      { wch: 16 },
      { wch: 32 },
      { wch: 13 },
      { wch: 12 },
      { wch: 9 },
      { wch: 9 },
      { wch: 13 },
      { wch: 20 }
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Hasil Nilai Kelas');

    const safeTitle = (ujian.mapel || stats.mapel || judulUjian).replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, '_');
    const safeKelas = kelasLabel.replace(/\s+/g, '_');
    XLSX.writeFile(workbook, `Hasil_Nilai_${safeTitle}_${safeKelas}.xlsx`);
    notifySuccess('Laporan nilai berhasil diekspor ke Excel!');
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] bg-slate-50">
        <div className="w-10 h-10 border-4 border-indigo-200 border-t-indigo-800 rounded-full animate-spin mb-3"></div>
        <p className="text-slate-500 text-sm font-medium">Memuat rekap nilai kelas...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 text-center bg-slate-50 min-h-screen flex flex-col items-center justify-center">
        <p className="text-slate-600 font-semibold">Data hasil ujian tidak ditemukan.</p>
        <button
          type="button"
          onClick={() => navigate('/hasil/ujian')}
          className="mt-4 px-4 py-2 bg-indigo-900 text-white rounded-lg text-xs font-bold"
        >
          Kembali ke Daftar Ujian
        </button>
      </div>
    );
  }

  const ujian = data.ujian || {
    mapel: data.statistik?.mapel || 'Mata Pelajaran',
    judul: `Ujian ${data.statistik?.mapel || 'CBT'}`,
    guru: 'Admin'
  };
  const kkmAktif = Number(displayedStats.kkm_digunakan) || 75;
  const topThree = filteredSiswa.slice(0, 3);

  // Gabungkan pengaturan sekolah dari API & SettingsContext agar logo & identitas selalu terbaca
  const mergedSchool = { ...(globalSettings || {}), ...(schoolSettings || {}) };
  const logoUrl = resolveLogoUrl(mergedSchool.logo_sekolah || mergedSchool.logo);

  const tanggalCetak = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen font-sans text-slate-800">
      {/* ====================================================================
          HEADER NAVIGASI & KARTU PERIODE AKTIF (SELARAS DENGAN DAFTARHASILUJIAN)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/hasil/ujian')}
            className="mt-0.5 p-2 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl text-slate-600 transition shadow-sm shrink-0"
            title="Kembali ke Daftar Ujian"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-800 font-bold text-xs rounded-md">
                {ujian.mapel || 'Mata Pelajaran'}
              </span>
              <span className="px-2.5 py-0.5 bg-slate-200/80 text-slate-700 font-bold text-xs rounded-md">
                KKM: {kkmAktif}
              </span>
              {essaySummary.hasEssay && (
                <span className="px-2.5 py-0.5 bg-amber-100 text-amber-800 font-bold text-xs rounded-md">
                  {essaySummary.jumlahSoalEssay} Butir Esai
                </span>
              )}
              <span className="text-xs text-slate-500 font-medium">
                • Pengampu: <strong className="text-slate-700">{ujian.guru || 'Admin'}</strong>
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
              Hasil Ujian: {ujian.judul}
            </h1>
          </div>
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
          BARIS AKSI: KOREKSI ESAI, ANALISIS SOAL, EXPORT EXCEL & CETAK PDF
      ==================================================================== */}
      <div className="flex flex-wrap items-center justify-end gap-2.5 mb-5">
        {essaySummary.hasEssay && (
          <button
            type="button"
            onClick={() => navigate(`/hasil/koreksi-essay/${exam_id}`)}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl font-bold text-xs transition shadow-sm whitespace-nowrap ${
              essaySummary.siswaBelumDikoreksi > 0
                ? 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300'
            }`}
          >
            <Edit3 size={15} className="shrink-0" />
            <span>
              {essaySummary.siswaBelumDikoreksi > 0
                ? `Koreksi Esai (${essaySummary.siswaBelumDikoreksi} Siswa)`
                : 'Koreksi Esai (Selesai)'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate(`/hasil/analisis/${exam_id}`)}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-white hover:bg-indigo-50 text-indigo-900 border border-indigo-200 rounded-xl font-bold text-xs transition shadow-sm whitespace-nowrap"
        >
          <BarChart2 size={15} className="shrink-0" />
          <span>Analisis Soal</span>
        </button>

        <button
          type="button"
          onClick={handleExportExcel}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition shadow-sm whitespace-nowrap"
        >
          <FileSpreadsheet size={15} className="shrink-0" />
          <span>Export Excel</span>
        </button>

        <button
          type="button"
          onClick={() => setShowPrintPreview(true)}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl font-bold text-xs transition shadow-sm whitespace-nowrap"
        >
          <Printer size={15} className="shrink-0" />
          <span>Cetak PDF</span>
        </button>
      </div>

      {/* BANNER PERINGATAN KOREKSI ESAI BELUM SELESAI */}
      {essaySummary.hasEssay && essaySummary.siswaBelumDikoreksi > 0 && (
        <div className="mb-5 bg-amber-50 border border-amber-200 rounded-xl p-3.5 sm:px-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 bg-amber-100 text-amber-700 rounded-lg shrink-0">
              <AlertCircle size={18} />
            </div>
            <div className="text-xs text-amber-950">
              <p className="font-bold">
                Menunggu Penilaian Esai: {essaySummary.siswaBelumDikoreksi} Siswa ({essaySummary.totalButirBelumDikoreksi} Jawaban)
              </p>
              <p className="text-amber-800 mt-0.5">
                Nilai akhir siswa di bawah ini masih bersifat sementara sebelum seluruh jawaban esai dikoreksi.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate(`/hasil/koreksi-essay/${exam_id}`)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-bold transition shrink-0"
          >
            <Edit3 size={14} />
            <span>Mulai Koreksi Esai</span>
          </button>
        </div>
      )}

      {/* WIDGET STATISTIK & PERINGKAT 3 TERATAS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
        <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Rata-Rata</span>
              <div className="p-2 bg-indigo-50 text-indigo-700 rounded-lg">
                <BarChart2 size={17} />
              </div>
            </div>
            <div className="mt-3">
              <h3 className="text-2xl font-extrabold text-slate-900">{formatAngka(displayedStats.rata_rata)}</h3>
              <p className="text-[11px] text-slate-500 mt-1">Dari {displayedStats.total_selesai || 0} siswa</p>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Tertinggi</span>
              <div className="p-2 bg-amber-50 text-amber-600 rounded-lg">
                <Award size={17} />
              </div>
            </div>
            <div className="mt-3">
              <h3 className="text-2xl font-extrabold text-amber-600">{formatAngka(displayedStats.tertinggi)}</h3>
              <p className="text-[11px] text-slate-500 mt-1">Skor maksimal</p>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Lulus KKM</span>
              <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
                <CheckCircle size={17} />
              </div>
            </div>
            <div className="mt-3">
              <h3 className="text-2xl font-extrabold text-emerald-600">
                {displayedStats.lulus || 0} <span className="text-xs font-semibold text-slate-400">Siswa</span>
              </h3>
              <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                {displayedStats.total_selesai > 0
                  ? Math.round((displayedStats.lulus / displayedStats.total_selesai) * 100)
                  : 0}% Ketuntasan
              </p>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Remedial</span>
              <div className="p-2 bg-rose-50 text-rose-600 rounded-lg">
                <XCircle size={17} />
              </div>
            </div>
            <div className="mt-3">
              <h3 className="text-2xl font-extrabold text-rose-600">
                {displayedStats.remedial || 0} <span className="text-xs font-semibold text-slate-400">Siswa</span>
              </h3>
              <p className="text-[11px] text-rose-600 font-semibold mt-1">Di bawah KKM {kkmAktif}</p>
            </div>
          </div>
        </div>

        {/* Kartu Peringkat 3 Teratas */}
        <div className="bg-gradient-to-br from-indigo-950 via-indigo-900 to-slate-900 rounded-xl p-4 sm:p-5 text-white shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Trophy className="text-amber-400" size={19} />
              <h3 className="font-bold text-sm">Peringkat 3 Teratas</h3>
            </div>
            {filterKelas !== 'ALL' && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white/15 text-indigo-100">
                {filterKelas}
              </span>
            )}
          </div>

          {topThree.length === 0 ? (
            <p className="text-xs text-indigo-200 italic my-auto">Belum ada siswa yang menyelesaikan ujian.</p>
          ) : (
            <div className="space-y-2">
              {topThree.map((s, idx) => (
                <div
                  key={s.student_exam_id}
                  className="flex items-center justify-between bg-white/10 px-3 py-2 rounded-lg text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[11px] shrink-0 ${
                        idx === 0
                          ? 'bg-amber-400 text-slate-900'
                          : idx === 1
                            ? 'bg-slate-300 text-slate-900'
                            : 'bg-amber-700 text-white'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold truncate max-w-[165px]">{s.nama}</p>
                      <p className="text-[10px] text-indigo-200">{s.kelas || '-'}</p>
                    </div>
                  </div>
                  <span className="font-extrabold text-amber-300 text-sm shrink-0 ml-2">
                    {formatAngka(s.nilai_akhir)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* FILTER BAR */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-5 flex flex-col md:flex-row gap-3 justify-between items-center">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3.5 top-2.5 text-slate-400" size={16} />
          <input
            type="text"
            placeholder="Cari nama siswa atau NIS..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs sm:text-sm focus:bg-white focus:ring-2 focus:ring-indigo-400 outline-none transition"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-end">
          <select
            value={filterKelas}
            onChange={(e) => setFilterKelas(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
          >
            <option value="ALL">Semua Kelas ({uniqueKelas.length})</option>
            {uniqueKelas.map((kls, idx) => (
              <option key={idx} value={kls}>Kelas {kls}</option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
          >
            <option value="ALL">Semua Status</option>
            <option value="Lulus">Lulus KKM (≥ {kkmAktif})</option>
            <option value="Remedial">Remedial (&lt; {kkmAktif})</option>
            {essaySummary.hasEssay && (
              <option value="PENDING_ESSAY">
                Perlu Koreksi Esai ({essaySummary.siswaBelumDikoreksi})
              </option>
            )}
          </select>
        </div>
      </div>

      {/* TABEL DAFTAR NILAI SISWA */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold tracking-wider">
                <th className="py-3.5 px-4 text-center w-14">Rank</th>
                <th className="py-3.5 px-4">NIS</th>
                <th className="py-3.5 px-4">Nama Lengkap Siswa</th>
                <th className="py-3.5 px-4 text-center">Kelas</th>
                <th className="py-3.5 px-4 text-center">Durasi</th>
                <th className="py-3.5 px-4 text-center">Benar / Salah</th>
                <th className="py-3.5 px-4 text-center">Nilai Akhir</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSiswa.length === 0 ? (
                <tr>
                  <td colSpan="9" className="py-12 text-center text-slate-400">
                    <Users className="w-9 h-9 mx-auto mb-2 text-slate-300" />
                    <p className="font-medium">Belum ada data nilai siswa yang sesuai filter.</p>
                  </td>
                </tr>
              ) : (
                filteredSiswa.map((s) => {
                  const isLulus = String(s.status || '').toLowerCase() === 'lulus';
                  const hasPendingEssay = s.essay_belum_dikoreksi > 0;

                  return (
                    <tr
                      key={s.student_exam_id}
                      className={`transition ${
                        hasPendingEssay ? 'bg-amber-50/25 hover:bg-amber-50/50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3.5 px-4 text-center font-bold">
                        {s.rank === 1 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700 font-extrabold">1</span>
                        ) : s.rank === 2 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-extrabold">2</span>
                        ) : s.rank === 3 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-orange-100 text-orange-700 font-extrabold">3</span>
                        ) : (
                          <span className="text-slate-500">#{s.rank}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600">{s.nis || '-'}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-800">{s.nama}</td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-700 font-semibold rounded">
                          {s.kelas || '-'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center text-slate-500">{s.durasi_pengerjaan || '-'}</td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="text-emerald-600 font-bold">{s.jumlah_benar}</span>
                        <span className="text-slate-300 mx-1">/</span>
                        <span className="text-rose-500 font-bold">{s.jumlah_salah}</span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`text-sm font-extrabold ${
                            hasPendingEssay ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {formatAngka(s.nilai_akhir)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        {hasPendingEssay ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                            <Clock size={11} /> Koreksi Esai ({s.essay_belum_dikoreksi})
                          </span>
                        ) : (
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                              isLulus
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {isLulus ? 'Lulus' : 'Remedial'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          {essaySummary.hasEssay && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/hasil/koreksi-essay/${exam_id}`, {
                                  state: { student_exam_id: s.student_exam_id }
                                })
                              }
                              className={`p-1.5 rounded-lg transition ${
                                hasPendingEssay
                                  ? 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                                  : 'bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-900'
                              }`}
                              title="Koreksi Jawaban Esai Siswa Ini"
                            >
                              <Edit3 size={14} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => navigate(`/hasil/siswa-detail/${s.student_exam_id}`)}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold rounded-lg transition"
                            title="Lihat Lembar Jawaban Siswa"
                          >
                            <Eye size={14} />
                            <span>Detail</span>
                          </button>

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleResetUjian(s.student_exam_id, s.nama)}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg transition"
                              title="Reset Ujian Siswa (Khusus Admin)"
                            >
                              <RotateCcw size={14} />
                            </button>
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
      </div>

      {/* MODAL PRINT PREVIEW PDF (PORTAL TERISOLASI) */}
      {showPrintPreview &&
        createPortal(
          <div className="fixed inset-0 z-[9999] bg-slate-900/75 backdrop-blur-xs flex flex-col items-center overflow-y-auto p-3 sm:p-6 print-modal-backdrop">
            <style>{`
              @media print {
                body > *:not(.print-modal-backdrop) {
                  display: none !important;
                }
                .print-modal-backdrop {
                  position: static !important;
                  background: white !important;
                  padding: 0 !important;
                  overflow: visible !important;
                  display: block !important;
                }
                .no-print-toolbar {
                  display: none !important;
                }
                .print-sheet {
                  box-shadow: none !important;
                  margin: 0 !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  padding: 0 !important;
                }
                @page {
                  size: A4 portrait;
                  margin: 12mm 14mm;
                }
              }
            `}</style>

            {/* Toolbar Atas Modal */}
            <div className="no-print-toolbar w-full max-w-4xl bg-slate-800 text-white px-4 py-3 rounded-xl mb-4 flex items-center justify-between shadow-lg">
              <div className="flex items-center gap-2.5">
                <Printer size={18} className="text-amber-400" />
                <div>
                  <p className="text-xs sm:text-sm font-bold">Pratinjau Cetak Daftar Nilai Ujian</p>
                  <p className="text-[11px] text-slate-300">
                    Gunakan ukuran kertas A4 (Portrait) untuk hasil cetak terbaik.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg text-xs font-bold transition"
                >
                  <Printer size={15} /> Cetak Sekarang
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(false)}
                  className="p-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg transition"
                  title="Tutup Pratinjau"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* Lembar Kertas A4 */}
            <div className="print-sheet bg-white w-full max-w-4xl p-6 sm:p-10 rounded-xl shadow-2xl text-slate-900">
              {/* KOP SEKOLAH */}
              <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-3.5 mb-5">
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt="Logo Sekolah"
                    className="w-16 h-16 object-contain shrink-0"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <div className="text-center flex-1">
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-600">
                    {mergedSchool.yayasan || 'YAYASAN ISLAM AL-HUSAENI LEBAKBIRU'}
                  </p>
                  <h2 className="text-lg sm:text-xl font-extrabold uppercase tracking-wide text-slate-900">
                    {mergedSchool.nama_sekolah || 'SMP YAPI AL-HUSAENI'}
                  </h2>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {mergedSchool.alamat_sekolah || mergedSchool.alamat || 'Alamat Sekolah'}
                    {mergedSchool.telepon ? ` • Telp: ${mergedSchool.telepon}` : ''}
                  </p>
                </div>
              </div>

              {/* JUDUL DOKUMEN */}
              <div className="text-center mb-5">
                <h3 className="text-sm sm:text-base font-extrabold uppercase underline tracking-wide">
                  DAFTAR HASIL NILAI UJIAN BERBASIS KOMPUTER (CBT)
                </h3>
                <p className="text-xs font-semibold text-slate-600 mt-1">
                  Tahun Ajaran {activeSettings.tahun_ajaran} • {activeSettings.tipe_ujian}
                </p>
              </div>

              {/* IDENTITAS UJIAN & RINGKASAN */}
              <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-xs mb-5 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[115px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Mata Pelajaran</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">{ujian.mapel || '-'}</span>
                  </div>
                  <div className="grid grid-cols-[115px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Judul Paket Ujian</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">{ujian.judul}</span>
                  </div>
                  <div className="grid grid-cols-[115px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Guru Pengampu</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">{ujian.guru || 'Admin'}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="grid grid-cols-[105px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Kelas / Rombel</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">
                      {filterKelas === 'ALL' ? 'Semua Kelas' : `Kelas ${filterKelas}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-[105px_10px_1fr] items-baseline">
                    <span className="text-slate-500">KKM / Rata-Rata</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">
                      {kkmAktif} / {formatAngka(displayedStats.rata_rata)}
                    </span>
                  </div>
                  <div className="grid grid-cols-[105px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Ketuntasan</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">
                      {displayedStats.lulus || 0} Lulus, {displayedStats.remedial || 0} Remedial
                    </span>
                  </div>
                </div>
              </div>

              {/* TABEL NILAI CETAK */}
              <table className="w-full border-collapse border border-slate-400 text-[11px] mb-8">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold uppercase">
                    <th className="border border-slate-400 py-2 px-2 text-center w-10">No</th>
                    <th className="border border-slate-400 py-2 px-2 text-center w-24">NIS</th>
                    <th className="border border-slate-400 py-2 px-3 text-left">Nama Lengkap Siswa</th>
                    <th className="border border-slate-400 py-2 px-2 text-center w-16">Kelas</th>
                    <th className="border border-slate-400 py-2 px-2 text-center w-14">Benar</th>
                    <th className="border border-slate-400 py-2 px-2 text-center w-14">Salah</th>
                    <th className="border border-slate-400 py-2 px-2 text-center w-20">Nilai</th>
                    <th className="border border-slate-400 py-2 px-2 text-center w-28">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSiswa.map((s, idx) => (
                    <tr key={s.student_exam_id}>
                      <td className="border border-slate-400 py-1.5 px-2 text-center">{idx + 1}</td>
                      <td className="border border-slate-400 py-1.5 px-2 text-center font-mono">{s.nis || '-'}</td>
                      <td className="border border-slate-400 py-1.5 px-3 font-semibold">{s.nama}</td>
                      <td className="border border-slate-400 py-1.5 px-2 text-center">{s.kelas || '-'}</td>
                      <td className="border border-slate-400 py-1.5 px-2 text-center">{s.jumlah_benar}</td>
                      <td className="border border-slate-400 py-1.5 px-2 text-center">{s.jumlah_salah}</td>
                      <td className="border border-slate-400 py-1.5 px-2 text-center font-bold">
                        {formatAngka(s.nilai_akhir)}
                      </td>
                      <td className="border border-slate-400 py-1.5 px-2 text-center font-semibold">
                        {s.essay_belum_dikoreksi > 0 ? 'Menunggu Koreksi' : s.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* BLOK TANDA TANGAN PENGESAHAN */}
              <div className="grid grid-cols-2 gap-8 text-xs mt-8 break-inside-avoid">
                <div className="text-center">
                  <p>Mengetahui,</p>
                  <p className="font-semibold">Kepala Sekolah</p>
                  <div className="h-16"></div>
                  <p className="font-bold underline">
                    {mergedSchool.kepala_sekolah_nama || mergedSchool.kepala_sekolah || '........................................'}
                  </p>
                  {(mergedSchool.kepala_sekolah_nip || mergedSchool.nip_kepala_sekolah) && (
                    <p className="text-[11px] text-slate-600">
                      NIP. {mergedSchool.kepala_sekolah_nip || mergedSchool.nip_kepala_sekolah}
                    </p>
                  )}
                </div>

                <div className="text-center">
                  <p>
                    {mergedSchool.kota || 'Bandung'}, {tanggalCetak}
                  </p>
                  <p className="font-semibold">Guru Mata Pelajaran</p>
                  <div className="h-16"></div>
                  <p className="font-bold underline">{ujian.guru || '........................................'}</p>
                  <p className="text-[11px] text-slate-600">Pengampu {ujian.mapel || 'Mata Pelajaran'}</p>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default HasilKelas;