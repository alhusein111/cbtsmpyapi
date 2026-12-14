const multer = require('multer');
const path = require('path');
const fs = require('fs');

// --- FOLDER SETUP ---
// Pastikan folder tujuan utama tersedia
const uploadDirSoal = path.join(__dirname, '../public/uploads/soal');
if (!fs.existsSync(uploadDirSoal)) {
    fs.mkdirSync(uploadDirSoal, { recursive: true });
}

const uploadDirTemp = path.join(__dirname, '../public/uploads/temp');
if (!fs.existsSync(uploadDirTemp)) {
    fs.mkdirSync(uploadDirTemp, { recursive: true });
}

// ==========================================
// 1. UPLOAD SOAL, OPSI, MJ & KUNCI ESSAY
// ==========================================
const storageSoal = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDirSoal);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'soal-' + uniqueSuffix + path.extname(file.originalname).toLowerCase());
    }
});

const imageFileFilter = (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;
    const extName = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimeType = allowedTypes.test(file.mimetype);

    if (extName && mimeType) {
        return cb(null, true);
    } else {
        cb(new Error('Hanya diperbolehkan mengunggah file gambar (JPEG, JPG, PNG, GIF, WEBP)!'));
    }
};

const uploadSoal = multer({
    storage: storageSoal,
    limits: { fileSize: 2 * 1024 * 1024 }, // Maks 2 MB per gambar
    fileFilter: imageFileFilter
});

// ==========================================
// 2. UPLOAD EXCEL (IMPORT MASSAL .xlsx / .xls)
// ==========================================
const storageExcel = multer.diskStorage({
    destination: function (req, file, cb) {
        if (!fs.existsSync(uploadDirTemp)) fs.mkdirSync(uploadDirTemp, { recursive: true });
        cb(null, uploadDirTemp);
    },
    filename: function (req, file, cb) {
        cb(null, 'import-' + Date.now() + path.extname(file.originalname).toLowerCase());
    }
});

const uploadExcel = multer({
    storage: storageExcel,
    limits: { fileSize: 10 * 1024 * 1024 }, // Maks 10 MB
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext === '.xlsx' || ext === '.xls') {
            cb(null, true);
        } else {
            cb(new Error('Hanya diperbolehkan mengunggah file Excel (.xlsx atau .xls)!'));
        }
    }
});

// ==========================================
// 3. UPLOAD WORD (IMPORT MASSAL .docx)
// ==========================================
const storageWord = multer.diskStorage({
    destination: function (req, file, cb) {
        if (!fs.existsSync(uploadDirTemp)) fs.mkdirSync(uploadDirTemp, { recursive: true });
        cb(null, uploadDirTemp);
    },
    filename: function (req, file, cb) {
        const safeName = file.originalname.replace(/\s+/g, '_');
        cb(null, `word_${Date.now()}_${safeName}`);
    }
});

const uploadWord = multer({
    storage: storageWord,
    limits: { fileSize: 15 * 1024 * 1024 }, // Maks 15 MB (mendukung gambar tertanam di Word)
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext === '.docx') {
            cb(null, true);
        } else {
            cb(new Error('Format file tidak didukung. Harap unggah dokumen Word (.docx)!'));
        }
    }
});

// ==========================================
// 4. UPLOAD BULK GAMBAR (FOLDER PER USER)
// ==========================================
const storageBulkGambar = multer.diskStorage({
    destination: function (req, file, cb) {
        const userId = req.user ? req.user.id : 'unknown';
        const userFolder = path.join(__dirname, `../public/uploads/soal/user_${userId}`);

        if (!fs.existsSync(userFolder)) {
            fs.mkdirSync(userFolder, { recursive: true });
        }

        cb(null, userFolder);
    },
    filename: function (req, file, cb) {
        const safeName = file.originalname.replace(/\s+/g, '_');
        cb(null, safeName);
    }
});

const uploadBulkGambar = multer({
    storage: storageBulkGambar,
    limits: { fileSize: 2 * 1024 * 1024 }, // Maks 2 MB per gambar
    fileFilter: imageFileFilter
});

module.exports = {
    uploadSoal,
    uploadExcel,
    uploadWord,
    uploadBulkGambar
};