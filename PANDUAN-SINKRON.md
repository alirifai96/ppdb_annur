# Panduan Sinkronisasi PPDB → Buku Induk

Santri yang sudah **daftar ulang** di PPDB otomatis tercatat di Buku Induk.
Santri **MUKIM** dibuatkan dua catatan: unit formal (SMP/MA/SMK) dan MADIN.
Santri **NONMUKIM** cukup satu catatan di unit formal.

```
   PPDB                                      BUKU INDUK
   ────                                      ──────────
   Panitia menandai "Daftar Ulang"
            │
            ▼
   Baris masuk antrean  ──┐
                          │  tiap 5 menit, lewat HTTPS + kunci rahasia
                          └──────────────────────────►  terimaDariPpdb()
                                                              │
                                                              ▼
                                                     sheet Siswa bertambah
                                                     (tanpa menggandakan)
```

**Pasang Buku Induk lebih dulu**, baru PPDB. Kalau dibalik, antrean akan gagal
beberapa kali dulu sebelum berhasil (tidak merusak apa pun, hanya menunda).

---

## BAGIAN A — Siapkan kunci rahasia

Kedua aplikasi harus memakai kunci yang sama persis. Buat satu kunci acak panjang,
misalnya dengan menjalankan ini sekali di Apps Script mana pun:

```javascript
function buatKunci() {
  Logger.log(Utilities.getUuid() + Utilities.getUuid().replace(/-/g, ''));
}
```

Salin hasilnya ke Notepad. Kunci ini **tidak boleh** masuk ke repository GitHub —
tempatnya hanya di Script Properties kedua proyek.

---

## BAGIAN B — Pasang di proyek BUKU INDUK

### B1. Tambahkan berkas modul

1. Buka proyek Apps Script Buku Induk.
2. **File → New → Script**, beri nama `SinkronPPDB`.
3. Hapus isi bawaannya, tempel seluruh isi `SinkronPPDB.gs`.

### B2. Tidak ada yang wajib diisi

Peta kolom dan padanan nilai sudah disesuaikan dengan sheet `Siswa` Anda yang
sebenarnya, jadi **tidak ada konfigurasi yang wajib**. Yang sudah terpasang:

| Data PPDB | Ditulis sebagai | Alasan |
|---|---|---|
| `SMP`, `MA`, `SMK`, `MADIN` | `SMP`, `MA`, `SMK`, `MADIN` | Kolom `unit_induk_id` ternyata berisi nama unit (`RA`, `SMK`), bukan nomor ID |
| `Laki-laki` / `Perempuan` | `L` / `P` | Sheet memakai kode satu huruf |
| `MUKIM` / `NONMUKIM` | `Mukim` / `Non Mukim` | Ejaan yang sudah dipakai 60 baris data Anda |
| `2026/2027` | `2026` | Kolom `tahun_masuk` berisi satu tahun |
| (baru) | `status_siswa` = `Aktif` | Nilai yang sudah dipakai di sheet |

> **Istilah PPDB tidak berubah.** Standardisasi `MUKIM`/`NONMUKIM` tetap berlaku
> di seluruh aplikasi PPDB; padanan ke ejaan Buku Induk dilakukan hanya di
> perbatasan, supaya 60 baris data yang sudah ada tidak perlu diubah.

**Kalau** ternyata Buku Induk menulis satu unit dengan ejaan lain — misalnya
`MADRASAH DINIYAH` alih-alih `MADIN` — isi barisnya di `PPDB_UNIT_ID`:

```javascript
const PPDB_UNIT_ID = {
  MADIN: 'MADRASAH DINIYAH'   // sisanya biarkan sebagai komentar
};
```

Langkah B4 akan memberi tahu apakah ini perlu.

### B3. Isi kunci rahasia

**Project Settings** (ikon gerigi) → **Script Properties** → **Add script property**:

| Property | Value |
|---|---|
| `PPDB_KUNCI` | kunci dari Bagian A |

### B4. Periksa pemasangan sebelum menyambungkan

Pilih fungsi **`ujiPemasanganSinkronPpdb`** → **Run**, lalu buka **Execution log**.

Fungsi ini **tidak menulis data apa pun**. Ia membaca data yang sudah ada, lalu
menunjukkan nilai apa yang akan ditulis dan apakah nilai itu sudah pernah
dipakai:

```
── Nilai yang AKAN ditulis modul ini ──
  unit SMP   -> "SMP"   (BARU di sheet)
  unit MA    -> "MA"    (BARU di sheet)
  unit SMK   -> "SMK"   (sudah ada)
  unit MADIN -> "MADIN" (BARU di sheet)
  status_tinggal MUKIM     -> "Mukim"
  status_tinggal NONMUKIM  -> "Non Mukim"
```

**Yang perlu Anda periksa hanya baris bertanda "BARU di sheet".** Wajar kalau
`SMP`, `MA`, dan `MADIN` masih baru — belum ada santrinya. Tapi kalau Buku Induk
sebenarnya menulis unit itu dengan ejaan lain, isi `PPDB_UNIT_ID` (langkah B2).
Untuk membantu, fungsi ini juga mencetak isi sheet daftar unit Anda kalau
ditemukan.

Fungsi ini juga mencari fungsi pembuat ID bawaan Buku Induk dan melaporkan
namanya kalau ada — ia **tidak menjalankannya**, karena fungsi semacam itu bisa
menulis ke sheet atau menaikkan nomor urut. Kalau salah satu nama yang dilaporkan
memang pembuat `siswa_id`, panggil dari `ppdbBuatSiswaId()` agar ID-nya seragam.

Baris terakhir seharusnya sudah berbunyi:

```
SIAP menerima data dari PPDB.
```

### B5. Sambungkan ke doPost Buku Induk

Buku Induk sudah punya `doPost` sendiri. Tambahkan satu aksi baru ke daftar
aksinya, misalnya:

```javascript
terimaDariPpdb: function (p) { return terimaDariPpdb(p); }
```

Kalau Buku Induk memakai bentuk `if/else`, tambahkan:

```javascript
if (action === 'terimaDariPpdb') return terimaDariPpdb(payload);
```

> Kirimkan isi `Kode.gs` Buku Induk bila ragu letaknya — nanti saya tunjukkan
> baris persisnya.

### B6. Deploy ulang

**Deploy → Manage deployments** → ikon pensil → **Version: New version** →
**Deploy**. Pastikan **Who has access: Anyone**, lalu salin URL `/exec`-nya.

---

## BAGIAN C — Pasang di proyek PPDB

### C1. Perbarui kode

Ganti isi `Kode.gs` PPDB dengan versi terbaru.

### C2. Tambahkan kolom pelacak

Pilih fungsi **`migrasiKolomSinkron`** → **Run**, satu kali.

Fungsi ini menambahkan empat kolom di sheet Pendaftar: `SinkronStatus`,
`SinkronPada`, `SinkronPesan`, dan `IdBukuInduk`. Aman diulang — kolom yang sudah
ada tidak digandakan.

### C3. Isi alamat dan kunci

**Project Settings** → **Script Properties**:

| Property | Value |
|---|---|
| `BUKU_INDUK_URL` | URL `/exec` Buku Induk dari langkah B6 |
| `BUKU_INDUK_KUNCI` | kunci yang sama dari Bagian A |
| `SINKRON_AKTIF` | `ya` (isi `tidak` untuk menjeda sementara) |

### C4. Pasang pemicu berkala

Pilih fungsi **`pasangPemicuSinkron`** → **Run**, satu kali. Ini memasang
pengiriman otomatis tiap 5 menit. Aman diulang; pemicu lama dihapus dulu.

### C5. Deploy ulang & perbarui frontend

Buat **New deployment** di Apps Script, lalu perbarui berkas frontend di GitHub:

```bash
git add .
git commit -m "Sinkron Buku Induk + status Daftar Ulang"
git push
```

---

## BAGIAN D — Uji coba

1. Masuk ke panel PPDB sebagai Panitia.
2. Pilih satu pendaftar **yang sudah berstatus Diterima**, buka detailnya, klik
   **"Tandai sudah daftar ulang"**.
3. Masuk sebagai Admin → menu **Sinkron Buku Induk**. Santri tadi muncul dengan
   status **Antre**.
4. Klik **"Kirim antrean sekarang"** (tanpa menunggu 5 menit).
5. Statusnya berubah jadi **Terkirim**, dan kolom keterangan menampilkan unit
   tujuannya, misalnya `SMP + MADIN (dibuat)`.
6. Buka spreadsheet Buku Induk — nama santri sudah ada. Untuk santri MUKIM akan
   terlihat **dua baris**: satu di unit formal, satu di MADIN.
7. Klik **"Kirim antrean sekarang"** sekali lagi. Jumlah baris di Buku Induk
   **tidak boleh bertambah** — ini membuktikan data tidak akan dobel.

---

## Yang sengaja TIDAK diisi dari PPDB

Tiga hal ini dibiarkan kosong karena memang belum diketahui saat pendaftaran,
dan merupakan wewenang Buku Induk:

| Kolom | Alasan | Diisi oleh |
|---|---|---|
| `rt`, `rw`, `kode_prov` … `nama_desa` | PPDB menyimpan alamat sebagai satu baris teks, sedangkan Buku Induk memakai kode wilayah administrasi bertingkat. Menebaknya justru merusak rekap sebaran wilayah | Admin unit |
| `nis` | Nomor induk siswa diberikan sekolah setelah santri resmi masuk | Admin unit |
| `akta_file_id` | PPDB tidak meminta akta kelahiran saat pendaftaran daring | Admin unit |
| `nama_wali` | PPDB hanya menyimpan nama ayah dan ibu | Admin unit |

Alamat teks dari PPDB tetap masuk ke kolom `alamat_jalan`, jadi admin tinggal
memilih wilayahnya lewat dropdown, bukan mengetik ulang dari nol.

**Yang justru ikut terbawa otomatis:** `kk_file_id`, `ijazah_file_id`, dan
`foto_file_id` diisi dengan ID berkas Drive milik PPDB. Karena kedua aplikasi
memakai akun Google yang sama, Buku Induk cukup menaut ke berkas yang sudah ada
— tidak ada unggah ulang dan tidak ada salinan ganda di Drive.

### Saran: tambahkan dua kolom di sheet Siswa

Sheet `Siswa` belum punya kolom `nik`. Tanpa itu, modul mencocokkan data lama dan
baru memakai **nama + tanggal lahir**. Cara ini aman (bila meleset, akibatnya baris
ganda yang kelihatan, bukan dua santri yang menyatu diam-diam), tetapi tidak
setepat NIK.

Kalau Anda menambahkan kolom berikut, modul **langsung memakainya** tanpa
perubahan kode:

| Kolom baru | Gunanya |
|---|---|
| `nik` | Pengenal paling tepat. PPDB sudah memastikan NIK tidak kembar dalam satu tahun ajaran |
| `no_reg_ppdb` | Menelusuri balik satu baris Buku Induk ke data pendaftarannya |

> NISN sengaja **tidak** dipakai sebagai pengenal. Di PPDB kolom itu boleh kosong
> dan keunikannya tidak diperiksa, sehingga dua santri dengan NISN salah ketik
> yang sama bisa tergabung menjadi satu baris.

---

## Mengatasi masalah

| Yang terlihat | Penyebab | Perbaikan |
|---|---|---|
| Semua baris **Gagal**, pesan "Kunci sinkronisasi tidak cocok" | `BUKU_INDUK_KUNCI` dan `PPDB_KUNCI` berbeda | Samakan keduanya, lalu klik Kirim ulang |
| "Balasan Buku Induk bukan JSON" | Web App Buku Induk tidak dipasang dengan akses **Anyone** | Deploy ulang dengan Who has access = Anyone |
| "Aksi tidak dikenal: terimaDariPpdb" | Langkah B5 terlewat | Tambahkan aksi ke doPost Buku Induk, lalu deploy ulang |
| Peringatan "Unit X belum pernah ada di sheet" | Unit itu memang baru, atau ejaannya berbeda | Kalau ejaannya berbeda, isi `PPDB_UNIT_ID`; kalau memang unit baru, abaikan |
| Nilai tersimpan tidak sesuai ejaan sheet | `PPDB_PETA_NILAI` belum dicocokkan | Lihat nilai yang dicetak langkah B4, sesuaikan BAGIAN 2 |
| `siswa_id` berbeda pola dari yang sudah ada | Buku Induk punya pembuat ID sendiri | Panggil fungsi itu dari `ppdbBuatSiswaId()` — B4 melaporkan nama kandidatnya |
| Status berhenti di **Gagal** dan tidak dicoba lagi | Sudah 5 kali percobaan | Perbaiki sebabnya, lalu klik **Kirim ulang** secara manual |
| Tombol "Tandai daftar ulang" tidak muncul | Pendaftar belum berstatus Diterima | Tetapkan Diterima dulu — ini penjagaan yang disengaja |
| Data di Buku Induk tidak langsung terlihat | Buku Induk menyimpan cache | Tunggu pemanas cache, atau isi `ppdbSegarkanCache()` dengan fungsi invalidasi milik Buku Induk |

---

## Catatan keamanan

- Kunci rahasia hanya ada di Script Properties kedua proyek, tidak pernah di
  frontend maupun di repository GitHub.
- Modul penerima membandingkan kunci dengan cara yang waktunya tetap, sehingga
  tidak bisa ditebak karakter demi karakter.
- Bila kunci salah, **tidak ada satu baris pun yang ditulis** ke Buku Induk.
- Pengiriman berulang memperbarui data yang ada, bukan menambah baris baru.
  Pencocokannya memakai NIK + unit bila kolom `nik` tersedia, selebihnya
  nama + tanggal lahir + unit.
