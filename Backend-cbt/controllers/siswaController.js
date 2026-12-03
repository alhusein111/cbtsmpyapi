const db = require('../config/db');
const xlsx = require('xlsx');

// [READ] Ambil seluruh data siswa (Aktif, Lulus, Keluar) agar filter status di frontend berfungsi
const getSiswa = async (req, res) => {
    try {
        const query = `
            SELECT s.id, s.nis, s.nisn, s.no_peserta, s.nama, s.class_id, 
                   c.nama_kelas, s.is_login, s.is_locked, s.status,
                   s.status AS status_akademik
            FROM users_siswa s
            LEFT JOIN classes c ON s.class_id = c.id
            ORDER BY 
                CASE s.status 
                    WHEN 'Aktif' THEN 1 
                    WHEN 'Keluar' THEN 2 
                    WHEN 'Lulus' THEN 3 
                    ELSE 4 
                END ASC,
                c.tingkat ASC, c.nama_kelas ASC, s.nama ASC
        `;
        const [siswa] = await db.query(query);
        res.json({ success: true, data: siswa });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// [CREATE] Tambah siswa baru
const createSiswa = async (req, res) => {
    try {
        const { nis, nisn, no_peserta, nama, class_id, is_locked, status, status_akademik } = req.body;
        const validStatus = ['Aktif', 'Lulus', 'Keluar'].includes(status || status_akademik)
            ? (status || status_akademik)
            : 'Aktif';
        const lockedStatus = validStatus !== 'Aktif'
            ? 1
            : (is_locked !== undefined ? parseInt(is_locked) : 0);

        await db.query(
            'INSERT INTO users_siswa (nis, nisn, no_peserta, nama, class_id, is_login, is_locked, status) VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
            [
                String(nis).trim(),
                nisn ? String(nisn).trim() : null,
                String(no_peserta).trim(),
                String(nama).trim(),
                class_id,
                lockedStatus,
                validStatus
            ]
        );
        res.json({ success: true, message: 'Siswa berhasil ditambahkan!' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ success: false, message: 'Gagal! NIS atau No. Peserta sudah terdaftar pada siswa lain.' });
        }
        res.status(500).json({ success: false, message: error.message });
    }
};

// [UPDATE] Edit data siswa (termasuk Status Akademik: Aktif / Lulus / Keluar)
const updateSiswa = async (req, res) => {
    try {
        const { id } = req.params;
        const { nis, nisn, no_peserta, nama, class_id, is_locked, status, status_akademik } = req.body;

        const rawStatus = status || status_akademik || 'Aktif';
        const validStatus = ['Aktif', 'Lulus', 'Keluar'].includes(rawStatus) ? rawStatus : 'Aktif';

        // Jika status Lulus/Keluar otomatis kunci akun (1); jika diaktifkan kembali dan sebelumnya terkunci karena Keluar/Lulus, buka kunci (0)
        let lockedStatus = is_locked !== undefined ? parseInt(is_locked) : 0;
        if (validStatus !== 'Aktif') {
            lockedStatus = 1;
        }

        await db.query(
            'UPDATE users_siswa SET nis=?, nisn=?, no_peserta=?, nama=?, class_id=?, is_locked=?, status=? WHERE id=?',
            [
                String(nis).trim(),
                nisn ? String(nisn).trim() : null,
                String(no_peserta).trim(),
                String(nama).trim(),
                class_id,
                lockedStatus,
                validStatus,
                id
            ]
        );
        res.json({ success: true, message: `Data siswa berhasil diperbarui (Status: ${validStatus})!` });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ success: false, message: 'Gagal! NIS atau No. Peserta bentrok dengan siswa lain.' });
        }
        res.status(500).json({ success: false, message: error.message });
    }
};

// [SOFT DELETE] Ubah status menjadi 'Keluar' & kunci login agar riwayat nilai tetap aman
const deleteSiswa = async (req, res) => {
    try {
        const { id } = req.params;
        await db.query(`UPDATE users_siswa SET status = 'Keluar', is_locked = 1, is_login = 0 WHERE id = ?`, [id]);
        
        res.json({ success: true, message: 'Siswa dinonaktifkan (Status: Keluar). Data nilai tetap aman!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// [IMPORT] Import / Update Massal via Excel (Tahan Rotasi No. Peserta & Urutan Acak)
const importSiswaExcel = async (req, res) => {
    let connection;
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'File Excel tidak ditemukan!' });
        }

        const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
        const rawData = xlsx.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' });

        if (rawData.length === 0) {
            return res.status(400).json({ success: false, message: 'File Excel kosong!' });
        }

        const [kelasDb] = await db.query('SELECT id, nama_kelas FROM classes');
        const mapKelas = {};
        kelasDb.forEach(k => {
            mapKelas[k.nama_kelas.toUpperCase().trim()] = k.id;
        });

        const seenNis = new Set();
        const seenNoPeserta = new Set();
        const parsedRows = [];

        for (let i = 0; i < rawData.length; i++) {
            const row = rawData[i];
            const excelRowNum = i + 2;

            const nisVal = String(row['NIS'] ?? row.nis ?? '').trim();
            const nisnVal = String(row['NISN'] ?? row.nisn ?? '').trim();
            const noPesertaVal = String(row['No Peserta'] ?? row['No. Peserta'] ?? row.no_peserta ?? '').trim();
            const namaVal = String(row['Nama Siswa'] ?? row['Nama Lengkap'] ?? row.nama ?? '').trim();
            const namaKelasExcel = String(row['Kelas'] ?? row.kelas ?? '').trim();

            // Lewati baris yang benar-benar kosong
            if (!nisVal && !namaVal && !noPesertaVal) continue;

            if (!nisVal) {
                return res.status(400).json({ success: false, message: `Baris ${excelRowNum}: Kolom NIS wajib diisi!` });
            }
            if (!noPesertaVal) {
                return res.status(400).json({ success: false, message: `Baris ${excelRowNum} (${namaVal || nisVal}): Kolom No Peserta wajib diisi!` });
            }
            if (!namaVal) {
                return res.status(400).json({ success: false, message: `Baris ${excelRowNum} (NIS: ${nisVal}): Kolom Nama Siswa wajib diisi!` });
            }

            if (seenNis.has(nisVal)) {
                return res.status(400).json({ success: false, message: `Duplikat NIS '${nisVal}' ditemukan di dalam file Excel pada baris ${excelRowNum}!` });
            }
            if (seenNoPeserta.has(noPesertaVal)) {
                return res.status(400).json({ success: false, message: `Duplikat No Peserta '${noPesertaVal}' ditemukan di dalam file Excel pada baris ${excelRowNum}!` });
            }

            seenNis.add(nisVal);
            seenNoPeserta.add(noPesertaVal);

            const class_id = mapKelas[namaKelasExcel.toUpperCase()];
            if (!class_id) {
                return res.status(400).json({ success: false, message: `Baris ${excelRowNum}: Kelas '${namaKelasExcel}' tidak ditemukan di master kelas!` });
            }

            const rawLocked = row['Status (0=Aktif, 1=Terkunci)'] ?? row.is_locked;
            const is_locked_excel = (rawLocked !== '' && rawLocked !== undefined) ? parseInt(rawLocked) || 0 : 0;

            parsedRows.push({
                nis: nisVal,
                nisn: nisnVal || null,
                no_peserta: noPesertaVal,
                nama: namaVal,
                class_id,
                is_locked: is_locked_excel
            });
        }

        if (parsedRows.length === 0) {
            return res.status(400).json({ success: false, message: 'Tidak ada baris data siswa yang valid untuk diproses!' });
        }

        // Gunakan Transaksi Database agar rotasi No Peserta antar-siswa tidak bentrok UNIQUE KEY
        connection = await db.getConnection();
        await connection.beginTransaction();

        const allNis = parsedRows.map(r => r.nis);
        const allNoPeserta = parsedRows.map(r => r.no_peserta);

        // 1. Netralkan sementara no_peserta pada siswa yang NIS-nya ada di Excel
        //    serta pada siswa non-aktif (Keluar/Lulus) yang no_peserta lamanya dipakai ulang
        const nisPlaceholders = allNis.map(() => '?').join(',');
        const npPlaceholders = allNoPeserta.map(() => '?').join(',');

        await connection.query(
            `UPDATE users_siswa 
             SET no_peserta = CONCAT('ROTATE_', id, '_', FLOOR(RAND() * 1000000)) 
             WHERE nis IN (${nisPlaceholders}) 
                OR (status != 'Aktif' AND no_peserta IN (${npPlaceholders}))`,
            [...allNis, ...allNoPeserta]
        );

        // 2. Insert baru atau Update berdasarkan NIS (mengupdate no_peserta, nama, nisn, kelas, dan mengaktifkan status)
        const values = parsedRows.map(r => [
            r.nis,
            r.nisn,
            r.no_peserta,
            r.nama,
            r.class_id,
            0,
            r.is_locked,
            'Aktif'
        ]);

        const upsertQuery = `
            INSERT INTO users_siswa (nis, nisn, no_peserta, nama, class_id, is_login, is_locked, status)
            VALUES ?
            ON DUPLICATE KEY UPDATE
                nisn = VALUES(nisn),
                no_peserta = VALUES(no_peserta),
                nama = VALUES(nama),
                class_id = VALUES(class_id),
                is_locked = VALUES(is_locked),
                status = 'Aktif'
        `;
        await connection.query(upsertQuery, [values]);

        await connection.commit();

        res.json({
            success: true,
            message: `${parsedRows.length} data & nomor peserta siswa berhasil disinkronkan!`,
            total_processed: parsedRows.length
        });
    } catch (error) {
        if (connection) {
            await connection.rollback();
        }
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({
                success: false,
                message: 'Terjadi bentrok No. Peserta dengan siswa aktif lain yang tidak ada di file Excel ini. Pastikan seluruh siswa aktif tercantum dalam file import.'
            });
        }
        res.status(500).json({ success: false, message: error.message });
    } finally {
        if (connection) {
            connection.release();
        }
    }
};

// [UPGRADE] Pindah/Naik Kelas Massal
const upgradeClass = async (req, res) => {
    try {
        const { studentIds, newClassId } = req.body;

        if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
            return res.status(400).json({ success: false, message: 'Pilih minimal satu siswa untuk dipindahkan!' });
        }
        if (!newClassId) {
            return res.status(400).json({ success: false, message: 'Pilih kelas tujuan terlebih dahulu!' });
        }

        const placeholders = studentIds.map(() => '?').join(',');
        const query = `UPDATE users_siswa SET class_id = ? WHERE id IN (${placeholders})`;
        const values = [newClassId, ...studentIds];

        const [result] = await db.query(query, values);

        res.json({
            success: true,
            message: `${result.affectedRows} siswa berhasil dipindahkan ke kelas baru!`
        });
    } catch (error) {
        console.error('Error saat update kelas siswa:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    getSiswa,
    createSiswa,
    updateSiswa,
    deleteSiswa,
    importSiswaExcel,
    upgradeClass
};