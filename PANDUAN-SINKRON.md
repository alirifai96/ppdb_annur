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

### B2. Sesuaikan dua hal di bagian atas berkas

- `PPDB_SHEET_SANTRI` — nama sheet data siswa/santri di Buku Induk.
- `PPDB_PETA_KOLOM` — hubungan antara data PPDB dan nama kolom di sheet Anda.
  Modul mencocokkan nama kolom secara otomatis dari daftar yang tersedia;
  tambahkan nama kolom Anda bila belum ada di daftar.

### B3. Isi kunci rahasia

**Project Settings** (ikon gerigi) → **Script Properties** → **Add script property**:

| Property | Value |
|---|---|
| `PPDB_KUNCI` | kunci dari Bagian A |

### B4. Periksa pemasangan sebelum menyambungkan

Pilih fungsi **`ujiPemasanganSinkronPpdb`** → **Run**, lalu buka **Execution log**.

Fungsi ini **tidak menulis data apa pun**. Ia hanya melaporkan kolom mana yang
sudah cocok dan mana yang belum. Pastikan baris terakhirnya berbunyi:

```
SIAP: kolom wajib (NIK dan Unit) sudah terpetakan.
```

Kalau masih ada kolom penting yang belum terpetakan, log akan menampilkan daftar
header asli sheet Anda. Salin daftar itu dan sesuaikan `PPDB_PETA_KOLOM`.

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
| **Kelas** | Penempatan kelas baru ditentukan setelah daftar ulang | Admin unit |
| **Kamar** | Penempatan kamar asrama diatur terpisah | Pengurus asrama |
| **Wilayah** (desa/kecamatan/kabupaten) | PPDB hanya menyimpan alamat sebagai satu baris teks, sedangkan Buku Induk memakai dropdown wilayah resmi bertingkat | Admin unit |

Alamat teks dari PPDB tetap dikirim dan masuk ke kolom `Alamat`, jadi admin tinggal
memilih wilayahnya, bukan mengetik ulang dari nol.

> Kalau Anda ingin wilayah ikut terisi otomatis, formulir PPDB perlu memakai
> dropdown wilayah yang sama dengan Buku Induk. Itu perubahan terpisah yang bisa
> dikerjakan menyusul.

---

## Mengatasi masalah

| Yang terlihat | Penyebab | Perbaikan |
|---|---|---|
| Semua baris **Gagal**, pesan "Kunci sinkronisasi tidak cocok" | `BUKU_INDUK_KUNCI` dan `PPDB_KUNCI` berbeda | Samakan keduanya, lalu klik Kirim ulang |
| "Balasan Buku Induk bukan JSON" | Web App Buku Induk tidak dipasang dengan akses **Anyone** | Deploy ulang dengan Who has access = Anyone |
| "Aksi tidak dikenal: terimaDariPpdb" | Langkah B5 terlewat | Tambahkan aksi ke doPost Buku Induk, lalu deploy ulang |
| "Kolom NIK dan Unit wajib ada" | Nama kolom di sheet berbeda dari daftar | Jalankan `ujiPemasanganSinkronPpdb`, sesuaikan `PPDB_PETA_KOLOM` |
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
- Pengiriman memakai kunci NIK + unit, sehingga pengiriman berulang memperbarui
  data yang ada, bukan menambah baris baru.
