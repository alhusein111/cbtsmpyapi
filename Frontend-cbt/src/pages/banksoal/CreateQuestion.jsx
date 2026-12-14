import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Save,
  Plus,
  Trash2,
  Image as ImageIcon,
  CheckCircle2,
  FileText,
  ListChecks,
  HelpCircle,
  GitCompareArrows,
  AlignLeft,
  X,
  Bold,
  Italic,
  Underline,
  Subscript,
  Superscript,
  Loader2,
  Lock
} from 'lucide-react';
import { toast } from 'sonner';
import api from '../../api/axiosConfig';

const MAX_IMAGE_SIZE = 500 * 1024; // 500 KB (sesuai limit Multer di server.js)

const TIPE_SOAL_OPTIONS = [
  { value: 'PG', label: 'Pilihan Ganda (PG)', icon: ListChecks, desc: 'Opsi A–E dengan 1 kunci benar' },
  { value: 'BS', label: 'Benar / Salah (BS)', icon: HelpCircle, desc: 'Pernyataan 2 pilihan (Benar / Salah)' },
  { value: 'MJ', label: 'Menjodohkan (MJ)', icon: GitCompareArrows, desc: 'Pasangan teks/gambar kiri & kanan' },
  { value: 'ESSAY', label: 'Uraian / Esai (ESSAY)', icon: AlignLeft, desc: 'Jawaban terbuka + kunci & rubrik' }
];

const CreateQuestion = () => {
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams] = useSearchParams();

  const initialExamId =
    params.examId || params.id || searchParams.get('examId') || searchParams.get('exam_id') || '';
  const initialSubjectId =
    params.subjectId || searchParams.get('subjectId') || searchParams.get('subject_id') || '';

  const [subjects, setSubjects] = useState([]);
  const [subjectId, setSubjectId] = useState(String(initialSubjectId || ''));
  const [examId] = useState(String(initialExamId || ''));
  const [examInfo, setExamInfo] = useState(null);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);

  const [tipeSoal, setTipeSoal] = useState('PG');
  const [bobot, setBobot] = useState(1);
  const [teksSoal, setTeksSoal] = useState('');
  const [gambarSoalFile, setGambarSoalFile] = useState(null);
  const [gambarSoalPreview, setGambarSoalPreview] = useState('');

  // State PG & BS
  const [opsiList, setOpsiList] = useState([
    { teks_opsi: '', is_correct: true, file: null, preview: '' },
    { teks_opsi: '', is_correct: false, file: null, preview: '' },
    { teks_opsi: '', is_correct: false, file: null, preview: '' },
    { teks_opsi: '', is_correct: false, file: null, preview: '' }
  ]);

  // State Menjodohkan (MJ)
  const [matchingList, setMatchingList] = useState([
    { kunci_kiri: '', kunci_kanan: '', file_kiri: null, preview_kiri: '', file_kanan: null, preview_kanan: '' },
    { kunci_kiri: '', kunci_kanan: '', file_kiri: null, preview_kiri: '', file_kanan: null, preview_kanan: '' },
    { kunci_kiri: '', kunci_kanan: '', file_kiri: null, preview_kiri: '', file_kanan: null, preview_kanan: '' }
  ]);

  // State Essay (ESSAY)
  const [essayData, setEssayData] = useState({
    kunci_jawaban: '',
    kata_kunci: '',
    rubrik_penilaian: '',
    file_kunci: null,
    preview_kunci: ''
  });

  const [isSaving, setIsSaving] = useState(false);
  const editorRef = useRef(null);

  // Muat daftar mata pelajaran (/api/master/subjects) & detail ujian secara paralel
  useEffect(() => {
    let isMounted = true;

    const fetchInitialData = async () => {
      setIsLoadingMeta(true);
      try {
        const [resSub, resExam] = await Promise.all([
          api.get('/api/master/subjects').catch((err) => {
            console.warn('Gagal memuat daftar mapel:', err);
            return { data: { data: [] } };
          }),
          initialExamId
            ? api.get(`/api/exams/${initialExamId}`).catch((err) => {
                console.warn('Info ujian tidak dimuat:', err);
                return { data: { data: null } };
              })
            : Promise.resolve({ data: { data: null } })
        ]);

        if (!isMounted) return;

        const fetchedSubjects = resSub.data?.data || [];
        setSubjects(fetchedSubjects);

        const ex = resExam.data?.data || null;
        if (ex) {
          setExamInfo(ex);
          const resolvedSubId = ex.subject_id || initialSubjectId;
          if (resolvedSubId) {
            setSubjectId(String(resolvedSubId));
          }
        } else if (initialSubjectId) {
          setSubjectId(String(initialSubjectId));
        }
      } finally {
        if (isMounted) setIsLoadingMeta(false);
      }
    };

    fetchInitialData();
    return () => {
      isMounted = false;
    };
  }, [initialExamId, initialSubjectId]);

  const isSubjectLocked = Boolean(examInfo?.subject_id || initialSubjectId);

  // Reset template opsi saat tipe soal diganti
  const handleChangeTipeSoal = (newTipe) => {
    setTipeSoal(newTipe);
    if (newTipe === 'BS') {
      setOpsiList([
        { teks_opsi: 'Benar', is_correct: true, file: null, preview: '' },
        { teks_opsi: 'Salah', is_correct: false, file: null, preview: '' }
      ]);
    } else if (newTipe === 'PG' && opsiList.length < 4) {
      setOpsiList([
        { teks_opsi: '', is_correct: true, file: null, preview: '' },
        { teks_opsi: '', is_correct: false, file: null, preview: '' },
        { teks_opsi: '', is_correct: false, file: null, preview: '' },
        { teks_opsi: '', is_correct: false, file: null, preview: '' }
      ]);
    }
  };

  const applyFormat = (cmd) => {
    document.execCommand(cmd, false, null);
    if (editorRef.current) {
      setTeksSoal(editorRef.current.innerHTML);
    }
  };

  // Handler Gambar Utama Soal
  const handleGambarSoalChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) {
      toast.error('Ukuran gambar maksimal 500 KB!');
      return;
    }
    setGambarSoalFile(file);
    setGambarSoalPreview(URL.createObjectURL(file));
  };

  // Handler PG / BS
  const handleOpsiChange = (idx, field, value) => {
    setOpsiList((prev) =>
      prev.map((item, i) => {
        if (field === 'is_correct') {
          return { ...item, is_correct: i === idx };
        }
        return i === idx ? { ...item, [field]: value } : item;
      })
    );
  };

  const handleOpsiFileChange = (idx, file) => {
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) {
      toast.error('Ukuran gambar opsi maksimal 500 KB!');
      return;
    }
    const preview = URL.createObjectURL(file);
    setOpsiList((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, file, preview } : item))
    );
  };

  const addOpsi = () => {
    if (opsiList.length >= 5) {
      toast.info('Maksimal 5 opsi jawaban (A–E).');
      return;
    }
    setOpsiList((prev) => [...prev, { teks_opsi: '', is_correct: false, file: null, preview: '' }]);
  };

  const removeOpsi = (idx) => {
    if (opsiList.length <= 2) {
      toast.warning('Minimal harus ada 2 opsi jawaban.');
      return;
    }
    setOpsiList((prev) => {
      const filtered = prev.filter((_, i) => i !== idx);
      if (!filtered.some((o) => o.is_correct) && filtered.length > 0) {
        filtered[0].is_correct = true;
      }
      return filtered;
    });
  };

  // Handler Menjodohkan (MJ)
  const handleMatchingChange = (idx, field, value) => {
    setMatchingList((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const handleMatchingFileChange = (idx, side, file) => {
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) {
      toast.error('Ukuran gambar pasangan maksimal 500 KB!');
      return;
    }
    const preview = URL.createObjectURL(file);
    setMatchingList((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              [`file_${side}`]: file,
              [`preview_${side}`]: preview
            }
          : item
      )
    );
  };

  const addMatchingPair = () => {
    setMatchingList((prev) => [
      ...prev,
      { kunci_kiri: '', kunci_kanan: '', file_kiri: null, preview_kiri: '', file_kanan: null, preview_kanan: '' }
    ]);
  };

  const removeMatchingPair = (idx) => {
    if (matchingList.length <= 2) {
      toast.warning('Minimal harus ada 2 pasangan menjodohkan.');
      return;
    }
    setMatchingList((prev) => prev.filter((_, i) => i !== idx));
  };

  // Validasi & Simpan Soal
  const handleSubmit = async (e, saveAndAddAnother = false) => {
    e.preventDefault();

    if (!subjectId) {
      toast.error('Silakan pilih Mata Pelajaran terlebih dahulu.');
      return;
    }

    const plainTextSoal = (editorRef.current?.innerText || teksSoal || '').trim();
    if (!plainTextSoal && !gambarSoalFile) {
      toast.error('Pertanyaan / teks soal atau gambar soal wajib diisi.');
      return;
    }

    const formData = new FormData();
    if (examId) formData.append('exam_id', examId);
    formData.append('subject_id', subjectId);
    formData.append('tipe_soal', tipeSoal);
    formData.append('teks_soal', teksSoal);
    formData.append('bobot', Number(bobot) || 1);

    if (gambarSoalFile) {
      formData.append('gambar_soal', gambarSoalFile);
    }

    if (tipeSoal === 'PG' || tipeSoal === 'BS') {
      const validOpsi = opsiList.filter((o) => o.teks_opsi.trim() !== '' || o.file);
      if (validOpsi.length < 2) {
        toast.error('Minimal harus mengisi 2 pilihan jawaban (teks atau gambar).');
        return;
      }
      if (!validOpsi.some((o) => o.is_correct)) {
        toast.error('Pilih salah satu opsi sebagai Kunci Jawaban yang benar!');
        return;
      }

      const payloadOpsi = validOpsi.map((o) => ({
        teks_opsi: o.teks_opsi,
        is_correct: o.is_correct ? 1 : 0,
        gambar_opsi: null
      }));
      formData.append('opsi_jawaban', JSON.stringify(payloadOpsi));

      validOpsi.forEach((o, idx) => {
        if (o.file) {
          formData.append(`gambar_opsi_${idx}`, o.file);
        }
      });
    } else if (tipeSoal === 'MJ') {
      const validPairs = matchingList.filter(
        (m) => (m.kunci_kiri.trim() || m.file_kiri) && (m.kunci_kanan.trim() || m.file_kanan)
      );
      if (validPairs.length < 2) {
        toast.error('Minimal harus ada 2 pasangan kiri & kanan yang terisi lengkap (teks atau gambar).');
        return;
      }

      const payloadMJ = validPairs.map((m) => ({
        kunci_kiri: m.kunci_kiri.trim() || null,
        kunci_kanan: m.kunci_kanan.trim() || null,
        gambar_kiri: null,
        gambar_kanan: null
      }));
      formData.append('matchings', JSON.stringify(payloadMJ));

      validPairs.forEach((m, idx) => {
        if (m.file_kiri) formData.append(`gambar_kiri_${idx}`, m.file_kiri);
        if (m.file_kanan) formData.append(`gambar_kanan_${idx}`, m.file_kanan);
      });
    } else if (tipeSoal === 'ESSAY') {
      if (!essayData.kunci_jawaban.trim() && !essayData.rubrik_penilaian.trim() && !essayData.file_kunci) {
        toast.error('Isi minimal Kunci Jawaban Referensi atau Rubrik Penilaian untuk soal Essay.');
        return;
      }

      formData.append(
        'essay',
        JSON.stringify({
          kunci_jawaban: essayData.kunci_jawaban.trim() || null,
          kata_kunci: essayData.kata_kunci.trim() || null,
          rubrik_penilaian: essayData.rubrik_penilaian.trim() || null,
          gambar_kunci: null
        })
      );

      if (essayData.file_kunci) {
        formData.append('gambar_kunci', essayData.file_kunci);
      }
    }

    setIsSaving(true);
    try {
      const res = await api.post('/api/questions/tambah', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.data?.success) {
        toast.success('Butir soal berhasil disimpan!');
        if (saveAndAddAnother) {
          setTeksSoal('');
          if (editorRef.current) editorRef.current.innerHTML = '';
          setGambarSoalFile(null);
          setGambarSoalPreview('');
          handleChangeTipeSoal(tipeSoal);
          setEssayData({
            kunci_jawaban: '',
            kata_kunci: '',
            rubrik_penilaian: '',
            file_kunci: null,
            preview_kunci: ''
          });
        } else {
          navigate(-1);
        }
      }
    } catch (err) {
      console.error('Error tambah soal:', err);
      toast.error(err.response?.data?.message || 'Gagal menyimpan soal ke database.');
    } finally {
      setIsSaving(false);
    }
  };

  const hasMatchingSubjectOption = subjects.some((sub) => String(sub.id) === String(subjectId));

  return (
    <div className="w-full max-w-5xl mx-auto font-sans text-slate-800 pb-10">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="p-2.5 bg-white border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-100 transition shadow-xs"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
              <FileText className="text-indigo-700" size={24} />
              <span>Tambah Butir Soal Baru</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {examInfo
                ? `Paket Ujian: ${examInfo.judul || examInfo.nama_mapel}`
                : 'Buat butir soal Pilihan Ganda, Benar/Salah, Menjodohkan, atau Uraian (Essay)'}
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-6">
        {/* KARTU 1: KONFIGURASI DASAR & PILIH TIPE SOAL */}
        <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-8">
              <label className="flex items-center justify-between text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                <span>Mata Pelajaran *</span>
                {isSubjectLocked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold normal-case text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                    <Lock size={11} /> Terkunci sesuai Paket Ujian
                  </span>
                )}
              </label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                disabled={isSubjectLocked || isLoadingMeta}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none disabled:bg-slate-100 disabled:text-slate-700 disabled:cursor-not-allowed"
                required
              >
                <option value="">
                  {isLoadingMeta ? 'Memuat mata pelajaran...' : '-- Pilih Mata Pelajaran --'}
                </option>
                {!hasMatchingSubjectOption && subjectId && examInfo?.nama_mapel && (
                  <option value={subjectId}>{examInfo.nama_mapel}</option>
                )}
                {subjects.map((sub) => (
                  <option key={sub.id} value={String(sub.id)}>
                    {sub.nama_mapel} {sub.kode_mapel ? `(${sub.kode_mapel})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                Bobot Nilai Soal *
              </label>
              <input
                type="number"
                min="0.5"
                step="0.5"
                value={bobot}
                onChange={(e) => setBobot(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-indigo-950 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>
          </div>

          {/* PILIHAN TIPE SOAL */}
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
              Bentuk / Tipe Soal *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {TIPE_SOAL_OPTIONS.map((item) => {
                const Icon = item.icon;
                const active = tipeSoal === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => handleChangeTipeSoal(item.value)}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all flex flex-col justify-between ${
                      active
                        ? 'border-indigo-700 bg-indigo-50/70 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className={`p-1.5 rounded-lg ${active ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                        <Icon size={16} />
                      </span>
                      {active && <CheckCircle2 size={16} className="text-indigo-700" />}
                    </div>
                    <div className={`text-xs font-bold ${active ? 'text-indigo-950' : 'text-slate-800'}`}>
                      {item.label}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* KARTU 2: PERTANYAAN / STIMULUS SOAL */}
        <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Pertanyaan / Stimulus Soal *
            </label>

            <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button type="button" onClick={() => applyFormat('bold')} className="p-1.5 hover:bg-white rounded text-slate-700" title="Tebal (Bold)">
                <Bold size={14} />
              </button>
              <button type="button" onClick={() => applyFormat('italic')} className="p-1.5 hover:bg-white rounded text-slate-700" title="Miring (Italic)">
                <Italic size={14} />
              </button>
              <button type="button" onClick={() => applyFormat('underline')} className="p-1.5 hover:bg-white rounded text-slate-700" title="Garis Bawah">
                <Underline size={14} />
              </button>
              <button type="button" onClick={() => applyFormat('subscript')} className="p-1.5 hover:bg-white rounded text-slate-700" title="Subscript (H₂O)">
                <Subscript size={14} />
              </button>
              <button type="button" onClick={() => applyFormat('superscript')} className="p-1.5 hover:bg-white rounded text-slate-700" title="Superscript (x²)">
                <Superscript size={14} />
              </button>
            </div>
          </div>

          <div
            ref={editorRef}
            contentEditable
            onInput={(e) => setTeksSoal(e.currentTarget.innerHTML)}
            data-placeholder="Ketik pertanyaan atau stimulus soal di sini..."
            className="w-full min-h-[140px] p-4 border border-slate-300 rounded-xl text-sm sm:text-base text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-white leading-relaxed empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400"
          />

          {/* Upload Gambar Utama Soal */}
          <div className="pt-2">
            <label className="block text-xs font-bold text-slate-600 mb-2">
              Gambar Pendukung Soal (Opsional — Maks. 500 KB)
            </label>
            {!gambarSoalPreview ? (
              <label className="flex items-center justify-center gap-2 w-full sm:w-80 px-4 py-3 border-2 border-dashed border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:border-indigo-400 hover:bg-indigo-50/40 cursor-pointer transition">
                <ImageIcon size={16} className="text-indigo-600" />
                <span>Pilih Gambar Soal (JPG/PNG/WEBP)</span>
                <input type="file" accept="image/*" onChange={handleGambarSoalChange} className="hidden" />
              </label>
            ) : (
              <div className="relative inline-block border border-slate-200 rounded-xl p-2 bg-slate-50">
                <img src={gambarSoalPreview} alt="Preview Soal" className="max-h-48 rounded-lg object-contain" />
                <button
                  type="button"
                  onClick={() => {
                    setGambarSoalFile(null);
                    setGambarSoalPreview('');
                  }}
                  className="absolute -top-2 -right-2 p-1.5 bg-rose-600 text-white rounded-full shadow-md hover:bg-rose-700"
                  title="Hapus Gambar"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* KARTU 3A: OPSI JAWABAN (PG & BS) */}
        {(tipeSoal === 'PG' || tipeSoal === 'BS') && (
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-800">
                  {tipeSoal === 'BS' ? 'Pilihan Benar / Salah & Kunci Jawaban' : 'Pilihan Jawaban (A–E) & Kunci Jawaban'}
                </h3>
                <p className="text-xs text-slate-500">
                  Klik lingkaran di sebelah kiri huruf opsi untuk menandai <b>Kunci Jawaban Benar</b>.
                </p>
              </div>

              {tipeSoal === 'PG' && opsiList.length < 5 && (
                <button
                  type="button"
                  onClick={addOpsi}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition"
                >
                  <Plus size={14} />
                  <span>Tambah Opsi ({String.fromCharCode(65 + opsiList.length)})</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              {opsiList.map((opsi, idx) => {
                const huruf = String.fromCharCode(65 + idx);
                return (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-xl border-2 transition-all ${
                      opsi.is_correct
                        ? 'border-emerald-500 bg-emerald-50/40'
                        : 'border-slate-200 bg-slate-50/40'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleOpsiChange(idx, 'is_correct', true)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg font-bold text-xs shrink-0 transition ${
                          opsi.is_correct
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'bg-white border border-slate-300 text-slate-700 hover:border-emerald-400'
                        }`}
                      >
                        <CheckCircle2 size={15} />
                        <span>Opsi {huruf} {opsi.is_correct ? '(Kunci)' : ''}</span>
                      </button>

                      <input
                        type="text"
                        value={opsi.teks_opsi}
                        onChange={(e) => handleOpsiChange(idx, 'teks_opsi', e.target.value)}
                        placeholder={`Tulis teks jawaban untuk Opsi ${huruf}...`}
                        className="flex-1 px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                      />

                      <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:border-indigo-400 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                        <ImageIcon size={14} className="text-indigo-600" />
                        <span>{opsi.file ? 'Ganti Gambar' : 'Gambar'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleOpsiFileChange(idx, e.target.files?.[0])}
                          className="hidden"
                        />
                      </label>

                      {tipeSoal === 'PG' && opsiList.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeOpsi(idx)}
                          className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg self-end sm:self-center"
                          title="Hapus Opsi"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>

                    {opsi.preview && (
                      <div className="mt-2.5 ml-2 relative inline-block">
                        <img src={opsi.preview} alt={`Preview Opsi ${huruf}`} className="max-h-28 rounded-lg border border-slate-200 bg-white p-1" />
                        <button
                          type="button"
                          onClick={() =>
                            setOpsiList((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, file: null, preview: '' } : item))
                            )
                          }
                          className="absolute -top-2 -right-2 p-1 bg-rose-600 text-white rounded-full"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* KARTU 3B: PASANGAN MENJODOHKAN (MJ — TEKS & GAMBAR KIRI/KANAN) */}
        {tipeSoal === 'MJ' && (
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Pasangan Soal Menjodohkan (Kiri ↔ Kanan)</h3>
                <p className="text-xs text-slate-500">
                  Isi pasangan yang benar sejajar per baris. Setiap sisi dapat berupa <b>teks, gambar, atau kombinasi keduanya</b> (sistem otomatis mengacak sisi kanan saat ujian siswa).
                </p>
              </div>
              <button
                type="button"
                onClick={addMatchingPair}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition"
              >
                <Plus size={14} />
                <span>Tambah Pasangan</span>
              </button>
            </div>

            <div className="space-y-3.5">
              {matchingList.map((pair, idx) => (
                <div key={idx} className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-900 bg-indigo-100 px-2.5 py-0.5 rounded-md">
                      Pasangan #{idx + 1}
                    </span>
                    {matchingList.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeMatchingPair(idx)}
                        className="text-xs text-rose-600 hover:underline flex items-center gap-1 font-semibold"
                      >
                        <Trash2 size={13} /> Hapus Baris
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* SISI KIRI (PREMIS) */}
                    <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                      <label className="block text-[11px] font-bold text-slate-500 uppercase">
                        Item Kiri (Premis / Pertanyaan)
                      </label>
                      <input
                        type="text"
                        value={pair.kunci_kiri}
                        onChange={(e) => handleMatchingChange(idx, 'kunci_kiri', e.target.value)}
                        placeholder="Teks item kiri (kosongkan jika hanya gambar)..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <div className="flex items-center justify-between">
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:underline cursor-pointer">
                          <ImageIcon size={14} />
                          <span>{pair.file_kiri ? 'Ganti Gambar Kiri' : 'Upload Gambar Kiri'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleMatchingFileChange(idx, 'kiri', e.target.files?.[0])}
                            className="hidden"
                          />
                        </label>
                      </div>
                      {pair.preview_kiri && (
                        <div className="relative inline-block pt-1">
                          <img src={pair.preview_kiri} alt="Kiri" className="max-h-24 rounded-lg border border-slate-200" />
                          <button
                            type="button"
                            onClick={() =>
                              setMatchingList((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, file_kiri: null, preview_kiri: '' } : it))
                              )
                            }
                            className="absolute -top-1 -right-2 p-1 bg-rose-600 text-white rounded-full"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* SISI KANAN (PASANGAN JAWABAN) */}
                    <div className="bg-white p-3 rounded-xl border border-emerald-200 space-y-2">
                      <label className="block text-[11px] font-bold text-emerald-700 uppercase">
                        Item Kanan (Pasangan Jawaban Benar)
                      </label>
                      <input
                        type="text"
                        value={pair.kunci_kanan}
                        onChange={(e) => handleMatchingChange(idx, 'kunci_kanan', e.target.value)}
                        placeholder="Teks pasangan kanan (kosongkan jika hanya gambar)..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <div className="flex items-center justify-between">
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer">
                          <ImageIcon size={14} />
                          <span>{pair.file_kanan ? 'Ganti Gambar Kanan' : 'Upload Gambar Kanan'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleMatchingFileChange(idx, 'kanan', e.target.files?.[0])}
                            className="hidden"
                          />
                        </label>
                      </div>
                      {pair.preview_kanan && (
                        <div className="relative inline-block pt-1">
                          <img src={pair.preview_kanan} alt="Kanan" className="max-h-24 rounded-lg border border-slate-200" />
                          <button
                            type="button"
                            onClick={() =>
                              setMatchingList((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, file_kanan: null, preview_kanan: '' } : it))
                              )
                            }
                            className="absolute -top-1 -right-2 p-1 bg-rose-600 text-white rounded-full"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* KARTU 3C: KUNCI REFERENSI & RUBRIK PENILAIAN (ESSAY) */}
        {tipeSoal === 'ESSAY' && (
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-indigo-200 shadow-sm space-y-4">
            <div>
              <h3 className="text-sm font-bold text-indigo-950">Kunci Jawaban Referensi &amp; Pedoman Penskoran (Essay)</h3>
              <p className="text-xs text-slate-500">
                Digunakan sebagai acuan guru saat mengoreksi jawaban esai siswa (tidak ditampilkan kepada peserta ujian).
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Kunci Jawaban Ideal / Referensi *
              </label>
              <textarea
                rows={4}
                value={essayData.kunci_jawaban}
                onChange={(e) => setEssayData((prev) => ({ ...prev, kunci_jawaban: e.target.value }))}
                placeholder="Tuliskan jawaban lengkap yang diharapkan dari siswa..."
                className="w-full p-3.5 border border-slate-300 rounded-xl text-sm text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Kata Kunci Penilaian (Opsional — pisahkan dengan koma)
                </label>
                <input
                  type="text"
                  value={essayData.kata_kunci}
                  onChange={(e) => setEssayData((prev) => ({ ...prev, kata_kunci: e.target.value }))}
                  placeholder="Contoh: fotosintesis, klorofil, oksigen, cahaya matahari"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Rubrik / Kriteria Penskoran (Opsional)
                </label>
                <input
                  type="text"
                  value={essayData.rubrik_penilaian}
                  onChange={(e) => setEssayData((prev) => ({ ...prev, rubrik_penilaian: e.target.value }))}
                  placeholder="Contoh: Skor penuh jika menjelaskan proses & 3 faktor utama"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-2">
                Gambar Pembahasan / Kunci Jawaban (Opsional — Maks. 500 KB)
              </label>
              {!essayData.preview_kunci ? (
                <label className="inline-flex items-center gap-2 px-4 py-2.5 border border-dashed border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:border-indigo-400 cursor-pointer">
                  <ImageIcon size={15} className="text-indigo-600" />
                  <span>Unggah Gambar Kunci Jawaban</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (file.size > MAX_IMAGE_SIZE) {
                        toast.error('Ukuran gambar maksimal 500 KB!');
                        return;
                      }
                      setEssayData((prev) => ({
                        ...prev,
                        file_kunci: file,
                        preview_kunci: URL.createObjectURL(file)
                      }));
                    }}
                    className="hidden"
                  />
                </label>
              ) : (
                <div className="relative inline-block border border-slate-200 rounded-xl p-2 bg-slate-50">
                  <img src={essayData.preview_kunci} alt="Kunci Essay" className="max-h-40 rounded-lg" />
                  <button
                    type="button"
                    onClick={() => setEssayData((prev) => ({ ...prev, file_kunci: null, preview_kunci: '' }))}
                    className="absolute -top-2 -right-2 p-1 bg-rose-600 text-white rounded-full"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TOMBOL AKSI SIMPAN */}
        <div className="flex flex-col sm:flex-row justify-end items-stretch sm:items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            disabled={isSaving}
            className="px-5 py-2.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-xl text-sm font-bold transition"
          >
            Batal
          </button>

          <button
            type="button"
            onClick={(e) => handleSubmit(e, true)}
            disabled={isSaving}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-xl text-sm font-bold transition disabled:opacity-50"
          >
            <Plus size={16} />
            <span>Simpan &amp; Tambah Soal Lagi</span>
          </button>

          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl text-sm font-bold shadow-sm transition disabled:opacity-50"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{isSaving ? 'Menyimpan...' : 'Simpan Soal'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default CreateQuestion;