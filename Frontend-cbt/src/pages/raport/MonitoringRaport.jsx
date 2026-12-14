import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3, CheckCircle2, Clock, AlertCircle,
  RefreshCw, School, BookOpen, Calendar, ClipboardCheck,
  Search, Eye, X, Loader2, UserCheck, Sparkles, Copy, Check,
  Edit3, Lock, ShieldAlert
} from 'lucide-react';
import api from '../../api/axiosConfig';
import { notifySuccess, notifyError, notifyWarning } from '../../utils/alertHelper';

// Normalisasi kategori ujian agar konsisten dengan CetakRaport & AdminDashboard
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return 'PSAS';
};

const MonitoringRaport = () => {
  const navigate = useNavigate();

  // State Tahun Ajaran & Jenis Ujian Aktif (sinkron dengan Pengaturan -> Jenis Ujian)
  const [academicYearId, setAcademicYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [academicYearText, setAcademicYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');
  const [tipeUjian, setTipeUjian] = useState('PSAS'); // PSTS | PSAS | PSAT | PSAJ
  const [rawTipeUjian, setRawTipeUjian] = useState('PSAS');
  const [namaUjianAktif, setNamaUjianAktif] = useState('Memuat...');

  // State Data Utama Monitoring
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);

  // State Filter & Pencarian Tabel Kelas
  const [searchKelas, setSearchKelas] = useState('');
  const [filterTingkat, setFilterTingkat] = useState('ALL'); // ALL | 7 | 8 | 9
  const [filterStatusKelas, setFilterStatusKelas] = useState('ALL'); // ALL | LENGKAP | BELUM
  const [copiedWaliWa, setCopiedWaliWa] = useState(false);

  // State Filter & Pencarian Antrean Mapel Belum Selesai
  const [searchAntrean, setSearchAntrean] = useState('');
  const [filterKelasAntrean, setFilterKelasAntrean] = useState('ALL');
  const [copiedWa, setCopiedWa] = useState(false);

  // State Modal Popup Detail Kelas
  const [selectedClassCard, setSelectedClassCard] = useState(null);
  const [classDetailData, setClassDetailData] = useState(null);
  const [loadingClassDetail, setLoadingClassDetail] = useState(false);
  const [modalDetailTab, setModalDetailTab] = useState('mapel'); // 'mapel' | 'siswa'

  // 1. Ambil Tahun Ajaran Aktif & Jenis Ujian Aktif dari Pengaturan
  useEffect(() => {
    const fetchActiveSettings = async () => {
      try {
        const res = await api.get('/api/settings/aktif');
        if (res.data?.success && res.data?.data) {
          const d = res.data.data;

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
          const normalized = normalizeBaseExamType(detectedLabel);

          setTipeUjian(normalized);
          setRawTipeUjian(detectedLabel);
          setNamaUjianAktif(detectedLabel);
        }
      } catch (err) {
        console.error('Error mengambil pengaturan aktif:', err);
      }
    };

    fetchActiveSettings();
  }, []);

  // 2. Fetch Data Monitoring saat Tahun Ajaran / Jenis Ujian siap
  useEffect(() => {
    if (academicYearId) {
      fetchMonitoring();
    }
  }, [academicYearId, rawTipeUjian, tipeUjian]);

  const fetchMonitoring = async (showToast = false) => {
    if (!academicYearId) return;
    setLoading(true);
    setAccessDenied(false);
    try {
      const res = await api.get('/api/raport/monitoring', {
        params: {
          academic_year_id: academicYearId,
          tipe_ujian: rawTipeUjian || tipeUjian
        }
      });
      if (res.data?.success) {
        setData(res.data);
        if (showToast) {
          notifySuccess('Data monitoring berhasil diperbarui.');
        }
      }
    } catch (err) {
      if (err.response?.status === 403) {
        setAccessDenied(true);
        notifyError(err.response?.data?.message || 'Akses ditolak. Halaman ini khusus Admin, Kepala Sekolah, dan Wali Kelas.');
      } else {
        notifyError('Gagal memuat data monitoring progres raport: ' + (err.response?.data?.message || err.message));
      }
    } finally {
      setLoading(false);
    }
  };

  // 3. Buka Popup Detail Kelas
  const handleOpenClassDetail = async (cls, initialTab = 'mapel') => {
    setSelectedClassCard(cls);
    setClassDetailData(null);
    setModalDetailTab(initialTab);
    setLoadingClassDetail(true);

    try {
      const res = await api.get(`/api/raport/monitoring/kelas/${cls.class_id}`, {
        params: {
          academic_year_id: academicYearId,
          tipe_ujian: rawTipeUjian || tipeUjian
        }
      });
      if (res.data?.success) {
        setClassDetailData(res.data);
      } else {
        notifyError(res.data?.message || 'Gagal memuat detail progres kelas.');
      }
    } catch (err) {
      notifyError('Gagal memuat detail kelas: ' + (err.response?.data?.message || err.message));
    } finally {
      setLoadingClassDetail(false);
    }
  };

  const handleCloseClassDetail = () => {
    setSelectedClassCard(null);
    setClassDetailData(null);
  };

  // Navigasi langsung ke halaman Input & Katrol Nilai sesuai kelas & mapel terpilih
  const handleGoToInputNilai = (classId, subjectId) => {
    handleCloseClassDetail();
    navigate(`/raport/input-nilai?class_id=${classId}&subject_id=${subjectId}`);
  };

  const isFullAccess = data?.is_full_access !== false;

  // Pastikan hanya kelas aktif ujian (punya siswa aktif & jadwal mapel ujian) yang diproses
  const activeExamClasses = useMemo(() => {
    if (!data?.rekap_kelas) return [];
    return data.rekap_kelas.filter(
      (cls) => Number(cls.total_siswa) > 0 && Number(cls.total_mapel) > 0
    );
  }, [data]);

  const kelasSiapCetakCount = useMemo(
    () => activeExamClasses.filter((cls) => Number(cls.persen_mapel) === 100).length,
    [activeExamClasses]
  );

  // Filter tabel rekap kelengkapan per kelas
  const filteredKelasList = useMemo(() => {
    return activeExamClasses.filter((cls) => {
      if (filterTingkat !== 'ALL' && String(cls.tingkat) !== String(filterTingkat)) {
        return false;
      }
      if (filterStatusKelas === 'LENGKAP' && Number(cls.persen_mapel) < 100) {
        return false;
      }
      if (filterStatusKelas === 'BELUM' && Number(cls.persen_mapel) === 100) {
        return false;
      }
      if (searchKelas.trim() !== '') {
        const q = searchKelas.trim().toLowerCase();
        const matchNama = String(cls.nama_kelas || '').toLowerCase().includes(q);
        const matchWali = String(cls.nama_wali || '').toLowerCase().includes(q);
        if (!matchNama && !matchWali) return false;
      }
      return true;
    });
  }, [activeExamClasses, filterTingkat, filterStatusKelas, searchKelas]);

  // Daftar kelas yang data kewaliannya belum 100% lengkap (mengikuti filter tabel kelas)
  const incompleteWaliClasses = useMemo(() => {
    return filteredKelasList.filter(
      (cls) => Number(cls.total_siswa) > 0 && Number(cls.wali_terisi) < Number(cls.total_siswa)
    );
  }, [filteredKelasList]);

  // Filter antrean mapel belum selesai
  const filteredAntreanList = useMemo(() => {
    const list = data?.mapel_belum_lengkap || [];
    return list.filter((item) => {
      if (filterKelasAntrean !== 'ALL' && String(item.class_id) !== String(filterKelasAntrean)) {
        return false;
      }
      if (searchAntrean.trim() !== '') {
        const q = searchAntrean.trim().toLowerCase();
        const matchMapel = String(item.nama_mapel || '').toLowerCase().includes(q);
        const matchKelas = String(item.nama_kelas || '').toLowerCase().includes(q);
        if (!matchMapel && !matchKelas) return false;
      }
      return true;
    });
  }, [data, filterKelasAntrean, searchAntrean]);

  const requiresDeskripsi = data?.requires_deskripsi ?? tipeUjian !== 'PSTS';

  // Salin ringkasan pengingat Data Kewalian khusus Wali Kelas (terpisah dari guru mapel)
  const handleCopyRekapWaliWa = async () => {
    if (incompleteWaliClasses.length === 0) {
      return notifyWarning('Seluruh data kewalian kelas pada daftar ini sudah lengkap (100%).');
    }

    const lines = [
      `*MONITORING DATA KEWALIAN E-RAPORT*`,
      `Periode: *${namaUjianAktif}* (${academicYearText})`,
      `Kelas Belum Lengkap: *${incompleteWaliClasses.length} Kelas*`,
      ``,
      `*Daftar Kelengkapan Wali Kelas:*`
    ];

    incompleteWaliClasses.forEach((cls) => {
      const total = Number(cls.total_siswa) || 0;
      const lengkap = Number(cls.wali_terisi) || 0;
      const persen = Number(cls.persen_wali) || 0;
      const abs = Number(cls.wali_absensi_terisi) || 0;
      const cat = Number(cls.wali_catatan_terisi) || 0;
      const eks = Number(cls.wali_ekskul_terisi) || 0;

      const rincianKurang = [];
      if (abs < total) rincianKurang.push(`Absensi: ${abs}/${total}`);
      if (cat < total) rincianKurang.push(`Catatan: ${cat}/${total}`);
      if (eks < total) rincianKurang.push(`Ekskul: ${eks}/${total}`);

      lines.push(
        `\n• *Kelas ${cls.nama_kelas}* — Wali: *${cls.nama_wali}*`,
        `  Lengkap: ${lengkap}/${total} Siswa (${persen}%)` +
          (rincianKurang.length > 0 ? ` | Rincian: ${rincianKurang.join(', ')}` : '')
      );
    });

    lines.push(
      `\nMohon Bapak/Ibu Wali Kelas segera melengkapi *Absensi (S/I/A), Catatan Wali Kelas, dan Ekstrakurikuler* pada menu E-Raport. Terima kasih.`
    );

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedWaliWa(true);
      notifySuccess(`Rekap WA ${incompleteWaliClasses.length} Wali Kelas berhasil disalin!`);
      setTimeout(() => setCopiedWaliWa(false), 2500);
    } catch {
      notifyError('Gagal menyalin teks ke clipboard.');
    }
  };

  // Salin ringkasan tunggakan nilai + deskripsi guru mapel format WhatsApp
  const handleCopyRekapWa = async () => {
    const list = filteredAntreanList;
    if (list.length === 0) {
      return notifyWarning('Tidak ada antrean mapel belum lengkap untuk disalin.');
    }

    const groupedByClass = {};
    list.forEach((item) => {
      if (!groupedByClass[item.nama_kelas]) groupedByClass[item.nama_kelas] = [];
      const infoDetail = requiresDeskripsi
        ? `Nilai: ${item.nilai_terisi ?? item.terisi}/${item.total_siswa}, Deskripsi: ${item.deskripsi_terisi ?? 0}/${item.total_siswa}`
        : `${item.terisi}/${item.total_siswa} siswa`;
      groupedByClass[item.nama_kelas].push(`- ${item.nama_mapel} (${infoDetail})`);
    });

    const lines = [
      `*MONITORING INPUT NILAI E-RAPORT*`,
      `Periode: *${namaUjianAktif}* (${academicYearText})`,
      `Progres Keseluruhan: *${data?.summary?.overall_persen_nilai ?? 0}%*`,
      ``,
      `*Daftar Mapel Belum Lengkap:*`
    ];

    Object.entries(groupedByClass).forEach(([namaKelas, mapelItems]) => {
      lines.push(`\n*Kelas ${namaKelas}:*`);
      lines.push(...mapelItems);
    });

    lines.push(
      requiresDeskripsi
        ? `\nMohon Bapak/Ibu guru pengampu segera melengkapi *Nilai & Deskripsi Capaian Kompetensi* raport. Terima kasih.`
        : `\nMohon Bapak/Ibu guru pengampu segera melengkapi nilai raport. Terima kasih.`
    );

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedWa(true);
      notifySuccess('Rekap tunggakan mapel berhasil disalin! Siap ditempel (Paste) ke WhatsApp.');
      setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      notifyError('Gagal menyalin teks ke clipboard.');
    }
  };

  // Hitung jumlah mapel lengkap real-time di modal detail
  const modalMapelLengkapCount = useMemo(() => {
    if (!classDetailData?.detail_mapel) return selectedClassCard?.mapel_selesai ?? 0;
    return classDetailData.detail_mapel.filter((m) => m.status === 'Lengkap').length;
  }, [classDetailData, selectedClassCard]);

  const modalTotalMapelCount = useMemo(() => {
    if (!classDetailData?.detail_mapel) return selectedClassCard?.total_mapel ?? 0;
    return classDetailData.detail_mapel.length;
  }, [classDetailData, selectedClassCard]);

  const modalMapelPersen = modalTotalMapelCount > 0
    ? Math.round((modalMapelLengkapCount / modalTotalMapelCount) * 100)
    : 0;

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen font-sans text-slate-800 space-y-6 pb-20">
      {/* HEADER & KARTU STATUS AKTIF */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div className="xl:max-w-2xl">
          <h1 className="text-2xl font-bold text-slate-900">Monitoring Progres Penilaian Raport</h1>
          <p className="text-sm text-slate-500">
            {requiresDeskripsi
              ? 'Pantau kelengkapan Nilai Raport, Deskripsi Capaian Kompetensi, dan Data Kewalian pada kelas aktif ujian'
              : 'Pantau kelengkapan input nilai guru mata pelajaran dan data kewalian pada kelas aktif ujian'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto xl:shrink-0">
          {/* Kartu Tahun Ajaran Aktif */}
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

          {/* Kartu Jenis Ujian Aktif */}
          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-emerald-100 p-2 rounded-lg text-emerald-700">
              <ClipboardCheck size={20} />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                JENIS UJIAN AKTIF
              </span>
              <span className="text-sm font-bold text-emerald-800">{tipeUjian}</span>
            </div>
          </div>
        </div>
      </div>

      {/* TAMPILAN JIKA AKSES DITOLAK (403 - GURU NON-WALI KELAS) */}
      {accessDenied ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center max-w-lg mx-auto space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert size={26} />
          </div>
          <h2 className="text-base font-bold text-slate-900">Akses Terbatas</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Halaman Monitoring Progres Raport hanya dapat diakses oleh <strong>Admin</strong>, <strong>Kepala Sekolah</strong>, dan <strong>Wali Kelas</strong> pada tahun ajaran aktif.
          </p>
          <button
            type="button"
            onClick={() => navigate('/raport/input-nilai', { replace: true })}
            className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold transition"
          >
            Buka Input &amp; Katrol Nilai
          </button>
        </div>
      ) : data ? (
        <>
          {/* 4 KARTU RINGKASAN PROGRES */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <BarChart3 size={24} />
              </div>
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">
                  {isFullAccess ? 'Progres Keseluruhan' : 'Progres Kelas Binaan'}
                </p>
                <p className="text-2xl font-black text-indigo-900">{data.summary.overall_persen_nilai}%</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Periode {namaUjianAktif}</p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <BookOpen size={24} />
              </div>
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">Slot Mapel Selesai</p>
                <p className="text-2xl font-black text-blue-900">
                  {data.summary.total_slot_selesai}{' '}
                  <span className="text-sm font-medium text-slate-400">/ {data.summary.total_slot_mapel}</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {requiresDeskripsi ? 'Nilai + Deskripsi lengkap' : 'Nilai mapel terisi penuh'}
                </p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 size={24} />
              </div>
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">Kelas Siap Cetak</p>
                <p className="text-2xl font-black text-emerald-700">
                  {kelasSiapCetakCount}{' '}
                  <span className="text-sm font-medium text-slate-400">/ {activeExamClasses.length} Kelas</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">Seluruh mapel 100% lengkap</p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Clock size={24} />
              </div>
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">Mapel Belum Lengkap</p>
                <p className="text-2xl font-black text-amber-700">{data.summary.jumlah_mapel_belum}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Menunggu kelengkapan guru</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* KOLOM KIRI (7 KOLOM): REKAP KELENGKAPAN PER KELAS AKTIF UJIAN */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200 bg-slate-50/80 space-y-3">
                <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <School size={16} className="text-indigo-600 shrink-0" />
                      <span>
                        {isFullAccess
                          ? `Rekap Kelengkapan Per Kelas Aktif Ujian (${filteredKelasList.length})`
                          : `Rekap Kelengkapan Kelas Binaan (${filteredKelasList.length})`}
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Klik pada baris kelas untuk melihat rincian nilai, deskripsi &amp; status kewalian siswa
                    </p>
                  </div>

                  {/* Aksi Header Kartu: Tombol Salin WA Wali Kelas (Terpisah) & Refresh */}
                  <div className="flex items-center gap-2 shrink-0">
                    {isFullAccess && (
                      <button
                        type="button"
                        onClick={handleCopyRekapWaliWa}
                        disabled={incompleteWaliClasses.length === 0}
                        className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 border border-amber-200 rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-2xs transition shrink-0"
                        title="Salin daftar pengingat Wali Kelas yang data kewaliannya belum lengkap (format WhatsApp)"
                      >
                        {copiedWaliWa ? (
                          <Check size={13} className="text-emerald-600" />
                        ) : (
                          <Copy size={13} className="text-amber-700" />
                        )}
                        <span>
                          {copiedWaliWa
                            ? 'Tersalin'
                            : `Salin WA Wali${incompleteWaliClasses.length > 0 ? ` (${incompleteWaliClasses.length})` : ''}`}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => fetchMonitoring(true)}
                      disabled={loading}
                      className="px-3 py-1.5 bg-white hover:bg-indigo-50 disabled:opacity-60 text-indigo-900 border border-slate-300 hover:border-indigo-300 rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-2xs transition shrink-0"
                      title="Muat ulang data monitoring terbaru"
                    >
                      <RefreshCw size={13} className={loading ? 'animate-spin text-indigo-600' : 'text-indigo-600'} />
                      <span>{loading ? 'Memuat...' : 'Refresh'}</span>
                    </button>
                  </div>
                </div>

                {/* Bar Filter Kelas */}
                {isFullAccess && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5 relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchKelas}
                        onChange={(e) => setSearchKelas(e.target.value)}
                        placeholder="Cari kelas / wali kelas..."
                        className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:border-indigo-500"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <select
                        value={filterTingkat}
                        onChange={(e) => setFilterTingkat(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
                      >
                        <option value="ALL">Semua Tingkat</option>
                        <option value="7">Kelas 7</option>
                        <option value="8">Kelas 8</option>
                        <option value="9">Kelas 9</option>
                      </select>
                    </div>

                    <div className="sm:col-span-4">
                      <select
                        value={filterStatusKelas}
                        onChange={(e) => setFilterStatusKelas(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
                      >
                        <option value="ALL">Semua Status</option>
                        <option value="LENGKAP">Siap Cetak (100%)</option>
                        <option value="BELUM">Belum Lengkap (&lt;100%)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase">
                      <th className="py-3 px-2.5 whitespace-nowrap">Kelas</th>
                      <th className="py-3 px-2.5 whitespace-nowrap">Wali Kelas</th>
                      <th className="py-3 px-2.5 whitespace-nowrap min-w-[140px]">
                        {requiresDeskripsi ? 'Progres Nilai & Deskripsi' : 'Progres Nilai Mapel'}
                      </th>
                      <th className="py-3 px-2.5 whitespace-nowrap">Data Kewalian</th>
                      <th className="py-3 px-2 whitespace-nowrap text-center w-12">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredKelasList.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="p-10 text-center text-slate-400">
                          Tidak ada kelas aktif ujian yang sesuai dengan filter saat ini.
                        </td>
                      </tr>
                    ) : (
                      filteredKelasList.map((cls) => {
                        const hasAnyWaliComponent =
                          (cls.wali_absensi_terisi || 0) > 0 ||
                          (cls.wali_catatan_terisi || 0) > 0 ||
                          (cls.wali_ekskul_terisi || 0) > 0;

                        const waliBadgeClass =
                          cls.persen_wali === 100
                            ? 'bg-emerald-100 text-emerald-700'
                            : cls.persen_wali > 0 || hasAnyWaliComponent
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-600';

                        return (
                          <tr
                            key={cls.class_id}
                            onClick={() => handleOpenClassDetail(cls, 'mapel')}
                            className="hover:bg-indigo-50/40 transition-colors cursor-pointer group"
                            title={`Klik untuk melihat detail progres Kelas ${cls.nama_kelas}`}
                          >
                            <td className="py-3 px-2.5 whitespace-nowrap">
                              <div className="font-bold text-slate-800 group-hover:text-indigo-900">
                                {cls.nama_kelas}
                              </div>
                              <div className="text-[10px] text-slate-400 font-medium">
                                {cls.total_siswa} Siswa Aktif
                              </div>
                            </td>
                            <td className="py-3 px-2.5 text-slate-600 max-w-[155px] truncate" title={cls.nama_wali}>
                              {cls.nama_wali}
                            </td>
                            <td className="py-3 px-2.5">
                              <div className="flex items-center justify-between mb-1 font-semibold">
                                <span className="text-slate-700">
                                  {cls.mapel_selesai}/{cls.total_mapel} Mapel
                                </span>
                                <span
                                  className={
                                    cls.persen_mapel === 100
                                      ? 'text-emerald-600 font-bold'
                                      : 'text-indigo-700 font-bold'
                                  }
                                >
                                  {cls.persen_mapel}%
                                </span>
                              </div>
                              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    cls.persen_mapel === 100 ? 'bg-emerald-500' : 'bg-indigo-600'
                                  }`}
                                  style={{ width: `${cls.persen_mapel}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-3 px-2.5 whitespace-nowrap">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${waliBadgeClass}`}
                                title="Lengkap apabila Absensi (S/I/A), Catatan Wali Kelas, dan Ekskul aktif sudah terisi"
                              >
                                {cls.wali_terisi}/{cls.total_siswa} Siswa ({cls.persen_wali}%)
                              </span>
                              <div className="text-[10px] text-slate-500 mt-1 font-medium">
                                Abs: <b>{cls.wali_absensi_terisi ?? 0}</b> • Cat: <b>{cls.wali_catatan_terisi ?? 0}</b> • Eks: <b>{cls.wali_ekskul_terisi ?? 0}</b>
                              </div>
                            </td>
                            <td className="py-3 px-2 text-center whitespace-nowrap">
                              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 group-hover:bg-indigo-900 text-slate-500 group-hover:text-white transition">
                                <Eye size={14} />
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* KOLOM KANAN (5 KOLOM): ANTREAN MAPEL BELUM SELESAI */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200 bg-slate-50/80 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <AlertCircle size={16} className="text-amber-500 shrink-0" />
                      <span>Antrean Mapel Belum Selesai ({filteredAntreanList.length})</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Daftar mata pelajaran yang menunggu kelengkapan guru
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyRekapWa}
                    disabled={filteredAntreanList.length === 0}
                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition shrink-0"
                    title="Salin daftar tunggakan nilai & deskripsi format WhatsApp"
                  >
                    {copiedWa ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedWa ? 'Tersalin' : 'Salin WA'}</span>
                  </button>
                </div>

                {/* Filter Antrean */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className={`${activeExamClasses.length > 1 ? 'sm:col-span-7' : 'sm:col-span-12'} relative`}>
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchAntrean}
                      onChange={(e) => setSearchAntrean(e.target.value)}
                      placeholder="Cari mata pelajaran..."
                      className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  {activeExamClasses.length > 1 && (
                    <div className="sm:col-span-5">
                      <select
                        value={filterKelasAntrean}
                        onChange={(e) => setFilterKelasAntrean(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
                      >
                        <option value="ALL">Semua Kelas</option>
                        {activeExamClasses.map((c) => (
                          <option key={c.class_id} value={c.class_id}>
                            {c.nama_kelas}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div className="max-h-[520px] overflow-y-auto divide-y divide-slate-100">
                {filteredAntreanList.length === 0 ? (
                  <div className="p-10 text-center space-y-1.5">
                    <CheckCircle2 size={28} className="text-emerald-500 mx-auto" />
                    <p className="text-emerald-700 text-xs font-bold">
                      {data.mapel_belum_lengkap.length === 0
                        ? 'Seluruh mata pelajaran sudah terisi lengkap!'
                        : 'Tidak ada antrean yang sesuai dengan filter.'}
                    </p>
                  </div>
                ) : (
                  filteredAntreanList.map((item, idx) => {
                    const clsObj = activeExamClasses.find(
                      (c) => String(c.class_id) === String(item.class_id)
                    );
                    const pct = item.total_siswa > 0
                      ? Math.round((item.terisi / item.total_siswa) * 100)
                      : 0;

                    return (
                      <div
                        key={`${item.class_id}_${item.subject_id}_${idx}`}
                        onClick={() => {
                          if (clsObj) handleOpenClassDetail(clsObj, 'mapel');
                        }}
                        className={`p-3.5 flex items-center justify-between gap-3 transition ${
                          clsObj ? 'hover:bg-amber-50/40 cursor-pointer' : 'hover:bg-slate-50'
                        }`}
                        title={clsObj ? `Klik untuk melihat rincian mapel Kelas ${item.nama_kelas}` : ''}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5 truncate">
                            <BookOpen size={13} className="text-indigo-500 shrink-0" />
                            <span className="truncate">{item.nama_mapel}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Kelas: <strong className="text-slate-700">{item.nama_kelas}</strong> •{' '}
                            <span className="text-amber-700 font-semibold">
                              {item.alasan_belum || `Kurang ${Math.max(0, item.total_siswa - item.terisi)} siswa`}
                            </span>
                          </p>
                          {requiresDeskripsi && (
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              Nilai: <strong className="text-slate-600">{item.nilai_terisi ?? item.terisi}/{item.total_siswa}</strong> •{' '}
                              Deskripsi: <strong className={(item.deskripsi_terisi ?? 0) >= item.total_siswa ? 'text-emerald-600' : 'text-rose-600'}>
                                {item.deskripsi_terisi ?? 0}/{item.total_siswa}
                              </strong>
                            </p>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <span className="inline-block px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                            {item.terisi}/{item.total_siswa} ({pct}%)
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        loading && (
          <div className="bg-white rounded-2xl border border-slate-200 p-14 flex flex-col items-center justify-center text-slate-400 gap-2">
            <Loader2 size={28} className="animate-spin text-indigo-600" />
            <p className="text-sm font-medium">Memuat data monitoring progres raport...</p>
          </div>
        )
      )}

      {/* =====================================================================
          MODAL POPUP DETAIL PROGRES KELAS
      ====================================================================== */}
      {selectedClassCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
          onClick={handleCloseClassDetail}
        >
          <div
            className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-950 to-indigo-900 text-white flex justify-between items-center shrink-0">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold">
                    Detail Progres Kelas {selectedClassCard.nama_kelas}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/15 text-indigo-100">
                    {namaUjianAktif} ({tipeUjian})
                  </span>
                </div>
                <p className="text-xs text-indigo-200 mt-0.5">
                  Wali Kelas: <strong>{selectedClassCard.nama_wali}</strong> • Total{' '}
                  <strong>{selectedClassCard.total_siswa}</strong> Siswa Aktif
                </p>
              </div>

              <button
                type="button"
                onClick={handleCloseClassDetail}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
                title="Tutup Detail"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body Modal */}
            {loadingClassDetail || !classDetailData ? (
              <div className="p-14 flex flex-col items-center justify-center text-slate-400 gap-2">
                <Loader2 size={28} className="animate-spin text-indigo-600" />
                <span className="text-xs font-medium">Memuat rincian nilai mapel &amp; kewalian kelas...</span>
              </div>
            ) : (
              <>
                {/* 4 Kartu Ringkasan Cepat */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200 shrink-0">
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Mapel Lengkap</p>
                    <p className="text-lg font-black text-indigo-900 mt-0.5">
                      {modalMapelLengkapCount}/{modalTotalMapelCount}
                      <span className="text-xs font-semibold text-slate-400 ml-1">
                        ({modalMapelPersen}%)
                      </span>
                    </p>
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Absensi Wali</p>
                    <p
                      className={`text-lg font-black mt-0.5 ${
                        classDetailData.ringkasan_kewalian.absensi_terisi >= classDetailData.ringkasan_kewalian.total_siswa
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {classDetailData.ringkasan_kewalian.absensi_terisi}/
                      {classDetailData.ringkasan_kewalian.total_siswa}
                      <span className="text-xs font-semibold text-slate-400 ml-1">Siswa</span>
                    </p>
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Catatan Wali</p>
                    <p
                      className={`text-lg font-black mt-0.5 ${
                        classDetailData.ringkasan_kewalian.catatan_terisi >= classDetailData.ringkasan_kewalian.total_siswa
                          ? 'text-emerald-700'
                          : 'text-blue-700'
                      }`}
                    >
                      {classDetailData.ringkasan_kewalian.catatan_terisi}/
                      {classDetailData.ringkasan_kewalian.total_siswa}
                      <span className="text-xs font-semibold text-slate-400 ml-1">Siswa</span>
                    </p>
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Ekstrakurikuler</p>
                    <p
                      className={`text-lg font-black mt-0.5 ${
                        classDetailData.ringkasan_kewalian.ekskul_terisi >= classDetailData.ringkasan_kewalian.total_siswa
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {classDetailData.ringkasan_kewalian.ekskul_terisi}/
                      {classDetailData.ringkasan_kewalian.total_siswa}
                      <span className="text-xs font-semibold text-slate-400 ml-1">Siswa</span>
                    </p>
                  </div>
                </div>

                {/* Navigasi Sub-Tab Modal */}
                <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-2 bg-white shrink-0">
                  <button
                    type="button"
                    onClick={() => setModalDetailTab('mapel')}
                    className={`px-3.5 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition ${
                      modalDetailTab === 'mapel'
                        ? 'border-indigo-800 text-indigo-900'
                        : 'border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <BookOpen size={14} /> Progres Input Nilai Mapel ({classDetailData.detail_mapel.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setModalDetailTab('siswa')}
                    className={`px-3.5 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition ${
                      modalDetailTab === 'siswa'
                        ? 'border-indigo-800 text-indigo-900'
                        : 'border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <UserCheck size={14} /> Kelengkapan per Siswa &amp; Kewalian ({classDetailData.detail_siswa.length})
                  </button>
                </div>

                {/* Konten Tabel Scrollable */}
                <div className="overflow-y-auto flex-1 p-4">
                  {modalDetailTab === 'mapel' ? (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                            <th className="py-2.5 px-3 whitespace-nowrap w-10 text-center">No</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Mata Pelajaran</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Guru Pengampu</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Nilai</th>
                            {classDetailData.requires_deskripsi && (
                              <th className="py-2.5 px-3 whitespace-nowrap text-center">Deskripsi</th>
                            )}
                            <th className="py-2.5 px-3 whitespace-nowrap w-28">Progres</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Status</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {classDetailData.detail_mapel.map((m) => {
                            const nilaiCount = m.nilai_terisi ?? m.terisi;
                            const descCount = m.deskripsi_terisi ?? 0;
                            const isComplete = m.status === 'Lengkap';

                            return (
                              <tr key={m.subject_id} className="hover:bg-slate-50">
                                <td className="py-2.5 px-3 whitespace-nowrap text-center text-slate-500 font-medium">
                                  {m.no}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap font-bold text-slate-800">
                                  {m.nama_mapel}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                                  {m.guru_pengampu}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap text-center font-semibold text-slate-700">
                                  {nilaiCount}/{m.total_siswa}
                                </td>
                                {classDetailData.requires_deskripsi && (
                                  <td className="py-2.5 px-3 whitespace-nowrap text-center font-semibold">
                                    <span
                                      className={
                                        descCount >= m.total_siswa && m.total_siswa > 0
                                          ? 'text-emerald-700'
                                          : 'text-rose-600'
                                      }
                                    >
                                      {descCount}/{m.total_siswa}
                                    </span>
                                  </td>
                                )}
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <div className="flex items-center gap-2">
                                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          m.persentase === 100 ? 'bg-emerald-500' : 'bg-amber-500'
                                        }`}
                                        style={{ width: `${m.persentase}%` }}
                                      />
                                    </div>
                                    <span className="text-[11px] font-bold text-slate-600 w-9 text-right">
                                      {m.persentase}%
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      isComplete
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {m.status_detail || m.status}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                  {m.can_input_nilai ? (
                                    <button
                                      type="button"
                                      onClick={() => handleGoToInputNilai(selectedClassCard.class_id, m.subject_id)}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                        isComplete
                                          ? 'bg-white hover:bg-indigo-50 text-indigo-800 border border-indigo-200'
                                          : 'bg-indigo-900 hover:bg-indigo-800 text-white shadow-2xs'
                                      }`}
                                      title={`Buka halaman Input & Katrol Nilai ${m.nama_mapel} Kelas ${selectedClassCard.nama_kelas}`}
                                    >
                                      <Edit3 size={12} />
                                      <span>{isComplete ? 'Edit Nilai' : 'Input Nilai'}</span>
                                    </button>
                                  ) : (
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-400 text-[10px] font-semibold"
                                      title="Hanya dapat diinput oleh guru pengampu mapel ini atau Admin"
                                    >
                                      <Lock size={11} /> Terkunci
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                            <th className="py-2.5 px-3 whitespace-nowrap w-10 text-center">No</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">NIS</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Nama Siswa</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">
                              {classDetailData.requires_deskripsi ? 'Nilai + Deskripsi' : 'Nilai Mapel'}
                            </th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Absensi (S/I/A)</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Catatan Wali</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Ekskul</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Kewalian</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {classDetailData.detail_siswa.map((st) => (
                            <tr key={st.siswa_id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 whitespace-nowrap text-center text-slate-500">
                                {st.no}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap font-mono text-slate-500">
                                {st.nis || '-'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap font-bold text-slate-800">
                                {st.nama_siswa}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    st.nilai_lengkap
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {st.mapel_terisi}/{st.total_mapel} Mapel
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                {st.absensi_terisi ? (
                                  <span className="font-semibold text-slate-700">
                                    {st.sakit}/{st.izin}/{st.alpa}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-600">
                                    Belum
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    st.catatan_terisi
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {st.catatan_terisi ? 'Terisi' : 'Kosong'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    st.ekskul_terisi
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {st.ekskul_terisi ? 'Terisi' : 'Kosong'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    st.kewalian_lengkap
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {st.kewalian_lengkap ? 'Lengkap' : 'Belum'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Footer Modal */}
                <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-2 shrink-0">
                  <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Sparkles size={13} className="text-indigo-600" />
                    {classDetailData.requires_deskripsi
                      ? 'Kewalian Lengkap mencakup Absensi (S/I/A), Catatan Wali Kelas & Ekskul (Prestasi dikecualikan).'
                      : 'Data disinkronkan langsung dengan jadwal ujian dan input nilai guru mapel.'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        handleCloseClassDetail();
                        navigate('/raport/cetak');
                      }}
                      className="px-3.5 py-1.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-lg text-xs font-bold transition"
                    >
                      Buka Halaman Cetak Raport
                    </button>
                    <button
                      type="button"
                      onClick={handleCloseClassDetail}
                      className="px-3.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-bold transition"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default MonitoringRaport;