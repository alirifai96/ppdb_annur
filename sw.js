/* ============================================================
   PPDB An-Nur — Service Worker

   NAIKKAN VERSI di bawah setiap kali ada berkas yang diubah.
   Tanpa itu, pengunjung lama akan terus memakai berkas versi lama.
   ============================================================ */

const VERSI = 'ppdb-an-nur-v3.0.0';   // konsep mobile app + ikon SVG inline: seluruh CSS/JS berubah
const CACHE_STATIS = VERSI + '-statis';
const CACHE_LUAR = VERSI + '-luar';

/* Kerangka aplikasi: disimpan saat dipasang supaya bisa dibuka tanpa sinyal. */
const BERKAS_INTI = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

/* Dibiarkan di luar daftar inti dengan sengaja:
   js/config.js — memuat alamat API. Bila ikut tersimpan, pemasang yang
   mengganti GAS_URL akan bingung karena aplikasi tetap menghubungi alamat
   lama. Berkas ini selalu diambil dari jaringan lebih dulu. */

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE_STATIS)
      .then(function (c) { return c.addAll(BERKAS_INTI); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (kunci) {
      return Promise.all(kunci.map(function (k) {
        if (k.indexOf(VERSI) !== 0) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/** Pesan dari halaman: paksa service worker baru mengambil alih sekarang. */
self.addEventListener('message', function (e) {
  if (e.data === 'LEWATI_TUNGGU') self.skipWaiting();
});

function simpan(namaCache, permintaan, balasan) {
  // Balasan opaque (status 0) tidak bisa diperiksa isinya; tetap disimpan
  // untuk berkas lintas-asal seperti font, tapi tidak untuk yang lain.
  if (!balasan || (balasan.status !== 200 && balasan.type !== 'opaque')) return balasan;
  const salinan = balasan.clone();
  caches.open(namaCache).then(function (c) { c.put(permintaan, salinan); });
  return balasan;
}

self.addEventListener('fetch', function (e) {
  const req = e.request;

  // Hanya GET yang disentuh. POST ke Apps Script — termasuk seluruh API,
  // login, dan unggahan berkas — selalu lewat jaringan apa adanya.
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const seasal = url.origin === self.location.origin;

  // Panggilan API tidak pernah diambil dari cache. Data pendaftar yang basi
  // lebih berbahaya daripada halaman yang lambat.
  if (!seasal && /script\.google\.com|googleusercontent\.com/.test(url.hostname)) return;

  // Navigasi: jaringan dulu, kerangka tersimpan sebagai cadangan saat offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).catch(function () {
        return caches.match('./index.html', { ignoreSearch: true })
          .then(function (c) { return c || Response.error(); });
      })
    );
    return;
  }

  // Alamat API: selalu jaringan dulu, cache hanya cadangan terakhir.
  if (seasal && /\/js\/config\.js$/.test(url.pathname)) {
    e.respondWith(
      fetch(req)
        .then(function (r) { return simpan(CACHE_STATIS, req, r); })
        .catch(function () { return caches.match(req); })
    );
    return;
  }

  // Berkas sendiri: tampilkan dari cache seketika, segarkan di latar.
  if (seasal) {
    e.respondWith(
      caches.match(req).then(function (tersimpan) {
        const jaringan = fetch(req)
          .then(function (r) { return simpan(CACHE_STATIS, req, r); })
          .catch(function () { return tersimpan; });
        return tersimpan || jaringan;
      })
    );
    return;
  }

  // Font dari CDN: disimpan supaya saat offline teks tetap memakai huruf yang
  // sama. Ikon tidak lagi ada di sini — sejak v3.0.0 ikon berupa sprite SVG
  // di dalam index.html, jadi selalu ikut tanpa permintaan ke server luar.
  if (/fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) {
    e.respondWith(
      caches.match(req).then(function (tersimpan) {
        if (tersimpan) return tersimpan;
        return fetch(req)
          .then(function (r) { return simpan(CACHE_LUAR, req, r); })
          .catch(function () { return tersimpan || Response.error(); });
      })
    );
  }
});
