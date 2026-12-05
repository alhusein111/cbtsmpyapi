import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Clock, Calendar, CheckCircle2, PlayCircle, 
  LayoutGrid, List, BookOpen, Calculator, FlaskConical, 
  Globe, FileText, Activity, RefreshCw,
  Landmark, BookText, Palette, Dumbbell, Monitor, 
  MessageSquare, BookMarked, Languages, Users, Heart, XCircle,
  Wifi, WifiOff, Lock, RotateCcw, CloudUpload, Send,
  Search, ChevronLeft, ChevronRight, Download, CheckCircle,
  FolderDown, X, Sparkles, ShieldCheck
} from 'lucide-react';
import api from '../../api/axiosConfig';
import { toast } from 'sonner';
import Swal from 'sweetalert2';
import { io } from 'socket.io-client';

const fixImageUrl = (imagePath) => {
  if (!imagePath) return '';
  if (imagePath.startsWith('http') || imagePath.startsWith('data:image')) return imagePath;
  const backendUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, '') || '';
  return imagePath.startsWith('/') ? `${backendUrl}${imagePath}` : `${backendUrl}/uploads/soal/${imagePath}`;
};

const fixHTMLContent = (html) => {
  if (!html) return '';
  const backendUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, '') || '';
  return html.replace(/src="(\/[^"]+)"/g, `src="${backendUrl}$1"`);
};

// Simpan gambar soal ke Cache API browser (kapasitas besar, aman untuk Chromebook) + preload memori
const preloadAndCacheExamImages = async (daftarSoal) => {
  if (!Array.isArray(daftarSoal)) return;
  const urls = new Set();
  daftarSoal.forEach((item) => {
    if (item.soal?.gambar_soal) urls.add(fixImageUrl(item.soal.gambar_soal));
    if (item.soal?.teks_soal) {
      const matches = fixHTMLContent(item.soal.teks_soal).match(/src="([^"]+)"/g) || [];
      matches.forEach((m) => urls.add(m.replace(/^src="|"/g, '')));
    }
    (item.pilihan || []).forEach((p) => {
      if (p.gambar_opsi) urls.add(fixImageUrl(p.gambar_opsi));
      if (p.gambar_kiri) urls.add(fixImageUrl(p.gambar_kiri));
      if (p.gambar_kanan) urls.add(fixImageUrl(p.gambar_kanan));
    });
  });

  const urlList = Array.from(urls).filter(Boolean);
  urlList.forEach((url) => {
    const img = new Image();
    img.src = url;
  });

  if ('caches' in window && urlList.length > 0) {
    try {
      const cache = await caches.open('cbt-media-cache-v1');
      await Promise.allSettled(
        urlList.map(async (url) => {
          const hit = await cache.match(url);
          if (!hit) {
            const resp = await fetch(url, { mode: 'cors' });
            if (resp.ok) await cache.put(url, resp);
          }
        })
      );
    } catch (e) {
      // Abaikan jika browser membatasi Cache API di mode incognito
    }
  }
};

const StudentDashboard = () => {
  const navigate = useNavigate();

  // 1. Parsing Data Siswa
  const rawUser = localStorage.getItem('user');
  const userObj = rawUser ? JSON.parse(rawUser) : null;

  const studentData = {
    nama: userObj?.nama || userObj?.name || 'Nama Siswa',
    nis: userObj?.nis || '-',
    nisn: userObj?.nisn || '-',
    no_peserta: userObj?.no_peserta || userObj?.nomor_peserta || '-',
    kelas_nama: userObj?.kelas?.nama_kelas || userObj?.nama_kelas || userObj?.kelas || '-',
    kelas_id: userObj?.kelas_id || 1,
    id: userObj?.id || userObj?.siswa_id || null
  };

  // Namespace terisolasi per siswa (mencegah bentrok pada Chromebook / HP pinjaman)
  const DASHBOARD_CACHE_KEY = `cbt_dashboard_cache_${studentData.id || 'guest'}`;
  const WEEKLY_CACHE_KEY = `cbt_weekly_cache_${studentData.id || 'guest'}`;

  // State Utama
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [viewMode, setViewMode] = useState('card');
  const [exams, setExams] = useState([]);
  const [completedExams, setCompletedExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isSyncingVault, setIsSyncingVault] = useState(false);

  // State Pra-Unduh Soal & Popup Seminggu Penuh
  const [downloadingIds, setDownloadingIds] = useState({});
  const [vaultRevision, setVaultRevision] = useState(0);
  const [showWeeklyModal, setShowWeeklyModal] = useState(false);
  const [weeklyExams, setWeeklyExams] = useState([]);
  const [loadingWeekly, setLoadingWeekly] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({
    active: false,
    current: 0,
    total: 0,
    currentMapel: ''
  });

  // State Filter & Paginasi Riwayat
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Pembersih otomatis memori lokal usang (agar Chromebook yang dipakai bergantian tetap ringan)
  useEffect(() => {
    try {
      const now = Date.now();
      const maxAgeMs = 8 * 24 * 60 * 60 * 1000; // 8 hari
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('cbt_vault_')) {
          const item = JSON.parse(localStorage.getItem(key) || 'null');
          if (!item || !item.allQuestions?.length) {
            localStorage.removeItem(key);
            return;
          }
          const hasUnsynced = Array.isArray(item.dirtyIds) && item.dirtyIds.length > 0;
          if (!hasUnsynced && item.updatedAt && now - item.updatedAt > maxAgeMs) {
            localStorage.removeItem(key);
          }
        }
      });
    } catch (e) {}
  }, []);

  // Evaluasi status waktu secara real-time berdasarkan jam lokal perangkat
  const getComputedTimeStatus = useCallback((exam) => {
    if (!exam.tanggal_ujian || !exam.waktu_mulai) {
      return exam.status_waktu || 'Bisa Dikerjakan';
    }

    try {
      const datePart = typeof exam.tanggal_ujian === 'string'
        ? exam.tanggal_ujian.split('T')[0]
        : new Date(exam.tanggal_ujian).toISOString().split('T')[0];

      const [year, month, day] = datePart.split('-').map(Number);
      const [startH, startM, startS = 0] = String(exam.waktu_mulai).split(':').map(Number);
      const startDt = new Date(year, month - 1, day, startH, startM, startS);

      if (currentTime < startDt) return 'Belum Waktunya';

      if (exam.waktu_selesai) {
        const [endH, endM, endS = 59] = String(exam.waktu_selesai).split(':').map(Number);
        const endDt = new Date(year, month - 1, day, endH, endM, endS);
        if (currentTime > endDt) return 'Waktu Habis';
      }

      return 'Bisa Dikerjakan';
    } catch (e) {
      return exam.status_waktu || 'Bisa Dikerjakan';
    }
  }, [currentTime]);

  // Helper membaca vault lokal dengan validasi ketat kepemilikan siswaId & examId
  const getLocalVaultSummary = useCallback((examId) => {
    if (!studentData.id || !examId) return null;
    try {
      const raw = localStorage.getItem(`cbt_vault_${examId}_${studentData.id}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);

      // Validasi isolasi akun: tolak jika bukan milik siswa yang sedang login
      if (parsed.siswaId && String(parsed.siswaId) !== String(studentData.id)) {
        return null;
      }

      if (!parsed || !Array.isArray(parsed.allQuestions) || parsed.allQuestions.length === 0) {
        return null;
      }

      const totalSoal = parsed.allQuestions.length;
      const answersObj = parsed.answersMap || {};
      const terjawab = Object.values(answersObj).filter(
        (ans) => ans && (ans.opsi_id !== null || (ans.jawaban_matching !== null && String(ans.jawaban_matching).trim() !== ''))
      ).length;
      const dirtyIds = Array.isArray(parsed.dirtyIds) ? parsed.dirtyIds : [];

      return {
        studentExamId: parsed.studentExamId,
        totalSoal,
        terjawab,
        dirtyCount: dirtyIds.length,
        dirtyIds,
        answersMap: answersObj,
        isPrefetchedOnly: Boolean(parsed.isPrefetchedOnly) && terjawab === 0,
        pendingLock: Boolean(parsed.pendingLock),
        updatedAt: parsed.updatedAt
      };
    } catch (e) {
      return null;
    }
  }, [studentData.id, vaultRevision]);

  // ============================================================================
  // UNDUH / PERBARUI 1 PAKET SOAL MAPEL (MERGE AMAN TANPA HAPUS JAWABAN LAMA)
  // ============================================================================
  const downloadSingleExamPackage = useCallback(async (exam, silent = false) => {
    if (!navigator.onLine) {
      if (!silent) toast.error('Perangkat sedang offline! Sambungkan ke internet untuk mengunduh soal.');
      return false;
    }

    if (getComputedTimeStatus(exam) === 'Waktu Habis') {
      if (!silent) toast.error('Waktu ujian sudah berakhir. Paket soal tidak dapat diunduh.');
      return false;
    }

    setDownloadingIds((prev) => ({ ...prev, [exam.id]: true }));

    try {
      const res = await api.get(`/api/student/exam/${exam.id}/prefetch`, { timeout: 25000 });

      if (res.data?.success) {
        const dataExam = res.data.data;
        const daftarSoal = dataExam.daftar_soal || [];
        const VAULT_KEY = `cbt_vault_${exam.id}_${studentData.id}`;

        // Pertahankan jawaban lokal milik siswa yang sama jika sebelumnya sudah ada
        const existingRaw = localStorage.getItem(VAULT_KEY);
        const existingVault = existingRaw ? JSON.parse(existingRaw) : null;
        const isSameOwner = existingVault && (!existingVault.siswaId || String(existingVault.siswaId) === String(studentData.id));

        const mergedAnswersMap = {};
        daftarSoal.forEach((item) => {
          const qId = item.soal.id;
          const prevAns = isSameOwner ? existingVault?.answersMap?.[qId] : null;
          mergedAnswersMap[qId] = prevAns || {
            question_id: qId,
            opsi_id: item.jawaban_tersimpan?.opsi_id || null,
            jawaban_matching: item.jawaban_tersimpan?.jawaban_matching || null,
            is_doubt: item.ragu_ragu ? 1 : 0
          };
        });

        localStorage.setItem(
          VAULT_KEY,
          JSON.stringify({
            siswaId: studentData.id,
            examId: Number(exam.id),
            studentExamId: dataExam.student_exam_id,
            tanggal_ujian: dataExam.tanggal_ujian || exam.tanggal_ujian || null,
            waktu_mulai: dataExam.waktu_mulai || exam.waktu_mulai || null,
            waktu_selesai: dataExam.waktu_selesai || exam.waktu_selesai || null,
            infoUjian: {
              jenis_ujian: dataExam.jenis_ujian || exam.nama_ujian || 'CBT Arena',
              nama_mapel: dataExam.nama_mapel || exam.nama_mapel || 'Ujian Aktif'
            },
            infoSiswa: {
              nama: dataExam.nama_siswa || studentData.nama,
              identitas: dataExam.nis || dataExam.no_peserta || studentData.nis,
              kelas: dataExam.kelas || studentData.kelas_nama
            },
            allQuestions: daftarSoal,
            answersMap: mergedAnswersMap,
            durasiTotal: dataExam.durasi_total || (exam.durasi * 60),
            sisaWaktu: isSameOwner && existingVault?.sisaWaktu ? existingVault.sisaWaktu : (dataExam.sisa_waktu || (exam.durasi * 60)),
            minWorkTime: (dataExam.min_work_time ?? exam.min_work_time ?? 0) * 60,
            waktuBerjalan: isSameOwner ? (existingVault?.waktuBerjalan || 0) : 0,
            nomorAktif: isSameOwner ? (existingVault?.nomorAktif || 1) : 1,
            dirtyIds: isSameOwner ? (existingVault?.dirtyIds || []) : [],
            isPrefetchedOnly: isSameOwner && existingVault ? Boolean(existingVault.isPrefetchedOnly) : true,
            updatedAt: Date.now()
          })
        );

        await preloadAndCacheExamImages(daftarSoal);
        setVaultRevision((v) => v + 1);

        if (!silent) {
          toast.success(`Paket soal ${exam.nama_mapel} (${daftarSoal.length} soal) berhasil diunduh!`);
        }
        return true;
      } else {
        if (!silent) toast.error(res.data?.message || `Gagal mengunduh soal ${exam.nama_mapel}.`);
        return false;
      }
    } catch (error) {
      if (!silent) {
        toast.error(error.response?.data?.message || `Gagal mengunduh soal ${exam.nama_mapel}.`);
      }
      return false;
    } finally {
      setDownloadingIds((prev) => ({ ...prev, [exam.id]: false }));
    }
  }, [studentData, getComputedTimeStatus]);

  // ============================================================================
  // AMBIL DAFTAR UJIAN SEMINGGU PENUH & BUKA POPUP DOWNLOAD
  // ============================================================================
  const fetchWeeklyExams = useCallback(async () => {
    try {
      setLoadingWeekly(true);
      const res = await api.get('/api/student/exams/weekly');
      if (res.data?.success) {
        const list = Array.isArray(res.data.data) ? res.data.data : [];
        setWeeklyExams(list);
        localStorage.setItem(WEEKLY_CACHE_KEY, JSON.stringify(list));
      }
    } catch (error) {
      const cached = localStorage.getItem(WEEKLY_CACHE_KEY);
      if (cached) {
        setWeeklyExams(JSON.parse(cached));
      } else {
        toast.error('Gagal mengambil daftar jadwal ujian 1 minggu.');
      }
    } finally {
      setLoadingWeekly(false);
    }
  }, [WEEKLY_CACHE_KEY]);

  const handleOpenWeeklyModal = () => {
    setShowWeeklyModal(true);
    fetchWeeklyExams();
  };

  // Download Semua Soal Seminggu Sekaligus dengan Progress Bar Animasi
  const handleBulkDownloadWeekly = async (forceRedownloadAll = false) => {
    if (!navigator.onLine) {
      toast.error('Perangkat sedang offline! Sambungkan ke internet terlebih dahulu.');
      return;
    }

    const targets = weeklyExams.filter((ex) => {
      if (ex.status_pengerjaan === 'Selesai' || ex.status_pengerjaan === 'Terkunci') return false;
      if (Number(ex.jumlah_soal || 0) === 0) return false;
      if (getComputedTimeStatus(ex) === 'Waktu Habis') return false;
      if (forceRedownloadAll) return true;
      return !getLocalVaultSummary(ex.id);
    });

    if (targets.length === 0) {
      toast.info('Semua paket soal ujian aktif minggu ini sudah terunduh di perangkat.');
      return;
    }

    setBulkProgress({
      active: true,
      current: 0,
      total: targets.length,
      currentMapel: targets[0]?.nama_mapel || ''
    });

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < targets.length; i++) {
      const targetExam = targets[i];
      setBulkProgress({
        active: true,
        current: i,
        total: targets.length,
        currentMapel: targetExam.nama_mapel
      });

      const ok = await downloadSingleExamPackage(targetExam, true);
      if (ok) {
        successCount++;
      } else {
        failCount++;
      }

      setBulkProgress({
        active: true,
        current: i + 1,
        total: targets.length,
        currentMapel: targetExam.nama_mapel
      });
    }

    setTimeout(() => {
      setBulkProgress({ active: false, current: 0, total: 0, currentMapel: '' });
      setVaultRevision((v) => v + 1);

      if (successCount > 0 && failCount === 0) {
        toast.success(`${successCount} paket soal berhasil diunduh dan siap dikerjakan offline!`);
      } else if (successCount > 0 && failCount > 0) {
        toast.warning(`${successCount} paket soal berhasil diunduh, ${failCount} mapel gagal.`);
      } else if (failCount > 0) {
        toast.error(`Gagal mengunduh ${failCount} paket soal. Periksa koneksi atau log server.`);
      }
    }, 450);
  };

  // Sinkronkan antrean jawaban lokal yang tertunda jika koneksi tersedia
  const syncPendingVaults = useCallback(async (examList) => {
    if (!navigator.onLine || !studentData.id || !Array.isArray(examList)) return;

    let syncedAny = false;
    setIsSyncingVault(true);

    try {
      for (const exam of examList) {
        const vault = getLocalVaultSummary(exam.id);
        if (!vault || !vault.studentExamId) continue;

        if (exam.status_pengerjaan === 'Selesai') {
          localStorage.removeItem(`cbt_vault_${exam.id}_${studentData.id}`);
          continue;
        }

        if (vault.pendingLock) {
          try {
            await api.post('/api/student/exam/lock-ujian', { student_exam_id: vault.studentExamId });
            localStorage.removeItem(`cbt_vault_${exam.id}_${studentData.id}`);
            syncedAny = true;
            continue;
          } catch (e) {}
        }

        if (vault.dirtyCount > 0) {
          const batchPayload = vault.dirtyIds
            .map((qId) => vault.answersMap[qId])
            .filter(Boolean);

          if (batchPayload.length > 0) {
            try {
              const res = await api.put('/api/student/exam/sync-answers', {
                student_exam_id: vault.studentExamId,
                answers: batchPayload,
                last_question_id: batchPayload[batchPayload.length - 1]?.question_id
              });

              if (res.data?.success) {
                const raw = localStorage.getItem(`cbt_vault_${exam.id}_${studentData.id}`);
                if (raw) {
                  const parsed = JSON.parse(raw);
                  parsed.dirtyIds = [];
                  localStorage.setItem(`cbt_vault_${exam.id}_${studentData.id}`, JSON.stringify(parsed));
                }
                syncedAny = true;
              }
            } catch (e) {}
          }
        }
      }

      if (syncedAny) {
        setVaultRevision((v) => v + 1);
        toast.success('Jawaban lokal yang tertunda berhasil disinkronkan ke server!');
      }
    } finally {
      setIsSyncingVault(false);
    }
  }, [studentData.id, getLocalVaultSummary]);

  // Listener Online / Offline Browser
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      toast.success('Koneksi internet kembali terhubung.');
      syncPendingVaults(exams);
    };
    const handleOffline = () => {
      setIsOnline(false);
      toast.warning('Perangkat dalam mode offline. Ujian yang sudah diunduh tetap siap dikerjakan.');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [exams, syncPendingVaults]);

  // Listener Socket Force Logout (Terisolasi ketat per studentData.id)
  useEffect(() => {
    if (!studentData.id) return;

    const backendUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
    const socket = io(backendUrl);

    socket.emit('student:join', { siswa_id: studentData.id });

    const eventName = `force_logout:${studentData.id}`;

    const handleForceLogout = () => {
      localStorage.removeItem('token');
      localStorage.removeItem('user');

      Swal.fire({
        icon: 'warning',
        title: 'Sesi Berakhir!',
        text: 'Device Anda telah di-reset oleh Admin. Silakan login kembali.',
        confirmButtonText: 'OK',
        allowOutsideClick: false
      }).then(() => {
        navigate('/login', { replace: true });
      });
    };

    socket.on(eventName, handleForceLogout);

    return () => {
      socket.off(eventName, handleForceLogout);
      socket.disconnect();
    };
  }, [navigate, studentData.id]);

  // Real-time Clock Engine
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch Data Ujian
  const fetchDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      const response = await api.get('/api/student/exams');

      if (response.data && response.data.success) {
        const responseData = response.data.data || {};

        const jadwalArray = Array.isArray(responseData.jadwal_aktif) ? responseData.jadwal_aktif : [];
        const mappedExams = jadwalArray.map((exam) => ({
          ...exam,
          id: exam.id,
          nama_ujian: exam.nama_ujian || 'Ujian CBT',
          min_work_time: exam.min_work_time || 0,
          is_done: exam.status_pengerjaan === 'Selesai',
          is_locked: exam.status_pengerjaan === 'Terkunci',
          is_in_progress: exam.status_pengerjaan === 'Mengerjakan',
          status_waktu: exam.status_waktu
        }));

        const riwayatArray = Array.isArray(responseData.riwayat_ujian) ? responseData.riwayat_ujian : [];
        const mappedRiwayat = riwayatArray.map((log) => ({
          id: log.log_id,
          subject: log.subject || 'Tidak Diketahui',
          type: log.type || '-',
          date: log.date,
          status: log.status
        }));

        setExams(mappedExams);
        setCompletedExams(mappedRiwayat);

        localStorage.setItem(
          DASHBOARD_CACHE_KEY,
          JSON.stringify({
            siswaId: studentData.id,
            exams: mappedExams,
            completedExams: mappedRiwayat,
            savedAt: Date.now()
          })
        );

        await syncPendingVaults(mappedExams);
      } else {
        setExams([]);
        setCompletedExams([]);
      }
    } catch (error) {
      if (error.response && error.response.status === 401 && error.response.data?.forceLogout) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        Swal.fire({
          icon: 'warning',
          title: 'Sesi Berakhir!',
          text: 'Sesi login telah di-reset oleh Admin. Silakan login kembali.',
          confirmButtonText: 'OK',
          allowOutsideClick: false
        }).then(() => {
          navigate('/login', { replace: true });
        });
        return;
      }

      const cachedRaw = localStorage.getItem(DASHBOARD_CACHE_KEY);
      if (!error.response && cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (!cached.siswaId || String(cached.siswaId) === String(studentData.id)) {
          setExams(cached.exams || []);
          setCompletedExams(cached.completedExams || []);
          setIsOnline(false);
          toast.info('Menampilkan jadwal ujian tersimpan di perangkat (Mode Offline).');
        }
      } else {
        console.error('Gagal memuat data ujian:', error);
        toast.error('Gagal mengambil data dashboard.');
        setExams([]);
        setCompletedExams([]);
      }
    } finally {
      setLoading(false);
    }
  }, [navigate, DASHBOARD_CACHE_KEY, studentData.id, syncPendingVaults]);

  useEffect(() => {
    fetchDashboardData();
    fetchWeeklyExams();
  }, [fetchDashboardData, fetchWeeklyExams]);

  // Pastikan mode penyelamat koneksi Android dimatikan saat kembali ke Dashboard normal
  useEffect(() => {
    try {
      if (window.AndroidCBT && typeof window.AndroidCBT.setNetworkRescueMode === 'function') {
        window.AndroidCBT.setNetworkRescueMode(false);
      }
    } catch (e) {}
  }, []);

  const handleStartExam = (exam, submitPending = false) => {
    if (submitPending) {
      try {
        if (window.AndroidCBT && typeof window.AndroidCBT.setNetworkRescueMode === 'function') {
          window.AndroidCBT.setNetworkRescueMode(true);
        }
      } catch (e) {}
    }
    navigate(submitPending ? `/cbt-arena/${exam.id}?submitPending=1` : `/cbt-arena/${exam.id}`);
  };

  const getSubjectTheme = (mapelName) => {
    if (!mapelName) return { icon: FileText, color: 'from-slate-600 to-slate-800', bg: 'bg-slate-100', text: 'text-slate-600' };

    const name = mapelName.toLowerCase();

    if (name.includes('agama') || name.includes('pai'))
      return { icon: Heart, color: 'from-emerald-500 to-green-600', bg: 'bg-emerald-50', text: 'text-emerald-600' };
    if (name.includes('pancasila') || name.includes('kewarganegaraan') || name.includes('pkn'))
      return { icon: Landmark, color: 'from-red-500 to-rose-600', bg: 'bg-red-50', text: 'text-red-600' };
    if (name.includes('indonesia'))
      return { icon: BookText, color: 'from-orange-400 to-amber-500', bg: 'bg-orange-50', text: 'text-orange-600' };
    if (name.includes('matematika') || name.includes('mtk'))
      return { icon: Calculator, color: 'from-blue-500 to-indigo-600', bg: 'bg-blue-50', text: 'text-blue-600' };
    if (name.includes('ipa') || name.includes('alam') || name.includes('sains'))
      return { icon: FlaskConical, color: 'from-teal-400 to-emerald-500', bg: 'bg-teal-50', text: 'text-teal-600' };
    if (name.includes('ips') || name.includes('sosial') || name.includes('sejarah'))
      return { icon: Globe, color: 'from-purple-500 to-violet-600', bg: 'bg-purple-50', text: 'text-purple-600' };
    if (name.includes('inggris'))
      return { icon: Languages, color: 'from-indigo-400 to-blue-500', bg: 'bg-indigo-50', text: 'text-indigo-600' };
    if (name.includes('seni') || name.includes('budaya'))
      return { icon: Palette, color: 'from-pink-500 to-fuchsia-600', bg: 'bg-pink-50', text: 'text-pink-600' };
    if (name.includes('jasmani') || name.includes('olahraga') || name.includes('pjok') || name.includes('kesehatan'))
      return { icon: Dumbbell, color: 'from-amber-500 to-orange-600', bg: 'bg-amber-50', text: 'text-amber-600' };
    if (name.includes('informatika') || name.includes('komputer') || name.includes('tik'))
      return { icon: Monitor, color: 'from-cyan-500 to-blue-600', bg: 'bg-cyan-50', text: 'text-cyan-600' };
    if (name.includes('sunda'))
      return { icon: MessageSquare, color: 'from-lime-500 to-green-600', bg: 'bg-lime-50', text: 'text-lime-600' };
    if (name.includes("qur'an") || name.includes('quran') || name.includes('hadits'))
      return { icon: BookMarked, color: 'from-yellow-400 to-amber-500', bg: 'bg-yellow-50', text: 'text-yellow-600' };
    if (name.includes('arab'))
      return { icon: BookOpen, color: 'from-sky-400 to-blue-500', bg: 'bg-sky-50', text: 'text-sky-600' };
    if (name.includes('bimbingan') || name.includes('konseling') || name.includes('bk'))
      return { icon: Users, color: 'from-rose-400 to-pink-500', bg: 'bg-rose-50', text: 'text-rose-600' };

    return { icon: FileText, color: 'from-slate-600 to-slate-800', bg: 'bg-slate-100', text: 'text-slate-600' };
  };

  const visibleExams = exams;

  // Hitung statistik unduhan mingguan untuk lencana tombol di dashboard
  const weeklyDownloadStats = React.useMemo(() => {
    const activeWeekly = weeklyExams.filter(
      (ex) =>
        ex.status_pengerjaan !== 'Selesai' &&
        ex.status_pengerjaan !== 'Terkunci' &&
        Number(ex.jumlah_soal || 0) > 0 &&
        getComputedTimeStatus(ex) !== 'Waktu Habis'
    );
    const downloadedCount = activeWeekly.filter((ex) => Boolean(getLocalVaultSummary(ex.id))).length;
    return {
      total: activeWeekly.length,
      downloaded: downloadedCount
    };
  }, [weeklyExams, getLocalVaultSummary, getComputedTimeStatus]);

  // --- LOGIKA PENCARIAN & PAGINASI RIWAYAT ---
  const filteredExams = completedExams.filter((log) => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return true;
    return (
      (log.subject || '').toLowerCase().includes(term) ||
      (log.type || '').toLowerCase().includes(term) ||
      (log.status || '').toLowerCase().includes(term)
    );
  });

  const totalItems = filteredExams.length;
  const limit = itemsPerPage === 'semua' ? totalItems || 1 : itemsPerPage;
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  const startIndex = (currentPage - 1) * limit;
  const endIndex = Math.min(startIndex + limit, totalItems);
  const currentExams = filteredExams.slice(startIndex, endIndex);

  const handleSearchChange = (e) => {
    setSearchTerm(e.target.value);
    setCurrentPage(1);
  };

  const handleLimitChange = (e) => {
    const val = e.target.value;
    setItemsPerPage(val === 'semua' ? 'semua' : Number(val));
    setCurrentPage(1);
  };

  // ============================================================================
  // RENDER TOMBOL AKSI DI CARD & TABLE
  // ============================================================================
  const renderExamActionButtons = (exam, vault, compact = false) => {
    const isLocked = exam.is_locked || vault?.pendingLock;
    const isDownloading = Boolean(downloadingIds[exam.id]);
    const computedStatusWaktu = getComputedTimeStatus(exam);
    const isExpired = computedStatusWaktu === 'Waktu Habis';

    // Siswa dianggap benar-benar sudah mengerjakan jika status di server 'Mengerjakan'
    // atau di vault lokal bukan sekadar hasil pra-unduh (isPrefetchedOnly === false)
    const isActuallyInProgress =
      !exam.is_done &&
      !isLocked &&
      (exam.is_in_progress || (vault && !vault.isPrefetchedOnly));

    if (exam.is_done) {
      return compact ? (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold whitespace-nowrap">
          <CheckCircle2 size={14} /> Selesai
        </span>
      ) : (
        <button
          disabled
          className="w-full py-2.5 sm:py-3 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl font-bold flex items-center justify-center gap-2 cursor-not-allowed text-xs sm:text-sm"
        >
          <CheckCircle2 size={16} /> Selesai Dikerjakan
        </button>
      );
    }

    if (isLocked) {
      return compact ? (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold whitespace-nowrap">
          <Lock size={13} /> Terkunci
        </span>
      ) : (
        <button
          disabled
          className="w-full py-2.5 sm:py-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl font-bold flex items-center justify-center gap-2 cursor-not-allowed text-xs sm:text-sm"
        >
          <Lock size={16} /> Terkunci • Lapor Pengawas
        </button>
      );
    }

    // Jika waktu jadwal sudah berakhir:
    // - Bila siswa sudah sempat mengerjakan (terputus sebelum selesai), beri tombol "Kirim Jawaban Tertunda"
    // - Bila siswa belum pernah mulai (belum unduh / baru pra-unduh), kunci sebagai "Waktu Ujian Berakhir"
    if (isExpired) {
      if (isActuallyInProgress) {
        return compact ? (
          <button
            onClick={() => handleStartExam(exam, true)}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm whitespace-nowrap"
          >
            <Send size={13} /> Kirim Jawaban Tertunda
          </button>
        ) : (
          <button
            onClick={() => handleStartExam(exam, true)}
            className="w-full py-2.5 sm:py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm shadow-amber-200 transition-all text-xs sm:text-sm"
          >
            <Send size={16} /> Kirim Jawaban Tertunda {vault ? `(${vault.terjawab}/${vault.totalSoal})` : ''}
          </button>
        );
      }

      return compact ? (
        <span className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-50 text-rose-600 rounded-lg text-xs font-bold whitespace-nowrap">
          <XCircle size={13} /> Waktu Habis
        </span>
      ) : (
        <button
          disabled
          className="w-full py-2.5 sm:py-3 bg-rose-50 text-rose-600 rounded-xl font-bold flex items-center justify-center gap-2 cursor-not-allowed text-xs sm:text-sm"
        >
          <XCircle size={16} /> Waktu Ujian Berakhir
        </button>
      );
    }

    // Tombol Download HANYA muncul jika soal BELUM terunduh di perangkat dan waktu ujian belum habis
    const renderDownloadButtonIfNeeded = () => {
      if (vault) return null;

      return compact ? (
        <button
          type="button"
          onClick={() => downloadSingleExamPackage(exam, false)}
          disabled={!isOnline || isDownloading}
          title={isOnline ? 'Download Paket Soal Sebelum Ujian' : 'Butuh koneksi internet untuk download soal'}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold transition-colors whitespace-nowrap shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Download size={13} className={isDownloading ? 'animate-bounce' : ''} />
          <span>{isDownloading ? 'Mengunduh...' : 'Download Soal'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => downloadSingleExamPackage(exam, false)}
          disabled={!isOnline || isDownloading}
          className="w-full py-2.5 px-3 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Download size={15} className={isDownloading ? 'animate-bounce' : ''} />
          <span>
            {isDownloading
              ? 'Mengunduh Paket Soal...'
              : isOnline
              ? 'Download Soal'
              : 'Offline • Butuh Internet untuk Unduh'}
          </span>
        </button>
      );
    };

    const renderMainAction = () => {
      if (computedStatusWaktu === 'Belum Waktunya') {
        return compact ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs font-semibold whitespace-nowrap">
            <Clock size={13} /> Mulai {exam.waktu_mulai ? exam.waktu_mulai.substring(0, 5) : '-'}
          </span>
        ) : (
          <button
            disabled
            className="w-full py-2.5 sm:py-3 bg-slate-100 text-slate-500 rounded-xl font-bold flex items-center justify-center gap-2 cursor-not-allowed text-xs sm:text-sm"
          >
            <Clock size={16} /> Mulai Pukul {exam.waktu_mulai ? exam.waktu_mulai.substring(0, 5) : '-'} WIB
          </button>
        );
      }

      if (isActuallyInProgress) {
        return compact ? (
          <button
            onClick={() => handleStartExam(exam, false)}
            className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm whitespace-nowrap"
          >
            <RotateCcw size={13} /> Lanjutkan
          </button>
        ) : (
          <button
            onClick={() => handleStartExam(exam, false)}
            className="w-full py-2.5 sm:py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm shadow-amber-200 transition-all text-xs sm:text-sm"
          >
            <RotateCcw size={16} /> Lanjutkan Ujian {vault ? `(${vault.terjawab}/${vault.totalSoal})` : ''}
          </button>
        );
      }

      return compact ? (
        <button
          onClick={() => handleStartExam(exam, false)}
          className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm whitespace-nowrap"
        >
          <PlayCircle size={13} /> Mulai
        </button>
      ) : (
        <button
          onClick={() => handleStartExam(exam, false)}
          className="w-full py-2.5 sm:py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm hover:shadow-indigo-200 transition-all text-xs sm:text-sm"
        >
          <PlayCircle size={16} /> Mulai Ujian
        </button>
      );
    };

    if (compact) {
      return (
        <div className="flex items-center justify-center gap-2">
          {renderDownloadButtonIfNeeded()}
          {renderMainAction()}
        </div>
      );
    }

    return (
      <div className="space-y-2">
        {renderDownloadButtonIfNeeded()}
        {renderMainAction()}
      </div>
    );
  };

  const bulkProgressPct = bulkProgress.total > 0
    ? Math.round((bulkProgress.current / bulkProgress.total) * 100)
    : 0;

  return (
    <div className="bg-slate-50 min-h-screen pb-14 font-sans">
      
      {/* --- TOP BAR --- */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex justify-between items-center sticky top-0 z-40 shadow-sm gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="bg-indigo-600 p-2 rounded-xl text-white shrink-0 shadow-sm">
            <Activity size={18} />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-base sm:text-lg tracking-tight text-slate-800 truncate">CBT Arena</h1>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {isOnline ? (
            <div className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 px-2.5 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold">
              <Wifi size={13} className="shrink-0" />
              <span className="hidden md:inline">{isSyncingVault ? 'Menyinkronkan...' : 'Online'}</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 bg-amber-50 border border-amber-300 text-amber-800 px-2.5 py-1.5 rounded-full text-[11px] sm:text-xs font-bold">
              <WifiOff size={13} className="shrink-0 text-amber-600" />
              <span>Offline</span>
            </div>
          )}

          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-full text-slate-600 text-[11px] sm:text-xs font-medium">
            <Clock size={13} className="text-indigo-500 hidden sm:block shrink-0" />
            <span className="hidden lg:inline">
              {currentTime.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })} •
            </span>
            <span className="font-mono font-bold text-indigo-700">
              {currentTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          </div>

          <button
            onClick={() => {
              fetchDashboardData();
              fetchWeeklyExams();
            }}
            disabled={loading || isSyncingVault}
            title="Perbarui Jadwal & Sinkronkan Jawaban"
            className="inline-flex items-center gap-1.5 text-indigo-600 hover:text-white hover:bg-indigo-600 px-3 py-1.5 rounded-full font-semibold transition-all duration-200 shadow-sm border border-indigo-200 bg-indigo-50/50 disabled:opacity-50 text-xs"
          >
            <RefreshCw size={14} className={loading || isSyncingVault ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* BANNER MODE OFFLINE */}
      {!isOnline && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-center text-xs sm:text-sm text-amber-900 font-medium flex items-center justify-center gap-2">
          <WifiOff size={16} className="text-amber-600 shrink-0" />
          <span>
            Perangkat dalam mode offline. Mata pelajaran yang bertanda <strong>Soal Terunduh</strong> tetap dapat dikerjakan saat jam ujian tiba.
          </span>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-5 sm:mt-8 space-y-8">
        
        {/* --- PROFIL HEADER --- */}
        <div className="bg-linear-to-r from-indigo-900 via-indigo-800 to-slate-900 rounded-2xl p-5 sm:p-8 text-white shadow-lg relative overflow-hidden">
          <div className="absolute top-0 right-0 opacity-10 pointer-events-none">
            <Globe size={280} className="-mt-10 -mr-10" />
          </div>
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div>
              <p className="text-indigo-200 font-semibold tracking-wider mb-1 text-[11px] sm:text-xs uppercase">
                Selamat Datang di Portal Ujian
              </p>
              <h2 className="text-xl sm:text-3xl font-black mb-5 leading-tight break-words">
                {studentData.nama}
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 max-w-2xl">
                <div className="bg-white/10 backdrop-blur-md border border-white/15 px-3.5 py-2.5 rounded-xl">
                  <p className="text-[10px] text-indigo-200 uppercase font-bold tracking-wider">NIS / NISN</p>
                  <p className="font-mono text-xs sm:text-sm font-semibold mt-0.5 truncate">
                    {studentData.nis} / {studentData.nisn}
                  </p>
                </div>
                <div className="bg-white/10 backdrop-blur-md border border-white/15 px-3.5 py-2.5 rounded-xl">
                  <p className="text-[10px] text-indigo-200 uppercase font-bold tracking-wider">No. Peserta</p>
                  <p className="font-mono text-xs sm:text-sm font-bold mt-0.5 truncate">
                    {studentData.no_peserta}
                  </p>
                </div>
                <div className="bg-white/10 backdrop-blur-md border border-white/15 px-3.5 py-2.5 rounded-xl">
                  <p className="text-[10px] text-indigo-200 uppercase font-bold tracking-wider">Kelas</p>
                  <p className="font-mono text-xs sm:text-sm font-bold mt-0.5 truncate">
                    {studentData.kelas_nama}
                  </p>
                </div>
              </div>
            </div>

            {/* TOMBOL UTAMA: DOWNLOAD SOAL SEMINGGU PENUH */}
            <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-4 sm:p-5 lg:max-w-xs w-full space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-200">
                  Persiapan Offline
                </span>
                {weeklyDownloadStats.total > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                    {weeklyDownloadStats.downloaded}/{weeklyDownloadStats.total} Terunduh
                  </span>
                )}
              </div>
              <p className="text-xs text-indigo-100 leading-relaxed">
                Unduh seluruh paket soal ujian selama 1 minggu penuh sebelum masuk ke ruang kelas.
              </p>
              <button
                type="button"
                onClick={handleOpenWeeklyModal}
                className="w-full py-2.5 px-4 bg-white hover:bg-indigo-50 text-indigo-900 font-extrabold text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
              >
                <FolderDown size={17} className="text-indigo-600 shrink-0" />
                <span>Download Soal (1 Minggu)</span>
              </button>
            </div>
          </div>
        </div>

        {/* --- EXAM ARENA SECTION (JADWAL HARI INI) --- */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h3 className="text-lg sm:text-xl font-bold text-slate-800">Jadwal Ujian Hari Ini</h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Pastikan status kartu bertanda <strong className="text-emerald-700">Soal Terunduh</strong> sebelum waktu ujian dimulai.
              </p>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                type="button"
                onClick={handleOpenWeeklyModal}
                className="px-3 py-2 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <FolderDown size={14} />
                <span>Paket 1 Minggu</span>
              </button>

              <div className="flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
                <button
                  onClick={() => setViewMode('card')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold transition-all ${
                    viewMode === 'card' ? 'bg-indigo-50 text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <LayoutGrid size={14} /> Kartu
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold transition-all ${
                    viewMode === 'table' ? 'bg-indigo-50 text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <List size={14} /> Tabel
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 py-12 text-center text-sm text-slate-400 animate-pulse font-medium">
              Memuat jadwal ujian aktif...
            </div>
          ) : visibleExams.length === 0 ? (
            <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-8 sm:p-12 text-center flex flex-col items-center justify-center">
              <div className="w-14 h-14 bg-slate-50 rounded-full flex items-center justify-center mb-3">
                <Clock size={28} className="text-slate-300" />
              </div>
              <p className="text-base font-bold text-slate-700">Tidak ada jadwal ujian untuk hari ini.</p>
              <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-md leading-relaxed">
                Anda tetap dapat mengunduh paket soal untuk jadwal hari berikutnya melalui tombol <strong>Download Soal (1 Minggu)</strong>.
              </p>
            </div>
          ) : viewMode === 'card' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
              {visibleExams.map((exam) => {
                const theme = getSubjectTheme(exam.nama_mapel);
                const Icon = theme.icon;
                const vault = getLocalVaultSummary(exam.id);
                const progressPct = vault ? Math.round((vault.terjawab / vault.totalSoal) * 100) : 0;

                return (
                  <div
                    key={exam.id}
                    className={`bg-white rounded-2xl border shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col h-full group ${
                      exam.is_locked || vault?.pendingLock
                        ? 'border-rose-300'
                        : vault && !exam.is_done
                        ? 'border-emerald-400 ring-1 ring-emerald-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className={`h-2 w-full bg-linear-to-r ${theme.color}`}></div>
                    <div className="p-5 flex-1 flex flex-col">
                      <div className="flex justify-between items-start gap-2 mb-3">
                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${theme.bg} ${theme.text} group-hover:scale-105 transition-transform`}>
                          <Icon size={22} />
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          <span className="bg-slate-100 text-slate-600 text-[10px] font-bold px-2.5 py-1 rounded-md uppercase tracking-wider">
                            {exam.nama_ujian}
                          </span>

                          {/* CIRI JELAS UNTUK PENGAWAS BAHWA SOAL SUDAH TERUNDUH */}
                          {vault && !exam.is_done && (
                            <span className="inline-flex items-center gap-1 bg-emerald-600 text-white text-[10px] font-bold px-2.5 py-1 rounded-full shadow-sm">
                              <ShieldCheck size={12} /> Soal Terunduh ({vault.totalSoal} Soal)
                            </span>
                          )}
                        </div>
                      </div>

                      <h4 className="text-base sm:text-lg font-extrabold text-slate-800 leading-snug line-clamp-2">
                        {exam.nama_mapel}
                      </h4>

                      <div className="space-y-2 mt-3 flex-1">
                        <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-600">
                          <Calendar size={14} className="text-slate-400 shrink-0" />
                          <span>{new Date(exam.tanggal_ujian).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-600">
                          <Clock size={14} className="text-slate-400 shrink-0" />
                          <span>
                            {exam.waktu_mulai ? exam.waktu_mulai.substring(0, 5) : '-'} - {exam.waktu_selesai ? exam.waktu_selesai.substring(0, 5) : '-'} WIB
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-600">
                          <Activity size={14} className="text-slate-400 shrink-0" />
                          <span>Durasi {exam.durasi} Menit (Min: {exam.min_work_time}m)</span>
                        </div>
                      </div>

                      {/* STATUS PROGRES LOKAL JIKA SUDAH MULAI MENJAWAB */}
                      {vault && !vault.isPrefetchedOnly && !exam.is_done && (
                        <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                          <div className="flex justify-between items-center text-[11px] font-semibold">
                            <span className="text-slate-600">
                              Progres Lokal: <strong className="text-slate-800">{vault.terjawab}/{vault.totalSoal}</strong> soal
                            </span>
                            <span className="text-indigo-700 font-bold">{progressPct}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-500 transition-all duration-300"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                          {vault.dirtyCount > 0 && (
                            <p className="text-[10px] text-amber-700 font-semibold flex items-center gap-1 pt-0.5">
                              <CloudUpload size={12} /> {vault.dirtyCount} jawaban menunggu sinkron ke server
                            </p>
                          )}
                        </div>
                      )}

                      <div className="mt-5 pt-4 border-t border-slate-100">
                        {renderExamActionButtons(exam, vault, false)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden animate-in fade-in duration-500">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm whitespace-nowrap">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px] font-bold">
                    <tr>
                      <th className="px-4 sm:px-6 py-3.5">Mata Pelajaran</th>
                      <th className="px-4 sm:px-6 py-3.5">Jenis Ujian</th>
                      <th className="px-4 sm:px-6 py-3.5">Jadwal & Waktu</th>
                      <th className="px-4 sm:px-6 py-3.5">Durasi</th>
                      <th className="px-4 sm:px-6 py-3.5">Status Perangkat</th>
                      <th className="px-4 sm:px-6 py-3.5 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleExams.map((exam) => {
                      const theme = getSubjectTheme(exam.nama_mapel);
                      const Icon = theme.icon;
                      const vault = getLocalVaultSummary(exam.id);

                      return (
                        <tr key={exam.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-4 sm:px-6 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${theme.bg} ${theme.text}`}>
                                <Icon size={16} />
                              </div>
                              <span className="font-bold text-slate-800 text-xs sm:text-sm">{exam.nama_mapel}</span>
                            </div>
                          </td>
                          <td className="px-4 sm:px-6 py-3.5 font-medium text-slate-600 text-xs sm:text-sm">{exam.nama_ujian}</td>
                          <td className="px-4 sm:px-6 py-3.5 text-slate-600 text-xs sm:text-sm">
                            <div>{new Date(exam.tanggal_ujian).toLocaleDateString('id-ID')}</div>
                            <span className="font-mono text-[11px] text-slate-400">
                              {exam.waktu_mulai ? exam.waktu_mulai.substring(0, 5) : '-'} - {exam.waktu_selesai ? exam.waktu_selesai.substring(0, 5) : '-'} WIB
                            </span>
                          </td>
                          <td className="px-4 sm:px-6 py-3.5 font-medium text-slate-600 text-xs sm:text-sm">{exam.durasi} Menit</td>
                          <td className="px-4 sm:px-6 py-3.5">
                            {vault && !exam.is_done ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-600 text-white shadow-xs">
                                <ShieldCheck size={12} /> Soal Terunduh ({vault.totalSoal})
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">Belum diunduh</span>
                            )}
                          </td>
                          <td className="px-4 sm:px-6 py-3.5 text-center">
                            {renderExamActionButtons(exam, vault, true)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* --- RECENT COMPLETED LOGS DENGAN PENCARIAN & PAGINASI --- */}
        <div className="pt-6 sm:pt-8 border-t border-slate-200">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-800">Riwayat Ujian</h3>
              <p className="text-xs text-slate-500">Daftar ujian yang telah diselesaikan atau terkunci.</p>
            </div>

            <div className="w-full sm:w-72 relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari mapel, jenis, atau status..."
                value={searchTerm}
                onChange={handleSearchChange}
                className="w-full pl-9 pr-4 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px] font-bold">
                  <tr>
                    <th className="px-4 sm:px-6 py-3.5">Mata Pelajaran</th>
                    <th className="px-4 sm:px-6 py-3.5">Jenis</th>
                    <th className="px-4 sm:px-6 py-3.5">Tanggal</th>
                    <th className="px-4 sm:px-6 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {currentExams.length === 0 ? (
                    <tr>
                      <td colSpan="4" className="px-4 sm:px-6 py-8 text-center text-slate-400 text-xs sm:text-sm">
                        {searchTerm ? 'Data riwayat yang dicari tidak ditemukan.' : 'Belum ada riwayat ujian yang diselesaikan atau terkunci.'}
                      </td>
                    </tr>
                  ) : (
                    currentExams.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-4 sm:px-6 py-3.5 font-bold text-slate-800 text-xs sm:text-sm">
                          {log.subject}
                        </td>
                        <td className="px-4 sm:px-6 py-3.5 text-slate-600 text-xs sm:text-sm">
                          {log.type}
                        </td>
                        <td className="px-4 sm:px-6 py-3.5 text-slate-600 text-xs sm:text-sm">
                          {log.date ? new Date(log.date).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) : '-'}
                        </td>
                        <td className="px-4 sm:px-6 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] sm:text-[11px] font-bold uppercase rounded-full border ${
                              log.status?.toLowerCase() === 'selesai'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : log.status?.toLowerCase() === 'terkunci'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {totalItems > 0 && (
              <div className="px-4 py-3 sm:px-6 border-t border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center text-xs sm:text-sm text-slate-600">
                  <span>Menampilkan</span>
                  <select
                    value={itemsPerPage}
                    onChange={handleLimitChange}
                    className="mx-2 border border-slate-200 bg-slate-50 rounded-lg px-2 py-1 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value="semua">Semua</option>
                  </select>
                  <span>
                    data ({totalItems === 0 ? 0 : startIndex + 1} - {endIndex} dari {totalItems})
                  </span>
                </div>

                <div className="flex items-center gap-1 text-xs sm:text-sm">
                  <button
                    onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                    disabled={currentPage === 1}
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent transition-colors"
                  >
                    <ChevronLeft size={16} />
                  </button>

                  <span className="px-3 py-1 rounded-lg bg-slate-800 text-white font-bold text-xs">
                    Hal {currentPage} / {totalPages}
                  </span>

                  <button
                    onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                    disabled={currentPage === totalPages}
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent transition-colors"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================
          POPUP KHUSUS DOWNLOAD PAKET SOAL SEMINGGU PENUH
         ======================================================================== */}
      {showWeeklyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            
            {/* Header Modal */}
            <div className="px-5 py-4 bg-linear-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2.5 bg-white/15 rounded-xl shrink-0">
                  <FolderDown size={20} className="text-sky-300" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base sm:text-lg leading-tight truncate">
                    Pusat Unduhan Soal Ujian (1 Minggu)
                  </h3>
                  <p className="text-xs text-indigo-200 truncate">
                    Peserta: {studentData.nama} • Kelas {studentData.kelas_nama}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={bulkProgress.active}
                onClick={() => setShowWeeklyModal(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition disabled:opacity-40"
              >
                <X size={20} />
              </button>
            </div>

            {/* Banner Aksi Download Semua + Progress Bar Animasi */}
            <div className="p-4 sm:p-5 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs sm:text-sm text-slate-600">
                  Status Terunduh:{' '}
                  <strong className="text-indigo-700">
                    {weeklyDownloadStats.downloaded} dari {weeklyDownloadStats.total} Mata Pelajaran
                  </strong>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!isOnline || bulkProgress.active || loadingWeekly || weeklyDownloadStats.total === 0}
                    onClick={() => handleBulkDownloadWeekly(false)}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download size={15} />
                    <span>Download Semua Soal</span>
                  </button>

                  {weeklyDownloadStats.downloaded > 0 && (
                    <button
                      type="button"
                      disabled={!isOnline || bulkProgress.active || loadingWeekly}
                      onClick={() => handleBulkDownloadWeekly(true)}
                      className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <RefreshCw size={14} />
                      <span>Download Ulang Semua</span>
                    </button>
                  )}
                </div>
              </div>

              {/* PROGRESS BAR ANIMASI */}
              {bulkProgress.active && (
                <div className="p-3.5 bg-white rounded-xl border border-indigo-200 shadow-xs space-y-2 animate-in fade-in duration-200">
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span className="text-indigo-700 flex items-center gap-1.5 truncate">
                      <Sparkles size={14} className="animate-spin shrink-0" />
                      <span className="truncate">Mengunduh: {bulkProgress.currentMapel}...</span>
                    </span>
                    <span className="text-slate-700 shrink-0 ml-2">
                      {bulkProgress.current}/{bulkProgress.total} ({bulkProgressPct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-linear-to-r from-indigo-500 via-sky-500 to-emerald-500 transition-all duration-300 animate-pulse rounded-full"
                      style={{ width: `${Math.max(bulkProgressPct, 8)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Daftar Mapel Seminggu Penuh */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3">
              {loadingWeekly ? (
                <div className="py-10 text-center text-sm text-slate-400 animate-pulse font-medium">
                  Memuat jadwal ujian 1 minggu ke depan...
                </div>
              ) : weeklyExams.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Tidak ada jadwal ujian aktif dalam 7 hari ke depan.
                </div>
              ) : (
                weeklyExams.map((exam) => {
                  const theme = getSubjectTheme(exam.nama_mapel);
                  const Icon = theme.icon;
                  const vault = getLocalVaultSummary(exam.id);
                  const isDownloading = Boolean(downloadingIds[exam.id]);
                  const isDoneOrLocked = exam.status_pengerjaan === 'Selesai' || exam.status_pengerjaan === 'Terkunci';
                  const hasNoQuestions = Number(exam.jumlah_soal || 0) === 0;
                  const isExpired = getComputedTimeStatus(exam) === 'Waktu Habis';

                  return (
                    <div
                      key={exam.id}
                      className={`p-3.5 sm:p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                        vault
                          ? 'bg-emerald-50/40 border-emerald-200'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${theme.bg} ${theme.text}`}>
                          <Icon size={19} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="font-bold text-slate-800 text-sm leading-snug break-words">
                              {exam.nama_mapel}
                            </h4>
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-600 uppercase">
                              {exam.nama_ujian}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                            <span className="inline-flex items-center gap-1">
                              <Calendar size={12} />
                              {new Date(exam.tanggal_ujian).toLocaleDateString('id-ID', {
                                weekday: 'short',
                                day: 'numeric',
                                month: 'short'
                              })}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock size={12} />
                              {exam.waktu_mulai ? exam.waktu_mulai.substring(0, 5) : '-'} WIB
                            </span>
                            <span className="font-semibold text-slate-600">
                              {exam.jumlah_soal || 0} Soal
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Status & Tombol Download / Download Ulang */}
                      <div className="flex items-center justify-end gap-2 shrink-0">
                        {isDoneOrLocked ? (
                          <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-600">
                            {exam.status_pengerjaan}
                          </span>
                        ) : isExpired ? (
                          <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-50 text-rose-600 border border-rose-200">
                            Waktu Berakhir
                          </span>
                        ) : hasNoQuestions ? (
                          <span className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            Soal Belum Tersedia
                          </span>
                        ) : vault ? (
                          <>
                            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800">
                              <CheckCircle size={13} /> Terunduh
                            </span>
                            <button
                              type="button"
                              disabled={!isOnline || isDownloading || bulkProgress.active}
                              onClick={() => downloadSingleExamPackage(exam, false)}
                              title="Download ulang untuk mengambil pembaruan soal dari guru"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 transition disabled:opacity-50"
                            >
                              <RefreshCw size={12} className={isDownloading ? 'animate-spin' : ''} />
                              <span>{isDownloading ? 'Memperbarui...' : 'Download Ulang'}</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={!isOnline || isDownloading || bulkProgress.active}
                            onClick={() => downloadSingleExamPackage(exam, false)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-xs transition disabled:opacity-50"
                          >
                            <Download size={13} className={isDownloading ? 'animate-bounce' : ''} />
                            <span>{isDownloading ? 'Mengunduh...' : 'Download'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer Modal */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Catatan: Tombol <strong>Download Ulang</strong> memperbarui soal tanpa menghapus jawaban tersimpan.
              </span>
              <button
                type="button"
                disabled={bulkProgress.active}
                onClick={() => setShowWeeklyModal(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl transition disabled:opacity-40 w-full sm:w-auto"
              >
                Selesai & Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentDashboard;