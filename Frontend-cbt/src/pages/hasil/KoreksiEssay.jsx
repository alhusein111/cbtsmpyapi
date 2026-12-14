import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import api from '../../api/axiosConfig';
import {
  ArrowLeft, Search, CheckCircle2, Clock, Award,
  FileText, KeyRound, BookOpen, Sparkles, Save,
  ChevronRight, ChevronLeft, Users, ListOrdered,
  AlertCircle, Image as ImageIcon, Calendar, ClipboardCheck,
  Check, RotateCcw
} from 'lucide-react';
import { notifySuccess, notifyWarning, notifyError } from '../../utils/alertHelper';

const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return '-';
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return raw;
};

const formatAngka = (val) => {
  const num = Number(val);
  if (Number.isNaN(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
};

const stripHtml = (html) => {
  if (!html) return '';
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  return (tmp.textContent || tmp.innerText || '').trim();
};

const resolveMediaUrl = (path) => {
  if (!path) return '';
  const clean = String(path).trim();
  if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('data:')) {
    return clean;
  }
  const baseUrl = (import.meta.env.VITE_API_URL || api.defaults?.baseURL || '').replace(/\/$/, '');
  return clean.startsWith('/') ? `${baseUrl}${clean}` : `${baseUrl}/${clean}`;
};

// Sorot kata kunci dari bank soal di dalam jawaban uraian siswa
const renderHighlightedAnswer = (answerText, kataKunciRaw) => {
  const text = String(answerText || '').trim();
  if (!text) {
    return <span className="italic text-slate-400">Siswa tidak mengisi jawaban untuk butir ini.</span>;
  }

  const keywords = String(kataKunciRaw || '')
    .split(/[,;\n]+/)
    .map((k) => k.trim())
    .filter((k) => k.length >= 2);

  if (keywords.length === 0) {
    return <span>{text}</span>;
  }

  const escaped = keywords
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, idx) => {
        const isMatch = keywords.some((kw) => kw.toLowerCase() === part.toLowerCase());
        return isMatch ? (
          <mark
            key={idx}
            className="bg-emerald-100 text-emerald-900 font-semibold px-1 py-0.5 rounded border-b border-emerald-400"
            title="Cocok dengan kata kunci penilaian"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </>
  );
};

const KoreksiEssay = () => {
  const { exam_id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [ujian, setUjian] = useState(null);
  const [soalEssay, setSoalEssay] = useState([]);
  const [siswaList, setSiswaList] = useState([]);
  const [kelasOptions, setKelasOptions] = useState([]);
  const [activeSettings, setActiveSettings] = useState({
    tahun_ajaran: localStorage.getItem('activeYearText') || 'Memuat...',
    tipe_ujian: 'Memuat...'
  });

  // Mode kerja: 'per_siswa' (fokus satu siswa semua soal) | 'per_soal' (fokus satu soal semua siswa)
  const [gradingMode, setGradingMode] = useState('per_siswa');

  // Filter
  const [searchTerm, setSearchTerm] = useState('');
  const [filterKelas, setFilterKelas] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL'); // 'ALL' | 'BELUM' | 'SUDAH'

  // Seleksi aktif
  const [selectedStudentExamId, setSelectedStudentExamId] = useState(
    location.state?.student_exam_id ? Number(location.state.student_exam_id) : null
  );
  const [selectedQuestionId, setSelectedQuestionId] = useState(null);

  // Draft skor lokal: { [answer_id]: string | number }
  const [draftScores, setDraftScores] = useState({});
  // Pelacak answer_id yang nilainya diubah oleh guru namun belum disimpan
  const [dirtyAnswerIds, setDirtyAnswerIds] = useState({});

  const fetchData = async (preserveSelection = false) => {
    try {
      setLoading(true);
      const [koreksiRes, activeRes] = await Promise.all([
        api.get(`/api/admin/hasil/koreksi-essay/${exam_id}`),
        api.get('/api/settings/aktif').catch(() => ({ data: {} }))
      ]);

      if (koreksiRes.data?.success) {
        const payload = koreksiRes.data.data || {};
        const ujianData = payload.ujian || {};
        const soalData = payload.soal_essay || [];
        const siswaData = payload.siswa || [];
        const statsData = payload.statistik || {};

        setUjian(ujianData);
        setSoalEssay(soalData);
        setSiswaList(siswaData);
        setKelasOptions(statsData.kelas_list || []);

        // Inisialisasi draftScores dari data server
        const initialDraft = {};
        siswaData.forEach((st) => {
          (st.jawaban_essay || []).forEach((je) => {
            if (je.answer_id) {
              initialDraft[je.answer_id] = je.score ?? 0;
            }
          });
        });
        setDraftScores(initialDraft);
        setDirtyAnswerIds({});

        // Pilih soal pertama untuk mode per_soal
        if (soalData.length > 0 && (!preserveSelection || !selectedQuestionId)) {
          setSelectedQuestionId(soalData[0].question_id);
        }

        // Pilih siswa otomatis jika belum terpilih (prioritaskan yang belum dikoreksi)
        if (!preserveSelection && siswaData.length > 0) {
          const fromState = location.state?.student_exam_id
            ? siswaData.find((s) => Number(s.student_exam_id) === Number(location.state.student_exam_id))
            : null;
          if (fromState) {
            setSelectedStudentExamId(fromState.student_exam_id);
          } else {
            const firstUngraded = siswaData.find((s) => !s.is_fully_graded);
            setSelectedStudentExamId(
              firstUngraded ? firstUngraded.student_exam_id : siswaData[0].student_exam_id
            );
          }
        }
      }

      const aData = activeRes.data?.data || {};
      const ujianFallback = koreksiRes.data?.data?.ujian || {};
      const formattedTA =
        aData.tahun_pelajaran && aData.semester
          ? `${aData.tahun_pelajaran} (Semester ${aData.semester})`
          : aData.tahun_ajaran ||
            ujianFallback.tahun_ajaran ||
            localStorage.getItem('activeYearText') ||
            '-';
      const rawTipe = aData.tipe_ujian || aData.kode_ujian || ujianFallback.tipe_ujian || '';

      setActiveSettings({
        tahun_ajaran: formattedTA,
        tipe_ujian: normalizeBaseExamType(rawTipe)
      });
    } catch (error) {
      console.error('Error fetch koreksi essay:', error);
      notifyError(error.response?.data?.message || 'Gagal memuat lembar koreksi esai.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, [exam_id]);

  // Daftar siswa terfilter
  const filteredSiswa = useMemo(() => {
    return siswaList.filter((s) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        (s.nama && s.nama.toLowerCase().includes(q)) ||
        (s.nis && s.nis.toLowerCase().includes(q)) ||
        (s.kelas && s.kelas.toLowerCase().includes(q));
      const matchKelas = filterKelas === 'ALL' || s.kelas === filterKelas;
      const matchStatus =
        filterStatus === 'ALL' ||
        (filterStatus === 'BELUM' && !s.is_fully_graded) ||
        (filterStatus === 'SUDAH' && s.is_fully_graded);

      return matchSearch && matchKelas && matchStatus;
    });
  }, [siswaList, searchTerm, filterKelas, filterStatus]);

  // Pastikan siswa aktif selalu sinkron dengan daftar terfilter
  useEffect(() => {
    if (filteredSiswa.length === 0) return;
    const stillExists = filteredSiswa.some(
      (s) => Number(s.student_exam_id) === Number(selectedStudentExamId)
    );
    if (!stillExists) {
      setSelectedStudentExamId(filteredSiswa[0].student_exam_id);
    }
  }, [filteredSiswa, selectedStudentExamId]);

  const activeStudent = useMemo(() => {
    return (
      filteredSiswa.find((s) => Number(s.student_exam_id) === Number(selectedStudentExamId)) ||
      filteredSiswa[0] ||
      null
    );
  }, [filteredSiswa, selectedStudentExamId]);

  const activeStudentIndex = useMemo(() => {
    if (!activeStudent) return -1;
    return filteredSiswa.findIndex(
      (s) => Number(s.student_exam_id) === Number(activeStudent.student_exam_id)
    );
  }, [filteredSiswa, activeStudent]);

  const activeQuestion = useMemo(() => {
    return (
      soalEssay.find((q) => Number(q.question_id) === Number(selectedQuestionId)) ||
      soalEssay[0] ||
      null
    );
  }, [soalEssay, selectedQuestionId]);

  // Statistik global & kelas terpilih
  const summaryStats = useMemo(() => {
    const baseList =
      filterKelas === 'ALL'
        ? siswaList
        : siswaList.filter((s) => s.kelas === filterKelas);
    const total = baseList.length;
    const sudah = baseList.filter((s) => s.is_fully_graded).length;
    const belum = total - sudah;
    const persen = total > 0 ? Math.round((sudah / total) * 100) : 0;
    return { total, sudah, belum, persen };
  }, [siswaList, filterKelas]);

  const dirtyCount = useMemo(() => Object.keys(dirtyAnswerIds).length, [dirtyAnswerIds]);

  // Helper ubah skor lokal pada draftScores
  const handleScoreChange = (answerId, rawValue, maxBobot) => {
    if (!answerId) return;
    if (rawValue === '') {
      setDraftScores((prev) => ({ ...prev, [answerId]: '' }));
      setDirtyAnswerIds((prev) => ({ ...prev, [answerId]: true }));
      return;
    }

    const num = Number(rawValue);
    if (Number.isNaN(num)) return;
    const clamped = Math.min(Number(maxBobot || 1), Math.max(0, num));

    setDraftScores((prev) => ({ ...prev, [answerId]: clamped }));
    setDirtyAnswerIds((prev) => ({ ...prev, [answerId]: true }));
  };

  const handleQuickScore = (answerId, ratio, maxBobot) => {
    if (!answerId) return;
    const val = Number((Number(maxBobot || 1) * ratio).toFixed(2));
    setDraftScores((prev) => ({ ...prev, [answerId]: val }));
    setDirtyAnswerIds((prev) => ({ ...prev, [answerId]: true }));
  };

  // Hitung simulasi nilai akhir real-time berdasarkan draftScores
  const computeLiveStudentResult = (student) => {
    if (!student) return { skorEssay: 0, nilaiAkhir: 0, isLulus: false };
    let liveEssayScore = 0;
    (student.jawaban_essay || []).forEach((je) => {
      const val = je.answer_id && draftScores[je.answer_id] !== undefined
        ? Number(draftScores[je.answer_id] || 0)
        : Number(je.score || 0);
      liveEssayScore += Number.isNaN(val) ? 0 : val;
    });

    const totalBobot = Number(student.total_bobot || 0);
    const totalSkor = Number(student.skor_objektif || 0) + liveEssayScore;
    const nilaiAkhir =
      totalBobot > 0 ? Number(((totalSkor / totalBobot) * 100).toFixed(2)) : 0;
    const isLulus = nilaiAkhir >= Number(student.kkm || 75);

    return {
      skorEssay: Number(liveEssayScore.toFixed(2)),
      nilaiAkhir,
      isLulus
    };
  };

  // Simpan skor untuk 1 siswa aktif (atau seluruh jawaban esai siswa tersebut)
  const handleSaveStudent = async (goNextAfterSave = false) => {
    if (!activeStudent) return;
    const itemsToSave = (activeStudent.jawaban_essay || [])
      .filter((je) => je.answer_id !== null)
      .map((je) => {
        const raw = draftScores[je.answer_id];
        const parsed = raw === '' || raw === undefined ? 0 : Number(raw);
        return {
          answer_id: je.answer_id,
          score: Number.isNaN(parsed) ? 0 : parsed
        };
      });

    if (itemsToSave.length === 0) {
      return notifyWarning('Siswa ini tidak memiliki butir soal esai untuk dinilai.');
    }

    try {
      setSaving(true);
      const res = await api.post(`/api/admin/hasil/koreksi-essay/${exam_id}/simpan`, {
        items: itemsToSave
      });

      if (res.data?.success) {
        const updatedMap = res.data.data?.updated_scores || {};
        const newNilaiAkhir = updatedMap[activeStudent.student_exam_id];

        // Perbarui state lokal tanpa perlu reload penuh
        setSiswaList((prev) =>
          prev.map((st) => {
            if (Number(st.student_exam_id) !== Number(activeStudent.student_exam_id)) {
              return st;
            }
            let totalSkorEsai = 0;
            const updatedJawaban = (st.jawaban_essay || []).map((je) => {
              const found = itemsToSave.find((it) => it.answer_id === je.answer_id);
              const finalScore = found ? found.score : je.score;
              totalSkorEsai += Number(finalScore || 0);
              const flag =
                finalScore >= je.bobot && je.bobot > 0
                  ? 1
                  : finalScore > 0
                    ? 2
                    : 0;
              return {
                ...je,
                score: finalScore,
                is_correct: flag,
                is_graded: true
              };
            });

            return {
              ...st,
              nilai_akhir: newNilaiAkhir !== undefined ? Number(newNilaiAkhir) : st.nilai_akhir,
              skor_essay: Number(totalSkorEsai.toFixed(2)),
              essay_belum_dikoreksi: 0,
              is_fully_graded: true,
              jawaban_essay: updatedJawaban
            };
          })
        );

        // Bersihkan status dirty untuk answer_id siswa ini
        setDirtyAnswerIds((prev) => {
          const next = { ...prev };
          itemsToSave.forEach((it) => {
            delete next[it.answer_id];
          });
          return next;
        });

        notifySuccess(`Nilai esai ${activeStudent.nama} berhasil disimpan!`);

        if (goNextAfterSave) {
          // Cari siswa berikutnya yang belum dikoreksi, atau siswa selanjutnya di daftar
          const nextUngraded = filteredSiswa.find(
            (s, idx) =>
              idx > activeStudentIndex &&
              !s.is_fully_graded &&
              Number(s.student_exam_id) !== Number(activeStudent.student_exam_id)
          );
          if (nextUngraded) {
            setSelectedStudentExamId(nextUngraded.student_exam_id);
          } else if (activeStudentIndex + 1 < filteredSiswa.length) {
            setSelectedStudentExamId(filteredSiswa[activeStudentIndex + 1].student_exam_id);
          } else {
            notifySuccess('Seluruh siswa pada daftar filter saat ini telah selesai dikoreksi.');
          }
        }
      }
    } catch (error) {
      console.error('Error simpan skor esai:', error);
      notifyError(error.response?.data?.message || 'Gagal menyimpan nilai esai.');
    } finally {
      setSaving(false);
    }
  };

  // Simpan massal untuk 1 butir soal aktif (Mode Per Soal)
  const handleSaveBatchByQuestion = async () => {
    if (!activeQuestion) return;
    const itemsToSave = [];

    filteredSiswa.forEach((st) => {
      const je = (st.jawaban_essay || []).find(
        (j) => Number(j.question_id) === Number(activeQuestion.question_id)
      );
      if (je && je.answer_id) {
        const raw = draftScores[je.answer_id];
        const parsed = raw === '' || raw === undefined ? Number(je.score || 0) : Number(raw);
        // Simpan jika dirty atau belum pernah dikoreksi sama sekali
        if (dirtyAnswerIds[je.answer_id] || !je.is_graded) {
          itemsToSave.push({
            answer_id: je.answer_id,
            score: Number.isNaN(parsed) ? 0 : parsed
          });
        }
      }
    });

    if (itemsToSave.length === 0) {
      return notifyWarning('Tidak ada perubahan nilai baru pada butir soal ini.');
    }

    try {
      setSaving(true);
      const res = await api.post(`/api/admin/hasil/koreksi-essay/${exam_id}/simpan`, {
        items: itemsToSave
      });

      if (res.data?.success) {
        notifySuccess(`Berhasil menyimpan skor soal Esai #${activeQuestion.urutan_essay} untuk ${itemsToSave.length} siswa.`);
        await fetchData(true);
      }
    } catch (error) {
      console.error('Error batch save esai:', error);
      notifyError(error.response?.data?.message || 'Gagal menyimpan penilaian massal.');
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    navigate(`/hasil/kelas/${exam_id}`);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] bg-slate-50">
        <div className="w-10 h-10 border-4 border-indigo-200 border-t-indigo-800 rounded-full animate-spin mb-3"></div>
        <p className="text-slate-500 text-sm font-medium">Memuat lembar koreksi soal esai...</p>
      </div>
    );
  }

  if (!ujian) {
    return (
      <div className="p-6 text-center bg-slate-50 min-h-screen flex flex-col items-center justify-center">
        <p className="text-slate-600 font-semibold">Data ujian tidak ditemukan.</p>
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

  const liveResult = computeLiveStudentResult(activeStudent);

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen font-sans text-slate-800">
      {/* ====================================================================
          HEADER NAVIGASI & KARTU PERIODE AKTIF
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="mt-0.5 p-2 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl text-slate-600 transition shadow-sm shrink-0"
            title="Kembali ke Rekap Hasil Kelas"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-800 font-bold text-xs rounded-md">
                {ujian.mapel || 'Mata Pelajaran'}
              </span>
              <span className="px-2.5 py-0.5 bg-amber-100 text-amber-800 font-bold text-xs rounded-md">
                {soalEssay.length} Butir Esai
              </span>
              <span className="text-xs text-slate-500 font-medium">
                • Pengampu: <strong className="text-slate-700">{ujian.guru || 'Admin'}</strong>
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
              Koreksi &amp; Penilaian Soal Esai
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{ujian.judul}</p>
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
          RINGKASAN PROGRES KOREKSI
      ==================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
            <Users size={20} />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Peserta Selesai Ujian
            </p>
            <p className="text-lg font-extrabold text-slate-800">{summaryStats.total} Siswa</p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Clock size={20} />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Perlu Koreksi Esai
            </p>
            <p className="text-lg font-extrabold text-amber-600">{summaryStats.belum} Siswa</p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 size={20} />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Sudah Dikoreksi
            </p>
            <p className="text-lg font-extrabold text-emerald-700">{summaryStats.sudah} Siswa</p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col justify-center">
          <div className="flex justify-between items-center text-xs mb-1.5">
            <span className="font-bold text-slate-500 uppercase text-[11px]">Progres Koreksi</span>
            <span className="font-extrabold text-indigo-900">{summaryStats.persen}%</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="h-2.5 rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${summaryStats.persen}%` }}
            ></div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          FILTER BAR & PEMILIH MODE KOREKSI (PER SISWA VS PER BUTIR SOAL)
      ==================================================================== */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-5 flex flex-col lg:flex-row gap-3 justify-between items-center">
        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
            <input
              type="text"
              placeholder="Cari nama atau NIS siswa..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:ring-2 focus:ring-indigo-400 outline-none"
            />
          </div>

          <select
            value={filterKelas}
            onChange={(e) => setFilterKelas(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
          >
            <option value="ALL">Semua Rombel ({kelasOptions.length})</option>
            {kelasOptions.map((kls) => (
              <option key={kls} value={kls}>
                Kelas {kls}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
          >
            <option value="ALL">Semua Status ({siswaList.length})</option>
            <option value="BELUM">Perlu Koreksi</option>
            <option value="SUDAH">Sudah Dikoreksi</option>
          </select>
        </div>

        {/* Toggle Mode Koreksi */}
        <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 w-full lg:w-auto justify-center">
          <button
            type="button"
            onClick={() => setGradingMode('per_siswa')}
            className={`flex-1 lg:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition ${
              gradingMode === 'per_siswa'
                ? 'bg-indigo-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users size={14} />
            <span>Koreksi Per Siswa</span>
          </button>
          <button
            type="button"
            onClick={() => setGradingMode('per_soal')}
            className={`flex-1 lg:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition ${
              gradingMode === 'per_soal'
                ? 'bg-indigo-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListOrdered size={14} />
            <span>Koreksi Per Butir Soal</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          KONTEN UTAMA
      ==================================================================== */}
      {soalEssay.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-12 text-center">
          <AlertCircle className="w-11 h-11 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-700">Tidak Ada Soal Esai pada Paket Ini</h3>
          <p className="text-xs text-slate-500 mt-1">
            Seluruh butir soal pada mata pelajaran ini bertipe objektif dan telah dinilai otomatis oleh sistem.
          </p>
        </div>
      ) : filteredSiswa.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-12 text-center">
          <Users className="w-11 h-11 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-700">Tidak Ada Siswa Ditemukan</h3>
          <p className="text-xs text-slate-500 mt-1">
            Belum ada peserta yang menyelesaikan ujian atau tidak ada data sesuai filter.
          </p>
        </div>
      ) : gradingMode === 'per_siswa' ? (
        /* ==================================================================
           MODE 1: KOREKSI PER SISWA (SPLIT VIEW DALAM 1 HALAMAN)
        ================================================================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* PANEL KIRI: DAFTAR PESERTA */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden lg:sticky lg:top-4">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                Daftar Siswa ({filteredSiswa.length})
              </span>
              {dirtyCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                  {dirtyCount} belum disimpan
                </span>
              )}
            </div>

            <div className="max-h-[70vh] overflow-y-auto divide-y divide-slate-100">
              {filteredSiswa.map((st, idx) => {
                const isSelected =
                  activeStudent && Number(st.student_exam_id) === Number(activeStudent.student_exam_id);
                const sim = computeLiveStudentResult(st);

                return (
                  <button
                    key={st.student_exam_id}
                    type="button"
                    onClick={() => setSelectedStudentExamId(st.student_exam_id)}
                    className={`w-full text-left px-4 py-3 transition flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-indigo-50/90 border-l-4 border-indigo-800'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-400">#{idx + 1}</span>
                        <p className="text-xs font-bold text-slate-800 truncate">{st.nama}</p>
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[10px] font-semibold">
                          {st.kelas}
                        </span>
                        {st.is_fully_graded ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                            <CheckCircle2 size={11} /> Selesai
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600">
                            <Clock size={11} /> {st.essay_belum_dikoreksi} Esai
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="block text-[10px] text-slate-400 font-semibold">Nilai</span>
                      <span
                        className={`text-sm font-extrabold ${
                          sim.isLulus ? 'text-emerald-700' : 'text-slate-800'
                        }`}
                      >
                        {formatAngka(sim.nilaiAkhir)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* PANEL KANAN: LEMBAR KOREKSI SISWA AKTIF */}
          {activeStudent && (
            <div className="lg:col-span-8 space-y-4">
              {/* Kartu Header Siswa Aktif & Simulasi Nilai Real-time */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 bg-indigo-900 text-white text-[10px] font-bold rounded">
                        Siswa {activeStudentIndex + 1} dari {filteredSiswa.length}
                      </span>
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-700 text-xs font-bold rounded">
                        Kelas {activeStudent.kelas}
                      </span>
                    </div>
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
                      {activeStudent.nama}
                    </h2>
                    <p className="text-xs text-slate-500 font-mono">NIS: {activeStudent.nis}</p>
                  </div>

                  {/* Navigasi Sebelumnya / Berikutnya */}
                  <div className="flex items-center gap-2 self-end sm:self-center">
                    <button
                      type="button"
                      disabled={activeStudentIndex <= 0}
                      onClick={() =>
                        setSelectedStudentExamId(filteredSiswa[activeStudentIndex - 1].student_exam_id)
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 rounded-lg text-xs font-bold transition"
                    >
                      <ChevronLeft size={15} /> Sebelumnya
                    </button>
                    <button
                      type="button"
                      disabled={activeStudentIndex >= filteredSiswa.length - 1}
                      onClick={() =>
                        setSelectedStudentExamId(filteredSiswa[activeStudentIndex + 1].student_exam_id)
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 rounded-lg text-xs font-bold transition"
                    >
                      Berikutnya <ChevronRight size={15} />
                    </button>
                  </div>
                </div>

                {/* Ringkasan Poin Objektif + Esai + Nilai Akhir */}
                <div className="grid grid-cols-3 gap-2.5 mt-3.5 text-center">
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                    <span className="block text-[10px] font-bold uppercase text-slate-400">
                      Poin Objektif
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-slate-800">
                      {formatAngka(activeStudent.skor_objektif)} / {formatAngka(activeStudent.bobot_objektif)}
                    </span>
                  </div>

                  <div className="bg-indigo-50/70 p-2.5 rounded-lg border border-indigo-100">
                    <span className="block text-[10px] font-bold uppercase text-indigo-500">
                      Poin Esai (Input)
                    </span>
                    <span className="text-sm sm:text-base font-extrabold text-indigo-900">
                      {formatAngka(liveResult.skorEssay)} / {formatAngka(activeStudent.bobot_essay)}
                    </span>
                  </div>

                  <div
                    className={`p-2.5 rounded-lg border ${
                      liveResult.isLulus
                        ? 'bg-emerald-50/80 border-emerald-200'
                        : 'bg-rose-50/80 border-rose-200'
                    }`}
                  >
                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                      Nilai Akhir (KKM {activeStudent.kkm})
                    </span>
                    <span
                      className={`text-sm sm:text-base font-extrabold ${
                        liveResult.isLulus ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatAngka(liveResult.nilaiAkhir)} ({liveResult.isLulus ? 'Lulus' : 'Remedial'})
                    </span>
                  </div>
                </div>
              </div>

              {/* Daftar Butir Soal Esai Siswa */}
              {soalEssay.map((sq) => {
                const ansItem = (activeStudent.jawaban_essay || []).find(
                  (j) => Number(j.question_id) === Number(sq.question_id)
                );
                const answerId = ansItem?.answer_id;
                const currentVal =
                  answerId && draftScores[answerId] !== undefined
                    ? draftScores[answerId]
                    : ansItem?.score ?? 0;
                const isGraded = ansItem?.is_graded;
                const imgUrl = resolveMediaUrl(sq.gambar_kunci);

                return (
                  <div
                    key={sq.question_id}
                    className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
                  >
                    {/* Header Butir Soal */}
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 bg-indigo-900 text-white text-xs font-extrabold rounded-md">
                          Soal Esai #{sq.urutan_essay}
                        </span>
                        <span className="px-2.5 py-1 bg-indigo-50 text-indigo-800 border border-indigo-100 text-xs font-bold rounded-md">
                          Bobot Maksimal: {formatAngka(sq.bobot)} Poin
                        </span>
                      </div>

                      {isGraded ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-bold">
                          <Check size={13} /> Sudah Dinilai
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                          <Clock size={13} /> Belum Dikoreksi
                        </span>
                      )}
                    </div>

                    <div className="p-4 sm:p-5 space-y-4">
                      {/* Pertanyaan */}
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1.5">
                          <BookOpen size={13} /> Pertanyaan Soal
                        </p>
                        <div
                          className="text-xs sm:text-sm text-slate-800 leading-relaxed prose prose-sm max-w-none"
                          dangerouslySetInnerHTML={{ __html: sq.teks_soal }}
                        />
                      </div>

                      {/* Jawaban Siswa dengan Highlight Kata Kunci */}
                      <div className="bg-amber-50/50 border border-amber-200/80 rounded-xl p-3.5">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                            <FileText size={13} /> Jawaban Siswa
                          </span>
                          {sq.kata_kunci && (
                            <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1">
                              <Sparkles size={11} /> Kata kunci disorot otomatis
                            </span>
                          )}
                        </div>
                        <div className="text-xs sm:text-sm text-slate-900 whitespace-pre-wrap leading-relaxed bg-white p-3 rounded-lg border border-amber-100">
                          {renderHighlightedAnswer(ansItem?.jawaban_siswa, sq.kata_kunci)}
                        </div>
                      </div>

                      {/* Kunci Jawaban & Rubrik Penilaian Guru */}
                      {(sq.kunci_jawaban || sq.kata_kunci || sq.rubrik_penilaian || imgUrl) && (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                            <KeyRound size={13} className="text-indigo-600" /> Kunci Jawaban &amp; Rubrik Penilaian
                          </p>

                          {sq.kunci_jawaban && (
                            <div className="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200/80">
                              <span className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">
                                Jawaban Ideal:
                              </span>
                              <div
                                className="leading-relaxed"
                                dangerouslySetInnerHTML={{ __html: sq.kunci_jawaban }}
                              />
                            </div>
                          )}

                          {sq.kata_kunci && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-500">Kata Kunci:</span>
                              {sq.kata_kunci
                                .split(/[,;\n]+/)
                                .map((k) => k.trim())
                                .filter(Boolean)
                                .map((kw, kIdx) => (
                                  <span
                                    key={kIdx}
                                    className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded text-[11px] font-bold"
                                  >
                                    {kw}
                                  </span>
                                ))}
                            </div>
                          )}

                          {sq.rubrik_penilaian && (
                            <div className="text-xs text-slate-700 bg-indigo-50/50 p-2.5 rounded-lg border border-indigo-100">
                              <span className="block text-[10px] font-bold text-indigo-700 uppercase mb-0.5">
                                Pedoman / Rubrik Penskoran:
                              </span>
                              <p className="whitespace-pre-wrap leading-relaxed">{sq.rubrik_penilaian}</p>
                            </div>
                          )}

                          {imgUrl && (
                            <div>
                              <span className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1 mb-1">
                                <ImageIcon size={12} /> Gambar Kunci Jawaban:
                              </span>
                              <a href={imgUrl} target="_blank" rel="noreferrer">
                                <img
                                  src={imgUrl}
                                  alt="Kunci Jawaban"
                                  className="max-h-40 rounded-lg border border-slate-200 object-contain bg-white p-1"
                                />
                              </a>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Panel Input Skor Cepat */}
                      <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-500 mr-1">Skor Cepat:</span>
                          {[
                            { label: '0', ratio: 0 },
                            { label: '25%', ratio: 0.25 },
                            { label: '50%', ratio: 0.5 },
                            { label: '75%', ratio: 0.75 },
                            { label: 'Penuh', ratio: 1 }
                          ].map((btn) => (
                            <button
                              key={btn.label}
                              type="button"
                              disabled={!answerId}
                              onClick={() => handleQuickScore(answerId, btn.ratio, sq.bobot)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-indigo-100 hover:text-indigo-900 text-slate-700 transition"
                            >
                              {btn.label} ({formatAngka(sq.bobot * btn.ratio)})
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-center">
                          <label className="text-xs font-bold text-slate-600">Poin:</label>
                          <input
                            type="number"
                            min="0"
                            max={sq.bobot}
                            step="0.5"
                            disabled={!answerId}
                            value={currentVal}
                            onChange={(e) => handleScoreChange(answerId, e.target.value, sq.bobot)}
                            className="w-24 px-3 py-1.5 text-center font-extrabold text-sm text-indigo-950 bg-indigo-50/70 border-2 border-indigo-300 rounded-lg focus:bg-white focus:border-indigo-700 outline-none"
                          />
                          <span className="text-xs font-bold text-slate-500">
                            / {formatAngka(sq.bobot)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Baris Tombol Simpan Sticky di Bawah */}
              <div className="sticky bottom-3 z-10 bg-slate-900 text-white p-3.5 rounded-xl shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs">
                  <span className="text-slate-300">Simulasi Nilai Akhir: </span>
                  <strong className="text-amber-300 text-sm">{formatAngka(liveResult.nilaiAkhir)}</strong>
                  <span className="ml-2 px-2 py-0.5 rounded bg-white/10 text-[11px] font-bold">
                    {liveResult.isLulus ? 'LULUS KKM' : 'REMEDIAL'}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveStudent(false)}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition"
                  >
                    <Save size={15} />
                    <span>{saving ? 'Menyimpan...' : 'Simpan Nilai'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveStudent(true)}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition shadow-sm"
                  >
                    <CheckCircle2 size={15} />
                    <span>Simpan &amp; Lanjut Siswa Berikutnya</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ==================================================================
           MODE 2: KOREKSI PER BUTIR SOAL (BATCH GRADING)
        ================================================================== */
        <div className="space-y-5">
          {/* Tab Pemilih Nomor Soal Esai */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-500 mr-1">Pilih Nomor Soal Esai:</span>
            {soalEssay.map((sq) => {
              const isActive =
                activeQuestion && Number(sq.question_id) === Number(activeQuestion.question_id);
              const ungradedForThisQ = filteredSiswa.filter((st) => {
                const j = (st.jawaban_essay || []).find(
                  (item) => Number(item.question_id) === Number(sq.question_id)
                );
                return j && j.answer_id && !j.is_graded;
              }).length;

              return (
                <button
                  key={sq.question_id}
                  type="button"
                  onClick={() => setSelectedQuestionId(sq.question_id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold border transition ${
                    isActive
                      ? 'bg-indigo-900 text-white border-indigo-900 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50'
                  }`}
                >
                  <span>Esai #{sq.urutan_essay}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    Bobot {formatAngka(sq.bobot)}
                  </span>
                  {ungradedForThisQ > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[10px] font-extrabold">
                      {ungradedForThisQ}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Kartu Referensi Soal Aktif */}
          {activeQuestion && (
            <>
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                    Butir Soal Esai #{activeQuestion.urutan_essay} (Bobot Maksimal: {formatAngka(activeQuestion.bobot)} Poin)
                  </h2>
                </div>

                <div
                  className="text-xs sm:text-sm text-slate-800 leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: activeQuestion.teks_soal }}
                />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                    <span className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      Kunci Jawaban Ideal
                    </span>
                    <div
                      className="text-slate-700"
                      dangerouslySetInnerHTML={{
                        __html: activeQuestion.kunci_jawaban || '<em>Tidak diatur</em>'
                      }}
                    />
                  </div>

                  <div className="bg-indigo-50/50 p-3 rounded-lg border border-indigo-100 text-xs">
                    <span className="block text-[10px] font-bold uppercase text-indigo-600 mb-1">
                      Rubrik Penilaian &amp; Kata Kunci
                    </span>
                    <p className="text-slate-700 whitespace-pre-wrap">
                      {activeQuestion.rubrik_penilaian || 'Tidak ada rubrik khusus.'}
                    </p>
                    {activeQuestion.kata_kunci && (
                      <p className="mt-1.5 text-[11px] font-bold text-emerald-700">
                        Kata Kunci: {activeQuestion.kata_kunci}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Daftar Jawaban Semua Siswa untuk Soal Ini */}
              <div className="space-y-3">
                {filteredSiswa.map((st, idx) => {
                  const ansItem = (st.jawaban_essay || []).find(
                    (j) => Number(j.question_id) === Number(activeQuestion.question_id)
                  );
                  const answerId = ansItem?.answer_id;
                  const currentVal =
                    answerId && draftScores[answerId] !== undefined
                      ? draftScores[answerId]
                      : ansItem?.score ?? 0;

                  return (
                    <div
                      key={st.student_exam_id}
                      className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col lg:flex-row gap-4 justify-between"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <span className="text-xs font-bold text-slate-400">#{idx + 1}</span>
                          <span className="text-sm font-extrabold text-slate-900">{st.nama}</span>
                          <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[11px] font-semibold">
                            {st.kelas}
                          </span>
                          {ansItem?.is_graded ? (
                            <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full text-[10px] font-bold">
                              Sudah Dinilai
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full text-[10px] font-bold">
                              Belum Dikoreksi
                            </span>
                          )}
                        </div>

                        <div className="text-xs sm:text-sm text-slate-800 bg-slate-50 p-3 rounded-lg border border-slate-200/80 whitespace-pre-wrap leading-relaxed">
                          {renderHighlightedAnswer(ansItem?.jawaban_siswa, activeQuestion.kata_kunci)}
                        </div>
                      </div>

                      {/* Input Poin di Kanan */}
                      <div className="lg:w-64 shrink-0 flex flex-col justify-between bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                        <div className="flex flex-wrap gap-1 mb-2.5">
                          {[
                            { label: '0', ratio: 0 },
                            { label: '50%', ratio: 0.5 },
                            { label: 'Penuh', ratio: 1 }
                          ].map((btn) => (
                            <button
                              key={btn.label}
                              type="button"
                              disabled={!answerId}
                              onClick={() => handleQuickScore(answerId, btn.ratio, activeQuestion.bobot)}
                              className="flex-1 py-1 px-2 bg-white hover:bg-indigo-100 text-slate-700 hover:text-indigo-900 border border-slate-200 rounded text-[11px] font-bold transition"
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-600">Skor:</span>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0"
                              max={activeQuestion.bobot}
                              step="0.5"
                              disabled={!answerId}
                              value={currentVal}
                              onChange={(e) =>
                                handleScoreChange(answerId, e.target.value, activeQuestion.bobot)
                              }
                              className="w-20 px-2.5 py-1.5 text-center font-extrabold text-sm text-indigo-950 bg-white border-2 border-indigo-300 rounded-lg focus:border-indigo-700 outline-none"
                            />
                            <span className="text-xs font-bold text-slate-500">
                              / {formatAngka(activeQuestion.bobot)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tombol Simpan Massal Sticky */}
              <div className="sticky bottom-3 z-10 bg-slate-900 text-white p-3.5 rounded-xl shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-xs text-slate-300">
                  Menilai <strong className="text-white">Soal Esai #{activeQuestion.urutan_essay}</strong> untuk{' '}
                  <strong className="text-amber-300">{filteredSiswa.length} siswa</strong> ditampilkan.
                </p>

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveBatchByQuestion}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition shadow-sm"
                >
                  <Save size={15} />
                  <span>
                    {saving
                      ? 'Menyimpan Penilaian...'
                      : `Simpan Semua Skor Esai #${activeQuestion.urutan_essay}`}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default KoreksiEssay;