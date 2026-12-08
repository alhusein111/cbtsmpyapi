import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Download, Search, School, ArrowUpDown,
  ChevronUp, ChevronDown, Eye, RefreshCw, AlertTriangle,
  Calendar, ClipboardCheck, X, Printer, FileText, Layers
} from 'lucide-react';
import XLSX from 'xlsx-js-style';
import api from '../../api/axiosConfig';
import { notifySuccess, notifyError, notifyWarning } from '../../utils/alertHelper';

// Normalisasi kategori ujian agar sinkron dengan backend
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return 'PSAS';
};

const EXAM_FULL_TITLE = {
  PSTS: 'PENILAIAN SUMATIF TENGAH SEMESTER (PSTS)',
  PSAS: 'PENILAIAN SUMATIF AKHIR SEMESTER (PSAS)',
  PSAT: 'PENILAIAN SUMATIF AKHIR TAHUN (PSAT)',
  PSAJ: 'PENILAIAN SUMATIF AKHIR JENJANG (PSAJ)'
};

// Urutan Baku Mata Pelajaran DKN / Leger
const SUBJECT_ORDER_RULES = [
  { rank: 1, keywords: ['pendidikan agama', 'pai'] },
  { rank: 2, keywords: ['pendidikan pancasila', 'ppkn', 'pkn'] },
  { rank: 3, keywords: ['bahasa indonesia'] },
  { rank: 4, keywords: ['matematika'] },
  { rank: 5, keywords: ['ilmu pengetahuan alam', 'ipa'] },
  { rank: 6, keywords: ['ilmu pengetahuan sosial', 'ips'] },
  { rank: 7, keywords: ['bahasa inggris'] },
  { rank: 8, keywords: ['seni budaya', 'seni'] },
  { rank: 9, keywords: ['pjok', 'pendidikan jasmani', 'penjas'] },
  { rank: 10, keywords: ['informatika', 'tik'] },
  { rank: 11, keywords: ['bahasa sunda'] },
  { rank: 12, keywords: ["al-qur'an", 'alquran', 'quran hadits', 'hadits'] },
  { rank: 13, keywords: ['bahasa arab'] }
];

const getSubjectOrderRank = (namaMapel) => {
  const normalized = String(namaMapel || '').trim().toLowerCase();
  for (const rule of SUBJECT_ORDER_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return rule.rank;
    }
  }
  return 99;
};

const sortSubjectsByCurriculum = (list) => {
  return [...(list || [])].sort((a, b) => {
    const rankA = getSubjectOrderRank(a.nama_mapel);
    const rankB = getSubjectOrderRank(b.nama_mapel);
    if (rankA !== rankB) return rankA - rankB;
    return String(a.nama_mapel || '').localeCompare(String(b.nama_mapel || ''));
  });
};

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Ubah path relatif logo (/uploads/...) menjadi URL absolut agar terbaca di dalam iframe srcDoc
const resolveAssetUrl = (rawPath) => {
  const clean = String(rawPath || '').trim();
  if (!clean) return '';
  if (/^(https?:\/\/|data:|blob:)/i.test(clean)) return clean;

  const base = api?.defaults?.baseURL || window.location.origin;
  try {
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const normalizedPath = clean.startsWith('/') ? clean.slice(1) : clean;
    return new URL(normalizedPath, normalizedBase).href;
  } catch {
    return clean;
  }
};

const LegerNilai = () => {
  const [academicYearId, setAcademicYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [academicYearText, setAcademicYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');

  // Jenis Ujian Aktif (disinkronkan dengan InputNilaiRaport.jsx & DataKewalian.jsx)
  const [tipeUjian, setTipeUjian] = useState('PSAS');

  const [myClasses, setMyClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');

  const [subjects, setSubjects] = useState([]);
  const [legerRows, setLegerRows] = useState([]);
  const [loading, setLoading] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('raport'); // 'raport' | 'ujian'
  const [sortConfig, setSortConfig] = useState({ key: 'nama_siswa', direction: 'asc' });

  // State Modal Preview & Cetak DKN PDF
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printScope, setPrintScope] = useState('single'); // 'single' | 'tingkat_7' | 'tingkat_8' | 'tingkat_9'
  const [loadingPrintData, setLoadingPrintData] = useState(false);
  const [printSheets, setPrintSheets] = useState([]);
  const [skippedEmptyClasses, setSkippedEmptyClasses] = useState([]);
  const [schoolMeta, setSchoolMeta] = useState({
    nama_sekolah: 'SMP YAPI',
    alamat_sekolah: '',
    logo_url: '',
    kepala_sekolah_nama: '.........................',
    kepala_sekolah_nip: '-'
  });
  const [waliKelasMap, setWaliKelasMap] = useState({});
  const printIframeRef = useRef(null);

  // 1. Ambil Tahun Ajaran Aktif, Jenis Ujian Aktif & Profil Sekolah (termasuk Logo)
  useEffect(() => {
    const fetchInitialMeta = async () => {
      try {
        const [resSetting, resGlobal] = await Promise.all([
          api.get('/api/settings/aktif'),
          api.get('/api/settings')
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

        if (resGlobal.data?.success && resGlobal.data?.data) {
          const g = resGlobal.data.data;
          const rawLogo = g.logo_sekolah || g.logo || g.school_logo || '';
          setSchoolMeta({
            nama_sekolah: g.nama_sekolah || 'SMP YAPI',
            alamat_sekolah: g.alamat_sekolah || '',
            logo_url: resolveAssetUrl(rawLogo),
            kepala_sekolah_nama: g.kepala_sekolah_nama || '.........................',
            kepala_sekolah_nip: g.kepala_sekolah_nip || '-'
          });
        }
      } catch (err) {
        console.error('Error mengambil pengaturan aktif:', err);
      }
    };
    fetchInitialMeta();
  }, []);

  // 2. Ambil daftar kelas binaan wali kelas / admin & data wali kelas
  useEffect(() => {
    if (!academicYearId) return;
    const fetchClassesAndWali = async () => {
      try {
        const [resClasses, resWali] = await Promise.all([
          api.get('/api/homeroom/my-classes', {
            params: { academic_year_id: academicYearId }
          }),
          api.get('/api/homeroom/teachers', {
            params: { academic_year_id: academicYearId }
          })
        ]);

        if (resClasses.data.success) {
          const list = resClasses.data.classes || [];
          setMyClasses(list);
          if (list.length > 0 && !list.some(c => String(c.id) === String(selectedClassId))) {
            setSelectedClassId(String(list[0].id));
          }
        }

        if (resWali.data?.success) {
          const mapWali = {};
          (resWali.data.data || []).forEach(w => {
            mapWali[String(w.class_id)] = {
              nama_lengkap: w.nama_lengkap || '.........................',
              nuptk: w.nuptk || '-'
            };
          });
          setWaliKelasMap(mapWali);
        }
      } catch (err) {
        console.error('Error memuat kelas leger:', err);
      }
    };
    fetchClassesAndWali();
  }, [academicYearId]);

  // 3. Ambil data leger setiap kali kelas, tahun ajaran, atau tipe ujian berubah
  useEffect(() => {
    if (academicYearId && selectedClassId) {
      fetchLeger(false);
    }
  }, [academicYearId, selectedClassId, tipeUjian]);

  const fetchLeger = async (showToast = false) => {
    setLoading(true);
    try {
      const res = await api.get('/api/homeroom/leger', {
        params: {
          class_id: selectedClassId,
          academic_year_id: academicYearId,
          tipe_ujian: tipeUjian
        }
      });
      if (res.data.success) {
        setSubjects(sortSubjectsByCurriculum(res.data.subjects || []));
        setLegerRows(res.data.data || []);
        if (showToast) {
          notifySuccess('Data leger nilai berhasil dimuat ulang.');
        }
      }
    } catch {
      notifyError('Gagal mengambil data leger kelas.');
    } finally {
      setLoading(false);
    }
  };

  // Daftar tingkat kelas yang tersedia pada akses user (misal: ['7', '8', '9'])
  const availableTingkatList = useMemo(() => {
    const setTingkat = new Set();
    myClasses.forEach(c => {
      const clean = String(c.tingkat || '').replace(/[^0-9]/g, '');
      if (clean) setTingkat.add(clean);
    });
    return Array.from(setTingkat).sort((a, b) => Number(a) - Number(b));
  }, [myClasses]);

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc';
    setSortConfig({ key, direction });
  };

  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) return <ArrowUpDown size={13} className="inline ml-1 text-slate-300" />;
    return sortConfig.direction === 'asc'
      ? <ChevronUp size={13} className="inline ml-1 text-indigo-600" />
      : <ChevronDown size={13} className="inline ml-1 text-indigo-600" />;
  };

  const processedRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = q
      ? legerRows.filter(
          r =>
            (r.nama_siswa || '').toLowerCase().includes(q) ||
            (r.nis || '').toLowerCase().includes(q)
        )
      : legerRows;

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      let aVal;
      let bVal;

      if (sortConfig.key === 'total_nilai') {
        aVal = viewMode === 'raport' ? a.total_nilai : a.total_ujian;
        bVal = viewMode === 'raport' ? b.total_nilai : b.total_ujian;
      } else if (sortConfig.key === 'rata_rata') {
        aVal = viewMode === 'raport' ? a.rata_rata : a.rata_rata_ujian;
        bVal = viewMode === 'raport' ? b.rata_rata : b.rata_rata_ujian;
      } else if (sortConfig.key === 'ranking') {
        aVal = viewMode === 'raport' ? a.ranking : a.ranking_ujian;
        bVal = viewMode === 'raport' ? b.ranking : b.ranking_ujian;
      } else {
        aVal = a[sortConfig.key];
        bVal = b[sortConfig.key];
      }

      if (typeof aVal === 'string') aVal = aVal.toLowerCase();
      if (typeof bVal === 'string') bVal = bVal.toLowerCase();

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return sorted;
  }, [legerRows, searchTerm, sortConfig, viewMode]);

  const currentClassObj = myClasses.find(c => String(c.id) === String(selectedClassId));

  // ==========================================
  // EKSPOR LEGER EXCEL (TERFORMAT RAPI & FIT 1 HALAMAN A4 LANDSCAPE)
  // ==========================================
  const handleExportExcel = () => {
    if (processedRows.length === 0) return notifyWarning('Tidak ada data leger untuk diekspor.');

    const namaKelas = currentClassObj?.nama_kelas || 'Kelas';
    const waliInfo = waliKelasMap[String(selectedClassId)] || { nama_lengkap: '-' };
    const modeLabel = viewMode === 'raport' ? 'NILAI RAPORT (KATROL)' : 'NILAI ASLI CBT';

    const headers = [
      'NO',
      'NIS',
      'NAMA SISWA',
      ...subjects.map(s => s.nama_mapel.toUpperCase()),
      'JML',
      'RATA2',
      'RANK',
      'S',
      'I',
      'A'
    ];
    const totalCols = headers.length;

    const aoa = [
      [`DAFTAR KUMPULAN NILAI (DKN) / LEGER SISWA — ${schoolMeta.nama_sekolah.toUpperCase()}`],
      [`${EXAM_FULL_TITLE[tipeUjian] || tipeUjian} | ${modeLabel}`],
      [`Kelas: ${namaKelas}   |   Wali Kelas: ${waliInfo.nama_lengkap}   |   Tahun Ajaran: ${academicYearText}`],
      [],
      headers
    ];

    processedRows.forEach((row, idx) => {
      const mapelVals = subjects.map(sub => {
        const val =
          viewMode === 'raport'
            ? row.nilai?.[sub.nama_mapel]
            : row.nilai_ujian?.[sub.nama_mapel];
        return val !== undefined && val !== null ? Number(val) : '-';
      });

      aoa.push([
        idx + 1,
        row.nis || '-',
        row.nama_siswa,
        ...mapelVals,
        viewMode === 'raport' ? row.total_nilai : row.total_ujian,
        viewMode === 'raport' ? row.rata_rata : row.rata_rata_ujian,
        viewMode === 'raport' ? row.ranking : row.ranking_ujian,
        row.absensi?.sakit ?? 0,
        row.absensi?.izin ?? 0,
        row.absensi?.alpa ?? 0
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // Merge judul kop di bagian atas
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: totalCols - 1 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: totalCols - 1 } }
    ];

    // Styling sel menggunakan xlsx-js-style
    const borderThin = {
      top: { style: 'thin', color: { rgb: '334155' } },
      bottom: { style: 'thin', color: { rgb: '334155' } },
      left: { style: 'thin', color: { rgb: '334155' } },
      right: { style: 'thin', color: { rgb: '334155' } }
    };

    for (let r = 0; r < aoa.length; r++) {
      for (let c = 0; c < totalCols; c++) {
        const cellRef = XLSX.utils.encode_cell({ r, c });
        if (!ws[cellRef]) continue;

        if (r === 0) {
          ws[cellRef].s = {
            font: { bold: true, sz: 12, color: { rgb: '0F172A' } },
            alignment: { horizontal: 'center', vertical: 'center' }
          };
        } else if (r === 1 || r === 2) {
          ws[cellRef].s = {
            font: { bold: r === 1, sz: 9.5, color: { rgb: '334155' } },
            alignment: { horizontal: 'center', vertical: 'center' }
          };
        } else if (r === 4) {
          ws[cellRef].s = {
            font: { bold: true, sz: 8.5, color: { rgb: '0F172A' } },
            fill: { fgColor: { rgb: 'E2E8F0' } },
            border: borderThin,
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
          };
        } else if (r >= 5) {
          const isLeftAlign = c === 2;
          const isBoldCol = c >= 3 + subjects.length && c <= 5 + subjects.length;
          ws[cellRef].s = {
            font: { bold: isBoldCol, sz: 8.5, color: { rgb: '0F172A' } },
            border: borderThin,
            alignment: {
              horizontal: isLeftAlign ? 'left' : 'center',
              vertical: 'center'
            }
          };
        }
      }
    }

    // Lebar kolom ringkas agar muat 1 halaman landscape
    ws['!cols'] = [
      { wch: 4 },  // NO
      { wch: 11 }, // NIS
      { wch: 26 }, // NAMA SISWA
      ...subjects.map(() => ({ wch: 7.5 })), // MAPEL
      { wch: 6.5 }, // JML
      { wch: 6.5 }, // RATA2
      { wch: 5.5 }, // RANK
      { wch: 3.5 }, // S
      { wch: 3.5 }, // I
      { wch: 3.5 }  // A
    ];

    ws['!rows'] = [
      { hpt: 20 },
      { hpt: 16 },
      { hpt: 16 },
      { hpt: 8 },
      { hpt: 28 }
    ];

    // Pengaturan cetak Excel: 1 Halaman Penuh (Fit to 1 page wide by 1 page tall, A4 Landscape)
    ws['!pageSetup'] = {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToWidth: 1,
      fitToHeight: 1
    };
    ws['!margins'] = {
      left: 0.3,
      right: 0.3,
      top: 0.35,
      bottom: 0.35,
      header: 0.15,
      footer: 0.15
    };

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Leger_Nilai');
    if (!wb.Workbook) wb.Workbook = {};
    if (!wb.Workbook.Sheets) wb.Workbook.Sheets = [];
    wb.Workbook.Sheets[0] = { FitToPage: true };

    const namaKelasClean = namaKelas.replace(/[^a-zA-Z0-9]/g, '_');
    const suffixMode = viewMode === 'raport' ? 'Raport' : 'CBT_Asli';
    XLSX.writeFile(wb, `Leger_${tipeUjian}_${suffixMode}_${namaKelasClean}.xlsx`);
    notifySuccess('File Excel Leger Nilai (1 Halaman) berhasil diunduh!');
  };

  // ==========================================
  // GENERATOR DATA & PREVIEW PDF DKN (1 HALAMAN PER KELAS)
  // ==========================================
  const loadDknSheetsForScope = async (scope) => {
    setLoadingPrintData(true);
    setSkippedEmptyClasses([]);
    try {
      let targetClasses = [];
      if (scope === 'single') {
        if (currentClassObj) targetClasses = [currentClassObj];
      } else if (scope.startsWith('tingkat_')) {
        const targetTingkat = scope.replace('tingkat_', '');
        targetClasses = myClasses.filter(
          c => String(c.tingkat || '').replace(/[^0-9]/g, '') === targetTingkat
        );
      }

      if (targetClasses.length === 0) {
        setPrintSheets([]);
        setLoadingPrintData(false);
        return;
      }

      const results = await Promise.all(
        targetClasses.map(async (cls) => {
          const res = await api.get('/api/homeroom/leger', {
            params: {
              class_id: cls.id,
              academic_year_id: academicYearId,
              tipe_ujian: tipeUjian
            }
          });
          return {
            kelas: cls,
            subjects: sortSubjectsByCurriculum(res.data?.subjects || []),
            rows: res.data?.data || []
          };
        })
      );

      // Filter HANYA kelas yang aktif memiliki mata pelajaran diujikan & memiliki siswa
      const activeSheets = [];
      const skippedNames = [];

      results.forEach(item => {
        if (item.subjects.length > 0 && item.rows.length > 0) {
          activeSheets.push(item);
        } else {
          skippedNames.push(item.kelas.nama_kelas);
        }
      });

      setPrintSheets(activeSheets);
      setSkippedEmptyClasses(skippedNames);
    } catch {
      notifyError('Gagal menyiapkan pratinjau cetak DKN.');
      setPrintSheets([]);
    } finally {
      setLoadingPrintData(false);
    }
  };

  const handleOpenPrintModal = async (initialScope = 'single') => {
    setPrintScope(initialScope);
    setIsPrintModalOpen(true);
    await loadDknSheetsForScope(initialScope);
  };

  const handleChangePrintScope = async (newScope) => {
    setPrintScope(newScope);
    await loadDknSheetsForScope(newScope);
  };

  // Bangun dokumen HTML A4 Landscape 1 halaman penuh per kelas (dengan logo sekolah & urutan mapel baku)
  const dknHtmlDocument = useMemo(() => {
    if (printSheets.length === 0) return '';

    const tanggalCetak = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
    const modeLabel = viewMode === 'raport' ? 'NILAI AKHIR RAPORT' : 'NILAI ASLI UJIAN CBT';
    const examTitle = EXAM_FULL_TITLE[tipeUjian] || tipeUjian;

    const logoBlockHtml = schoolMeta.logo_url
      ? `<div class="kop-logo"><img src="${escapeHtml(schoolMeta.logo_url)}" alt="Logo Sekolah" onerror="this.parentElement.style.display='none'" /></div>`
      : '';

    const pagesHtml = printSheets
      .map((sheet, sheetIndex) => {
        const waliInfo = waliKelasMap[String(sheet.kelas.id)] || {
          nama_lengkap: '.........................',
          nuptk: '-'
        };

        // Skala kepadatan otomatis berdasarkan jumlah siswa agar 1 kelas pas 1 halaman A4 Landscape
        const rowCount = sheet.rows.length;
        const densityClass =
          rowCount > 36 ? 'dense-xl' : rowCount > 28 ? 'dense-lg' : 'dense-md';

        const mapelHeaders = sheet.subjects
          .map(
            (sub) =>
              `<th class="mapel-col" title="${escapeHtml(sub.nama_mapel)}">${escapeHtml(sub.nama_mapel)}</th>`
          )
          .join('');

        const bodyRows = sheet.rows
          .map((row, rIdx) => {
            const totalVal = viewMode === 'raport' ? row.total_nilai : row.total_ujian;
            const rataVal = viewMode === 'raport' ? row.rata_rata : row.rata_rata_ujian;
            const rankVal = viewMode === 'raport' ? row.ranking : row.ranking_ujian;

            const nilaiCells = sheet.subjects
              .map((sub) => {
                const rawVal =
                  viewMode === 'raport'
                    ? row.nilai?.[sub.nama_mapel]
                    : row.nilai_ujian?.[sub.nama_mapel];
                const displayVal = rawVal !== undefined && rawVal !== null ? rawVal : '-';
                return `<td class="num">${displayVal}</td>`;
              })
              .join('');

            return `
              <tr>
                <td class="num">${rIdx + 1}</td>
                <td class="nis">${escapeHtml(row.nis || '-')}</td>
                <td class="nama">${escapeHtml(row.nama_siswa)}</td>
                ${nilaiCells}
                <td class="num bold">${totalVal}</td>
                <td class="num bold">${rataVal}</td>
                <td class="num bold">${rankVal}</td>
                <td class="num">${row.absensi?.sakit ?? 0}</td>
                <td class="num">${row.absensi?.izin ?? 0}</td>
                <td class="num">${row.absensi?.alpa ?? 0}</td>
              </tr>
            `;
          })
          .join('');

        return `
          <div class="dkn-page ${densityClass} ${sheetIndex < printSheets.length - 1 ? 'page-break' : ''}">
            <div class="kop-wrapper">
              ${logoBlockHtml}
              <div class="kop-text">
                <div class="kop-school">${escapeHtml(schoolMeta.nama_sekolah)}</div>
                ${schoolMeta.alamat_sekolah ? `<div class="kop-addr">${escapeHtml(schoolMeta.alamat_sekolah)}</div>` : ''}
                <div class="kop-title">DAFTAR KUMPULAN NILAI (DKN) / LEGER SISWA</div>
                <div class="kop-sub">${escapeHtml(examTitle)} — ${escapeHtml(modeLabel)}</div>
              </div>
            </div>

            <table class="meta-table">
              <tr>
                <td style="width: 11%;"><strong>Kelas / Rombel</strong></td>
                <td style="width: 39%;">: ${escapeHtml(sheet.kelas.nama_kelas)} (Tingkat ${escapeHtml(sheet.kelas.tingkat)})</td>
                <td style="width: 14%;"><strong>Tahun Ajaran</strong></td>
                <td style="width: 36%;">: ${escapeHtml(academicYearText)}</td>
              </tr>
              <tr>
                <td><strong>Wali Kelas</strong></td>
                <td>: ${escapeHtml(waliInfo.nama_lengkap)}</td>
                <td><strong>Jumlah Siswa</strong></td>
                <td>: ${sheet.rows.length} Siswa Aktif (${sheet.subjects.length} Mata Pelajaran)</td>
              </tr>
            </table>

            <table class="leger-table">
              <thead>
                <tr>
                  <th rowspan="2" style="width: 22px;">No</th>
                  <th rowspan="2" style="width: 60px;">NIS</th>
                  <th rowspan="2" style="min-width: 145px; text-align: left; padding-left: 5px;">Nama Siswa</th>
                  <th colspan="${sheet.subjects.length}">Mata Pelajaran</th>
                  <th rowspan="2" style="width: 34px;">Jml</th>
                  <th rowspan="2" style="width: 34px;">Rata2</th>
                  <th rowspan="2" style="width: 28px;">Rank</th>
                  <th colspan="3">Absensi</th>
                </tr>
                <tr>
                  ${mapelHeaders}
                  <th style="width: 20px;">S</th>
                  <th style="width: 20px;">I</th>
                  <th style="width: 20px;">A</th>
                </tr>
              </thead>
              <tbody>
                ${bodyRows}
              </tbody>
            </table>

            <div class="ttd-grid">
              <div class="ttd-box">
                <div>Mengetahui,</div>
                <div>Kepala ${escapeHtml(schoolMeta.nama_sekolah)}</div>
                <div class="ttd-space"></div>
                <div class="ttd-name">${escapeHtml(schoolMeta.kepala_sekolah_nama)}</div>
                <div>NIP/NUPTK: ${escapeHtml(schoolMeta.kepala_sekolah_nip || '-')}</div>
              </div>
              <div class="ttd-box">
                <div>${tanggalCetak}</div>
                <div>Wali Kelas ${escapeHtml(sheet.kelas.nama_kelas)},</div>
                <div class="ttd-space"></div>
                <div class="ttd-name">${escapeHtml(waliInfo.nama_lengkap)}</div>
                <div>NUPTK: ${escapeHtml(waliInfo.nuptk || '-')}</div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <title>DKN_${tipeUjian}_${academicYearText}</title>
        <style>
          @page {
            size: A4 landscape;
            margin: 7mm 8mm 7mm 8mm;
          }
          * {
            box-sizing: border-box;
          }
          body {
            font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 10px;
            background: #ffffff;
          }
          @media print {
            body {
              padding: 0;
            }
            .dkn-page {
              page-break-inside: avoid;
              break-inside: avoid;
              margin-bottom: 0 !important;
            }
            .page-break {
              page-break-after: always;
              break-after: page;
            }
          }
          .dkn-page {
            width: 100%;
            margin-bottom: 20px;
          }
          /* KOP DENGAN LOGO SEKOLAH */
          .kop-wrapper {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 12px;
            border-bottom: 2px solid #1e293b;
            padding-bottom: 5px;
            margin-bottom: 6px;
            position: relative;
          }
          .kop-logo {
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .kop-logo img {
            width: 46px;
            height: 46px;
            object-fit: contain;
          }
          .kop-text {
            text-align: center;
          }
          .kop-school {
            font-size: 13.5px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            line-height: 1.15;
          }
          .kop-addr {
            font-size: 8.5px;
            color: #475569;
            margin-top: 1px;
          }
          .kop-title {
            font-size: 11px;
            font-weight: 700;
            margin-top: 3px;
          }
          .kop-sub {
            font-size: 9px;
            font-weight: 600;
            color: #334155;
          }
          .meta-table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 4px;
            font-size: 8.5px;
          }
          .meta-table td {
            padding: 1px 2px;
          }
          .leger-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: auto;
          }
          .leger-table th,
          .leger-table td {
            border: 1px solid #334155;
          }
          .leger-table thead th {
            background-color: #f1f5f9 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            font-weight: 700;
            text-align: center;
          }
          .leger-table th.mapel-col {
            line-height: 1.1;
            max-width: 54px;
            word-wrap: break-word;
          }
          .leger-table td.num {
            text-align: center;
          }
          .leger-table td.nis {
            text-align: center;
            font-family: monospace;
          }
          .leger-table td.nama {
            text-align: left;
            padding-left: 4px;
            white-space: nowrap;
          }
          .leger-table td.bold {
            font-weight: 700;
          }
          .leger-table tbody tr:nth-child(even) {
            background-color: #f8fafc !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          /* VARIASI KEPADATAN AGAR PASTI 1 HALAMAN A4 LANDSCAPE */
          .dense-md .leger-table { font-size: 8px; }
          .dense-md .leger-table th, .dense-md .leger-table td { padding: 2.2px 2.5px; }
          .dense-md .leger-table th.mapel-col { font-size: 7.2px; }
          .dense-md .ttd-grid { margin-top: 10px; font-size: 8.5px; }
          .dense-md .ttd-space { height: 34px; }

          .dense-lg .leger-table { font-size: 7.5px; }
          .dense-lg .leger-table th, .dense-lg .leger-table td { padding: 1.6px 2px; }
          .dense-lg .leger-table th.mapel-col { font-size: 6.8px; }
          .dense-lg .ttd-grid { margin-top: 7px; font-size: 8px; }
          .dense-lg .ttd-space { height: 28px; }

          .dense-xl .leger-table { font-size: 7px; }
          .dense-xl .leger-table th, .dense-xl .leger-table td { padding: 1.1px 1.8px; }
          .dense-xl .leger-table th.mapel-col { font-size: 6.4px; }
          .dense-xl .ttd-grid { margin-top: 5px; font-size: 7.5px; }
          .dense-xl .ttd-space { height: 24px; }

          .ttd-grid {
            display: flex;
            justify-content: space-between;
            padding: 0 32px;
            page-break-inside: avoid;
          }
          .ttd-box {
            text-align: left;
            min-width: 185px;
          }
          .ttd-name {
            font-weight: 700;
            text-decoration: underline;
          }
        </style>
      </head>
      <body>
        ${pagesHtml}
      </body>
      </html>
    `;
  }, [printSheets, viewMode, tipeUjian, academicYearText, schoolMeta, waliKelasMap]);

  const handleTriggerBrowserPrint = () => {
    const iframe = printIframeRef.current;
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  };

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen font-sans text-slate-800 space-y-6 pb-16">
      {/* HEADER & KARTU STATUS AKTIF (KONSISTEN DENGAN HALAMAN LAIN) */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Leger / Daftar Kumpulan Nilai (DKN)</h1>
          <p className="text-sm text-slate-500">
            Rekapitulasi nilai seluruh mata pelajaran yang diujikan, rata-rata, peringkat kelas, dan kehadiran siswa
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

          {/* Kartu Jenis Ujian Aktif (Singkatan Saja) */}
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

      {/* FILTER BAR */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        {myClasses.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm flex items-start gap-3">
            <AlertTriangle className="shrink-0 mt-0.5 text-amber-600" size={18} />
            <div>
              <p className="font-bold">Akses Leger Terbatas</p>
              <p className="text-xs mt-1">Hanya Wali Kelas dan Admin yang dapat melihat Leger Nilai kelas.</p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
            <div className="flex flex-wrap items-center gap-3 w-full xl:w-auto">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <School size={18} />
                </div>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-indigo-500"
                >
                  {myClasses.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.nama_kelas} ({c.total_siswa ?? 0} Siswa)
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative w-full sm:w-56">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama atau NIS..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-7 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm outline-none focus:bg-white focus:border-indigo-500"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Switch Mode Tampilan: Nilai Raport vs Nilai Ujian CBT */}
              <div className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setViewMode('raport')}
                  className={`px-3 py-1.5 rounded-lg transition ${
                    viewMode === 'raport' ? 'bg-white text-indigo-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Nilai Raport (Katrol)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('ujian')}
                  className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1 ${
                    viewMode === 'ujian' ? 'bg-white text-indigo-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Eye size={13} /> Nilai Asli CBT
                </button>
              </div>
            </div>

            {/* AKSI MUAT ULANG, PREVIEW & PRINT PDF DKN, EKSPOR EXCEL */}
            <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-end">
              <button
                type="button"
                disabled={loading}
                onClick={() => fetchLeger(true)}
                className="px-3.5 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                title="Muat Ulang Data Leger"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat Ulang
              </button>

              <button
                type="button"
                onClick={() => handleOpenPrintModal('single')}
                className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                title="Preview PDF & Cetak DKN 1 Halaman per kelas atau satu tingkat rombel aktif"
              >
                <Printer size={15} /> Print / Preview PDF DKN
              </button>

              <button
                type="button"
                onClick={handleExportExcel}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                title="Unduh Leger dalam format Excel (Fit 1 Halaman Landscape)"
              >
                <Download size={15} /> Ekspor Excel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* TABEL LEGER DENGAN FREEZE HEADER (VERTIKAL) & FREEZE NO/NIS/NAMA (HORIZONTAL) */}
      {selectedClassId && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2 text-[11px] text-slate-500">
            <span>
              Menampilkan <strong>{processedRows.length}</strong> siswa aktif • <strong>{subjects.length}</strong> mata pelajaran diujikan
            </span>
            <span className="text-slate-400">
              Tips: Geser tabel ke kanan atau ke bawah — Header &amp; Kolom Nama Siswa terkunci otomatis
            </span>
          </div>

          <div className="overflow-auto max-h-[68vh] relative">
            <table className="w-full text-left border-separate border-spacing-0 text-xs">
              <thead>
                {/* BARIS HEADER 1 (STICKY TOP-0) */}
                <tr className="bg-slate-100 text-slate-700 font-bold uppercase">
                  <th
                    rowSpan="2"
                    className="sticky top-0 left-0 z-30 h-[74px] w-10 min-w-[40px] max-w-[40px] bg-slate-100 p-2.5 border-b border-r border-slate-200 text-center"
                  >
                    No
                  </th>
                  <th
                    rowSpan="2"
                    className="sticky top-0 left-[40px] z-30 h-[74px] w-24 min-w-[96px] max-w-[96px] bg-slate-100 p-2.5 border-b border-r border-slate-200"
                  >
                    NIS
                  </th>
                  <th
                    rowSpan="2"
                    onClick={() => handleSort('nama_siswa')}
                    className="sticky top-0 left-[136px] z-30 h-[74px] min-w-[200px] w-[200px] bg-slate-100 p-3 border-b border-r border-slate-300 cursor-pointer hover:bg-slate-200/80 select-none shadow-[3px_0_6px_-2px_rgba(15,23,42,0.08)]"
                  >
                    Nama Siswa {renderSortIcon('nama_siswa')}
                  </th>
                  <th
                    colSpan={subjects.length || 1}
                    className="sticky top-0 z-20 h-[34px] p-2 border-b border-r border-slate-200 text-center bg-indigo-50 text-indigo-900"
                  >
                    Mata Pelajaran ({subjects.length} Mapel — {viewMode === 'raport' ? 'Nilai Raport' : 'Nilai Asli CBT'})
                  </th>
                  <th
                    rowSpan="2"
                    onClick={() => handleSort('total_nilai')}
                    className="sticky top-0 z-20 h-[74px] p-3 border-b border-r border-slate-200 text-center cursor-pointer hover:bg-slate-200/70 select-none bg-slate-100 min-w-[74px]"
                  >
                    Jumlah {renderSortIcon('total_nilai')}
                  </th>
                  <th
                    rowSpan="2"
                    onClick={() => handleSort('rata_rata')}
                    className="sticky top-0 z-20 h-[74px] p-3 border-b border-r border-slate-200 text-center cursor-pointer hover:bg-slate-200/70 select-none bg-slate-100 min-w-[74px]"
                  >
                    Rata2 {renderSortIcon('rata_rata')}
                  </th>
                  <th
                    rowSpan="2"
                    onClick={() => handleSort('ranking')}
                    className="sticky top-0 z-20 h-[74px] p-3 border-b border-r border-slate-200 text-center cursor-pointer hover:bg-amber-100/70 select-none bg-amber-50 text-amber-900 min-w-[68px]"
                  >
                    Rank {renderSortIcon('ranking')}
                  </th>
                  <th
                    colSpan="3"
                    className="sticky top-0 z-20 h-[34px] p-2 border-b border-slate-200 text-center bg-slate-100"
                  >
                    Absensi
                  </th>
                </tr>

                {/* BARIS HEADER 2 (STICKY TOP-[34px]) */}
                <tr className="bg-slate-50 text-[10px] font-bold text-slate-600">
                  {subjects.length === 0 ? (
                    <th className="sticky top-[34px] z-20 h-[40px] p-2 border-b border-r border-slate-200 text-center bg-slate-50 text-slate-400 font-normal">
                      Belum ada jadwal ujian pada kelas ini
                    </th>
                  ) : (
                    subjects.map(sub => (
                      <th
                        key={sub.id}
                        className="sticky top-[34px] z-20 h-[40px] p-2 border-b border-r border-slate-200 text-center bg-slate-50 min-w-[82px] max-w-[115px]"
                      >
                        <span className="line-clamp-2" title={sub.nama_mapel}>{sub.nama_mapel}</span>
                      </th>
                    ))
                  )}
                  <th className="sticky top-[34px] z-20 h-[40px] p-2 border-b border-r border-slate-200 text-center bg-slate-50 w-10 min-w-[40px]">
                    S
                  </th>
                  <th className="sticky top-[34px] z-20 h-[40px] p-2 border-b border-r border-slate-200 text-center bg-slate-50 w-10 min-w-[40px]">
                    I
                  </th>
                  <th className="sticky top-[34px] z-20 h-[40px] p-2 border-b border-slate-200 text-center bg-slate-50 w-10 min-w-[40px]">
                    A
                  </th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={(subjects.length || 1) + 9} className="p-10 text-center text-slate-400">
                      Memuat data leger nilai...
                    </td>
                  </tr>
                ) : processedRows.length === 0 ? (
                  <tr>
                    <td colSpan={(subjects.length || 1) + 9} className="p-10 text-center text-slate-400">
                      Data siswa tidak ditemukan.
                    </td>
                  </tr>
                ) : (
                  processedRows.map((row, idx) => {
                    const displayTotal = viewMode === 'raport' ? row.total_nilai : row.total_ujian;
                    const displayRata = viewMode === 'raport' ? row.rata_rata : row.rata_rata_ujian;
                    const displayRank = viewMode === 'raport' ? row.ranking : row.ranking_ujian;

                    return (
                      <tr key={row.siswa_id} className="group hover:bg-indigo-50/40 transition">
                        {/* KOLOM FREEZE KIRI 1: NO */}
                        <td className="sticky left-0 z-10 w-10 min-w-[40px] max-w-[40px] bg-white group-hover:bg-indigo-50 p-2.5 border-b border-r border-slate-100 text-center text-slate-500">
                          {idx + 1}
                        </td>

                        {/* KOLOM FREEZE KIRI 2: NIS */}
                        <td className="sticky left-[40px] z-10 w-24 min-w-[96px] max-w-[96px] bg-white group-hover:bg-indigo-50 p-2.5 border-b border-r border-slate-100 font-mono text-slate-600">
                          {row.nis || '-'}
                        </td>

                        {/* KOLOM FREEZE KIRI 3: NAMA SISWA */}
                        <td className="sticky left-[136px] z-10 min-w-[200px] w-[200px] bg-white group-hover:bg-indigo-50 p-2.5 border-b border-r border-slate-200 font-semibold text-slate-800 shadow-[3px_0_6px_-2px_rgba(15,23,42,0.08)]">
                          {row.nama_siswa}
                        </td>

                        {/* NILAI MATA PELAJARAN (SCROLLABLE) */}
                        {subjects.length === 0 ? (
                          <td className="p-2.5 border-b border-r border-slate-100 text-center text-slate-300">-</td>
                        ) : (
                          subjects.map(sub => {
                            const val =
                              viewMode === 'raport'
                                ? row.nilai?.[sub.nama_mapel]
                                : row.nilai_ujian?.[sub.nama_mapel];
                            const isFilled = val !== undefined && val !== null;

                            return (
                              <td
                                key={sub.id}
                                className={`p-2.5 border-b border-r border-slate-100 text-center font-semibold ${
                                  !isFilled ? 'text-slate-300' : 'text-slate-700'
                                }`}
                              >
                                {isFilled ? val : '-'}
                              </td>
                            );
                          })
                        )}

                        <td className="p-2.5 border-b border-r border-slate-100 text-center font-bold text-indigo-900 bg-indigo-50/20">
                          {displayTotal}
                        </td>
                        <td className="p-2.5 border-b border-r border-slate-100 text-center font-bold text-slate-800">
                          {displayRata}
                        </td>
                        <td className="p-2.5 border-b border-r border-slate-100 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-full font-black text-[11px] ${
                              displayRank === 1
                                ? 'bg-amber-400 text-white shadow-sm'
                                : displayRank === 2
                                ? 'bg-slate-300 text-slate-800'
                                : displayRank === 3
                                ? 'bg-amber-700/80 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {displayRank}
                          </span>
                        </td>
                        <td className="p-2.5 border-b border-r border-slate-100 text-center text-slate-600">
                          {row.absensi?.sakit ?? 0}
                        </td>
                        <td className="p-2.5 border-b border-r border-slate-100 text-center text-slate-600">
                          {row.absensi?.izin ?? 0}
                        </td>
                        <td className="p-2.5 border-b border-slate-100 text-center text-rose-600 font-semibold">
                          {row.absensi?.alpa ?? 0}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL PREVIEW PDF & PRINT DKN (1 HALAMAN PER KELAS)
      ========================================================= */}
      {isPrintModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-5">
          <div className="bg-white w-full max-w-6xl h-[92vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in duration-200">
            {/* Header Modal & Pilihan Cakupan Cetak */}
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-100 text-indigo-800">
                  <FileText size={20} />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Pratinjau Cetak / PDF Daftar Kumpulan Nilai (DKN)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Format A4 Landscape (1 Halaman / Kelas) • Periode <strong>{tipeUjian}</strong> ({viewMode === 'raport' ? 'Nilai Raport' : 'Nilai Asli CBT'})
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
                {/* Pilihan Cakupan Cetak: Kelas Terpilih vs Satu Rombel/Tingkat Aktif */}
                <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-3 py-1.5">
                  <Layers size={14} className="text-indigo-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-500">Cakupan:</span>
                  <select
                    value={printScope}
                    onChange={(e) => handleChangePrintScope(e.target.value)}
                    disabled={loadingPrintData}
                    className="text-xs font-extrabold text-indigo-950 bg-transparent outline-none cursor-pointer"
                  >
                    <option value="single">
                      Kelas {currentClassObj?.nama_kelas || 'Terpilih'} Saja
                    </option>
                    {availableTingkatList.map(t => (
                      <option key={t} value={`tingkat_${t}`}>
                        Semua Kelas {t} Aktif Ujian
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={loadingPrintData || printSheets.length === 0}
                  onClick={handleTriggerBrowserPrint}
                  className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                >
                  <Printer size={15} /> Print / Simpan PDF ({printSheets.length} Kelas)
                </button>

                <button
                  type="button"
                  onClick={() => setIsPrintModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-slate-200/70 rounded-xl transition"
                  title="Tutup Pratinjau"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Info Kelas yang Diabaikan karena Tidak Ujian */}
            {skippedEmptyClasses.length > 0 && (
              <div className="px-5 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-800 flex items-center gap-2 shrink-0">
                <AlertTriangle size={14} className="shrink-0 text-amber-600" />
                <span>
                  Kelas tanpa jadwal ujian aktif diabaikan otomatis: <strong>{skippedEmptyClasses.join(', ')}</strong>.
                </span>
              </div>
            )}

            {/* Area Pratinjau Dokumen PDF */}
            <div className="flex-1 bg-slate-200/80 p-3 sm:p-5 overflow-hidden flex items-center justify-center">
              {loadingPrintData ? (
                <div className="text-center space-y-2">
                  <RefreshCw size={28} className="animate-spin text-indigo-700 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700">Menyusun pratinjau dokumen DKN...</p>
                </div>
              ) : printSheets.length === 0 ? (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center max-w-md space-y-2">
                  <AlertTriangle size={32} className="text-amber-500 mx-auto" />
                  <h3 className="text-base font-bold text-slate-800">Tidak Ada Kelas Aktif Ujian</h3>
                  <p className="text-xs text-slate-500">
                    Tidak ditemukan kelas dengan jadwal ujian <strong>{tipeUjian}</strong> pada cakupan yang dipilih.
                  </p>
                </div>
              ) : (
                <iframe
                  ref={printIframeRef}
                  title="Preview DKN PDF"
                  srcDoc={dknHtmlDocument}
                  className="w-full h-full bg-white rounded-xl shadow-lg border border-slate-300"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LegerNilai;