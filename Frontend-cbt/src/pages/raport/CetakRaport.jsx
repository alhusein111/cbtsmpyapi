import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Printer, Users, CheckCircle2, AlertTriangle,
  School, Calendar, Eye, Layers, FileCheck2, RefreshCw,
  ClipboardCheck, ListOrdered, Save, ArrowUp, ArrowDown, Sparkles, X, FileText
} from 'lucide-react';
import api from '../../api/axiosConfig';
import { notifySuccess, notifyError, notifyWarning } from '../../utils/alertHelper';

// Normalisasi kategori ujian dari nama_ujian / kode_ujian di tabel exam_types
const normalizeBaseExamType = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('PSTS') || val.includes('PTS')) return 'PSTS';
  if (val.includes('PSAT') || val.includes('PAT')) return 'PSAT';
  if (val.includes('PSAJ') || val.includes('US')) return 'PSAJ';
  if (val.includes('PSAS') || val.includes('PAS')) return 'PSAS';
  return 'PSAS';
};

// Urutan Baku Mata Pelajaran Kurikulum (fallback jika urutan_raport belum diset custom)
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
  { rank: 11, keywords: ['bahasa sunda', 'bahasa dan sastra sunda'] },
  { rank: 12, keywords: ["al-qur'an", 'alquran', 'quran hadits', 'hadits'] },
  { rank: 13, keywords: ['bahasa arab'] }
];

const getDefaultSubjectRank = (namaMapel) => {
  const normalized = String(namaMapel || '').trim().toLowerCase();
  for (const rule of SUBJECT_ORDER_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return rule.rank;
    }
  }
  return 99;
};

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Ubah path atau nama file logo sekolah menjadi URL absolut agar terbaca di dalam iframe srcDoc
const resolveLogoUrl = (rawLogo) => {
  const clean = String(rawLogo || '').trim();
  if (!clean) return '';
  if (/^(https?:\/\/|data:|blob:)/i.test(clean)) return clean;

  const base = api?.defaults?.baseURL || import.meta.env.VITE_API_URL || window.location.origin;
  const relativePath = clean.includes('/') ? clean : `/uploads/logos/${clean}`;
  try {
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const normalizedPath = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
    return new URL(normalizedPath, normalizedBase).href;
  } catch {
    return relativePath;
  }
};

const formatScoreDisplay = (val) => {
  if (val === null || val === undefined || val === '') return '-';
  const num = Number(val);
  if (Number.isNaN(num)) return String(val);
  if (Number.isInteger(num)) return String(num);
  return num.toFixed(2).replace('.', ',');
};

// Hanya tampilkan peringkat 1 s/d 10; peringkat di atas 10 ditampilkan '-'
const formatRankingDisplay = (rawRank) => {
  const num = Number(rawRank);
  if (!Number.isNaN(num) && num >= 1 && num <= 10) {
    return String(num);
  }
  return '-';
};

// ============================================================================
// BUILDER HTML DOKUMEN F4 (215.9mm x 330.1mm) UNTUK PREVIEW & PRINT PDF
// ============================================================================
const buildRaportHtmlDocument = (docs) => {
  if (!Array.isArray(docs) || docs.length === 0) return '';

  const renderIdentityAndKktpHtml = (header, kkm, { compact = false, titleAtTop = false } = {}) => {
    const titleHtml = `<div class="exam-heading ${titleAtTop ? 'at-top' : ''}">${escapeHtml(header.tipe_ujian)}</div>`;

    return `
      <div class="identity-wrap ${compact ? 'compact' : ''}">
        ${titleAtTop ? titleHtml : ''}

        <table class="id-table">
          <tr>
            <td class="lbl-left">Nama</td>
            <td class="sep">:</td>
            <td class="val-left bold">${escapeHtml(header.nama_siswa)}</td>
            <td class="lbl-right">Kelas</td>
            <td class="sep">:</td>
            <td class="val-right bold">${escapeHtml(header.kelas)}</td>
          </tr>
          <tr>
            <td class="lbl-left">NIS/NISN</td>
            <td class="sep">:</td>
            <td class="val-left">${escapeHtml(header.nis_nisn)}</td>
            <td class="lbl-right">Fase</td>
            <td class="sep">:</td>
            <td class="val-right">${escapeHtml(header.fase)}</td>
          </tr>
          <tr>
            <td class="lbl-left">Nama Sekolah</td>
            <td class="sep">:</td>
            <td class="val-left">${escapeHtml(header.nama_sekolah)}</td>
            <td class="lbl-right">Semester</td>
            <td class="sep">:</td>
            <td class="val-right">${escapeHtml(header.semester)}</td>
          </tr>
          <tr>
            <td class="lbl-left">Alamat</td>
            <td class="sep">:</td>
            <td class="val-left">${escapeHtml(header.alamat)}</td>
            <td class="lbl-right">Tahun Pelajaran</td>
            <td class="sep">:</td>
            <td class="val-right">${escapeHtml(header.tahun_ajaran)}</td>
          </tr>
        </table>

        ${!titleAtTop ? titleHtml : ''}

        <div class="kktp-line">
          Kriteria Ketuntasan Tujuan Pembelajaran (KKTP) : <span class="bold kktp-val">${escapeHtml(kkm)}</span>
        </div>
      </div>
    `;
  };

  const renderFooterHtml = (leftText, rightText) => `
    <div class="page-footer">
      <span>${escapeHtml(leftText)}</span>
      <span class="bold">${escapeHtml(rightText)}</span>
    </div>
  `;

  // Blok tanda tangan 3 kolom sejajar:
  // Baris 1: Tanggal (kanan atas)
  // Baris 2: "Mengetahui," (kiri & tengah)
  // Baris 3: Orang Tua, | Kepala Sekolah | Wali Kelas (sejajar horizontal)
  // Baris 4: Ruang tanda tangan (tinggi identik)
  // Baris 5: Nama terang / garis tanda tangan (sejajar horizontal)
  const renderSignatureHtml = (tandaTangan, compact = false) => `
    <table class="ttd-table ${compact ? 'compact' : ''}">
      <tr>
        <td style="width: 33.33%;">&nbsp;</td>
        <td style="width: 33.33%;">&nbsp;</td>
        <td style="width: 33.33%;">${escapeHtml(tandaTangan.titimangsa)}</td>
      </tr>
      <tr>
        <td>Mengetahui,</td>
        <td>Mengetahui,</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td>Orang Tua,</td>
        <td>Kepala Sekolah</td>
        <td>Wali Kelas</td>
      </tr>
      <tr>
        <td class="ttd-gap-cell"></td>
        <td class="ttd-gap-cell"></td>
        <td class="ttd-gap-cell"></td>
      </tr>
      <tr>
        <td class="bold">( ........................................ )</td>
        <td class="bold underline">${escapeHtml(tandaTangan.kepala_sekolah)}</td>
        <td class="bold underline">${escapeHtml(tandaTangan.wali_kelas)}</td>
      </tr>
    </table>
  `;

  const studentPagesHtml = docs
    .map((doc, docIdx) => {
      const { tipe_ujian, header, body, tanda_tangan, footer } = doc;
      const isLastDoc = docIdx === docs.length - 1;
      const isPSTS = tipe_ujian === 'PSTS';
      const rankingDisplay = formatRankingDisplay(body.ranking);

      // Urutkan & rapikan nomor urut mapel 1..N agar selalu konsisten
      const orderedMapel = [...(body.nilai_mapel || [])]
        .sort((a, b) => {
          const noA = Number(a.no) || 999;
          const noB = Number(b.no) || 999;
          if (noA !== noB) return noA - noB;
          return getDefaultSubjectRank(a.mapel) - getDefaultSubjectRank(b.mapel);
        })
        .map((item, i) => ({ ...item, no: i + 1 }));

      // ======================================================================
      // VARIAN 1: FORMAT PSTS (TETAP 1 HALAMAN F4 SESUAI PDF REFERENSI)
      // ======================================================================
      if (isPSTS) {
        const logoUrl = resolveLogoUrl(header.logo_sekolah);
        const logoHtml = logoUrl
          ? `<img src="${escapeHtml(logoUrl)}" alt="Logo Sekolah" class="kop-logo" onerror="this.style.display='none'" />`
          : '';

        const mapelRowsHtml =
          orderedMapel.length === 0
            ? `<tr><td colspan="5" class="center italic muted">Belum ada jadwal ujian mata pelajaran pada kelas ini.</td></tr>`
            : orderedMapel
                .map(
                  (m) => `
                  <tr>
                    <td class="center">${m.no}</td>
                    <td class="left">${escapeHtml(m.mapel)}</td>
                    <td class="center">${escapeHtml(formatScoreDisplay(m.nilai_ujian))}</td>
                    <td class="center bold">${escapeHtml(formatScoreDisplay(m.nilai))}</td>
                    <td class="center">${escapeHtml(m.keterangan || '-')}</td>
                  </tr>
                `
                )
                .join('');

        const ekskulRowsHtml = (body.ekskul || [])
          .map(
            (ek, idx) => `
            <tr>
              <td class="center">${idx + 1}</td>
              <td class="left">${escapeHtml(ek.nama_ekskul)}</td>
              <td class="center bold">${escapeHtml(ek.predikat ?? '0')}</td>
              <td class="center">${escapeHtml(ek.keterangan || '')}</td>
            </tr>
          `
          )
          .join('');

        return `
          <div class="f4-sheet ${!isLastDoc ? 'page-break' : ''}">
            <div class="sheet-top">
              <!-- KOP YAYASAN ISLAM AL-HUSAENI -->
              <div class="kop-yayasan">
                ${logoHtml}
                <div class="kop-center">
                  <div class="kop-l1">YAYASAN ISLAM AL-HUSAENI LEBAKBIRU</div>
                  <div class="kop-l2">SEKOLAH MENENGAH PERTAMA (SMP) YAPI AL-HUSAENI</div>
                  <div class="kop-l3">IZIN KANWIL DEPARTEMEN P &amp; K PROP. JABAR SK. NO 099/102 KEP/E &apos;79</div>
                  <div class="kop-l4">NDS: 2002130035 &nbsp;&nbsp; NSS: 202020813058 &nbsp;&nbsp; NIS: 201830 &nbsp;&nbsp; NPSN: 20227798</div>
                  <div class="kop-l5">STATUS TERAKREDITASI &ldquo;A&rdquo;</div>
                  <div class="kop-l6">Alamat: Lebakbiru - Ciheulang - Kec. Ciparay - Kab. Bandung Kode Pos 40381</div>
                </div>
              </div>

              ${renderIdentityAndKktpHtml(header, body.kkm, { compact: true, titleAtTop: false })}

              <!-- TABEL NILAI PSTS -->
              <table class="grid-table psts-table">
                <thead>
                  <tr>
                    <th style="width: 34px;">No.</th>
                    <th>Mata Pelajaran</th>
                    <th style="width: 78px;">Nilai PSTS</th>
                    <th style="width: 78px;">Nilai Raport</th>
                    <th style="width: 96px;">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  ${mapelRowsHtml}
                </tbody>
              </table>

              <!-- TABEL EKSTRAKURIKULER -->
              <table class="grid-table psts-table">
                <thead>
                  <tr>
                    <th style="width: 34px;">No.</th>
                    <th style="width: 42%;">Kegiatan Ektrakurikuler</th>
                    <th style="width: 78px;">Predikat</th>
                    <th>Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  ${ekskulRowsHtml}
                </tbody>
              </table>

              <!-- ABSENSI + RANKING/RATA-RATA SEJAJAR CATATAN WALI KELAS -->
              <div class="psts-bottom-grid">
                <div class="psts-left-col">
                  <table class="grid-table compact-mb">
                    <thead>
                      <tr>
                        <th colspan="2">Absensi</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td class="left bold" style="width: 68%;">Sakit</td>
                        <td class="center">${escapeHtml(body.absensi?.sakit ?? 0)}</td>
                      </tr>
                      <tr>
                        <td class="left bold">Izin</td>
                        <td class="center">${escapeHtml(body.absensi?.izin ?? 0)}</td>
                      </tr>
                      <tr>
                        <td class="left bold">Tanpa Keterangan</td>
                        <td class="center">${escapeHtml(body.absensi?.alpa ?? 0)}</td>
                      </tr>
                    </tbody>
                  </table>

                  <div class="rank-avg-row">
                    <div class="box-card" style="width: 42%;">
                      <div class="box-head">Ranking</div>
                      <div class="box-val">${escapeHtml(rankingDisplay)}</div>
                    </div>
                    <div class="box-card" style="width: 58%;">
                      <div class="box-head">Rata-rata</div>
                      <div class="box-val">${escapeHtml(body.rata_rata)}</div>
                    </div>
                  </div>
                </div>

                <div class="psts-right-col">
                  <div class="box-card full-h">
                    <div class="box-head">Catatan Wali Kelas</div>
                    <div class="catatan-body">
                      ${escapeHtml(body.catatan_wali || 'Prestasi baik, perlu dipertahankan dan ditingkatkan lagi untuk kedepannya')}
                    </div>
                  </div>
                </div>
              </div>

              ${renderSignatureHtml(tanda_tangan, true)}
            </div>

            ${renderFooterHtml(footer.footnote, footer.kode_kanan)}
          </div>
        `;
      }

      // ======================================================================
      // VARIAN 2: PSAS, PSAT, & PSAJ (MAKSIMAL 2 HALAMAN F4)
      // Pembagian baris mapel proporsional agar Halaman 1 terisi penuh &
      // Halaman 2 tidak memotong blok tanda tangan di bagian bawah
      // ======================================================================
      const estimateRowHeightPx = (m, isCompact = false) => {
        const text = String(m.capaian_kompetensi || '-');
        const charsPerLine = isCompact ? 86 : 82;
        const lineHeightPx = isCompact ? 12.6 : 13.5;
        const verticalPadPx = isCompact ? 7 : 9;
        const lines = Math.max(2, Math.ceil(text.length / charsPerLine));
        return lines * lineHeightPx + verticalPadPx;
      };

      // Tinggi bersih kertas F4 (330.1mm = 1247.6px) dikurangi padding atas/bawah, header identitas, thead, dan footer
      const page1MapelCapacityPx = 945;
      const ekskulCount = Array.isArray(body.ekskul) ? body.ekskul.length : 6;
      const prestasiCount = Array.isArray(body.prestasi) && body.prestasi.length > 0 ? body.prestasi.length : 1;
      const bottomBlocksHeightPx =
        275 +
        ekskulCount * 19 +
        prestasiCount * 19 +
        (body.blok_keputusan?.tampil ? 22 : 0);

      let cumulativePx = 0;
      let splitIndex = orderedMapel.length;

      for (let i = 0; i < orderedMapel.length; i++) {
        const rowPx = estimateRowHeightPx(orderedMapel[i], false);
        if (cumulativePx + rowPx > page1MapelCapacityPx && i >= 1) {
          splitIndex = i;
          break;
        }
        cumulativePx += rowPx;
      }

      const fitsAllInSinglePage =
        splitIndex === orderedMapel.length &&
        cumulativePx + bottomBlocksHeightPx <= page1MapelCapacityPx;

      if (!fitsAllInSinglePage && splitIndex === orderedMapel.length && orderedMapel.length > 2) {
        splitIndex = Math.max(1, orderedMapel.length - 3);
      }

      const page1Mapel = orderedMapel.slice(0, splitIndex);
      const page2Mapel = orderedMapel.slice(splitIndex);

      const page2MapelHeightPx = page2Mapel.reduce((acc, m) => acc + estimateRowHeightPx(m, true), 0);
      const page2Compact = page2Mapel.length >= 5 || page2MapelHeightPx + bottomBlocksHeightPx > 960;

      const renderSemMapelRows = (items) =>
        items
          .map(
            (m) => `
            <tr>
              <td class="center bold-no">${m.no}</td>
              <td class="left mapel-name">${escapeHtml(m.mapel)}</td>
              <td class="center bold">${escapeHtml(formatScoreDisplay(m.nilai))}</td>
              <td class="justify desc-cell">${escapeHtml(m.capaian_kompetensi || '-')}</td>
            </tr>
          `
          )
          .join('');

      const ekskulSemRows = (body.ekskul || [])
        .map(
          (ek, idx) => `
          <tr>
            <td class="center">${idx + 1}</td>
            <td class="left">${escapeHtml(ek.nama_ekskul)}</td>
            <td class="center bold">${escapeHtml(ek.predikat || '-')}</td>
            <td class="center">${escapeHtml(ek.keterangan || '')}</td>
          </tr>
        `
        )
        .join('');

      const prestasiList = Array.isArray(body.prestasi) && body.prestasi.length > 0 ? body.prestasi : [];
      const prestasiRows =
        prestasiList.length > 0
          ? prestasiList
              .map(
                (p, idx) => `
                <tr>
                  <td class="center">${idx + 1}</td>
                  <td class="left">${escapeHtml(p.jenis_prestasi || '-')}</td>
                  <td class="left">${escapeHtml(p.keterangan || '-')}</td>
                </tr>
              `
              )
              .join('')
          : `
            <tr>
              <td class="center">1</td>
              <td class="center">-</td>
              <td class="center">-</td>
            </tr>
          `;

      const keputusanHtml =
        body.blok_keputusan && body.blok_keputusan.tampil
          ? `
            <div class="box-card full-h keputusan-box">
              <div>
                ${body.blok_keputusan.tipe === 'kelulusan' ? '<div class="bold" style="margin-bottom: 2px;">Keputusan</div>' : ''}
                <div>${escapeHtml(body.blok_keputusan.pesan)}</div>
                <div class="keputusan-opts">
                  <div class="${
                    body.blok_keputusan.status_db === 'Tidak Naik' ||
                    body.blok_keputusan.status_db === 'Tidak Tuntas'
                      ? 'strike muted'
                      : 'underline'
                  }">
                    ${escapeHtml(body.blok_keputusan.opsi_1)}
                  </div>
                  <div class="${
                    body.blok_keputusan.status_db === 'Naik' ||
                    body.blok_keputusan.status_db === 'Tuntas'
                      ? 'strike muted'
                      : 'underline'
                  }">
                    ${escapeHtml(body.blok_keputusan.opsi_2)}
                  </div>
                </div>
              </div>
              <div class="italic bold" style="font-size: 7.8pt; margin-top: 4px;">
                ${escapeHtml(body.blok_keputusan.footnote)}
              </div>
            </div>
          `
          : '';

      const bottomSectionsHtml = `
        <!-- TABEL EKSTRAKURIKULER -->
        <table class="grid-table sem-sub-table">
          <thead>
            <tr>
              <th style="width: 34px;">No.</th>
              <th style="width: 40%;">Kegiatan Ektrakurikuler</th>
              <th style="width: 78px;">Predikat</th>
              <th>Keterangan</th>
            </tr>
          </thead>
          <tbody>
            ${ekskulSemRows}
          </tbody>
        </table>

        <!-- TABEL PRESTASI -->
        <table class="grid-table sem-sub-table">
          <thead>
            <tr>
              <th style="width: 34px;">No.</th>
              <th style="width: 40%;">Jenis Prestasi</th>
              <th>Keterangan</th>
            </tr>
          </thead>
          <tbody>
            ${prestasiRows}
          </tbody>
        </table>

        <!-- BLOK ABSENSI + RANKING/RATA-RATA SEJAJAR KEPUTUSAN -->
        <div class="psts-bottom-grid">
          <div class="psts-left-col">
            <table class="grid-table compact-mb">
              <thead>
                <tr>
                  <th colspan="2">Absensi</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="left bold" style="width: 68%;">Sakit</td>
                  <td class="center">${escapeHtml(body.absensi?.sakit ?? 0)}</td>
                </tr>
                <tr>
                  <td class="left bold">Izin</td>
                  <td class="center">${escapeHtml(body.absensi?.izin ?? 0)}</td>
                </tr>
                <tr>
                  <td class="left bold">Tanpa Keterangan</td>
                  <td class="center">${escapeHtml(body.absensi?.alpa ?? 0)}</td>
                </tr>
              </tbody>
            </table>

            <div class="rank-avg-row">
              <div class="box-card" style="width: 42%;">
                <div class="box-head">Ranking</div>
                <div class="box-val">${escapeHtml(rankingDisplay)}</div>
              </div>
              <div class="box-card" style="width: 58%;">
                <div class="box-head">Rata-rata</div>
                <div class="box-val">${escapeHtml(body.rata_rata)}</div>
              </div>
            </div>
          </div>

          <div class="psts-right-col">
            ${keputusanHtml}
          </div>
        </div>

        <!-- CATATAN WALI KELAS -->
        <div class="box-card sem-sub-table">
          <div class="box-head">Catatan Wali Kelas</div>
          <div class="catatan-sem-body">
            ${escapeHtml(body.catatan_wali || 'Prestasi cukup, perlu ditingkatkan belajar, berdoa dan beribadah')}
          </div>
        </div>

        <!-- TANGGAPAN ORANG TUA / WALI -->
        <div class="box-card sem-sub-table">
          <div class="box-head">Tanggapan Orang Tua/Wali</div>
          <div class="ortu-gap"></div>
        </div>

        ${renderSignatureHtml(tanda_tangan, page2Compact)}
      `;

      // Jika seluruh tabel + penutup muat dalam 1 halaman (kasus mapel sangat sedikit)
      if (fitsAllInSinglePage) {
        return `
          <div class="f4-sheet ${!isLastDoc ? 'page-break' : ''}">
            <div class="sheet-top">
              ${renderIdentityAndKktpHtml(header, body.kkm, { compact: false, titleAtTop: true })}

              <table class="grid-table sem-mapel-table">
                <thead>
                  <tr>
                    <th style="width: 34px;">No.</th>
                    <th style="width: 26%;">Mata Pelajaran</th>
                    <th style="width: 52px;">Nilai</th>
                    <th>Capaian Kompetensi</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    page1Mapel.length === 0
                      ? `<tr><td colspan="4" class="center italic muted">Belum ada jadwal ujian mata pelajaran pada kelas ini.</td></tr>`
                      : renderSemMapelRows(page1Mapel)
                  }
                </tbody>
              </table>

              ${bottomSectionsHtml}
            </div>

            ${renderFooterHtml(footer.footnote, 'Halaman - 1')}
          </div>
        `;
      }

      // Standar 2 Halaman F4: Halaman 1 (Judul Atas + Identitas + KKTP + Mapel Awal)
      // + Halaman 2 (Judul Atas + Identitas + KKTP + Sisa Mapel + Penutup)
      return `
        <!-- ==================== HALAMAN 1 ==================== -->
        <div class="f4-sheet page-break">
          <div class="sheet-top">
            ${renderIdentityAndKktpHtml(header, body.kkm, { compact: false, titleAtTop: true })}

            <table class="grid-table sem-mapel-table">
              <thead>
                <tr>
                  <th style="width: 34px;">No.</th>
                  <th style="width: 26%;">Mata Pelajaran</th>
                  <th style="width: 52px;">Nilai</th>
                  <th>Capaian Kompetensi</th>
                </tr>
              </thead>
              <tbody>
                ${renderSemMapelRows(page1Mapel)}
              </tbody>
            </table>
          </div>

          ${renderFooterHtml(footer.footnote, 'Halaman - 1')}
        </div>

        <!-- ==================== HALAMAN 2 ==================== -->
        <div class="f4-sheet ${page2Compact ? 'p2-compact' : ''} ${!isLastDoc ? 'page-break' : ''}">
          <div class="sheet-top">
            ${renderIdentityAndKktpHtml(header, body.kkm, { compact: true, titleAtTop: true })}

            ${
              page2Mapel.length > 0
                ? `
                <table class="grid-table sem-mapel-table sem-sub-table">
                  <thead>
                    <tr>
                      <th style="width: 34px;">No.</th>
                      <th style="width: 26%;">Mata Pelajaran</th>
                      <th style="width: 52px;">Nilai</th>
                      <th>Capaian Kompetensi</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${renderSemMapelRows(page2Mapel)}
                  </tbody>
                </table>
              `
                : ''
            }

            ${bottomSectionsHtml}
          </div>

          ${renderFooterHtml(footer.footnote, 'Halaman - 2')}
        </div>
      `;
    })
    .join('');

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <title>Cetak_Raport_F4</title>
      <style>
        @page {
          size: 215.9mm 330.1mm;
          margin: 0mm;
        }
        * {
          box-sizing: border-box;
        }
        body {
          margin: 0;
          padding: 14px 0;
          background: #cbd5e1;
          font-family: Arial, Helvetica, sans-serif;
          color: #000000;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        @media print {
          body {
            background: #ffffff;
            padding: 0;
          }
          .f4-sheet {
            margin: 0 !important;
            box-shadow: none !important;
            border: none !important;
          }
          .page-break {
            page-break-after: always;
            break-after: page;
          }
        }
        .f4-sheet {
          width: 215.9mm;
          height: 330.1mm;
          max-height: 330.1mm;
          background: #ffffff;
          margin: 0 auto 18px auto;
          padding: 7.5mm 11mm 6.5mm 11mm;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          overflow: hidden;
        }
        .sheet-top {
          width: 100%;
        }

        /* KOP YAYASAN (KHUSUS PSTS) */
        .kop-yayasan {
          display: flex;
          align-items: center;
          gap: 10px;
          border-bottom: 3px double #000000;
          padding-bottom: 5px;
          margin-bottom: 6px;
        }
        .kop-logo {
          width: 62px;
          height: 62px;
          object-fit: contain;
          flex-shrink: 0;
        }
        .kop-center {
          flex: 1;
          text-align: center;
          line-height: 1.18;
        }
        .kop-l1 { font-size: 10.5pt; font-weight: 700; letter-spacing: 0.3px; }
        .kop-l2 { font-size: 12.2pt; font-weight: 900; }
        .kop-l3 { font-size: 7.4pt; }
        .kop-l4 { font-size: 7.5pt; font-weight: 700; }
        .kop-l5 { font-size: 8pt; font-weight: 700; }
        .kop-l6 { font-size: 7.4pt; }

        /* JUDUL + IDENTITAS SISWA + KKTP (BERULANG DI HALAMAN 1 & 2) */
        .identity-wrap {
          margin-bottom: 5px;
        }
        .exam-heading {
          text-align: center;
          font-weight: 700;
          text-transform: uppercase;
          font-size: 11.5pt;
          margin: 7px 0 6px 0;
          letter-spacing: 0.3px;
        }
        .exam-heading.at-top {
          margin: 0 0 7px 0;
        }
        .identity-wrap.compact .exam-heading {
          font-size: 10.5pt;
          margin: 4px 0 4px 0;
        }
        .identity-wrap.compact .exam-heading.at-top {
          margin: 0 0 5px 0;
        }

        .id-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 9.5pt;
          line-height: 1.22;
          margin-bottom: 5px;
        }
        .identity-wrap.compact .id-table {
          font-size: 9pt;
          line-height: 1.16;
          margin-bottom: 4px;
        }
        .id-table td {
          padding: 1px 0;
          vertical-align: top;
        }
        .lbl-left { width: 16%; }
        .sep { width: 2%; }
        .val-left { width: 42%; padding-right: 10px !important; }
        .lbl-right { width: 17%; }
        .val-right { width: 21%; }

        .kktp-line {
          font-size: 9.5pt;
          font-weight: 600;
          margin-bottom: 3px;
        }
        .identity-wrap.compact .kktp-line {
          font-size: 9pt;
          margin-bottom: 2px;
        }
        .kktp-val {
          margin-left: 14px;
        }

        /* TABEL UMUM */
        .grid-table {
          width: 100%;
          border-collapse: collapse;
        }
        .grid-table th,
        .grid-table td {
          border: 1px solid #000000;
        }
        .grid-table thead th {
          background-color: #e2e8f0;
          font-weight: 700;
          text-align: center;
          padding: 4px 5px;
        }

        /* TABEL PSTS */
        .psts-table {
          font-size: 8.8pt;
          margin-bottom: 7px;
        }
        .psts-table td {
          padding: 2.8px 5px;
        }

        /* TABEL MAPEL SEMESTER / JENJANG (PSAS / PSAT / PSAJ) */
        .sem-mapel-table {
          font-size: 9pt;
        }
        .sem-mapel-table th {
          padding: 4.5px 6px;
        }
        .sem-mapel-table td {
          padding: 4px 6px;
          vertical-align: middle;
        }
        .sem-mapel-table td.mapel-name {
          line-height: 1.22;
        }
        .sem-mapel-table td.desc-cell {
          font-size: 8.3pt;
          line-height: 1.22;
          vertical-align: top;
          text-align: justify;
        }
        .sem-sub-table {
          font-size: 8.5pt;
          margin-bottom: 6px;
        }
        .sem-sub-table th {
          padding: 3px 5px;
        }
        .sem-sub-table td {
          padding: 2.4px 5px;
        }

        /* PENYESUAIAN PADAT JIKA HALAMAN 2 MEMUAT >= 5 MAPEL */
        .p2-compact .sem-mapel-table th {
          padding: 3.5px 5px;
        }
        .p2-compact .sem-mapel-table td {
          padding: 2.8px 5px;
        }
        .p2-compact .sem-mapel-table td.desc-cell {
          font-size: 7.9pt;
          line-height: 1.15;
        }
        .p2-compact .sem-sub-table {
          font-size: 8.2pt;
          margin-bottom: 4.5px;
        }
        .p2-compact .sem-sub-table th {
          padding: 2.5px 5px;
        }
        .p2-compact .sem-sub-table td {
          padding: 1.9px 5px;
        }

        /* BLOK BAWAH (ABSENSI, RANKING, RATA-RATA, CATATAN / KEPUTUSAN) */
        .psts-bottom-grid {
          display: flex;
          gap: 10px;
          margin-bottom: 6px;
          font-size: 8.5pt;
        }
        .p2-compact .psts-bottom-grid {
          margin-bottom: 4.5px;
          font-size: 8.2pt;
        }
        .psts-left-col {
          width: 41%;
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .psts-right-col {
          width: 59%;
        }
        .compact-mb {
          margin-bottom: 0;
        }
        .compact-mb th {
          padding: 2.2px 5px;
        }
        .compact-mb td {
          padding: 2px 6px;
        }
        .rank-avg-row {
          display: flex;
          gap: 8px;
        }
        .box-card {
          border: 1px solid #000000;
          display: flex;
          flex-direction: column;
        }
        .box-card.full-h {
          height: 100%;
        }
        .box-head {
          background-color: #e2e8f0;
          border-bottom: 1px solid #000000;
          text-align: center;
          font-weight: 700;
          padding: 2.2px 5px;
        }
        .box-val {
          text-align: center;
          font-weight: 700;
          font-size: 10.2pt;
          padding: 4px 4px;
        }
        .p2-compact .box-val {
          font-size: 9.8pt;
          padding: 3px 4px;
        }
        .catatan-body {
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
          font-style: italic;
          padding: 6px 8px;
          line-height: 1.24;
        }
        .catatan-sem-body {
          text-align: center;
          font-style: italic;
          padding: 5px 8px;
          min-height: 26px;
          line-height: 1.22;
        }
        .p2-compact .catatan-sem-body {
          padding: 4px 8px;
          min-height: 22px;
        }
        .ortu-gap {
          height: 28px;
        }
        .p2-compact .ortu-gap {
          height: 22px;
        }
        .keputusan-box {
          padding: 5px 8px;
          justify-content: space-between;
          line-height: 1.22;
        }
        .keputusan-opts {
          margin-top: 4px;
          font-weight: 700;
          font-size: 8.8pt;
          line-height: 1.3;
        }

        /* TANDA TANGAN 3 KOLOM SEJAJAR PRESISI */
        .ttd-table {
          width: 100%;
          border-collapse: collapse;
          text-align: center;
          font-size: 8.8pt;
          margin-top: 4px;
          line-height: 1.2;
        }
        .ttd-table td {
          padding: 0 4px;
          vertical-align: top;
        }
        .ttd-gap-cell {
          height: 38px;
        }
        .ttd-table.compact .ttd-gap-cell {
          height: 30px;
        }

        /* FOOTER UJUNG BAWAH TIAP HALAMAN */
        .page-footer {
          border-top: 1px solid #000000;
          padding-top: 3px;
          margin-top: 4px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 8pt;
          flex-shrink: 0;
        }

        /* UTILITY */
        .center { text-align: center; }
        .left { text-align: left; }
        .justify { text-align: justify; }
        .bold { font-weight: 700; }
        .bold-no { font-weight: 600; }
        .italic { font-style: italic; }
        .underline { text-decoration: underline; }
        .strike { text-decoration: line-through; }
        .muted { color: #64748b; }
      </style>
    </head>
    <body>
      ${studentPagesHtml}
    </body>
    </html>
  `;
};

const CetakRaport = () => {
  const [academicYearId, setAcademicYearId] = useState(localStorage.getItem('activeYearId') || '');
  const [academicYearText, setAcademicYearText] = useState(localStorage.getItem('activeYearText') || 'Memuat...');

  // Jenis Ujian Aktif (disinkronkan dengan Pengaturan -> Jenis Ujian)
  const [tipeUjian, setTipeUjian] = useState('PSAS'); // PSTS | PSAS | PSAT | PSAJ
  const [rawTipeUjian, setRawTipeUjian] = useState('PSAS');
  const [namaUjianAktif, setNamaUjianAktif] = useState('Memuat...');

  // Tab Aktif: 'cetak' | 'mapel'
  const [activeTab, setActiveTab] = useState('cetak');

  const [myClasses, setMyClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');

  // Tanggal Pembagian (otomatis terisi dari Pengaturan -> Jadwal Raport, tetap bisa diedit)
  const [tanggalPembagian, setTanggalPembagian] = useState('');
  const [scheduledDateInfo, setScheduledDateInfo] = useState('');

  // Status kelengkapan nilai kelas
  const [kelengkapanData, setKelengkapanData] = useState([]);
  const [sekelasSiap, setSekelasSiap] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(false);

  // State Modal Preview PDF & Print Raport (seperti pada LegerNilai)
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [raportPages, setRaportPages] = useState([]);
  const [loadingPrint, setLoadingPrint] = useState(false);
  const [previewModeLabel, setPreviewModeLabel] = useState('');
  const printIframeRef = useRef(null);

  // State Pengaturan Urutan & Nama Alias Mapel
  const [mapelList, setMapelList] = useState([]);
  const [filterTingkatMapel, setFilterTingkatMapel] = useState('ALL');
  const [loadingMapel, setLoadingMapel] = useState(false);
  const [savingMapel, setSavingMapel] = useState(false);

  // 1. Ambil Tahun Ajaran Aktif & Jenis Ujian Aktif dari Pengaturan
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

          const detectedLabel = d.tipe_ujian || d.kode_ujian || 'PSAS';
          const normalized = normalizeBaseExamType(detectedLabel);

          setTipeUjian(normalized);
          setRawTipeUjian(detectedLabel);
          setNamaUjianAktif(detectedLabel);
        }
      } catch (err) {
        console.error('Error mengambil pengaturan aktif:', err);
      }
    };
    fetchActiveSettings();
  }, []);

  // 2. Ambil daftar kelas binaan & jadwal pembagian raport dari Pengaturan
  useEffect(() => {
    if (!academicYearId) return;

    const fetchClassesAndDates = async () => {
      try {
        const [resCls, resDates] = await Promise.all([
          api.get('/api/homeroom/my-classes', { params: { academic_year_id: academicYearId } }),
          api.get('/api/settings/raport-dates')
        ]);

        if (resCls.data.success) {
          const list = resCls.data.classes || [];
          setMyClasses(list);
          if (list.length > 0 && !list.some(c => String(c.id) === String(selectedClassId))) {
            setSelectedClassId(String(list[0].id));
          }
        }

        if (resDates.data?.success) {
          const rows = resDates.data.data || [];
          const exactMatch = rows.find(
            r =>
              String(r.academic_year_id) === String(academicYearId) &&
              String(r.tipe_ujian || '').trim().toUpperCase() === String(rawTipeUjian || '').trim().toUpperCase()
          );
          const categoryMatch = rows.find(
            r =>
              String(r.academic_year_id) === String(academicYearId) &&
              normalizeBaseExamType(r.tipe_ujian) === tipeUjian
          );
          const match = exactMatch || categoryMatch;

          if (match && match.tanggal_pembagian) {
            const iso = new Date(match.tanggal_pembagian).toISOString().split('T')[0];
            setTanggalPembagian(iso);
            const tglText = new Date(match.tanggal_pembagian).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'long',
              year: 'numeric'
            });
            setScheduledDateInfo(`Sesuai Jadwal Pengaturan: ${tglText}`);
          } else {
            setTanggalPembagian('');
            setScheduledDateInfo('Belum diatur di menu Pengaturan → Jadwal Raport');
          }
        }
      } catch (err) {
        console.error('Error memuat kelas/jadwal CetakRaport:', err);
      }
    };

    fetchClassesAndDates();
  }, [academicYearId, tipeUjian, rawTipeUjian]);

  // 3. Cek kelengkapan nilai siswa saat kelas / tipe ujian berubah
  useEffect(() => {
    if (academicYearId && selectedClassId) {
      fetchKelengkapan();
      setRaportPages([]);
      setPreviewModeLabel('');
    }
  }, [academicYearId, selectedClassId, tipeUjian, rawTipeUjian]);

  // 4. Muat daftar mapel saat membuka tab pengaturan mapel
  useEffect(() => {
    if (activeTab === 'mapel') {
      fetchMapelSettings();
    }
  }, [activeTab]);

  const fetchKelengkapan = async () => {
    setLoadingStatus(true);
    try {
      const res = await api.get('/api/raport/kelengkapan', {
        params: {
          class_id: selectedClassId,
          academic_year_id: academicYearId,
          tipe_ujian: rawTipeUjian || tipeUjian
        }
      });
      if (res.data.success) {
        setKelengkapanData(res.data.data || []);
        setSekelasSiap(Boolean(res.data.sekelas_siap_cetak));
      }
    } catch {
      notifyError('Gagal memeriksa kelengkapan nilai kelas.');
    } finally {
      setLoadingStatus(false);
    }
  };

  const fetchMapelSettings = async () => {
    setLoadingMapel(true);
    try {
      const res = await api.get('/api/raport/mapel-settings');
      if (res.data.success) {
        const sorted = [...(res.data.data || [])].sort((a, b) => {
          const uA = Number(a.urutan_raport) || 999;
          const uB = Number(b.urutan_raport) || 999;
          if (uA !== uB) return uA - uB;
          const defA = getDefaultSubjectRank(a.nama_mapel);
          const defB = getDefaultSubjectRank(b.nama_mapel);
          if (defA !== defB) return defA - defB;
          return Number(a.id) - Number(b.id);
        });

        setMapelList(
          sorted.map((m, idx) => ({
            ...m,
            urutan_raport: m.urutan_raport === 999 ? idx + 1 : m.urutan_raport,
            nama_alias: m.nama_alias || ''
          }))
        );
      }
    } catch {
      notifyError('Gagal memuat pengaturan urutan & alias mapel.');
    } finally {
      setLoadingMapel(false);
    }
  };

  // Format tanggal pembagian untuk dikirim ke backend
  const getFormattedCustomDate = () => {
    if (!tanggalPembagian) return '';
    const d = new Date(tanggalPembagian);
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  };

  const currentClassObj = useMemo(
    () => myClasses.find(c => String(c.id) === String(selectedClassId)),
    [myClasses, selectedClassId]
  );

  // Buka Modal Preview PDF untuk 1 Siswa
  const handlePreviewSingle = async (siswa) => {
    setLoadingPrint(true);
    setRaportPages([]);
    setPreviewModeLabel(`Raport Satuan: ${siswa.nama_siswa} (${currentClassObj?.nama_kelas || ''})`);
    setIsPrintModalOpen(true);

    try {
      const res = await api.get('/api/raport/cetak', {
        params: {
          siswa_id: siswa.siswa_id,
          class_id: selectedClassId,
          academic_year_id: academicYearId,
          tipe_ujian: rawTipeUjian || tipeUjian,
          tanggal_pembagian: getFormattedCustomDate() || undefined
        }
      });
      if (res.data.success) {
        setRaportPages([res.data.data]);
      } else {
        notifyError(res.data.message || 'Gagal memuat data raport.');
        setIsPrintModalOpen(false);
      }
    } catch (err) {
      notifyError('Gagal memuat raport: ' + (err.response?.data?.message || err.message));
      setIsPrintModalOpen(false);
    } finally {
      setLoadingPrint(false);
    }
  };

  // Buka Modal Preview PDF untuk Seluruh Siswa Sekelas (Batch)
  const handlePreviewBatchClass = async () => {
    if (kelengkapanData.length === 0) return notifyWarning('Tidak ada siswa di kelas ini.');
    setLoadingPrint(true);
    setRaportPages([]);
    setPreviewModeLabel(`Raport Sekelas: ${currentClassObj?.nama_kelas || ''} (${kelengkapanData.length} Siswa)`);
    setIsPrintModalOpen(true);

    try {
      const customDate = getFormattedCustomDate() || undefined;
      const requests = kelengkapanData.map(s =>
        api.get('/api/raport/cetak', {
          params: {
            siswa_id: s.siswa_id,
            class_id: selectedClassId,
            academic_year_id: academicYearId,
            tipe_ujian: rawTipeUjian || tipeUjian,
            tanggal_pembagian: customDate
          }
        })
      );

      const results = await Promise.all(requests);
      const allPages = results.filter(r => r.data.success).map(r => r.data.data);

      setRaportPages(allPages);
      notifySuccess(`Berhasil memuat ${allPages.length} dokumen raport siap cetak (F4)!`);
    } catch (err) {
      notifyError('Gagal memuat raport sekelas: ' + (err.response?.data?.message || err.message));
      setIsPrintModalOpen(false);
    } finally {
      setLoadingPrint(false);
    }
  };

  // Dokumen HTML siap cetak di dalam iframe Preview PDF
  const raportHtmlDocument = useMemo(() => buildRaportHtmlDocument(raportPages), [raportPages]);

  const handleTriggerBrowserPrint = () => {
    const iframe = printIframeRef.current;
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  };

  // Helper Tab Urutan & Alias Mapel
  const filteredMapelList = useMemo(() => {
    if (filterTingkatMapel === 'ALL') return mapelList;
    const regex = new RegExp(`Kelas\\s+${filterTingkatMapel}$`, 'i');
    return mapelList.filter(m => regex.test(m.nama_mapel));
  }, [mapelList, filterTingkatMapel]);

  const handleMapelFieldChange = (id, field, value) => {
    setMapelList(prev =>
      prev.map(m => (m.id === id ? { ...m, [field]: value } : m))
    );
  };

  const handleMoveMapelOrder = (id, delta) => {
    setMapelList(prev =>
      prev.map(m =>
        m.id === id
          ? { ...m, urutan_raport: Math.max(1, Number(m.urutan_raport || 1) + delta) }
          : m
      )
    );
  };

  const handleApplyCurriculumOrder = () => {
    setMapelList(prev =>
      prev.map(m => ({
        ...m,
        urutan_raport: getDefaultSubjectRank(m.nama_mapel)
      }))
    );
    notifySuccess('Urutan baku kurikulum (1. PAI s/d 13. Bahasa Arab) diterapkan. Klik Simpan untuk menyimpan ke database.');
  };

  const handleAutoCleanAlias = () => {
    setMapelList(prev =>
      prev.map(m => {
        if (m.nama_alias && m.nama_alias.trim() !== '') return m;
        const cleaned = m.nama_mapel.replace(/\s+Kelas\s+[789]$/i, '').trim();
        return { ...m, nama_alias: cleaned };
      })
    );
    notifySuccess('Nama alias otomatis dibersihkan dari akhiran "Kelas 7/8/9". Klik Simpan untuk menerapkan.');
  };

  const handleSaveMapelSettings = async () => {
    setSavingMapel(true);
    try {
      const payload = mapelList.map(m => ({
        id: m.id,
        urutan_raport: m.urutan_raport,
        nama_alias: m.nama_alias
      }));
      const res = await api.put('/api/raport/mapel-settings', { items: payload });
      if (res.data.success) {
        notifySuccess(res.data.message || 'Urutan & nama alias mapel berhasil disimpan!');
        fetchMapelSettings();
      }
    } catch (err) {
      notifyError('Gagal menyimpan pengaturan mapel: ' + (err.response?.data?.message || err.message));
    } finally {
      setSavingMapel(false);
    }
  };

  const readyCount = useMemo(
    () => kelengkapanData.filter(s => s.status === 'Lengkap').length,
    [kelengkapanData]
  );

  return (
    <div className="p-4 sm:p-6 bg-slate-50 min-h-screen font-sans text-slate-800 space-y-6 pb-20">
      {/* HEADER & KARTU STATUS AKTIF */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Cetak Raport Siswa</h1>
          <p className="text-sm text-slate-500">
            Pratinjau PDF, pengaturan urutan &amp; alias mata pelajaran, serta cetak raport resmi ukuran F4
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

          {/* Kartu Jenis Ujian Aktif */}
          <div className="flex items-center gap-3 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm shrink-0">
            <div className="bg-emerald-100 p-2 rounded-lg text-emerald-700">
              <ClipboardCheck size={20} />
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                JENIS UJIAN AKTIF
              </span>
              <span className="text-sm font-bold text-emerald-800">
                {tipeUjian}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* NAVIGASI TAB UTAMA */}
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('cetak')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeTab === 'cetak'
              ? 'bg-indigo-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Printer size={15} /> Pratinjau &amp; Cetak Raport (F4)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('mapel')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeTab === 'mapel'
              ? 'bg-indigo-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ListOrdered size={15} /> Urutan &amp; Nama Alias Mapel
        </button>
      </div>

      {/* =====================================================================
          TAB 2: PENGATURAN URUTAN & NAMA ALIAS MAPEL RAPORT
      ====================================================================== */}
      {activeTab === 'mapel' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Pengaturan Urutan Baku &amp; Nama Alias Mata Pelajaran</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Atur nomor urut cetak pada raport (1, 2, 3...) dan ubah nama tampilan raport tanpa mengubah nama mapel di sistem CBT.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterTingkatMapel}
                onChange={(e) => setFilterTingkatMapel(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 outline-none"
              >
                <option value="ALL">Semua Tingkat Mapel</option>
                <option value="7">Mapel Kelas 7</option>
                <option value="8">Mapel Kelas 8</option>
                <option value="9">Mapel Kelas 9</option>
              </select>

              <button
                type="button"
                onClick={handleApplyCurriculumOrder}
                className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
              >
                <ListOrdered size={14} /> Urutan Baku (1–13)
              </button>

              <button
                type="button"
                onClick={handleAutoCleanAlias}
                className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Sparkles size={14} /> Hapus &ldquo;Kelas 7/8/9&rdquo;
              </button>

              <button
                type="button"
                disabled={savingMapel}
                onClick={handleSaveMapelSettings}
                className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
              >
                <Save size={14} /> {savingMapel ? 'Menyimpan...' : 'Simpan Pengaturan Mapel'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                  <th className="p-3.5 w-32 text-center whitespace-nowrap">Urutan Cetak</th>
                  <th className="p-3.5 whitespace-nowrap">Nama Mapel di Sistem CBT</th>
                  <th className="p-3.5 whitespace-nowrap">Nama Alias Tampil di Raport</th>
                  <th className="p-3.5 w-28 text-center whitespace-nowrap">Geser</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingMapel ? (
                  <tr>
                    <td colSpan="4" className="p-8 text-center text-slate-400">Memuat daftar mata pelajaran...</td>
                  </tr>
                ) : filteredMapelList.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="p-8 text-center text-slate-400">Tidak ada mata pelajaran pada filter ini.</td>
                  </tr>
                ) : (
                  filteredMapelList.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 transition">
                      <td className="p-3 text-center whitespace-nowrap">
                        <input
                          type="number"
                          min="1"
                          max="99"
                          value={m.urutan_raport}
                          onChange={(e) => handleMapelFieldChange(m.id, 'urutan_raport', e.target.value)}
                          className="w-16 text-center font-bold px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-indigo-500 outline-none"
                        />
                      </td>
                      <td className="p-3 font-medium text-slate-600 whitespace-nowrap">{m.nama_mapel}</td>
                      <td className="p-3">
                        <input
                          type="text"
                          placeholder={m.nama_mapel.replace(/\s+Kelas\s+[789]$/i, '')}
                          value={m.nama_alias}
                          onChange={(e) => handleMapelFieldChange(m.id, 'nama_alias', e.target.value)}
                          className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-semibold text-slate-800 focus:bg-white focus:border-indigo-500 outline-none"
                        />
                      </td>
                      <td className="p-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveMapelOrder(m.id, -1)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                            title="Naikkan Urutan"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveMapelOrder(m.id, 1)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                            title="Turunkan Urutan"
                          >
                            <ArrowDown size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 1: PRATINJAU PDF & CETAK RAPORT F4
      ====================================================================== */}
      {activeTab === 'cetak' && (
        <>
          {/* PANEL KONTROL & PILIH KELAS */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            {myClasses.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm flex items-start gap-3">
                <AlertTriangle className="shrink-0 mt-0.5 text-amber-600" size={18} />
                <div>
                  <p className="font-bold">Akses Cetak Raport Terbatas</p>
                  <p className="text-xs mt-1">Hanya Wali Kelas dan Admin yang dapat mencetak raport kelas.</p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                <div className="md:col-span-4">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 flex items-center gap-1.5">
                    <School size={14} className="text-indigo-600" /> Kelas / Rombel Binaan
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-indigo-500"
                  >
                    {myClasses.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.nama_kelas} ({c.total_siswa ?? 0} Siswa)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 flex items-center gap-1.5">
                    <Calendar size={14} className="text-indigo-600" /> Titimangsa / Tanggal Pembagian
                  </label>
                  <input
                    type="date"
                    value={tanggalPembagian}
                    onChange={(e) => setTanggalPembagian(e.target.value)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm outline-none focus:bg-white focus:border-indigo-500"
                  />
                  {scheduledDateInfo && (
                    <p className="text-[10px] text-slate-400 mt-1">{scheduledDateInfo}</p>
                  )}
                </div>

                <div className="md:col-span-4 flex flex-wrap gap-2 justify-end">
                  <button
                    type="button"
                    onClick={fetchKelengkapan}
                    disabled={loadingStatus}
                    className="px-3.5 py-2.5 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                    title="Muat Ulang Status Kelengkapan"
                  >
                    <RefreshCw size={14} className={loadingStatus ? 'animate-spin' : ''} /> Muat Ulang
                  </button>

                  <button
                    type="button"
                    disabled={loadingPrint || kelengkapanData.length === 0}
                    onClick={handlePreviewBatchClass}
                    className="px-4 py-2.5 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                  >
                    <Layers size={15} />
                    {loadingPrint ? 'Memuat...' : `Print / Preview PDF Sekelas (${kelengkapanData.length})`}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* DAFTAR SISWA & KELENGKAPAN NILAI FULL-WIDTH */}
          {selectedClassId && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700">
                    <Users size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Daftar Siswa Kelas {currentClassObj?.nama_kelas || ''} ({kelengkapanData.length} Siswa)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Format Dokumen: <strong>{namaUjianAktif}</strong> —{' '}
                      {tipeUjian === 'PSTS'
                        ? '1 Halaman F4 (Dengan Kop Yayasan)'
                        : 'Maksimal 2 Halaman F4 (Judul, Identitas & KKTP berulang tiap halaman)'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold ${
                      sekelasSiap
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {sekelasSiap ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                    {readyCount}/{kelengkapanData.length} Siswa Nilai Lengkap
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                      <th className="p-3.5 w-14 text-center">No</th>
                      <th className="p-3.5 w-32">NIS</th>
                      <th className="p-3.5">Nama Siswa</th>
                      <th className="p-3.5 w-44 text-center">Kelengkapan Mapel</th>
                      <th className="p-3.5 w-40 text-center">Status</th>
                      <th className="p-3.5 w-48 text-center">Aksi Cetak / PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingStatus ? (
                      <tr>
                        <td colSpan="6" className="p-10 text-center text-slate-400">
                          Memeriksa kelengkapan nilai siswa...
                        </td>
                      </tr>
                    ) : kelengkapanData.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="p-10 text-center text-slate-400">
                          Tidak ada data siswa aktif pada kelas ini.
                        </td>
                      </tr>
                    ) : (
                      kelengkapanData.map((s, idx) => (
                        <tr key={s.siswa_id} className="hover:bg-slate-50/80 transition">
                          <td className="p-3.5 text-center font-semibold text-slate-500">{idx + 1}</td>
                          <td className="p-3.5 font-mono text-slate-600">{s.nis || '-'}</td>
                          <td className="p-3.5 font-bold text-slate-800">{s.nama_siswa}</td>
                          <td className="p-3.5 text-center">
                            <span className="font-bold text-slate-700">
                              {s.mapel_terisi} / {s.total_mapel} Mapel
                            </span>
                            <span className="ml-1.5 text-[11px] text-slate-400">
                              ({s.persentase_selesai}%)
                            </span>
                          </td>
                          <td className="p-3.5 text-center">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                s.status === 'Lengkap'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {s.status === 'Lengkap' ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                              {s.status}
                            </span>
                          </td>
                          <td className="p-3.5 text-center">
                            <button
                              type="button"
                              disabled={loadingPrint}
                              onClick={() => handlePreviewSingle(s)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-900 text-indigo-800 hover:text-white border border-indigo-200 hover:border-indigo-900 rounded-xl text-xs font-bold transition"
                            >
                              <Eye size={13} /> Preview / PDF
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* =========================================================
          MODAL PREVIEW PDF & PRINT RAPORT F4 (PER SISWA / SEKELAS)
      ========================================================= */}
      {isPrintModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-5">
          <div className="bg-white w-full max-w-6xl h-[93vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in duration-200">
            {/* Header Modal */}
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-100 text-indigo-800">
                  <FileText size={20} />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <span>Pratinjau Cetak / PDF Raport Siswa (F4)</span>
                    {previewModeLabel && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-xs font-bold">
                        {previewModeLabel}
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Ukuran Kertas F4 (21,59 × 33,01 cm) • Periode <strong>{namaUjianAktif}</strong> ({tipeUjian === 'PSTS' ? '1 Halaman / Siswa' : 'Maks. 2 Halaman / Siswa'})
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
                <button
                  type="button"
                  disabled={loadingPrint || raportPages.length === 0}
                  onClick={handleTriggerBrowserPrint}
                  className="px-4 py-2 bg-indigo-900 hover:bg-indigo-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                >
                  <Printer size={15} /> Print / Simpan PDF ({raportPages.length} Siswa)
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

            {/* Area Pratinjau Dokumen PDF */}
            <div className="flex-1 bg-slate-300/80 p-3 sm:p-5 overflow-hidden flex items-center justify-center">
              {loadingPrint ? (
                <div className="text-center space-y-2.5 bg-white px-8 py-6 rounded-2xl shadow-sm border border-slate-200">
                  <RefreshCw size={28} className="animate-spin text-indigo-700 mx-auto" />
                  <p className="text-sm font-bold text-slate-800">Menyusun dokumen PDF Raport F4...</p>
                  <p className="text-xs text-slate-500">Mohon tunggu sebentar, sedang memformat halaman.</p>
                </div>
              ) : raportPages.length === 0 ? (
                <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center max-w-md space-y-2">
                  <FileCheck2 size={32} className="text-amber-500 mx-auto" />
                  <h3 className="text-base font-bold text-slate-800">Dokumen Tidak Tersedia</h3>
                  <p className="text-xs text-slate-500">
                    Gagal memuat data raport untuk pratinjau cetak.
                  </p>
                </div>
              ) : (
                <iframe
                  ref={printIframeRef}
                  title="Preview Raport PDF F4"
                  srcDoc={raportHtmlDocument}
                  className="w-full h-full bg-slate-300 rounded-xl shadow-inner border border-slate-400/60"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CetakRaport;