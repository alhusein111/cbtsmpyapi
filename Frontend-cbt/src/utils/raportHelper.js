import * as XLSX from 'xlsx';

/**
 * Generator Kalimat Capaian Kompetensi Kurikulum Merdeka (Live Preview)
 */
export const generateDeskripsiKurmerClient = (nilaiRaport, arrayTp = [], kkm = 70) => {
  const nilai = Number(nilaiRaport);
  const validTp = (arrayTp || []).map(tp => String(tp).trim()).filter(Boolean);

  if (isNaN(nilai) || validTp.length === 0) return '-';

  const kalimatTp = validTp.join(', ');

  if (nilai >= 90) {
    return `Menunjukkan penguasaan yang sangat baik dalam ${kalimatTp}.`;
  }
  if (nilai >= kkm) {
    return `Menunjukkan penguasaan yang baik dalam ${kalimatTp}.`;
  }
  return `Perlu bimbingan dalam ${kalimatTp}.`;
};

/**
 * Download Template Excel Nilai per Kelas & Mapel (Sudah terisi daftar siswa & nilai asli CBT)
 */
export const downloadTemplateNilaiExcel = ({
  namaKelas,
  namaMapel,
  tipeUjian,
  tahunAjaran,
  kkm,
  students = []
}) => {
  const rows = students.map((s, idx) => ({
    NO: idx + 1,
    SISWA_ID: s.siswa_id,
    NIS: s.nis || '-',
    NAMA_SISWA: s.nama_siswa,
    NILAI_UJIAN_CBT: s.nilai_ujian !== null && s.nilai_ujian !== undefined ? Number(s.nilai_ujian) : '',
    NILAI_RAPORT: s.nilai_raport !== '' && s.nilai_raport !== null ? Number(s.nilai_raport) : '',
    DESKRIPSI_CAPAIAN: s.deskripsi_pengetahuan || ''
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);

  // Atur lebar kolom agar rapi
  worksheet['!cols'] = [
    { wch: 5 },  // NO
    { wch: 10 }, // SISWA_ID
    { wch: 15 }, // NIS
    { wch: 34 }, // NAMA_SISWA
    { wch: 18 }, // NILAI_UJIAN_CBT
    { wch: 16 }, // NILAI_RAPORT
    { wch: 55 }  // DESKRIPSI_CAPAIAN
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Input_Nilai');

  // Tambahkan sheet panduan singkat
  const infoRows = [
    { KETERANGAN: 'Mata Pelajaran', ISI: namaMapel },
    { KETERANGAN: 'Kelas', ISI: namaKelas },
    { KETERANGAN: 'Jenis Penilaian', ISI: tipeUjian },
    { KETERANGAN: 'Tahun Ajaran', ISI: tahunAjaran },
    { KETERANGAN: 'KKM / KKTP', ISI: kkm },
    { KETERANGAN: 'Petunjuk 1', ISI: 'Jangan mengubah kolom SISWA_ID dan NIS.' },
    { KETERANGAN: 'Petunjuk 2', ISI: 'Isi kolom NILAI_RAPORT dengan angka bulat 0 - 100.' },
    { KETERANGAN: 'Petunjuk 3', ISI: 'Kolom DESKRIPSI_CAPAIAN boleh dikosongkan jika ingin di-generate otomatis dari Tujuan Pembelajaran (TP) di aplikasi.' }
  ];
  const infoSheet = XLSX.utils.json_to_sheet(infoRows);
  infoSheet['!cols'] = [{ wch: 22 }, { wch: 65 }];
  XLSX.utils.book_append_sheet(workbook, infoSheet, 'Panduan');

  const cleanMapel = String(namaMapel || 'Mapel').replace(/[^a-zA-Z0-9]/g, '_');
  const cleanKelas = String(namaKelas || 'Kelas').replace(/[^a-zA-Z0-9]/g, '_');
  XLSX.writeFile(workbook, `Nilai_${tipeUjian}_${cleanKelas}_${cleanMapel}.xlsx`);
};

/**
 * Parsing File Excel Hasil Import Nilai
 */
export const parseImportNilaiExcel = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
        resolve(jsonData);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
};