import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axiosConfig';
import { 
  ChevronLeft, ChevronRight, Download, Trash2, 
  Search, AlertTriangle, Calendar, ArrowUpDown 
} from 'lucide-react';
import Swal from 'sweetalert2';

const FullActivityLog = () => {
  const [logs, setLogs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const navigate = useNavigate();

  // ==========================================
  // 🔥 STATE BARU: FILTER, SORTIR & PAGINASI
  // ==========================================
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState(''); // Format: YYYY-MM-DD
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' = Terbaru, 'asc' = Terlama
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10); // Default 10 baris

  const fetchAllLogs = async () => {
    try {
      setIsLoading(true);
      const response = await api.get('/api/admin/logs');
      setLogs(response.data?.data || []);
    } catch (error) {
      console.error("Gagal mengambil log:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAllLogs();
  }, []);

  // Reset ke halaman 1 jika ada perubahan filter, pencarian, atau baris per halaman
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedDate, sortOrder, itemsPerPage]);

  // ==========================================
  // 🔥 MATA RANTAI PROSES DATA (FILTER & SORT)
  // ==========================================
  const processedLogs = React.useMemo(() => {
    let result = [...logs];

    // 1. Filter Berdasarkan Pencarian Kata Kunci
    if (searchTerm) {
      const lowerSearch = searchTerm.toLowerCase();
      result = result.filter(log => 
        (log.text?.toLowerCase() || '').includes(lowerSearch) ||
        (log.id?.toString() || '').includes(lowerSearch) ||
        (log.type?.toLowerCase() || '').includes(lowerSearch)
      );
    }

    // 2. Filter Berdasarkan Pilihan Tanggal
    if (selectedDate) {
      result = result.filter(log => log.time && log.time.includes(selectedDate));
    }

    // 3. Logika Pengurutan Sesuai Pilihan (Terbaru / Terlama)
    result.sort((a, b) => {
      return sortOrder === 'desc' ? b.id - a.id : a.id - b.id;
    });

    return result;
  }, [logs, searchTerm, selectedDate, sortOrder]);

  // ==========================================
  // 🔥 LOGIKA DAN PERHITUNGAN PAGINASI
  // ==========================================
  const totalItems = processedLogs.length;
  const isAll = itemsPerPage === 'all';
  const totalPages = isAll ? 1 : Math.ceil(totalItems / itemsPerPage);

  const startIndex = isAll ? 0 : (currentPage - 1) * itemsPerPage;
  const endIndex = isAll ? totalItems : Math.min(startIndex + Number(itemsPerPage), totalItems);

  // Data terpotong khusus yang dirender pada tabel saat ini
  const currentItems = processedLogs.slice(startIndex, endIndex);

  // ==========================================
  // 🔥 FUNGSI EXPORT CSV (Mengikuti Hasil Filter)
  // ==========================================
  const handleExportCSV = () => {
    if (processedLogs.length === 0) {
      Swal.fire('Kosong', 'Tidak ada data log yang sesuai filter untuk di-export.', 'warning');
      return;
    }

    const headers = ['ID', 'Waktu', 'Tipe', 'Pesan Aktivitas'];
    const rows = processedLogs.map(log => [
      log.id || '',
      log.time || '',
      log.type || 'info',
      `"${(log.text || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Log_Aktivitas_Filtered_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleTruncateLogs = async () => {
    const konfirmasi = await Swal.fire({
      title: 'Kosongkan & Reset Log?',
      text: 'PERINGATAN: Semua riwayat log dari seluruh siswa & ujian akan DIHAPUS TOTAL dan ID di-reset ke 1. Tindakan ini tidak bisa dibatalkan!',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus Total!',
      cancelButtonText: 'Batal'
    });

    if (konfirmasi.isConfirmed) {
      try {
        const res = await api.delete('/api/admin/logs/truncate');
        if (res.data.success) {
          Swal.fire('Berhasil!', 'Table log dibersihkan dan Auto Increment di-reset.', 'success');
          setLogs([]);
        }
      } catch (error) {
        console.error(error);
        Swal.fire('Gagal!', 'Terjadi kesalahan sistem saat mengosongkan log.', 'error');
      }
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* ATAS: Navigasi tombol balik & aksi global */}
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-bold text-slate-600 hover:text-slate-900 bg-slate-100 px-3 py-2 rounded-xl transition shrink-0">
          <ChevronLeft size={16} /> Kembali ke Monitoring
        </button>
        
        <div className="flex flex-wrap gap-2 w-full sm:w-auto justify-end">
          <button onClick={handleExportCSV} className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl transition shadow-sm">
            <Download size={16} /> Export CSV
          </button>
          <button onClick={handleTruncateLogs} className="flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm rounded-xl transition shadow-sm">
            <Trash2 size={16} /> Kosongkan Log (Truncate)
          </button>
        </div>
      </div>

      {/* BOX INDUK TABEL */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
        
        {/* TITEL BARIS JUDUL */}
        <div>
          <h1 className="text-xl font-bold text-slate-800">Riwayat Log Lengkap</h1>
          <p className="text-xs text-slate-400 mt-0.5">Total terekam: {totalItems} baris data ditemukan</p>
        </div>

        {/* CONTROLS BARIS FILTER & PAGINASI ATAS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          
          {/* 1. Kolom Input Pencarian */}
          <div className="relative w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input 
              type="text" 
              placeholder="Cari ID, Tipe atau teks..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-blue-500 focus:bg-white transition-all" 
            />
          </div>

          {/* 2. Kolom Input Filter Tanggal */}
          <div className="relative w-full">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={16} />
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-blue-500 focus:bg-white text-slate-600 transition-all cursor-pointer" 
            />
          </div>

          {/* 3. Kolom Dropdown Pengurutan (Sort) */}
          <div className="relative w-full">
            <ArrowUpDown className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={16} />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-blue-500 focus:bg-white text-slate-600 appearance-none cursor-pointer"
            >
              <option value="desc">Urutkan: Terbaru</option>
              <option value="asc">Urutkan: Terlama</option>
            </select>
          </div>

          {/* 4. Kolom Jumlah Tampilan Data (Limit Per Halaman) */}
          <div className="w-full flex items-center justify-between sm:justify-end gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Tampilkan:</span>
            <select
              value={itemsPerPage}
              onChange={(e) => setItemsPerPage(e.target.value)}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value={10}>10 Baris</option>
              <option value={20}>20 Baris</option>
              <option value={50}>50 Baris</option>
              <option value="all">Semua Data</option>
            </select>
          </div>

        </div>

        {/* AREA INTI DATA TABEL */}
        {isLoading ? (
          <div className="text-center py-12 text-slate-400 animate-pulse font-medium">Memuat riwayat log...</div>
        ) : (
          <div className="border border-slate-100 rounded-xl overflow-hidden">
            <div className="max-h-[500px] overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-bold text-slate-500 sticky top-0 border-b border-slate-200 z-10">
                  <tr>
                    <th className="px-6 py-3.5 w-20">ID</th>
                    <th className="px-6 py-3.5 w-32">Waktu</th>
                    <th className="px-6 py-3.5 w-24">Tipe</th>
                    <th className="px-6 py-3.5">Detail Aktivitas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {currentItems.length > 0 ? currentItems.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-3 font-mono text-xs text-slate-400">#{log.id}</td>
                      <td className="px-6 py-3 text-slate-500 text-xs">{log.time}</td>
                      <td className="px-6 py-3">
                        <span className={`px-2 py-0.5 text-[10px] font-bold rounded-md ${
                          log.type === 'start' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
                          log.type === 'warning' ? 'bg-amber-50 text-amber-700 border border-amber-100' :
                          log.type === 'error' ? 'bg-rose-50 text-rose-700 border border-rose-100' :
                          'bg-blue-50 text-blue-700 border border-blue-100'
                        }`}>
                          {log.type?.toUpperCase() || 'INFO'}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-slate-700 text-xs font-medium leading-relaxed">{log.text}</td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan="4" className="text-center py-10 text-slate-400 font-medium bg-slate-50/50">Tidak ada log aktivitas ditemukan.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==========================================
            🔥 KONTROL FOOTER PAGINASI INTERAKTIF 
           ========================================== */}
        {!isLoading && totalItems > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-3 border-t border-slate-100">
            {/* Sisi Kiri: Info Data */}
            <p className="text-xs text-slate-400 font-medium">
              Menampilkan <span className="font-bold text-slate-700">{totalItems === 0 ? 0 : startIndex + 1}</span> sampai <span className="font-bold text-slate-700">{endIndex}</span> dari <span className="font-bold text-slate-700">{totalItems}</span> data log
            </p>

            {/* Sisi Kanan: Navigasi Tombol Paginasi */}
            {!isAll && totalPages > 1 && (
              <div className="flex items-center gap-1 bg-slate-50 p-1 border border-slate-200/60 rounded-xl">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  className="p-1.5 rounded-lg border border-transparent disabled:opacity-40 disabled:hover:bg-transparent text-slate-500 hover:text-slate-800 hover:bg-white hover:border-slate-200 transition-all shadow-none disabled:cursor-not-allowed"
                >
                  <ChevronLeft size={16} />
                </button>

                {/* Angka Halaman Dinamis */}
                {[...Array(totalPages)].map((_, index) => {
                  const pageNum = index + 1;
                  // Logika pemendekan jika halaman sangat banyak
                  if (totalPages > 5 && Math.abs(currentPage - pageNum) > 1 && pageNum !== 1 && pageNum !== totalPages) {
                    if (pageNum === 2 || pageNum === totalPages - 1) {
                      return <span key={pageNum} className="px-1.5 text-xs text-slate-400">...</span>;
                    }
                    return null;
                  }

                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`min-w-8 h-8 flex items-center justify-center text-xs font-bold rounded-lg transition-all ${
                        currentPage === pageNum
                          ? 'bg-white border border-slate-200 text-blue-600 shadow-sm'
                          : 'text-slate-500 hover:bg-white/60 hover:text-slate-800'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  className="p-1.5 rounded-lg border border-transparent disabled:opacity-40 disabled:hover:bg-transparent text-slate-500 hover:text-slate-800 hover:bg-white hover:border-slate-200 transition-all shadow-none disabled:cursor-not-allowed"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
};

export default FullActivityLog;