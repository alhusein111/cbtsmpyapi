import React, { useState, useEffect, useMemo } from 'react';
import {
  Save, Users, CalendarCheck, Award, Trophy,
  Plus, Trash2, AlertTriangle, School, Sparkles, RefreshCw,
  Calendar, ClipboardCheck, Search, X, CheckCircle2
} from 'lucide-react';
import api from '../../api/axiosConfig';
import { notifySuccess, notifyError, notifyWarning, confirmDelete } from '../../utils/alertHelper';

const PREDIKAT_DESKRIPSI_DEFAULT = {
  A: 'Sangat baik dalam mengikuti kegiatan dan aktif berpartisipasi.',
  B: 'Baik dalam mengikuti kegiatan dan menunjukkan kedisiplinan.',
  C: 'Cukup baik dalam mengikuti kegiatan ekstrakurikuler.'
};

// Normalisasi kategori ujian agar sinkron dengan backend
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return 'PSAS';
};

// Helper deteksi Ekskul Wajib (Baca Tulis Qur'an / BTQ & Pramuka)
const isEkskulWajib = (namaEkskul = '') => {
  const clean = String(namaEkskul).trim();
  return /btq|baca\s*tulis.*qur|pramuka/i.test(clean);
};

// Generator Catatan Wali Kelas Dinamis berdasarkan Nilai Raport, KKM, Kehadiran, Ekskul & Prestasi
const generateCatatanWaliDinamis = (row, kkm, ekskulCount = 0) => {
  const rata = row.rata_rata_raport !== null && row.rata_rata_raport !== undefined
    ? Number(row.rata_rata_raport)
    : null;
  const jmlDinilai = Number(row.jumlah_mapel_dinilai) || 0;
  const belumTuntasList = Array.isArray(row.mapel_belum_tuntas) ? row.mapel_belum_tuntas : [];
  const jmlBelumTuntas = belumTuntasList.length;

  const sakit = Number(row.sakit) || 0;
  const izin = Number(row.izin) || 0;
  const alpa = Number(row.alpa) || 0;
  const prestasiCount = Number(row.prestasi_count) || 0;

  const kalimat = [];

  // 1. Evaluasi Akademik (berdasarkan Nilai Raport & KKM)
  if (rata !== null && jmlDinilai > 0) {
    if (jmlBelumTuntas === 0 && rata >= 88) {
      kalimat.push(`Capaian akademik sangat memuaskan dengan rata-rata nilai ${rata} dan seluruh mata pelajaran tuntas di atas KKM (${kkm}).`);
    } else if (jmlBelumTuntas === 0 && rata >= 80) {
      kalimat.push(`Prestasi belajar sudah baik dengan rata-rata nilai ${rata} serta seluruh mata pelajaran mencapai KKM.`);
    } else if (jmlBelumTuntas === 0) {
      kalimat.push(`Seluruh mata pelajaran telah mencapai KKM (${kkm}) dengan rata-rata nilai ${rata}, terus tingkatkan semangat belajarmu.`);
    } else if (jmlBelumTuntas <= 2) {
      const daftarMapel = belumTuntasList.join(' dan ');
      kalimat.push(`Capaian belajar cukup baik (rata-rata ${rata}), namun perlu lebih fokus dan meningkatkan pemahaman pada mata pelajaran ${daftarMapel}.`);
    } else {
      const contohMapel = belumTuntasList.slice(0, 3).join(', ');
      kalimat.push(`Perlu pendampingan belajar lebih intensif karena masih terdapat ${jmlBelumTuntas} mata pelajaran di bawah KKM (${contohMapel}${jmlBelumTuntas > 3 ? ', dll.' : ''}).`);
    }
  } else {
    kalimat.push('Terus tingkatkan semangat belajar, ketekunan, dan keaktifan selama mengikuti kegiatan pembelajaran di kelas.');
  }

  // 2. Evaluasi Kedisiplinan & Kehadiran (Sakit, Izin, Alpa)
  if (alpa >= 5) {
    kalimat.push(`Sangat perlu memperbaiki kedisiplinan kehadiran di sekolah karena tercatat ${alpa} kali tanpa keterangan (Alpa).`);
  } else if (alpa >= 2) {
    kalimat.push(`Tingkatkan lagi kedisiplinan masuk sekolah agar tidak ada ketidakhadiran tanpa keterangan (${alpa} Alpa).`);
  } else if (alpa === 1) {
    kalimat.push('Pertahankan sikap positif dan hindari ketidakhadiran tanpa keterangan pada semester berikutnya.');
  } else if (sakit >= 5) {
    kalimat.push(`Jaga selalu kesehatan tubuh (${sakit} hari Sakit) agar proses belajar di kelas dapat diikuti secara maksimal.`);
  } else if (sakit === 0 && izin === 0 && alpa === 0) {
    kalimat.push('Kedisiplinan dan kehadiran sangat baik tanpa pernah absen sepanjang semester.');
  }

  // 3. Apresiasi Non-Akademik (Prestasi & Ekstrakurikuler)
  if (prestasiCount > 0) {
    kalimat.push('Pertahankan semangat berprestasi yang membanggakan sekolah.');
  } else if (ekskulCount > 0 && alpa <= 1 && jmlBelumTuntas === 0) {
    kalimat.push('Pertahankan keseimbangan antara prestasi akademik dan keaktifan di kegiatan ekstrakurikuler.');
  }

  return kalimat.join(' ');
};

const DataKewalian = () => {
  const [academicYearId, setAcademicYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [academicYearText, setAcademicYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');

  // Jenis Ujian Aktif (disinkronkan dengan Pengaturan Aktif)
  const [tipeUjian, setTipeUjian] = useState('PSAS');

  const [myClasses, setMyClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [loadingClasses, setLoadingClasses] = useState(true);

  const [activeSubTab, setActiveSubTab] = useState('absensi'); // 'absensi' | 'ekskul' | 'prestasi'
  const [searchQuery, setSearchQuery] = useState('');

  // State Tab 1: Absensi, Catatan & Keputusan
  const [kkmKelas, setKkmKelas] = useState(66);
  const [homeroomRows, setHomeroomRows] = useState([]);
  const [loadingHomeroom, setLoadingHomeroom] = useState(false);
  const [savingHomeroom, setSavingHomeroom] = useState(false);

  // State Tab 2: Ekstrakurikuler
  const [ekskulMaster, setEkskulMaster] = useState([]);
  const [selectedSiswaEkskul, setSelectedSiswaEkskul] = useState('');
  const [ekskulMatrix, setEkskulMatrix] = useState({});
  const [bulkPredikatWajib, setBulkPredikatWajib] = useState('B');
  const [savingEkskul, setSavingEkskul] = useState(false);

  // State Tab 3: Prestasi Siswa
  const [achievements, setAchievements] = useState([]);
  const [newAchievement, setNewAchievement] = useState({
    siswa_id: '',
    jenis_prestasi: 'Akademik',
    keterangan: ''
  });
  const [addingAchievement, setAddingAchievement] = useState(false);

  // 1. Ambil pengaturan Tahun Ajaran Aktif, Jenis Ujian Aktif & Master Ekskul
  useEffect(() => {
    const initMeta = async () => {
      try {
        const [resSetting, resEkskul] = await Promise.all([
          api.get('/api/settings/aktif'),
          api.get('/api/homeroom/ekskul/list')
        ]);

        if (resSetting.data?.success && resSetting.data?.data) {
          const d = resSetting.data.data;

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

          const rawUjian = String(d.tipe_ujian || d.kode_ujian || 'PSAS').trim();
          setTipeUjian(normalizeBaseExamType(rawUjian));
        }

        if (resEkskul.data?.success) {
          setEkskulMaster(resEkskul.data.data || []);
        }
      } catch (err) {
        console.error('Gagal memuat metadata kewalian:', err);
      }
    };
    initMeta();
  }, []);

  // 2. Ambil daftar kelas binaan wali kelas (beserta jumlah siswa)
  useEffect(() => {
    if (!academicYearId) return;
    const fetchMyClasses = async () => {
      setLoadingClasses(true);
      try {
        const res = await api.get('/api/homeroom/my-classes', {
          params: { academic_year_id: academicYearId }
        });
        if (res.data.success) {
          const list = res.data.classes || [];
          setMyClasses(list);
          if (list.length > 0 && !list.some(c => String(c.id) === String(selectedClassId))) {
            setSelectedClassId(String(list[0].id));
          }
        }
      } catch {
        notifyError('Gagal memuat data kelas binaan.');
      } finally {
        setLoadingClasses(false);
      }
    };
    fetchMyClasses();
  }, [academicYearId]);

  // 3. Ambil seluruh data kewalian saat kelas atau periode berubah
  useEffect(() => {
    if (academicYearId && selectedClassId) {
      fetchAllClassKewalian();
    }
  }, [academicYearId, selectedClassId, tipeUjian]);

  const fetchAllClassKewalian = async (showToast = false) => {
    setLoadingHomeroom(true);
    try {
      const [resData, resStudentEkskul, resAch] = await Promise.all([
        api.get('/api/homeroom/data', {
          params: {
            class_id: selectedClassId,
            academic_year_id: academicYearId,
            tipe_ujian: tipeUjian
          }
        }),
        api.get('/api/homeroom/ekskul/student', {
          params: { class_id: selectedClassId, academic_year_id: academicYearId }
        }),
        api.get('/api/homeroom/achievements', {
          params: { class_id: selectedClassId, academic_year_id: academicYearId }
        })
      ]);

      if (resData.data?.kkm) {
        setKkmKelas(Number(resData.data.kkm));
      }

      const siswaList = resData.data?.data || [];
      setHomeroomRows(siswaList);

      if (siswaList.length > 0) {
        if (!siswaList.some(s => String(s.siswa_id) === String(selectedSiswaEkskul))) {
          setSelectedSiswaEkskul(String(siswaList[0].siswa_id));
        }
        if (!siswaList.some(s => String(s.siswa_id) === String(newAchievement.siswa_id))) {
          setNewAchievement(prev => ({ ...prev, siswa_id: String(siswaList[0].siswa_id) }));
        }
      }

      // Susun matrix ekskul per siswa
      const matrix = {};
      siswaList.forEach(s => {
        matrix[s.siswa_id] = {};
      });
      (resStudentEkskul.data?.data || []).forEach(row => {
        if (!matrix[row.siswa_id]) matrix[row.siswa_id] = {};
        matrix[row.siswa_id][row.extracurricular_id] = {
          predikat: row.predikat || '0',
          keterangan: row.keterangan || ''
        };
      });
      setEkskulMatrix(matrix);

      setAchievements(resAch.data?.data || []);

      if (showToast) {
        notifySuccess('Data kewalian berhasil dimuat ulang dari database.');
      }
    } catch {
      notifyError('Gagal memuat data kewalian kelas.');
    } finally {
      setLoadingHomeroom(false);
    }
  };

  const currentClassObj = useMemo(
    () => myClasses.find(c => String(c.id) === String(selectedClassId)),
    [myClasses, selectedClassId]
  );

  // Daftar Ekskul Wajib dari Master (BTQ & Pramuka)
  const wajibEkskulList = useMemo(
    () => ekskulMaster.filter(ek => isEkskulWajib(ek.nama_ekskul)),
    [ekskulMaster]
  );

  // Filter daftar siswa berdasarkan pencarian Nama atau NIS
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return homeroomRows;
    return homeroomRows.filter(
      s =>
        String(s.nama_siswa || '').toLowerCase().includes(q) ||
        String(s.nis || '').toLowerCase().includes(q)
    );
  }, [homeroomRows, searchQuery]);

  // ==========================================
  // HANDLERS TAB 1: ABSENSI, CATATAN DINAMIS & KEPUTUSAN
  // ==========================================
  const handleHomeroomFieldChange = (siswaId, field, value) => {
    setHomeroomRows(prev =>
      prev.map(row => (row.siswa_id === siswaId ? { ...row, [field]: value } : row))
    );
  };

  const handleGenerateCatatanDinamis = (overwriteAll = false) => {
    if (homeroomRows.length === 0) return;

    let updatedCount = 0;
    setHomeroomRows(prev =>
      prev.map(row => {
        if (!overwriteAll && row.catatan_wali_kelas?.trim()) {
          return row;
        }
        const siswaEkskul = ekskulMatrix[row.siswa_id] || {};
        const ekskulAktifCount = Object.values(siswaEkskul).filter(
          v => v.predikat && v.predikat !== '0'
        ).length || Number(row.ekskul_aktif || 0);

        const catatanBaru = generateCatatanWaliDinamis(row, kkmKelas, ekskulAktifCount);
        updatedCount++;
        return {
          ...row,
          catatan_wali_kelas: catatanBaru
        };
      })
    );

    if (updatedCount === 0) {
      return notifyWarning('Seluruh catatan wali kelas sudah terisi. Gunakan tombol "Generate Ulang Semua" jika ingin memperbarui ulang.');
    }
    notifySuccess(
      `Catatan wali kelas otomatis berhasil disusun untuk ${updatedCount} siswa berdasarkan nilai raport (${tipeUjian}) & kehadiran!`
    );
  };

  const handleSetAllKeputusan = (statusVal) => {
    setHomeroomRows(prev =>
      prev.map(row => ({
        ...row,
        status_keputusan: statusVal
      }))
    );
    notifySuccess(`Seluruh siswa diatur ke status "${statusVal}".`);
  };

  const handleSaveHomeroom = async () => {
    setSavingHomeroom(true);
    try {
      const res = await api.post('/api/homeroom/data', {
        class_id: Number(selectedClassId),
        academic_year_id: Number(academicYearId),
        homeroom_data: homeroomRows
      });
      if (res.data.success) {
        notifySuccess(res.data.message || 'Data absensi & catatan wali kelas tersimpan!');
        fetchAllClassKewalian(false);
      } else {
        notifyError(res.data.message || 'Gagal menyimpan data.');
      }
    } catch (err) {
      notifyError('Terjadi kesalahan: ' + (err.response?.data?.message || err.message));
    } finally {
      setSavingHomeroom(false);
    }
  };

  // ==========================================
  // HANDLERS TAB 2: EKSTRAKURIKULER
  // ==========================================
  const handleEkskulChange = (siswaId, ekskulId, field, value) => {
    setEkskulMatrix(prev => {
      const currentSiswa = prev[siswaId] || {};
      const currentItem = currentSiswa[ekskulId] || { predikat: '0', keterangan: '' };

      let updatedItem = { ...currentItem, [field]: value };

      if (field === 'predikat') {
        if (value === '0') {
          updatedItem.keterangan = '';
        } else if (!currentItem.keterangan || Object.values(PREDIKAT_DESKRIPSI_DEFAULT).includes(currentItem.keterangan)) {
          updatedItem.keterangan = PREDIKAT_DESKRIPSI_DEFAULT[value] || '';
        }
      }

      return {
        ...prev,
        [siswaId]: {
          ...currentSiswa,
          [ekskulId]: updatedItem
        }
      };
    });
  };

  // Generate Massal Ekskul Wajib (BTQ & Pramuka) untuk semua siswa di kelas
  const handleGenerateEkskulWajibMassal = (onlyEmpty = false) => {
    if (homeroomRows.length === 0) {
      return notifyWarning('Belum ada data siswa di kelas ini.');
    }
    if (wajibEkskulList.length === 0) {
      return notifyWarning('Master ekstrakurikuler Baca Tulis Qur\'an (BTQ) atau Pramuka belum ditemukan.');
    }

    const predikat = bulkPredikatWajib;
    const defaultDesc = PREDIKAT_DESKRIPSI_DEFAULT[predikat] || '';
    let affectedCells = 0;

    setEkskulMatrix(prev => {
      const next = { ...prev };
      homeroomRows.forEach(siswa => {
        const siswaId = siswa.siswa_id;
        const currentSiswa = { ...(next[siswaId] || {}) };

        wajibEkskulList.forEach(ek => {
          const existing = currentSiswa[ek.id];
          const isEmpty = !existing || !existing.predikat || existing.predikat === '0';

          if (!onlyEmpty || isEmpty) {
            const keepCustomDesc =
              existing?.keterangan &&
              !Object.values(PREDIKAT_DESKRIPSI_DEFAULT).includes(existing.keterangan);

            currentSiswa[ek.id] = {
              predikat,
              keterangan: keepCustomDesc ? existing.keterangan : defaultDesc
            };
            affectedCells++;
          }
        });

        next[siswaId] = currentSiswa;
      });
      return next;
    });

    if (affectedCells === 0) {
      return notifyWarning('Seluruh siswa sudah memiliki nilai BTQ & Pramuka. Klik "Terapkan ke Semua Siswa" untuk menimpa.');
    }

    const namaWajibText = wajibEkskulList.map(e => e.nama_ekskul).join(' & ');
    notifySuccess(
      `Berhasil mengisi predikat "${predikat}" pada ${namaWajibText} untuk ${homeroomRows.length} siswa! Klik "Simpan Semua Ekskul Kelas" untuk menyimpan permanen.`
    );
  };

  const handleSaveEkskul = async () => {
    setSavingEkskul(true);
    try {
      const payloadList = [];
      homeroomRows.forEach(s => {
        const siswaEkskul = ekskulMatrix[s.siswa_id] || {};
        ekskulMaster.forEach(ek => {
          const entry = siswaEkskul[ek.id];
          if (entry) {
            payloadList.push({
              siswa_id: s.siswa_id,
              extracurricular_id: ek.id,
              predikat: entry.predikat || '0',
              keterangan: entry.keterangan || ''
            });
          }
        });
      });

      if (payloadList.length === 0) {
        setSavingEkskul(false);
        return notifyWarning('Belum ada perubahan nilai ekstrakurikuler untuk disimpan.');
      }

      const res = await api.post('/api/homeroom/ekskul/student', {
        class_id: Number(selectedClassId),
        academic_year_id: Number(academicYearId),
        ekskul_data: payloadList
      });

      if (res.data.success) {
        notifySuccess(res.data.message || 'Data ekstrakurikuler kelas berhasil disimpan!');
        fetchAllClassKewalian(false);
      } else {
        notifyError(res.data.message || 'Gagal menyimpan data ekskul.');
      }
    } catch (err) {
      notifyError('Gagal menyimpan ekskul: ' + (err.response?.data?.message || err.message));
    } finally {
      setSavingEkskul(false);
    }
  };

  // ==========================================
  // HANDLERS TAB 3: PRESTASI SISWA
  // ==========================================
  const handleAddAchievement = async (e) => {
    e.preventDefault();
    if (!newAchievement.siswa_id || !newAchievement.keterangan.trim()) {
      return notifyWarning('Pilih siswa dan isi keterangan prestasi terlebih dahulu!');
    }

    setAddingAchievement(true);
    try {
      const res = await api.post('/api/homeroom/achievements', {
        siswa_id: Number(newAchievement.siswa_id),
        academic_year_id: Number(academicYearId),
        jenis_prestasi: newAchievement.jenis_prestasi,
        keterangan: newAchievement.keterangan.trim()
      });
      if (res.data.success) {
        notifySuccess('Prestasi siswa berhasil ditambahkan!');
        setNewAchievement(prev => ({ ...prev, keterangan: '' }));
        fetchAllClassKewalian(false);
      }
    } catch (err) {
      notifyError('Gagal menambah prestasi: ' + (err.response?.data?.message || err.message));
    } finally {
      setAddingAchievement(false);
    }
  };

  const handleDeleteAchievement = async (id) => {
    const ok = await confirmDelete('Data prestasi siswa');
    if (!ok) return;
    try {
      const res = await api.delete(`/api/homeroom/achievements/${id}`);
      if (res.data.success) {
        notifySuccess('Data prestasi dihapus.');
        fetchAllClassKewalian(false);
      }
    } catch {
      notifyError('Gagal menghapus prestasi.');
    }
  };

  // Cek apakah mode PSAT (Kenaikan Kelas 7 & 8) atau PSAJ (Kelulusan Kelas 9)
  const tingkatKelas = String(currentClassObj?.tingkat || '').replace(/[^0-9]/g, '');
  const showKeputusanColumn =
    (tipeUjian === 'PSAT' && (tingkatKelas === '7' || tingkatKelas === '8')) ||
    (tipeUjian === 'PSAJ' && tingkatKelas === '9');

  return (
    <div className="p-6 bg-slate-50 min-h-screen font-sans text-slate-800 space-y-6 pb-16">
      {/* HEADER & KARTU STATUS AKTIF */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Data Kewalian &amp; Sikap Siswa</h1>
          <p className="text-sm text-slate-500">
            Kelola ketidakhadiran (Sakit/Izin/Alpa), ekstrakurikuler, prestasi, catatan wali kelas, dan keputusan akhir tahun
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full xl:w-auto">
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

      {/* PILIH KELAS BINAAN & NAVIGASI SUB-TAB */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        {loadingClasses ? (
          <p className="text-sm text-slate-500">Memuat daftar kelas binaan...</p>
        ) : myClasses.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm flex items-start gap-3">
            <AlertTriangle className="shrink-0 mt-0.5 text-amber-600" size={18} />
            <div>
              <p className="font-bold">Anda Belum Ditetapkan Sebagai Wali Kelas</p>
              <p className="text-xs mt-1">
                Menu Data Kewalian hanya dapat diakses oleh Guru yang telah di-plot sebagai Wali Kelas oleh Admin pada menu Manajemen Staf.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div className="flex items-center gap-3 w-full lg:w-auto">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <School size={20} />
              </div>
              <div className="w-full sm:w-80">
                <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Kelas Binaan
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-indigo-500"
                >
                  {myClasses.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.nama_kelas} — Tingkat {c.tingkat} ({c.total_siswa ?? 0} Siswa)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* SUB-TABS NAVIGASI */}
            <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-xl w-full lg:w-auto">
              <button
                type="button"
                onClick={() => setActiveSubTab('absensi')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  activeSubTab === 'absensi'
                    ? 'bg-white text-indigo-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarCheck size={15} /> Absensi &amp; Catatan Wali
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('ekskul')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  activeSubTab === 'ekskul'
                    ? 'bg-white text-indigo-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Award size={15} /> Ekstrakurikuler ({ekskulMaster.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('prestasi')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  activeSubTab === 'prestasi'
                    ? 'bg-white text-indigo-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Trophy size={15} /> Prestasi Siswa ({achievements.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* =========================================================
          SUB-TAB 1: ABSENSI (S/I/A), CATATAN WALI DINAMIS & KEPUTUSAN
      ========================================================= */}
      {selectedClassId && activeSubTab === 'absensi' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
              {/* Generator Catatan Cerdas */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                  <Sparkles size={15} className="text-amber-500" /> Catatan Otomatis Cerdas:
                </span>

                <button
                  type="button"
                  onClick={() => handleGenerateCatatanDinamis(false)}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                  title="Menyusun catatan personal berdasarkan rata-rata nilai raport, mapel di bawah KKM, jumlah Alpa/Sakit, dan keaktifan ekskul pada baris yang masih kosong"
                >
                  <Sparkles size={13} /> Isi Catatan Kosong
                </button>

                <button
                  type="button"
                  onClick={() => handleGenerateCatatanDinamis(true)}
                  className="px-3 py-1.5 bg-white border border-amber-300 hover:bg-amber-50 text-amber-800 rounded-lg text-xs font-bold transition"
                  title="Perbarui seluruh catatan siswa sesuai kondisi nilai raport & kehadiran terbaru"
                >
                  Generate Ulang Semua
                </button>

                {showKeputusanColumn && (
                  <button
                    type="button"
                    onClick={() => handleSetAllKeputusan(tingkatKelas === '9' ? 'Tuntas' : 'Naik')}
                    className="px-3 py-1.5 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-bold transition"
                  >
                    Set Semua "{tingkatKelas === '9' ? 'Tuntas' : 'Naik Kelas'}"
                  </button>
                )}
              </div>

              {/* Search, Muat Ulang & Simpan */}
              <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-end">
                <div className="relative flex-1 sm:w-56">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama / NIS siswa..."
                    className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:border-indigo-500 outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      title="Hapus pencarian"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={loadingHomeroom}
                  onClick={() => fetchAllClassKewalian(true)}
                  className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                  title="Batalkan perubahan yang belum disimpan dan muat ulang data dari server"
                >
                  <RefreshCw size={14} className={loadingHomeroom ? 'animate-spin' : ''} /> Muat Data Ulang
                </button>

                <button
                  type="button"
                  disabled={savingHomeroom}
                  onClick={handleSaveHomeroom}
                  className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                >
                  <Save size={15} /> {savingHomeroom ? 'Menyimpan...' : 'Simpan Data Absensi & Catatan'}
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              Catatan otomatis menyesuaikan <strong>rata-rata nilai raport ({tipeUjian})</strong>, <strong>mapel di bawah KKM ({kkmKelas})</strong>, <strong>rekap Alpa/Sakit</strong>, serta <strong>keaktifan ekstrakurikuler &amp; prestasi</strong> masing-masing siswa.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[900px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="p-3.5 text-center w-12">No</th>
                  <th className="p-3.5 w-28">NIS</th>
                  <th className="p-3.5 min-w-[210px]">Nama Siswa &amp; Ringkasan Nilai</th>
                  <th className="p-3.5 text-center w-20">Sakit (S)</th>
                  <th className="p-3.5 text-center w-20">Izin (I)</th>
                  <th className="p-3.5 text-center w-20">Alpa (A)</th>
                  <th className="p-3.5 min-w-[300px]">Catatan Wali Kelas</th>
                  {showKeputusanColumn && (
                    <th className="p-3.5 w-44">
                      {tingkatKelas === '9' ? 'Keputusan Kelulusan' : 'Keputusan Kenaikan'}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loadingHomeroom ? (
                  <tr>
                    <td colSpan={showKeputusanColumn ? 8 : 7} className="p-10 text-center text-slate-400">
                      Memuat data siswa...
                    </td>
                  </tr>
                ) : filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={showKeputusanColumn ? 8 : 7} className="p-10 text-center text-slate-400">
                      {searchQuery
                        ? `Tidak ditemukan siswa dengan kata kunci "${searchQuery}".`
                        : 'Belum ada siswa terdaftar di kelas ini.'}
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((row, idx) => (
                    <tr key={row.siswa_id} className="hover:bg-slate-50/70">
                      <td className="p-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="p-3 font-mono text-xs text-slate-600">{row.nis || '-'}</td>
                      <td className="p-3">
                        <p className="font-semibold text-slate-800">{row.nama_siswa}</p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {row.rata_rata_raport !== null ? (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                              Rata-rata: {row.rata_rata_raport}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px]">
                              Belum ada nilai raport
                            </span>
                          )}
                          {row.jumlah_belum_tuntas > 0 && (
                            <span
                              className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold"
                              title={`Mapel < KKM (${kkmKelas}): ${row.mapel_belum_tuntas.join(', ')}`}
                            >
                              {row.jumlah_belum_tuntas} Mapel &lt; KKM
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <input
                          type="number"
                          min="0"
                          value={row.sakit}
                          onChange={(e) => handleHomeroomFieldChange(row.siswa_id, 'sakit', e.target.value)}
                          className="w-16 px-2 py-1.5 text-center font-bold border border-slate-300 rounded-lg focus:border-indigo-500 outline-none"
                        />
                      </td>
                      <td className="p-3 text-center">
                        <input
                          type="number"
                          min="0"
                          value={row.izin}
                          onChange={(e) => handleHomeroomFieldChange(row.siswa_id, 'izin', e.target.value)}
                          className="w-16 px-2 py-1.5 text-center font-bold border border-slate-300 rounded-lg focus:border-indigo-500 outline-none"
                        />
                      </td>
                      <td className="p-3 text-center">
                        <input
                          type="number"
                          min="0"
                          value={row.alpa}
                          onChange={(e) => handleHomeroomFieldChange(row.siswa_id, 'alpa', e.target.value)}
                          className="w-16 px-2 py-1.5 text-center font-bold border border-slate-300 rounded-lg focus:border-rose-500 outline-none"
                        />
                      </td>
                      <td className="p-3">
                        <textarea
                          rows="2"
                          value={row.catatan_wali_kelas || ''}
                          onChange={(e) => handleHomeroomFieldChange(row.siswa_id, 'catatan_wali_kelas', e.target.value)}
                          placeholder="Klik 'Isi Catatan Kosong' untuk generate otomatis atau ketik manual..."
                          className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500 outline-none resize-none"
                        />
                      </td>
                      {showKeputusanColumn && (
                        <td className="p-3">
                          <select
                            value={row.status_keputusan || (tingkatKelas === '9' ? 'Tuntas' : 'Naik')}
                            onChange={(e) => handleHomeroomFieldChange(row.siswa_id, 'status_keputusan', e.target.value)}
                            className="w-full px-2.5 py-2 text-xs font-bold border border-slate-300 rounded-lg bg-white outline-none focus:border-indigo-500"
                          >
                            {tingkatKelas === '9' ? (
                              <>
                                <option value="Tuntas">Tuntas (Lulus)</option>
                                <option value="Tidak Tuntas">Tidak Tuntas</option>
                              </>
                            ) : (
                              <>
                                <option value="Naik">Naik ke Kelas {Number(tingkatKelas) + 1}</option>
                                <option value="Tidak Naik">Tidak Naik Kelas</option>
                              </>
                            )}
                          </select>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================
          SUB-TAB 2: EKSTRAKURIKULER (6 KEGIATAN BAKU + GENERATE EKSKUL WAJIB)
      ========================================================= */}
      {selectedClassId && activeSubTab === 'ekskul' && (
        <div className="space-y-4">
          {/* TOOLBAR GENERATE MASSAL EKSKUL WAJIB (BTQ & PRAMUKA) */}
          <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700 shrink-0 mt-0.5">
                <Sparkles size={18} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Generate Massal Ekskul Wajib (Semua Siswa)
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                    {wajibEkskulList.length > 0
                      ? wajibEkskulList.map(e => e.nama_ekskul).join(' & ')
                      : "Baca Tulis Qur'an (BTQ) & Pramuka"}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih predikat untuk mengisi otomatis nilai <strong>BTQ</strong> dan <strong>Pramuka</strong> bagi seluruh <strong>{homeroomRows.length} siswa</strong> di kelas {currentClassObj?.nama_kelas}.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5">
                <span className="text-xs font-bold text-slate-500">Predikat:</span>
                <select
                  value={bulkPredikatWajib}
                  onChange={(e) => setBulkPredikatWajib(e.target.value)}
                  className="text-xs font-extrabold text-indigo-900 bg-transparent outline-none cursor-pointer"
                >
                  <option value="A">A (Sangat Baik)</option>
                  <option value="B">B (Baik)</option>
                  <option value="C">C (Cukup)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => handleGenerateEkskulWajibMassal(false)}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
              >
                <Sparkles size={14} /> Terapkan ke Semua Siswa ({homeroomRows.length})
              </button>

              <button
                type="button"
                onClick={() => handleGenerateEkskulWajibMassal(true)}
                className="px-3 py-2 bg-white border border-amber-300 hover:bg-amber-50 text-amber-800 rounded-xl text-xs font-bold transition"
                title="Hanya mengisi siswa yang nilai BTQ & Pramukanya masih kosong (0)"
              >
                Isi yang Kosong Saja
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Daftar Siswa Kiri */}
            <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden h-fit">
              <div className="p-4 border-b border-slate-100 bg-slate-50/70 space-y-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <Users size={16} className="text-indigo-600" /> Pilih Siswa ({filteredStudents.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">Klik nama siswa untuk meninjau atau mengubah predikat ekskulnya.</p>
                </div>

                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama / NIS siswa..."
                    className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-700 focus:border-indigo-500 outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-[520px] overflow-y-auto divide-y divide-slate-100">
                {filteredStudents.map((s, idx) => {
                  const isSelected = String(s.siswa_id) === String(selectedSiswaEkskul);
                  const siswaData = ekskulMatrix[s.siswa_id] || {};
                  const jumlahIkut = Object.values(siswaData).filter(v => v.predikat && v.predikat !== '0').length;

                  return (
                    <button
                      key={s.siswa_id}
                      type="button"
                      onClick={() => setSelectedSiswaEkskul(String(s.siswa_id))}
                      className={`w-full px-4 py-3 text-left flex items-center justify-between transition ${
                        isSelected ? 'bg-indigo-50 border-l-4 border-indigo-600' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <p className={`text-sm font-bold ${isSelected ? 'text-indigo-900' : 'text-slate-800'}`}>
                          {idx + 1}. {s.nama_siswa}
                        </p>
                        <p className="text-[11px] text-slate-400">NIS: {s.nis || '-'}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          jumlahIkut > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {jumlahIkut} Ekskul
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Form 6 Ekskul Siswa Terpilih */}
            <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-800">
                    Penilaian Ekstrakurikuler —{' '}
                    <span className="text-indigo-700">
                      {homeroomRows.find(s => String(s.siswa_id) === String(selectedSiswaEkskul))?.nama_siswa || '-'}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Pilih predikat <strong>0</strong> jika siswa tidak mengikuti kegiatan ekstrakurikuler pilihan tersebut.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={loadingHomeroom}
                    onClick={() => fetchAllClassKewalian(true)}
                    className="px-3 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    <RefreshCw size={14} className={loadingHomeroom ? 'animate-spin' : ''} /> Muat Ulang
                  </button>

                  <button
                    type="button"
                    disabled={savingEkskul}
                    onClick={handleSaveEkskul}
                    className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                  >
                    <Save size={15} /> {savingEkskul ? 'Menyimpan...' : 'Simpan Semua Ekskul Kelas'}
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4">
                {ekskulMaster.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-8">Master ekstrakurikuler belum tersedia.</p>
                ) : (
                  ekskulMaster.map((ek, idx) => {
                    const wajib = isEkskulWajib(ek.nama_ekskul);
                    const valObj = (ekskulMatrix[selectedSiswaEkskul] || {})[ek.id] || {
                      predikat: '0',
                      keterangan: ''
                    };

                    return (
                      <div
                        key={ek.id}
                        className={`p-4 rounded-xl border transition ${
                          valObj.predikat !== '0'
                            ? 'bg-indigo-50/30 border-indigo-200'
                            : 'bg-slate-50/50 border-slate-200'
                        }`}
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                          <div className="md:col-span-4">
                            <div className="flex items-center gap-1.5 mb-0.5">
                              <span className="text-[10px] font-bold text-slate-400 uppercase">Ekskul #{idx + 1}</span>
                              {wajib && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold uppercase">
                                  <CheckCircle2 size={10} /> Ekskul Wajib
                                </span>
                              )}
                            </div>
                            <p className="font-bold text-slate-800 text-sm">{ek.nama_ekskul}</p>
                          </div>

                          <div className="md:col-span-3">
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Predikat</label>
                            <select
                              value={valObj.predikat}
                              onChange={(e) => handleEkskulChange(selectedSiswaEkskul, ek.id, 'predikat', e.target.value)}
                              className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-lg bg-white outline-none focus:border-indigo-500"
                            >
                              <option value="0">0 (Tidak Mengikuti)</option>
                              <option value="A">A (Sangat Baik)</option>
                              <option value="B">B (Baik)</option>
                              <option value="C">C (Cukup)</option>
                            </select>
                          </div>

                          <div className="md:col-span-5">
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Keterangan Raport</label>
                            <input
                              type="text"
                              disabled={valObj.predikat === '0'}
                              value={valObj.keterangan}
                              onChange={(e) => handleEkskulChange(selectedSiswaEkskul, ek.id, 'keterangan', e.target.value)}
                              placeholder={valObj.predikat === '0' ? '-' : 'Deskripsi capaian ekskul...'}
                              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-400 outline-none focus:border-indigo-500"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          SUB-TAB 3: PRESTASI SISWA (PSAS / PSAT / PSAJ)
      ========================================================= */}
      {selectedClassId && activeSubTab === 'prestasi' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Form Tambah Prestasi */}
          <div className="lg:col-span-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm h-fit">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 pb-3 mb-4 border-b border-slate-100">
              <Trophy size={16} className="text-amber-500" /> Tambah Prestasi Siswa
            </h3>

            <form onSubmit={handleAddAchievement} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Pilih Siswa</label>
                <select
                  value={newAchievement.siswa_id}
                  onChange={(e) => setNewAchievement({ ...newAchievement, siswa_id: e.target.value })}
                  className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                  required
                >
                  <option value="">-- Pilih Siswa --</option>
                  {homeroomRows.map(s => (
                    <option key={s.siswa_id} value={s.siswa_id}>
                      {s.nama_siswa} ({s.nis})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Jenis Prestasi</label>
                <select
                  value={newAchievement.jenis_prestasi}
                  onChange={(e) => setNewAchievement({ ...newAchievement, jenis_prestasi: e.target.value })}
                  className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl outline-none focus:bg-white focus:border-indigo-500"
                >
                  <option value="Akademik">Akademik</option>
                  <option value="Non-Akademik">Non-Akademik</option>
                  <option value="Keagamaan / Tahfidz">Keagamaan / Tahfidz</option>
                  <option value="Olahraga">Olahraga</option>
                  <option value="Seni & Budaya">Seni &amp; Budaya</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Keterangan / Kejuaraan</label>
                <textarea
                  rows="3"
                  value={newAchievement.keterangan}
                  onChange={(e) => setNewAchievement({ ...newAchievement, keterangan: e.target.value })}
                  placeholder="Contoh: Juara 1 Lomba Pidato Bahasa Inggris Tingkat Kabupaten"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl outline-none focus:bg-white focus:border-indigo-500 resize-none"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={addingAchievement}
                className="w-full py-2.5 bg-indigo-900 hover:bg-indigo-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition"
              >
                <Plus size={15} /> {addingAchievement ? 'Menambahkan...' : 'Simpan Prestasi'}
              </button>
            </form>
          </div>

          {/* Tabel Daftar Prestasi Kelas */}
          <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/70 flex justify-between items-center">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Daftar Prestasi Siswa Kelas {currentClassObj?.nama_kelas}</h3>
                <p className="text-xs text-slate-500">Data prestasi otomatis dicetak pada Raport PSAS, PSAT, dan PSAJ.</p>
              </div>
              <button
                type="button"
                onClick={() => fetchAllClassKewalian(true)}
                className="text-xs text-slate-500 hover:text-indigo-600 font-bold flex items-center gap-1"
              >
                <RefreshCw size={13} /> Muat Data Ulang
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                    <th className="p-3.5 text-center w-12">No</th>
                    <th className="p-3.5">Nama Siswa</th>
                    <th className="p-3.5">Jenis Prestasi</th>
                    <th className="p-3.5">Keterangan</th>
                    <th className="p-3.5 text-center w-20">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {achievements.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="p-10 text-center text-slate-400">
                        Belum ada data prestasi tercatat untuk kelas ini.
                      </td>
                    </tr>
                  ) : (
                    achievements.map((item, idx) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="p-3.5 text-center text-slate-500">{idx + 1}</td>
                        <td className="p-3.5">
                          <p className="font-bold text-slate-800">{item.nama_siswa}</p>
                          <p className="text-[11px] text-slate-400">NIS: {item.nis || '-'}</p>
                        </td>
                        <td className="p-3.5">
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            {item.jenis_prestasi}
                          </span>
                        </td>
                        <td className="p-3.5 text-xs text-slate-700">{item.keterangan}</td>
                        <td className="p-3.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteAchievement(item.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                            title="Hapus Prestasi"
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DataKewalian;