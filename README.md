# PPDB Pondok Pesantren An-Nur Tebing Suluh

Aplikasi pendaftaran santri dan siswa baru (SMP, MA, SMK TKJ/TKR) untuk tahun ajaran
2026/2027. Bagian ini adalah **frontend**: situs statis yang dipasang di GitHub Pages.

Backend-nya terpisah, berupa Google Apps Script yang bertugas sebagai REST API JSON.

## Struktur berkas

```
.
├── index.html          seluruh halaman aplikasi (SPA, satu berkas)
├── css/style.css       sistem desain: warna, tipografi, tata letak, mode gelap
└── js/
    ├── config.js       alamat API — WAJIB diisi sebelum dipasang
    └── app.js          navigasi, formulir, panel panitia, dan pemanggilan API
```

## Sebelum dipasang

Buka `js/config.js`, isi `GAS_URL` dengan URL Web App Apps Script Anda yang
berakhiran `/exec`. Tanpa itu, situs tetap terbuka tetapi tidak memuat data.

Langkah lengkapnya ada di `PANDUAN-INSTALASI.md`.

## Halaman yang tersedia

**Publik** — beranda beserta kuota real-time, alur pendaftaran, formulir enam langkah
dengan unggah berkas, cek status pendaftaran, dan unduh bukti pendaftaran PDF.

**Panitia dan Admin** — dashboard statistik, data pendaftar dengan filter dan
perubahan status massal, verifikasi berkas, rekap CSV, pengaturan formulir, serta
manajemen akun dan log aktivitas.

## Catatan teknis

- Tanpa kerangka kerja dan tanpa proses build: cukup salin berkasnya.
- Navigasi antar halaman terjadi di sisi klien, tanpa memuat ulang halaman.
- Permintaan ke API memakai `Content-Type: text/plain` secara sengaja, agar peramban
  tidak mengirim preflight `OPTIONS` yang tidak dilayani Apps Script.
- `getBootstrap` dipanggil lewat GET; seluruh aksi lain lewat POST, supaya token sesi
  dan NIK tidak pernah tercatat di URL.
- Draf formulir tersimpan di perangkat pendaftar; berkas unggahan tidak ikut tersimpan.

## Memperbarui situs

```bash
git add .
git commit -m "Keterangan singkat perubahan"
git push
```
