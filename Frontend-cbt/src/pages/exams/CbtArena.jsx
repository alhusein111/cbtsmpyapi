import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Clock, AlertTriangle, LogOut, CheckCircle2, ChevronLeft, ChevronRight, 
  Play, Info, Wifi, WifiOff, RefreshCw, CloudCheck, CloudUpload, ShieldAlert, Send,
  AlignLeft, Eraser
} from 'lucide-react';
import api from '../../api/axiosConfig';
import { toast } from 'sonner';
import Swal from 'sweetalert2';
import { io } from 'socket.io-client';

// === HELPER FUNCTIONS ===
const stripHtml = (html) => {
  if (!html) return "";
  let tmp = document.createElement("DIV");
  tmp.innerHTML = html;
  return tmp.textContent || tmp.innerText || "";
};

const normalizeSoalType = (rawType) => {
  const type = String(rawType || '').trim().toLowerCase();
  if (type === 'essay' || type === 'esai' || type === 'uraian') return 'essay';
  if (type === 'menjodohkan' || type === 'matching' || type === 'mj') return 'menjodohkan';
  if (type === 'bs' || type === 'benar_salah' || type === 'benarsalah' || type === 'benar-salah') return 'bs';
  return 'pg';
};

const isQuestionAnswered = (qItem, ans) => {
  if (!ans) return false;
  const qType = normalizeSoalType(qItem?.tipe_soal || qItem?.soal?.tipe_soal);
  if (qType === 'essay' || qType === 'menjodohkan') {
    return (
      ans.jawaban_matching !== null &&
      ans.jawaban_matching !== undefined &&
      String(ans.jawaban_matching).trim() !== ''
    );
  }
  return ans.opsi_id !== null && ans.opsi_id !== undefined;
};

const countWordsAndChars = (text) => {
  const raw = String(text || '');
  const trimmed = raw.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  return { words, chars: raw.length };
};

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

// Jembatan ke Android WebView untuk membuka sementara gembok Kiosk Mode saat butuh menyambungkan Wi-Fi/Hotspot
const setAndroidRescueMode = (enabled) => {
  try {
    if (window.AndroidCBT && typeof window.AndroidCBT.setNetworkRescueMode === 'function') {
      window.AndroidCBT.setNetworkRescueMode(Boolean(enabled));
    }
  } catch (e) {
    // Abaikan jika dibuka dari browser non-Android
  }
};

// Cek apakah jadwal pada paket soal lokal sudah melewati batas waktu selesai
const isScheduleExpiredLocal = (scheduleObj) => {
  if (!scheduleObj?.tanggal_ujian || !scheduleObj?.waktu_selesai) return false;
  try {
    const datePart = typeof scheduleObj.tanggal_ujian === 'string'
      ? scheduleObj.tanggal_ujian.split('T')[0]
      : new Date(scheduleObj.tanggal_ujian).toISOString().split('T')[0];
    const [year, month, day] = datePart.split('-').map(Number);
    const [endH, endM, endS = 59] = String(scheduleObj.waktu_selesai).split(':').map(Number);
    const endDt = new Date(year, month - 1, day, endH, endM, endS);
    return new Date() > endDt;
  } catch (e) {
    return false;
  }
};

// Preload semua gambar soal & opsi agar tetap muncul meski koneksi terputus
const preloadExamImages = (daftarSoal) => {
  if (!Array.isArray(daftarSoal)) return;
  const urls = new Set();
  daftarSoal.forEach(item => {
    if (item.soal?.gambar_soal) urls.add(fixImageUrl(item.soal.gambar_soal));
    if (item.soal?.teks_soal) {
      const matches = fixHTMLContent(item.soal.teks_soal).match(/src="([^"]+)"/g) || [];
      matches.forEach(m => urls.add(m.replace(/^src="|"/g, '')));
    }
    (item.pilihan || []).forEach(p => {
      if (p.gambar_opsi) urls.add(fixImageUrl(p.gambar_opsi));
      if (p.gambar_kiri) urls.add(fixImageUrl(p.gambar_kiri));
      if (p.gambar_kanan) urls.add(fixImageUrl(p.gambar_kanan));
    });
  });
  urls.forEach(url => {
    if (url) {
      const img = new Image();
      img.src = url;
    }
  });
};

const BASE_URL = import.meta.env.VITE_API_URL;
const socket = io(BASE_URL, { autoConnect: true, reconnection: true });

const CbtArena = () => {
  const { examId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const isSubmitPendingParam = searchParams.get('submitPending') === '1';

  const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
  const siswaId = storedUser?.id || storedUser?.siswa_id || 'guest';
  const VAULT_KEY = `cbt_vault_${examId}_${siswaId}`; 

  // === STATE LOBBY & INFORMASI HEADER ===
  const [isInLobby, setIsInLobby] = useState(!isSubmitPendingParam);
  const [isPendingSubmitMode, setIsPendingSubmitMode] = useState(isSubmitPendingParam);
  const [isDownloadingExam, setIsDownloadingExam] = useState(false);
  const [infoUjian, setInfoUjian] = useState({ jenis_ujian: 'CBT Arena', nama_mapel: 'Ujian Aktif' });
  const [infoSiswa, setInfoSiswa] = useState({ nama: 'Nama Siswa', identitas: 'NIS/No', kelas: '' });

  // === STATE PAKET SOAL LOKAL (OFFLINE-FIRST) ===
  const [studentExamId, setStudentExamId] = useState(null);
  const [allQuestions, setAllQuestions] = useState([]);
  const [answersMap, setAnswersMap] = useState({});
  const [nomorAktif, setNomorAktif] = useState(1);

  // State UI soal yang sedang tampil
  const [soalAktif, setSoalAktif] = useState(null);
  const [pilihan, setPilihan] = useState([]);
  const [jawabanTersimpan, setJawabanTersimpan] = useState(null);
  const [jawabanText, setJawabanText] = useState('');
  const [raguRagu, setRaguRagu] = useState(false);

  // Ref selalu menyimpan state terbaru jawaban aktif (anti-hilang saat submit/timeout mendadak)
  const latestActiveAnswerRef = useRef({
    questionId: null,
    qType: 'pg',
    opsiId: null,
    textValue: '',
    isDoubt: false
  });

  useEffect(() => {
    latestActiveAnswerRef.current = {
      questionId: soalAktif?.id || null,
      qType: normalizeSoalType(soalAktif?.tipe_soal || soalAktif?.jenis_soal),
      opsiId: jawabanTersimpan,
      textValue: jawabanText,
      isDoubt: raguRagu
    };
  }, [soalAktif, jawabanTersimpan, jawabanText, raguRagu]);

  // === STATE KONEKSI & ANTREAN SYNC ===
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [syncStatus, setSyncStatus] = useState('synced'); // 'synced' | 'syncing' | 'offline' | 'pending'
  const [pendingCount, setPendingCount] = useState(0);
  const dirtyIdsRef = useRef(new Set());
  const syncTimerRef = useRef(null);
  const isSyncingRef = useRef(false);

  // === STATE KHUSUS MENJODOHKAN (MJ) ===
  const [leftOptions, setLeftOptions] = useState([]);
  const [rightOptions, setRightOptions] = useState([]);
  const [mjMatches, setMjMatches] = useState([]);
  const [activeKiri, setActiveKiri] = useState(null);
  const containerMjRef = useRef(null);
  const [linesMj, setLinesMj] = useState([]);
  const rightOrderCacheRef = useRef({});
  const matchColors = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6'];

  // === STATE WAKTU & TIMER ===
  const [durasiTotal, setDurasiTotal] = useState(7200);
  const [sisaWaktu, setSisaWaktu] = useState(7200);
  const [minWorkTime, setMinWorkTime] = useState(1800);
  const [waktuBerjalan, setWaktuBerjalan] = useState(0);

  // === STATE KEAMANAN, MODAL SELESAI & RESCUE SUBMIT ===
  const [showModalSelesai, setShowModalSelesai] = useState(false);
  const [tokenKeluar, setTokenKeluar] = useState('');
  const [timeOutMode, setTimeOutMode] = useState(false);
  const [timeoutCountdown, setTimeoutCountdown] = useState(10);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLocked, setIsLocked] = useState(false);

  // Modal Penyelamat Koneksi saat Gagal Submit Akhir
  const [showRescueModal, setShowRescueModal] = useState(false);
  const [rescueForceFlag, setRescueForceFlag] = useState(false);
  const [rescueRetrySec, setRescueRetrySec] = useState(5);
  const rescuePayloadRef = useRef({ studentExamId: null, answersMap: null });

  // Sinkronkan mode penyelamat koneksi ke Android Native (buka gembok Kiosk sementara agar bisa tarik Wi-Fi/Hotspot)
  useEffect(() => {
    const shouldReleaseKiosk = showRescueModal || isPendingSubmitMode;
    setAndroidRescueMode(shouldReleaseKiosk);
  }, [showRescueModal, isPendingSubmitMode]);

  useEffect(() => {
    return () => {
      setAndroidRescueMode(false);
    };
  }, []);

  // Simpan snapshot terbaru ke LocalStorage setiap ada perubahan
  const persistVault = useCallback((override = {}) => {
    try {
      const currentRaw = localStorage.getItem(VAULT_KEY);
      const prev = currentRaw ? JSON.parse(currentRaw) : {};
      const nextPayload = {
        ...prev,
        studentExamId,
        infoUjian,
        infoSiswa,
        allQuestions,
        answersMap,
        durasiTotal,
        sisaWaktu,
        minWorkTime,
        waktuBerjalan,
        nomorAktif,
        dirtyIds: Array.from(dirtyIdsRef.current),
        updatedAt: Date.now(),
        ...override
      };
      localStorage.setItem(VAULT_KEY, JSON.stringify(nextPayload));
    } catch (e) {
      console.warn('Gagal menulis ke localStorage:', e);
    }
  }, [VAULT_KEY, studentExamId, infoUjian, infoSiswa, allQuestions, answersMap, durasiTotal, sisaWaktu, minWorkTime, waktuBerjalan, nomorAktif]);

  useEffect(() => {
    if (!isInLobby && !isPendingSubmitMode && studentExamId && allQuestions.length > 0) {
      persistVault();
    }
  }, [isInLobby, isPendingSubmitMode, studentExamId, allQuestions, answersMap, nomorAktif, persistVault]);

  // Cek KTP Aplikasi Android
  useEffect(() => {
    const userAgent = navigator.userAgent;
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
    const isAppCbt = userAgent.includes("APP_CBT_YAPI");

    if (isMobile && !isAppCbt) {
      Swal.fire({
        icon: 'warning',
        title: 'PERINGATAN',
        text: 'Harap gunakan Aplikasi Mobile CBT SMP YAPI untuk mengerjakan ujian di HP!',
        confirmButtonText: 'Mengerti',
        allowOutsideClick: false
      }).then(() => {
        navigate('/login', { replace: true });
      });
    }
  }, [navigate]);

  // Gabungkan ketikan aktif terakhir (khususnya Essay) ke map jawaban sebelum submit
  const buildMergedAnswersSnapshot = useCallback((baseMap = null) => {
    const merged = { ...(baseMap || answersMap || {}) };
    const active = latestActiveAnswerRef.current;
    if (active.questionId) {
      merged[active.questionId] = {
        question_id: active.questionId,
        opsi_id: (active.qType === 'pg' || active.qType === 'bs') ? active.opsiId : null,
        jawaban_matching: (active.qType === 'menjodohkan' || active.qType === 'essay') ? active.textValue : null,
        is_doubt: active.isDoubt ? 1 : 0
      };
    }
    return merged;
  }, [answersMap]);

  // ============================================================================
  // SYNC ENGINE: KIRIM ANTREAN JAWABAN SAAT ONLINE (LIVE KE MONITORING)
  // ============================================================================
  const flushSyncQueue = useCallback(async (customMap = null, customExamId = null) => {
    const targetExamId = customExamId || studentExamId;
    const mapSource = customMap || answersMap;
    const dirtyArray = Array.from(dirtyIdsRef.current);

    if (!targetExamId || dirtyArray.length === 0) {
      if (navigator.onLine) setSyncStatus('synced');
      return true;
    }

    if (!navigator.onLine) {
      setIsOnline(false);
      setSyncStatus('offline');
      setPendingCount(dirtyArray.length);
      return false;
    }

    if (isSyncingRef.current) return false;
    isSyncingRef.current = true;
    setSyncStatus('syncing');

    const batchPayload = dirtyArray
      .map(qId => mapSource[qId])
      .filter(Boolean);

    try {
      const res = await api.put('/api/student/exam/sync-answers', {
        student_exam_id: targetExamId,
        answers: batchPayload,
        last_question_id: batchPayload[batchPayload.length - 1]?.question_id
      }, { timeout: 10000 });

      if (res.data?.success) {
        dirtyArray.forEach(id => dirtyIdsRef.current.delete(id));
        setPendingCount(dirtyIdsRef.current.size);
        setIsOnline(true);
        setSyncStatus(dirtyIdsRef.current.size === 0 ? 'synced' : 'pending');
        persistVault({ dirtyIds: Array.from(dirtyIdsRef.current) });
        isSyncingRef.current = false;
        return true;
      }
      isSyncingRef.current = false;
      return false;
    } catch (err) {
      isSyncingRef.current = false;
      if (!err.response) {
        setIsOnline(false);
        setSyncStatus('offline');
      } else {
        setSyncStatus('pending');
      }
      setPendingCount(dirtyIdsRef.current.size);
      return false;
    }
  }, [studentExamId, answersMap, persistVault]);

  // Listener Online / Offline Browser + Auto Sync Periodik
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (!isPendingSubmitMode && !showRescueModal) {
        toast.success('Koneksi internet kembali terhubung! Menyinkronkan jawaban...');
        flushSyncQueue();
      }

      const vault = JSON.parse(localStorage.getItem(VAULT_KEY) || '{}');
      if (vault.pendingLock && vault.studentExamId) {
        api.post('/api/student/exam/lock-ujian', { student_exam_id: vault.studentExamId })
          .then(() => {
            localStorage.removeItem(VAULT_KEY);
          })
          .catch(() => {});
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
      if (!isPendingSubmitMode && !showRescueModal) {
        toast.warning('Koneksi internet terputus! Tenang, soal sudah di HP dan jawaban tersimpan otomatis secara lokal.');
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const periodicSync = setInterval(() => {
      if (navigator.onLine && !isPendingSubmitMode && !showRescueModal && dirtyIdsRef.current.size > 0) {
        flushSyncQueue();
      }
    }, 20000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(periodicSync);
    };
  }, [VAULT_KEY, flushSyncQueue, isPendingSubmitMode, showRescueModal]);

  const keluarUjianAman = useCallback(async () => {
    setAndroidRescueMode(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch (fsError) {}
    localStorage.removeItem('student_exam_id');
    localStorage.removeItem(VAULT_KEY);
    navigate('/dashboard', { replace: true });
  }, [VAULT_KEY, navigate]);

  // ============================================================================
  // SUBMIT UJIAN + MODAL PENYELAMAT KONEKSI (JIKA KUOTA HABIS / OFFLINE)
  // ============================================================================
  const submitUjianSelesai = useCallback(async (
    isForceSubmit = false,
    overrideAnswersMap = null,
    overrideExamId = null
  ) => {
    if (isSubmitting) return;

    if (!isForceSubmit && !tokenKeluar) {
      toast.error("Silakan masukkan Token Keluar dari pengawas!");
      return;
    }

    const effectiveExamId =
      overrideExamId ||
      rescuePayloadRef.current.studentExamId ||
      studentExamId;

    const rawMap =
      overrideAnswersMap ||
      rescuePayloadRef.current.answersMap ||
      answersMap;

    const effectiveMap = overrideAnswersMap
      ? rawMap
      : buildMergedAnswersSnapshot(rawMap);

    if (!effectiveExamId) {
      toast.error("ID sesi ujian tidak ditemukan.");
      return;
    }

    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);

    rescuePayloadRef.current = {
      studentExamId: effectiveExamId,
      answersMap: effectiveMap
    };

    persistVault({ answersMap: effectiveMap });

    setIsSubmitting(true);
    setRescueForceFlag(isForceSubmit);

    const allLocalAnswers = Object.values(effectiveMap || {});

    try {
      const res = await api.post('/api/student/exam/finish', {
        student_exam_id: effectiveExamId,
        token_keluar_input: isForceSubmit ? 'FORCE_SUBMIT' : tokenKeluar,
        keterangan: isForceSubmit ? 'Waktu Habis / Kirim Jawaban Tertunda' : 'Selesai Normal',
        final_answers: allLocalAnswers
      }, { timeout: 15000 });

      if (res.data.success || res.data.already_finished) {
        setShowRescueModal(false);
        setShowModalSelesai(false);
        toast.success(res.data.message || "Seluruh jawaban berhasil dikirim & ujian selesai!");
        keluarUjianAman();
      } else {
        toast.error(res.data.message || "Gagal menyelesaikan ujian!");
        setIsSubmitting(false);
      }
    } catch (error) {
      setIsSubmitting(false);

      // Jika error murni karena KONEKSI TERPUTUS / TIMEOUT (bukan salah token keluar)
      if (!error.response) {
        setAndroidRescueMode(true);
        setIsOnline(false);
        setSyncStatus('offline');
        setShowModalSelesai(false);
        setShowRescueModal(true);
        setRescueRetrySec(5);
        return;
      }

      const errorMsg = error.response?.data?.message || "Terjadi kesalahan pada server!";
      if (errorMsg.toLowerCase().includes("sudah diselesaikan") || errorMsg.toLowerCase().includes("selesai")) {
        keluarUjianAman();
      } else {
        toast.error(errorMsg);
      }
    }
  }, [isSubmitting, tokenKeluar, studentExamId, answersMap, buildMergedAnswersSnapshot, persistVault, keluarUjianAman]);

  // Auto-retry saat Modal Penyelamat Koneksi terbuka
  useEffect(() => {
    if (!showRescueModal || isSubmitting) return;

    const timer = setInterval(() => {
      setRescueRetrySec(prev => {
        if (prev <= 1) {
          if (navigator.onLine) {
            submitUjianSelesai(rescueForceFlag);
          }
          return 5;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [showRescueModal, isSubmitting, rescueForceFlag, submitUjianSelesai]);

  // ============================================================================
  // MULAI UJIAN & UNDUH PAKET SOAL SEKALIGUS
  // ============================================================================
  const handleMulaiKlik = async () => {
    const isAppCbt = navigator.userAgent.includes("APP_CBT_YAPI");
    try {
      if (!isAppCbt) {
        const elem = document.documentElement;
        if (elem.requestFullscreen) {
          await elem.requestFullscreen();
        }
      }
      setIsInLobby(false);
      initExam();
    } catch (err) {
      toast.error("Gagal masuk mode Fullscreen. Pastikan browser Anda mengizinkannya.");
    }
  };

  const initExam = useCallback(async () => {
    setIsDownloadingExam(true);
    const cachedRaw = localStorage.getItem(VAULT_KEY);
    let cachedVault = null;
    try {
      const parsed = cachedRaw ? JSON.parse(cachedRaw) : null;
      if (parsed && (!parsed.siswaId || String(parsed.siswaId) === String(siswaId))) {
        cachedVault = parsed;
      }
    } catch (e) {
      cachedVault = null;
    }

    // JALUR CEPAT (DIRECT FINISH): Jika masuk via "Kirim Jawaban Tertunda" (?submitPending=1)
    // dan vault lokal sudah menyimpan studentExamId + jawaban, langsung tembak /finish tanpa lewat /start!
    if (isSubmitPendingParam && cachedVault?.studentExamId) {
      setAndroidRescueMode(true);
      setIsPendingSubmitMode(true);
      setStudentExamId(cachedVault.studentExamId);
      setInfoUjian(cachedVault.infoUjian || infoUjian);
      setInfoSiswa(cachedVault.infoSiswa || infoSiswa);
      setAllQuestions(cachedVault.allQuestions || []);
      setAnswersMap(cachedVault.answersMap || {});
      setIsDownloadingExam(false);

      await submitUjianSelesai(true, cachedVault.answersMap || {}, cachedVault.studentExamId);
      return;
    }

    try {
      const resStart = await api.post('/api/student/exam/start', { exam_id: examId }, { timeout: 20000 });

      if (resStart.data.success) {
        const dataExam = resStart.data.data;
        const stdExamId = dataExam.student_exam_id;
        const daftarSoal = dataExam.daftar_soal || [];

        setStudentExamId(stdExamId);
        localStorage.setItem('student_exam_id', stdExamId);

        const uInfo = {
          jenis_ujian: dataExam.jenis_ujian || 'CBT Arena',
          nama_mapel: dataExam.nama_mapel || 'Ujian Aktif'
        };
        const sInfo = {
          nama: dataExam.nama_siswa || 'Siswa',
          identitas: dataExam.nis || dataExam.no_peserta || 'Peserta',
          kelas: dataExam.kelas || ''
        };
        setInfoUjian(uInfo);
        setInfoSiswa(sInfo);

        const sisa = dataExam.sisa_waktu !== undefined ? dataExam.sisa_waktu : 7200;
        const total = dataExam.durasi_total || (dataExam.durasi ? dataExam.durasi * 60 : 7200);
        const minWork = dataExam.min_work_time !== undefined ? dataExam.min_work_time * 60 : 1800;

        setSisaWaktu(sisa);
        setDurasiTotal(total);
        setMinWorkTime(minWork);
        setWaktuBerjalan(Math.max(0, total - sisa));

        // Bangun peta jawaban awal dari server
        const initialMap = {};
        daftarSoal.forEach((item) => {
          const qId = item.soal.id;
          initialMap[qId] = {
            question_id: qId,
            opsi_id: item.jawaban_tersimpan?.opsi_id || null,
            jawaban_matching: item.jawaban_tersimpan?.jawaban_matching || null,
            is_doubt: item.ragu_ragu ? 1 : 0
          };
        });

        // Gabungkan jawaban lokal milik siswa yang sama jika ada antrean belum terkirim
        if (cachedVault && String(cachedVault.studentExamId) === String(stdExamId) && cachedVault.answersMap) {
          const cachedDirty = Array.isArray(cachedVault.dirtyIds) ? cachedVault.dirtyIds : [];
          cachedDirty.forEach((qId) => {
            if (cachedVault.answersMap[qId]) {
              initialMap[qId] = cachedVault.answersMap[qId];
              dirtyIdsRef.current.add(qId);
            }
          });
        }

        setAllQuestions(daftarSoal);
        setAnswersMap(initialMap);

        // Jika waktu jadwal sudah habis (mode Kirim Jawaban Tertunda), langsung kirim seluruh jawaban & selesai!
        const scheduleEnded =
          isSubmitPendingParam ||
          Boolean(dataExam.schedule_expired) ||
          isScheduleExpiredLocal(dataExam);

        if (scheduleEnded) {
          setAndroidRescueMode(true);
          setIsPendingSubmitMode(true);
          if (document.fullscreenElement) {
            document.exitFullscreen?.().catch(() => {});
          }
          await submitUjianSelesai(true, initialMap, stdExamId);
          return;
        }

        let startNomor = 1;
        if (dataExam.last_question_id) {
          const found = daftarSoal.find((d) => d.soal.id === dataExam.last_question_id);
          if (found) startNomor = found.nomor_urut;
        }
        setNomorAktif(startNomor);

        localStorage.setItem(VAULT_KEY, JSON.stringify({
          siswaId,
          examId: Number(examId),
          studentExamId: stdExamId,
          tanggal_ujian: dataExam.tanggal_ujian || cachedVault?.tanggal_ujian || null,
          waktu_mulai: dataExam.waktu_mulai || cachedVault?.waktu_mulai || null,
          waktu_selesai: dataExam.waktu_selesai || cachedVault?.waktu_selesai || null,
          infoUjian: uInfo,
          infoSiswa: sInfo,
          allQuestions: daftarSoal,
          answersMap: initialMap,
          durasiTotal: total,
          sisaWaktu: sisa,
          minWorkTime: minWork,
          waktuBerjalan: Math.max(0, total - sisa),
          nomorAktif: startNomor,
          dirtyIds: Array.from(dirtyIdsRef.current),
          isPrefetchedOnly: false,
          updatedAt: Date.now()
        }));

        preloadExamImages(daftarSoal);

        if (dirtyIdsRef.current.size > 0) {
          setPendingCount(dirtyIdsRef.current.size);
          flushSyncQueue(initialMap, stdExamId);
        } else {
          setSyncStatus('synced');
        }
      }
    } catch (error) {
      // Fallback jika jaringan mati saat masuk ujian tetapi paket soal sudah diunduh di Dashboard
      if (!error.response && cachedVault && cachedVault.allQuestions?.length > 0) {
        const isFirstOfflineStart = Boolean(cachedVault.isPrefetchedOnly);
        const offlineScheduleExpired = isScheduleExpiredLocal(cachedVault);

        // Blokir jika waktu jadwal sudah habis dan siswa belum pernah mulai mengerjakan
        if (offlineScheduleExpired && isFirstOfflineStart && !isSubmitPendingParam) {
          toast.error('Waktu ujian telah berakhir! Anda tidak dapat memulai ujian yang sudah melewati batas jadwal.');
          if (document.fullscreenElement) document.exitFullscreen?.();
          navigate('/dashboard', { replace: true });
          return;
        }

        setStudentExamId(cachedVault.studentExamId);
        localStorage.setItem('student_exam_id', cachedVault.studentExamId);
        setInfoUjian(cachedVault.infoUjian || infoUjian);
        setInfoSiswa(cachedVault.infoSiswa || infoSiswa);
        setAllQuestions(cachedVault.allQuestions);
        setAnswersMap(cachedVault.answersMap || {});

        // Jika waktu jadwal sudah berakhir namun siswa memiliki sesi tertunda, langsung arahkan ke Rescue Submit
        if (offlineScheduleExpired || isSubmitPendingParam) {
          setAndroidRescueMode(true);
          setIsPendingSubmitMode(true);
          if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
          await submitUjianSelesai(true, cachedVault.answersMap || {}, cachedVault.studentExamId);
          return;
        }

        const totalDur = cachedVault.durasiTotal || 7200;
        const sisa = isFirstOfflineStart ? totalDur : (cachedVault.sisaWaktu || 3600);
        const berjalan = isFirstOfflineStart ? 0 : (cachedVault.waktuBerjalan || 0);

        setDurasiTotal(totalDur);
        setSisaWaktu(sisa);
        setMinWorkTime(cachedVault.minWorkTime || 0);
        setWaktuBerjalan(berjalan);
        setNomorAktif(cachedVault.nomorAktif || 1);
        (cachedVault.dirtyIds || []).forEach((id) => dirtyIdsRef.current.add(id));
        setPendingCount(dirtyIdsRef.current.size);
        setIsOnline(false);
        setSyncStatus('offline');

        localStorage.setItem(VAULT_KEY, JSON.stringify({
          ...cachedVault,
          siswaId,
          examId: Number(examId),
          isPrefetchedOnly: false,
          sisaWaktu: sisa,
          waktuBerjalan: berjalan,
          offlineStartedAt: cachedVault.offlineStartedAt || Date.now()
        }));

        toast.info('Memulai ujian menggunakan paket soal yang sudah diunduh (Mode Offline).');
      } else {
        setAndroidRescueMode(false);
        toast.error(error.response?.data?.message || "Gagal memuat paket soal ujian!");
        if (document.fullscreenElement) document.exitFullscreen?.();
        navigate('/dashboard', { replace: true });
      }
    } finally {
      setIsDownloadingExam(false);
    }
  }, [VAULT_KEY, siswaId, examId, isSubmitPendingParam, submitUjianSelesai, flushSyncQueue, navigate, infoUjian, infoSiswa]);

  // Jalankan otomatis initExam jika masuk dari tombol "Kirim Jawaban Tertunda"
  const autoPendingTriggeredRef = useRef(false);
  useEffect(() => {
    if (isSubmitPendingParam && !autoPendingTriggeredRef.current) {
      autoPendingTriggeredRef.current = true;
      initExam();
    }
  }, [isSubmitPendingParam, initExam]);

  // ============================================================================
  // RENDER SOAL AKTIF DARI MEMORI HP (0ms INSTANT, TANPA REQUEST SERVER)
  // ============================================================================
  useEffect(() => {
    if (isInLobby || isPendingSubmitMode || allQuestions.length === 0) return;

    const currentItem = allQuestions.find(q => q.nomor_urut === nomorAktif) || allQuestions[0];
    if (!currentItem) return;

    const qId = currentItem.soal.id;
    const currentTipe = currentItem.tipe_soal || 'PG';
    const normalizedType = normalizeSoalType(currentTipe);
    const savedAns = answersMap[qId] || {
      opsi_id: currentItem.jawaban_tersimpan?.opsi_id || null,
      jawaban_matching: currentItem.jawaban_tersimpan?.jawaban_matching || null,
      is_doubt: currentItem.ragu_ragu ? 1 : 0
    };

    setSoalAktif({ ...currentItem.soal, tipe_soal: currentTipe });
    setPilihan(currentItem.pilihan || []);
    setActiveKiri(null);
    setLinesMj([]);

    if (normalizedType === 'menjodohkan') {
      const kiri = (currentItem.pilihan || []).map(p => ({
        id: p.id,
        teks: p.kunci_kiri,
        gambar: p.gambar_kiri || p.gambar_opsi || p.gambar
      }));
      const kanan = (currentItem.pilihan || []).map(p => ({
        id: p.id,
        teks: p.kunci_kanan,
        gambar: p.gambar_kanan || p.gambar_opsi || p.gambar
      }));

      setLeftOptions(kiri);

      if (!rightOrderCacheRef.current[qId]) {
        rightOrderCacheRef.current[qId] = [...kanan].sort(() => Math.random() - 0.5);
      }
      setRightOptions(rightOrderCacheRef.current[qId]);

      let parsedMatches = [];
      const savedDb = savedAns.jawaban_matching || '';
      if (typeof savedDb === 'string' && savedDb.includes(':')) {
        const pairs = savedDb.split('|');
        pairs.forEach(pair => {
          const [tKiri, tKanan] = pair.split(':');
          const objKiri = kiri.find(k => stripHtml(k.teks) === stripHtml(tKiri));
          const objKanan = kanan.find(k => stripHtml(k.teks) === stripHtml(tKanan));
          if (objKiri && objKanan) {
            parsedMatches.push({ kiri: objKiri, kanan: objKanan });
          }
        });
      }
      setMjMatches(parsedMatches);
      setJawabanText(savedDb);
      setJawabanTersimpan(null);
    } else if (normalizedType === 'essay') {
      setJawabanTersimpan(null);
      setJawabanText(savedAns.jawaban_matching || '');
      setMjMatches([]);
    } else {
      setJawabanTersimpan(savedAns.opsi_id || null);
      setJawabanText('');
      setMjMatches([]);
    }

    setRaguRagu(savedAns.is_doubt === 1 || savedAns.is_doubt === true);
  }, [nomorAktif, allQuestions, isInLobby, isPendingSubmitMode]);

  // ============================================================================
  // KEAMANAN ANTI-CHEAT (NONAKTIF SAAT MODE KIRIM TERTUNDA / RESCUE KONEKSI)
  // ============================================================================
  useEffect(() => {
    if (isInLobby || isPendingSubmitMode || showRescueModal || isLocked || isSubmitting) return;

    const handlePelanggaran = async () => {
      setIsLocked(true);

      const forceExitFullscreen = async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
        } catch (err) {}
      };

      persistVault({ pendingLock: true });

      try {
        await api.post('/api/student/exam/lock-ujian', { student_exam_id: studentExamId }, { timeout: 6000 });
        localStorage.removeItem(VAULT_KEY);
      } catch (error) {
        console.warn("Pelanggaran dicatat lokal (mode offline):", error);
      }

      Swal.fire({
        icon: 'error',
        title: '🚫 PELANGGARAN TERDETEKSI!',
        text: 'Anda terdeteksi meminimize browser atau pindah tab. Ujian Anda telah dikunci oleh sistem. Silakan lapor Pengawas!',
        confirmButtonText: 'Keluar',
        allowOutsideClick: false
      }).then(async () => {
        await forceExitFullscreen();
        navigate('/login', { replace: true });
      });
    };

    const preventDefaultActions = (e) => e.preventDefault();
    const handleKeyDown = (e) => {
      if (
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && ['I', 'i', 'J', 'j', 'C', 'c'].includes(e.key)) ||
        (e.ctrlKey && ['U', 'u', 'C', 'c', 'V', 'v'].includes(e.key))
      ) {
        e.preventDefault();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        handlePelanggaran();
      }
    };

    const handleFullscreenChange = () => {
      const isAppCbt = navigator.userAgent.includes("APP_CBT_YAPI");
      if (!isAppCbt && !document.fullscreenElement && !timeOutMode && !isSubmitting) {
        handlePelanggaran();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden && !timeOutMode && !isSubmitting) {
        handlePelanggaran();
      }
    };

    const handleBlur = () => {
      if (!timeOutMode && !isSubmitting) {
        handlePelanggaran();
      }
    };

    const handleAndroidPelanggaran = () => {
      if (!timeOutMode && !isSubmitting) {
        handlePelanggaran();
      }
    };

    document.addEventListener('contextmenu', preventDefaultActions);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('pelanggaran_terdeteksi', handleAndroidPelanggaran);

    return () => {
      document.removeEventListener('contextmenu', preventDefaultActions);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('pelanggaran_terdeteksi', handleAndroidPelanggaran);
    };
  }, [isInLobby, isPendingSubmitMode, showRescueModal, timeOutMode, navigate, studentExamId, isLocked, isSubmitting, persistVault, VAULT_KEY]);

  // Garis Menjodohkan
  const updateLines = useCallback(() => {
    if (!containerMjRef.current || mjMatches.length === 0) {
      setLinesMj([]);
      return;
    }
    const containerRect = containerMjRef.current.getBoundingClientRect();
    const newLines = mjMatches.map((match, idx) => {
      const nodeKiri = document.getElementById(`node-kiri-${match.kiri.id}`);
      const nodeKanan = document.getElementById(`node-kanan-${match.kanan.id}`);
      if (nodeKiri && nodeKanan) {
        const rectKiri = nodeKiri.getBoundingClientRect();
        const rectKanan = nodeKanan.getBoundingClientRect();
        return {
          x1: rectKiri.left - containerRect.left + (rectKiri.width / 2),
          y1: rectKiri.top - containerRect.top + (rectKiri.height / 2),
          x2: rectKanan.left - containerRect.left + (rectKanan.width / 2),
          y2: rectKanan.top - containerRect.top + (rectKanan.height / 2),
          color: matchColors[idx % matchColors.length]
        };
      }
      return null;
    }).filter(Boolean);
    setLinesMj(newLines);
  }, [mjMatches]);

  useEffect(() => {
    const timerId = setTimeout(updateLines, 100);
    window.addEventListener('resize', updateLines);
    return () => {
      clearTimeout(timerId);
      window.removeEventListener('resize', updateLines);
    };
  }, [updateLines, leftOptions, rightOptions]);

  // Timer Hitung Mundur
  useEffect(() => {
    if (isInLobby || isPendingSubmitMode || timeOutMode || isDownloadingExam) return;

    const timer = setInterval(() => {
      setSisaWaktu(prev => {
        if (prev <= 1) {
          setTimeOutMode(true);
          return 0;
        }
        return prev - 1;
      });
      setWaktuBerjalan(prev => prev + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [isInLobby, isPendingSubmitMode, timeOutMode, isDownloadingExam]);

  useEffect(() => {
    let to;
    if (timeOutMode) {
      if (timeoutCountdown > 0) {
        to = setTimeout(() => setTimeoutCountdown(prev => prev - 1), 1000);
      } else if (timeoutCountdown === 0 && !isSubmitting) {
        submitUjianSelesai(true);
      }
    }
    return () => { if (to) clearTimeout(to); };
  }, [timeOutMode, timeoutCountdown, isSubmitting, submitUjianSelesai]);

  const getQuestionType = () => {
    return normalizeSoalType(soalAktif?.tipe_soal || soalAktif?.jenis_soal);
  };

  // ============================================================================
  // SIMPAN JAWABAN KE LOKAL INSTAN + TRIGGER LIVE SYNC (DEBOUNCE)
  // ============================================================================
  const recordAnswerLocally = (opsiId = null, textValue = null, isDoubt = raguRagu, debounceMs = 1200) => {
    const currentQuestionId = soalAktif?.id;
    if (!currentQuestionId) return null;

    const qType = getQuestionType();
    const updatedEntry = {
      question_id: currentQuestionId,
      opsi_id: (qType === 'pg' || qType === 'bs') ? opsiId : null,
      jawaban_matching: (qType === 'menjodohkan' || qType === 'essay') ? textValue : null,
      is_doubt: isDoubt ? 1 : 0
    };

    dirtyIdsRef.current.add(currentQuestionId);
    setPendingCount(dirtyIdsRef.current.size);

    const nextMap = {
      ...answersMap,
      [currentQuestionId]: updatedEntry
    };
    setAnswersMap(nextMap);

    persistVault({
      answersMap: nextMap,
      dirtyIds: Array.from(dirtyIdsRef.current)
    });

    if (navigator.onLine) {
      setSyncStatus('pending');
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        flushSyncQueue(nextMap, studentExamId);
      }, debounceMs);
    } else {
      setIsOnline(false);
      setSyncStatus('offline');
    }

    return nextMap;
  };

  const handlePilihJawabanPG = (opsiId) => {
    setJawabanTersimpan(opsiId);
    recordAnswerLocally(opsiId, null, raguRagu, 1200);
  };

  // Real-time local persistence saat mengetik Essay (0ms ke LocalStorage, debounce sync server)
  const handleChangeEssay = (val) => {
    setJawabanText(val);
    recordAnswerLocally(null, val, raguRagu, 1500);
  };

  const handleClearEssay = () => {
    setJawabanText('');
    const nextMap = recordAnswerLocally(null, '', raguRagu, 500);
    if (navigator.onLine && nextMap) {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      flushSyncQueue(nextMap, studentExamId);
    }
  };

  const handleBlurTextBased = () => {
    const nextMap = recordAnswerLocally(null, jawabanText, raguRagu, 400);
    if (navigator.onLine && nextMap) {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      flushSyncQueue(nextMap, studentExamId);
    }
  };

  const handleToggleRagu = () => {
    const newVal = !raguRagu;
    setRaguRagu(newVal);
    recordAnswerLocally(jawabanTersimpan, jawabanText, newVal, 800);
  };

  const handleNavigasiSoal = (targetNomor) => {
    const qType = getQuestionType();
    if (qType === 'essay' || qType === 'menjodohkan') {
      recordAnswerLocally(null, jawabanText, raguRagu, 800);
    }
    setNomorAktif(targetNomor);
  };

  const handleOpenModalSelesai = () => {
    const qType = getQuestionType();
    if (qType === 'essay' || qType === 'menjodohkan') {
      recordAnswerLocally(null, jawabanText, raguRagu, 400);
    }
    setShowModalSelesai(true);
  };

  const handleKlikKiriMJ = (kiriObj) => setActiveKiri(kiriObj);
  const handleKlikKananMJ = (kananObj) => {
    if (!activeKiri) {
      toast.info("Pilih pernyataan di kotak kiri terlebih dahulu!");
      return;
    }
    let newMatches = mjMatches.filter(m => m.kiri.id !== activeKiri.id && m.kanan.id !== kananObj.id);
    newMatches.push({ kiri: activeKiri, kanan: kananObj });
    setMjMatches(newMatches);
    setActiveKiri(null);

    const stringForDb = newMatches.map(m => `${stripHtml(m.kiri.teks)}:${stripHtml(m.kanan.teks)}`).join('|');
    setJawabanText(stringForDb);
    recordAnswerLocally(null, stringForDb, raguRagu, 1200);
  };

  // Socket Listener untuk Force Finish / Force Logout / Live Question Update dari Pengawas/Guru
  useEffect(() => {
    if (siswaId && siswaId !== 'guest') {
      socket.emit('student:join', { siswa_id: siswaId, exam_id: Number(examId) });
    }
    if (examId) {
      socket.emit('exam:join', { exam_id: Number(examId) });
    }

    const handleForceFinishEvent = (data) => {
      if (!data?.student_exam_id || String(data.student_exam_id) === String(studentExamId)) {
        setAndroidRescueMode(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        localStorage.removeItem(VAULT_KEY);
        Swal.fire({
          title: 'Ujian Dihentikan!',
          text: 'Waktu / Sesi ujian Anda telah diakhiri oleh Pengawas.',
          icon: 'warning',
          confirmButtonText: 'Kembali ke Dashboard',
          confirmButtonColor: '#4f46e5',
          allowOutsideClick: false,
          allowEscapeKey: false,
        }).then(() => {
          navigate('/dashboard', { replace: true });
        });
      }
    };

    const handleLiveQuestionUpdate = (payload) => {
      if (!payload || String(payload.exam_id) !== String(examId)) return;

      let switchedTypeQuestionId = null;
      let newNormalizedType = null;

      setAllQuestions((prevQuestions) => {
        let updatedNomor = null;

        const nextQuestions = prevQuestions.map((qItem) => {
          if (String(qItem.soal?.id) === String(payload.question_id)) {
            updatedNomor = qItem.nomor_urut;
            const oldNormType = normalizeSoalType(qItem.tipe_soal);
            const nextRawType = payload.tipe_soal || qItem.tipe_soal;
            const nextNormType = normalizeSoalType(nextRawType);

            if (oldNormType !== nextNormType) {
              switchedTypeQuestionId = qItem.soal.id;
              newNormalizedType = nextNormType;
            }

            let updatedPilihan = qItem.pilihan;
            if (nextNormType === 'essay') {
              updatedPilihan = [];
            } else if (Array.isArray(payload.pilihan) && payload.pilihan.length > 0) {
              const incomingMap = new Map(payload.pilihan.map((opt) => [String(opt.id), opt]));
              const existingIds = new Set(qItem.pilihan.map((opt) => String(opt.id)));

              const preservedOrder = qItem.pilihan
                .filter((opt) => incomingMap.has(String(opt.id)))
                .map((opt) => ({ ...opt, ...incomingMap.get(String(opt.id)) }));

              const newlyAdded = payload.pilihan.filter((opt) => !existingIds.has(String(opt.id)));
              updatedPilihan = [...preservedOrder, ...newlyAdded];
            }

            return {
              ...qItem,
              tipe_soal: nextRawType,
              soal: {
                ...qItem.soal,
                ...payload.soal
              },
              pilihan: updatedPilihan
            };
          }
          return qItem;
        });

        // Bersihkan sisa jawaban yang tidak kompatibel jika guru mengubah tipe soal (misal PG <-> ESSAY)
        if (switchedTypeQuestionId !== null) {
          setAnswersMap((prevAns) => {
            const existing = prevAns[switchedTypeQuestionId];
            if (!existing) return prevAns;
            const cleanedEntry = {
              ...existing,
              opsi_id: (newNormalizedType === 'pg' || newNormalizedType === 'bs') ? existing.opsi_id : null,
              jawaban_matching: (newNormalizedType === 'essay' || newNormalizedType === 'menjodohkan') ? existing.jawaban_matching : null
            };
            dirtyIdsRef.current.add(switchedTypeQuestionId);
            return { ...prevAns, [switchedTypeQuestionId]: cleanedEntry };
          });
        }

        try {
          const rawVault = localStorage.getItem(VAULT_KEY);
          if (rawVault) {
            const parsedVault = JSON.parse(rawVault);
            if (!parsedVault.siswaId || String(parsedVault.siswaId) === String(siswaId)) {
              parsedVault.allQuestions = nextQuestions;
              parsedVault.updatedAt = Date.now();
              localStorage.setItem(VAULT_KEY, JSON.stringify(parsedVault));
            }
          }
        } catch (e) {}

        if (updatedNomor !== null) {
          toast.info(`Soal nomor ${updatedNomor} baru saja diperbarui oleh pengajar.`);
        }

        return nextQuestions;
      });
    };

    socket.on('exam:force_finished', handleForceFinishEvent);
    socket.on('force_logout', handleForceFinishEvent);
    socket.on('exam:question_updated', handleLiveQuestionUpdate);

    return () => {
      socket.off('exam:force_finished', handleForceFinishEvent);
      socket.off('force_logout', handleForceFinishEvent);
      socket.off('exam:question_updated', handleLiveQuestionUpdate);
    };
  }, [studentExamId, siswaId, examId, navigate, VAULT_KEY]);

  const formatTime = (seconds) => {
    const validSeconds = Math.max(0, seconds);
    const h = Math.floor(validSeconds / 3600);
    const m = Math.floor((validSeconds % 3600) / 60);
    const s = validSeconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const getTimerColors = () => {
    if (durasiTotal === 0) return { bg: 'bg-emerald-600', text: 'text-white', progress: 'bg-emerald-400' };
    const persentase = (sisaWaktu / durasiTotal) * 100;
    if (persentase > 50) return { bg: 'bg-emerald-600', text: 'text-white', progress: 'bg-emerald-400' };
    if (persentase > 20) return { bg: 'bg-amber-400', text: 'text-amber-900', progress: 'bg-amber-300' };
    return { bg: 'bg-red-600 animate-pulse', text: 'text-white', progress: 'bg-red-400' };
  };
  const timerTheme = getTimerColors();

  // Hitung ringkasan soal terjawab untuk indikator navigasi & modal selesai
  const totalTerjawabCount = allQuestions.reduce((acc, qItem) => {
    const ans = answersMap[qItem.soal.id];
    return acc + (isQuestionAnswered(qItem, ans) ? 1 : 0);
  }, 0);
  const totalBelumDijawabCount = Math.max(0, allQuestions.length - totalTerjawabCount);

  // ============================================================================
  // RENDER KHUSUS MODE KIRIM JAWABAN TERTUNDA (WAKTU JADWAL SUDAH BERAKHIR)
  // ============================================================================
  if (isPendingSubmitMode) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 z-50 fixed inset-0">
        {!showRescueModal ? (
          <div className="bg-white max-w-md w-full rounded-3xl shadow-2xl p-8 text-center space-y-5">
            <div className="w-20 h-20 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto">
              <Send size={36} className={isSubmitting || isDownloadingExam ? 'animate-bounce' : ''} />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-black text-slate-800">Mengirim Jawaban Tertunda</h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Waktu jadwal ujian telah berakhir. Sistem sedang mengirim seluruh jawaban lokal Anda ke server secara otomatis...
              </p>
            </div>
            <div className="flex justify-center">
              <div className="w-10 h-10 border-4 border-amber-200 border-t-amber-600 rounded-full animate-spin"></div>
            </div>
            <button
              type="button"
              onClick={() => {
                setAndroidRescueMode(false);
                navigate('/dashboard', { replace: true });
              }}
              className="text-xs font-bold text-slate-400 hover:text-slate-600"
            >
              Kembali ke Dashboard
            </button>
          </div>
        ) : (
          /* MODAL PENYELAMAT KONEKSI SAAT OFFLINE */
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl border-2 border-amber-400 text-center space-y-5">
            <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto animate-pulse">
              <ShieldAlert size={36} />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl md:text-2xl font-black text-slate-800">
                Koneksi Terputus Saat Mengirim!
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                <strong>Jangan hapus data aplikasi!</strong> Seluruh jawaban Anda <strong>tersimpan 100% aman di memori perangkat</strong>. Gembok layar dibuka sementara — silakan tarik bilah atas untuk mengaktifkan Wi-Fi / Hotspot / Data Seluler, lalu tekan tombol di bawah ini.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600 flex items-center justify-center gap-2">
              {navigator.onLine ? (
                <>
                  <Wifi size={16} className="text-emerald-600" />
                  <span className="font-semibold text-emerald-700">Sinyal terdeteksi! Mencoba kirim otomatis dalam {rescueRetrySec} detik...</span>
                </>
              ) : (
                <>
                  <WifiOff size={16} className="text-rose-500" />
                  <span>Menunggu koneksi internet aktif kembali...</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => submitUjianSelesai(true)}
              disabled={isSubmitting}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow-lg shadow-emerald-200 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <RefreshCw size={20} className={isSubmitting ? 'animate-spin' : ''} />
              {isSubmitting ? 'Sedang Mengirim ke Server...' : 'Kirim Jawaban ke Server Sekarang'}
            </button>

            <button
              type="button"
              onClick={() => {
                setAndroidRescueMode(false);
                navigate('/dashboard', { replace: true });
              }}
              className="w-full py-2.5 text-xs font-bold text-slate-500 hover:text-slate-700"
            >
              Kembali ke Dashboard (Jawaban Tetap Aman di Perangkat)
            </button>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER LOBBY
  // ============================================================================
  if (isInLobby) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 z-50 fixed inset-0">
        <div className="bg-white max-w-md w-full rounded-3xl shadow-xl p-8 text-center animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="w-20 h-20 bg-indigo-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <AlertTriangle size={40} className="text-indigo-600" />
          </div>
          <h1 className="text-2xl font-black text-slate-800 mb-2">Persiapan Ujian</h1>
          <p className="text-slate-600 mb-8 text-sm md:text-base leading-relaxed">
            Seluruh paket soal akan diunduh ke perangkat Anda saat mulai sehingga pengerjaan tetap lancar meski sinyal terganggu.
          </p>
          <button
            onClick={handleMulaiKlik}
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-4 rounded-xl shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-2 group"
          >
            <Play size={20} className="group-hover:scale-110 transition-transform" />
            MULAI UJIAN SEKARANG
          </button>
          <button onClick={() => navigate('/dashboard')} className="mt-4 text-slate-500 text-sm font-bold hover:text-slate-800">
            Batal & Kembali ke Dashboard
          </button>
        </div>
      </div>
    );
  }

  const qType = getQuestionType();
  const essayStats = qType === 'essay' ? countWordsAndChars(jawabanText) : { words: 0, chars: 0 };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col select-none fixed inset-0 z-50 overflow-y-auto">

      {/* OVERLAY DOWNLOAD PAKET SOAL (1X SAAT AWAL) */}
      {isDownloadingExam && (
        <div className="fixed inset-0 z-60 bg-slate-900/90 flex flex-col justify-center items-center text-white backdrop-blur-md p-6 text-center">
          <div className="w-16 h-16 border-4 border-indigo-400 border-t-white rounded-full animate-spin mb-5"></div>
          <h2 className="text-2xl font-black mb-2">Mengunduh Paket Soal ke Perangkat...</h2>
          <p className="text-slate-300 text-sm max-w-md">
            Mohon tunggu sebentar. Setelah selesai, seluruh nomor soal dapat dibuka secara instan tanpa menunggu jaringan.
          </p>
        </div>
      )}

      {/* OVERLAY WAKTU HABIS */}
      {timeOutMode && !showRescueModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/95 flex flex-col justify-center items-center text-white backdrop-blur-md">
          <Clock size={80} className="text-red-500 mb-6 animate-bounce" />
          <h1 className="text-4xl md:text-5xl font-black mb-4 tracking-wider text-transparent bg-clip-text bg-linear-to-r from-red-400 to-rose-600">WAKTU HABIS!</h1>
          <p className="text-xl md:text-2xl text-slate-300 mb-8 font-light">Mengirim seluruh jawaban dalam</p>
          <div className="text-8xl font-black text-red-500 mb-8">{timeoutCountdown}</div>
        </div>
      )}

      {/* HEADER DINAMIS + INDIKATOR STATUS KONEKSI & SYNC */}
      <div className={`sticky top-0 z-40 w-full shadow-lg transition-colors duration-500 ${timerTheme.bg} ${timerTheme.text}`}>
        <div className="flex flex-wrap justify-between items-center px-4 md:px-8 py-3 gap-2">
          <div className="flex items-center gap-3">
            <div className="bg-white/20 p-2 rounded-lg backdrop-blur-sm">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h1 className="font-bold text-base md:text-lg leading-tight tracking-tight">{infoUjian.jenis_ujian} - {infoUjian.nama_mapel}</h1>
              <p className="text-[11px] opacity-90 uppercase tracking-widest font-bold">
                {infoSiswa.nama} - {infoSiswa.identitas} {infoSiswa.kelas ? `/ ${infoSiswa.kelas}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-3">
            {/* PILL STATUS KONEKSI & PENYIMPANAN LOKAL */}
            {!isOnline || syncStatus === 'offline' ? (
              <div className="flex items-center gap-1.5 bg-rose-950/80 text-rose-100 border border-rose-400/40 px-3 py-1.5 rounded-xl text-xs font-bold shadow-sm">
                <WifiOff size={15} className="text-rose-300 shrink-0" />
                <span>Offline • Aman di HP ({pendingCount})</span>
              </div>
            ) : syncStatus === 'syncing' || syncStatus === 'pending' ? (
              <div className="flex items-center gap-1.5 bg-amber-950/60 text-amber-100 border border-amber-300/40 px-3 py-1.5 rounded-xl text-xs font-bold">
                <CloudUpload size={15} className="animate-bounce shrink-0" />
                <span>Menyimpan ({pendingCount})...</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 bg-black/20 text-white/95 px-3 py-1.5 rounded-xl text-xs font-bold">
                <CloudCheck size={15} className="text-emerald-300 shrink-0" />
                <span className="hidden sm:inline">Tersinkron Live</span>
              </div>
            )}

            <div className="flex items-center gap-2 font-mono text-xl md:text-2xl font-black bg-black/25 px-3.5 py-1.5 rounded-xl backdrop-blur-sm shadow-inner">
              <Clock size={18} className={sisaWaktu < 300 ? "animate-spin" : ""} />
              {formatTime(sisaWaktu)}
            </div>
          </div>
        </div>
        <div className="h-1.5 w-full bg-black/10">
          <div className={`h-full ${timerTheme.progress} transition-all duration-1000 ease-linear`} style={{ width: `${Math.min(100, Math.max(0, (sisaWaktu / durasiTotal) * 100))}%` }}></div>
        </div>
      </div>

      {/* BANNER INFORMASI SAAT OFFLINE */}
      {(!isOnline || syncStatus === 'offline') && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs md:text-sm text-amber-900 font-medium flex items-center justify-center gap-2">
          <WifiOff size={16} className="text-amber-600 shrink-0" />
          <span>
            Koneksi internet sedang terputus. <strong>Jangan panik!</strong> Seluruh soal sudah tersimpan di HP Anda. Silakan lanjutkan mengerjakan, jawaban akan terkirim otomatis saat sinyal kembali.
          </span>
        </div>
      )}

      <div className="flex flex-col lg:flex-row max-w-350 mx-auto w-full p-4 md:p-6 gap-6 flex-1 h-full">
        <div className="flex-1 flex flex-col gap-6">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 flex-1 flex flex-col overflow-hidden">

            <div className="bg-slate-50 border-b border-slate-200 p-4 md:px-6 md:py-4 flex justify-between items-center">
              <h2 className="text-xl md:text-2xl font-black text-slate-800">
                Soal No. <span className="text-indigo-600">{nomorAktif}</span>
                <span className="text-xs font-semibold text-slate-400 ml-2">/ {allQuestions.length}</span>
              </h2>
              <span className={`px-3 py-1 rounded-lg text-xs md:text-sm font-bold uppercase tracking-wider ${
                qType === 'essay'
                  ? 'bg-purple-100 text-purple-800 border border-purple-200'
                  : 'bg-indigo-100 text-indigo-700'
              }`}>
                {qType === 'essay' ? 'Uraian / Esai' : qType === 'menjodohkan' ? 'Menjodohkan' : qType === 'bs' ? 'Benar / Salah' : 'Pilihan Ganda'}
              </span>
            </div>

            <div className="p-4 md:p-8 flex-1 overflow-y-auto w-full min-w-0">
              <div className="mb-8 text-slate-800 text-lg md:text-xl leading-relaxed w-full min-w-0 flex flex-col">
                <div
                  className="w-full min-w-0 overflow-hidden wrap-break-word **:whitespace-normal! **:wrap-break-word! **:[word-break:break-word]! [&_img]:max-w-full! [&_img]:h-auto! [&_table]:w-full! [&_table]:block! [&_table]:overflow-x-auto!"
                  style={{ wordWrap: 'break-word', overflowWrap: 'anywhere', wordBreak: 'break-word', whiteSpace: 'normal' }}
                  dangerouslySetInnerHTML={{ __html: fixHTMLContent(soalAktif?.teks_soal || '') }}
                />

                {soalAktif?.gambar_soal && (
                  <img
                    src={fixImageUrl(soalAktif.gambar_soal)}
                    alt="Ilustrasi Soal"
                    className="max-w-full h-auto rounded-xl border border-slate-200 my-4 shadow-sm"
                  />
                )}
              </div>

              {qType === 'essay' && (
                <div className="mt-4 space-y-3">
                  <div className="bg-purple-50 border border-purple-200 p-3.5 rounded-xl flex items-start gap-3 text-purple-900">
                    <AlignLeft size={18} className="shrink-0 mt-0.5 text-purple-700" />
                    <p className="text-xs md:text-sm font-medium leading-relaxed">
                      Ini adalah soal tipe <strong>Uraian / Esai</strong>. Tuliskan jawaban Anda secara jelas dan lengkap pada kolom di bawah ini. Jawaban otomatis tersimpan di perangkat setiap kali Anda mengetik.
                    </p>
                  </div>

                  <textarea
                    className="w-full min-h-[220px] p-4 border-2 border-slate-200 rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 text-base md:text-lg text-slate-800 leading-relaxed transition-all resize-y select-text bg-white"
                    placeholder="Ketik jawaban uraian / esai Anda di sini..."
                    value={jawabanText}
                    onChange={(e) => handleChangeEssay(e.target.value)}
                    onBlur={handleBlurTextBased}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl">
                    <div className="flex items-center gap-3 font-semibold">
                      <span>{essayStats.words} kata</span>
                      <span className="text-slate-300">•</span>
                      <span>{essayStats.chars} karakter</span>
                      {jawabanText.trim().length > 0 && (
                        <>
                          <span className="text-slate-300">•</span>
                          <span className="text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 size={13} /> Tersimpan di HP
                          </span>
                        </>
                      )}
                    </div>

                    {jawabanText.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearEssay}
                        className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-700 font-bold px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors"
                      >
                        <Eraser size={13} />
                        <span>Kosongkan Jawaban</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {qType === 'menjodohkan' && (
                <div className="mt-4">
                  <div className="bg-indigo-50 border border-indigo-200 p-4 rounded-xl mb-8 flex gap-3 text-indigo-800">
                    <Info size={20} className="shrink-0 mt-0.5" />
                    <p className="text-sm font-medium">Ini adalah soal tipe <strong>Menjodohkan</strong>. Silakan klik kotak sebelah kiri lalu klik pasangannya di kotak sebelah kanan.</p>
                  </div>

                  <div className="relative w-full px-2" ref={containerMjRef}>
                    <svg className="absolute top-0 left-0 w-full h-full pointer-events-none z-0">
                      {linesMj.map((line, i) => (
                        <line
                          key={`line-${i}`}
                          x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2}
                          stroke={line.color} strokeWidth="3" strokeLinecap="round"
                        />
                      ))}
                    </svg>

                    <div className="flex flex-col md:flex-row justify-between gap-8 md:gap-32 relative z-10">
                      <div className="flex-1 flex flex-col gap-4">
                        {leftOptions.map((item) => {
                          const matchIndex = mjMatches.findIndex(m => m.kiri.id === item.id);
                          const isMatched = matchIndex !== -1;
                          const isSelected = activeKiri?.id === item.id;
                          const borderColor = isSelected ? '#4f46e5' : (isMatched ? matchColors[matchIndex % matchColors.length] : '#e2e8f0');
                          const gambarOpsiKiri = item.gambar || item.gambar_opsi;

                          return (
                            <div
                              key={`kiri-${item.id}`}
                              onClick={() => handleKlikKiriMJ(item)}
                              className="flex justify-between items-center p-4 border-2 rounded-xl shadow-sm transition-all cursor-pointer bg-white hover:bg-slate-50 min-w-0 w-full"
                              style={{ borderColor }}
                            >
                              <div className="flex flex-col gap-2 flex-1 min-w-0 pr-4">
                                {item.teks && (
                                  <div className="text-slate-700 font-medium text-sm md:text-base break-words mj-content" dangerouslySetInnerHTML={{ __html: fixHTMLContent(item.teks) }} />
                                )}
                                {gambarOpsiKiri && (
                                  <img
                                    src={fixImageUrl(gambarOpsiKiri)}
                                    alt="Opsi Kiri"
                                    className="max-w-full h-auto rounded-lg border border-slate-100 shadow-sm my-1"
                                    style={{ maxHeight: '120px', objectFit: 'contain', alignSelf: 'flex-start' }}
                                  />
                                )}
                              </div>
                              <div id={`node-kiri-${item.id}`} className="w-4 h-4 md:w-5 md:h-5 rounded-full shrink-0 z-20" style={{ backgroundColor: borderColor }}></div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex-1 flex flex-col gap-4">
                        {rightOptions.map((item) => {
                          const matchIndex = mjMatches.findIndex(m => m.kanan.id === item.id);
                          const isMatched = matchIndex !== -1;
                          const borderColor = isMatched ? matchColors[matchIndex % matchColors.length] : '#e2e8f0';
                          const gambarOpsiKanan = item.gambar || item.gambar_opsi;

                          return (
                            <div
                              key={`kanan-${item.id}`}
                              onClick={() => handleKlikKananMJ(item)}
                              className="flex items-center p-4 border-2 rounded-xl shadow-sm transition-all cursor-pointer bg-white hover:bg-slate-50 min-w-0 w-full"
                              style={{ borderColor }}
                            >
                              <div id={`node-kanan-${item.id}`} className="w-4 h-4 md:w-5 md:h-5 rounded-full shrink-0 mr-4 z-20" style={{ backgroundColor: borderColor }}></div>
                              <div className="flex flex-col gap-2 flex-1 min-w-0">
                                {item.teks && (
                                  <div className="text-slate-700 font-medium w-full text-sm md:text-base break-words mj-content" dangerouslySetInnerHTML={{ __html: fixHTMLContent(item.teks) }} />
                                )}
                                {gambarOpsiKanan && (
                                  <img
                                    src={fixImageUrl(gambarOpsiKanan)}
                                    alt="Opsi Kanan"
                                    className="max-w-full h-auto rounded-lg border border-slate-100 shadow-sm my-1"
                                    style={{ maxHeight: '120px', objectFit: 'contain', alignSelf: 'flex-start' }}
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {(qType === 'pg' || qType === 'bs') && (
                <div className="flex flex-col gap-3 md:gap-4">
                  {pilihan.map((opsi, idx) => {
                    const isSelected = String(jawabanTersimpan) === String(opsi.id);
                    return (
                      <label
                        key={opsi.id}
                        onClick={() => handlePilihJawabanPG(opsi.id)}
                        className={`flex items-start p-4 md:p-5 border-2 rounded-xl cursor-pointer transition-all duration-150 ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-50/50 shadow-sm shadow-indigo-100'
                            : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className={`mt-0.5 w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 mr-4 ${isSelected ? 'border-indigo-600' : 'border-slate-300'}`}>
                          {isSelected && <div className="w-3 h-3 bg-indigo-600 rounded-full"></div>}
                        </div>

                        <div className="text-base md:text-lg text-slate-700 leading-snug flex w-full min-w-0">
                          <span className="font-black mr-2 text-slate-900 shrink-0">{String.fromCharCode(65 + idx)}.</span>
                          <div className="w-full flex flex-col gap-2 min-w-0 overflow-hidden">
                            {opsi.teks_opsi && (
                              <div
                                className="w-full overflow-x-auto wrap-break-word whitespace-normal **:whitespace-normal! **:max-w-full! [&>p]:m-0 [&_img]:max-w-full! [&_img]:h-auto [&_img]:my-2 [&_img]:rounded-md"
                                dangerouslySetInnerHTML={{ __html: fixHTMLContent(opsi.teks_opsi) }}
                              />
                            )}
                            {opsi.gambar_opsi && (
                              <img
                                src={fixImageUrl(opsi.gambar_opsi)}
                                alt={`Opsi ${String.fromCharCode(65 + idx)}`}
                                className="max-w-full h-auto rounded-lg border border-slate-200 shadow-sm"
                                style={{ maxHeight: '200px', objectFit: 'contain' }}
                              />
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-slate-50 border-t border-slate-200 p-4 md:p-6 flex justify-between items-center">
              <button
                onClick={() => handleNavigasiSoal(Math.max(1, nomorAktif - 1))}
                disabled={nomorAktif === 1}
                className="px-4 py-2.5 md:px-6 md:py-3 bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl font-bold flex items-center gap-2 shadow-sm disabled:opacity-50 transition-all"
              >
                <ChevronLeft size={20} /> <span className="hidden sm:block">Soal Sebelumnya</span>
              </button>

              <label className={`flex items-center gap-2 cursor-pointer px-4 py-2.5 md:px-6 md:py-3 rounded-xl border-2 transition-all ${raguRagu ? 'bg-amber-100 border-amber-400 text-amber-800' : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
                <input
                  type="checkbox"
                  checked={raguRagu}
                  onChange={handleToggleRagu}
                  className="w-5 h-5 accent-amber-500 rounded cursor-pointer"
                />
                <span className="font-bold text-sm md:text-base">Ragu-ragu</span>
              </label>

              <button
                onClick={() => handleNavigasiSoal(Math.min(allQuestions.length, nomorAktif + 1))}
                disabled={nomorAktif === allQuestions.length || allQuestions.length === 0}
                className="px-4 py-2.5 md:px-6 md:py-3 bg-indigo-600 text-white hover:bg-indigo-700 rounded-xl font-bold flex items-center gap-2 shadow-sm shadow-indigo-200 disabled:opacity-50 transition-all"
              >
                <span className="hidden sm:block">Soal Selanjutnya</span> <ChevronRight size={20} />
              </button>
            </div>
          </div>
        </div>

        {/* SIDEBAR NAVIGASI SOAL (DIBACA LANGSUNG DARI MEMORI HP) */}
        <div className="w-full lg:w-80 flex flex-col gap-6 shrink-0">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 md:p-6 h-fit sticky top-24">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                 Navigasi Soal
              </h3>
              <span className="text-xs font-extrabold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg">
                {totalTerjawabCount}/{allQuestions.length}
              </span>
            </div>

            <div className="flex flex-wrap gap-3 text-[10px] md:text-xs mb-6 font-bold text-slate-600 justify-center">
              <div className="flex items-center gap-1.5"><div className="w-3.5 h-3.5 bg-emerald-500 rounded border border-emerald-600 shadow-inner"></div> Dijawab</div>
              <div className="flex items-center gap-1.5"><div className="w-3.5 h-3.5 bg-amber-400 rounded border border-amber-500 shadow-inner"></div> Ragu</div>
              <div className="flex items-center gap-1.5"><div className="w-3.5 h-3.5 bg-slate-100 rounded border border-slate-300 shadow-inner"></div> Belum</div>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-5 gap-2 max-h-[40vh] overflow-y-auto p-1 scrollbar-thin scrollbar-thumb-slate-300">
              {allQuestions.map((qItem) => {
                const ans = answersMap[qItem.soal.id];
                const sudahDijawab = isQuestionAnswered(qItem, ans);
                const isRagu = ans ? (ans.is_doubt === 1 || ans.is_doubt === true) : false;

                let btnClass = 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100';
                if (sudahDijawab) btnClass = 'bg-emerald-500 text-white border-emerald-600 shadow-inner';
                if (isRagu) btnClass = 'bg-amber-400 text-amber-900 border-amber-500 shadow-inner';

                const isActive = qItem.nomor_urut === nomorAktif;
                if (isActive) btnClass += ' ring-2 ring-offset-2 ring-indigo-600 scale-105 z-10';

                return (
                  <button
                    key={qItem.nomor_urut}
                    onClick={() => handleNavigasiSoal(qItem.nomor_urut)}
                    className={`w-full aspect-square flex items-center justify-center font-bold text-sm md:text-base rounded-lg border transition-all duration-150 ${btnClass}`}
                  >
                    {qItem.nomor_urut}
                  </button>
                );
              })}
            </div>

            {/* Tombol Manual Sinkronisasi Jika Masih Ada Antrean Tertunda */}
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={() => flushSyncQueue()}
                className="w-full mt-4 py-2.5 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <RefreshCw size={14} /> Sinkronkan {pendingCount} Jawaban Sekarang
              </button>
            )}

            {waktuBerjalan >= minWorkTime ? (
              <button
                onClick={handleOpenModalSelesai}
                className="w-full mt-6 bg-red-50 hover:bg-red-600 text-red-600 hover:text-white font-black py-4 rounded-xl border-2 border-red-200 hover:border-red-600 flex items-center justify-center gap-2 transition-all shadow-sm group"
              >
                <LogOut size={20} className="group-hover:-translate-x-1 transition-transform" /> SELESAI UJIAN
              </button>
            ) : (
              <div className="w-full mt-6 bg-slate-50 border border-slate-200 p-4 rounded-xl text-center">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Selesai Ujian Terkunci</p>
                <p className="text-sm font-medium text-slate-700">Terbuka dalam {formatTime(minWorkTime - waktuBerjalan)}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MODAL SELESAI UJIAN */}
      {showModalSelesai && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex justify-center items-center backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl relative animate-in fade-in zoom-in duration-300">
            <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 size={32} />
            </div>
            <h3 className="text-2xl font-black text-slate-800 text-center mb-2">Selesai Ujian?</h3>
            <p className="text-slate-600 text-center text-sm md:text-base mb-4">
              Seluruh jawaban Anda sudah diamankan di perangkat dan akan langsung dikirim ke server saat menekan konfirmasi.
            </p>

            {/* Ringkasan Pengerjaan */}
            <div className="mb-5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
              <div className="flex justify-between font-bold text-slate-700">
                <span>Soal Terjawab:</span>
                <span className="text-emerald-700">{totalTerjawabCount} dari {allQuestions.length} Soal</span>
              </div>
              {totalBelumDijawabCount > 0 && (
                <div className="flex justify-between font-bold text-amber-700">
                  <span>Belum Dijawab:</span>
                  <span>{totalBelumDijawabCount} Soal</span>
                </div>
              )}
            </div>

            <div className="mb-8">
              <label className="block text-sm font-bold text-slate-700 mb-2 uppercase tracking-wide">Token Keluar (Tanya Pengawas)</label>
              <input
                type="text"
                value={tokenKeluar}
                onChange={(e) => setTokenKeluar(e.target.value.toUpperCase())}
                placeholder="Masukkan 6 Digit Token"
                className="w-full p-4 border-2 border-slate-200 rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/20 text-center font-mono text-2xl font-black tracking-[0.5em] transition-all uppercase select-text"
                maxLength={6}
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => {
                  setShowModalSelesai(false);
                  setTokenKeluar('');
                }}
                className="flex-1 py-3 bg-slate-100 text-slate-700 font-bold rounded-xl hover:bg-slate-200 transition-colors"
                disabled={isSubmitting}
              >
                Batal Selesai
              </button>

              <button
                onClick={() => submitUjianSelesai(false)}
                disabled={!tokenKeluar || isSubmitting}
                className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-md shadow-red-200 transition-all flex justify-center items-center gap-2"
              >
                {isSubmitting ? 'Mengirim Jawaban...' : 'Ya, Kirim & Selesai!'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PENYELAMAT KONEKSI (JIKA KUOTA HABIS / SINYAL HILANG SAAT SUBMIT) */}
      {showRescueModal && (
        <div className="fixed inset-0 z-70 bg-slate-950/90 flex justify-center items-center backdrop-blur-md p-4">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl border-2 border-amber-400 text-center space-y-5">
            <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto animate-pulse">
              <ShieldAlert size={36} />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl md:text-2xl font-black text-slate-800">
                Koneksi Terputus Saat Mengirim!
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                <strong>Jangan tutup aplikasi!</strong> Seluruh jawaban Anda <strong>tersimpan 100% aman di memori HP</strong>. Gembok layar dibuka sementara — silakan tarik bilah atas untuk mengaktifkan Wi-Fi / Hotspot / Data Seluler, lalu tekan tombol di bawah ini.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600 flex items-center justify-center gap-2">
              {navigator.onLine ? (
                <>
                  <Wifi size={16} className="text-emerald-600" />
                  <span className="font-semibold text-emerald-700">Sinyal terdeteksi! Mencoba kirim otomatis dalam {rescueRetrySec} detik...</span>
                </>
              ) : (
                <>
                  <WifiOff size={16} className="text-rose-500" />
                  <span>Menunggu koneksi internet HP aktif kembali...</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => submitUjianSelesai(rescueForceFlag)}
              disabled={isSubmitting}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow-lg shadow-emerald-200 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <RefreshCw size={20} className={isSubmitting ? 'animate-spin' : ''} />
              {isSubmitting ? 'Sedang Mengirim ke Server...' : 'Kirim Jawaban ke Server Sekarang'}
            </button>
          </div>
        </div>
      )}

    </div>
  );
};

export default CbtArena;