# Panduan Instalasi — PPDB An-Nur (Backend GAS + Frontend GitHub Pages)

Aplikasi ini sekarang terdiri dari dua bagian yang dipasang terpisah:

| Bagian | Isi | Dipasang di |
|---|---|---|
| **Backend** | `Kode.gs`, `MigrasiDataLama.gs`, `appsscript.json` | Google Apps Script (jadi REST API JSON) |
| **Frontend** | `index.html`, `css/`, `js/`, `icons/`, `manifest.json`, `sw.js` | GitHub Pages (situs statis) |

Urutannya **wajib backend dulu**, karena frontend memerlukan URL `/exec` yang baru didapat setelah backend dipasang.

---

## Yang baru di versi 3.0.2 — daftar wilayah pindah ke database PPDB

Daftar wilayah tidak lagi dibaca dari berkas `REF_Wilayah` di Google Drive,
melainkan dari tab-tab di dalam **spreadsheet database PPDB sendiri**.

Mencari berkas lain di Drive punya banyak cara untuk gagal, dan semuanya
sunyi: berkas dipindah, namanya berubah, ada dua yang bernama sama, akun
yang menjalankan tidak punya akses baca, atau ID-nya terisi salah.
Spreadsheet database PPDB sudah pasti terbuka — seluruh aplikasi ini tidak
akan jalan tanpanya.

Di proyek Apps Script PPDB:

1. **Hapus `WilayahBukuInduk.gs` dan `CekWilayahBukuInduk.gs`.** Berkas lama
   dan `WilayahPPDB.gs` sama-sama mendefinisikan `daftarWilayah()`; bila
   keduanya ada, Apps Script memakai salah satunya tanpa memberi tahu.
2. Tempel **`WilayahPPDB.gs`**, jalankan **`setupWilayah()`** sekali.
3. Isi tab kabupaten/kecamatan/desa — lewat "Salin ke" dari `REF_Wilayah`,
   atau `imporWilayah('ID_SUMBER')`.
4. Jalankan **`ujiWilayah()`**, lalu deploy versi baru.

Langkah lengkapnya ada di `BACA-DULU.md` pada paket lengkap.

---

## Yang baru di versi 3.0 — konsep aplikasi ponsel

Tampilan diubah menjadi aplikasi ponsel, bukan situs yang dikecilkan.

- **Tab bar di bawah layar** berisi lima tujuan: Beranda, Alur, Daftar, Status,
  Panitia. Menu tarik-turun di pojok kanan atas dihapus; semua tujuan kini
  terlihat sekaligus dan dapat dijangkau satu ketukan dengan ibu jari.
- **App bar ringkas** di atas: merek pada beranda, judul layar pada layar
  lainnya. Di layar formulir app bar ini disembunyikan karena formulir sudah
  punya kepala layar sendiri (tombol kembali, langkah ke-n, tombol simpan).
- **Bingkai selebar ponsel** juga di laptop. Dibuka di layar lebar, aplikasi
  tetap selebar ponsel dan terpusat, sehingga tangkapan layar pada panduan
  untuk wali santri cocok di perangkat mana pun.
- **Ikon di seluruh layar**: tab bar, judul tiap langkah formulir, label
  alamat dan WhatsApp, lencana status, pesan toast, serta menu panitia.
- **Lencana status memakai ikon**, bukan warna saja. Menunggu, Diterima,
  Ditolak, dan Daftar Ulang kini terbedakan tanpa perlu membedakan warna.

### Ikon tidak lagi diunduh dari internet

Sebelumnya ikon berasal dari CDN (`cdn.jsdelivr.net`). Akibatnya, saat
aplikasi dibuka tanpa sinyal — padahal itu justru janji utama PWA ini —
seluruh ikon hilang dan tombol menjadi kotak kosong. Sejak versi 3.0 ikon
digambar sendiri sebagai sprite SVG di dalam `index.html`, jadi selalu ikut
terpasang. Tidak ada langkah tambahan untuk Anda; cukup push seperti biasa.

### Satu perbaikan yang perlu Anda tahu

Bar **"Tidak ada koneksi"** dan **"Versi baru tersedia"** sebelumnya selalu
tampil di puncak halaman, meskipun koneksi baik-baik saja dan tidak ada versi
baru. Penyebabnya aturan CSS yang mengalahkan atribut `hidden`. Sudah
diperbaiki; kedua bar kini hanya muncul saat kondisinya benar-benar terjadi.

**Pembaruan ini hanya menyentuh frontend.** Apps Script tidak perlu di-deploy
ulang untuk perubahan ini. Jalankan `git add .` → `git commit` → `git push`.

---

## Yang baru di versi 2.3 — alamat berjenjang

Isian alamat tidak lagi satu kotak teks. Sekarang: jalan/dusun, RT, RW,
lalu **provinsi → kabupaten/kota → kecamatan → desa/kelurahan**, semuanya
dipilih dari daftar resmi secara berjenjang.

Dropdown desa punya pilihan terakhir **"Tidak ada di daftar — tulis sendiri"**
yang membuka isian teks. Daftar desa resmi sering tertinggal dari pemekaran di
lapangan, jadi pendaftaran tidak pernah buntu. Untuk desa yang ditulis sendiri,
kolom `kode_desa` di Buku Induk dibiarkan kosong — tidak diisi tebakan.

Akibatnya kolom `kode_prov` sampai `nama_desa` di Buku Induk — yang selama ini
sengaja dikosongkan — kini terisi untuk setiap santri baru.

Daftar wilayahnya dibaca dari spreadsheet **`REF_Wilayah`** — berkas tersendiri
di folder aplikasi Buku Induk, bukan tab di dalam spreadsheet databasenya.

**Pemasangan (sekali saja):**

1. Di Apps Script **PPDB**, tempel `WilayahBukuInduk.gs`.
2. Di PPDB, buka **Setelan proyek → Properti skrip**, lalu isi **salah satu**:
   - `WILAYAH_SHEET_ID` — ID spreadsheet `REF_Wilayah` (potongan panjang di
     URL-nya, di antara `/d/` dan `/edit`). Paling pasti.
   - `BUKU_INDUK_SHEET_ID` — ID spreadsheet database Buku Induk. Modul akan
     mencari berkas bernama `REF_Wilayah` di folder yang sama, lalu mengingat
     ID-nya supaya pencarian itu hanya terjadi sekali.
3. Pastikan akun yang menjalankan PPDB punya akses **baca** ke `REF_Wilayah`.
4. Jalankan `ujiWilayah()` di PPDB. Fungsi itu melaporkan apakah susunan
   kolomnya terbaca dan menampilkan contoh di tiap tingkat.
5. Jalankan ulang `setupAppEnvironment()` sekali. Sheet `Pendaftar` akan
   mendapat kolom baru (`AlamatJalan`, `RT`, `RW`, `KodeProv` … `NamaDesa`)
   yang **ditambahkan di ujung kanan** — tidak ada kolom lama yang bergeser.
6. **Deploy ulang** web app PPDB (Deploy → Kelola deployment → Versi baru).
7. Kirim ulang frontend seperti biasa (`git add .` → `git commit` → `git push`).

Modul mengenali tiga susunan `REF_Wilayah`:

- **Satu tab per tingkat** (`Provinsi`, `Kabupaten`, `Kecamatan`, `Desa`),
  masing-masing berkolom `kode` dan `nama` — susunan yang dipakai An-Nur.
  Induknya ditentukan dari awalan kode, jadi `16.08` otomatis berada di bawah
  `16`. Titik pada kode boleh ada maupun tidak.
- Satu tab berisi semua tingkat dengan kolom `kode | nama | tingkat | induk`.
- Satu tab dengan satu baris per desa (`kode_prov` … `nama_desa`).

Pada susunan tab per tingkat, hanya tab yang diperlukan yang dibaca: memilih
kabupaten tidak menyentuh tab Desa sama sekali. Tab Desa memang besar, jadi
permintaan saran desa yang pertama setelah cache kedaluwarsa (6 jam) akan
terasa lebih lambat; sesudah itu dilayani dari cache.

Bila `ujiWilayah()` mengeluh susunan kolomnya tidak dikenali, tempel
`CekWilayahBukuInduk.gs` di Apps Script **Buku Induk**, jalankan `cekWilayah()`,
lalu kirimkan log-nya. Fungsi itu membaca saja dan melaporkan isi `REF_Wilayah`
beserta kolom wilayah di sheet `Siswa`.

Bila suatu saat `REF_Wilayah` diganti dengan berkas baru, jalankan
`segarkanCacheWilayah()` di PPDB supaya ID lama dilupakan.

**Bila daftar wilayah tidak dapat dimuat** — misalnya langkah 2 atau 3 belum
dikerjakan — formulir tidak buntu: dropdown disembunyikan dan diganti satu
isian alamat bebas, disertai penjelasan. Pendaftaran tetap bisa diselesaikan,
hanya kolom kode wilayah di Buku Induk yang kosong untuk pendaftar itu.

Pendaftar yang masuk **sebelum** fitur ini tetap aman: alamat satu barisnya
dipakai sebagai cadangan, dan kolom kode wilayahnya dibiarkan kosong — tidak
diisi tebakan hasil mengurai teks.

## Yang baru di versi 2.2 — tata letak aplikasi

Seluruh tampilan disamakan dengan papan desain: beranda memuat kartu tenggat
dan sisa kuota dengan tombol utama yang menempel di bawah layar, formulir
memakai kepala "Langkah N dari 6" dengan bilah bersegmen, layar sukses dan cek
status memakai linimasa, dan panel petugas memakai navigasi bawah empat tab
dengan daftar pendaftar berbentuk kartu di ponsel.

Isi yang sebelumnya ada di beranda (rincian jenjang dan persyaratan berkas)
dipindah ke halaman **Alur Pendaftaran**, bukan dihapus.

Tidak ada langkah pemasangan tambahan — kirim ulang berkas frontend seperti
biasa (`git add .` -> `git commit` -> `git push`). Berkas backend tidak berubah,
jadi Apps Script tidak perlu di-deploy ulang.

Satu hal yang perlu diketahui: `sw.js` sudah dinaikkan ke `v2.2.0`. Itulah yang
membuat pengunjung lama menerima tampilan baru, bukan versi lama dari cache.
Bila suatu saat Anda mengubah CSS atau JS sendiri, naikkan angka itu lagi.

Seluruh teks sudah diukur kontrasnya terhadap latar yang benar-benar dirender
dan memenuhi ambang WCAG AA, pada tema terang maupun gelap.

## Yang baru di versi 2.0

Tiga hal berikut tidak ada di versi sebelumnya. Dua di antaranya perlu
dijalankan sekali saat memasang:

| Hal | Yang perlu dilakukan |
|---|---|
| **Standar performa** — cache berlapis, agar pindah menu terasa tanpa jeda | Jalankan `pasangPemanasCache()` sekali dari editor Apps Script |
| **PWA** — aplikasi bisa dipasang di layar utama HP dan tetap terbuka tanpa sinyal | Tidak ada langkah tambahan, asalkan **Enforce HTTPS** dicentang di Settings → Pages |
| **Migrasi data lama** — memindahkan pendaftar dari PPDB versi HtmlService | Isi `MIGRASI_SUMBER` di `MigrasiDataLama.gs`, jalankan `pindaiMigrasi()` lalu `jalankanMigrasi()` |

Dua catatan yang perlu diketahui sejak awal:

- **Data yang diedit langsung di Spreadsheet** baru terlihat di aplikasi paling
  lama 1 jam. Untuk langsung, jalankan `bersihkanCache()` atau tekan tombol
  **Segarkan** di halaman yang bersangkutan.
- **Kata sandi panitia dari aplikasi lama tidak bisa ikut pindah** — cara
  pengamanannya berbeda. Modul migrasi membuatkan sandi sementara untuk tiap
  akun dan mencetaknya di Log eksekusi.

Fungsi lain yang berguna, dijalankan dari editor Apps Script:

| Fungsi | Gunanya |
|---|---|
| `resetSandiAdmin()` | Membuat sandi admin baru bila yang lama hilang |
| `bersihkanCache()` | Memaksa aplikasi membaca ulang dari Spreadsheet |
| `hangatkanCache()` | Memanaskan cache sekali, di luar jadwal pemicu |

---

## BAGIAN A — Backend di Google Apps Script

### A1. Pilih jalur yang sesuai

**Jalur 1 — Anda sudah punya proyek Apps Script PPDB yang berjalan (ada datanya)**

1. Buka proyek Apps Script Anda yang lama.
2. Buka berkas `Kode.gs`, **hapus seluruh isinya**, ganti dengan `Kode.gs` yang baru.
3. Hapus berkas `Index.html`, `Stylesheet.html`, dan `JavaScript.html` dari proyek itu — ketiganya sekarang hidup di GitHub, bukan di Apps Script lagi.
4. **Jangan** jalankan `setupAppEnvironment()`. Spreadsheet dan folder Anda sudah ada; menjalankannya lagi akan membuat salinan baru yang kosong.
5. Lanjut ke langkah A3.

**Jalur 2 — Pemasangan baru dari nol**

1. Buka <https://script.google.com> → **Proyek Baru**.
2. Ganti nama berkas `Code.gs` menjadi `Kode`, lalu tempel seluruh isi `Kode.gs`.
3. Lanjut ke A2.

### A2. Jalankan setup (hanya untuk pemasangan baru)

1. Pada menu dropdown fungsi, pilih **`setupAppEnvironment`** → klik **Run**.
2. Saat diminta, klik **Review permissions** dan izinkan akses Drive, Sheets, dan Gmail.
3. Buka **Execution log**. Catat **kata sandi admin pertama** yang tercetak di sana — nilainya hanya ditampilkan sekali.
4. Periksa Google Drive Anda: folder PPDB beserta spreadsheet-nya sudah terbentuk.

> Jalankan `setupAppEnvironment()` **satu kali saja**. Menjalankannya berulang akan membuat folder dan spreadsheet duplikat.

### A3. Pasang sebagai Web App

1. **Deploy** → **New deployment** → ikon gerigi → pilih **Web app**.
2. Isi:

   | Kolom | Nilai |
   |---|---|
   | Description | `API PPDB v1` |
   | Execute as | **Me** |
   | Who has access | **Anyone** |

3. Klik **Deploy**, lalu **salin URL** yang berakhiran `/exec`.

> **"Who has access" wajib "Anyone".** Kalau diisi "Anyone with Google account" atau "Only myself", situs GitHub Pages tidak akan bisa mengambil data — yang terkirim justru halaman login Google, bukan JSON. Gejalanya: aplikasi menampilkan pesan *"Balasan server tidak dapat dibaca"*.

### A4. Uji backend sebelum lanjut

Tempel URL `/exec` tadi di tab peramban, lalu tambahkan `?action=ping` di belakangnya:

```
https://script.google.com/macros/s/AKfy..../exec?action=ping
```

Hasil yang benar berupa teks JSON seperti ini:

```json
{"success":true,"data":{"app":"PPDB Pondok Pesantren An-Nur Tebing Suluh","versi":"1.0"},"message":"API aktif."}
```

Kalau yang muncul halaman login Google atau pesan izin, ulangi langkah A3 dan pastikan **Anyone**.

> Mulai sekarang URL `/exec` **tidak lagi menampilkan halaman web**. Ia hanya mengirim data JSON. Halaman webnya ada di GitHub Pages.

### A5. Migrasi data lama (hanya kalau ada data sebelum perubahan istilah MUKIM/NONMUKIM)

Kalau sheet Pendaftar Anda masih berisi kategori lama `PP` dan `Mukim`, pilih fungsi **`migrasiIstilahKategori`** → **Run**, satu kali. Aman diulang; baris yang sudah memakai istilah baru akan dilewati.

---

## BAGIAN B — Isi alamat API di frontend

Ekstrak berkas ZIP. Di dalamnya ada folder `ppdb-an-nur`. Buka berkas **`js/config.js`** dengan Notepad atau editor teks apa pun, lalu ganti satu baris ini:

```js
var GAS_URL = 'PASTE_URL_EXEC_ANDA_DI_SINI';
```

menjadi URL `/exec` Anda:

```js
var GAS_URL = 'https://script.google.com/macros/s/AKfy..../exec';
```

Simpan berkasnya.

> Langkah ini **harus dilakukan sebelum** push pertama ke GitHub. Kalau terlewat, situs tetap online tetapi menampilkan pesan *"Alamat API belum diisi"*.

---

## BAGIAN C — Pasang frontend ke GitHub Pages

Folder kerjanya adalah **folder `ppdb-an-nur` hasil ekstraksi ZIP** — folder yang berisi `index.html` langsung di dalamnya. Bukan folder induk di atasnya, bukan pula subfolder di dalamnya.

Pastikan isi folder itu persis seperti ini:

```
ppdb-an-nur/          <- di folder INI perintah git dijalankan
├── index.html
├── README.md
├── PANDUAN-INSTALASI.md
├── css/
│   └── style.css
└── js/
    ├── config.js
    └── app.js
```

Ringkasan perintahnya:

```bash
cd "jalur/ke/ppdb-an-nur"
git init
git add .
git commit -m "Upload pertama"
git branch -M main
git remote add origin https://github.com/USERNAME/NAMA-REPO.git
git push -u origin main
```

Lalu di GitHub: **Settings** → **Pages** → Source **Deploy from a branch** → Branch **main** / **(root)** → **Save**, dan centang **Enforce HTTPS**.

> Langkah ini akan dipandu satu per satu di percakapan, termasuk cara memasang Git, membuat Personal Access Token, dan menangani galat yang muncul. Ikuti panduan di chat; ringkasan di atas hanya untuk arsip.

---

## Cara memperbarui situs setelah ada perubahan

Dari dalam folder `ppdb-an-nur`:

```bash
git add .
git commit -m "Perubahan tampilan beranda"
git push
```

GitHub Pages membangun ulang dalam 1–2 menit. Kalau masih tampil versi lama, tekan **Ctrl+Shift+R**.

Kalau yang berubah adalah `Kode.gs`, Anda harus membuat **deployment baru** di Apps Script agar perubahannya berlaku.

---

## Mengatasi masalah

| Gejala | Penyebab | Perbaikan |
|---|---|---|
| "Alamat API belum diisi" | `js/config.js` masih berisi teks contoh | Isi `GAS_URL` dengan URL `/exec`, lalu `git add . && git commit -m "isi config" && git push` |
| "Balasan server tidak dapat dibaca" | Web App dipasang bukan dengan akses **Anyone** | Ulangi A3 dengan Who has access = **Anyone**, buat deployment baru |
| Halaman tampil tanpa warna / tanpa tata letak | Berkas CSS dan JS rata di root, folder `css/` dan `js/` hilang | Pastikan struktur folder utuh saat push; jangan pakai "Upload files" di web GitHub |
| Halaman 404 dari GitHub Pages | `index.html` tidak berada di root repository | Jalankan `git init` di folder yang berisi `index.html`, bukan folder induknya |
| Data tidak muncul, Console menampilkan galat CORS | Backend belum di-deploy ulang setelah `Kode.gs` diganti | Buat deployment baru di Apps Script |
| Pendaftar tidak bisa mengunggah berkas | Berkas melebihi 2 MB | Gambar dikompres otomatis; PDF harus dikecilkan sendiri |
| Situs tampil versi lama setelah push | Cache peramban | Ctrl+Shift+R, atau buka di jendela Incognito |

---

## Catatan keamanan

- Berkas di repository GitHub bersifat **publik**. Tidak apa-apa: tidak ada kata sandi maupun kunci rahasia di dalamnya. Yang tersimpan hanya alamat API yang memang dirancang untuk diakses publik.
- Kata sandi petugas tersimpan dalam bentuk hash di Google Sheets, tidak pernah dikirim ke GitHub.
- Backend hanya melayani daftar aksi yang terdaftar di `API_AKSI`. Fungsi internal seperti `setupAppEnvironment()` tidak dapat dipanggil dari internet.
- Token sesi dan NIK selalu dikirim lewat POST, tidak pernah lewat URL.
- Berkas pendaftar tersimpan di folder Drive privat dan hanya dapat dibuka petugas yang sudah masuk.
