CREATE TABLE `academic_years` (
  `id` int NOT NULL AUTO_INCREMENT,
  `tahun_pelajaran` varchar(20) COLLATE utf8mb4_general_ci NOT NULL,
  `semester` enum('Ganjil','Genap') COLLATE utf8mb4_general_ci NOT NULL,
  `is_active` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci

CREATE TABLE `announcements` (
  `id` int NOT NULL AUTO_INCREMENT,
  `tipe` enum('pengumuman','tata_tertib') COLLATE utf8mb4_general_ci NOT NULL,
  `judul` varchar(255) COLLATE utf8mb4_general_ci NOT NULL,
  `isi` text COLLATE utf8mb4_general_ci NOT NULL,
  `target_class_id` int DEFAULT NULL,
  `academic_year_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `target_class_id` (`target_class_id`),
  KEY `academic_year_id` (`academic_year_id`),
  CONSTRAINT `announcements_ibfk_1` FOREIGN KEY (`target_class_id`) REFERENCES `classes` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `announcements_ibfk_2` FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci

CREATE TABLE `classes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `nama_kelas` varchar(50) COLLATE utf8mb4_general_ci NOT NULL,
  `tingkat` int NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=21 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `exam_analysis_reports` (
  `id` int NOT NULL AUTO_INCREMENT,
  `exam_id` int NOT NULL,
  `teacher_id` int NOT NULL,
  `class_id` int NOT NULL,
  `analysis_data` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `last_processed` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_exam_report` (`exam_id`,`class_id`),
  CONSTRAINT `exam_analysis_reports_ibfk_1` FOREIGN KEY (`exam_id`) REFERENCES `exams` (`id`) ON DELETE CASCADE,
  CONSTRAINT `exam_analysis_reports_chk_1` CHECK (json_valid(`analysis_data`))
) ENGINE=InnoDB AUTO_INCREMENT=39 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `exam_logs` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `siswa_id` int NOT NULL,
  `exam_id` int DEFAULT NULL,
  `event` varchar(255) COLLATE utf8mb4_general_ci NOT NULL,
  `detail` text COLLATE utf8mb4_general_ci NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `siswa_id` (`siswa_id`),
  KEY `exam_id` (`exam_id`),
  CONSTRAINT `exam_logs_ibfk_1` FOREIGN KEY (`siswa_id`) REFERENCES `users_siswa` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `exam_logs_ibfk_2` FOREIGN KEY (`exam_id`) REFERENCES `exams` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=56395 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `exam_teachers` (
  `id` int NOT NULL AUTO_INCREMENT,
  `exam_id` int NOT NULL,
  `teacher_id` int NOT NULL,
  `class_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_exam_teachers_exam` (`exam_id`),
  KEY `idx_exam_teachers_teacher` (`teacher_id`),
  CONSTRAINT `fk_exam_teachers_exam` FOREIGN KEY (`exam_id`) REFERENCES `exams` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_exam_teachers_teacher` FOREIGN KEY (`teacher_id`) REFERENCES `users_staff` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=236 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `exam_types` (
  `id` int NOT NULL AUTO_INCREMENT,
  `kode_ujian` varchar(20) COLLATE utf8mb4_general_ci NOT NULL,
  `nama_ujian` varchar(100) COLLATE utf8mb4_general_ci NOT NULL,
  `is_active` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `exams` (
  `id` int NOT NULL AUTO_INCREMENT,
  `academic_year_id` int NOT NULL,
  `exam_type_id` int NOT NULL,
  `subject_id` int NOT NULL,
  `kelas_peserta` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `guru_id` int DEFAULT NULL,
  `tanggal_ujian` date NOT NULL,
  `waktu_mulai` time NOT NULL,
  `waktu_selesai` time NOT NULL,
  `durasi` int NOT NULL,
  `min_work_time` int NOT NULL,
  `is_active` tinyint(1) DEFAULT '1',
  PRIMARY KEY (`id`),
  KEY `academic_year_id` (`academic_year_id`),
  KEY `exam_type_id` (`exam_type_id`),
  KEY `subject_id` (`subject_id`),
  KEY `guru_id` (`guru_id`) USING BTREE,
  CONSTRAINT `exams_ibfk_1` FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `exams_ibfk_2` FOREIGN KEY (`exam_type_id`) REFERENCES `exam_types` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `exams_ibfk_3` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `exams_ibfk_5` FOREIGN KEY (`guru_id`) REFERENCES `users_staff` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `exams_chk_1` CHECK (json_valid(`kelas_peserta`))
) ENGINE=InnoDB AUTO_INCREMENT=118 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `extracurriculars` (
  `id` int NOT NULL AUTO_INCREMENT,
  `nama_ekskul` varchar(100) COLLATE utf8mb4_general_ci NOT NULL,
  `pembina` varchar(100) COLLATE utf8mb4_general_ci DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci



CREATE TABLE `homeroom_records` (
  `id` int NOT NULL AUTO_INCREMENT,
  `siswa_id` int NOT NULL,
  `class_id` int NOT NULL,
  `academic_year_id` int NOT NULL,
  `sakit` int DEFAULT '0',
  `izin` int DEFAULT '0',
  `alpa` int DEFAULT '0',
  `catatan_wali_kelas` text COLLATE utf8mb4_general_ci,
  `status_keputusan` enum('Tuntas','Tidak Tuntas','Naik','Tidak Naik') COLLATE utf8mb4_general_ci DEFAULT NULL,
  `deskripsi_keputusan` varchar(100) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `is_absensi_saved` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_record` (`siswa_id`,`academic_year_id`)
) ENGINE=InnoDB AUTO_INCREMENT=1572 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `homeroom_teachers` (
  `id` int NOT NULL AUTO_INCREMENT,
  `teacher_id` int DEFAULT NULL,
  `class_id` int DEFAULT NULL,
  `academic_year_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_homeroom` (`class_id`,`academic_year_id`)
) ENGINE=InnoDB AUTO_INCREMENT=34 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `kkm_settings` (
  `id` int NOT NULL AUTO_INCREMENT,
  `grade_level` int DEFAULT NULL,
  `kkm_value` int NOT NULL,
  `academic_year_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_kkm` (`grade_level`,`academic_year_id`) USING BTREE
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci



CREATE TABLE `question_essays` (
  `id` int NOT NULL AUTO_INCREMENT,
  `question_id` int NOT NULL,
  `kunci_jawaban` text COLLATE utf8mb4_unicode_ci COMMENT 'Jawaban referensi / kunci jawaban ideal',
  `kata_kunci` text COLLATE utf8mb4_unicode_ci COMMENT 'Kata kunci penilaian (opsional, dipisah koma)',
  `rubrik_penilaian` text COLLATE utf8mb4_unicode_ci COMMENT 'Pedoman penskoran / kriteria nilai',
  `gambar_kunci` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'Gambar pendukung kunci jawaban (opsional)',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_question_essays_question_id` (`question_id`),
  CONSTRAINT `fk_question_essays_question` FOREIGN KEY (`question_id`) REFERENCES `questions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci


CREATE TABLE `question_matchings` (
  `id` int NOT NULL AUTO_INCREMENT,
  `question_id` int NOT NULL,
  `kunci_kiri` text COLLATE utf8mb4_general_ci,
  `gambar_kiri` varchar(255) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `kunci_kanan` text COLLATE utf8mb4_general_ci,
  `gambar_kanan` varchar(255) COLLATE utf8mb4_general_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `question_id` (`question_id`),
  CONSTRAINT `question_matchings_ibfk_1` FOREIGN KEY (`question_id`) REFERENCES `questions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=912 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci

CREATE TABLE `question_options` (
  `id` int NOT NULL AUTO_INCREMENT,
  `question_id` int NOT NULL,
  `teks_opsi` text COLLATE utf8mb4_general_ci,
  `gambar_opsi` varchar(255) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `is_correct` tinyint(1) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `question_id` (`question_id`),
  CONSTRAINT `question_options_ibfk_1` FOREIGN KEY (`question_id`) REFERENCES `questions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=15691 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `questions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `subject_id` int NOT NULL,
  `exam_id` int DEFAULT NULL,
  `tipe_soal` enum('PG','BS','MJ','ESSAY') CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  `teks_soal` longtext COLLATE utf8mb4_general_ci NOT NULL,
  `bobot` int NOT NULL DEFAULT '1',
  `gambar_soal` varchar(255) COLLATE utf8mb4_general_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `subject_id` (`subject_id`),
  CONSTRAINT `questions_ibfk_1` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=4306 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci



CREATE TABLE `report_distribution_dates` (
  `id` int NOT NULL AUTO_INCREMENT,
  `academic_year_id` int NOT NULL,
  `semester` enum('1','2') COLLATE utf8mb4_general_ci NOT NULL,
  `tipe_ujian` varchar(100) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `tanggal_pembagian` date NOT NULL,
  PRIMARY KEY (`id`),
  KEY `academic_year_id` (`academic_year_id`),
  CONSTRAINT `report_distribution_dates_ibfk_1` FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `settings` (
  `setting_key` varchar(50) COLLATE utf8mb4_general_ci NOT NULL,
  `setting_value` text COLLATE utf8mb4_general_ci,
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci



CREATE TABLE `student_achievements` (
  `id` int NOT NULL AUTO_INCREMENT,
  `siswa_id` int NOT NULL,
  `academic_year_id` int NOT NULL,
  `jenis_prestasi` varchar(150) COLLATE utf8mb4_general_ci NOT NULL,
  `keterangan` text COLLATE utf8mb4_general_ci,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `student_answers` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `student_exam_id` int NOT NULL,
  `question_id` int NOT NULL,
  `nomor_urut` int DEFAULT NULL,
  `opsi_id` int DEFAULT NULL,
  `jawaban_matching` text COLLATE utf8mb4_general_ci,
  `is_doubt` tinyint(1) DEFAULT '0',
  `is_correct` tinyint(1) DEFAULT NULL,
  `score` float DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `student_exam_id` (`student_exam_id`),
  KEY `question_id` (`question_id`),
  KEY `opsi_id` (`opsi_id`),
  CONSTRAINT `student_answers_ibfk_1` FOREIGN KEY (`student_exam_id`) REFERENCES `student_exams` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `student_answers_ibfk_2` FOREIGN KEY (`question_id`) REFERENCES `questions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `student_answers_ibfk_3` FOREIGN KEY (`opsi_id`) REFERENCES `question_options` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=524140 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `student_exams` (
  `id` int NOT NULL AUTO_INCREMENT,
  `siswa_id` int NOT NULL,
  `exam_id` int NOT NULL,
  `status` enum('Belum Login','Login','Mengerjakan','Selesai','Terkunci') COLLATE utf8mb4_general_ci DEFAULT 'Belum Login',
  `waktu_mulai_pengerjaan` datetime DEFAULT NULL,
  `waktu_selesai_pengerjaan` datetime DEFAULT NULL,
  `last_question_id` int DEFAULT NULL,
  `receipt_code` varchar(50) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `nilai_akhir` float DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `siswa_id` (`siswa_id`),
  KEY `exam_id` (`exam_id`),
  CONSTRAINT `student_exams_ibfk_1` FOREIGN KEY (`siswa_id`) REFERENCES `users_siswa` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `student_exams_ibfk_2` FOREIGN KEY (`exam_id`) REFERENCES `exams` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=13235 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `student_extracurriculars` (
  `id` int NOT NULL AUTO_INCREMENT,
  `homeroom_record_id` int NOT NULL,
  `extracurricular_id` int NOT NULL,
  `predikat` varchar(20) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `keterangan` text COLLATE utf8mb4_general_ci,
  PRIMARY KEY (`id`),
  KEY `homeroom_record_id` (`homeroom_record_id`),
  KEY `extracurricular_id` (`extracurricular_id`),
  CONSTRAINT `student_extracurriculars_ibfk_1` FOREIGN KEY (`homeroom_record_id`) REFERENCES `homeroom_records` (`id`) ON DELETE CASCADE,
  CONSTRAINT `student_extracurriculars_ibfk_2` FOREIGN KEY (`extracurricular_id`) REFERENCES `extracurriculars` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=1467 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `student_grades` (
  `id` int NOT NULL AUTO_INCREMENT,
  `student_exam_id` int DEFAULT NULL,
  `siswa_id` int NOT NULL,
  `subject_id` int NOT NULL,
  `class_id` int NOT NULL,
  `academic_year_id` int NOT NULL,
  `tipe_ujian` enum('PSTS','PSAS','PSAT','PSAJ') COLLATE utf8mb4_general_ci NOT NULL DEFAULT 'PSAS',
  `nilai_ujian` decimal(5,2) DEFAULT NULL,
  `nilai_raport` int DEFAULT NULL,
  `nilai_keterampilan` int DEFAULT NULL,
  `deskripsi_pengetahuan` text COLLATE utf8mb4_general_ci,
  `deskripsi_keterampilan` text COLLATE utf8mb4_general_ci,
  `last_updated` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_grade` (`siswa_id`,`subject_id`,`academic_year_id`,`tipe_ujian`)
) ENGINE=InnoDB AUTO_INCREMENT=25485 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `subjects` (
  `id` int NOT NULL AUTO_INCREMENT,
  `nama_mapel` varchar(100) COLLATE utf8mb4_general_ci NOT NULL,
  `urutan_raport` int DEFAULT '999',
  `nama_alias` varchar(150) COLLATE utf8mb4_general_ci DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=61 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `system_tokens` (
  `id` int NOT NULL AUTO_INCREMENT,
  `token_masuk` varchar(10) COLLATE utf8mb4_general_ci NOT NULL,
  `token_keluar` varchar(10) COLLATE utf8mb4_general_ci NOT NULL,
  `last_updated` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `users_siswa` (
  `id` int NOT NULL AUTO_INCREMENT,
  `nis` varchar(50) COLLATE utf8mb4_general_ci NOT NULL,
  `nisn` varchar(20) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `no_peserta` varchar(50) COLLATE utf8mb4_general_ci NOT NULL,
  `nama` varchar(100) COLLATE utf8mb4_general_ci NOT NULL,
  `class_id` int NOT NULL,
  `is_login` tinyint(1) DEFAULT '0',
  `is_locked` tinyint(1) DEFAULT '0',
  `device_id` varchar(255) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `status` enum('Aktif','Lulus','Keluar') COLLATE utf8mb4_general_ci DEFAULT 'Aktif',
  PRIMARY KEY (`id`),
  UNIQUE KEY `nis` (`nis`),
  UNIQUE KEY `no_peserta` (`no_peserta`),
  UNIQUE KEY `nis_2` (`nis`),
  KEY `class_id` (`class_id`),
  CONSTRAINT `users_siswa_ibfk_1` FOREIGN KEY (`class_id`) REFERENCES `classes` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=514 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci


CREATE TABLE `users_staff` (
  `id` int NOT NULL AUTO_INCREMENT,
  `username` varchar(50) COLLATE utf8mb4_general_ci NOT NULL,
  `password` varchar(255) COLLATE utf8mb4_general_ci NOT NULL,
  `nuptk` varchar(20) COLLATE utf8mb4_general_ci DEFAULT NULL,
  `nama_lengkap` varchar(100) COLLATE utf8mb4_general_ci NOT NULL,
  `role` enum('admin','guru','kepala_sekolah') COLLATE utf8mb4_general_ci NOT NULL,
  `is_online` tinyint(1) DEFAULT '0',
  `last_active` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB AUTO_INCREMENT=93 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
