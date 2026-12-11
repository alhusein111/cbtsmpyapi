import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../../api/axiosConfig';
import { useSettings } from '../../context/SettingsContext';
import {
  ArrowLeft, Printer, CheckCircle, XCircle,
  User, BookOpen, Calendar, Clock, Award,
  FileText, X, Filter, HelpCircle, ClipboardCheck
} from 'lucide-react';
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip
} from 'recharts';
import { notifyError } from '../../utils/alertHelper';

// Normalisasi kategori ujian agar konsisten dengan DaftarHasilUjian & HasilKelas
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return '-';
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return raw;
};

const DetailSiswa = () => {
  const { student_exam_id } = useParams();
  const navigate = useNavigate();
  const { settings: globalSettings } = useSettings() || {};

  const [data, setData] = useState(null);
  const [schoolSettings, setSchoolSettings] = useState({});
  const [activeSettings, setActiveSettings] = useState({
    tahun_ajaran: localStorage.getItem('activeYearText') || 'Memuat...',
    tipe_ujian: 'Memuat...'
  });
  const [loading, setLoading] = useState(true);
  const [filterJawaban, setFilterJawaban] = useState('ALL');
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Helper Format Angka 2 Desimal
  const formatAngka = (val) => {
    const num = Number(val);
    if (Number.isNaN(num)) return '0';
    return Number.isInteger(num) ? String(num) : num.toFixed(2);
  };

  // Helper Bersihkan Tag HTML untuk Ringkasan Teks Soal
  const stripHtml = (html) => {
    if (!html) return '-';
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || '').trim() || '-';
  };

  // Helper Resolusi Logo Sekolah (Selaras dengan HasilKelas.jsx & AnalisisSoal.jsx)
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

  useEffect(() => {
    let isMounted = true;

    const fetchDetailSiswa = async () => {
      try {
        setLoading(true);
        const [detailRes, schoolRes, activeRes] = await Promise.all([
          api.get(`/api/admin/hasil/siswa/${student_exam_id}`),
          api.get('/api/settings').catch(() => ({ data: {} })),
          api.get('/api/settings/aktif').catch(() => ({ data: {} }))
        ]);

        if (!isMounted) return;

        const detailData = detailRes.data?.success ? detailRes.data.data : null;
        if (detailData) {
          setData(detailData);
        }

        const sData = schoolRes.data?.data || schoolRes.data || {};
        setSchoolSettings(sData);

        const aData = activeRes.data?.data || {};
        const formattedTA =
          aData.tahun_pelajaran && aData.semester
            ? `${aData.tahun_pelajaran} (Semester ${aData.semester})`
            : aData.tahun_ajaran ||
              detailData?.tahun_ajaran ||
              localStorage.getItem('activeYearText') ||
              '-';

        const rawTipe =
          aData.tipe_ujian ||
          aData.kode_ujian ||
          detailData?.tipe_ujian ||
          '';

        setActiveSettings({
          tahun_ajaran: formattedTA,
          tipe_ujian: normalizeBaseExamType(rawTipe)
        });
      } catch (error) {
        console.error('Error fetch detail siswa:', error);
        if (isMounted) {
          notifyError(error.response?.data?.message || 'Gagal mengambil detail hasil siswa.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchDetailSiswa();
    return () => {
      isMounted = false;
    };
  }, [student_exam_id]);

  // Navigasi kembali yang sesuai rute di App.jsx (/hasil/kelas/:exam_id)
  const handleBack = () => {
    if (data?.exam_id) {
      navigate(`/hasil/kelas/${data.exam_id}`);
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/hasil/ujian');
    }
  };

  // Filter Daftar Jawaban Berdasarkan Status
  const filteredJawaban = useMemo(() => {
    if (!data?.jawaban) return [];
    if (filterJawaban === 'BENAR') {
      return data.jawaban.filter((item) => Number(item.is_correct) === 1);
    }
    if (filterJawaban === 'SALAH') {
      return data.jawaban.filter((item) => Number(item.is_correct) !== 1);
    }
    return data.jawaban;
  }, [data, filterJawaban]);

  const formatTanggalWaktu = (dateString) => {
    if (!dateString) return '-';
    const d = new Date(dateString);
    return d.toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const hitungDurasi = (mulai, selesai) => {
    if (!mulai || !selesai) return '-';
    const diffMs = new Date(selesai) - new Date(mulai);
    const mins = Math.max(1, Math.round(diffMs / 60000));
    return `${mins} Menit`;
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] bg-slate-50">
        <div className="w-10 h-10 border-4 border-indigo-200 border-t-indigo-800 rounded-full animate-spin mb-3"></div>
        <p className="text-slate-500 text-sm font-medium">Memuat lembar hasil jawaban siswa...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 text-center bg-slate-50 min-h-screen flex flex-col items-center justify-center">
        <p className="text-slate-600 font-semibold">Data lembar jawaban siswa tidak ditemukan.</p>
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

  const nilaiAkhir = Number(data.nilai_akhir || 0);
  const kkm = Number(data.kkm || 75);
  const isLulus = nilaiAkhir >= kkm;

  const jawabanList = data.jawaban || [];
  const totalSoal = data.total_soal ?? jawabanList.length;
  const totalBenar = data.total_benar ?? jawabanList.filter((j) => Number(j.is_correct) === 1).length;
  const totalSalah = data.total_salah ?? Math.max(0, totalSoal - totalBenar);

  const clampedScore = Math.min(100, Math.max(0, nilaiAkhir));
  const chartData = [
    { name: 'Skor Diperoleh', value: clampedScore, color: isLulus ? '#10b981' : '#f43f5e' },
    { name: 'Sisa Skor', value: Number((100 - clampedScore).toFixed(2)), color: '#e2e8f0' }
  ];

  // Gabungkan pengaturan sekolah dari API & SettingsContext agar logo selalu terbaca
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
          HEADER NAVIGASI & KARTU PERIODE AKTIF (SELARAS DENGAN HASILKELAS)
      ==================================================================== */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="mt-0.5 p-2 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl text-slate-600 transition shadow-sm shrink-0"
            title="Kembali ke Hasil Kelas"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-800 font-bold text-xs rounded-md">
                {data.mapel || 'Mata Pelajaran'}
              </span>
              <span className="px-2.5 py-0.5 bg-slate-200/80 text-slate-700 font-bold text-xs rounded-md">
                KKM: {kkm}
              </span>
              <span className="text-xs text-slate-500 font-medium">
                • Pengampu: <strong className="text-slate-700">{data.guru || 'Admin'}</strong>
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
              Lembar Hasil &amp; Koreksi Siswa
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {data.judul}
            </p>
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
          BARIS AKSI: CETAK LEMBAR HASIL (PDF)
      ==================================================================== */}
      <div className="flex flex-wrap items-center justify-end gap-2.5 mb-5">
        <button
          type="button"
          onClick={() => setShowPrintPreview(true)}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl font-bold text-xs transition shadow-sm whitespace-nowrap"
        >
          <Printer size={15} className="shrink-0" />
          <span>Cetak Lembar Hasil (PDF)</span>
        </button>
      </div>

      {/* KARTU PROFIL SISWA & SKOR AKHIR */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
        {/* Identitas Peserta & Ujian */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-indigo-100 text-indigo-800 flex items-center justify-center font-bold text-lg shrink-0">
                  <User size={22} />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                    {data.nama_siswa}
                  </h2>
                  <p className="text-xs text-slate-500 font-mono">
                    NIS: {data.nis || '-'} • Kelas: <strong className="text-slate-700">{data.kelas || '-'}</strong>
                  </p>
                </div>
              </div>

              <span
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-wider ${
                  isLulus ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                }`}
              >
                {isLulus ? `LULUS (KKM ${kkm})` : `REMEDIAL (KKM ${kkm})`}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mt-4 text-xs">
              <div className="flex items-center gap-2.5 text-slate-600">
                <BookOpen className="text-indigo-600 shrink-0" size={16} />
                <div>
                  <span className="block text-[11px] text-slate-400 font-semibold">Mata Pelajaran</span>
                  <span className="font-bold text-slate-800">{data.mapel || '-'}</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 text-slate-600">
                <FileText className="text-indigo-600 shrink-0" size={16} />
                <div>
                  <span className="block text-[11px] text-slate-400 font-semibold">Paket Ujian</span>
                  <span className="font-bold text-slate-800">{data.judul}</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 text-slate-600">
                <Calendar className="text-indigo-600 shrink-0" size={16} />
                <div>
                  <span className="block text-[11px] text-slate-400 font-semibold">Waktu Selesai</span>
                  <span className="font-bold text-slate-800">{formatTanggalWaktu(data.waktu_selesai)}</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 text-slate-600">
                <Clock className="text-indigo-600 shrink-0" size={16} />
                <div>
                  <span className="block text-[11px] text-slate-400 font-semibold">Durasi Pengerjaan</span>
                  <span className="font-bold text-slate-800">
                    {hitungDurasi(data.waktu_mulai, data.waktu_selesai)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Ringkasan Hitungan Soal */}
          <div className="grid grid-cols-3 gap-2.5 mt-5 pt-4 border-t border-slate-100 text-center">
            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
              <span className="block text-[11px] text-slate-500 font-semibold">Total Butir Soal</span>
              <span className="text-base font-extrabold text-slate-800">{totalSoal}</span>
            </div>
            <div className="bg-emerald-50/80 p-2.5 rounded-lg border border-emerald-100">
              <span className="block text-[11px] text-emerald-700 font-semibold">Jawaban Benar</span>
              <span className="text-base font-extrabold text-emerald-700">{totalBenar}</span>
            </div>
            <div className="bg-rose-50/80 p-2.5 rounded-lg border border-rose-100">
              <span className="block text-[11px] text-rose-700 font-semibold">Salah / Kosong</span>
              <span className="text-base font-extrabold text-rose-700">{totalSalah}</span>
            </div>
          </div>
        </div>

        {/* Kartu Visual Skor Akhir (Donut Chart) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 flex flex-col items-center justify-center relative">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">
            <Award size={15} className="text-amber-500" />
            <span>Nilai Akhir Diperoleh</span>
          </div>

          <div className="w-40 h-40 relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  innerRadius={52}
                  outerRadius={70}
                  startAngle={90}
                  endAngle={-270}
                  dataKey="value"
                  stroke="none"
                >
                  {chartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <RechartsTooltip formatter={(v) => `${formatAngka(v)} Poin`} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span
                className={`text-3xl font-extrabold ${
                  isLulus ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {formatAngka(nilaiAkhir)}
              </span>
              <span className="text-[10px] font-bold text-slate-400 uppercase">Skala 100</span>
            </div>
          </div>

          <p className="text-xs text-slate-500 text-center mt-2">
            Batas Ketuntasan Minimal (KKM): <strong className="text-slate-800">{kkm}</strong>
          </p>
        </div>
      </div>

      {/* TABEL RINCIAN JAWABAN PER SOAL */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h3 className="font-bold text-slate-800 text-sm">Rincian Jawaban Per Nomor Soal</h3>
            <p className="text-[11px] text-slate-500">
              Perbandingan jawaban yang dipilih peserta terhadap kunci jawaban paket soal.
            </p>
          </div>

          {/* Filter Status Jawaban */}
          <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-slate-200">
            <Filter size={13} className="text-slate-400 ml-2 mr-1" />
            <button
              type="button"
              onClick={() => setFilterJawaban('ALL')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                filterJawaban === 'ALL'
                  ? 'bg-indigo-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Semua ({totalSoal})
            </button>
            <button
              type="button"
              onClick={() => setFilterJawaban('BENAR')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                filterJawaban === 'BENAR'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Benar ({totalBenar})
            </button>
            <button
              type="button"
              onClick={() => setFilterJawaban('SALAH')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                filterJawaban === 'SALAH'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Salah ({totalSalah})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold tracking-wider">
                <th className="py-3.5 px-4 text-center w-14">No</th>
                <th className="py-3.5 px-4 text-center w-20">Tipe</th>
                <th className="py-3.5 px-4">Ringkasan Butir Pertanyaan</th>
                <th className="py-3.5 px-4 w-56">Jawaban Siswa</th>
                <th className="py-3.5 px-4 w-56">Kunci Jawaban</th>
                <th className="py-3.5 px-4 text-center w-28">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredJawaban.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-10 text-center text-slate-400">
                    <HelpCircle className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    <p className="font-medium">Tidak ada butir soal pada kategori filter ini.</p>
                  </td>
                </tr>
              ) : (
                filteredJawaban.map((item) => {
                  const isCorrect = Number(item.is_correct) === 1;
                  const isUnanswered = item.student_answer === 'Tidak Dijawab';

                  return (
                    <tr
                      key={item.id}
                      className={`transition ${
                        isCorrect ? 'hover:bg-emerald-50/30' : 'hover:bg-rose-50/30'
                      }`}
                    >
                      <td className="py-3.5 px-4 text-center font-bold text-slate-700">
                        {item.nomor}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-600 font-bold text-[10px] rounded">
                          {item.tipe_soal || 'PG'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 max-w-md">
                        <p className="line-clamp-2 leading-relaxed">
                          {stripHtml(item.pertanyaan)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-md font-semibold leading-snug ${
                            isUnanswered
                              ? 'bg-slate-100 text-slate-400 italic'
                              : isCorrect
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border border-rose-200'
                          }`}
                        >
                          {stripHtml(item.student_answer)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-block px-2.5 py-1 rounded-md bg-slate-50 text-slate-700 border border-slate-200 font-medium leading-snug">
                          {stripHtml(item.kunci_jawaban)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        {isCorrect ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[11px]">
                            <CheckCircle size={13} /> Benar
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 font-bold text-[11px]">
                            <XCircle size={13} /> Salah
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ====================================================================
          MODAL PRINT PREVIEW LEMBAR HASIL SISWA (PORTAL TERISOLASI & PROPORSIONAL)
      ==================================================================== */}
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
                  overflow: visible !important;
                }
                .print-table {
                  width: 100% !important;
                  table-layout: fixed !important;
                }
                .print-table th,
                .print-table td {
                  overflow-wrap: break-word !important;
                  word-wrap: break-word !important;
                  word-break: break-word !important;
                }
                @page {
                  size: A4 portrait;
                  margin: 12mm 14mm;
                }
              }
            `}</style>

{/* Toolbar Modal (Sticky di atas & tidak ikut menyusut) */}
            <div className="no-print-toolbar sticky top-0 z-10 shrink-0 w-full max-w-4xl bg-slate-800 text-white px-4 py-3 rounded-xl mb-4 flex items-center justify-between shadow-lg">
              <div className="flex items-center gap-2.5">
                <Printer size={18} className="text-amber-400" />
                <div>
                  <p className="text-xs sm:text-sm font-bold">Pratinjau Cetak Lembar Hasil Ujian Siswa</p>
                  <p className="text-[11px] text-slate-300">
                    Ukuran kertas A4 (Portrait) • {data.nama_siswa} ({data.kelas || '-'})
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

            {/* Lembar Cetak A4 (shrink-0 agar tinggi penuh & bisa di-scroll sampai bawah) */}
            <div className="print-sheet shrink-0 bg-white w-full max-w-4xl p-6 sm:p-10 rounded-xl shadow-2xl text-slate-900 overflow-x-hidden mb-6">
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
                  LEMBAR HASIL EVALUASI UJIAN PESERTA DIDIK
                </h3>
                <p className="text-xs font-semibold text-slate-600 mt-1">
                  Tahun Ajaran {activeSettings.tahun_ajaran} • {activeSettings.tipe_ujian}
                </p>
              </div>

              {/* IDENTITAS PESERTA & NILAI (TANDA ":" SEJAJAR LURUS) */}
              <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-xs mb-5 bg-slate-50 p-4 rounded-lg border border-slate-300">
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[125px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Nama Peserta Didik</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900 break-words">{data.nama_siswa}</span>
                  </div>
                  <div className="grid grid-cols-[125px_10px_1fr] items-baseline">
                    <span className="text-slate-500">NIS / Kelas</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">
                      {data.nis || '-'} / {data.kelas || '-'}
                    </span>
                  </div>
                  <div className="grid grid-cols-[125px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Benar / Salah</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900">
                      {totalBenar} Benar, {totalSalah} Salah (dari {totalSoal})
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="grid grid-cols-[110px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Mata Pelajaran</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900 break-words">{data.mapel || '-'}</span>
                  </div>
                  <div className="grid grid-cols-[110px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Paket Ujian</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-bold text-slate-900 break-words">{data.judul}</span>
                  </div>
                  <div className="grid grid-cols-[110px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Nilai Akhir / Status</span>
                    <span className="font-bold text-slate-700">:</span>
                    <span className="font-extrabold text-slate-900">
                      {formatAngka(nilaiAkhir)} ({isLulus ? 'LULUS' : 'REMEDIAL'} - KKM {kkm})
                    </span>
                  </div>
                </div>
              </div>

              {/* TABEL RINCIAN JAWABAN CETAK (TABLE-FIXED AGAR PAS DI KERTAS A4) */}
              <table className="print-table w-full table-fixed border-collapse border border-slate-400 text-[10px] mb-8">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold uppercase">
                    <th className="border border-slate-400 py-1.5 px-1.5 text-center w-[36px]">No</th>
                    <th className="border border-slate-400 py-1.5 px-2 text-left w-[38%]">Ringkasan Pertanyaan</th>
                    <th className="border border-slate-400 py-1.5 px-2 text-left w-[24%]">Jawaban Siswa</th>
                    <th className="border border-slate-400 py-1.5 px-2 text-left w-[24%]">Kunci Jawaban</th>
                    <th className="border border-slate-400 py-1.5 px-1.5 text-center w-[54px]">Hasil</th>
                  </tr>
                </thead>
                <tbody>
                  {jawabanList.map((item) => {
                    const isCorrect = Number(item.is_correct) === 1;
                    return (
                      <tr key={item.id}>
                        <td className="border border-slate-400 py-1.5 px-1.5 text-center font-semibold align-top">
                          {item.nomor}
                        </td>
                        <td className="border border-slate-400 py-1.5 px-2 align-top break-words">
                          {stripHtml(item.pertanyaan)}
                        </td>
                        <td className="border border-slate-400 py-1.5 px-2 font-medium align-top break-words">
                          {stripHtml(item.student_answer)}
                        </td>
                        <td className="border border-slate-400 py-1.5 px-2 align-top break-words">
                          {stripHtml(item.kunci_jawaban)}
                        </td>
                        <td className="border border-slate-400 py-1.5 px-1.5 text-center font-bold align-top">
                          {isCorrect ? 'Benar' : 'Salah'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* BLOK TANDA TANGAN */}
              <div className="grid grid-cols-2 gap-8 text-xs mt-6 break-inside-avoid">
                <div className="text-center">
                  <p>Orang Tua / Wali Peserta Didik,</p>
                  <div className="h-16"></div>
                  <p className="font-bold underline">........................................</p>
                </div>

                <div className="text-center">
                  <p>
                    {mergedSchool.kota || 'Bandung'}, {tanggalCetak}
                  </p>
                  <p className="font-semibold">Guru Mata Pelajaran</p>
                  <div className="h-16"></div>
                  <p className="font-bold underline">{data.guru || '........................................'}</p>
                  <p className="text-[11px] text-slate-600">Pengampu {data.mapel || 'Mata Pelajaran'}</p>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default DetailSiswa;