import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Save, Download, Upload, Sparkles, ArrowUpCircle, CopyCheck,
  Plus, Trash2, CheckCircle2, AlertCircle, BookOpen, Users, RefreshCw,
  Calendar, ClipboardCheck, X, FileSpreadsheet, Info, Layers
} from 'lucide-react';
import * as XLSX from 'xlsx';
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

// Generator Deskripsi Kurikulum Merdeka (client-side preview agar langsung terlihat)
const buildDeskripsiKurmer = (nilaiAkhir, arrayTp, kkm) => {
  const validTps = (arrayTp || []).map(t => t.trim()).filter(Boolean);
  if (validTps.length === 0) return '';

  const n = Number(nilaiAkhir);
  if (Number.isNaN(n)) return '';

  const tpListText = validTps.join(', ');
  if (n >= 90) {
    return `Menunjukkan penguasaan yang sangat baik dalam ${tpListText}.`;
  }
  if (n >= 80) {
    return `Menunjukkan penguasaan yang baik dalam ${tpListText}.`;
  }
  if (n >= kkm) {
    return `Menunjukkan penguasaan yang cukup baik dalam ${tpListText}.`;
  }
  return `Perlu bimbingan dan pendampingan lebih lanjut dalam ${tpListText}.`;
};

const InputNilaiRaport = () => {
  const [searchParams] = useSearchParams();
  const initialClassIdRef = useRef(searchParams.get('class_id') || '');
  const initialSubjectIdRef = useRef(searchParams.get('subject_id') || '');

  const [academicYearId, setAcademicYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [academicYearText, setAcademicYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');

  // Jenis Ujian Aktif (disinkronkan dari /api/settings/aktif)
  const [tipeUjian, setTipeUjian] = useState('PSAS');

  // State Akses Kelas & Mapel per Kelas
  const [classesList, setClassesList] = useState([]); // [{ id, nama_kelas, tingkat, total_siswa, subjects: [...] }]
  const [kkmMap, setKkmMap] = useState({ '7': 66, '8': 68, '9': 70 });

  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');

  // State Nilai Siswa
  const [kkm, setKkm] = useState(66);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [applyingMassalTp, setApplyingMassalTp] = useState(false);

  // State Katrol & TP
  const [katrolTambah, setKatrolTambah] = useState(5);
  const [tpList, setTpList] = useState(['']);

  // State Modal Pop-up Impor Excel
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importPreview, setImportPreview] = useState([]);
  const [importUnmatchedCount, setImportUnmatchedCount] = useState(0);
  const fileInputRef = useRef(null);

  // 1. Ambil Tahun Ajaran Aktif & Tipe/Jenis Ujian Aktif dari Pengaturan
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

          const rawUjian = String(d.tipe_ujian || d.kode_ujian || 'PSAS').trim();
          setTipeUjian(normalizeBaseExamType(rawUjian));
        }
      } catch (err) {
        console.error('Gagal mengambil pengaturan aktif:', err);
      }
    };
    fetchActiveSettings();
  }, []);

  // 2. Ambil daftar kelas & mata pelajaran yang sesuai TA + Tipe Ujian Aktif
  useEffect(() => {
    if (!academicYearId) return;
    const fetchAkses = async () => {
      try {
        const res = await api.get('/api/nilai/akses', {
          params: { academic_year_id: academicYearId, tipe_ujian: tipeUjian }
        });
        if (res.data.success) {
          if (res.data.kkm_map) {
            setKkmMap(res.data.kkm_map);
          }
          const clsList = res.data.classes || [];
          setClassesList(clsList);

          if (clsList.length > 0) {
            const preferredClassId = initialClassIdRef.current || selectedClassId;
            if (initialClassIdRef.current) {
              initialClassIdRef.current = '';
            }
            const validClass = clsList.find(c => String(c.id) === String(preferredClassId)) || clsList[0];
            setSelectedClassId(String(validClass.id));
          } else {
            setSelectedClassId('');
            setSelectedSubjectId('');
          }
        }
      } catch {
        notifyError('Gagal memuat daftar kelas dan mata pelajaran.');
      }
    };
    fetchAkses();
  }, [academicYearId, tipeUjian]);

  // Daftar Mata Pelajaran yang tersedia khusus untuk Kelas terpilih
  const availableSubjects = useMemo(() => {
    const foundClass = classesList.find(c => String(c.id) === String(selectedClassId));
    return foundClass ? foundClass.subjects || [] : [];
  }, [classesList, selectedClassId]);

  // Hitung berapa banyak kelas yang memiliki mata pelajaran terpilih saat ini
  const classesWithSelectedSubject = useMemo(() => {
    if (!selectedSubjectId) return [];
    return classesList.filter(c =>
      (c.subjects || []).some(sub => String(sub.subject_id) === String(selectedSubjectId))
    );
  }, [classesList, selectedSubjectId]);

  // Saat Kelas diganti: perbarui KKM instan & pastikan Mata Pelajaran terpilih valid untuk kelas tersebut
  useEffect(() => {
    const foundClass = classesList.find(c => String(c.id) === String(selectedClassId));
    if (!foundClass) {
      setSelectedSubjectId('');
      return;
    }

    const tingkatKey = String(foundClass.tingkat || '').replace(/[^0-9]/g, '');
    if (tingkatKey && kkmMap[tingkatKey] !== undefined) {
      setKkm(Number(kkmMap[tingkatKey]));
    }

    const subs = foundClass.subjects || [];
    if (subs.length > 0) {
      const preferredSubjectId = initialSubjectIdRef.current || selectedSubjectId;
      if (initialSubjectIdRef.current) {
        initialSubjectIdRef.current = '';
      }
      const matchedSub = subs.find(s => String(s.subject_id) === String(preferredSubjectId));
      setSelectedSubjectId(matchedSub ? String(matchedSub.subject_id) : String(subs[0].subject_id));
    } else {
      setSelectedSubjectId('');
    }
  }, [selectedClassId, classesList, kkmMap]);

  // 3. Ambil daftar nilai siswa setiap kali kelas, mapel, atau tipe ujian berubah
  useEffect(() => {
    if (academicYearId && selectedClassId && selectedSubjectId) {
      fetchNilaiSiswa();
    } else {
      setStudents([]);
    }
  }, [academicYearId, selectedClassId, selectedSubjectId, tipeUjian]);

  const fetchNilaiSiswa = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/nilai/kelas', {
        params: {
          class_id: selectedClassId,
          subject_id: selectedSubjectId,
          academic_year_id: academicYearId,
          tipe_ujian: tipeUjian
        }
      });
      if (res.data.success) {
        if (res.data.kkm !== undefined && res.data.kkm !== null) {
          setKkm(Number(res.data.kkm));
        }
        setStudents(
          (res.data.data || []).map(item => {
            const cleanDesc = String(item.deskripsi_pengetahuan || '').trim();
            return {
              ...item,
              deskripsi_pengetahuan: cleanDesc === '-' ? '' : cleanDesc,
              manual_deskripsi: Boolean(cleanDesc && cleanDesc !== '-')
            };
          })
        );
      } else {
        notifyError(res.data.message || 'Gagal mengambil data nilai siswa.');
      }
    } catch (err) {
      notifyError('Gagal mengambil data nilai siswa: ' + (err.response?.data?.message || err.message));
    } finally {
      setLoading(false);
    }
  };

  const currentClassName = useMemo(() => {
    return classesList.find(c => String(c.id) === String(selectedClassId))?.nama_kelas || 'Kelas';
  }, [classesList, selectedClassId]);

  const currentSubjectName = useMemo(() => {
    return availableSubjects.find(s => String(s.subject_id) === String(selectedSubjectId))?.nama_mapel || 'Mapel';
  }, [availableSubjects, selectedSubjectId]);

  // ==========================================
  // AKSI KATROL CEPAT
  // ==========================================
  const handleSalinNilaiAsli = () => {
    let copied = 0;
    setStudents(prev =>
      prev.map(s => {
        if (s.nilai_ujian !== null && s.nilai_ujian !== undefined) {
          copied++;
          const bulat = Math.round(Number(s.nilai_ujian));
          return {
            ...s,
            nilai_raport: bulat,
            deskripsi_pengetahuan:
              tipeUjian !== 'PSTS' && !s.manual_deskripsi
                ? buildDeskripsiKurmer(bulat, tpList, kkm) || s.deskripsi_pengetahuan
                : s.deskripsi_pengetahuan
          };
        }
        return s;
      })
    );
    if (copied === 0) return notifyWarning('Belum ada nilai asli CBT untuk disalin.');
    notifySuccess(`Berhasil menyalin nilai CBT asli untuk ${copied} siswa.`);
  };

  const handleKatrolKeKKM = () => {
    let updated = 0;
    setStudents(prev =>
      prev.map(s => {
        const val = s.nilai_raport === '' ? null : Number(s.nilai_raport);
        if (val !== null && val < kkm) {
          updated++;
          return {
            ...s,
            nilai_raport: kkm,
            deskripsi_pengetahuan:
              tipeUjian !== 'PSTS' && !s.manual_deskripsi
                ? buildDeskripsiKurmer(kkm, tpList, kkm) || s.deskripsi_pengetahuan
                : s.deskripsi_pengetahuan
          };
        }
        return s;
      })
    );
    if (updated === 0) return notifyWarning(`Semua nilai siswa sudah mencapai KKM (${kkm}).`);
    notifySuccess(`${updated} siswa di bawah KKM dinaikkan menjadi ${kkm}.`);
  };

  const handleKatrolTambahPoin = () => {
    const poin = Number(katrolTambah) || 0;
    if (poin <= 0) return notifyWarning('Masukkan jumlah poin penambahan lebih dari 0.');

    let updated = 0;
    setStudents(prev =>
      prev.map(s => {
        if (s.nilai_raport === '' || s.nilai_raport === null) return s;
        const baru = Math.min(100, Math.round(Number(s.nilai_raport) + poin));
        updated++;
        return {
          ...s,
          nilai_raport: baru,
          deskripsi_pengetahuan:
            tipeUjian !== 'PSTS' && !s.manual_deskripsi
              ? buildDeskripsiKurmer(baru, tpList, kkm) || s.deskripsi_pengetahuan
              : s.deskripsi_pengetahuan
        };
      })
    );
    if (updated > 0) notifySuccess(`Berhasil menambahkan +${poin} poin (maksimal 100) ke ${updated} siswa.`);
  };

  // ==========================================
  // GENERATOR DESKRIPSI TUJUAN PEMBELAJARAN (TP)
  // ==========================================
  const handleAddTp = () => setTpList(prev => [...prev, '']);
  const handleRemoveTp = (idx) => setTpList(prev => prev.filter((_, i) => i !== idx));
  const handleChangeTp = (idx, val) => {
    setTpList(prev => prev.map((item, i) => (i === idx ? val : item)));
  };

  // 1. Terapkan TP hanya untuk kelas yang sedang dibuka
  const handleGenerateDescriptionsCurrentClass = () => {
    const validTps = tpList.map(t => t.trim()).filter(Boolean);
    if (validTps.length === 0) {
      return notifyWarning('Isi minimal 1 Tujuan Pembelajaran (TP) terlebih dahulu!');
    }

    let updatedCount = 0;
    setStudents(prev =>
      prev.map(s => {
        if (s.nilai_raport === '' || s.nilai_raport === null) return s;
        updatedCount++;
        return {
          ...s,
          manual_deskripsi: false,
          deskripsi_pengetahuan: buildDeskripsiKurmer(s.nilai_raport, validTps, kkm)
        };
      })
    );

    if (updatedCount === 0) {
      return notifyWarning(`Belum ada nilai raport terisi di kelas ${currentClassName}.`);
    }
    notifySuccess(
      `Deskripsi capaian kompetensi untuk ${updatedCount} siswa di kelas ${currentClassName} berhasil di-generate! Klik "Simpan Semua Nilai" untuk menyimpan.`
    );
  };

  // 2. Terapkan TP ke SELURUH KELAS yang memiliki mata pelajaran terpilih (langsung tersimpan ke database)
  const handleGenerateDescriptionsAllClasses = async () => {
    const validTps = tpList.map(t => t.trim()).filter(Boolean);
    if (validTps.length === 0) {
      return notifyWarning('Isi minimal 1 Tujuan Pembelajaran (TP) terlebih dahulu!');
    }

    if (!selectedSubjectId || classesWithSelectedSubject.length === 0) {
      return notifyWarning('Tidak ada kelas terdaftar untuk mata pelajaran ini.');
    }

    const daftarNamaKelas = classesWithSelectedSubject.map(c => c.nama_kelas).join(', ');
    const isConfirmed = window.confirm(
      `Terapkan & simpan otomatis deskripsi TP mata pelajaran "${currentSubjectName}" ke seluruh ${classesWithSelectedSubject.length} kelas (${daftarNamaKelas}) sesuai nilai dan KKM masing-masing tingkat?`
    );
    if (!isConfirmed) return;

    setApplyingMassalTp(true);
    try {
      const targetClassIds = classesWithSelectedSubject.map(c => Number(c.id));
      const res = await api.post('/api/nilai/terapkan-tp-massal', {
        subject_id: Number(selectedSubjectId),
        class_ids: targetClassIds,
        academic_year_id: Number(academicYearId),
        tipe_ujian: tipeUjian,
        array_tp: validTps
      });

      if (res.data?.success) {
        notifySuccess(res.data.message || 'Deskripsi TP berhasil diterapkan ke seluruh kelas!');
        await fetchNilaiSiswa();
      } else {
        notifyError(res.data?.message || 'Gagal menerapkan deskripsi TP secara massal.');
      }
    } catch (err) {
      notifyError('Terjadi kesalahan: ' + (err.response?.data?.message || err.message));
    } finally {
      setApplyingMassalTp(false);
    }
  };

  // ==========================================
  // EDIT MANUAL PER BARIS SISWA
  // ==========================================
  const handleNilaiChange = (siswaId, rawVal) => {
    if (rawVal === '') {
      setStudents(prev => prev.map(s => (s.siswa_id === siswaId ? { ...s, nilai_raport: '' } : s)));
      return;
    }
    const clamped = Math.min(100, Math.max(0, Number(rawVal)));
    setStudents(prev =>
      prev.map(s => {
        if (s.siswa_id !== siswaId) return s;
        const autoDesc =
          tipeUjian !== 'PSTS' && !s.manual_deskripsi
            ? buildDeskripsiKurmer(clamped, tpList, kkm) || s.deskripsi_pengetahuan
            : s.deskripsi_pengetahuan;
        return {
          ...s,
          nilai_raport: clamped,
          deskripsi_pengetahuan: autoDesc
        };
      })
    );
  };

  const handleDeskripsiChange = (siswaId, text) => {
    const hasText = Boolean(String(text || '').trim());
    setStudents(prev =>
      prev.map(s =>
        s.siswa_id === siswaId
          ? { ...s, deskripsi_pengetahuan: text, manual_deskripsi: hasText }
          : s
      )
    );
  };

  // ==========================================
  // SIMPAN MASSAL KE DATABASE
  // ==========================================
  const handleSaveAll = async () => {
    const validGrades = students.filter(s => s.nilai_raport !== '' && s.nilai_raport !== null);
    if (validGrades.length === 0) {
      return notifyWarning('Belum ada nilai raport yang diisi untuk disimpan.');
    }

    setSaving(true);
    try {
      const res = await api.post('/api/nilai/simpan-bulk', {
        subject_id: Number(selectedSubjectId),
        class_id: Number(selectedClassId),
        academic_year_id: Number(academicYearId),
        tipe_ujian: tipeUjian,
        array_tp: tpList.map(t => t.trim()).filter(Boolean),
        grades: validGrades
      });

      if (res.data.success) {
        notifySuccess(res.data.message || 'Semua nilai berhasil disimpan!');
        fetchNilaiSiswa();
      } else {
        notifyError(res.data.message || 'Gagal menyimpan nilai.');
      }
    } catch (err) {
      notifyError('Terjadi kesalahan: ' + (err.response?.data?.message || err.message));
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // EKSPOR & POP-UP IMPOR EXCEL
  // ==========================================
  const handleExportExcel = () => {
    if (students.length === 0) return notifyWarning('Tidak ada data siswa untuk diekspor.');

    const rows = students.map((s, idx) => ({
      NO: idx + 1,
      NIS: s.nis || '',
      NAMA_SISWA: s.nama_siswa,
      NILAI_CBT: s.nilai_ujian !== null ? s.nilai_ujian : '',
      NILAI_RAPORT: s.nilai_raport !== '' ? s.nilai_raport : '',
      STATUS_KKM: s.nilai_raport !== '' ? (Number(s.nilai_raport) >= kkm ? 'Tuntas' : 'Belum Tuntas') : '-',
      CAPAIAN_KOMPETENSI: tipeUjian === 'PSTS' ? '-' : (s.deskripsi_pengetahuan || '')
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 30 },
      { wch: 12 },
      { wch: 14 },
      { wch: 15 },
      { wch: 55 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Nilai_Raport');
    XLSX.writeFile(wb, `Rekap_Nilai_${tipeUjian}_${currentClassName}_${currentSubjectName}.xlsx`);
    notifySuccess('Rekap nilai Excel berhasil diekspor!');
  };

  const handleDownloadTemplateExcel = () => {
    if (students.length === 0) return notifyWarning('Daftar siswa kosong, pilih kelas terlebih dahulu.');

    const rows = students.map((s, idx) => ({
      NO: idx + 1,
      NIS: s.nis || '',
      NAMA_SISWA: s.nama_siswa,
      NILAI_CBT: s.nilai_ujian !== null ? s.nilai_ujian : '',
      NILAI_RAPORT: s.nilai_raport !== '' ? s.nilai_raport : '',
      CAPAIAN_KOMPETENSI: tipeUjian === 'PSTS' ? '-' : (s.deskripsi_pengetahuan || '')
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 30 },
      { wch: 12 },
      { wch: 14 },
      { wch: 55 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Nilai');
    XLSX.writeFile(wb, `Template_Impor_${tipeUjian}_${currentClassName}_${currentSubjectName}.xlsx`);
    notifySuccess('Template Excel berhasil diunduh!');
  };

  const handleOpenImportModal = () => {
    if (students.length === 0) {
      return notifyWarning('Pilih kelas dan mata pelajaran dengan siswa terlebih dahulu.');
    }
    setImportFileName('');
    setImportPreview([]);
    setImportUnmatchedCount(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsImportModalOpen(true);
  };

  const handleParseImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const wb = XLSX.read(evt.target.result, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const importedRows = XLSX.utils.sheet_to_json(ws);

        if (!importedRows || importedRows.length === 0) {
          notifyWarning('File Excel kosong atau tidak memiliki baris data.');
          setImportPreview([]);
          return;
        }

        const previewList = [];
        let unmatched = 0;

        importedRows.forEach((row) => {
          const nisExcel = String(row.NIS ?? row.nis ?? '').trim();
          const namaExcel = String(row.NAMA_SISWA ?? row.nama_siswa ?? row['Nama Siswa'] ?? '').trim().toLowerCase();

          const matchedStudent = students.find(
            s =>
              (nisExcel && String(s.nis || '').trim() === nisExcel) ||
              (namaExcel && String(s.nama_siswa || '').trim().toLowerCase() === namaExcel)
          );

          if (!matchedStudent) {
            unmatched++;
            return;
          }

          const rawNilai = row.NILAI_RAPORT ?? row.nilai_raport ?? row['Nilai Raport'] ?? row.NILAI ?? row.nilai;
          const hasValidNilai = rawNilai !== undefined && rawNilai !== '' && !Number.isNaN(Number(rawNilai));
          const nilaiBaru = hasValidNilai ? Math.min(100, Math.max(0, Math.round(Number(rawNilai)))) : '';

          const deskExcel = row.CAPAIAN_KOMPETENSI ?? row.deskripsi_pengetahuan ?? row.DESKRIPSI ?? '';

          previewList.push({
            siswa_id: matchedStudent.siswa_id,
            nis: matchedStudent.nis || '-',
            nama_siswa: matchedStudent.nama_siswa,
            nilai_lama: matchedStudent.nilai_raport,
            nilai_baru: nilaiBaru,
            deskripsi: String(deskExcel || '').trim(),
            valid: hasValidNilai
          });
        });

        setImportPreview(previewList);
        setImportUnmatchedCount(unmatched);
      } catch {
        notifyError('Format file Excel tidak valid. Gunakan file .xlsx atau .xls dari template.');
        setImportPreview([]);
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleConfirmApplyImport = () => {
    const validRows = importPreview.filter(r => r.valid);
    if (validRows.length === 0) {
      return notifyWarning('Tidak ada baris nilai valid untuk diterapkan.');
    }

    const mapById = new Map(validRows.map(r => [r.siswa_id, r]));

    setStudents(prev =>
      prev.map(s => {
        const imported = mapById.get(s.siswa_id);
        if (!imported) return s;

        const cleanImportedDesc = imported.deskripsi === '-' ? '' : imported.deskripsi;
        const descFinal =
          tipeUjian !== 'PSTS'
            ? cleanImportedDesc || buildDeskripsiKurmer(imported.nilai_baru, tpList, kkm) || s.deskripsi_pengetahuan
            : '';

        return {
          ...s,
          nilai_raport: imported.nilai_baru,
          deskripsi_pengetahuan: descFinal,
          manual_deskripsi: Boolean(cleanImportedDesc)
        };
      })
    );

    setIsImportModalOpen(false);
    notifySuccess(`Berhasil mengimpor ${validRows.length} nilai siswa ke tabel! Klik "Simpan Semua Nilai" untuk menyimpan permanen.`);
  };

  // Statistik Ringkas
  const stats = useMemo(() => {
    const filled = students.filter(s => s.nilai_raport !== '' && s.nilai_raport !== null);
    const tuntas = filled.filter(s => Number(s.nilai_raport) >= kkm).length;
    const belumTuntas = filled.length - tuntas;
    const rataRata =
      filled.length > 0
        ? (filled.reduce((acc, cur) => acc + Number(cur.nilai_raport), 0) / filled.length).toFixed(1)
        : '0.0';
    return { total: students.length, filled: filled.length, tuntas, belumTuntas, rataRata };
  }, [students, kkm]);

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen font-sans text-slate-800 space-y-6 pb-16">
      {/* HEADER & KARTU STATUS AKTIF (KONSISTEN DENGAN HALAMAN LAIN) */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Input & Katrol Nilai Raport</h1>
          <p className="text-sm text-slate-500">
            Olah nilai hasil ujian CBT menjadi nilai akhir raport dan generate capaian kompetensi Kurikulum Merdeka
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

      {/* FILTER KELAS/ROMBEL (UTAMA) -> MATA PELAJARAN (DINAMIS SESUAI KELAS) & INFO KKM */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-3">
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
            <Users size={14} className="text-indigo-600" /> Kelas / Rombel
          </label>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-800 focus:bg-white focus:border-indigo-500 outline-none"
          >
            {classesList.length === 0 ? (
              <option value="">Tidak ada kelas tersedia</option>
            ) : (
              classesList.map(c => (
                <option key={c.id} value={c.id}>
                  {c.nama_kelas} ({c.total_siswa} Siswa)
                </option>
              ))
            )}
          </select>
        </div>

        <div className="md:col-span-6">
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
            <BookOpen size={14} className="text-indigo-600" />
            Mata Pelajaran Kelas {currentClassName} ({availableSubjects.length} tersedia)
          </label>
          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            disabled={availableSubjects.length === 0}
            className="w-full px-3.5 py-2.5 bg-blue-50/40 border border-indigo-200 rounded-xl text-sm font-semibold text-slate-800 focus:bg-white focus:border-indigo-500 outline-none"
          >
            {availableSubjects.length === 0 ? (
              <option value="">Tidak ada mata pelajaran pada kelas &amp; ujian ini</option>
            ) : (
              availableSubjects.map(sub => {
                const guruText = sub.nama_guru ? ` — ${sub.nama_guru}` : '';
                const progresText = sub.exam_id
                  ? ` (${sub.selesai}/${sub.total_siswa} Selesai)`
                  : ' (Input Manual)';
                return (
                  <option key={sub.subject_id} value={sub.subject_id}>
                    {sub.nama_mapel}{guruText}{progresText}
                  </option>
                );
              })
            )}
          </select>
        </div>

        <div className="md:col-span-3 flex items-center justify-between bg-indigo-50/70 border border-indigo-100 px-4 py-2.5 rounded-xl">
          <div>
            <span className="block text-[11px] font-bold text-indigo-500 uppercase">KKM / KKTP Kelas</span>
            <span className="text-xl font-black text-indigo-900">{kkm}</span>
          </div>
          <div className="text-right">
            <span className="block text-[11px] font-bold text-slate-400 uppercase">Rata-Rata</span>
            <span className="text-xl font-black text-slate-800">{stats.rataRata}</span>
          </div>
        </div>
      </div>

      {/* PANEL TUJUAN PEMBELAJARAN (KHUSUS PSAS / PSAT / PSAJ) */}
      {tipeUjian !== 'PSTS' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Sparkles size={16} className="text-amber-500 shrink-0" />
                <span>Tujuan Pembelajaran (TP) — Generator Deskripsi Otomatis</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Masukkan materi/TP semester ini. Terapkan untuk <strong>kelas {currentClassName}</strong> saja atau sekaligus ke <strong>seluruh kelas ({classesWithSelectedSubject.length} kelas)</strong> pada mapel <strong>{currentSubjectName}</strong>.
              </p>
            </div>

            <div className="w-full lg:w-auto flex flex-col sm:flex-row lg:flex-nowrap items-stretch sm:items-center lg:justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={handleAddTp}
                className="w-full sm:w-auto justify-center px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <Plus size={14} /> Tambah TP
              </button>

              <button
                type="button"
                disabled={students.length === 0}
                onClick={handleGenerateDescriptionsCurrentClass}
                className="w-full sm:w-auto justify-center px-3.5 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition whitespace-nowrap"
                title={`Mengisi deskripsi otomatis untuk seluruh siswa di kelas ${currentClassName}`}
              >
                <Sparkles size={14} /> Terapkan ke Kelas {currentClassName}
              </button>

              {classesWithSelectedSubject.length > 1 && (
                <button
                  type="button"
                  disabled={applyingMassalTp}
                  onClick={handleGenerateDescriptionsAllClasses}
                  className="w-full sm:w-auto justify-center px-3.5 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition whitespace-nowrap"
                  title={`Menyusun & menyimpan deskripsi otomatis ke seluruh ${classesWithSelectedSubject.length} kelas untuk mata pelajaran ${currentSubjectName}`}
                >
                  <Layers size={14} />
                  {applyingMassalTp
                    ? 'Memproses...'
                    : `Terapkan ke Semua Kelas Mapel Ini (${classesWithSelectedSubject.length} Kelas)`}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {tpList.map((tp, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-400 w-10 shrink-0">TP {idx + 1}</span>
                <input
                  type="text"
                  value={tp}
                  onChange={(e) => handleChangeTp(idx, e.target.value)}
                  placeholder="Contoh: memahami struktur teks deskripsi dengan tepat"
                  className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500 outline-none"
                />
                {tpList.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveTp(idx)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg shrink-0"
                    title="Hapus TP"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TOOLBAR KATROL CEPAT, EKSPOR, IMPOR POP-UP & SIMPAN */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <span className="text-xs font-bold text-slate-400 uppercase mr-1 w-full sm:w-auto">Katrol Cepat:</span>

          <button
            type="button"
            onClick={handleSalinNilaiAsli}
            className="flex-1 sm:flex-initial justify-center px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
          >
            <CopyCheck size={15} className="text-indigo-600" /> Salin Nilai CBT
          </button>

          <button
            type="button"
            onClick={handleKatrolKeKKM}
            className="flex-1 sm:flex-initial justify-center px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
          >
            <ArrowUpCircle size={15} /> Katrol &lt; KKM ke {kkm}
          </button>

          <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50 w-full sm:w-auto">
            <span className="px-2.5 text-xs font-bold text-slate-500">+</span>
            <input
              type="number"
              min="1"
              max="50"
              value={katrolTambah}
              onChange={(e) => setKatrolTambah(e.target.value)}
              className="w-14 py-1.5 text-xs font-bold text-center bg-white border-x border-slate-200 outline-none"
            />
            <button
              type="button"
              onClick={handleKatrolTambahPoin}
              className="flex-1 sm:flex-initial px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition"
            >
              Katrol Poin
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
          <button
            type="button"
            onClick={handleExportExcel}
            className="flex-1 sm:flex-initial justify-center px-3.5 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Download size={15} className="text-emerald-600" /> Ekspor Excel
          </button>

          <button
            type="button"
            onClick={handleOpenImportModal}
            className="flex-1 sm:flex-initial justify-center px-3.5 py-2 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Upload size={15} /> Impor Excel
          </button>

          <button
            type="button"
            disabled={saving || students.length === 0}
            onClick={handleSaveAll}
            className="w-full sm:w-auto justify-center px-4 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
          >
            <Save size={15} /> {saving ? 'Menyimpan...' : 'Simpan Semua Nilai'}
          </button>
        </div>
      </div>

      {/* TABEL INPUT NILAI SISWA */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <span className="font-semibold text-slate-600">
              Terisi: <strong>{stats.filled}/{stats.total}</strong> siswa
            </span>
            <span className="text-emerald-700 font-bold">
              Tuntas (≥{kkm}): {stats.tuntas}
            </span>
            <span className="text-rose-600 font-bold">
              Belum Tuntas: {stats.belumTuntas}
            </span>
          </div>
          <button
            type="button"
            onClick={fetchNilaiSiswa}
            className="text-slate-500 hover:text-indigo-600 flex items-center gap-1 font-medium"
          >
            <RefreshCw size={13} /> Muat Ulang Data
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="p-3.5 text-center w-12">No</th>
                <th className="p-3.5 w-28">NIS</th>
                <th className="p-3.5 min-w-[210px]">Nama Siswa</th>
                <th className="p-3.5 text-center w-28">Nilai CBT Asli</th>
                <th className="p-3.5 text-center w-32">Nilai Raport</th>
                <th className="p-3.5 text-center w-32">Status KKM</th>
                {tipeUjian !== 'PSTS' && (
                  <th className="p-3.5 min-w-[300px]">Capaian Kompetensi (Deskripsi)</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={tipeUjian !== 'PSTS' ? 7 : 6} className="p-10 text-center text-slate-400">
                    Memuat data nilai siswa...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={tipeUjian !== 'PSTS' ? 7 : 6} className="p-10 text-center text-slate-400">
                    Tidak ada data siswa pada kelas ini.
                  </td>
                </tr>
              ) : (
                students.map((s, idx) => {
                  const hasNilai = s.nilai_raport !== '' && s.nilai_raport !== null;
                  const isTuntas = hasNilai && Number(s.nilai_raport) >= kkm;

                  return (
                    <tr key={s.siswa_id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 text-center text-slate-500 font-medium">{idx + 1}</td>
                      <td className="p-3.5 font-mono text-xs text-slate-600">{s.nis || '-'}</td>
                      <td className="p-3.5 font-semibold text-slate-800">{s.nama_siswa}</td>
                      <td className="p-3.5 text-center">
                        {s.nilai_ujian !== null ? (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs">
                            {s.nilai_ujian}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Belum ujian</span>
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={s.nilai_raport}
                          onChange={(e) => handleNilaiChange(s.siswa_id, e.target.value)}
                          placeholder="0-100"
                          className={`w-20 px-2.5 py-1.5 text-center font-black rounded-lg border outline-none transition ${
                            !hasNilai
                              ? 'border-slate-300 bg-white'
                              : isTuntas
                              ? 'border-emerald-300 bg-emerald-50/50 text-emerald-800 focus:border-emerald-500'
                              : 'border-rose-300 bg-rose-50/50 text-rose-700 focus:border-rose-500'
                          }`}
                        />
                      </td>
                      <td className="p-3.5 text-center">
                        {!hasNilai ? (
                          <span className="text-xs text-slate-400">-</span>
                        ) : isTuntas ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">
                            <CheckCircle2 size={12} /> Tuntas
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-700">
                            <AlertCircle size={12} /> Belum
                          </span>
                        )}
                      </td>
                      {tipeUjian !== 'PSTS' && (
                        <td className="p-3.5">
                          <textarea
                            rows="2"
                            value={s.deskripsi_pengetahuan || ''}
                            onChange={(e) => handleDeskripsiChange(s.siswa_id, e.target.value)}
                            placeholder="Otomatis dari TP atau ketik manual..."
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500 outline-none resize-none"
                          />
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =========================================================
          MODAL POP-UP IMPOR NILAI EXCEL (DENGAN TEMPLATE & PREVIEW)
      ========================================================= */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200 my-8">
            <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-800">Impor Nilai Raport dari Excel</h2>
                  <p className="text-xs text-slate-500">
                    {currentSubjectName} — Kelas {currentClassName} ({tipeUjian})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="text-slate-400 hover:text-rose-500 p-1 rounded-lg transition"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="space-y-1">
                  <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-200 text-indigo-900 uppercase">
                    Langkah 1
                  </span>
                  <h3 className="text-sm font-bold text-indigo-950">Unduh Template Excel Kelas Ini</h3>
                  <p className="text-xs text-slate-600">
                    Template sudah berisi daftar NIS, Nama Siswa, dan Nilai CBT kelas <strong>{currentClassName}</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplateExcel}
                  className="px-4 py-2.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition shrink-0"
                >
                  <Download size={15} /> Download Template Excel
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900 flex items-start gap-2.5">
                <Info size={16} className="shrink-0 mt-0.5 text-amber-600" />
                <ul className="list-disc list-inside space-y-1">
                  <li>Isi kolom <strong>NILAI_RAPORT</strong> dengan angka bulat <strong>0 – 100</strong>.</li>
                  <li>Jangan mengubah kolom <strong>NIS</strong> atau <strong>NAMA_SISWA</strong> agar pencocokan data akurat.</li>
                  {tipeUjian !== 'PSTS' && (
                    <li>Kolom <strong>CAPAIAN_KOMPETENSI</strong> opsional (jika kosong akan diisi otomatis dari TP).</li>
                  )}
                </ul>
              </div>

              <div className="space-y-2">
                <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700 uppercase">
                  Langkah 2
                </span>
                <label className="block text-sm font-bold text-slate-700">
                  Pilih File Excel yang Sudah Diisi (.xlsx / .xls)
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleParseImportFile}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 border border-slate-300 rounded-xl p-1.5 cursor-pointer bg-slate-50"
                  />
                </div>
              </div>

              {importFileName && (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
                    <span className="font-bold text-slate-700">
                      Pratinjau Data Terbaca ({importPreview.filter(r => r.valid).length} nilai valid dari {importPreview.length} siswa cocok)
                    </span>
                    {importUnmatchedCount > 0 && (
                      <span className="text-amber-600 font-semibold">
                        {importUnmatchedCount} baris diabaikan (NIS/Nama tidak cocok)
                      </span>
                    )}
                  </div>

                  {importPreview.length > 0 ? (
                    <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 font-bold">
                            <th className="p-2.5">NIS</th>
                            <th className="p-2.5">Nama Siswa</th>
                            <th className="p-2.5 text-center">Nilai Lama</th>
                            <th className="p-2.5 text-center">Nilai Impor</th>
                            <th className="p-2.5 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importPreview.map((row) => (
                            <tr key={row.siswa_id} className="hover:bg-slate-50">
                              <td className="p-2 font-mono text-slate-500">{row.nis}</td>
                              <td className="p-2 font-semibold text-slate-800">{row.nama_siswa}</td>
                              <td className="p-2 text-center text-slate-400">
                                {row.nilai_lama !== '' ? row.nilai_lama : '-'}
                              </td>
                              <td className="p-2 text-center font-black text-indigo-900">
                                {row.valid ? row.nilai_baru : '-'}
                              </td>
                              <td className="p-2 text-center">
                                {row.valid ? (
                                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                    Siap Impor
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 font-bold text-[10px]">
                                    Kosong
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-rose-600 bg-rose-50 p-3 rounded-xl border border-rose-200">
                      Tidak ditemukan NIS atau Nama Siswa yang cocok dengan kelas {currentClassName}. Pastikan menggunakan template kelas ini.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="px-4 py-2 border border-slate-300 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-bold transition"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={importPreview.filter(r => r.valid).length === 0}
                onClick={handleConfirmApplyImport}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
              >
                <Upload size={14} /> Terapkan Nilai ke Tabel ({importPreview.filter(r => r.valid).length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InputNilaiRaport;