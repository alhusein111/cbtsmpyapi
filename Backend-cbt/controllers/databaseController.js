const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const util = require('util');
const execPromise = util.promisify(exec);

// Sesuaikan dengan konfigurasi database kamu
const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASS = process.env.DB_PASSWORD || ''; // Kosongkan jika pakai XAMPP default
const DB_NAME = process.env.DB_NAME || 'cbt_smpyapi'; // Sesuaikan nama DB mas brow

const databaseController = {
    // =========================================
    // 1. FUNGSI BACKUP (DOWNLOAD .SQL)
    // =========================================
    backupDatabase: async (req, res) => {
        try {
            const date = new Date().toISOString().split('T')[0];
            const fileName = `backup_cbt_${date}_${Date.now()}.sql`;
            const backupDir = path.join(__dirname, '../uploads/temp');
            const backupPath = path.join(backupDir, fileName);

            // Buat folder temp jika belum ada
            if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
            }

            // Atur string password (kalau password kosong, jangan pakai flag -p)
            const passString = DB_PASS ? `-p"${DB_PASS}"` : '';
            
            // Command dump ke file (mysqldump)
            const dumpCommand = `mysqldump -h ${DB_HOST} -u ${DB_USER} ${passString} ${DB_NAME} > "${backupPath}"`;

            await execPromise(dumpCommand);

            // Kirim file ke frontend untuk di-download
            res.download(backupPath, `Backup_CBT_SMPYAPI_${date}.sql`, (err) => {
                // Hapus file di server setelah berhasil didownload agar memori tidak penuh
                if (fs.existsSync(backupPath)) {
                    fs.unlinkSync(backupPath);
                }
            });

        } catch (error) {
            console.error('❌ Backup Error:', error);
            res.status(500).json({ success: false, message: 'Gagal melakukan backup database. Pastikan mysqldump tersedia di server.' });
        }
    },

    // =========================================
    // 2. FUNGSI RESTORE (UPLOAD & TIMPA .SQL)
    // =========================================
    restoreDatabase: async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({ success: false, message: 'File backup (.sql) tidak ditemukan!' });
            }

            const sqlFilePath = req.file.path;
            const passString = DB_PASS ? `-p"${DB_PASS}"` : '';
            
            // Command restore mysql (timpa database)
            const restoreCommand = `mysql -h ${DB_HOST} -u ${DB_USER} ${passString} ${DB_NAME} < "${sqlFilePath}"`;

            await execPromise(restoreCommand);

            // Hapus file temp setelah import selesai
            if (fs.existsSync(sqlFilePath)) fs.unlinkSync(sqlFilePath);

            res.status(200).json({ success: true, message: 'Database berhasil dipulihkan secara total!' });
        } catch (error) {
            console.error('❌ Restore Error:', error);
            
            // Bersihkan file temp jika terjadi error
            if (req.file && fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }
            
            res.status(500).json({ success: false, message: 'Gagal memulihkan database. Pastikan file .sql valid dan tidak korup.' });
        }
    }
};

module.exports = databaseController;