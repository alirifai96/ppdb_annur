/* ============================================================
   PPDB An-Nur — JavaScript.html (klien SPA)
   Prinsip gas-instant-ux: navigasi show/hide tanpa reload,
   optimistic UI, draf localStorage, cache stale-while-revalidate,
   satu panggilan server per aksi.
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Konstanta ---------- */
  var VIEW_IDS = {
    beranda: 'view-beranda', alur: 'view-alur', formulir: 'view-formulir', sukses: 'view-sukses',
    cek: 'view-cek', login: 'view-login', dashboard: 'view-dashboard', data: 'view-data',
    verifikasi: 'view-verifikasi', rekap: 'view-rekap', pengaturan: 'view-pengaturan', akun: 'view-akun',
    sinkron: 'view-sinkron'
  };
  var PANEL_MENU = [
    { id: 'dashboard', label: 'Dashboard', icon: 'ukur', peran: ['Admin', 'Panitia'] },
    { id: 'data', label: 'Data pendaftar', icon: 'tabel', peran: ['Admin', 'Panitia'] },
    { id: 'verifikasi', label: 'Verifikasi berkas', icon: 'centang-kotak', peran: ['Panitia'] },
    { id: 'rekap', label: 'Rekap & ekspor', icon: 'lembar', peran: ['Panitia'] },
    { id: 'pengaturan', label: 'Pengaturan formulir', icon: 'gigi', peran: ['Admin'] },
    { id: 'akun', label: 'Akun & log', icon: 'orang-grup', peran: ['Admin'] },
    { id: 'sinkron', label: 'Sinkron Buku Induk', icon: 'sinkron', peran: ['Admin'] }
  ];
  var PANEL_IDS = PANEL_MENU.map(function (m) { return m.id; });
  var STATUS_LIST = ['Menunggu', 'Diterima', 'Daftar Ulang', 'Ditolak'];
  var MAX_FILE = 2 * 1024 * 1024;
  var PAGE_SIZE = 10;
  var DRAFT_KEY = 'ppdb_draft_v1';
  var THEME_KEY = 'ppdb_theme';
  var TOKEN_KEY = 'ppdb_token';
  var WIZ_LABELS = ['Program', 'Biodata', 'Orang tua', 'Sekolah', 'Berkas', 'Konfirmasi'];
  var BERKAS_META = {
    KK: { label: 'Kartu Keluarga (KK)', mimes: ['application/pdf', 'image/jpeg', 'image/png'], wajib: true },
    KTP: { label: 'KTP orang tua / wali', mimes: ['application/pdf', 'image/jpeg', 'image/png'], wajib: true },
    SKL: { label: 'Ijazah / SKL / rapor', mimes: ['application/pdf', 'image/jpeg', 'image/png'], wajib: true },
    FOTO: { label: 'Pas foto 3×4', mimes: ['image/jpeg', 'image/png'], wajib: false }
  };

  /* ---------- Keadaan aplikasi (di memori, bukan di URL) ---------- */
  var S = {
    cfg: null, token: null, user: null, current: null,
    cache: {},            // stale-while-revalidate: dashboard, data, akun, pengaturan
    sel: {},              // pilihan batch: { noReg: true }
    filter: { q: '', status: '', jenjang: '', kategori: '', urut: 'lama' },
    page: 1,
    rekap: { status: [], jenjang: '', kategori: '', jurusan: '', dari: '', sampai: '' },
    step: 1, berkas: {}, submitting: false, lastResult: null, lastNik: '',
    detailNoReg: null, pending: 0, opener: null, confirmResolve: null, previewUrl: null,
    wilayah: { kodeDesa: '' }, alamatBebas: false
  };
  var ENTER = {};         // handler per view, diisi bagian lain

  /* ---------- Utilitas DOM & format ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function setText(sel, t) {
    var el = typeof sel === 'string' ? $(sel) : sel;
    if (el) el.textContent = (t == null ? '' : String(t));
  }
  function show(el, on) {
    if (!el) return;
    el.hidden = !on;
    el.style.display = on ? '' : 'none';
  }
  function fmtTgl(v, dateOnly) {
    if (!v) return '–';
    var s = String(v);
    var d = dateOnly ? new Date(s.slice(0, 10) + 'T00:00:00') : new Date(s.replace(' ', 'T'));
    if (isNaN(d.getTime())) return esc(s.slice(0, 10));
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
  function debounce(fn, ms) {
    var t;
    return function () {
      var a = arguments, c = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(c, a); }, ms);
    };
  }
  var STATUS_IKON = { Menunggu: 'pasir', Diterima: 'centang-bulat', Ditolak: 'peringatan',
    'Daftar Ulang': 'orang-centang' };
  function statusBadge(st) {
    var cls = { Menunggu: 'st-menunggu', Diterima: 'st-diterima', Ditolak: 'st-ditolak',
      'Daftar Ulang': 'st-daftarulang' }[st] || 'st-menunggu';
    var ik = STATUS_IKON[st] || 'pasir';
    return '<span class="badge ' + cls + '">' +
      '<svg class="ic" aria-hidden="true"><use href="#i-' + ik + '"></use></svg>' +
      esc(st || 'Menunggu') + '</span>';
  }
  function kuotaBar(terisi, kuota, label) {
    var pct = kuota > 0 ? Math.min(100, Math.round((terisi / kuota) * 100)) : 0;
    var cls = kuota > 0 && terisi >= kuota ? 'is-full' : (pct >= 85 ? 'is-terra' : '');
    var meta = kuota > 0 ? terisi + ' / ' + kuota : terisi + ' terdaftar (tanpa batas)';
    var sisa = kuota > 0 ? Math.max(0, kuota - terisi) : null;
    return '<div class="bar-row" aria-label="' + esc(label) + ' ' + esc(meta) + '">' +
      '<div class="b-head"><span>' + esc(label) + '</span><strong>' + esc(meta) + '</strong></div>' +
      '<div class="track"><span class="' + cls + '" style="width:' + pct + '%"></span></div>' +
      (kuota > 0 ? '<div class="b-meta"><span>Terisi ' + pct + '%</span><span>Sisa ' + sisa + ' kursi</span></div>' : '') +
      '</div>';
  }
  function b64ToBlob(b64, mime) {
    var bin = atob(b64), len = bin.length, u8 = new Uint8Array(len);
    for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime || 'application/octet-stream' });
  }
  function unduhBlob(blob, nama) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = nama || 'berkas';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  /* ---------- Indikator sibuk, notifikasi, RPC ---------- */
  function busy(delta) {
    S.pending = Math.max(0, S.pending + delta);
    $('#busyBar').classList.toggle('is-busy', S.pending > 0);
  }
  function toast(msg, tipe, judul) {
    var el = document.createElement('div');
    el.className = 'toast t-' + (tipe || 'success');
    el.setAttribute('role', tipe === 'danger' ? 'alert' : 'status');
    var ikon = { danger: 'peringatan', warn: 'segitiga', info: 'info' }[tipe] || 'centang-bulat';
    el.innerHTML = '<svg class="ic t-ikon" aria-hidden="true"><use href="#i-' + ikon + '"></use></svg>' +
      '<span class="t-isi">' +
      (judul ? '<span class="t-title">' + esc(judul) + '</span>' : '') + esc(msg) + '</span>';
    $('#toastStack').appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .2s';
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 220);
    }, 4200);
  }
  function fail(e) {
    if (!e || e.silent) return;
    toast(e.message || 'Terjadi kesalahan. Coba lagi.', 'danger', 'Gagal');
  }

  /* ---------- Jembatan ke backend Apps Script (REST API) ----------
     Nama argumen setiap aksi. Sisa aplikasi tetap memanggil
     api('namaAksi', [a, b, c]) seperti sebelumnya; peta ini yang mengubah
     urutan argumen menjadi kunci JSON yang dipahami doPost di Kode.gs. */
  var ARG_API = {
    // Beberapa aksi BACA dalam satu panggilan (lihat Data._kirim).
    batch: ['token', 'calls'],
    getBootstrap: [],
    doLogin: ['username', 'password'],
    doLogout: ['token'],
    cekSesi: ['token'],
    submitPendaftaran: ['payload'],
    cekStatusPendaftar: ['noReg', 'nik'],
    getBuktiPdfPublik: ['noReg', 'nik'],
    getWilayah: ['tingkat', 'induk'],
    getDataPendaftar: ['token'],
    getDetailPendaftar: ['token', 'noReg'],
    getBerkasBase64: ['token', 'noReg', 'kode'],
    updateStatusMassal: ['token', 'noRegs', 'status', 'catatan'],
    getDashboardStats: ['token'],
    exportRekapCsv: ['token', 'filter'],
    getPengaturanAdmin: ['token'],
    simpanPengaturan: ['token', 'patch'],
    listAkun: ['token'],
    buatAkun: ['token', 'data'],
    resetSandiAkun: ['token', 'username'],
    setAktifAkun: ['token', 'username', 'aktif'],
    gantiSandiSendiri: ['token', 'sandiLama', 'sandiBaru'],
    getLogTerbaru: ['token', 'jumlah'],
    getStatusSinkron: ['token'],
    kirimSinkronSekarang: ['token', 'noRegs']
  };
  var TIMEOUT_MS = 120000;   // unggahan berkas pada formulir bisa memakan waktu

  function urlApiSiap() {
    // Sengaja longgar: Google Workspace memakai bentuk
    // https://script.google.com/a/macros/domain-anda/s/..../exec
    // sehingga pola yang terlalu ketat justru menolak URL yang sah.
    var u = (typeof GAS_URL === 'string' ? GAS_URL : '').trim();
    return u !== '' && u.indexOf('PASTE_URL') === -1 && /^https?:\/\/.+\/exec(\?.*)?$/.test(u);
  }

  /**
   * Memanggil backend lewat HTTP.
   *
   * GET hanya dipakai untuk getBootstrap yang tidak membawa data rahasia;
   * sisanya POST agar token sesi dan NIK tidak tercatat di URL, riwayat
   * peramban, maupun header Referer.
   *
   * Content-Type sengaja text/plain: application/json akan memicu preflight
   * OPTIONS yang tidak dilayani Apps Script sehingga permintaan diblokir CORS.
   */
  function rpc(fn, args, opts) {
    opts = opts || {};
    if (!urlApiSiap()) {
      return Promise.reject(new Error(
        'Alamat API belum diisi. Buka berkas js/config.js lalu isi GAS_URL dengan URL /exec dari Apps Script.'));
    }

    var badan = { action: fn };
    (ARG_API[fn] || []).forEach(function (kunci, i) { badan[kunci] = (args || [])[i]; });
    // _fresh: paksa server membaca ulang dari Spreadsheet (tombol Segarkan).
    // _sesudah: aksi baca yang dijalankan server pada eksekusi yang sama,
    //           supaya "simpan lalu muat ulang" cukup satu perjalanan.
    if (opts.fresh) badan._fresh = true;
    if (opts.sesudah) badan._sesudah = opts.sesudah;

    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var jamPutus = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT_MS);

    if (!opts.silent) busy(1);
    var sudahSelesai = false;
    var selesai = function () {
      if (sudahSelesai) return;
      sudahSelesai = true;
      clearTimeout(jamPutus);
      if (!opts.silent) busy(-1);
    };

    var permintaan = (fn === 'getBootstrap' && !opts.fresh)
      ? fetch(GAS_URL + '?action=getBootstrap', { method: 'GET', signal: ctrl && ctrl.signal })
      : fetch(GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(badan),
        signal: ctrl && ctrl.signal
      });

    return permintaan
      .then(function (res) {
        if (!res.ok) throw new Error('Server membalas kode ' + res.status + '.');
        return res.text();
      })
      .then(function (teks) {
        var hasil;
        try {
          hasil = JSON.parse(teks);
        } catch (galat) {
          throw new Error('Balasan server tidak dapat dibaca. Pastikan Web App dipasang dengan akses "Anyone".');
        }
        selesai();
        return hasil;
      })
      .catch(function (err) {
        selesai();
        if (err && err.name === 'AbortError') {
          throw new Error('Server tidak membalas dalam ' + Math.round(TIMEOUT_MS / 1000) +
            ' detik. Periksa koneksi internet Anda, lalu coba lagi.');
        }
        throw new Error((err && err.message) || 'Koneksi ke server gagal.');
      });
  }

  /* Membaca format {success,data,message} dan menangani sesi habis / akses ditolak. */
  function api(fn, args, opts) {
    return rpc(fn, args, opts).then(function (res) {
      if (res && res.success) return res;
      if (res === null || res === undefined) {
        throw new Error('Server tidak mengembalikan data. Muat ulang halaman, lalu coba lagi.');
      }
      throw galatDariBalasan(res);
    });
  }

  /** Satu tempat penerjemah kegagalan, dipakai juga oleh sub-hasil batch. */
  function galatDariBalasan(res) {
    var msg = String((res && res.message) || 'Permintaan gagal.');
    var e = new Error(msg.replace(/^(SESI_HABIS|AKSES_DITOLAK):\s*/, ''));
    // Balasan mentah disimpan supaya penanganan di hulu bisa membedakan
    // "server menolak aksinya" dari "aksinya jalan tapi datanya bermasalah".
    e.balasan = res;
    if (!res || res.message == null || res.message === '') e.tanpaPesan = true;
    if (msg.indexOf('SESI_HABIS:') === 0) { e.silent = true; sessionExpired(e.message); }
    else if (msg.indexOf('AKSES_DITOLAK:') === 0) { e.silent = true; toast(e.message, 'warn', 'Akses ditolak'); }
    return e;
  }

  function sessionExpired(msg) {
    clearSession();
    toast(msg || 'Sesi Anda telah berakhir. Silakan masuk kembali.', 'warn', 'Sesi berakhir');
    navigateTo('login', { force: true });
  }

  /* ---------- Lapisan data (standar gas-scale-turbo2) ---------- */
  //
  // Tiga hal yang dikerjakan lapisan ini:
  //   1. Menampilkan data yang sudah ada seketika, lalu menyegarkannya di latar
  //      (stale-while-revalidate) — pindah menu terasa tanpa jeda.
  //   2. Menggabungkan semua pembacaan pada tik yang sama jadi satu panggilan
  //      'batch', sehingga satu halaman = satu perjalanan ke server.
  //   3. Menolak permintaan kembar: dua klik cepat pada menu yang sama
  //      menumpang satu permintaan, bukan membuat dua.
  //
  // Hasilnya SENGAJA tidak disimpan ke sessionStorage/localStorage. Data ini
  // memuat NIK, tanggal lahir, dan alamat anak-anak; menyimpannya di peramban
  // hanya menambah tempat kebocoran demi penghematan yang kecil saat F5.

  var BACA = {
    getBootstrap: 1, cekSesi: 1, cekStatusPendaftar: 1, getDataPendaftar: 1,
    getDetailPendaftar: 1, getDashboardStats: 1, getPengaturanAdmin: 1,
    listAkun: 1, getLogTerbaru: 1, getStatusSinkron: 1
  };
  var BATCH_MAKS = 10;

  var Data = {
    isi: {}, terbang: {}, antre: null, epoch: 0, SEGAR: 30000,

    kunci: function (fn, args) { return fn + '|' + JSON.stringify(args || []); },

    /**
     * Membaca data. Bila sudah ada dan belum basi, kembalikan seketika dan
     * segarkan di latar; opts.saatSegar dipanggil bila hasil latar berbeda.
     * opts.paksa menembus semua cache, termasuk cache di server (_fresh).
     */
    ambil: function (fn, args, opts) {
      opts = opts || {};
      var k = this.kunci(fn, args), e = this.isi[k];
      if (e && !opts.paksa && !e.basi) {
        if (Date.now() - e.t > (opts.ttl || this.SEGAR)) this._jaringan(fn, args, k, true, opts);
        return Promise.resolve(e.d);
      }
      return this._jaringan(fn, args, k, false, opts);
    },

    _jaringan: function (fn, args, k, latar, opts) {
      var self = this, ep = this.epoch;
      if (this.terbang[k] && !opts.paksa) return this.terbang[k];
      var pr = this._antre(fn, args, latar || !!opts.silent, !!opts.paksa)
        .then(function (res) {
          delete self.terbang[k];
          // Hasil latar yang berangkat sebelum sebuah penyimpanan sudah usang.
          if (latar && ep !== self.epoch) return res;
          var lama = self.isi[k];
          self.isi[k] = { d: res, t: Date.now() };
          if (latar && opts.saatSegar &&
              JSON.stringify(lama && lama.d && lama.d.data) !== JSON.stringify(res && res.data)) {
            try { opts.saatSegar(res); } catch (e2) { /* jangan sampai menggagalkan muat */ }
          }
          return res;
        }, function (err) {
          delete self.terbang[k];
          if (latar) return null;      // kegagalan penyegaran latar tidak mengganggu layar
          throw err;
        });
      this.terbang[k] = pr;
      return pr;
    },

    _antre: function (fn, args, diam, paksa) {
      var self = this;
      return new Promise(function (ok, gagal) {
        if (!self.antre) { self.antre = []; setTimeout(function () { self._kirim(); }, 0); }
        self.antre.push({ fn: fn, args: args, ok: ok, gagal: gagal, diam: diam, paksa: paksa });
      });
    },

    _kirim: function () {
      var q = this.antre; this.antre = null;
      if (!q || !q.length) return;

      // Permintaan _fresh dikirim sendiri-sendiri: ia sengaja menembus cache.
      var sendiri = q.filter(function (j) { return j.paksa || j.fn === 'getBootstrap'; });
      var gabung = q.filter(function (j) { return !j.paksa && j.fn !== 'getBootstrap'; });

      sendiri.forEach(function (j) {
        api(j.fn, j.args, { silent: j.diam, fresh: j.paksa }).then(j.ok, j.gagal);
      });

      while (gabung.length) {
        var paket = gabung.splice(0, BATCH_MAKS);
        if (paket.length === 1) {
          var j1 = paket[0];
          api(j1.fn, j1.args, { silent: j1.diam }).then(j1.ok, j1.gagal);
          continue;
        }
        (function (paket) {
          var calls = paket.map(function (j) {
            var o = { action: j.fn };
            (ARG_API[j.fn] || []).forEach(function (nama, i) {
              if (nama !== 'token') o[nama] = (j.args || [])[i];
            });
            return o;
          });
          api('batch', [S.token, calls], { silent: paket.every(function (j) { return j.diam; }) })
            .then(function (res) {
              var hasil = (res && res.data) || [];
              paket.forEach(function (j, i) {
                var r = hasil[i];
                if (r && r.success) j.ok(r);
                else j.gagal(galatDariBalasan(r));
              });
            }, function (err) { paket.forEach(function (j) { j.gagal(err); }); });
        })(paket);
      }
    },

    /**
     * Dipanggil setelah menyimpan. Seluruh cache ditandai basi, dan hasil
     * pembacaan yang dititipkan lewat _sesudah langsung mengisi cache — jadi
     * layar terbarui tanpa perjalanan kedua, dan orang yang baru menekan
     * Simpan tidak pernah melihat data lamanya sendiri.
     */
    setelahTulis: function (diminta, hasil) {
      this.epoch++;
      var isi = this.isi, self = this;
      Object.keys(isi).forEach(function (k) { isi[k].basi = true; });
      (hasil || []).forEach(function (r, i) {
        var q = diminta && diminta[i];
        if (r && r.success && q) self.isi[self.kunci(q[0], q[1] || [])] = { d: r, t: Date.now() };
      });
    },

    kosongkan: function () { this.isi = {}; this.terbang = {}; this.epoch++; },

    /** Ambil lebih dulu saat peramban senggang, atau segera bila user berniat. */
    prefetch: function (daftar, segera) {
      var self = this;
      var kerja = function () {
        daftar.forEach(function (x) {
          var k = self.kunci(x[0], x[1] || []);
          if (!self.isi[k] && !self.terbang[k]) {
            self._jaringan(x[0], x[1] || [], k, true, { silent: true });
          }
        });
      };
      if (segera) kerja();
      else if (window.requestIdleCallback) requestIdleCallback(kerja, { timeout: 2500 });
      else setTimeout(kerja, 900);
    }
  };

  /** Data yang dibutuhkan tiap halaman panel — dipakai render DAN prefetch,
   *  supaya yang diambil lebih dulu persis yang nanti dipakai. */
  function dataHalaman(id) {
    switch (id) {
      case 'dashboard':  return [['getDashboardStats', [S.token]]];
      case 'data':
      case 'verifikasi':
      case 'rekap':      return [['getDataPendaftar', [S.token]]];
      case 'pengaturan': return [['getPengaturanAdmin', [S.token]]];
      case 'akun':       return [['listAkun', [S.token]], ['getLogTerbaru', [S.token, 30]]];
      case 'sinkron':    return [['getStatusSinkron', [S.token]]];
      default:           return [];
    }
  }

  /* ---------- Sesi ---------- */
  function saveSession(token, user, remember) {
    S.token = token; S.user = user;
    try {
      if (remember) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* penyimpanan diblokir: sesi tetap di memori */ }
    renderPanelNav();
  }
  function clearSession() {
    S.token = null; S.user = null; S.cache = {}; S.sel = {};
    Data.kosongkan();                 // cache pengguna sebelumnya tidak boleh tertinggal
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* abaikan */ }
    renderPanelNav();
  }

  /* Ikon yang namanya dirangkai saat program berjalan, bukan ditulis di markup.
     Didaftarkan di sini supaya pemeriksa sprite tahu keduanya harus ada. */
  var IKON_DINAMIS = ['matahari', 'bulan', 'menu', 'tutup', 'dokumen', 'mata'];

  /** Menukar ikon pada elemen SVG <use>; dipakai tombol tema dan tombol menu. */
  function gantiIkon(elemen, nama) {
    (elemen || []).forEach(function (el) {
      if (!el) return;
      var use = el.tagName === 'use' ? el : el.querySelector('use');
      if (use) use.setAttribute('href', '#i-' + nama);
    });
  }

  /* ---------- Tema terang / gelap ---------- */
  function setTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* abaikan */ }
    gantiIkon($$('[data-ikon-tema]'), t === 'dark' ? 'matahari' : 'bulan');
  }
  function toggleTheme() {
    setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  }
  function initTheme() {
    // Tema bawaan aplikasi adalah TERANG.
    // Preferensi gelap pada sistem operasi sengaja tidak diikuti, supaya
    // tampilan pertama sama bagi semua pendaftar. Pilihan yang pernah
    // disimpan pengguna lewat tombol tema tetap dihormati.
    var t = null;
    try { t = localStorage.getItem(THEME_KEY); } catch (e) { /* abaikan */ }
    setTheme(t === 'dark' ? 'dark' : 'light');
  }

  /* CTA tempel di beranda baru muncul setelah tombol di hero tergulir keluar
     layar, supaya pengunjung tidak melihat dua pasang tombol yang sama. */
  var pengamatCta = null;
  function aturCtaTempel() {
    var bar = $('#ctaSticky');
    var acuan = $('#view-beranda .hero .btn-row');
    if (!bar || !acuan) return;
    if (typeof IntersectionObserver === 'undefined') { bar.classList.add('is-open'); return; }
    if (pengamatCta) pengamatCta.disconnect();
    pengamatCta = new IntersectionObserver(function (entri) {
      bar.classList.toggle('is-open', !entri[0].isIntersecting);
    }, { threshold: 0 });
    pengamatCta.observe(acuan);
  }

  /* ---------- Mode tampilan & navigasi SPA ---------- */
  function setMode(mode) {
    var panel = mode === 'panel';
    document.body.setAttribute('data-mode', mode);
    show($('#siteHeader'), !panel);
    show($('#siteFooter'), !panel);
    show($('#panelSidebar'), panel);
    show($('#panelTopbar'), panel);
    $('#main').classList.toggle('panel-main', panel);
    document.body.classList.toggle('is-petugas', panel);
  }

  /* Satu-satunya cara berpindah halaman. Tidak ada reload, tidak ada ?page=. */
  /* Judul tiap layar untuk app bar. Beranda sengaja kosong: di sana app bar
     menampilkan merek, seperti layar awal aplikasi ponsel pada umumnya. */
  var JUDUL_LAYAR = {
    beranda: '',
    alur: 'Alur Pendaftaran',
    formulir: 'Formulir Pendaftaran',
    cek: 'Cek Status',
    login: 'Login Panitia',
    sukses: 'Pendaftaran Terkirim'
  };

  function aturAppBar(name, menuPanel) {
    var judul = menuPanel ? menuPanel.label : JUDUL_LAYAR[name];
    if (judul === undefined) judul = '';
    setText('#abJudul', judul);
    document.body.classList.toggle('pakai-judul', !!judul);
  }

  function navigateTo(name, opts) {
    opts = opts || {};
    if (name === 'login' && S.token && !opts.force) name = 'dashboard';
    var isPanel = PANEL_IDS.indexOf(name) !== -1;
    if (isPanel) {
      if (!S.token) {
        if (!opts.silent) toast('Silakan masuk terlebih dahulu.', 'warn');
        name = 'login'; isPanel = false;
      } else {
        var menu = PANEL_MENU.filter(function (m) { return m.id === name; })[0];
        if (menu && S.user && menu.peran.indexOf(S.user.peran) === -1) {
          toast('Menu ini tidak tersedia untuk peran Anda.', 'warn', 'Akses ditolak');
          return;
        }
      }
    }
    if (name === 'sukses' && !S.lastResult) name = 'beranda';

    Object.keys(VIEW_IDS).forEach(function (k) { show($('#' + VIEW_IDS[k]), k === name); });
    setMode(isPanel ? 'panel' : 'public');

    $$('.nav-tab').forEach(function (b) {
      if (b.getAttribute('data-nav') === name) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    $$('#panelNav [data-view]').forEach(function (b) {
      if (b.getAttribute('data-view') === name) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    var menuAktif = PANEL_MENU.filter(function (m) { return m.id === name; })[0];
    setText('#panelTitle', menuAktif ? menuAktif.label : '');
    document.title = (menuAktif ? menuAktif.label + ' · ' : '') + 'PPDB An-Nur Tebing Suluh';

    document.body.setAttribute('data-view', name);
    aturAppBar(name, menuAktif);
    closeNav();
    closePanelNav();
    S.current = name;
    if (!opts.noScroll) window.scrollTo(0, 0);
    $('#main').focus({ preventScroll: true });
    if (ENTER[name]) ENTER[name](opts);
  }

  /* ---------- Menu publik (mobile) & panel ---------- */
  function toggleNav() {
    var open = $('#mainNav').classList.toggle('is-open');
    var b = $('#navToggle');
    b.setAttribute('aria-expanded', String(open));
    b.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
    gantiIkon([b], open ? 'tutup' : 'menu');
  }
  function closeNav() {
    var nav = $('#mainNav');
    if (!nav || !nav.classList.contains('is-open')) return;
    nav.classList.remove('is-open');
    var b = $('#navToggle');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', 'Buka menu');
    gantiIkon([b], 'menu');
  }
  function togglePanelNav() {
    var open = $('#panelSidebar').classList.toggle('is-open');
    $('#panelOverlay').classList.toggle('is-open', open);
  }
  function closePanelNav() {
    $('#panelSidebar').classList.remove('is-open');
    $('#panelOverlay').classList.remove('is-open');
  }

  /* ---------- Modal ---------- */
  function openModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    S.opener = document.activeElement;
    m.hidden = false;
    m.classList.add('is-open');
    setTimeout(function () {
      var f = m.querySelector('input:not([type=hidden]), select, textarea');
      if (f) f.focus();
    }, 40);
  }
  function closeModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    m.classList.remove('is-open');
    m.hidden = true;
    if (id === 'modalConfirm' && S.confirmResolve) {
      var r = S.confirmResolve; S.confirmResolve = null; r(false);
    }
    if (id === 'modalPreview' && S.previewUrl) {
      URL.revokeObjectURL(S.previewUrl); S.previewUrl = null;
      $('#previewBody').innerHTML = '';
    }
    if (S.opener && S.opener.focus) { try { S.opener.focus(); } catch (e) { /* abaikan */ } }
    S.opener = null;
  }
  function confirmDialog(judul, teks, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      if (S.confirmResolve) S.confirmResolve(false);
      S.confirmResolve = resolve;
      setText('#confirmTitle', judul);
      setText('#confirmText', teks);
      var yes = $('#confirmYes');
      yes.textContent = opts.label || 'Ya, lanjutkan';
      yes.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      openModal('modalConfirm');
    });
  }
  function openPreview(judul, base64, mime, nama) {
    var blob = b64ToBlob(base64, mime);
    if (S.previewUrl) URL.revokeObjectURL(S.previewUrl);
    var url = URL.createObjectURL(blob);
    S.previewUrl = url;
    setText('#previewTitle', judul);
    var body = $('#previewBody');
    if (/^image\//.test(mime)) body.innerHTML = '<img alt="' + esc(judul) + '" src="' + url + '">';
    else if (mime === 'application/pdf') body.innerHTML = '<iframe title="' + esc(judul) + '" src="' + url + '"></iframe>';
    else body.innerHTML = '<p class="muted">Pratinjau tidak tersedia untuk format ini. Gunakan tombol Unduh.</p>';
    $('#previewDownload').onclick = function () { unduhBlob(blob, nama); };
    openModal('modalPreview');
  }

  /* Tombol Esc menutup modal / menu; Tab terkurung di dalam modal yang terbuka. */
  document.addEventListener('keydown', function (e) {
    var open = $$('.modal-ui.is-open');
    if (e.key === 'Escape') {
      if (open.length) { closeModal(open[open.length - 1].id); return; }
      closePanelNav();
      closeNav();
      return;
    }
    if (e.key === 'Tab' && open.length) {
      var m = open[open.length - 1];
      var f = $$('button, input, select, textarea, a[href]', m).filter(function (x) { return !x.disabled && x.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });


  /* ============ BAGIAN PUBLIK ============ */

  var KAT_LABEL = {
    MUKIM: 'MUKIM — Asrama (tinggal di pesantren)',
    NONMUKIM: 'NONMUKIM — Rumah sendiri (pulang-pergi)'
  };
  var STEP_FIELDS = { 2: ['namaSantri', 'nik', 'nisn', 'tempatLahir', 'tanggalLahir', 'alamatJalan', 'rt', 'rw', 'provinsi', 'kabupaten', 'kecamatan', 'desa', 'desaManual', 'noWa'], 3: ['namaAyah', 'namaIbu'], 4: ['asalSekolah', 'email'] };

  function normWa(v) {
    var d = digits(v);
    if (d.indexOf('0') === 0) d = d.slice(1);
    if (d.indexOf('62') === 0) d = d.slice(2);
    return d;
  }
  /**
   * Menormalkan tanggal menjadi YYYY-MM-DD.
   * Menerima '2012-04-05', '05/04/2012', '5-4-2012'. Mengembalikan '' bila
   * tidak lengkap atau tanggalnya tidak ada (mis. 31 Februari).
   * Berguna untuk peramban lama yang tidak mendukung input type="date".
   */
  function toIsoDate(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    var th, bl, tg;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      th = Number(s.slice(0, 4)); bl = Number(s.slice(5, 7)); tg = Number(s.slice(8, 10));
    } else {
      var m = s.match(/^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4})$/);
      if (!m) return '';
      tg = Number(m[1]); bl = Number(m[2]); th = Number(m[3]);
    }
    if (bl < 1 || bl > 12 || tg < 1 || tg > 31) return '';
    var d = new Date(th, bl - 1, tg);
    if (isNaN(d.getTime()) || d.getFullYear() !== th || d.getMonth() + 1 !== bl || d.getDate() !== tg) return '';
    return th + '-' + ('0' + bl).slice(-2) + '-' + ('0' + tg).slice(-2);
  }
  /** Pesan galat boleh berupa teks tetap atau fungsi yang menilai isian. */
  function pesanAturan(rule, v) {
    return typeof rule.msg === 'function' ? rule.msg(v) : rule.msg;
  }
  function ageYears(iso) {
    var l = new Date(iso + 'T00:00:00'), n = new Date();
    var u = n.getFullYear() - l.getFullYear();
    var m = n.getMonth() - l.getMonth();
    if (m < 0 || (m === 0 && n.getDate() < l.getDate())) u--;
    return u;
  }
  function fmtKB(n) {
    return n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
  }
  function setDisp(el, on) { if (el) el.style.display = on ? 'block' : 'none'; }

  /* Aturan validasi klien (cerminan validasi server di Kode.gs). */
  var FIELD_RULES = {
    namaSantri: { test: function (v) { var n = v.trim().length; return n >= 3 && n <= 100; }, msg: 'Nama lengkap wajib diisi (3–100 karakter).' },
    nik: { test: function (v) { return /^\d{16}$/.test(v.trim()); }, msg: 'NIK harus tepat 16 digit angka.' },
    nisn: { test: function (v) { return v.trim() === '' || /^\d{10}$/.test(v.trim()); }, msg: 'NISN harus 10 digit atau dikosongkan.' },
    tempatLahir: { test: function (v) { return v.trim().length >= 2; }, msg: 'Tempat lahir wajib diisi.' },
    tanggalLahir: {
      test: function (v) {
        var iso = toIsoDate(v);
        if (!iso) return false;
        var u = ageYears(iso);
        return u >= 5 && u <= 60;
      },
      msg: function (v) {
        var s = String(v == null ? '' : v).trim();
        if (!s) return 'Tanggal lahir wajib diisi lengkap: tanggal, bulan, dan tahun.';
        var iso = toIsoDate(s);
        if (!iso) return 'Tanggal lahir belum lengkap atau tanggalnya tidak ada. Contoh penulisan: 05/04/2012.';
        var u = ageYears(iso);
        if (u < 0) return 'Tanggal lahir tidak boleh melewati hari ini.';
        if (u < 5) return 'Usia calon santri terbaca ' + u + ' tahun. Periksa kembali tahun kelahirannya.';
        if (u > 60) return 'Usia calon santri terbaca ' + u + ' tahun, melebihi batas pendaftaran. Periksa kembali tahun kelahirannya.';
        return 'Tanggal lahir tidak valid.';
      }
    },
    alamatJalan: { test: function (v) { return v.trim().length >= 4; }, msg: 'Isi nama jalan atau dusun (minimal 4 karakter).' },
    rt: { test: function (v) { return v.trim() === '' || /^\d{1,3}$/.test(v.trim()); }, msg: 'RT berupa angka, maksimal 3 digit.' },
    rw: { test: function (v) { return v.trim() === '' || /^\d{1,3}$/.test(v.trim()); }, msg: 'RW berupa angka, maksimal 3 digit.' },
    provinsi: { test: function (v) { return v.trim() !== ''; }, msg: 'Pilih provinsi.' },
    kabupaten: { test: function (v) { return v.trim() !== ''; }, msg: 'Pilih kabupaten atau kota.' },
    kecamatan: { test: function (v) { return v.trim() !== ''; }, msg: 'Pilih kecamatan.' },
    desa: {
      test: function (v) {
        // Memilih "tidak ada di daftar" belum cukup: nama desanya tetap
        // harus ditulis pada isian yang muncul.
        if (v === '__lain__') {
          var m = $('#desaManual');
          return !!(m && m.value.trim().length >= 2);
        }
        return v.trim() !== '';
      },
      msg: 'Pilih desa atau kelurahan.'
    },
    desaManual: { test: function (v) {
      var sel = $('#desa');
      if (!sel || sel.value !== '__lain__') return true;
      return v.trim().length >= 2;
    }, msg: 'Isi nama desa atau kelurahan.' },
    noWa: { test: function (v) { return /^8\d{7,11}$/.test(normWa(v)); }, msg: 'Nomor WhatsApp tidak valid (contoh: 812xxxxxxx).' },
    namaAyah: { test: function (v) { return v.trim().length >= 3; }, msg: 'Nama ayah wajib diisi.' },
    namaIbu: { test: function (v) { return v.trim().length >= 3; }, msg: 'Nama ibu wajib diisi.' },
    asalSekolah: { test: function (v) { return v.trim().length >= 3; }, msg: 'Asal sekolah wajib diisi.' },
    email: { test: function (v) { return v.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()); }, msg: 'Format email tidak valid.' }
  };

  function markField(el, bad, msg) {
    if (!el) return;
    var box = el.closest('[data-field]') || el.closest('.field');
    if (box) {
      box.classList.toggle('is-invalid', !!bad);
      var sp = box.querySelector('.field-error');
      if (sp && msg) sp.textContent = msg;
    }
    if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
  }
  function markUpload(kode, bad) {
    var box = $('.upload-box[data-berkas="' + kode + '"]');
    if (box) box.classList.toggle('is-miss', !!bad);
  }
  function getRadio(name) {
    var el = document.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }

  /* ---------- Beranda & kuota ---------- */
  function renderBeranda(cfg) {
    var terisi = cfg.terisi || { jenjang: {}, jurusan: {} };
    $('#berandaJenjang').innerHTML = (cfg.jenjang || []).map(function (j) {
      var t = terisi.jenjang[j.kode] || 0;
      var jur = (j.jurusan || []).map(function (x) {
        return kuotaBar(terisi.jurusan[j.kode + '|' + x.kode] || 0, x.kuota, x.kode + ' · ' + x.nama);
      }).join('');
      var penuh = j.kuota > 0 && t >= j.kuota;
      var kat = (j.kategori || []).join(' & ');
      var jurKode = (j.jurusan || []).map(function (x) { return x.kode; }).join(' & ');
      return '<article class="jenjang-card' + (j.kode === 'SMK' ? ' is-featured' : '') + '">' +
        '<div class="btn-row" style="justify-content:space-between">' +
        '<span class="chip ok">' + esc(j.kode) + '</span>' +
        '<span class="chip ' + (penuh ? 'miss' : 'opt') + '">' + (penuh ? 'KUOTA PENUH' : 'KUOTA TERSEDIA') + '</span>' +
        '</div>' +
        '<h3>' + esc(j.nama) + '</h3>' +
        '<p class="small muted" style="margin:0">' + esc(j.deskripsi) + '</p>' +
        kuotaBar(t, j.kuota, 'Kuota penerimaan') +
        '<div class="facts">' +
        '<div><span>Pilihan tinggal</span><strong>' + esc(kat || '—') + '</strong></div>' +
        (jurKode ? '<div><span>Kompetensi keahlian</span><strong>' + esc(jurKode) + '</strong></div>' : '') +
        '<div><span>Berkas wajib</span><strong>3 dokumen digital</strong></div>' +
        '</div>' + jur +
        '<div class="btn-row" style="margin-top:auto">' +
        '<button class="btn btn-block ' + (j.kode === 'SMK' ? 'btn-primary' : '') + '" type="button" data-action="daftar-jenjang" data-jenjang="' + esc(j.kode) + '">' +
        'Daftar ' + esc(j.kode) + ' <svg class="ic" aria-hidden="true"><use href="#i-kanan"></use></svg></button>' +
        '</div></article>';
    }).join('') || '<div class="empty"><svg class="ic" aria-hidden="true"><use href="#i-info"></use></svg><p>Belum ada jenjang yang dibuka.</p></div>';
  }

  /**
   * Ringkasan kuota di beranda: satu baris per jenjang.
   *
   * Yang ditampilkan adalah angka yang paling sering ditanyakan wali santri.
   * Ketika sisa kursi tinggal sedikit, baris itu berubah oranye dan menyebut
   * sisanya secara langsung ("sisa 12") — bukan rasio yang harus dihitung
   * sendiri, karena justru sisa itulah yang menentukan keputusan mereka.
   */
  function renderKuotaRingkas(cfg) {
    var kotak = $('#berandaKuota');
    if (!kotak) return;
    var terisi = (cfg.terisi || {}).jenjang || {};
    var baris = (cfg.jenjang || []).map(function (j) {
      var t = Number(terisi[j.kode]) || 0;
      var kuota = Number(j.kuota) || 0;
      var pct = kuota > 0 ? Math.min(100, Math.round((t / kuota) * 100)) : 0;
      var sisa = Math.max(0, kuota - t);
      var genting = kuota > 0 && (sisa <= 15 || pct >= 85);
      var jur = (j.jurusan || []).map(function (x) { return x.kode; }).join(' & ');
      var kanan = kuota > 0
        ? (genting ? 'sisa ' + sisa : t + ' / ' + kuota)
        : t + ' terdaftar';
      return '<div class="kk-baris' + (genting ? ' is-genting' : '') + '">' +
        '<div class="kk-head">' +
          '<span class="kk-nama">' + esc(j.kode) +
            (jur ? ' <span class="kk-jur">· ' + esc(jur) + '</span>' : '') + '</span>' +
          '<span class="kk-angka mono">' + esc(kanan) + '</span>' +
        '</div>' +
        '<div class="kk-track"><span style="width:' + pct + '%"></span></div>' +
      '</div>';
    }).join('');
    kotak.innerHTML = baris || '<p class="muted" style="margin:0;font-size:13px">Belum ada jenjang yang dibuka.</p>';
  }

  /**
   * Menampilkan sisa hari sampai pendaftaran ditutup.
   *
   * Angkanya datang dari server (cfg.sisaHari), bukan dihitung di sini: jam
   * perangkat wali santri sering meleset, dan hitung mundur yang salah soal
   * tenggat lebih menyesatkan daripada tidak ada hitung mundur sama sekali.
   */
  function renderTenggat(cfg, buka) {
    var kotak = $('#tenggat');
    if (!kotak) return;
    var sisa = cfg && cfg.sisaHari;
    // null = admin belum mengisi tanggal tutup. Jangan karang tenggat sendiri.
    if (!buka || sisa === null || sisa === undefined) { kotak.hidden = true; return; }

    kotak.hidden = false;
    kotak.classList.toggle('is-mendesak', sisa <= 7);
    setText('#tenggatAngka', sisa === 0 ? '!' : String(sisa));
    setText('#tenggatLabel', sisa === 0 ? 'hari terakhir' : 'hari lagi');
    // cfg.gelombang adalah teks bebas yang diisi admin dan biasanya sudah
    // memuat kata "Gelombang", jadi dipakai apa adanya.
    setText('#tenggatGelombang', String(cfg.gelombang || '').trim() || 'Pendaftaran berjalan');
    var tg = $('#tenggatTanggal');
    if (tg) {
      tg.innerHTML = cfg.tanggalTutup
        ? 'Ditutup <strong>' + esc(tanggalPanjang(cfg.tanggalTutup)) + '</strong> pukul 23.59 WIB'
        : 'Pendaftaran akan ditutup';
    }
  }

  var BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  function tanggalPanjang(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!m) return String(iso || '');
    return Number(m[3]) + ' ' + BULAN_ID[Number(m[2]) - 1] + ' ' + m[1];
  }

  function renderPublicShell(cfg) {
    S.cfg = cfg;
    var buka = !!cfg.pendaftaranBuka;
    setText('#statusPendaftaran', (buka ? 'Tahun ajaran ' : 'Ditutup · T.A. ') + cfg.tahunAjaran);
    $('#statusPendaftaran').classList.toggle('is-closed', !buka);
    setText('#headerStatus', buka ? 'STATUS: ONLINE' : 'STATUS: TUTUP');
    setText('#panelTA', cfg.tahunAjaran);
    setText('#ftNama', cfg.namaInstansi);
    setText('#ftAlamat', cfg.alamat);
    setText('#ftTelp', cfg.telp);
    setText('#ftEmail', cfg.email);
    setText('#ftVersi', cfg.versi);
    $('#footerJadwal').innerHTML = (cfg.jadwalValidasi || []).map(function (j) {
      return '<div class="jadwal-row"><span>' + esc(j.hari) + '</span><span class="mono">' + esc(j.jam) + '</span></div>';
    }).join('');
    renderTenggat(cfg, buka);
    setText('#annTelp', cfg.telp);
    setText('#annText', buka
      ? 'Penerimaan Santri & Siswa Baru T.A. ' + cfg.tahunAjaran + ' Telah Dibuka'
      : 'Pendaftaran T.A. ' + cfg.tahunAjaran + ' Sudah Ditutup');
    var wa = normWa(cfg.waHotline);
    if ($('#btnWaHotline')) $('#btnWaHotline').href = wa ? 'https://wa.me/62' + wa : '#';
    var hot = $('#berandaHotline');
    if (hot && cfg.telp) { hot.textContent = cfg.telp; hot.href = 'tel:' + String(cfg.telp).replace(/[^\d+]/g, ''); }
    renderKuotaRingkas(cfg);
    renderBeranda(cfg);
  }

  /* ---------- Formulir: pilihan jenjang, jurusan, status ---------- */
  function renderJenjangChoices() {
    var cfg = S.cfg;
    if (!cfg) return;
    var terisi = cfg.terisi || { jenjang: {}, jurusan: {} };
    $('#jenjangGrid').innerHTML = (cfg.jenjang || []).map(function (j) {
      var t = terisi.jenjang[j.kode] || 0;
      var penuh = j.kuota > 0 && t >= j.kuota;
      var sisa = Math.max(0, (j.kuota || 0) - t);
      // Sisa kursi ditaruh di kanan sebagai angka, bukan dilebur ke dalam
      // kalimat: itu yang dibandingkan wali santri antar jenjang.
      var kanan = penuh ? 'penuh' : (j.kuota > 0 ? 'sisa ' + sisa : 'tanpa batas');
      var genting = !penuh && j.kuota > 0 && sisa <= 15;
      return '<label class="choice c-baris' + (penuh ? ' is-penuh' : '') + '">' +
        '<input type="radio" name="jenjang" value="' + esc(j.kode) + '"' + (penuh ? ' disabled' : '') + '>' +
        '<span class="c-utama">' +
          '<span class="c-title">' + esc(j.nama) + '</span>' +
          '<span class="c-sub">' + esc(j.deskripsi || ((j.jurusan || []).map(function (x) { return x.kode; }).join(' & ') || 'Program reguler')) + '</span>' +
        '</span>' +
        '<span class="c-kanan mono' + (genting || penuh ? ' is-genting' : '') + '">' + esc(kanan) + '</span></label>';
    }).join('');
    var jur = [];
    (cfg.jenjang || []).forEach(function (j) {
      (j.jurusan || []).forEach(function (x) {
        var t2 = terisi.jurusan[j.kode + '|' + x.kode] || 0;
        var penuh2 = x.kuota > 0 && t2 >= x.kuota;
        var sub2 = penuh2 ? 'Kuota penuh' : (x.kuota > 0 ? 'Sisa ' + (x.kuota - t2) + ' kursi' : 'Tanpa batas kuota');
        jur.push('<label class="choice c-jurusan' + (penuh2 ? ' is-penuh' : '') + '">' +
          '<input type="radio" name="jurusan" value="' + esc(x.kode) + '"' + (penuh2 ? ' disabled' : '') + '>' +
          '<span class="c-title">' + esc(x.kode) + '</span>' +
          '<span class="c-sub">' + esc(sub2) + '</span></label>');
      });
    });
    $('#jurusanGrid').innerHTML = jur.join('');
  }

  function toggleJurusan() {
    show($('#jurusanWrap'), getRadio('jenjang') === 'SMK');
  }

  function applyChoices(src) {
    ['jenjang', 'jurusan'].forEach(function (n) {
      if (!src[n]) return;
      var el = document.querySelector('input[name="' + n + '"][value="' + src[n] + '"]');
      if (el && !el.disabled) el.checked = true;
    });
    toggleJurusan();
  }

  function renderClosedState() {
    var form = $('#formDaftar');
    var box = $('#wizClosed');
    if (!box) {
      box = document.createElement('div');
      box.id = 'wizClosed';
      box.className = 'note-box';
      box.setAttribute('role', 'status');
      form.parentNode.insertBefore(box, form);
    }
    var tutup = !S.cfg.pendaftaranBuka;
    box.hidden = !tutup;
    box.innerHTML = tutup ? '<span class="eyebrow">Pendaftaran ditutup</span>' + esc(S.cfg.pesanTutup || 'Pendaftaran sedang ditutup.') : '';
    // btnNext tidak disetel di sini: keadaannya milik perbaruiTombolLanjut(),
    // yang juga memperhitungkan berkas yang belum lengkap. Dua tempat yang
    // menulis properti yang sama membuat yang terakhir berjalan menang.
    $('#btnSubmit').disabled = tutup;
    perbaruiTombolLanjut();
  }

  /* ---------- Wizard 6 langkah ---------- */
  /**
   * Bilah langkah bersegmen: satu ruas per langkah.
   *
   * Nama langkah pindah ke kepala layar ("Langkah 2 dari 6 · Biodata") karena
   * enam label tidak pernah muat terbaca pada layar 360px. Ruas yang sudah
   * dilewati tetap bisa diklik untuk kembali memeriksa isian.
   */
  function renderStepper() {
    var seg = WIZ_LABELS.map(function (l, i) {
      var n = i + 1;
      var lewat = n <= S.step;
      var bisa = n <= (S.maxStep || 1);
      return '<button type="button" class="seg' + (lewat ? ' is-lewat' : '') + '"' +
        ' data-wiz="' + n + '"' + (bisa ? '' : ' disabled') +
        (n === S.step ? ' aria-current="step"' : '') +
        ' aria-label="Langkah ' + n + ': ' + esc(l) + '"></button>';
    }).join('');
    $('#wizStepper').innerHTML = seg;
    setText('#formLangkahSub', 'Langkah ' + S.step + ' dari 6 · ' + WIZ_LABELS[S.step - 1]);
  }

  /* Label tombol menyebut apa yang ada di langkah berikutnya, bukan nomornya */
  var LABEL_LANJUT = ['Lanjut ke biodata', 'Lanjut ke data wali', 'Lanjut ke asal sekolah', 'Lanjut ke berkas', 'Lanjut ke pemeriksaan'];

  /**
   * Menyesuaikan tombol lanjut dengan keadaan langkah berkas.
   *
   * Ketika berkas wajib belum lengkap, tombol tidak sekadar dimatikan: ia
   * menyebut berkas mana yang kurang. Tombol mati tanpa penjelasan adalah
   * jalan buntu — wali santri tidak tahu apa yang harus diperbaiki.
   */
  function perbaruiTombolLanjut() {
    var b = $('#btnNext');
    if (!b) return;
    var tutup = !!(S.cfg && !S.cfg.pendaftaranBuka);
    if (tutup) { b.disabled = true; return; }
    if (S.step !== 5) { b.disabled = false; return; }
    var NAMA = { KK: 'Kartu Keluarga', KTP: 'KTP orang tua', SKL: 'ijazah atau SKL' };
    var kurang = ['KK', 'KTP', 'SKL'].filter(function (k) { return !S.berkas[k]; });
    b.disabled = kurang.length > 0;
    b.innerHTML = kurang.length
      ? 'Lengkapi ' + esc(NAMA[kurang[0]]) + ' dulu'
      : 'Lanjut ke pemeriksaan <svg class="ic" aria-hidden="true"><use href="#i-kanan"></use></svg>';
  }

  function wizGoto(n) {
    S.step = Math.max(1, Math.min(6, n));
    S.maxStep = Math.max(S.maxStep || 1, S.step);
    $$('#formDaftar .wiz-step').forEach(function (fs) {
      var on = Number(fs.getAttribute('data-step')) === S.step;
      fs.hidden = !on;
      fs.style.display = on ? '' : 'none';
    });
    renderStepper();
    show($('#btnPrev'), S.step > 1);
    show($('#btnNext'), S.step < 6);
    show($('#btnSubmit'), S.step === 6);
    if (S.step < 6) {
      $('#btnNext').innerHTML = esc(LABEL_LANJUT[S.step - 1] || 'Lanjut') +
        ' <svg class="ic" aria-hidden="true"><use href="#i-kanan"></use></svg>';
    }
    perbaruiTombolLanjut();
    if (S.step === 6) renderReview();
    if (S.cfg) renderClosedState();
    var h = $('#formDaftar .wiz-step[data-step="' + S.step + '"] h2');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }

  function validateStep(step, focus) {
    var ok = true, first = null;
    if (step === 1) {
      var jen = getRadio('jenjang');
      setDisp($('#jenjangErr .field-error'), !jen);
      if (!jen) { ok = false; first = $('#jenjangGrid input'); }
      if (jen === 'SMK') {
        var jur = getRadio('jurusan');
        setDisp($('#jurusanErr'), !jur);
        if (!jur) { ok = false; if (!first) first = $('#jurusanGrid input'); }
      }
      var kat = getRadio('kategori');
      setDisp($('#kategoriErr'), !kat);
      if (!kat) { ok = false; if (!first) first = $('input[name="kategori"]'); }
    } else if (step === 5) {
      ['KK', 'KTP', 'SKL'].forEach(function (k) {
        var miss = !S.berkas[k];
        markUpload(k, miss);
        if (miss) { ok = false; if (!first) first = $('#file' + k); }
      });
    } else if (step === 6) {
      var s = $('#setujuPernyataan');
      setDisp($('#setujuErr'), !s.checked);
      if (!s.checked) { ok = false; first = s; }
    } else {
      (STEP_FIELDS[step] || []).forEach(function (n) {
        var el = $('#formDaftar [name="' + n + '"]');
        var aturan = FIELD_RULES[n];
        var bad = !aturan.test(el.value);
        markField(el, bad, pesanAturan(aturan, el.value));
        if (bad) { ok = false; if (!first) first = el; }
      });
      if (step === 2) {
        var jkEl = $('#formDaftar input[name="jenisKelamin"]');
        var jkBad = !getRadio('jenisKelamin');
        markField(jkEl, jkBad, 'Pilih jenis kelamin.');
        if (jkBad) { ok = false; if (!first) first = jkEl; }
      }
    }
    if (!ok && focus) {
      if (first) first.focus();
      toast('Periksa kembali isian yang ditandai.', 'warn', 'Belum lengkap');
    }
    return ok;
  }

  /* ---------- Alamat berjenjang ---------- */

  /**
   * Menggabung isian alamat jadi satu baris.
   *
   * Tetap dikirim sebagai `alamat` karena PDF bukti, surat, dan ekspor rekap
   * sudah memakai bentuk itu. Mengubah semuanya sekaligus berarti menyentuh
   * bagian yang tidak diminta; bentuk terurai dikirim berdampingan.
   */
  function susunAlamat(v) {
    var bagian = [];
    if (v.alamatJalan) bagian.push(v.alamatJalan.trim());
    var rtrw = [];
    if (v.rt) rtrw.push('RT ' + v.rt.trim());
    if (v.rw) rtrw.push('RW ' + v.rw.trim());
    if (rtrw.length) bagian.push(rtrw.join(' / '));
    if (v.desa) bagian.push('Desa ' + v.desa.trim());
    if (v.namaKecamatan) bagian.push('Kec. ' + v.namaKecamatan);
    if (v.namaKabupaten) bagian.push(v.namaKabupaten);
    if (v.namaProvinsi) bagian.push(v.namaProvinsi);
    return bagian.join(', ');
  }

  // Urutan tingkat. Dipakai untuk satu aturan sederhana: apa pun yang
  // berubah, SEMUA tingkat di bawahnya dibersihkan. Versi sebelumnya hanya
  // membersihkan dua tingkat ke bawah, sehingga mengganti provinsi
  // meninggalkan saran desa dari kecamatan lama — dan wali santri bisa
  // memilih desa milik provinsi yang sudah tidak dipilih lagi.
  var WIL_URUT = ['provinsi', 'kabupaten', 'kecamatan', 'desa'];
  var WIL_KOSONG = {
    provinsi: 'Pilih provinsi', kabupaten: 'Pilih provinsi dulu',
    kecamatan: 'Pilih kabupaten dulu', desa: 'Pilih kecamatan dulu'
  };
  /* Pilihan terakhir pada dropdown desa. Daftar desa resmi sering tertinggal
     dari pemekaran di lapangan, jadi harus selalu ada jalan keluar. */
  var DESA_LAIN = '__lain__';

  /**
   * Mengisi satu tingkat dropdown wilayah.
   *
   * Bila daftar gagal dimuat, isian tidak dibiarkan buntu: seluruh blok
   * wilayah berubah menjadi satu isian teks bebas. Pendaftaran yang gagal
   * diselesaikan lebih merugikan daripada kolom rekap yang kosong.
   */
  function muatWilayah(tingkat, induk, pilih) {
    var sel = $('#' + tingkat);
    if (!sel) return Promise.resolve();
    sel.disabled = true;
    sel.innerHTML = '<option value="">Memuat&hellip;</option>';
    return Data.ambil('getWilayah', [tingkat, induk || ''], { silent: true })
      .then(function (res) {
        // Data.ambil mengembalikan seluruh balasan; isinya ada di .data.
        // Penyegaran latar yang gagal mengembalikan null, jadi ikut dijaga.
        var daftar = (res && res.data && res.data.daftar) || [];
        sel.innerHTML = '<option value="">' + (daftar.length ? 'Pilih' : 'Tidak ada pilihan') + '</option>' +
          daftar.map(function (x) {
            return '<option value="' + esc(x.kode) + '">' + esc(x.nama) + '</option>';
          }).join('') +
          (tingkat === 'desa' ? '<option value="' + DESA_LAIN + '">Tidak ada di daftar &mdash; tulis sendiri</option>' : '');
        // Dropdown desa tetap bisa dibuka walau daftarnya kosong, karena
        // pilihan "tulis sendiri" selalu ada di sana.
        sel.disabled = daftar.length === 0 && tingkat !== 'desa';
        if (pilih) {
          sel.value = pilih;
          if (tingkat === 'desa') aturDesaManual(sel.value === DESA_LAIN);
        }
        return daftar;
      })
      .catch(function (er) {
        tampilkanAlamatBebas(er);
        return [];
      });
  }

  /**
   * Menampilkan atau menyembunyikan isian desa manual.
   * Wajib-tidaknya ikut berpindah, supaya validasi selalu menunjuk ke isian
   * yang benar-benar terlihat.
   */
  function aturDesaManual(tampil) {
    var bungkus = $('#desaManualWrap');
    var isian = $('#desaManual');
    if (!bungkus || !isian) return;
    bungkus.hidden = !tampil;
    isian.required = !!tampil;
    if (!tampil) isian.value = '';
    else isian.focus();
  }

  /**
   * Jalan mundur ketika daftar wilayah tidak tersedia.
   * Dropdown disembunyikan dan diganti satu isian alamat bebas, sehingga
   * pendaftaran tetap bisa diselesaikan.
   */
  function tampilkanAlamatBebas(er) {
    if (S.alamatBebas) return;
    S.alamatBebas = true;
    var LULUS_SELALU = { test: function () { return true; }, msg: '' };
    ['provinsi', 'kabupaten', 'kecamatan'].forEach(function (t) {
      var sel = $('#' + t);
      if (!sel) return;
      sel.required = false;
      sel.closest('[data-field]').hidden = true;
      // Atribut required di DOM saja tidak cukup: langkah formulir divalidasi
      // oleh FIELD_RULES, jadi aturannya ikut dilonggarkan. Tanpa ini wali
      // santri terhenti di langkah 2 tanpa isian yang bisa diperbaiki.
      FIELD_RULES[t] = LULUS_SELALU;
    });
    // Dropdown desa ikut disembunyikan; yang dipakai isian manualnya, yang
    // memang sudah ada untuk desa pemekaran.
    var desa = $('#desa');
    if (desa) { desa.required = false; desa.closest('[data-field]').hidden = true; }
    FIELD_RULES.desa = LULUS_SELALU;

    var manual = $('#desaManual');
    if (manual) {
      var bungkus = $('#desaManualWrap');
      if (bungkus) bungkus.hidden = false;
      bungkus.querySelector('.field-label').innerHTML =
        'Desa, kecamatan, kabupaten, provinsi <span class="req">*</span>';
      manual.required = true;
      manual.placeholder = 'Contoh: Tebing Suluh, Kec. Belitang, OKU Timur, Sumatera Selatan';
      manual.setAttribute('minlength', '10');
      FIELD_RULES.desaManual = { test: function (v) { return v.trim().length >= 10; },
        msg: 'Tulis desa, kecamatan, kabupaten, dan provinsi.' };
    }
    var kotak = $('#alamatGalat');
    if (kotak) {
      kotak.hidden = false;
      kotak.textContent = sebabWilayah(er) + ' Untuk sementara, tulis alamat lengkap pada isian di atas.';
    }
  }

  /**
   * Menerjemahkan kegagalan getWilayah menjadi kalimat yang menunjuk tindakan.
   *
   * Satu kegagalan paling sering terjadi dan dulu hanya tampil sebagai
   * "Permintaan gagal.": server membalas tanpa pesan karena aksi getWilayah
   * belum dikenal di deployment yang aktif. Itu bukan kesalahan jaringan dan
   * tidak akan sembuh dengan memuat ulang halaman, jadi kalimatnya harus
   * menyebut backend, bukan koneksi.
   */
  function sebabWilayah(er) {
    var msg = String((er && er.message) || '');
    try {
      console.warn('[PPDB] getWilayah gagal:', msg, (er && er.balasan) || null);
    } catch (x) { /* konsol tidak selalu ada */ }

    // daftarWilayah() ada di WilayahPPDB.gs, tetapi aksi getWilayah
    // didaftarkan di Kode.gs. Keduanya harus versi terbaru; menempel salah
    // satunya saja menghasilkan dua galat yang berbeda, jadi dibedakan di sini.
    if (/daftarWilayah.*(not defined|tidak didefinisikan)/i.test(msg)) {
      return 'Berkas WilayahPPDB.gs belum ada di proyek Apps Script PPDB. ' +
        'Kode.gs sudah versi terbaru, tinggal tempel WilayahPPDB.gs lalu ' +
        'Deploy \u2192 Kelola deployment \u2192 Versi baru.';
    }
    if (/tidak dikenal/i.test(msg) || (er && er.tanpaPesan)) {
      return 'Daftar wilayah belum aktif di server. Di proyek Apps Script PPDB, ' +
        'Kode.gs harus versi terbaru \u2014 di berkas itulah aksi getWilayah didaftarkan \u2014 ' +
        'dan WilayahPPDB.gs harus ada. Setelah keduanya ditempel: ' +
        'Deploy \u2192 Kelola deployment \u2192 Versi baru.';
    }
    // Tab wilayah ada di spreadsheet database PPDB sendiri; pesan server sudah
    // menyebut langkahnya, jadi diteruskan apa adanya daripada ditulis ulang.
    if (/setupWilayah|imporWilayah|tab/i.test(msg)) {
      return 'Daftar wilayah di server belum siap: ' + msg;
    }
    if (/ada 2 tab|GANDA|sama-sama terbaca/i.test(msg)) {
      return 'Ada lebih dari satu tab wilayah untuk tingkat yang sama di database PPDB (' + msg + ').';
    }
    if (/koneksi|jaringan|tidak membalas|timeout/i.test(msg)) {
      return 'Daftar wilayah gagal dimuat karena koneksi ke server terputus.';
    }
    return 'Daftar wilayah sedang tidak dapat dimuat' + (msg ? ' (' + msg + ')' : '') + '.';
  }

  /** Memasang perilaku berjenjang; dipanggil sekali saat aplikasi dimulai. */
  function pasangAlamatBerjenjang() {
    var set = $('#alamatSet');
    if (!set) return;
    set.addEventListener('change', function (e) {
      var t = e.target.getAttribute && e.target.getAttribute('data-wilayah');
      if (!t) return;
      var i = WIL_URUT.indexOf(t);
      if (i === -1) return;
      // Bersihkan seluruh tingkat di bawah yang baru diubah.
      WIL_URUT.slice(i + 1).forEach(function (bawah) {
        var sel = $('#' + bawah);
        if (!sel) return;
        sel.innerHTML = '<option value="">' + (WIL_KOSONG[bawah] || 'Pilih') + '</option>';
        sel.disabled = true;
        if (bawah === 'desa') { S.wilayah.kodeDesa = ''; aturDesaManual(false); }
      });
      // Lalu muat tingkat tepat di bawahnya.
      var anak = WIL_URUT[i + 1];
      if (e.target.value && anak) muatWilayah(anak, e.target.value);
      saveDraftSoon();
    });
    var desa = $('#desa');
    if (desa) {
      desa.addEventListener('change', function () {
        var lain = desa.value === DESA_LAIN;
        aturDesaManual(lain);
        // Desa yang ditulis sendiri tidak punya kode resmi; kolom kode di
        // Buku Induk dibiarkan kosong daripada diisi tebakan.
        S.wilayah.kodeDesa = lain ? '' : desa.value;
        saveDraftSoon();
      });
    }
    var manual = $('#desaManual');
    if (manual) manual.addEventListener('input', saveDraftSoon);
    muatWilayah('provinsi', '');
  }

  /** Memulihkan pilihan wilayah dari draf, satu tingkat demi satu tingkat. */
  function pulihkanWilayah(v) {
    if (!v || !v.provinsi || S.alamatBebas) return;
    muatWilayah('provinsi', '', v.provinsi).then(function () {
      if (!v.kabupaten) return;
      return muatWilayah('kabupaten', v.provinsi, v.kabupaten).then(function () {
        if (!v.kecamatan) return;
        return muatWilayah('kecamatan', v.kabupaten, v.kecamatan).then(function () {
          return muatWilayah('desa', v.kecamatan, v.desaKode || (v.desaManual ? DESA_LAIN : ''));
        });
      });
    });
  }

  function wizNext() { if (validateStep(S.step, true)) wizGoto(S.step + 1); }
  function wizPrev() { wizGoto(S.step - 1); }

  function collectForm() {
    var f = $('#formDaftar');
    var v = {};
    ['namaSantri', 'nik', 'nisn', 'tempatLahir', 'tanggalLahir', 'alamatJalan', 'rt', 'rw', 'noWa', 'namaAyah', 'namaIbu', 'pekerjaanOrtu', 'asalSekolah', 'email'].forEach(function (n) {
      var el = f.querySelector('[name="' + n + '"]');
      v[n] = el ? el.value : '';
    });
    v.tanggalLahir = toIsoDate(v.tanggalLahir) || v.tanggalLahir;
    // Wilayah dikirim sebagai kode DAN nama. Kode dipakai Buku Induk untuk
    // rekap sebaran; nama dipakai di PDF dan surat, yang harus tetap terbaca
    // walau daftar wilayah berubah di kemudian hari.
    ['provinsi', 'kabupaten', 'kecamatan'].forEach(function (t) {
      var el = f.querySelector('[name="' + t + '"]');
      v[t] = el ? el.value : '';
      v['nama' + t.charAt(0).toUpperCase() + t.slice(1)] =
        el && el.selectedIndex > 0 ? el.options[el.selectedIndex].textContent.trim() : '';
    });
    // Nama desa diambil dari pilihan dropdown; bila pendaftar memilih
    // "tidak ada di daftar", dari isian manualnya.
    var selDesa = f.querySelector('[name="desa"]');
    var manualDesa = f.querySelector('[name="desaManual"]');
    v.desaKode = selDesa && selDesa.value !== DESA_LAIN ? selDesa.value : '';
    v.desaManual = manualDesa ? manualDesa.value : '';
    v.desa = v.desaKode && selDesa.selectedIndex > 0
      ? selDesa.options[selDesa.selectedIndex].textContent.trim()
      : String(v.desaManual || '').trim();
    v.kodeDesa = v.desaKode;
    v.alamat = susunAlamat(v);
    v.jenjang = getRadio('jenjang');
    v.jurusan = getRadio('jurusan');
    v.kategori = getRadio('kategori');
    v.jenisKelamin = getRadio('jenisKelamin');
    v.setuju = !!$('#setujuPernyataan').checked;
    return v;
  }

  function renderReview() {
    var v = collectForm();
    var j = (S.cfg.jenjang || []).filter(function (x) { return x.kode === v.jenjang; })[0];
    var rows = [
      ['Jenjang', (j ? j.nama : v.jenjang) + (v.jurusan ? ' · ' + v.jurusan : '')],
      ['Kategori', KAT_LABEL[v.kategori] || '–'],
      ['Nama santri', v.namaSantri],
      ['NIK', v.nik],
      ['NISN', v.nisn || '–'],
      ['Tempat, tanggal lahir', v.tempatLahir + ', ' + fmtTgl(v.tanggalLahir, true).replace(/&amp;/g, '&')],
      ['Jenis kelamin', v.jenisKelamin],
      ['Alamat', v.alamat],
      ['WhatsApp wali', '+62 ' + normWa(v.noWa)],
      ['Nama ayah', v.namaAyah],
      ['Nama ibu', v.namaIbu],
      ['Pekerjaan orang tua', v.pekerjaanOrtu || '–'],
      ['Asal sekolah', v.asalSekolah],
      ['Email', v.email || '–'],
      ['Berkas', ['KK', 'KTP', 'SKL', 'FOTO'].map(function (k) {
        return k + ': ' + (S.berkas[k] ? 'siap' : (k === 'FOTO' ? 'tidak diunggah' : 'belum'));
      }).join(' · ')]
    ];
    $('#reviewBox').innerHTML = rows.map(function (r) {
      return '<div class="r-row"><div class="r-k">' + esc(r[0]) + '</div><div class="r-v">' + esc(r[1]) + '</div></div>';
    }).join('');
  }

  /* ---------- Draf (localStorage, tanpa berkas) ---------- */
  function simpanDrafSekarang() {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: collectForm(), step: S.step })); } catch (e) { /* abaikan */ }
  }
  var saveDraftSoon = debounce(simpanDrafSekarang, 350);
  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* abaikan */ }
    show($('#draftNotice'), false);
  }
  function restoreDraft() {
    var raw = null;
    try { raw = localStorage.getItem(DRAFT_KEY); } catch (e) { return; }
    if (!raw) return;
    var d;
    try { d = JSON.parse(raw); } catch (e) { return; }
    var v = d && d.v;
    if (!v) return;
    Object.keys(v).forEach(function (k) {
      if (['jenjang', 'jurusan', 'kategori', 'jenisKelamin', 'setuju'].indexOf(k) !== -1) return;
      var el = $('#formDaftar [name="' + k + '"]');
      if (el && typeof v[k] === 'string') el.value = v[k];
    });
    if (v.setuju) $('#setujuPernyataan').checked = true;
    if (v.kategori) { var r = document.querySelector('input[name="kategori"][value="' + v.kategori + '"]'); if (r) r.checked = true; }
    if (v.jenisKelamin) { var r2 = document.querySelector('input[name="jenisKelamin"][value="' + v.jenisKelamin + '"]'); if (r2) r2.checked = true; }
    S.draftV = v;
    if (v.kodeDesa) S.wilayah.kodeDesa = v.kodeDesa;
    // Dropdown tidak bisa diisi sebelum daftarnya dimuat, jadi pemulihan
    // wilayah berjalan terpisah dan bertahap dari provinsi ke bawah.
    pulihkanWilayah(v);
    S.step = Math.min(6, Math.max(1, Number(d.step) || 1));
    S.maxStep = S.step;
    var terisi = Object.keys(v).some(function (k) { return v[k] && v[k] !== false; });
    show($('#draftNotice'), terisi);
  }
  function resetWizard() {
    $('#formDaftar').reset();
    S.berkas = {};
    ['KK', 'KTP', 'SKL', 'FOTO'].forEach(renderUpload);
    $$('#formDaftar input[type=file]').forEach(function (i) { i.value = ''; });
    $$('#formDaftar .is-invalid').forEach(function (el) { el.classList.remove('is-invalid'); });
    $$('#formDaftar .is-miss').forEach(function (el) { el.classList.remove('is-miss'); });
    $$('#formDaftar .field-error, #jenjangErr .field-error, #jurusanErr, #kategoriErr, #setujuErr').forEach(function (el) { el.style.display = ''; });
    setDisp($('#jurusanErr'), false); setDisp($('#kategoriErr'), false); setDisp($('#setujuErr'), false);
    setDisp($('#jenjangErr .field-error'), false);
    S.draftV = null;
    S.maxStep = 1;
    clearDraft();
    renderJenjangChoices();
    wizGoto(1);
    toggleJurusan();
  }

  function onFormInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.name === 'jenjang') { setDisp($('#jenjangErr .field-error'), false); toggleJurusan(); }
    if (t.name === 'kategori') setDisp($('#kategoriErr'), false);
    if (t.name === 'jurusan') setDisp($('#jurusanErr'), false);
    if (t.id === 'setujuPernyataan') setDisp($('#setujuErr'), false);
    if (t.id === 'tanggalLahir' && e.type === 'change') {
      var isoRapi = toIsoDate(t.value);
      if (isoRapi && isoRapi !== t.value) t.value = isoRapi;
    }
    var rule = FIELD_RULES[t.name];
    var box = t.closest('.field');
    if (rule && box && box.classList.contains('is-invalid')) markField(t, !rule.test(t.value), pesanAturan(rule, t.value));
    if (t.name === 'jenisKelamin' && box) box.classList.remove('is-invalid');
    saveDraftSoon();
  }

  /* ---------- Berkas: validasi, kompres gambar, base64 ---------- */
  function bacaBase64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1]); };
      fr.onerror = function () { reject(new Error('Berkas tidak dapat dibaca.')); };
      fr.readAsDataURL(blob);
    });
  }
  function kompresGambar(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight;
        var r = Math.min(1, 1600 / Math.max(w, h));
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * r));
        cv.height = Math.max(1, Math.round(h * r));
        var ctx = cv.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        var q = 0.92;
        (function coba() {
          cv.toBlob(function (blob) {
            if (!blob) { reject(new Error('Gambar tidak dapat diproses.')); return; }
            if (blob.size <= MAX_FILE * 0.95 || q <= 0.45) { resolve(blob); return; }
            q -= 0.08;
            coba();
          }, 'image/jpeg', q);
        })();
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Gambar tidak dapat dibaca.')); };
      img.src = url;
    });
  }
  function renderUpload(kode) {
    var box = $('.upload-box[data-berkas="' + kode + '"]');
    if (!box) return;
    var info = S.berkas[kode], meta = BERKAS_META[kode];
    var chip = box.querySelector('[data-chip]');
    var st = $('#u' + kode);
    box.classList.toggle('is-done', !!info);
    box.classList.remove('is-miss');
    // Kotak wajib pertama yang belum terisi ditandai sebagai yang sedang
    // dikerjakan, supaya mata langsung jatuh ke satu tempat — bukan ke tiga
    // kotak merah sekaligus.
    var kurang = ['KK', 'KTP', 'SKL'].filter(function (k) { return !S.berkas[k]; });
    $$('#formDaftar .upload-box').forEach(function (b) {
      b.classList.toggle('is-kini', b.getAttribute('data-berkas') === kurang[0]);
    });
    if (info) {
      chip.className = 'chip ok';
      chip.textContent = 'TERSIMPAN';
      // "Dikompres otomatis" saja tidak menenangkan siapa pun. Angkanya yang
      // membuktikan bahwa fotonya memang masuk, bukan ditolak diam-diam.
      st.innerHTML = esc(info.nama) + ' · ' + esc(fmtKB(info.size)) +
        (info.compressed
          ? '<br><span class="u-kecil"><svg class="ic" aria-hidden="true"><use href="#i-unduh"></use></svg>' +
            esc(fmtKB(info.asli)) + ' diperkecil jadi ' + esc(fmtKB(info.size)) + '</span>'
          : '');
    } else if (meta.wajib) {
      chip.className = 'chip miss';
      chip.textContent = 'BELUM ADA';
      st.textContent = 'PDF, JPG, atau PNG · maks 2 MB';
    } else {
      chip.className = 'chip opt';
      chip.textContent = 'OPSIONAL';
      st.textContent = 'Boleh menyusul saat daftar ulang';
    }
    perbaruiTombolLanjut();
  }
  /**
   * Menampilkan tombol "Ambil foto" hanya di perangkat yang memang berkamera
   * dalam genggaman. Di laptop, atribut capture diabaikan peramban dan
   * tombolnya hanya membuka pemilih berkas yang sama — dua tombol yang
   * melakukan hal persis sama lebih membingungkan daripada satu.
   */
  function aturKameraBerkas() {
    var sentuh = false;
    try {
      sentuh = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    } catch (e) { sentuh = false; }
    if (!sentuh) return;
    $$('#formDaftar [data-kamera]').forEach(function (b) { b.hidden = false; });
    $$('#formDaftar [data-pilih]').forEach(function (b) {
      var t = b.querySelector('i');
      b.innerHTML = (t ? t.outerHTML + ' ' : '') + 'Dari galeri';
    });
  }

  function handleFile(kode, file, inp) {
    var meta = BERKAS_META[kode];
    if (!file) { delete S.berkas[kode]; renderUpload(kode); return; }
    if (meta.mimes.indexOf(file.type) === -1) {
      toast(meta.label + ': format harus ' + (kode === 'FOTO' ? 'JPG atau PNG.' : 'PDF, JPG, atau PNG.'), 'danger', 'Format tidak sesuai');
      inp.value = ''; return;
    }
    var isImg = /^image\//.test(file.type);
    if (!isImg && file.size > MAX_FILE) {
      toast(meta.label + ' melebihi 2 MB. Kecilkan PDF terlebih dahulu.', 'danger', 'Berkas terlalu besar');
      inp.value = ''; return;
    }
    var box = inp.closest('.upload-box');
    if (box) box.classList.add('is-busy');
    setText('#u' + kode, 'Memproses berkas…');
    var prep = (isImg && file.size > MAX_FILE) ? kompresGambar(file) : Promise.resolve(file);
    prep.then(function (blob) {
      return bacaBase64(blob).then(function (b64) {
        return {
          base64: b64, mime: blob.type || file.type, nama: file.name,
          size: blob.size, asli: file.size, compressed: blob !== file
        };
      });
    }).then(function (info) {
      if (info.size > MAX_FILE) throw new Error('Ukuran setelah kompres masih di atas 2 MB. Gunakan gambar yang lebih kecil.');
      S.berkas[kode] = info;
    }).catch(function (e) {
      inp.value = '';
      delete S.berkas[kode];
      toast(e.message, 'danger', 'Gagal memproses berkas');
    }).then(function () {
      if (box) box.classList.remove('is-busy');
      renderUpload(kode);
    });
  }

  /* ---------- Kirim formulir (satu panggilan server) ---------- */
  function setSubmitBusy(on) {
    var b = $('#btnSubmit');
    b.disabled = on;
    b.innerHTML = on ? 'Mengirim berkas…' : '<svg class="ic" aria-hidden="true"><use href="#i-kirim"></use></svg> Kirim pendaftaran';
  }
  function submitForm() {
    if (S.submitting) return;
    for (var n = 1; n <= 5; n++) {
      if (!validateStep(n, false)) { wizGoto(n); validateStep(n, true); return; }
    }
    if (!validateStep(6, true)) { wizGoto(6); return; }
    var v = collectForm();
    var payload = {
      jenjang: v.jenjang, jurusan: v.jurusan, kategori: v.kategori, namaSantri: v.namaSantri,
      nik: digits(v.nik), nisn: digits(v.nisn), tempatLahir: v.tempatLahir, tanggalLahir: v.tanggalLahir,
      jenisKelamin: v.jenisKelamin, alamat: v.alamat, noWa: v.noWa, namaAyah: v.namaAyah, namaIbu: v.namaIbu,
      pekerjaanOrtu: v.pekerjaanOrtu, asalSekolah: v.asalSekolah, email: v.email,
      setujuPernyataan: true, berkas: {}
    };
    Object.keys(S.berkas).forEach(function (k) {
      payload.berkas[k] = { base64: S.berkas[k].base64, mime: S.berkas[k].mime };
    });
    S.submitting = true;
    setSubmitBusy(true);
    api('submitPendaftaran', [payload]).then(function (res) {
      S.lastResult = res.data;
      S.lastNik = payload.nik;
      clearDraft();
      resetWizard();
      navigateTo('sukses');
      toast('Nomor registrasi Anda: ' + res.data.noReg, 'success', 'Pendaftaran terkirim');
    }).catch(fail).then(function () {
      S.submitting = false;
      setSubmitBusy(false);
    });
  }

  ENTER.sukses = function () {
    var d = S.lastResult;
    if (!d) return;
    var jen = (S.cfg.jenjang || []).filter(function (j) { return j.kode === d.jenjang; })[0];
    // Kepala hijau memastikan wali santri tahu kirimannya sampai, sebelum
    // membaca apa pun. Nomor registrasi diletakkan tepat di bawahnya karena
    // itulah satu-satunya hal yang wajib mereka simpan.
    $('#inner-sukses').innerHTML =
      '<div class="sukses-kepala">' +
        '<span class="sk-ikon" aria-hidden="true"><svg class="ic" aria-hidden="true"><use href="#i-centang"></use></svg></span>' +
        '<h1 id="h-sukses" tabindex="-1">Pendaftaran terkirim</h1>' +
        '<p>Berkas ' + esc(d.namaSantri) + ' sudah kami terima.</p>' +
      '</div>' +
      '<div class="card sukses-noreg">' +
        '<div class="sn-label">Nomor registrasi</div>' +
        '<div class="sn-baris">' +
          '<span class="sn-kode mono">' + esc(d.noReg) + '</span>' +
          '<button class="btn btn-sm" type="button" data-action="salin-noreg" data-no="' + esc(d.noReg) + '" aria-label="Salin nomor registrasi">' +
            '<svg class="ic" aria-hidden="true"><use href="#i-salin"></use></svg></button>' +
        '</div>' +
        '<p class="sn-ingat"><svg class="ic" aria-hidden="true"><use href="#i-peringatan"></use></svg> ' +
          'Simpan nomor ini. Dipakai bersama NIK untuk mengecek status pendaftaran.</p>' +
      '</div>' +
      '<div class="stack" style="margin-top:12px">' +
        '<button class="btn btn-primary btn-block" type="button" data-action="sukses-unduh"><svg class="ic" aria-hidden="true"><use href="#i-unduh"></use></svg> Unduh bukti pendaftaran</button>' +
        (d.waLink ? '<a class="btn btn-block" href="' + esc(d.waLink) + '" target="_blank" rel="noopener"><svg class="ic" aria-hidden="true"><use href="#i-whatsapp"></use></svg> Gabung grup WhatsApp ' + esc(d.jenjang) + '</a>' : '') +
      '</div>' +
      '<div class="card sukses-lanjut">' +
        '<h3>Selanjutnya</h3>' +
        '<ol class="linimasa">' +
          '<li class="is-selesai"><span class="lm-tanda" aria-hidden="true"><svg class="ic" aria-hidden="true"><use href="#i-centang"></use></svg></span>' +
            '<div><strong>Formulir terkirim</strong><span>' + esc(fmtTgl(new Date().toISOString())) + '</span></div></li>' +
          '<li class="is-proses"><span class="lm-tanda" aria-hidden="true"></span>' +
            '<div><strong>Berkas diperiksa panitia</strong><span>Biasanya 1&ndash;3 hari kerja. Kabarnya lewat WhatsApp.</span></div></li>' +
          '<li><span class="lm-tanda" aria-hidden="true"></span>' +
            '<div><strong>Daftar ulang di sekretariat</strong><span>Membawa berkas asli dan pembayaran.</span></div></li>' +
        '</ol>' +
      '</div>' +
      '<div class="aksi-lengket">' +
        '<button class="btn" type="button" data-action="sukses-cek">Cek status pendaftaran</button>' +
      '</div>';
    var h = $('#h-sukses');
    if (h) h.focus({ preventScroll: true });
  };

  /* ---------- Cek status (publik, verifikasi NIK) ---------- */
  var PROGRESS_CLASS = { selesai: 'is-done', proses: 'is-proses', menunggu: 'is-menunggu' };
  var PROGRESS_TEXT = { selesai: 'Selesai', proses: 'Proses', menunggu: 'Menunggu' };
  function renderCekHasil(d) {
    var KELAS_LM = { selesai: 'is-selesai', proses: 'is-proses', menunggu: '' };
    var progress = (d.progress || []).map(function (p) {
      return '<li class="' + (KELAS_LM[p.state] || '') + '">' +
        '<span class="lm-tanda" aria-hidden="true">' + (p.state === 'selesai' ? '<svg class="ic" aria-hidden="true"><use href="#i-centang"></use></svg>' : '') + '</span>' +
        '<div><strong>' + esc(p.label) + '</strong>' +
        '<span>' + esc(PROGRESS_TEXT[p.state] || '') + '</span></div></li>';
    }).join('');
    var cfg = S.cfg || {};
    var jadwal = (cfg.jadwalValidasi || []).map(function (j) {
      return esc(j.hari) + ' ' + esc(j.jam);
    }).join(' &middot; ');
    $('#cekHasil').innerHTML =
      '<article class="cek-kartu" aria-live="polite">' +
        '<div class="ck-kepala">' +
          statusBadge(d.status) +
          '<div class="ck-nama">' + esc(d.nama) + '</div>' +
          '<div class="ck-meta">' + esc(d.jenjang) + (d.jurusan ? ' · ' + esc(d.jurusan) : '') + ' · ' + esc(d.kategori) + '</div>' +
        '</div>' +
        tindakanCek(d, cfg, jadwal) +
        '<ol class="linimasa ck-linimasa">' + progress + '</ol>' +
      '</article>' +
      '<button class="btn btn-block" type="button" data-action="cek-unduh" style="margin-top:12px">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-unduh"></use></svg> Unduh bukti terbaru</button>' +
      '<p class="small muted" style="margin-top:10px">Status belum berubah? Berkas diperiksa 1&ndash;3 hari kerja.</p>' +
      kartuBantuan(cfg, jadwal);
    S.cekCtx = { noReg: d.noReg, nama: d.nama };
  }

  /**
   * Blok "yang perlu Anda lakukan".
   *
   * Status saja tidak memberi tahu wali santri apa langkah berikutnya. Yang
   * ditulis di sini adalah tindakan konkret beserta tempat dan jadwalnya —
   * dan ketika memang tidak ada yang perlu dilakukan, dikatakan begitu.
   */
  function tindakanCek(d, cfg, jadwal) {
    var judul, isi;
    if (d.status === 'Diterima') {
      judul = 'Daftar ulang di sekretariat';
      isi = 'Bawa berkas asli (KK, ijazah atau SKL) dan biaya daftar ulang.';
    } else if (d.status === 'Daftar Ulang') {
      judul = 'Daftar ulang sudah tercatat';
      isi = 'Tidak ada yang perlu Anda lakukan lagi. Tunggu pengumuman penempatan kelas.';
    } else if (d.status === 'Ditolak') {
      judul = 'Pendaftaran tidak dapat dilanjutkan';
      isi = d.catatan ? esc(d.catatan) : 'Hubungi sekretariat untuk penjelasan dan kemungkinan perbaikan berkas.';
    } else {
      judul = 'Belum ada yang perlu dilakukan';
      isi = 'Berkas Anda sedang menunggu diperiksa panitia. Kabarnya dikirim lewat WhatsApp.';
    }
    var perlu = d.status === 'Diterima' || d.status === 'Ditolak';
    return '<div class="ck-tindakan' + (perlu ? ' is-perlu' : '') + '">' +
      '<div class="ck-t-label">' + (perlu ? 'Yang perlu Anda lakukan' : 'Keadaan saat ini') + '</div>' +
      '<h3>' + esc(judul) + '</h3>' +
      '<p>' + isi + '</p>' +
      (perlu && (cfg.alamat || jadwal)
        ? '<p class="ck-t-alamat">' + (cfg.alamat ? esc(cfg.alamat) + '<br>' : '') + (jadwal || '') + '</p>'
        : '') +
      (d.catatan && d.status !== 'Ditolak'
        ? '<p class="ck-t-catatan"><strong>Catatan panitia:</strong> ' + esc(d.catatan) + '</p>' : '') +
      '</div>';
  }

  /** Kartu bantuan: dua cara menghubungi sekretariat, bukan sekadar nomor. */
  function kartuBantuan(cfg, jadwal) {
    var wa = normWa(cfg.waHotline);
    var telp = String(cfg.telp || '').replace(/[^\d+]/g, '');
    if (!wa && !telp) return '';
    return '<div class="card kartu-bantuan">' +
      '<h3>Ada yang perlu ditanyakan?</h3>' +
      '<p>Sekretariat PPDB' + (jadwal ? ', ' + jadwal : '') + '.</p>' +
      '<div class="kb-tombol">' +
        (wa ? '<a class="btn btn-primary" href="https://wa.me/62' + esc(wa) + '" target="_blank" rel="noopener">' +
          '<svg class="ic" aria-hidden="true"><use href="#i-whatsapp"></use></svg> WhatsApp</a>' : '') +
        (telp ? '<a class="btn" href="tel:' + esc(telp) + '"><svg class="ic" aria-hidden="true"><use href="#i-telepon"></use></svg> Telepon</a>' : '') +
      '</div></div>';
  }
  function cekSubmit(e) {
    e.preventDefault();
    var noEl = $('#cekNoReg'), nikEl = $('#cekNik');
    var no = noEl.value.trim().toUpperCase();
    var nik = digits(nikEl.value);
    var okNo = no.length >= 6, okNik = /^\d{16}$/.test(nik);
    markField(noEl, !okNo, 'Nomor pendaftaran wajib diisi.');
    markField(nikEl, !okNik, 'NIK harus tepat 16 digit.');
    if (!okNo || !okNik) { (okNo ? nikEl : noEl).focus(); return; }
    var btn = $('#btnCek');
    btn.disabled = true;
    S.cekNik = nik;
    api('cekStatusPendaftar', [no, nik]).then(function (res) {
      renderCekHasil(res.data);
    }).catch(function (err) {
      if (err.silent) return;
      $('#cekHasil').innerHTML = '<div class="error-box is-open" role="alert">' + esc(err.message) + '</div>';
    }).then(function () { btn.disabled = false; });
  }
  function cekUnduh() {
    if (!S.cekCtx) return;
    api('getBuktiPdfPublik', [S.cekCtx.noReg, S.cekNik]).then(function (res) {
      unduhBlob(b64ToBlob(res.data.base64, 'application/pdf'), res.data.nama);
    }).catch(fail);
  }

  /* ---------- Masuk & keluar ---------- */
  function loginSubmit(e) {
    e.preventDefault();
    var u = $('#loginUser'), p = $('#loginPass');
    var okU = u.value.trim().length > 0, okP = p.value.length > 0;
    markField(u, !okU, 'Username wajib diisi.');
    markField(p, !okP, 'Kata sandi wajib diisi.');
    $('#loginError').classList.remove('is-open');
    if (!okU || !okP) { (okU ? p : u).focus(); return; }
    var btn = $('#btnLogin');
    btn.disabled = true;
    btn.textContent = 'Memverifikasi…';
    // Statistik dashboard dititipkan pada panggilan login ini juga, supaya
    // masuk -> dashboard cukup satu perjalanan, bukan dua.
    api('doLogin', [u.value.trim().toLowerCase(), p.value],
      { sesudah: [['getDashboardStats', {}]] }).then(function (res) {
      var d = res.data;
      saveSession(d.token, { username: d.username, nama: d.nama, peran: d.peran }, $('#loginRemember').checked);
      p.value = '';
      S.cache = {};
      Data.kosongkan();
      var titipan = res.sesudah && res.sesudah[0];
      if (titipan && titipan.success) {
        S.cache.dashboard = titipan.data;
        Data.isi[Data.kunci('getDashboardStats', [d.token])] = { d: titipan, t: Date.now() };
      }
      toast('Selamat datang, ' + d.nama + '.', 'success', 'Masuk berhasil');
      navigateTo('dashboard', { force: true });
      prefetchSaatSenggang();
    }).catch(function (err) {
      var box = $('#loginError');
      box.textContent = err.message;
      box.classList.add('is-open');
      p.value = '';
      p.focus();
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Otentikasi & masuk sistem →';
    });
  }

  function handleLogout() {
    var t = S.token;
    clearSession();
    navigateTo('beranda', { force: true });
    toast('Anda telah keluar dari sistem.', 'success');
    if (t) api('doLogout', [t], { silent: true }).catch(function () { /* sesi dihapus di sisi klien */ });
  }

  function bindPublic() {
    var f = $('#formDaftar');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (S.step < 6) wizNext(); else submitForm();
    });
    f.addEventListener('input', onFormInput);
    f.addEventListener('change', onFormInput);
    $('#btnNext').addEventListener('click', wizNext);
    $('#btnPrev').addEventListener('click', wizPrev);
    $('#wizStepper').addEventListener('click', function (e) {
      var b = e.target.closest('[data-wiz]');
      if (!b) return;
      var n = Number(b.getAttribute('data-wiz'));
      if (n <= (S.maxStep || 1)) wizGoto(n);
    });
    // Tombol "Simpan" di kepala layar: menyimpan draf sekarang juga dan
    // memberi tahu bahwa isian aman. Dipisahkan dari tombol hapus draf,
    // karena dua aksi yang berlawanan tidak boleh berbagi satu penangan.
    $('#btnSimpanDraf').addEventListener('click', function () {
      simpanDrafSekarang();
      toast('Isian tersimpan di perangkat ini.', 'ok');
    });
    // Panah kembali: mundur satu langkah, atau keluar dari formulir di langkah 1
    $('#btnFormBalik').addEventListener('click', function () {
      if (S.step > 1) wizGoto(S.step - 1); else navigateTo('beranda');
    });
    $('#btnResetDraft').addEventListener('click', function () {
      confirmDialog('Hapus draf?', 'Semua isian yang tersimpan di perangkat ini akan dihapus. Berkas yang sudah diunggah juga dibatalkan.', { danger: true, label: 'Hapus draf' })
        .then(function (ok) { if (ok) resetWizard(); });
    });
    $$('#formDaftar input[type=file]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var box = inp.closest('.upload-box');
        handleFile(box.getAttribute('data-berkas'), inp.files && inp.files[0], inp);
      });
    });
    $$('#formDaftar [data-kamera]').forEach(function (b) {
      b.addEventListener('click', function () { var i = $('#cam' + b.getAttribute('data-kamera')); if (i) i.click(); });
    });
    $$('#formDaftar [data-pilih]').forEach(function (b) {
      b.addEventListener('click', function () { var i = $('#file' + b.getAttribute('data-pilih')); if (i) i.click(); });
    });
    aturKameraBerkas();
    $('#formCek').addEventListener('submit', cekSubmit);
    $('#btnCekReset').addEventListener('click', function () {
      $('#formCek').reset();
      $('#cekHasil').innerHTML = '';
      S.cekCtx = null;
    });
    $('#formLogin').addEventListener('submit', loginSubmit);
    $('#loginUser').addEventListener('input', function () { $('#loginError').classList.remove('is-open'); });
    $('#btnLihatSandi').addEventListener('click', function () {
      var p = $('#loginPass');
      var lihat = p.type === 'password';
      p.type = lihat ? 'text' : 'password';
      this.textContent = lihat ? 'Sembunyi' : 'Lihat';
    });

    ENTER.formulir = function () {
      if (!S.cfg) return;
      var prev = { jenjang: getRadio('jenjang'), jurusan: getRadio('jurusan') };
      renderJenjangChoices();
      var src = {
        jenjang: S.preJenjang || prev.jenjang || (S.draftV && S.draftV.jenjang) || '',
        jurusan: prev.jurusan || (S.draftV && S.draftV.jurusan) || ''
      };
      S.preJenjang = null;
      applyChoices(src);
      S.draftV = null;
      renderClosedState();
      wizGoto(S.step || 1);
    };
    ENTER.login = function () {
      $('#loginError').classList.remove('is-open');
    };
  }


  /* ============ BAGIAN PANEL PANITIA & ADMIN ============ */

  function isPanitia() { return !!(S.user && S.user.peran === 'Panitia'); }
  function skeleton(n) {
    var s = '';
    for (var i = 0; i < n; i++) s += '<div class="skel" style="height:72px"></div>';
    return '<div class="stack" aria-label="Memuat data">' + s + '</div>';
  }
  function maskNik(n) { var s = String(n || ''); return s.length > 4 ? '•••• •••• •••• ' + s.slice(-4) : s; }
  function barSimple(n, total, label) {
    var pct = total ? Math.min(100, Math.round(n / total * 100)) : 0;
    return '<div class="bar-row"><div class="b-head"><span>' + esc(label) + '</span><strong>' + n + ' / ' + total + '</strong></div>' +
      '<div class="track"><span style="width:' + pct + '%"></span></div></div>';
  }
  function berkasMini(b) {
    return ['KK', 'KTP', 'SKL', 'FOTO'].map(function (k) {
      var cls = b[k] ? 'ok' : (k === 'FOTO' ? 'opt' : 'miss');
      return '<span class="chip ' + cls + '">' + k + '</span>';
    }).join(' ');
  }
  function tagJenjang(kode) {
    if (kode === 'SMK') return 'is-smk';
    if (kode === 'MA') return 'is-ma';
    return '';
  }
  function findRow(noReg) {
    var rows = (S.cache.data && S.cache.data.rows) || [];
    return rows.filter(function (r) { return r.noReg === noReg; })[0];
  }

  /* ---------- Navigasi panel (sidebar) ---------- */
  function renderPanelNav() {
    var ul = $('#panelNav');
    if (!ul) return;
    if (!S.user) {
      ul.innerHTML = '';
      setText('#panelWho', '—');
      setText('#panelRole', '—');
      return;
    }
    var rows = (S.cache.data && S.cache.data.rows) || [];
    var pending = rows.filter(function (r) { return r.status === 'Menunggu'; }).length;
    ul.innerHTML = PANEL_MENU.filter(function (m) { return m.peran.indexOf(S.user.peran) !== -1; }).map(function (m) {
      var badge = (m.id === 'verifikasi' && pending) ? '<span class="nav-count" aria-label="' + pending + ' menunggu">' + pending + '</span>' : '';
      return '<li><button type="button" data-action="go" data-view="' + m.id + '"' +
        (S.current === m.id ? ' aria-current="page"' : '') + '>' +
        '<svg class="ic" aria-hidden="true"><use href="#i-' + m.icon + '"></use></svg><span>' + esc(m.label) + '</span>' + badge + '</button></li>';
    }).join('');
    setText('#panelWho', S.user.nama);
    setText('#panelRole', S.user.peran + ' · ' + S.user.username);
    renderNavBawah(pending);
  }

  /**
   * Navigasi bawah untuk petugas di ponsel.
   *
   * Hanya empat tab: lebih dari itu, sasaran sentuhnya menyempit di bawah
   * ambang yang nyaman. Menu selebihnya tetap dapat dicapai lewat sidebar
   * yang dibuka dari tombol di kepala panel.
   */
  function renderNavBawah(pending) {
    var nav = $('#navBawah');
    if (!nav || !S.user) { if (nav) nav.innerHTML = ''; return; }
    var menu = PANEL_MENU.filter(function (m) { return m.peran.indexOf(S.user.peran) !== -1; }).slice(0, 4);
    nav.innerHTML = menu.map(function (m) {
      var lencana = (m.id === 'verifikasi' && pending)
        ? '<span class="nb-lencana">' + pending + '</span>' : '';
      var label = m.label.split(' ')[0];
      return '<a href="#/' + m.id + '" data-action="go" data-view="' + m.id + '"' +
        (S.current === m.id ? ' aria-current="page"' : '') + '>' +
        '<svg class="ic" aria-hidden="true"><use href="#i-' + m.icon + '"></use></svg>' + lencana +
        '<span>' + esc(label) + '</span></a>';
    }).join('');
  }

  /**
   * Kartu antrean di puncak dashboard.
   *
   * Pertanyaan pertama panitia tiap pagi bukan "berapa totalnya", melainkan
   * "berapa yang menunggu saya". Jumlah yang sudah lebih dari tiga hari
   * dihitung dari data yang sudah ada di perangkat; bila daftar itu belum
   * dimuat, barisnya tidak ditampilkan daripada menebak angkanya.
   */
  function kartuAntrean(menunggu) {
    menunggu = Number(menunggu) || 0;
    if (!menunggu) {
      return '<div class="kartu-antrean is-kosong"><div class="ka-isi">' +
        '<div class="ka-label">Antrean bersih</div>' +
        '<div class="ka-sub">Tidak ada berkas yang menunggu diperiksa.</div>' +
        '</div></div>';
    }
    var rows = (S.cache.data && S.cache.data.rows) || [];
    var lama = 0, adaData = rows.length > 0;
    if (adaData) {
      var batas = Date.now() - 3 * 86400000;
      rows.forEach(function (r) {
        if (r.status !== 'Menunggu') return;
        var t = Date.parse(r.tanggalDaftar);
        if (!isNaN(t) && t < batas) lama++;
      });
    }
    return '<a class="kartu-antrean" href="#/verifikasi" data-action="go" data-view="verifikasi">' +
      '<div class="ka-isi">' +
        '<div class="ka-label">Menunggu diperiksa</div>' +
        '<div class="ka-angka"><span class="mono">' + menunggu + '</span> pendaftar</div>' +
        (adaData && lama ? '<div class="ka-sub">' + lama + ' di antaranya sudah lebih dari 3 hari</div>' : '') +
      '</div>' +
      '<svg class="ic" aria-hidden="true"><use href="#i-maju"></use></svg></a>';
  }

  /* ---------- Dashboard ---------- */
  ENTER.dashboard = function () { loadDashboard(); };

  function loadDashboard(paksa) {
    var box = $('#inner-dashboard');
    if (S.cache.dashboard) renderDashboard(S.cache.dashboard);
    else box.innerHTML = skeleton(4);
    var pakai = function (res) {
      S.cache.dashboard = res.data;
      if (S.current === 'dashboard') renderDashboard(res.data);
    };
    Data.ambil('getDashboardStats', [S.token], {
      silent: !!S.cache.dashboard, paksa: !!paksa, saatSegar: pakai
    }).then(pakai).catch(fail);
  }

  function renderDashboard(d) {
    var box = $('#inner-dashboard');
    var ps = d.perStatus, total = d.total || 0;
    var pct = function (n) { return total ? (n / total * 100) : 0; };
    var a = pct(ps.Menunggu), b = a + pct(ps.Diterima), du = b + pct(ps['Daftar Ulang'] || 0);
    var donut = total
      ? 'conic-gradient(var(--st-menunggu-line) 0 ' + a + '%, var(--p500) ' + a + '% ' + b + '%, '
        + 'var(--primary-action) ' + b + '% ' + du + '%, var(--danger) ' + du + '% 100%)'
      : 'conic-gradient(var(--mint) 0 100%)';
    var kpi = function (label, val, sub, cls, icon, pill, pillVal) {
      return '<div class="kpi ' + (cls || '') + '">' +
        '<div class="k-head"><span class="k-label">' + esc(label) + '</span>' +
        '<span class="k-ico" aria-hidden="true"><svg class="ic"><use href="#i-' + (icon || 'info') + '"></use></svg></span></div>' +
        '<div class="k-value">' + esc(val) + '</div>' +
        '<div class="k-sub">' + esc(sub) + '</div>' +
        (pill ? '<div class="k-foot"><span class="k-pill">' + esc(pill) + '</span>' +
          '<span class="mono small muted">' + esc(pillVal || '') + '</span></div>' : '') +
        '</div>';
    };
    var jenjangBars = (d.perJenjang || []).map(function (j) { return kuotaBar(j.terisi, j.kuota, j.nama); }).join('') ||
      '<p class="muted small">Belum ada data kuota.</p>';
    var jurBars = (d.perJurusan || []).filter(function (x) { return x.kuota > 0; }).map(function (x) {
      return kuotaBar(x.terisi, x.kuota, x.kode + ' · ' + x.nama);
    }).join('');
    var berkasBars = [['KK', 'Kartu Keluarga'], ['KTP', 'KTP orang tua / wali'], ['SKL', 'Ijazah / SKL'], ['FOTO', 'Pas foto (opsional)']]
      .map(function (p) { return barSimple(d.berkas[p[0]] || 0, total, p[1]); }).join('');
    var legend = [['Menunggu', 'st-menunggu-line', ps.Menunggu], ['Diterima', 'p500', ps.Diterima],
      ['Daftar Ulang', 'primary-action', ps['Daftar Ulang'] || 0], ['Ditolak', 'danger', ps.Ditolak]]
      .map(function (l) {
        var persen = total ? Math.round(l[2] / total * 100) : 0;
        return '<li><span style="display:flex;align-items:center;gap:10px">' +
          '<span class="sw" style="background:var(--' + l[1] + ')" aria-hidden="true"></span>' + esc(l[0]) + '</span>' +
          '<span><strong>' + l[2] + '</strong> <span class="muted small">· ' + persen + '%</span></span></li>';
      }).join('');
    var insights = (d.insights || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    box.innerHTML =
      kartuAntrean(ps.Menunggu) +
      '<div class="page-head" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-end">' +
      '<div><span class="eyebrow">Ringkasan · T.A. ' + esc(d.tahunAjaran) + ' · diperbarui ' + esc(fmtTgl(d.diperbarui)) + '</span>' +
      '<h1>Dashboard PPDB</h1></div>' +
      '<button class="btn btn-sm" type="button" data-action="dash-refresh"><svg class="ic" aria-hidden="true"><use href="#i-segarkan"></use></svg> Segarkan</button>' +
      '</div></div>' +
      '<div class="kpi-grid">' +
      kpi('Total pendaftar', total, 'Formulir masuk tahun ajaran berjalan', '', 'orang-grup',
        'Kuota ' + (d.totalKuota ? Math.round(d.totalTerisi / d.totalKuota * 100) : 0) + '%', 'Pagu ' + d.totalKuota) +
      kpi('Menunggu verifikasi', ps.Menunggu, 'Perlu pengecekan KK, KTP, dan SKL', 'is-warn', 'pasir',
        'Prioritas panitia', 'SLA 1×24 jam') +
      kpi('Diterima', ps.Diterima, 'Siap daftar ulang fisik di sekretariat', '', 'centang-bulat',
        'Status sah', total ? Math.round(ps.Diterima / total * 100) + '% terverifikasi' : '0%') +
      kpi('Ditolak', ps.Ditolak, 'Berkas tidak lolos seleksi administrasi', 'is-danger', 'segitiga',
        'Menunggu respon wali', total ? Math.round(ps.Ditolak / total * 100) + '%' : '0%') +
      '</div>' +
      '<div class="kpi-grid" style="margin-top:12px">' +
      kpi('Kuota terisi', d.totalTerisi + ' / ' + d.totalKuota, 'Akumulasi seluruh jenjang', 'is-terracotta', 'diagram',
        'Sisa ' + Math.max(0, d.totalKuota - d.totalTerisi) + ' kursi', '') +
      kpi('Santri MUKIM', d.perKategori.MUKIM, 'Tinggal di asrama, pembinaan 24 jam', '', 'asrama',
        'Asrama', '') +
      kpi('Santri NONMUKIM', d.perKategori.NONMUKIM, 'Tinggal di rumah sendiri, pulang-pergi', '', 'cabang',
        'Rumah sendiri', '') +
      kpi('Sudah daftar ulang', ps['Daftar Ulang'] || 0, 'Resmi tercatat & dikirim ke Buku Induk', '', 'orang-centang',
        'Tuntas', total ? Math.round((ps['Daftar Ulang'] || 0) / total * 100) + '%' : '0%') +
      '</div>' +
      '<div class="grid-2" style="margin-top:16px">' +
      '<section class="card"><div class="card-h"><span class="section-idx">01</span><span class="eyebrow">Kuota per jenjang</span></div>' +
      jenjangBars + (jurBars ? '<div class="hairline"></div><div class="eyebrow" style="margin-bottom:10px">Peminatan jurusan</div>' + jurBars : '') + '</section>' +
      '<section class="card"><div class="card-h"><span class="section-idx">02</span><span class="eyebrow">Komposisi status</span></div>' +
      '<div class="donut-wrap"><div class="donut" role="img" aria-label="Menunggu ' + ps.Menunggu + ', diterima ' + ps.Diterima + ', ditolak ' + ps.Ditolak + '" style="background:' + donut + '">' +
      '<div class="d-center"><strong>' + total + '</strong>pendaftar</div></div>' +
      '<ul class="donut-legend">' + legend + '</ul></div></section>' +
      '</div>' +
      '<div class="grid-2" style="margin-top:16px">' +
      '<div class="insight-panel"><span class="eyebrow">Insight otomatis (berbasis aturan)</span><ul>' + (insights || '<li>Belum ada data.</li>') + '</ul></div>' +
      '<section class="card"><div class="card-h"><span class="section-idx">03</span><span class="eyebrow">Kelengkapan berkas</span></div>' + berkasBars + '</section>' +
      '</div>' +
      (isPanitia() ? '<div class="btn-row" style="margin-top:16px"><button class="btn btn-primary" type="button" data-action="go" data-view="verifikasi">Buka antrean verifikasi <svg class="ic" aria-hidden="true"><use href="#i-kanan"></use></svg></button></div>' : '');
  }

  /* ---------- Data pendaftar (tabel, filter, halaman, batch) ---------- */
  var debTable = debounce(function () { renderDataTable(); }, 180);

  function fetchData(opts) {
    return Data.ambil('getDataPendaftar', [S.token], opts).then(function (res) {
      S.cache.data = res.data;
      var ada = {};
      res.data.rows.forEach(function (r) { ada[r.noReg] = true; });
      Object.keys(S.sel).forEach(function (k) { if (!ada[k]) delete S.sel[k]; });
      renderPanelNav();
      return res.data;
    });
  }

  ENTER.data = function () {
    if (S.detailNoReg) return renderDetail();
    loadData();
  };

  function ensureDataShell() {
    var box = $('#inner-data');
    if (!box.querySelector('#dataBody')) renderDataShell();
  }

  function loadData() {
    var box = $('#inner-data');
    if (S.cache.data) ensureDataShell(); else box.innerHTML = skeleton(4);
    fetchData({ silent: !!S.cache.data }).then(function () {
      ensureDataShell();
      renderDataTable();
    }).catch(fail);
    if (S.cache.data) renderDataTable();
  }

  function renderDataShell() {
    var f = S.filter;
    var jen = ((S.cfg && S.cfg.jenjang) || []).map(function (j) {
      return '<option value="' + esc(j.kode) + '"' + (f.jenjang === j.kode ? ' selected' : '') + '>' + esc(j.nama) + '</option>';
    }).join('');
    var st = STATUS_LIST.map(function (s) {
      return '<option value="' + s + '"' + (f.status === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('');
    $('#inner-data').innerHTML =
      '<div class="page-head" style="margin-bottom:14px"><span class="eyebrow">T.A. ' + esc(S.cfg ? S.cfg.tahunAjaran : '') + ' · <span id="dataTotal">–</span></span>' +
      '<h1>Data pendaftar</h1>' +
      '<p class="muted small">NIK di tabel ditampilkan sebagian. Buka detail untuk data lengkap.</p></div>' +
      '<div class="toolbar" role="search">' +
      '<input class="input" type="search" data-role="cari" aria-label="Cari pendaftar" placeholder="Cari nama, NIK, nomor registrasi, atau asal sekolah" value="' + esc(f.q) + '">' +
      '<div class="saringan">' +
      '<select class="select" data-role="f-jenjang" aria-label="Filter jenjang"><option value="">Semua jenjang</option>' + jen + '</select>' +
      '<select class="select" data-role="f-status" aria-label="Filter status"><option value="">Semua status</option>' + st + '</select>' +
      '<select class="select" data-role="f-kategori" aria-label="Filter kategori">' +
      '<option value="">Semua kategori</option>' +
      '<option value="MUKIM"' + (f.kategori === 'MUKIM' ? ' selected' : '') + '>MUKIM (asrama)</option>' +
      '<option value="NONMUKIM"' + (f.kategori === 'NONMUKIM' ? ' selected' : '') + '>NONMUKIM (pulang-pergi)</option></select>' +
      // Di layar HP baris header tabel disembunyikan, sehingga tidak ada lagi
      // kolom yang bisa diklik untuk mengurutkan. Pengurutan perlu tempatnya
      // sendiri — kalau tidak, fiturnya hilang begitu saja di ponsel.
      '<select class="select" data-role="f-urut" aria-label="Urutkan daftar">' +
      URUTAN.map(function (u) {
        return '<option value="' + u.kode + '"' + (f.urut === u.kode ? ' selected' : '') + '>' + esc(u.label) + '</option>';
      }).join('') +
      '</select>' +
      '</div>' +
      '</div>' +
      '<div class="batch-bar" id="batchBar" hidden>' +
      '<span id="batchCount" class="mono small">0 dipilih</span>' +
      '<input class="input" data-role="catatan" aria-label="Catatan untuk perubahan status" placeholder="Catatan (opsional)" maxlength="500">' +
      '<button class="btn btn-sm btn-primary" type="button" data-action="batch" data-status="Diterima">Tandai diterima</button>' +
      '<button class="btn btn-sm btn-dark" type="button" data-action="batch" data-status="Daftar Ulang">Tandai daftar ulang</button>' +
      '<button class="btn btn-sm btn-danger" type="button" data-action="batch" data-status="Ditolak">Tandai ditolak</button>' +
      '<button class="btn btn-sm" type="button" data-action="batch-clear">Batal pilih</button>' +
      '</div>' +
      '<div class="table-wrap"><table class="grid"><thead><tr>' +
      '<th scope="col" class="td-check"><input type="checkbox" data-role="sel-all" aria-label="Pilih semua di halaman ini"></th>' +
      '<th scope="col">No. registrasi</th><th scope="col">Nama santri</th><th scope="col">Jenjang</th>' +
      '<th scope="col">Kategori</th><th scope="col">Berkas</th><th scope="col">Status</th>' +
      '<th scope="col"><span class="visually-hidden">Aksi</span></th></tr></thead>' +
      '<tbody id="dataBody"></tbody></table></div>' +
      '<div class="pager" id="dataPager"></div>';
  }

  /** Pilihan urutan. "lama" lebih dulu karena itu pertanyaan panitia tiap pagi:
   *  siapa yang paling lama menunggu diperiksa. */
  var URUTAN = [
    { kode: 'lama', label: 'Paling lama menunggu' },
    { kode: 'baru', label: 'Terbaru mendaftar' },
    { kode: 'nama', label: 'Nama A–Z' },
    { kode: 'jenjang', label: 'Jenjang' }
  ];

  function bandingUrut(kode) {
    if (kode === 'baru') {
      return function (a, b) { return String(a.tanggalDaftar) < String(b.tanggalDaftar) ? 1 : -1; };
    }
    if (kode === 'nama') {
      return function (a, b) { return String(a.nama).localeCompare(String(b.nama), 'id'); };
    }
    if (kode === 'jenjang') {
      return function (a, b) {
        var j = String(a.jenjang).localeCompare(String(b.jenjang), 'id');
        return j !== 0 ? j : String(a.nama).localeCompare(String(b.nama), 'id');
      };
    }
    // 'lama': yang paling awal mendaftar ada di atas
    return function (a, b) { return String(a.tanggalDaftar) > String(b.tanggalDaftar) ? 1 : -1; };
  }

  function dataRowsFiltered() {
    var rows = (S.cache.data && S.cache.data.rows) || [];
    var f = S.filter;
    return rows.filter(function (r) {
      if (f.status && r.status !== f.status) return false;
      if (f.jenjang && r.jenjang !== f.jenjang) return false;
      if (f.kategori && r.kategori !== f.kategori) return false;
      if (f.q) {
        var hay = (r.noReg + ' ' + r.nama + ' ' + r.nik + ' ' + r.asal).toLowerCase();
        if (hay.indexOf(f.q) === -1) return false;
      }
      return true;
    }).sort(bandingUrut(S.filter.urut));
  }

  function renderDataTable() {
    var body = $('#dataBody');
    if (!body) return;
    var all = dataRowsFiltered();
    var pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    S.page = Math.min(Math.max(1, S.page), pages);
    var start = (S.page - 1) * PAGE_SIZE;
    var slice = all.slice(start, start + PAGE_SIZE);
    var canBatch = isPanitia();
    var tRows = (S.cache.data && S.cache.data.rows) || [];
    setText('#dataTotal', tRows.length + ' pendaftar');

    // Di ponsel baris tabel digambar sebagai kartu tersendiri. Mengubah tabel
    // menjadi kartu lewat CSS saja menghasilkan deretan label-nilai yang
    // memaksa nama santri terjepit di kolom sempit — padahal nama itulah yang
    // dicari mata lebih dulu.
    if (layarSempit()) {
      body.innerHTML = slice.length
        ? slice.map(function (r) { return kartuPendaftar(r, canBatch); }).join('')
        : '<tr><td><div class="empty"><svg class="ic" aria-hidden="true"><use href="#i-kotak-masuk"></use></svg><p>Tidak ada data yang sesuai filter.</p></div></td></tr>';
      selarasPilihSemua(slice);
      renderPager(all.length, pages, start, slice.length);
      updateBatchBar();
      return;
    }

    body.innerHTML = slice.length ? slice.map(function (r) {
      var checked = S.sel[r.noReg] ? ' checked' : '';
      return '<tr>' +
        '<td class="td-check" data-label="Pilih"><input type="checkbox" data-role="sel-row" value="' + esc(r.noReg) + '"' + checked +
        (canBatch ? '' : ' disabled') + ' aria-label="Pilih ' + esc(r.nama) + '"></td>' +
        '<td data-label="No. registrasi"><span class="cell-reg">' + esc(r.noReg) + '</span>' +
        '<div class="cell-meta">' + esc(fmtTgl(r.tanggalDaftar)) + '</div></td>' +
        '<td data-label="Nama santri"><div class="cell-name">' + esc(r.nama) + '</div>' +
        '<div class="cell-meta">NIK ' + esc(maskNik(r.nik)) + '</div></td>' +
        '<td data-label="Jenjang"><span class="tag-jenjang ' + tagJenjang(r.jenjang) + '">' +
        esc(r.jenjang) + (r.jurusan ? ' · ' + esc(r.jurusan) : '') + '</span></td>' +
        '<td data-label="Kategori"><span class="kat' + (r.kategori === 'MUKIM' ? '' : ' is-nonmukim') + '">' + esc(r.kategori) + '</span></td>' +
        '<td data-label="Berkas">' + berkasMini(r.berkas) + '</td>' +
        '<td data-label="Status">' + statusBadge(r.status) + '</td>' +
        '<td class="td-actions"><button class="btn btn-sm' + (canBatch && r.status === 'Menunggu' ? ' btn-primary' : '') +
        '" type="button" data-action="open-detail" data-no="' + esc(r.noReg) + '">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-' + (canBatch ? 'dokumen' : 'mata') + '"></use></svg> ' +
        (canBatch ? 'Periksa' : 'Lihat') + '</button></td></tr>';
    }).join('') : '<tr><td colspan="8"><div class="empty"><svg class="ic" aria-hidden="true"><use href="#i-kotak-masuk"></use></svg><p>Tidak ada data yang sesuai filter.</p></div></td></tr>';

    selarasPilihSemua(slice);
    renderPager(all.length, pages, start, slice.length);
    updateBatchBar();
  }

  function selarasPilihSemua(slice) {
    var all2 = $('[data-role="sel-all"]');
    if (!all2) return;
    var n = slice.filter(function (r) { return S.sel[r.noReg]; }).length;
    all2.checked = slice.length > 0 && n === slice.length;
    all2.indeterminate = n > 0 && n < slice.length;
  }

  function layarSempit() {
    try { return window.matchMedia && window.matchMedia('(max-width: 767px)').matches; }
    catch (e) { return false; }
  }

  /** Berapa lama pendaftar ini menunggu, dalam kata yang langsung terbaca. */
  function lamaMenunggu(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return { teks: '', lama: false };
    var jam = Math.floor((Date.now() - t) / 3600000);
    if (jam < 1) return { teks: 'baru saja', lama: false };
    if (jam < 24) return { teks: jam + ' jam', lama: false };
    var hari = Math.floor(jam / 24);
    return { teks: hari + ' hari', lama: hari >= 3 };
  }

  /**
   * Satu pendaftar sebagai kartu: nama dan status dulu, lalu nomor registrasi,
   * lalu jenjang, kategori, dan lama menunggu. Lama menunggu berubah oranye
   * setelah tiga hari — itu ambang yang dipakai panitia untuk mendahulukan.
   */
  function kartuPendaftar(r, canBatch) {
    var dipilih = !!S.sel[r.noReg];
    var tunggu = r.status === 'Menunggu' ? lamaMenunggu(r.tanggalDaftar) : { teks: fmtTgl(r.tanggalDaftar), lama: false };
    return '<tr class="kartu-pendaftar' + (dipilih ? ' is-dipilih' : '') + '">' +
      '<td>' +
        '<div class="kp-atas">' +
          '<input type="checkbox" data-role="sel-row" value="' + esc(r.noReg) + '"' + (dipilih ? ' checked' : '') +
            (canBatch ? '' : ' disabled') + ' aria-label="Pilih ' + esc(r.nama) + '">' +
          '<button class="kp-nama" type="button" data-action="open-detail" data-no="' + esc(r.noReg) + '">' +
            esc(r.nama) + '</button>' +
          statusBadge(r.status) +
        '</div>' +
        '<div class="kp-reg mono">' + esc(r.noReg) + '</div>' +
        '<div class="kp-bawah">' +
          '<span class="tag-jenjang ' + tagJenjang(r.jenjang) + '">' + esc(r.jenjang) +
            (r.jurusan ? ' · ' + esc(r.jurusan) : '') + '</span>' +
          '<span class="kp-kat">' + esc(r.kategori) + '</span>' +
          '<span class="kp-tunggu' + (tunggu.lama ? ' is-lama' : '') + '">' + esc(tunggu.teks) + '</span>' +
        '</div>' +
      '</td></tr>';
  }

  function updateBatchBar() {
    var n = Object.keys(S.sel).length;
    var bb = $('#batchBar');
    if (!bb) return;
    show(bb, isPanitia() && n > 0);
    setText('#batchCount', n + ' dipilih');
  }

  function renderPager(total, pages, start, n) {
    var el = $('#dataPager');
    if (!el) return;
    if (!total) { el.innerHTML = ''; return; }
    var btns = '', gap = false;
    for (var i = 1; i <= pages; i++) {
      if (pages > 7 && i !== 1 && i !== pages && Math.abs(i - S.page) > 1) {
        if (!gap) btns += '<span class="small muted" aria-hidden="true">…</span>';
        gap = true;
        continue;
      }
      gap = false;
      btns += '<button type="button" class="btn btn-sm" data-action="page" data-page="' + i + '"' +
        (i === S.page ? ' aria-current="page"' : '') + '>' + i + '</button>';
    }
    el.innerHTML = '<span class="small muted">Menampilkan ' + (start + 1) + '–' + (start + n) + ' dari ' + total + '</span>' +
      '<div class="pages">' +
      '<button class="btn btn-sm" type="button" data-action="page" data-page="' + (S.page - 1) + '"' + (S.page <= 1 ? ' disabled' : '') + '>← Prev</button>' +
      btns +
      '<button class="btn btn-sm" type="button" data-action="page" data-page="' + (S.page + 1) + '"' + (S.page >= pages ? ' disabled' : '') + '>Next →</button>' +
      '</div>';
  }

  function pageRows() {
    var all = dataRowsFiltered();
    var start = (S.page - 1) * PAGE_SIZE;
    return all.slice(start, start + PAGE_SIZE);
  }

  /* Ubah status banyak pendaftar: optimistic + rollback bila gagal. */
  function batchStatus(status) {
    var noRegs = Object.keys(S.sel);
    if (!noRegs.length || !isPanitia()) return;
    var catEl = $('[data-role="catatan"]');
    var catatan = catEl ? catEl.value.trim() : '';
    var go = function () {
      var rows = (S.cache.data && S.cache.data.rows) || [];
      var backup = rows.filter(function (r) { return S.sel[r.noReg]; }).map(function (r) {
        return { row: r, status: r.status, catatan: r.catatan };
      });
      var selBackup = S.sel;
      backup.forEach(function (b) { b.row.status = status; if (catatan) b.row.catatan = catatan; });
      S.sel = {};
      renderDataTable();
      renderPanelNav();
      api('updateStatusMassal', [S.token, noRegs, status, catatan],
        { sesudah: [['getDashboardStats', {}]] }).then(function (res) {
        toast(res.message, 'success', 'Status diperbarui');
        Data.setelahTulis([['getDashboardStats', [S.token]]], res.sesudah);
        var titipan = res.sesudah && res.sesudah[0];
        S.cache.dashboard = (titipan && titipan.success) ? titipan.data : null;
        if (!S.cache.dashboard) delete S.cache.dashboard;
        if (catEl) catEl.value = '';
      }).catch(function (err) {
        backup.forEach(function (b) { b.row.status = b.status; b.row.catatan = b.catatan; });
        S.sel = selBackup;
        renderDataTable();
        renderPanelNav();
        fail(err);
      });
    };
    if (noRegs.length > 1) {
      confirmDialog('Ubah status ' + noRegs.length + ' pendaftar?',
        'Semua pendaftar terpilih akan diubah menjadi "' + status + '". Tindakan ini tercatat di log aktivitas.',
        { danger: status === 'Ditolak', label: 'Ya, ubah status' })
        .then(function (ok) { if (ok) go(); });
    } else {
      go();
    }
  }

  /* ---------- Antrean verifikasi & detail dossier ---------- */
  ENTER.verifikasi = function () {
    if (S.detailNoReg) return renderDetail();
    loadQueue();
  };

  function loadQueue() {
    var box = $('#inner-verifikasi');
    if (S.cache.data) renderQueue(); else box.innerHTML = skeleton(3);
    fetchData({ silent: !!S.cache.data }).then(function () {
      if (S.current === 'verifikasi' && !S.detailNoReg) renderQueue();
    }).catch(fail);
  }

  function renderQueue() {
    var box = $('#inner-verifikasi');
    var rows = ((S.cache.data && S.cache.data.rows) || []).filter(function (r) { return r.status === 'Menunggu'; })
      .sort(function (a, b) { return String(a.tanggalDaftar) > String(b.tanggalDaftar) ? 1 : -1; });
    var head = '<div class="page-head" style="margin-bottom:14px"><span class="eyebrow">Antrean · SOP 1×24 jam</span>' +
      '<h1>Verifikasi berkas</h1>' +
      '<p class="muted">' + rows.length + ' pendaftar menunggu keputusan, diurutkan dari yang tertua.</p></div>';
    var aksi = rows.length
      ? '<div class="btn-row" style="margin-bottom:12px"><button class="btn btn-primary" type="button" data-action="open-detail" data-no="' + esc(rows[0].noReg) + '">Periksa yang tertua <svg class="ic" aria-hidden="true"><use href="#i-kanan"></use></svg></button></div>'
      : '';
    var list = rows.slice(0, 50).map(function (r) {
      return '<article class="card" style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between">' +
        '<div style="min-width:0"><span class="mono small muted">' + esc(r.noReg) + ' · ' + esc(fmtTgl(r.tanggalDaftar)) + '</span>' +
        '<div style="font-weight:600;font-size:1.05rem">' + esc(r.nama) + '</div>' +
        '<div class="small muted">' + esc(r.jenjang) + (r.jurusan ? ' · ' + esc(r.jurusan) : '') + ' · ' + esc(r.kategori) + ' · ' + esc(r.asal) + '</div></div>' +
        '<div class="btn-row">' + berkasMini(r.berkas) +
        '<button class="btn btn-sm btn-primary" type="button" data-action="open-detail" data-no="' + esc(r.noReg) + '">Periksa</button></div></article>';
    }).join('');
    box.innerHTML = head + aksi +
      (rows.length ? '<div class="stack">' + list + '</div>' +
        (rows.length > 50 ? '<p class="small muted" style="margin-top:10px">Menampilkan 50 antrean tertua.</p>' : '')
        : '<div class="empty"><svg class="ic" aria-hidden="true"><use href="#i-centang-bulat"></use></svg><p>Antrean kosong. Semua pendaftar sudah diperiksa.</p></div>');
  }

  function openDetail(noReg) {
    S.detailNoReg = noReg;
    navigateTo(isPanitia() ? 'verifikasi' : 'data', { noScroll: true });
  }

  function renderDetail() {
    var box = $(S.current === 'data' ? '#inner-data' : '#inner-verifikasi');
    var noReg = S.detailNoReg;
    if (!noReg) return;
    box.innerHTML = skeleton(2);
    api('getDetailPendaftar', [S.token, noReg]).then(function (res) {
      if (S.detailNoReg !== noReg) return;
      S.detail = res.data;
      drawDetail();
    }).catch(function (err) {
      if (err.silent) return;
      box.innerHTML = '<div class="btn-row" style="margin-bottom:12px"><button class="btn btn-sm" type="button" data-action="back-list">← Kembali ke daftar</button></div>' +
        '<div class="error-box is-open" role="alert">' + esc(err.message) + '</div>';
    });
  }

  function kvRow(k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>'; }

  function drawDetail() {
    var box = $(S.current === 'data' ? '#inner-data' : '#inner-verifikasi');
    var d = S.detail.detail;
    var canP = !!S.detail.bisaPratinjau;
    var labels = { KK: 'KK', KTP: 'KTP', SKL: 'SKL / Ijazah', FOTO: 'Pas foto' };
    var berkas = ['KK', 'KTP', 'SKL', 'FOTO'].map(function (k) {
      var ada = !!d.berkas[k];
      if (!ada) return '<button class="btn" type="button" disabled><span class="chip ' + (k === 'FOTO' ? 'opt' : 'miss') + '">' + (k === 'FOTO' ? 'OPSI' : 'KOSONG') + '</span> ' + esc(labels[k]) + '</button>';
      return '<button class="btn" type="button" data-action="berkas-view" data-kode="' + k + '"' + (canP ? '' : ' disabled') + '>' +
        '<span class="chip ok">ADA</span> ' + esc(labels[k]) + '</button>';
    }).join('');
    var wa = String(d.noWa || '');
    var pesan = 'Assalamu\'alaikum, wali dari ' + d.nama + ' (No. Reg ' + d.noReg + '). Status pendaftaran: ' + d.status + '.' + (d.catatan ? ' Catatan: ' + d.catatan : '');
    var decision = canP && isPanitia()
      ? '<section class="card" style="margin-top:16px"><div class="card-h"><span class="section-idx">03</span><span class="eyebrow">Keputusan</span></div>' +
        '<div class="decision">' +
        '<label class="field-label" for="decKet">Catatan (opsional, maks 500 karakter)</label>' +
        '<textarea class="textarea" id="decKet" rows="2" maxlength="500" placeholder="Contoh: Ijazah kurang jelas, mohon unggah ulang."></textarea>' +
        '<div class="btn-row">' +
        '<button class="btn btn-primary" type="button" data-action="set-status" data-status="Diterima"><svg class="ic" aria-hidden="true"><use href="#i-centang"></use></svg> Tetapkan diterima</button>' +
        '<button class="btn btn-danger" type="button" data-action="set-status" data-status="Ditolak"><svg class="ic" aria-hidden="true"><use href="#i-tutup"></use></svg> Tetapkan ditolak</button>' +
        (d.status === 'Diterima' ? '<button class="btn btn-dark" type="button" data-action="set-status" data-status="Daftar Ulang"><svg class="ic" aria-hidden="true"><use href="#i-orang-centang"></use></svg> Tandai sudah daftar ulang</button>' : '') +
        (d.status !== 'Menunggu' ? '<button class="btn" type="button" data-action="set-status" data-status="Menunggu">Kembalikan ke menunggu</button>' : '') +
        '<a class="btn" href="https://wa.me/' + esc(wa) + '?text=' + encodeURIComponent(pesan) + '" target="_blank" rel="noopener"><svg class="ic" aria-hidden="true"><use href="#i-whatsapp"></use></svg> Hubungi wali</a>' +
        '</div></div></section>'
      : '';
    box.innerHTML =
      '<div class="btn-row" style="margin-bottom:12px"><button class="btn btn-sm" type="button" data-action="back-list">← Kembali ke daftar</button></div>' +
      '<div class="page-head" style="margin-bottom:16px"><span class="eyebrow">Dossier · ' + esc(d.noReg) + '</span>' +
      '<h1>' + esc(d.nama) + '</h1><div style="margin-top:8px">' + statusBadge(d.status) + '</div></div>' +
      '<div class="grid-2">' +
      '<section class="card"><div class="card-h"><span class="section-idx">01</span><span class="eyebrow">Biodata</span></div>' +
      '<dl class="kv-list">' +
      kvRow('Jenjang', d.jenjang + (d.jurusan ? ' · ' + d.jurusan : '')) +
      kvRow('Kategori', KAT_LABEL[d.kategori] || d.kategori) +
      kvRow('NIK', d.nik) + kvRow('NISN', d.nisn || '–') +
      kvRow('Tempat, tanggal lahir', d.tempatLahir + ', ' + fmtTgl(d.tanggalLahir, true)) +
      kvRow('Jenis kelamin', d.jenisKelamin) + kvRow('Alamat', d.alamat) +
      kvRow('WhatsApp wali', '+' + wa) + kvRow('Email', d.email || '–') +
      kvRow('Nama ayah', d.namaAyah) + kvRow('Nama ibu', d.namaIbu) +
      kvRow('Pekerjaan orang tua', d.pekerjaanOrtu || '–') + kvRow('Asal sekolah', d.asal) +
      kvRow('Didaftarkan', fmtTgl(d.tanggalDaftar)) +
      kvRow('Terakhir diverifikasi', d.tanggalVerifikasi ? fmtTgl(d.tanggalVerifikasi) + (d.diverifikasiOleh ? ' oleh ' + d.diverifikasiOleh : '') : 'belum') +
      kvRow('Catatan', d.catatan || '–') +
      '</dl></section>' +
      '<section class="card"><div class="card-h"><span class="section-idx">02</span><span class="eyebrow">Berkas digital</span></div>' +
      '<div class="berkas-tabs">' + berkas + '</div>' +
      '<p class="small muted">' + (canP ? 'Pratinjau dicatat di log aktivitas.' : 'Pratinjau berkas hanya untuk Panitia.') + '</p>' +
      '<div class="note-box"><span class="eyebrow">Jadwal validasi fisik</span>' + esc(S.detail.lokasiValidasi || '') + '<br>' +
      (S.detail.jadwalValidasi || []).map(function (j) { return esc(j.hari) + ': ' + esc(j.jam); }).join('<br>') + '</div>' +
      '</section></div>' + decision;
  }

  function viewBerkas(kode) {
    var d = S.detail && S.detail.detail;
    if (!d) return;
    var labels = { KK: 'Kartu Keluarga', KTP: 'KTP orang tua / wali', SKL: 'Ijazah / SKL', FOTO: 'Pas foto' };
    api('getBerkasBase64', [S.token, d.noReg, kode]).then(function (res) {
      openPreview(labels[kode] + ' · ' + d.noReg, res.data.base64, res.data.mime, res.data.nama);
    }).catch(fail);
  }

  /* Keputusan satu pendaftar: optimistic, dengan rollback. */
  function decideStatus(status) {
    var d = S.detail && S.detail.detail;
    if (!d || !isPanitia()) return;
    var ketEl = $('#decKet');
    var ket = ketEl ? ketEl.value.trim() : '';
    var row = findRow(d.noReg);
    var prev = { status: d.status, catatan: d.catatan, rowStatus: row ? row.status : null };
    var go = function () {
      d.status = status;
      if (ket) d.catatan = ket;
      if (row) row.status = status;
      drawDetail();
      renderPanelNav();
      api('updateStatusMassal', [S.token, [d.noReg], status, ket],
        { sesudah: [['getDashboardStats', {}]] }).then(function (res) {
        toast(res.message, 'success', 'Keputusan tersimpan');
        Data.setelahTulis([['getDashboardStats', [S.token]]], res.sesudah);
        var titipan = res.sesudah && res.sesudah[0];
        if (titipan && titipan.success) S.cache.dashboard = titipan.data;
        else delete S.cache.dashboard;
      }).catch(function (err) {
        d.status = prev.status; d.catatan = prev.catatan;
        if (row) row.status = prev.rowStatus;
        drawDetail();
        renderPanelNav();
        fail(err);
      });
    };
    if (status === 'Ditolak') {
      confirmDialog('Tetapkan ditolak?', 'Pendaftar ' + d.nama + ' akan berstatus Ditolak. Pastikan catatan alasan sudah diisi.', { danger: true, label: 'Ya, tetapkan ditolak' })
        .then(function (ok) { if (ok) go(); });
    } else {
      go();
    }
  }


  /* ---------- Rekap & ekspor CSV (Panitia) ---------- */
  ENTER.rekap = function () { renderRekap(); };

  function renderRekap() {
    var box = $('#inner-rekap');
    var jen = ((S.cfg && S.cfg.jenjang) || []).map(function (j) {
      return '<option value="' + esc(j.kode) + '">' + esc(j.nama) + '</option>';
    }).join('');
    var presets = [['', 'Semua'], ['Menunggu', 'Menunggu'], ['Diterima', 'Diterima'], ['Ditolak', 'Ditolak']]
      .map(function (p) {
        return '<button type="button" class="btn btn-sm" data-action="rekap-preset" data-status="' + p[0] + '">' + p[1] + '</button>';
      }).join('');
    var checks = STATUS_LIST.map(function (s) {
      return '<label><input type="checkbox" data-role="rk" data-key="status" value="' + s + '"> ' + s + '</label>';
    }).join('');
    box.innerHTML =
      '<div class="page-head" style="margin-bottom:14px"><span class="eyebrow">Ekspor · CSV</span>' +
      '<h1>Rekap & ekspor data</h1>' +
      '<p class="muted small">Berkas CSV memakai pemisah titik koma dan dapat langsung dibuka di Microsoft Excel atau Google Sheets.</p></div>' +
      '<section class="card"><div class="card-h"><span class="section-idx">01</span><span class="eyebrow">Filter ekspor</span></div>' +
      '<div class="btn-row" style="margin-bottom:14px" role="group" aria-label="Pintasan status">' + presets + '</div>' +
      '<div class="filter-grid" style="display:grid;gap:12px">' +
      '<div><span class="field-label">Status</span><div class="check-chips">' + checks + '</div></div>' +
      '<div class="grid-2" style="gap:12px">' +
      '<div class="field"><label class="field-label" for="rkJenjang">Jenjang</label><select class="select" id="rkJenjang" data-role="rk" data-key="jenjang"><option value="">Semua jenjang</option>' + jen + '</select></div>' +
      '<div class="field"><label class="field-label" for="rkKategori">Kategori</label><select class="select" id="rkKategori" data-role="rk" data-key="kategori"><option value="">Semua kategori</option><option value="MUKIM">MUKIM (asrama)</option><option value="NONMUKIM">NONMUKIM (pulang-pergi)</option></select></div>' +
      '<div class="field"><label class="field-label" for="rkJurusan">Jurusan (SMK)</label><select class="select" id="rkJurusan" data-role="rk" data-key="jurusan"><option value="">Semua jurusan</option><option value="TKJ">TKJ</option><option value="TKR">TKR</option></select></div>' +
      '<div class="grid-2" style="gap:12px"><div class="field"><label class="field-label" for="rkDari">Tanggal daftar dari</label><input class="input" type="date" id="rkDari" data-role="rk" data-key="dari"></div>' +
      '<div class="field"><label class="field-label" for="rkSampai">sampai</label><input class="input" type="date" id="rkSampai" data-role="rk" data-key="sampai"></div></div>' +
      '</div></div>' +
      '<p class="small" id="rekapCount" aria-live="polite" style="margin:14px 0"></p>' +
      '<div class="btn-row"><button class="btn btn-primary" type="button" id="btnExport" data-action="rekap-export"><svg class="ic" aria-hidden="true"><use href="#i-unduh"></use></svg> Unduh CSV</button></div>' +
      '</section>';
    syncRekapForm();
    updateRekapCount();
    if (!S.cache.data) fetchData({ silent: true }).then(updateRekapCount).catch(fail);
  }

  function readRekapForm() {
    var r = S.rekap;
    r.status = $$('input[data-key="status"]:checked').map(function (i) { return i.value; });
    ['jenjang', 'kategori', 'jurusan', 'dari', 'sampai'].forEach(function (k) {
      var el = $('[data-key="' + k + '"]');
      r[k] = el ? el.value : '';
    });
  }

  function syncRekapForm() {
    var r = S.rekap;
    $$('input[data-key="status"]').forEach(function (i) { i.checked = r.status.indexOf(i.value) !== -1; });
    ['jenjang', 'kategori', 'jurusan', 'dari', 'sampai'].forEach(function (k) {
      var el = $('[data-key="' + k + '"]');
      if (el) el.value = r[k] || '';
    });
  }

  function filterRekap(rows) {
    var r = S.rekap;
    return rows.filter(function (x) {
      if (r.status.length && r.status.indexOf(x.status) === -1) return false;
      if (r.jenjang && x.jenjang !== r.jenjang) return false;
      if (r.kategori && x.kategori !== r.kategori) return false;
      if (r.jurusan && x.jurusan !== r.jurusan) return false;
      var tgl = String(x.tanggalDaftar || '').slice(0, 10);
      if (r.dari && tgl < r.dari) return false;
      if (r.sampai && tgl > r.sampai) return false;
      return true;
    });
  }

  function updateRekapCount() {
    var el = $('#rekapCount');
    if (!el) return;
    readRekapForm();
    var rows = (S.cache.data && S.cache.data.rows) || [];
    var n = filterRekap(rows).length;
    el.textContent = S.cache.data ? n + ' pendaftar sesuai filter akan diekspor.' : 'Memuat data…';
    var btn = $('#btnExport');
    if (btn) btn.disabled = !S.cache.data || n === 0;
  }

  function exportRekap() {
    readRekapForm();
    var f = { status: S.rekap.status, jenjang: S.rekap.jenjang, kategori: S.rekap.kategori, jurusan: S.rekap.jurusan, dari: S.rekap.dari, sampai: S.rekap.sampai };
    api('exportRekapCsv', [S.token, f]).then(function (res) {
      var d = res.data;
      unduhBlob(new Blob([d.csv], { type: 'text/csv;charset=utf-8' }), d.filename);
      toast(d.jumlah + ' baris diekspor.', 'success', 'Ekspor berhasil');
    }).catch(fail);
  }

  /* ---------- Pengaturan formulir (Admin) ---------- */
  ENTER.pengaturan = function () { loadPengaturan(); };

  function loadPengaturan() {
    var box = $('#inner-pengaturan');
    if (S.cache.pengaturan) {
      if (!box.querySelector('#formPengaturan')) renderPengaturan(S.cache.pengaturan);
    } else {
      box.innerHTML = skeleton(3);
    }
    Data.ambil('getPengaturanAdmin', [S.token], { silent: !!S.cache.pengaturan }).then(function (res) {
      S.cache.pengaturan = res.data;
      if (S.current === 'pengaturan' && !box.querySelector('#formPengaturan')) renderPengaturan(res.data);
    }).catch(fail);
  }

  function fieldIn(label, name, value, type, extra) {
    return '<div class="field"><label class="field-label" for="f_' + name + '">' + esc(label) + '</label>' +
      '<input class="input" id="f_' + name + '" name="' + name + '" type="' + (type || 'text') + '" value="' + esc(value) + '" ' + (extra || '') + '></div>';
  }

  function renderPengaturan(c) {
    var jenjangCards = (c.jenjang || []).map(function (j) {
      var jur = (j.jurusan || []).map(function (x) {
        return '<div class="field"><label class="field-label" for="kj_' + j.kode + '_' + x.kode + '">Kuota ' + esc(x.kode) + ' · ' + esc(x.nama) + '</label>' +
          '<input class="input num" id="kj_' + j.kode + '_' + x.kode + '" name="kuotaJ_' + j.kode + '_' + x.kode + '" type="number" min="0" max="5000" value="' + Number(x.kuota) + '"></div>';
      }).join('');
      return '<section class="card" style="margin-bottom:12px"><div class="card-h"><span class="section-idx">' + esc(j.kode) + '</span><span class="eyebrow">Jenjang</span></div>' +
        '<div class="grid-2">' +
        fieldIn('Nama jenjang', 'nama_' + j.kode, j.nama, 'text', 'maxlength="60"') +
        fieldIn('Kuota total', 'kuota_' + j.kode, Number(j.kuota), 'number', 'min="0" max="5000" inputmode="numeric"') +
        '</div>' +
        (jur ? '<div class="grid-2">' + jur + '</div>' : '') +
        fieldIn('Tautan grup WhatsApp (https://)', 'wa_' + j.kode, (c.waGrup && c.waGrup[j.kode]) || '', 'url', 'placeholder="https://chat.whatsapp.com/…"') +
        '</section>';
    }).join('');
    var jadwal = (c.jadwalValidasi || []).map(function (j) { return j.hari + ' | ' + j.jam; }).join('\n');
    $('#inner-pengaturan').innerHTML =
      '<div class="page-head" style="margin-bottom:14px"><span class="eyebrow">Admin · Konfigurasi formulir</span>' +
      '<h1>Pengaturan formulir</h1><p class="muted small">Perubahan langsung berlaku di halaman publik setelah disimpan.</p></div>' +
      '<form id="formPengaturan" novalidate>' +
      '<section class="card" style="margin-bottom:12px"><div class="card-h"><span class="section-idx">01</span><span class="eyebrow">Identitas instansi</span></div>' +
      '<div class="grid-2">' +
      fieldIn('Nama instansi', 'namaInstansi', c.namaInstansi, 'text', 'maxlength="120"') +
      fieldIn('Email instansi', 'emailInstansi', c.emailInstansi, 'email', 'maxlength="120"') +
      fieldIn('Telepon', 'telpInstansi', c.telpInstansi, 'text', 'maxlength="30"') +
      fieldIn('WhatsApp hotline', 'waHotline', c.waHotline, 'text', 'maxlength="30"') +
      '</div>' +
      '<div class="field"><label class="field-label" for="f_alamatInstansi">Alamat</label><textarea class="textarea" id="f_alamatInstansi" name="alamatInstansi" rows="2" maxlength="300">' + esc(c.alamatInstansi) + '</textarea></div>' +
      '</section>' +
      '<section class="card" style="margin-bottom:12px"><div class="card-h"><span class="section-idx">02</span><span class="eyebrow">Penerimaan</span></div>' +
      '<label class="checkline"><input type="checkbox" name="pendaftaranBuka"' + (c.pendaftaranBuka ? ' checked' : '') + '><span>Pendaftaran dibuka</span></label>' +
      '<div class="grid-2" style="margin-top:12px">' +
      fieldIn('Tahun ajaran (format 2026/2027)', 'tahunAjaran', c.tahunAjaran, 'text', 'pattern="\\d{4}/\\d{4}" maxlength="9"') +
      fieldIn('Gelombang', 'gelombang', c.gelombang, 'text', 'maxlength="120"') +
      // Mengisi ini memunculkan hitung mundur di halaman depan. Dikosongkan = tidak tampil.
      fieldIn('Tanggal pendaftaran ditutup (opsional)', 'tanggalTutup', c.tanggalTutup || '', 'date', '') +
      fieldIn('Format nomor registrasi (wajib memuat {NNNN})', 'formatNoReg', c.formatNoReg, 'text', 'maxlength="60"') +
      fieldIn('Lokasi validasi fisik', 'lokasiValidasi', c.lokasiValidasi, 'text', 'maxlength="120"') +
      '</div>' +
      '<div class="field"><label class="field-label" for="f_pesanTutup">Pesan saat pendaftaran ditutup</label><textarea class="textarea" id="f_pesanTutup" name="pesanTutup" rows="2" maxlength="300">' + esc(c.pesanTutup) + '</textarea></div>' +
      '<div class="field"><label class="field-label" for="f_jadwal">Jadwal validasi (satu baris per jadwal: hari | jam)</label><textarea class="textarea mono" id="f_jadwal" name="jadwal" rows="3">' + esc(jadwal) + '</textarea></div>' +
      '</section>' +
      '<div class="eyebrow" style="margin:18px 0 10px">Jenjang, kuota &amp; grup WhatsApp</div>' +
      jenjangCards +
      '<div class="btn-row" style="margin-top:8px"><button class="btn btn-primary" type="submit"><svg class="ic" aria-hidden="true"><use href="#i-simpan"></use></svg> Simpan pengaturan</button></div>' +
      '</form>';
  }

  function savePengaturan(f) {
    var cfg = S.cache.pengaturan;
    if (!cfg) return;
    var g = function (n) { var el = f.elements[n]; return el && el.value != null ? String(el.value).trim() : ''; };
    var jenjang = (cfg.jenjang || []).map(function (j) {
      return {
        kode: j.kode, nama: g('nama_' + j.kode) || j.nama, deskripsi: j.deskripsi,
        kuota: Number(g('kuota_' + j.kode)) || 0, kategori: j.kategori, aktif: j.aktif !== false,
        jurusan: (j.jurusan || []).map(function (x) {
          return { kode: x.kode, nama: x.nama, kuota: Number(g('kuotaJ_' + j.kode + '_' + x.kode)) || 0 };
        })
      };
    });
    var waGrup = {};
    (cfg.jenjang || []).forEach(function (j) { waGrup[j.kode] = g('wa_' + j.kode); });
    var jadwal = g('jadwal').split('\n').map(function (s) { return s.split('|'); })
      .filter(function (p) { return p.length === 2 && p[0].trim() && p[1].trim(); })
      .map(function (p) { return { hari: p[0].trim(), jam: p[1].trim() }; });
    var patch = {
      namaInstansi: g('namaInstansi'), alamatInstansi: g('alamatInstansi'), telpInstansi: g('telpInstansi'),
      emailInstansi: g('emailInstansi'), tahunAjaran: g('tahunAjaran'), gelombang: g('gelombang'),
      tanggalTutup: g('tanggalTutup'),
      pendaftaranBuka: !!f.elements.pendaftaranBuka.checked, pesanTutup: g('pesanTutup'),
      formatNoReg: g('formatNoReg'), lokasiValidasi: g('lokasiValidasi'), waHotline: g('waHotline'),
      jenjang: jenjang, waGrup: waGrup, jadwalValidasi: jadwal.length ? jadwal : cfg.jadwalValidasi
    };
    var btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    api('simpanPengaturan', [S.token, patch]).then(function (res) {
      S.cache.pengaturan = res.data;
      toast(res.message, 'success', 'Tersimpan');
      return api('getBootstrap', [], { silent: true }).then(function (b) { renderPublicShell(b.data); });
    }).catch(fail).then(function () { btn.disabled = false; });
  }

  /* ---------- Akun petugas & log (Admin) ---------- */
  ENTER.akun = function () { loadAkun(); };

  function loadAkun() {
    var box = $('#inner-akun');
    if (!box.querySelector('#akunBody')) {
      box.innerHTML =
        '<div class="page-head" style="margin-bottom:14px"><span class="eyebrow">Admin · Manajemen akun</span>' +
        '<h1>Akun petugas &amp; log aktivitas</h1><p class="muted small">Kata sandi sementara ditampilkan sekali. Petugas wajib menggantinya setelah masuk.</p></div>' +
        '<div class="grid-2">' +
        '<section class="card"><div class="card-h"><span class="section-idx">01</span>' +
        '<button class="btn btn-sm btn-primary" type="button" data-action="akun-add"><svg class="ic" aria-hidden="true"><use href="#i-orang-tambah"></use></svg> Tambah akun</button></div>' +
        '<div class="table-wrap"><table class="grid"><thead><tr><th scope="col">Username</th><th scope="col">Nama</th><th scope="col">Peran</th><th scope="col">Status</th><th scope="col"><span class="visually-hidden">Aksi</span></th></tr></thead><tbody id="akunBody"></tbody></table></div></section>' +
        '<section class="card"><div class="card-h"><span class="section-idx">02</span><span class="eyebrow">30 aktivitas terakhir</span></div><ul class="log-list" id="logList"></ul></section>' +
        '</div>';
    }
    if (S.cache.akun) renderAkunRows();
    // Dua pembacaan ini berangkat pada tik yang sama, sehingga lapisan data
    // menggabungkannya menjadi satu panggilan 'batch'.
    Data.ambil('listAkun', [S.token], { silent: !!S.cache.akun }).then(function (res) {
      S.cache.akun = res.data;
      renderAkunRows();
    }).catch(fail);
    Data.ambil('getLogTerbaru', [S.token, 30], { silent: true }).then(function (res) {
      $('#logList').innerHTML = (res.data || []).map(function (l) {
        return '<li><span class="lt">' + esc(l.waktu) + '</span><div><span class="la">' + esc(l.aksi) + '</span> · ' + esc(l.pengguna) + '</div>' +
          '<div class="small muted">' + esc(l.target) + (l.detail ? ' — ' + esc(l.detail) : '') + '</div></li>';
      }).join('') || '<li class="muted">Belum ada aktivitas.</li>';
    }).catch(function () { /* log bersifat tambahan */ });
  }

  function renderAkunRows() {
    var body = $('#akunBody');
    if (!body) return;
    var rows = S.cache.akun || [];
    body.innerHTML = rows.map(function (a) {
      var me = S.user && a.username === S.user.username;
      return '<tr><td data-label="Username" class="mono">' + esc(a.username) + '</td>' +
        '<td data-label="Nama">' + esc(a.nama) + '</td>' +
        '<td data-label="Peran">' + esc(a.peran) + '</td>' +
        '<td data-label="Status">' + (a.aktif ? '<span class="badge st-diterima">Aktif</span>' : '<span class="badge st-ditolak">Nonaktif</span>') + '</td>' +
        '<td class="td-actions" data-label="Aksi"><button class="btn btn-sm" type="button" data-action="akun-reset" data-user="' + esc(a.username) + '">Reset sandi</button> ' +
        '<button class="btn btn-sm ' + (a.aktif ? 'btn-dashed' : 'btn-primary') + '" type="button" data-action="akun-toggle" data-user="' + esc(a.username) +
        '" data-aktif="' + (a.aktif ? '1' : '0') + '"' + (me ? ' disabled title="Tidak dapat mengubah akun sendiri"' : '') + '>' +
        (a.aktif ? 'Nonaktifkan' : 'Aktifkan') + '</button></td></tr>';
    }).join('') || '<tr><td colspan="5"><div class="empty"><p>Belum ada akun.</p></div></td></tr>';
  }

  function showKredensial(user, sandi) {
    S.kred = 'Username: ' + user + '\nKata sandi sementara: ' + sandi;
    $('#kredText').innerHTML =
      '<div class="small muted">Username</div><div class="mono" style="font-size:18px;font-weight:700;margin-bottom:10px">' + esc(user) + '</div>' +
      '<div class="small muted">Kata sandi sementara</div><div class="mono" style="font-size:18px;font-weight:700">' + esc(sandi) + '</div>';
    openModal('modalKredensial');
  }

  function buatAkunSubmit() {
    var n = $('#akunNama'), u = $('#akunUser'), p = $('#akunPeran');
    var okN = n.value.trim().length >= 3;
    var okU = /^[a-z0-9_]{4,20}$/.test(u.value.trim().toLowerCase());
    markField(n, !okN, 'Nama wajib diisi (minimal 3 karakter).');
    markField(u, !okU, '4–20 karakter: huruf kecil, angka, atau garis bawah.');
    if (!okN) { n.focus(); return; }
    if (!okU) { u.focus(); return; }
    var btn = $('#btnSimpanAkun');
    btn.disabled = true;
    api('buatAkun', [S.token, { nama: n.value.trim(), username: u.value.trim().toLowerCase(), peran: p.value }]).then(function (res) {
      closeModal('modalAkun');
      showKredensial(res.data.username, res.data.sandiSementara);
      delete S.cache.akun;
      loadAkun();
    }).catch(fail).then(function () { btn.disabled = false; });
  }

  function gantiSandiSubmit() {
    var lama = $('#sandiLama'), baru = $('#sandiBaru');
    var okL = lama.value.length > 0, okB = baru.value.length >= 8;
    markField(lama, !okL, 'Isi kata sandi lama.');
    markField(baru, !okB, 'Minimal 8 karakter.');
    if (!okL) { lama.focus(); return; }
    if (!okB) { baru.focus(); return; }
    var btn = $('#btnSimpanSandi');
    btn.disabled = true;
    api('gantiSandiSendiri', [S.token, lama.value, baru.value]).then(function () {
      closeModal('modalSandi');
      $('#formSandi').reset();
      toast('Kata sandi berhasil diganti.', 'success');
    }).catch(fail).then(function () { btn.disabled = false; });
  }

  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      ok ? resolve() : reject(new Error('copy'));
    });
  }

  /* ---------- Sinkronisasi ke Buku Induk (Admin) ---------- */
  ENTER.sinkron = function () { loadSinkron(); };

  function loadSinkron(paksa) {
    var box = $('#inner-sinkron');
    if (S.cache.sinkron) renderSinkron(S.cache.sinkron);
    else box.innerHTML = skeleton(3);
    Data.ambil('getStatusSinkron', [S.token], { silent: !!S.cache.sinkron, paksa: !!paksa }).then(function (res) {
      S.cache.sinkron = res.data;
      if (S.current === 'sinkron') renderSinkron(res.data);
    }).catch(fail);
  }

  var SINKRON_BADGE = { Terkirim: 'st-diterima', Antre: 'st-menunggu', Gagal: 'st-ditolak' };

  function renderSinkron(d) {
    var h = d.hitung;
    var belum = !d.terpasang;
    var kpi = function (label, val, sub, cls, icon) {
      return '<div class="kpi ' + (cls || '') + '">' +
        '<div class="k-head"><span class="k-label">' + esc(label) + '</span>' +
        '<span class="k-ico" aria-hidden="true"><svg class="ic"><use href="#i-' + icon + '"></use></svg></span></div>' +
        '<div class="k-value">' + esc(val) + '</div><div class="k-sub">' + esc(sub) + '</div></div>';
    };
    var baris = (d.daftar || []).map(function (r) {
      var st = r.sinkron || 'Antre';
      var bisaUlang = st !== 'Terkirim';
      return '<tr>' +
        '<td data-label="No. registrasi"><span class="cell-reg">' + esc(r.noReg) + '</span>' +
        '<div class="cell-meta">' + esc(r.pada || 'belum pernah dikirim') + '</div></td>' +
        '<td data-label="Nama santri"><div class="cell-name">' + esc(r.nama) + '</div>' +
        '<div class="cell-meta">' + esc(r.kategori) + '</div></td>' +
        '<td data-label="Unit"><span class="tag-jenjang ' + tagJenjang(r.unit) + '">' + esc(r.unit) +
        (r.kategori === 'MUKIM' ? ' + MADIN' : '') + '</span></td>' +
        '<td data-label="Sinkron"><span class="badge ' + (SINKRON_BADGE[st] || 'st-menunggu') + '">' + esc(st) + '</span>' +
        (r.percobaan ? '<div class="cell-meta">percobaan ke-' + r.percobaan + '</div>' : '') + '</td>' +
        '<td data-label="Keterangan"><span class="small">' + esc(r.pesan || '–') + '</span>' +
        (r.idBukuInduk ? '<div class="cell-meta">' + esc(r.idBukuInduk) + '</div>' : '') + '</td>' +
        '<td class="td-actions">' + (bisaUlang
          ? '<button class="btn btn-sm btn-primary" type="button" data-action="sinkron-ulang" data-no="' + esc(r.noReg) + '">Kirim ulang</button>'
          : '<span class="chip ok">SELESAI</span>') + '</td></tr>';
    }).join('');

    $('#inner-sinkron').innerHTML =
      '<div class="page-head" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-end">' +
      '<div><span class="eyebrow">Admin · Integrasi antar aplikasi</span>' +
      '<h1>Sinkron ke Buku Induk</h1>' +
      '<p class="muted small">Santri yang sudah berstatus Daftar Ulang dikirim otomatis ke aplikasi Buku Induk. ' +
      'Santri MUKIM dibuatkan dua catatan: unit formal dan MADIN.</p></div>' +
      '<div class="btn-row">' +
      '<button class="btn btn-sm" type="button" data-action="sinkron-segarkan"><svg class="ic" aria-hidden="true"><use href="#i-segarkan"></use></svg> Segarkan</button>' +
      '<button class="btn btn-sm btn-primary" type="button" data-action="sinkron-kirim"' + (belum ? ' disabled' : '') + '>' +
      '<svg class="ic" aria-hidden="true"><use href="#i-kirim"></use></svg> Kirim antrean sekarang</button>' +
      '</div></div></div>' +
      (belum
        ? '<div class="note-box" style="margin-bottom:16px"><span class="eyebrow">Belum terhubung</span>' +
          'Isi <strong>BUKU_INDUK_URL</strong> dan <strong>BUKU_INDUK_KUNCI</strong> pada Script Properties proyek PPDB, ' +
          'lalu pasang modul penerima di proyek Buku Induk. Selama belum terisi, data tetap menunggu dengan aman di antrean.</div>'
        : (d.aktif ? '' : '<div class="note-box" style="margin-bottom:16px"><span class="eyebrow">Dijeda</span>' +
          'Sinkron otomatis sedang dimatikan lewat Script Property <strong>SINKRON_AKTIF</strong>. Pengiriman manual tetap bisa.</div>')) +
      '<div class="kpi-grid">' +
      kpi('Sudah daftar ulang', h.total, 'Seluruh santri yang resmi masuk', '', 'orang-centang') +
      kpi('Terkirim', h.terkirim, 'Sudah tercatat di Buku Induk', '', 'awan') +
      kpi('Menunggu kirim', h.antre, 'Akan dikirim pemicu berkala', 'is-warn', 'pasir') +
      kpi('Gagal', h.gagal, 'Berhenti otomatis setelah ' + d.maksCoba + ' percobaan', 'is-danger', 'segitiga') +
      '</div>' +
      (baris
        ? '<div class="table-wrap" style="margin-top:16px"><table class="grid"><thead><tr>' +
          '<th scope="col">No. registrasi</th><th scope="col">Nama santri</th><th scope="col">Unit tujuan</th>' +
          '<th scope="col">Sinkron</th><th scope="col">Keterangan</th>' +
          '<th scope="col"><span class="visually-hidden">Aksi</span></th></tr></thead><tbody>' + baris + '</tbody></table></div>'
        : '<div class="empty" style="margin-top:16px"><svg class="ic" aria-hidden="true"><use href="#i-kotak-masuk"></use></svg>' +
          '<p>Belum ada santri berstatus Daftar Ulang.</p></div>');
  }

  function kirimSinkron(noRegs, labelTombol) {
    api('kirimSinkronSekarang', [S.token, noRegs || null]).then(function (res) {
      toast(res.message, res.data && res.data.gagal ? 'warn' : 'success', 'Sinkron Buku Induk');
      delete S.cache.sinkron;
      delete S.cache.data;
      loadSinkron();
    }).catch(fail);
  }

  /* ---------- Delegasi aksi (satu listener untuk seluruh panel) ---------- */
  var ACTIONS = {
    'go': function (el) {
      S.detailNoReg = null; S.detail = null;
      navigateTo(el.getAttribute('data-view'));
    },
    'salin-noreg': function (el) {
      var no = el.getAttribute('data-no');
      copyText(no).then(function () { toast('Nomor registrasi disalin.', 'ok'); })
        .catch(function () { toast('Nomor registrasi: ' + no, 'info'); });
    },
    'daftar-jenjang': function (el) {
      S.preJenjang = el.getAttribute('data-jenjang');
      navigateTo('formulir');
    },
    'sukses-unduh': function () {
      var d = S.lastResult;
      if (d) unduhBlob(b64ToBlob(d.pdfBase64, 'application/pdf'), 'Bukti_Pendaftaran_' + d.noReg + '.pdf');
    },
    'sukses-preview': function () {
      var d = S.lastResult;
      if (d) openPreview('Bukti pendaftaran · ' + d.noReg, d.pdfBase64, 'application/pdf', 'Bukti_Pendaftaran_' + d.noReg + '.pdf');
    },
    'sukses-cek': function () {
      var d = S.lastResult;
      if (!d) return;
      $('#cekNoReg').value = d.noReg;
      $('#cekNik').value = S.lastNik || '';
      navigateTo('cek');
    },
    'cek-unduh': function () { cekUnduh(); },
    'dash-refresh': function () { loadDashboard(true); },          // _fresh: baca ulang dari Spreadsheet
    'page': function (el) {
      var p = Number(el.getAttribute('data-page'));
      if (!p) return;
      S.page = p;
      renderDataTable();
      var tb = $('#dataBody');
      if (tb) tb.closest('.table-wrap').scrollIntoView({ block: 'nearest' });
    },
    'open-detail': function (el) { openDetail(el.getAttribute('data-no')); },
    'back-list': function () {
      S.detailNoReg = null; S.detail = null;
      navigateTo(S.current || 'dashboard');
    },
    'berkas-view': function (el) { viewBerkas(el.getAttribute('data-kode')); },
    'set-status': function (el) { decideStatus(el.getAttribute('data-status')); },
    'batch': function (el) { batchStatus(el.getAttribute('data-status')); },
    'batch-clear': function () { S.sel = {}; renderDataTable(); },
    'rekap-preset': function (el) {
      var s = el.getAttribute('data-status');
      S.rekap.status = s ? [s] : [];
      syncRekapForm();
      updateRekapCount();
    },
    'rekap-export': function () { exportRekap(); },
    'sinkron-segarkan': function () { loadSinkron(true); },        // _fresh: baca ulang dari Spreadsheet
    'sinkron-kirim': function () {
      confirmDialog('Kirim antrean ke Buku Induk?',
        'Santri yang sudah daftar ulang dan belum terkirim akan dikirim sekarang. Data yang sudah ada di Buku Induk diperbarui, bukan digandakan.',
        { label: 'Ya, kirim sekarang' }).then(function (ok) { if (ok) kirimSinkron(null); });
    },
    'sinkron-ulang': function (el) { kirimSinkron([el.getAttribute('data-no')]); },
    'akun-add': function () {
      var f = $('#formAkun');
      f.reset();
      $$('#formAkun .is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
      openModal('modalAkun');
    },
    'akun-reset': function (el) {
      var u = el.getAttribute('data-user');
      confirmDialog('Reset kata sandi ' + u + '?',
        'Kata sandi lama langsung tidak berlaku dan sesi aktif akun ini dihentikan. Kata sandi sementara baru ditampilkan sekali.',
        { danger: true, label: 'Reset sandi' }).then(function (ok) {
          if (!ok) return;
          api('resetSandiAkun', [S.token, u]).then(function (res) {
            showKredensial(res.data.username, res.data.sandiSementara);
          }).catch(fail);
        });
    },
    'akun-toggle': function (el) {
      var u = el.getAttribute('data-user');
      var aktif = el.getAttribute('data-aktif') === '1';
      var go = function () {
        api('setAktifAkun', [S.token, u, !aktif]).then(function () {
          toast('Status akun diperbarui.', 'success');
          delete S.cache.akun;
          loadAkun();
        }).catch(fail);
      };
      if (aktif) {
        confirmDialog('Nonaktifkan akun ' + u + '?', 'Akun tidak dapat masuk dan sesi aktifnya langsung dihentikan.', { danger: true, label: 'Nonaktifkan' })
          .then(function (ok) { if (ok) go(); });
      } else {
        go();
      }
    }
  };

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    var h = ACTIONS[el.getAttribute('data-action')];
    if (h) { e.preventDefault(); h(el); }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-role') === 'cari') {
      S.filter.q = t.value.trim().toLowerCase();
      S.page = 1;
      debTable();
    }
    if (t && t.getAttribute && t.getAttribute('data-role') === 'rk') updateRekapCount();
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    var role = t && t.getAttribute && t.getAttribute('data-role');
    if (!role) return;
    if (role === 'f-status') { S.filter.status = t.value; S.page = 1; renderDataTable(); }
    else if (role === 'f-jenjang') { S.filter.jenjang = t.value; S.page = 1; renderDataTable(); }
    else if (role === 'f-kategori') { S.filter.kategori = t.value; S.page = 1; renderDataTable(); }
    else if (role === 'f-urut') { S.filter.urut = t.value; S.page = 1; renderDataTable(); }
    else if (role === 'sel-row') {
      if (t.checked) S.sel[t.value] = true; else delete S.sel[t.value];
      updateBatchBar();
      var all = $('[data-role="sel-all"]');
      if (all) {
        var rows = pageRows();
        var n = rows.filter(function (r) { return S.sel[r.noReg]; }).length;
        all.checked = rows.length > 0 && n === rows.length;
        all.indeterminate = n > 0 && n < rows.length;
      }
    }
    else if (role === 'sel-all') {
      pageRows().forEach(function (r) { if (t.checked) S.sel[r.noReg] = true; else delete S.sel[r.noReg]; });
      renderDataTable();
    }
    else if (role === 'rk') updateRekapCount();
  });

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.id === 'formPengaturan') { e.preventDefault(); savePengaturan(f); }
    else if (f.id === 'formSandi') { e.preventDefault(); gantiSandiSubmit(); }
    else if (f.id === 'formAkun') { e.preventDefault(); buatAkunSubmit(); }
  });

  function bindPanel() {
    $('#confirmYes').addEventListener('click', function () {
      var r = S.confirmResolve;
      S.confirmResolve = null;
      closeModal('modalConfirm');
      if (r) r(true);
    });
    $('#confirmNo').addEventListener('click', function () { closeModal('modalConfirm'); });
    $('#kredCopy').addEventListener('click', function () {
      copyText(S.kred || '').then(function () { toast('Kredensial disalin.', 'success'); })
        .catch(function () { toast('Gagal menyalin. Salin secara manual.', 'warn'); });
    });
    $('#formSandi').addEventListener('input', function (e) {
      if (e.target.id === 'sandiLama' || e.target.id === 'sandiBaru') markField(e.target, false, null);
    });
  }

  /* ---------- Ekspor global untuk atribut onclick di Index.html ---------- */
  window.navigateTo = navigateTo;
  window.toggleNav = toggleNav;
  window.toggleTheme = toggleTheme;
  window.openModal = openModal;
  window.closeModal = closeModal;
  window.handleLogout = handleLogout;
  window.togglePanelNav = togglePanelNav;
  window.closePanelNav = closePanelNav;

  /* ---------- Inisialisasi ---------- */
  function tanggalHariIni() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ---------- Ambil lebih dulu ---------- */
  //
  // Dua lapis: saat peramban senggang (menu milik peran ini), dan saat kursor
  // atau jari mendekati sebuah menu. Yang kedua memberi selisih 100-300 ms
  // sebelum klik benar-benar terjadi — cukup untuk membuat halaman terasa
  // langsung terbuka.

  var niatTerakhir = {};

  function pasangPrefetchNiat() {
    ['mouseover', 'touchstart', 'focusin'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        var t = e.target && e.target.closest && e.target.closest('[data-action="go"][data-view]');
        if (!t || !S.token) return;
        var id = t.getAttribute('data-view');
        if (PANEL_IDS.indexOf(id) === -1) return;
        if (Date.now() - (niatTerakhir[id] || 0) < 30000) return;   // jangan beruntun
        niatTerakhir[id] = Date.now();
        Data.prefetch(dataHalaman(id), true);
      }, { passive: true });
    });
  }

  function prefetchSaatSenggang() {
    if (!S.token || !S.user) return;
    var menu = PANEL_MENU.filter(function (m) { return m.peran.indexOf(S.user.peran) !== -1; });
    var daftar = [];
    menu.slice(0, 3).forEach(function (m) { daftar = daftar.concat(dataHalaman(m.id)); });
    if (daftar.length) Data.prefetch(daftar);
  }

  /* ---------- Progressive Web App ---------- */
  //
  // Tiga hal: mendaftarkan service worker, menawarkan pemasangan ke layar
  // utama, dan memberi tahu dengan jujur saat koneksi hilang. Yang terakhir
  // penting untuk PPDB: banyak wali mengisi formulir dari HP dengan sinyal
  // naik-turun, dan diam-diam gagal jauh lebih buruk daripada diberi tahu.

  var swMenunggu = null;

  function pasangServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // Service worker butuh HTTPS (localhost dikecualikan peramban).
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        // Versi baru sudah terpasang dan menunggu giliran.
        if (reg.waiting) tawarkanPembaruan(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var baru = reg.installing;
          if (!baru) return;
          baru.addEventListener('statechange', function () {
            if (baru.state === 'installed' && navigator.serviceWorker.controller) {
              tawarkanPembaruan(baru);
            }
          });
        });
      }).catch(function () {
        /* Pendaftaran gagal bukan alasan menggagalkan aplikasi. */
      });

      var sedangMuatUlang = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (sedangMuatUlang) return;
        sedangMuatUlang = true;
        window.location.reload();
      });
    });
  }

  function tawarkanPembaruan(sw) {
    swMenunggu = sw;
    var bar = $('#barPembaruan');
    if (bar) bar.hidden = false;
  }

  function pasangTombolPasang() {
    var tombol = $('#btnPasang');
    if (!tombol) return;
    var tawaran = null;

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      tawaran = e;
      tombol.hidden = false;
    });

    tombol.addEventListener('click', function () {
      if (!tawaran) return;
      tawaran.prompt();
      tawaran.userChoice.then(function (hasil) {
        if (hasil && hasil.outcome === 'accepted') {
          tombol.hidden = true;
          toast('Aplikasi dipasang di layar utama.', 'success', 'Terpasang');
        }
        tawaran = null;
      });
    });

    window.addEventListener('appinstalled', function () { tombol.hidden = true; });

    // Sudah dibuka sebagai aplikasi terpasang: tombolnya tidak ada gunanya.
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
      tombol.hidden = true;
    }
  }

  function pasangPantauJaringan() {
    var bar = $('#barOffline');
    var perbarui = function () {
      var offline = (navigator.onLine === false);
      if (bar) bar.hidden = !offline;
      setText('#headerStatus', offline ? 'STATUS: OFFLINE' : 'STATUS: ONLINE');
    };
    window.addEventListener('online', perbarui);
    window.addEventListener('offline', perbarui);
    perbarui();
  }

  function pasangTombolMuatUlang() {
    var tombol = $('#btnMuatUlang');
    if (!tombol) return;
    tombol.addEventListener('click', function () {
      if (swMenunggu) swMenunggu.postMessage('LEWATI_TUNGGU');
      else window.location.reload();
    });
  }

  /**
   * Halaman tujuan dari alamat, mis. .../index.html#/cek
   *
   * Dipakai pintasan PWA ("Daftar sekarang", "Cek status") dan tautan yang
   * dibagikan panitia. Hanya halaman publik yang diterima: halaman panel
   * tetap harus lewat login.
   */
  var HASH_PUBLIK = ['beranda', 'alur', 'formulir', 'cek', 'login'];

  function viewDariHash() {
    var h = String(window.location.hash || '').replace(/^#\/?/, '').split(/[?&]/)[0].toLowerCase();
    return HASH_PUBLIK.indexOf(h) !== -1 ? h : null;
  }

  function boot() {
    initTheme();
    $('#tanggalLahir').max = tanggalHariIni();
    bindPublic();
    bindPanel();
    pasangPrefetchNiat();
    pasangServiceWorker();
    pasangTombolPasang();
    pasangTombolMuatUlang();
    pasangPantauJaringan();
    // Daftar provinsi dimuat lebih dulu, supaya pemulihan draf di baris
    // berikutnya menemukan pilihannya sudah ada.
    pasangAlamatBerjenjang();
    restoreDraft();
    renderPanelNav();

    var token = null;
    try { token = localStorage.getItem(TOKEN_KEY); } catch (e) { token = null; }

    // Konfigurasi publik dan pemeriksaan sesi berangkat bersama dalam SATU
    // panggilan. Sebelumnya dua panggilan terpisah: sama-sama paralel, tetapi
    // dua eksekusi Apps Script, dan eksekusi itulah yang mahal.
    var gagalKonfigurasi = function (err) {
      $('#berandaJenjang').innerHTML = '<div class="error-box is-open" role="alert">Konfigurasi belum dapat dimuat: ' + esc(err.message) + '</div>';
      setText('#headerStatus', 'STATUS: GANGGUAN');
    };
    var lupakanToken = function () {
      try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* abaikan */ }
    };

    var pAwal;
    if (token) {
      pAwal = api('batch', [token, [{ action: 'getBootstrap' }, { action: 'cekSesi' }]], { silent: true })
        .then(function (res) {
          var hasil = (res && res.data) || [];
          if (hasil[0] && hasil[0].success) {
            Data.isi[Data.kunci('getBootstrap', [])] = { d: hasil[0], t: Date.now() };
            renderPublicShell(hasil[0].data);
          } else {
            gagalKonfigurasi(galatDariBalasan(hasil[0]));
          }
          if (hasil[1] && hasil[1].success) {
            S.token = token;
            S.user = hasil[1].data;
            renderPanelNav();
          } else {
            lupakanToken();
          }
        })
        .catch(function (err) { gagalKonfigurasi(err); lupakanToken(); });
    } else {
      pAwal = api('getBootstrap', [], { silent: true })
        .then(function (res) { renderPublicShell(res.data); })
        .catch(gagalKonfigurasi);
    }

    Promise.all([pAwal]).then(function () {
      var boot = $('#bootScreen');
      boot.classList.add('is-done');
      setTimeout(function () { boot.hidden = true; }, 260);
      navigateTo(viewDariHash() || 'beranda', { noScroll: true, silent: true });
      aturCtaTempel();
      prefetchSaatSenggang();
    });
  }

  boot();
})();
