// File: src/utils/excelTemplates.js
import * as XLSX from 'xlsx';

// 1. Fungsi Template Siswa
export const downloadTemplateSiswa = () => {
    const data = [
        { 
          'NIS': '1001', 
          'NISN': '00112233', 
          'No Peserta': '01-001', 
          'Nama Siswa': 'Andi Noya', 
          'Kelas': '7A', 
          'is_locked (0=Aktif, 1=Terkunci)': 0 
        },
        { 
          'NIS': '1002', 
          'NISN': '00112244', 
          'No Peserta': '01-002', 
          'Nama Siswa': 'Budi Sudarsono', 
          'Kelas': '7A', 
          'is_locked (0=Aktif, 1=Terkunci)': 1 
        }
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_Siswa");
    XLSX.writeFile(wb, "Template_Import_Siswa.xlsx");
};

// 2. Fungsi Template Guru/Staff
export const downloadTemplateStaff = () => {
    const data = [
        { 'Username': 'guru_andi', 'Password': 'password123', 'NUPTK': '1999200', 'Nama Lengkap': 'Andi S.Pd', 'Role': 'guru' }
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_Staff");
    XLSX.writeFile(wb, "Template_Import_Staff.xlsx");
};

export const exportDataStaff = (dataStaff) => {
  const formattedData = dataStaff.map((item, index) => ({
    'No': index + 1,
    'NUPTK / ID Pegawai': item.nuptk || '-',
    'Nama Lengkap': item.nama_lengkap,
    'Username': item.username,
    'Peran': item.role === 'admin' ? 'Tenaga Kependidikan / Admin' : item.role === 'kepala_sekolah' ? 'Kepala Sekolah' : 'Guru Pengajar',
    'Status Online': item.is_online === 1 ? 'Online' : 'Offline',
    'Terakhir Aktif': item.terakhir_aktif || 'Belum pernah aktif'
  }));

  const worksheet = XLSX.utils.json_to_sheet(formattedData);
  const workbook = XLSX.utils.book_new();
  
  const wscols = [
    { wch: 5 },
    { wch: 20 },
    { wch: 30 },
    { wch: 20 },
    { wch: 25 },
    { wch: 15 },
    { wch: 20 }
  ];
  worksheet['!cols'] = wscols;

  XLSX.utils.book_append_sheet(workbook, worksheet, "Data Staf");
  XLSX.writeFile(workbook, `Data_Staf_${new Date().toISOString().slice(0, 10)}.xlsx`);
};

// 3. Fungsi Template Soal (Mendukung PG, BS, MJ, dan ESSAY)
export const downloadTemplateSoal = (namaMapel) => {
    const data = [
        { 
            'Mata Pelajaran': namaMapel, 
            'Tipe Soal': 'PG', 
            'Teks Soal': 'Siapa penemu lampu pijar komersial?', 
            'Bobot': 2, 
            'Gambar Soal': '', 
            'Opsi A': 'Nikola Tesla', 'Gambar Opsi A': '', 
            'Opsi B': 'Thomas Alva Edison', 'Gambar Opsi B': '', 
            'Opsi C': 'Isaac Newton', 'Gambar Opsi C': '', 
            'Opsi D': 'Albert Einstein', 'Gambar Opsi D': '',
            'Opsi E': '', 'Gambar Opsi E': '',
            'Kunci Jawaban': 'B', 
            'Kunci Menjodohkan': '',
            'Kata Kunci': '',
            'Rubrik Penilaian': ''
        },
        { 
            'Mata Pelajaran': namaMapel, 
            'Tipe Soal': 'BS', 
            'Teks Soal': 'Bumi berbentuk bulat pepat pada kedua kutubnya.', 
            'Bobot': 1, 
            'Gambar Soal': '', 
            'Opsi A': 'Benar', 'Gambar Opsi A': '', 
            'Opsi B': 'Salah', 'Gambar Opsi B': '', 
            'Opsi C': '', 'Gambar Opsi C': '', 
            'Opsi D': '', 'Gambar Opsi D': '',
            'Opsi E': '', 'Gambar Opsi E': '',
            'Kunci Jawaban': 'A', 
            'Kunci Menjodohkan': '',
            'Kata Kunci': '',
            'Rubrik Penilaian': ''
        },
        { 
            'Mata Pelajaran': namaMapel, 
            'Tipe Soal': 'MJ', 
            'Teks Soal': 'Cocokkan hewan dengan kelompok jenisnya!', 
            'Bobot': 4, 
            'Gambar Soal': '', 
            'Opsi A': '', 'Gambar Opsi A': '', 
            'Opsi B': '', 'Gambar Opsi B': '', 
            'Opsi C': '', 'Gambar Opsi C': '', 
            'Opsi D': '', 'Gambar Opsi D': '',
            'Opsi E': '', 'Gambar Opsi E': '',
            'Kunci Jawaban': '', 
            'Kunci Menjodohkan': 'Sapi:Mamalia|Hiu:Ikan|Elang:Burung|Kucing:Mamalia',
            'Kata Kunci': '',
            'Rubrik Penilaian': ''
        },
        { 
            'Mata Pelajaran': namaMapel, 
            'Tipe Soal': 'ESSAY', 
            'Teks Soal': 'Sebutkan 3 faktor yang memengaruhi laju fotosintesis pada tumbuhan hijau!', 
            'Bobot': 5, 
            'Gambar Soal': '', 
            'Opsi A': '', 'Gambar Opsi A': '', 
            'Opsi B': '', 'Gambar Opsi B': '', 
            'Opsi C': '', 'Gambar Opsi C': '', 
            'Opsi D': '', 'Gambar Opsi D': '',
            'Opsi E': '', 'Gambar Opsi E': '',
            'Kunci Jawaban': 'Intensitas cahaya matahari, konsentrasi karbon dioksida (CO2), dan suhu lingkungan.', 
            'Kunci Menjodohkan': '',
            'Kata Kunci': 'cahaya, karbon dioksida, CO2, suhu, klorofil',
            'Rubrik Penilaian': 'Skor 5 jika menyebut 3 faktor dengan tepat; Skor 3 jika 2 faktor; Skor 1 jika 1 faktor.'
        }
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [
        { wch: 22 }, // Mata Pelajaran
        { wch: 12 }, // Tipe Soal
        { wch: 50 }, // Teks Soal
        { wch: 8 },  // Bobot
        { wch: 18 }, // Gambar Soal
        { wch: 22 }, { wch: 16 }, // Opsi A
        { wch: 22 }, { wch: 16 }, // Opsi B
        { wch: 22 }, { wch: 16 }, // Opsi C
        { wch: 22 }, { wch: 16 }, // Opsi D
        { wch: 22 }, { wch: 16 }, // Opsi E
        { wch: 42 }, // Kunci Jawaban
        { wch: 35 }, // Kunci Menjodohkan
        { wch: 28 }, // Kata Kunci
        { wch: 40 }  // Rubrik Penilaian
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_Soal");
    XLSX.writeFile(wb, `Template_Soal_${String(namaMapel || 'Mapel').replace(/\s+/g, '_')}.xlsx`); 
};

// 4. Filter & Mapping Pintar untuk Export Soal Backup (Mendukung PG, BS, MJ, dan ESSAY)
export const exportSoalKeExcel = (namaMapel, listSoal) => {
    const cleanHtmlText = (htmlString) => {
        if (!htmlString) return '';
        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(htmlString, 'text/html');
            return (doc.body.textContent || "").trim();
        } catch {
            return String(htmlString).replace(/<\/?[^>]+(>|$)/g, "").replace(/&nbsp;/g, " ").trim();
        }
    };

    const data = listSoal.map(q => {
        const tipe = String(q.tipe_soal || 'PG').toUpperCase();
        
        let opsiA = '', opsiB = '', opsiC = '', opsiD = '', opsiE = '';
        let imgA = '', imgB = '', imgC = '', imgD = '', imgE = '';
        let kunciJawaban = '';
        let kunciMJ = '';
        let kataKunci = '';
        let rubrikPenilaian = '';

        if ((tipe === 'PG' || tipe === 'BS') && Array.isArray(q.options)) {
            const abjad = ['A', 'B', 'C', 'D', 'E'];
            
            q.options.forEach((opt, index) => {
                const teksBersih = cleanHtmlText(opt.teks_opsi);
                const gambarOpsi = opt.gambar_opsi || '';

                if (index === 0) { opsiA = teksBersih; imgA = gambarOpsi; }
                else if (index === 1) { opsiB = teksBersih; imgB = gambarOpsi; }
                else if (index === 2) { opsiC = teksBersih; imgC = gambarOpsi; }
                else if (index === 3) { opsiD = teksBersih; imgD = gambarOpsi; }
                else if (index === 4) { opsiE = teksBersih; imgE = gambarOpsi; }
                
                if (opt.is_correct === 1 || opt.is_correct === true || String(opt.is_correct) === '1') {
                    kunciJawaban = abjad[index] || '';
                }
            });
        }

        if (tipe === 'MJ' && Array.isArray(q.matchings)) {
            kunciMJ = q.matchings.map(m => {
                const kiri = cleanHtmlText(m.kunci_kiri);
                const kanan = cleanHtmlText(m.kunci_kanan);
                return `${kiri}:${kanan}`;
            }).join('|');
        }

        if (tipe === 'ESSAY') {
            kunciJawaban = cleanHtmlText(q.essay?.kunci_jawaban || q.kunci_jawaban || '');
            kataKunci = String(q.essay?.kata_kunci || q.kata_kunci || '').trim();
            rubrikPenilaian = String(q.essay?.rubrik_penilaian || q.rubrik_penilaian || '').trim();
        }

        return {
            'Mata Pelajaran': namaMapel, 
            'Tipe Soal': tipe, 
            'Teks Soal': cleanHtmlText(q.teks_soal), 
            'Bobot': q.bobot || 1, 
            'Gambar Soal': q.gambar_soal || '', 
            'Opsi A': opsiA, 
            'Gambar Opsi A': imgA, 
            'Opsi B': opsiB, 
            'Gambar Opsi B': imgB, 
            'Opsi C': opsiC, 
            'Gambar Opsi C': imgC, 
            'Opsi D': opsiD, 
            'Gambar Opsi D': imgD,
            'Opsi E': opsiE,
            'Gambar Opsi E': imgE,
            'Kunci Jawaban': kunciJawaban, 
            'Kunci Menjodohkan': kunciMJ,
            'Kata Kunci': kataKunci,
            'Rubrik Penilaian': rubrikPenilaian
        };
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template_Soal"); 
    
    const cleanMapelName = String(namaMapel || 'Ujian').replace(/\s+/g, '_');
    XLSX.writeFile(wb, `Backup_Soal_${cleanMapelName}.xlsx`);
};