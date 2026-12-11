import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axiosConfig';
import { 
  Users, ClipboardList, CheckSquare, AlertTriangle, LogIn, LogOut,
  GraduationCap, ArrowRight, CheckCircle2, Clock, X, BookOpen,
  UserCheck, Eye, Loader2, Sparkles
} from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, 
  PieChart, Pie, Cell, Legend 
} from 'recharts';

const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return 'PSAS';
};

const AdminDashboard = ({ socket }) => {
  const navigate = useNavigate();
  const [resolvedYearId, setResolvedYearId] = useState(localStorage.getItem('activeYearId') || '');

  // 1. STATE TOKEN
  const [tokens, setTokens] = useState({ masuk: '------', keluar: '------' });

  // 2. STATE STATISTIK CBT
  const [stats, setStats] = useState({
    totalSiswa: 0,
    ujianAktif: 0,
    submitHariIni: 0, 
    pelanggaran: 0    
  });

  // 3. STATE GRAFIK CBT
  const [dataNilai, setDataNilai] = useState([]);
  const [dataUjian, setDataUjian] = useState([]);

  // 4. STATE MONITORING E-RAPORT
  const [raportMonitor, setRaportMonitor] = useState(null);
  const [activeExamLabel, setActiveExamLabel] = useState('PSAS');

  // 5. STATE MODAL DETAIL KELAS E-RAPORT
  const [selectedClassCard, setSelectedClassCard] = useState(null);
  const [classDetailData, setClassDetailData] = useState(null);
  const [loadingClassDetail, setLoadingClassDetail] = useState(false);
  const [modalDetailTab, setModalDetailTab] = useState('mapel'); // 'mapel' | 'siswa'

  // FUNGSI TARIK DATA MONITORING E-RAPORT
  const fetchRaportMonitoring = async () => {
    try {
      let yearId = resolvedYearId;
      let labelUjian = 'PSAS';

      const resSet = await api.get('/api/settings/aktif');
      if (resSet.data?.success && resSet.data?.data) {
        const d = resSet.data.data;
        if (d.academic_year_id) {
          yearId = String(d.academic_year_id);
          setResolvedYearId(yearId);
          localStorage.setItem('activeYearId', yearId);
        }
        const rawLabel = d.tipe_ujian || d.kode_ujian || 'PSAS';
        labelUjian = rawLabel;
        setActiveExamLabel(rawLabel);
      }

      if (!yearId) return;

      const resMon = await api.get('/api/raport/monitoring', {
        params: { academic_year_id: yearId, tipe_ujian: labelUjian }
      });
      if (resMon.data?.success) {
        setRaportMonitor(resMon.data);
      }
    } catch (error) {
      console.error('Gagal mengambil monitoring E-Raport:', error);
    }
  };

  // BUKA POPUP DETAIL KELAS SAAT CARD DIKLIK
  const handleOpenClassDetail = async (cls) => {
    setSelectedClassCard(cls);
    setClassDetailData(null);
    setModalDetailTab('mapel');
    setLoadingClassDetail(true);

    try {
      const res = await api.get(`/api/raport/monitoring/kelas/${cls.class_id}`, {
        params: {
          academic_year_id: resolvedYearId,
          tipe_ujian: activeExamLabel || raportMonitor?.tipe_ujian || 'PSAS'
        }
      });
      if (res.data?.success) {
        setClassDetailData(res.data);
      }
    } catch (error) {
      console.error('Gagal memuat detail kelas E-Raport:', error);
    } finally {
      setLoadingClassDetail(false);
    }
  };

  const handleCloseClassDetail = () => {
    setSelectedClassCard(null);
    setClassDetailData(null);
  };

  // FUNGSI TARIK SEMUA DATA AWAL DARI BACKEND
  const fetchDashboardData = async () => {
    try {
      const resToken = await api.get('/api/admin/tokens'); 
      if (resToken.data) {
        setTokens({ masuk: resToken.data.token_masuk, keluar: resToken.data.token_keluar });
      }

      const resDashboard = await api.get('/api/admin/dashboard');
      
      if (resDashboard.data && resDashboard.data.success) {
        const { stats } = resDashboard.data;

        setStats({
          totalSiswa: stats.siswaLogin || 0,
          ujianAktif: stats.ujianAktif || 0,
          submitHariIni: stats.submitHariIni || 0, 
          pelanggaran: stats.pelanggaran || 0
        });

        if (resDashboard.data.grafik_nilai) setDataNilai(resDashboard.data.grafik_nilai);
        if (resDashboard.data.grafik_ujian) setDataUjian(resDashboard.data.grafik_ujian);
      }
    } catch (error) {
      console.error('Gagal mengambil data dashboard:', error);
    }
  };

  useEffect(() => {
    fetchDashboardData();
    fetchRaportMonitoring();

    if (!socket) return;

    socket.off('token:update');
    socket.off('dashboard:update');

    socket.on('token:update', (data) => { 
      setTokens({ masuk: data.token_masuk, keluar: data.token_keluar });
    });

    socket.on('dashboard:update', (dataTerbaru) => {
      if (dataTerbaru.stats) {
        setStats(prev => ({ ...prev, ...dataTerbaru.stats }));
      }
      if (dataTerbaru.grafik_nilai) setDataNilai(dataTerbaru.grafik_nilai);
      if (dataTerbaru.grafik_ujian) setDataUjian(dataTerbaru.grafik_ujian);
    });

    return () => {
      socket.off('token:update');
      socket.off('dashboard:update');
    };
  }, [socket]);

  const totalSiswaUjian = dataUjian.reduce((acc, curr) => acc + curr.value, 0);
  const siswaSelesai = dataUjian.find(d => d.name === 'Selesai' || d.name === 'Finished')?.value || 0;
  const persentaseSelesai = totalSiswaUjian > 0 ? Math.round((siswaSelesai / totalSiswaUjian) * 100) : 0;

  const renderColorfulLegendText = (value, entry) => {
    let label = value;
    if (value === 'Finished' || value === 'Selesai') label = `Finished (${persentaseSelesai}%)`;
    if (value === 'In Progress' || value === 'Proses') label = `In Progress (${Math.round(((entry.payload.value) / totalSiswaUjian) * 100)}%)`;
    if (value === 'Not Started' || value === 'Belum') label = `Not Started (${Math.round(((entry.payload.value) / totalSiswaUjian) * 100)}%)`;
    return <span style={{ color: '#475569', fontSize: '12px', fontWeight: '500', marginRight: '10px' }}>{label}</span>;
  };

  const baseExamBadge = normalizeBaseExamType(activeExamLabel);
  const requiresDeskripsi = raportMonitor?.requires_deskripsi ?? baseExamBadge !== 'PSTS';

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
    <div className="space-y-8 animate-in fade-in duration-500">
      
      {/* --- SECTION TOKEN --- */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-emerald-50 rounded-2xl p-6 flex justify-between items-center border border-emerald-100 shadow-sm">
          <div>
            <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider mb-2">Token Masuk</p>
            <h2 className="text-4xl font-black text-emerald-700 tracking-widest mb-2">{tokens.masuk}</h2>
            <p className="text-sm text-emerald-600/80">Digunakan untuk login pertama kali di CBT</p>
          </div>
          <div className="bg-emerald-200/50 p-4 rounded-xl text-emerald-600 shadow-sm">
            <LogIn size={32} strokeWidth={2} />
          </div>
        </div>

        <div className="bg-indigo-50 rounded-2xl p-6 flex justify-between items-center border border-indigo-100 shadow-sm">
          <div>
            <p className="text-xs font-bold text-indigo-600 uppercase tracking-wider mb-2">Token Keluar</p>
            <h2 className="text-4xl font-black text-indigo-700 tracking-widest mb-2">{tokens.keluar}</h2>
            <p className="text-sm text-indigo-600/80">Digunakan untuk mengakhiri sesi ujian</p>
          </div>
          <div className="bg-indigo-200/50 p-4 rounded-xl text-indigo-600 shadow-sm">
            <LogOut size={32} strokeWidth={2} />
          </div>
        </div>
      </div>

      {/* --- 4 KARTU STATISTIK --- */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* 1. Card Total Siswa */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Total Students</p>
              <h3 className="text-3xl font-black text-blue-900">{stats.totalSiswa}</h3>
            </div>
            <div className="p-2 bg-blue-50/80 rounded-lg text-blue-800">
              <Users size={20} strokeWidth={2.5} />
            </div>
          </div>
          <div className="mt-5 flex items-end gap-1.5 h-6">
            <div className="w-full bg-blue-200/60 h-[20%] rounded-t-sm"></div>
            <div className="w-full bg-blue-300/60 h-[40%] rounded-t-sm"></div>
            <div className="w-full bg-blue-400/60 h-[30%] rounded-t-sm"></div>
            <div className="w-full bg-blue-500/80 h-[50%] rounded-t-sm"></div>
            <div className="w-full bg-blue-700/90 h-[70%] rounded-t-sm"></div>
            <div className="w-full bg-blue-900 h-full rounded-t-sm"></div>
          </div>
        </div>

        {/* 2. Card Ujian Aktif */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Active Exams</p>
              <h3 className="text-3xl font-black text-emerald-600">{stats.ujianAktif}</h3>
            </div>
            <div className="p-2 bg-emerald-50 rounded-lg text-emerald-700">
              <ClipboardList size={20} strokeWidth={2.5} />
            </div>
          </div>
          <div className="mt-5 flex items-end gap-1.5 h-6">
            <div className="w-full bg-emerald-300/60 h-[30%] rounded-t-sm"></div>
            <div className="w-full bg-emerald-400/70 h-[50%] rounded-t-sm"></div>
            <div className="w-full bg-emerald-200/50 h-[20%] rounded-t-sm"></div>
            <div className="w-full bg-emerald-500/80 h-[60%] rounded-t-sm"></div>
            <div className="w-full bg-emerald-600/90 h-[40%] rounded-t-sm"></div>
            <div className="w-full bg-emerald-800 h-[80%] rounded-t-sm"></div>
          </div>
        </div>

        {/* 3. Card Submit Hari Ini */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Submit Hari Ini</p>
              <h3 className="text-3xl font-black text-blue-900">{stats.submitHariIni}</h3>
            </div>
            <div className="p-2 bg-blue-50/80 rounded-lg text-blue-800">
              <CheckSquare size={20} strokeWidth={2.5} />
            </div>
          </div>
          <div className="mt-6">
            <div className="flex justify-between items-center mb-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Progress</span>
              <span className="text-[10px] font-bold text-slate-800">{Math.min(100, (stats.submitHariIni / stats.totalSiswa) * 100 || 0).toFixed(0)}%</span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-1.5">
              <div className="bg-blue-900 h-1.5 rounded-full" style={{ width: `${Math.min(100, (stats.submitHariIni / stats.totalSiswa) * 100 || 0)}%` }}></div>
            </div>
          </div>
        </div>

        {/* 4. Card Pelanggaran Siswa */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Pelanggaran Siswa</p>
              <h3 className="text-3xl font-black text-rose-600">{stats.pelanggaran}</h3>
            </div>
            <div className="p-2 bg-rose-50 rounded-lg text-rose-600">
              <AlertTriangle size={20} strokeWidth={2.5} />
            </div>
          </div>
          <div className="mt-6">
            <div className="flex justify-between items-center mb-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Warning Level</span>
              <span className="text-[10px] font-bold text-rose-600">Terpantau</span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-1.5">
              <div className="bg-rose-500 h-1.5 rounded-full" style={{ width: stats.pelanggaran > 0 ? '100%' : '0%' }}></div>
            </div>
          </div>
        </div>
      </div>

      {/* --- GRAFIK DARI DATABASE --- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* BarChart (Average Scores) */}
        <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-lg font-bold text-slate-800 mb-6 flex items-center justify-between">
            Rata-rata Nilai per Mata Pelajaran
            <span className="text-slate-400 cursor-pointer">⋮</span>
          </h3>
          <div className="h-72 w-full">
            {dataNilai.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dataNilai} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="mapel" axisLine={false} tickLine={false} tick={{fill: '#475569', fontSize: 12, fontWeight: 600}} dy={10} />
                  <YAxis axisLine={false} tickLine={false} tick={{fill: '#475569', fontSize: 12}} />
                  <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                  <Bar dataKey="nilai" fill="#1e3a8a" radius={[2, 2, 0, 0]} barSize={35} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-slate-400">Belum ada data nilai</div>
            )}
          </div>
        </div>

        {/* PieChart (Exam Completion Donut) */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col">
          <h3 className="text-lg font-bold text-slate-800 mb-2">Ujian Selesai</h3>
          <div className="flex-1 w-full flex flex-col justify-center items-center relative min-h-75">
            {dataUjian.length > 0 ? (
              <>
                <div className="absolute flex flex-col items-center justify-center top-[42%] left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-10">
                  <span className="text-3xl font-black text-slate-800">{persentaseSelesai}%</span>
                  <span className="text-xs font-bold text-slate-600 mt-1">Finished</span>
                </div>
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart margin={{ top: 10, right: 10, bottom: 20, left: 10 }}>
                    <Pie 
                      data={dataUjian} 
                      innerRadius={65}  
                      outerRadius={85}  
                      paddingAngle={2} 
                      dataKey="value" 
                      stroke="none"
                      cx="50%"
                      cy="45%"
                    >
                      {dataUjian.map((entry, index) => {
                        let barColor = '#e2e8f0'; 
                        if(entry.name === 'Selesai' || entry.name === 'Finished') barColor = '#047857'; 
                        if(entry.name === 'Proses' || entry.name === 'In Progress') barColor = '#1e3a8a'; 
                        
                        return <Cell key={`cell-${index}`} fill={entry.color || barColor} />;
                      })}
                    </Pie>
                    <Tooltip contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                    <Legend 
                      iconType="circle" 
                      verticalAlign="bottom" 
                      formatter={renderColorfulLegendText}
                      wrapperStyle={{ paddingTop: '15px' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-slate-400">Belum ada data ujian</div>
            )}
          </div>
        </div>
      </div>

      {/* --- WIDGET MONITORING PROGRES E-RAPORT KURMER --- */}
      {raportMonitor && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <GraduationCap size={24} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-800">Monitoring Progres E-Raport</h3>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800">
                    Periode {activeExamLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {requiresDeskripsi
                    ? 'Klik kartu kelas untuk cek rincian Nilai Raport + Deskripsi Capaian Kompetensi & kewalian (Absensi, Catatan & Ekskul)'
                    : 'Klik pada kartu kelas peserta ujian untuk melihat detail pengisian nilai guru mapel & kewalian'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate('/raport/monitoring')}
              className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition shrink-0"
            >
              Detail Monitoring <ArrowRight size={14} />
            </button>
          </div>

          {/* 3 Ringkasan Mini */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase">
                  {requiresDeskripsi ? 'Progres Nilai & Deskripsi' : 'Progres Input Nilai'}
                </p>
                <p className="text-2xl font-black text-indigo-900 mt-0.5">
                  {raportMonitor.summary.overall_persen_nilai}%
                </p>
              </div>
              <div className="px-2.5 h-10 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
                {raportMonitor.summary.total_slot_selesai}/{raportMonitor.summary.total_slot_mapel}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200/70 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-emerald-600 uppercase">Kelas Siap Cetak</p>
                <p className="text-2xl font-black text-emerald-700 mt-0.5">
                  {raportMonitor.rekap_kelas.filter(k => k.persen_mapel === 100).length}{' '}
                  <span className="text-xs font-semibold text-emerald-600">
                    / {raportMonitor.rekap_kelas.length} Kelas
                  </span>
                </p>
              </div>
              <CheckCircle2 size={24} className="text-emerald-600" />
            </div>

            <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200/70 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-amber-600 uppercase">Antrean Mapel Belum Lengkap</p>
                <p className="text-2xl font-black text-amber-700 mt-0.5">
                  {raportMonitor.summary.jumlah_mapel_belum}
                </p>
              </div>
              <Clock size={24} className="text-amber-600" />
            </div>
          </div>

          {/* Progress Bar Per Kelas (Interaktif - Klik untuk Popup Detail) */}
          {raportMonitor.rekap_kelas.length === 0 ? (
            <div className="p-8 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
              Belum ada kelas peserta ujian aktif pada periode <strong>{activeExamLabel}</strong>.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {raportMonitor.rekap_kelas.map((cls) => (
                <button
                  key={cls.class_id}
                  type="button"
                  onClick={() => handleOpenClassDetail(cls)}
                  className="text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/20 hover:shadow-sm transition-all group cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-300"
                >
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-800 group-hover:text-indigo-900">
                          {cls.nama_kelas}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                          {cls.total_siswa} Siswa
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        Wali: <strong className="font-medium text-slate-700">{cls.nama_wali}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-xs font-black ${
                          cls.persen_mapel === 100 ? 'text-emerald-600' : 'text-indigo-700'
                        }`}
                      >
                        {cls.persen_mapel}%
                      </span>
                      <Eye
                        size={14}
                        className="text-slate-300 group-hover:text-indigo-600 transition-colors"
                      />
                    </div>
                  </div>

                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        cls.persen_mapel === 100 ? 'bg-emerald-500' : 'bg-indigo-600'
                      }`}
                      style={{ width: `${cls.persen_mapel}%` }}
                    />
                  </div>

                  <div className="flex justify-between text-[11px] text-slate-500 mt-2 font-medium">
                    <span>
                      Mapel: <strong className="text-slate-700">{cls.mapel_selesai}/{cls.total_mapel}</strong> Lengkap
                    </span>
                    <span>
                      Kewalian:{' '}
                      <strong className={cls.persen_wali === 100 ? 'text-emerald-700' : 'text-slate-700'}>
                        {cls.wali_terisi}/{cls.total_siswa}
                      </strong>{' '}
                      Siswa
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          MODAL POPUP DETAIL MONITORING E-RAPORT PER KELAS
      ====================================================================== */}
      {selectedClassCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
          onClick={handleCloseClassDetail}
        >
          <div
            className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-950 to-indigo-900 text-white flex justify-between items-center shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold">
                    Detail Progres Kelas {selectedClassCard.nama_kelas}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/15 text-indigo-100">
                    {activeExamLabel} ({baseExamBadge})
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
                            <th className="py-2.5 px-3 whitespace-nowrap w-32">Progres</th>
                            <th className="py-2.5 px-3 whitespace-nowrap text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {classDetailData.detail_mapel.map((m) => {
                            const nilaiCount = m.nilai_terisi ?? m.terisi;
                            const descCount = m.deskripsi_terisi ?? 0;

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
                                      m.status === 'Lengkap'
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {m.status_detail || m.status}
                                  </span>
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

export default AdminDashboard;