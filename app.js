'use strict';
/* ═══════════════════════════════════════════════════════════
   RADAR KABID — JavaScript (SPA, optimistic UI, antrean batch)
   Mode ganda: google.script.run (Web App/iframe) atau fetch (PWA).
   ═══════════════════════════════════════════════════════════ */
const GAS_MODE = typeof google !== 'undefined' && !!(google.script && google.script.run);
const GAS_URL = (window.APP_CONFIG && window.APP_CONFIG.GAS_URL) || '';
const ENT = ['Bawahan', 'Tugas', 'Dokumen', 'Anggaran', 'Evaluasi', 'Kehadiran'];
const EKS = ['Di bawah ekspektasi', 'Sesuai ekspektasi', 'Di atas ekspektasi'];
const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BLN3 = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const ASAL = ['Disposisi surat', 'Rapat', 'WhatsApp', 'Lisan'];
const STATUS_TUGAS = ['Berjalan', 'Ditagih', 'Macet', 'Selesai'];
const JENIS_DOK = ['Surat masuk', 'Nota dinas', 'Telaahan staf', 'Laporan', 'Berkas layanan'];
const TAHAP = ['Draf di staf', 'Revisi', 'Paraf Kabid', 'Naik ke pimpinan', 'Selesai'];
const SPJ = ['Lancar', 'SPJ belum lengkap', 'Proses verifikasi keuangan', 'Cair'];
const KES_EK = ['Sesuai', 'Sebagian sesuai', 'Tidak sesuai'];
const DEF_KAT = [
  { nama: 'Sakit', mode: 'kurang' }, { nama: 'Izin', mode: 'kurang' }, { nama: 'Cuti', mode: 'kecualikan' },
  { nama: 'Dinas luar', mode: 'kecualikan' }, { nama: 'Tanpa keterangan', mode: 'kurang' },
  { nama: 'Pulang awal', mode: 'kejadian', bobot: 0.5 }, { nama: 'Izin pagi', mode: 'kejadian', bobot: 0.5 }
];

// ── Utilitas ──
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hariIni = () => ymd(new Date());
const parseYmd = s => { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
const selisihHari = (a, b) => Math.round((parseYmd(a) - parseYmd(b)) / 864e5);
const tambahHari = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const fmtTgl = s => { if (!s) return '–'; const d = parseYmd(s); return d.getDate() + ' ' + BLN3[d.getMonth()] + ' ' + d.getFullYear(); };
const fmtRp = n => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const fmtRpR = n => { n = Number(n) || 0; const a = Math.abs(n); return a >= 1e9 ? 'Rp ' + (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M' : a >= 1e6 ? 'Rp ' + (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' Jt' : fmtRp(n); };
const fmtPct = n => n == null ? '–' : (Math.round(n * 10) / 10).toLocaleString('id-ID') + '%';
const fmtNum = n => (Math.round(Number(n) * 10) / 10).toLocaleString('id-ID');
const uuid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 8)).slice(0, 64);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* penuh/diblokir */ } };
const lsDel = k => { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } };

function toast(msg, tipe, ms) {
  const ik = { ok: 'bi-check-circle-fill', bad: 'bi-x-octagon-fill', warn: 'bi-exclamation-triangle-fill', info: 'bi-info-circle-fill' }[tipe || 'info'];
  const el = document.createElement('div');
  el.className = 'toast ' + (tipe || 'info'); el.setAttribute('role', 'status');
  el.innerHTML = '<i class="bi ' + ik + '"></i><span>' + esc(msg) + '</span>';
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms || 3200);
}

// ── Transport: satu fungsi untuk kedua mode ──
const Sesi = {
  token: lsGet('rk_token', ''), exp: Number(lsGet('rk_exp', 0)),
  simpan(t) { this.token = t; this.exp = Date.now() + 11.5 * 3600e3; lsSet('rk_token', t); lsSet('rk_exp', this.exp); },
  hapus() { this.token = ''; this.exp = 0; lsDel('rk_token'); lsDel('rk_exp'); },
  valid() { return !!this.token && Date.now() < this.exp; }
};
function panggil(action, data) {
  if (GAS_MODE) {
    return new Promise((res, rej) => google.script.run.withSuccessHandler(res)
      .withFailureHandler(e => rej(new Error((e && e.message) || 'Gagal terhubung ke server')))
      .rpc(action, Sesi.token, data || {}));
  }
  if (!GAS_URL || /GANTI|XXXX/.test(GAS_URL)) return Promise.reject(new Error('Konfigurasi belum lengkap: isi GAS_URL di config.js'));
  return fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: Sesi.token, data: data || {} }) })
    .then(r => r.json());
}

// ── State & penyimpanan lokal (stale-while-revalidate) ──
const S = {
  data: {}, set: {}, siap: false, halaman: 'radar', mutasi: 0, wajibGanti: false, arsip: false,
  hal: {}, draft: {},
  f: {
    tugas: { q: '', bw: '', st: '', tg: 'all', asal: '' },
    dok: { q: '', tab: 'all', jenis: '', bw: '', tg: 'all' },
    ang: { q: '', th: '', prog: '', spj: '' },
    rapor: { mode: 'bulan', th: new Date().getFullYear(), v: new Date().getMonth() + 1, bw: '', detail: '' },
    hadir: { bw: '', ym: hariIni().slice(0, 7) },
    bw: { q: '', st: '' },
    lap: { tugasBln: '', tugasSt: '', dokTahap: '', angTh: '', stafMode: 'bulan' }
  }
};
ENT.forEach(e => { S.data[e] = []; });
function muatLokal() {
  try {
    const j = JSON.parse(lsGet('rk_data', 'null'));
    if (j && j.data) { ENT.forEach(e => { S.data[e] = j.data[e] || []; }); S.set = j.set || {}; S.siap = true; return true; }
  } catch (e) { /* cache rusak */ }
  return false;
}
const simpanLokal = debounce(() => lsSet('rk_data', JSON.stringify({ data: S.data, set: S.set, t: Date.now() })), 250);

// ── Antrean tulis: UI diperbarui seketika, sinkron ke server di latar (batch) ──
let Q = (() => { try { return JSON.parse(lsGet('rk_q', '[]')) || []; } catch (e) { return []; } })();
let mengirim = false, gagalBeruntun = 0, _ft = null;
function simpanQ() { lsSet('rk_q', JSON.stringify(Q)); updSync(); }
function antri(op) { Q.push(op); S.mutasi++; simpanQ(); jadwalFlush(350); }
function jadwalFlush(ms) { clearTimeout(_ft); _ft = setTimeout(flush, ms); }
function updSync(paksa) {
  const el = $('#sync'); if (!el) return;
  let cls = '', txt = 'Tersinkron';
  if (paksa === 'offline' || !navigator.onLine) { cls = 'off'; txt = Q.length ? 'Offline · ' + Q.length + ' menunggu' : 'Offline'; }
  else if (mengirim || Q.length) { cls = 'busy'; txt = 'Menyimpan…'; }
  el.className = 'sync ' + cls; el.lastChild.textContent = txt;
}
async function flush() {
  if (mengirim || !Q.length || !Sesi.token) return;
  if (!navigator.onLine) { updSync(); return; }
  mengirim = true; updSync();
  const kirim = Q.slice(0, 50);
  let perluRefresh = false;
  try {
    const r = await panggil('batch', { ops: kirim });
    if (r.sesi) { mengirim = false; return sesiBerakhir(); }
    if (r.retry) throw new Error('sibuk');
    Q.splice(0, kirim.length); gagalBeruntun = 0;
    if (!r.success) { toast(r.message || 'Gagal menyimpan', 'bad', 6000); perluRefresh = true; }
    else (r.data.hasil || []).forEach(h => { if (!h.ok) { toast('Gagal menyimpan: ' + h.message, 'bad', 6500); perluRefresh = true; } });
    simpanQ();
  } catch (e) {
    gagalBeruntun++; setTimeout(flush, Math.min(30000, 1500 * gagalBeruntun));
  } finally {
    mengirim = false; updSync();
    if (Q.length && gagalBeruntun === 0) jadwalFlush(80);
    if (perluRefresh && !Q.length) refresh(true);
  }
}
window.addEventListener('online', () => { updSync(); flush(); });
window.addEventListener('offline', () => updSync());

async function refresh(diam) {
  if (!Sesi.token) return;
  if (Q.length) { await flush(); if (Q.length) return; }
  const v0 = S.mutasi;
  try {
    const r = await panggil('bootstrap');
    if (r.sesi) return sesiBerakhir();
    if (!r.success) throw new Error(r.message);
    if (Q.length || S.mutasi !== v0) return; // ada perubahan lokal baru: jangan timpa
    ENT.forEach(e => { S.data[e] = r.data.data[e] || []; });
    S.set = r.data.pengaturan || {}; S.wajibGanti = !!r.data.wajibGanti; S.siap = true;
    simpanLokal(); rerender(true); updSync(); renderBanner();
    if (!diam) toast('Data diperbarui', 'ok', 1800);
  } catch (e) { updSync('offline'); if (!diam) toast('Gagal menyinkronkan: ' + e.message, 'bad'); }
}

// ── Mutasi optimistis ──
function hapusKunciAudit(rec) { const o = Object.assign({}, rec); delete o.DibuatPada; delete o.DiubahPada; return o; }
function simpan(ent, rec) {
  rec.ID = rec.ID || uuid();
  const arr = S.data[ent], i = arr.findIndex(x => x.ID === rec.ID), now = new Date().toISOString();
  if (i < 0) arr.push(Object.assign({ Diarsipkan: '', DibuatPada: now, DiubahPada: now }, rec));
  else arr[i] = Object.assign({}, arr[i], rec, { DiubahPada: now });
  antri({ op: 'upsert', ent, rec: hapusKunciAudit(rec) });
  simpanLokal(); rerender();
  return rec.ID;
}
function arsipkan(ent, id, nilai) {
  const r = S.data[ent].find(x => x.ID === id); if (!r) return;
  r.Diarsipkan = nilai ? 'Ya' : '';
  antri({ op: 'arsip', ent, id, nilai: !!nilai }); simpanLokal(); rerender();
}
function hapusPermanen(ent, id) {
  S.data[ent] = S.data[ent].filter(x => x.ID !== id);
  antri({ op: 'hapus', ent, id }); simpanLokal(); rerender();
}
function setSetting(key, val) {
  S.set[key] = String(val == null ? '' : val);
  antri({ op: 'setting', key, val: S.set[key] }); simpanLokal(); rerender();
}

// ── Sesi: masuk, keluar, kedaluwarsa, idle 30 menit ──
let terakhirAktif = Date.now();
['click', 'keydown', 'touchstart', 'mousemove'].forEach(ev => window.addEventListener(ev, () => { terakhirAktif = Date.now(); }, { passive: true }));
setInterval(() => { if (Sesi.token && !$('#vApp').hidden && Date.now() - terakhirAktif > 30 * 60e3) keluar('Keluar otomatis karena tidak aktif 30 menit.'); }, 30000);
function tampilLogin(pesan) {
  $('#splash').hidden = true; $('#vApp').hidden = true; $('#vLogin').hidden = false;
  const e = $('#loginErr'); e.hidden = !pesan; e.textContent = pesan || '';
  $('#inPass').value = ''; setTimeout(() => $('#inPass').focus(), 50);
}
function sesiBerakhir() { Sesi.hapus(); tampilLogin('Sesi berakhir. Silakan masuk kembali.'); }
async function keluar(pesan) {
  if (Q.length && navigator.onLine) { try { await flush(); } catch (e) { /* lanjut */ } }
  if (Q.length && !confirm('Masih ada ' + Q.length + ' perubahan yang belum tersinkron. Keluar akan menghapusnya. Lanjutkan?')) return;
  Sesi.hapus(); ['rk_data', 'rk_q'].forEach(lsDel); Q = [];
  ENT.forEach(e => { S.data[e] = []; }); S.set = {}; S.siap = false;
  tampilLogin(pesan || '');
}


// ═══════════════════════════════════════════════════════════
// LOGIKA DOMAIN (murni, dijalankan di klien dari data lokal)
// ═══════════════════════════════════════════════════════════
const aktif = arr => arr.filter(x => !x.Diarsipkan);
const bw = id => S.data.Bawahan.find(b => b.ID === id);
const namaBw = id => (bw(id) || {}).NamaLengkap || '(tidak ditemukan)';
const bwAktif = () => aktif(S.data.Bawahan).filter(b => b.Status !== 'Nonaktif');
function setNum(k, def) { const v = S.set[k]; if (v === undefined || v === '' || v === null || !isFinite(v)) return def; return Number(v); }
const tahunAng = () => setNum('tahunAnggaran', new Date().getFullYear());

function statusTugas(t) { if (t.Status === 'Selesai') return 'Selesai'; if (t.Tenggat && t.Tenggat < hariIni()) return 'Terlambat'; return t.Status; }
function dokInfo(d) {
  if (d.Tahap === 'Selesai') return { tertahan: false, hari: 0, lewat: false };
  const hr = hariIni(), sejak = d.TglTahapTerakhir || (d.DibuatPada || '').slice(0, 10) || hr;
  const diam = Math.max(0, selisihHari(hr, sejak)), lewat = !!(d.Tenggat && d.Tenggat < hr);
  return { tertahan: diam >= setNum('batasTertahanHari', 3) || lewat, hari: diam, lewat };
}

// ── Hari kerja & periode ──
const isKerja = d => { const w = d.getDay(); return w !== 0 && w !== 6; };
function hariKerjaRentang(a, b) { let n = 0; const e = parseYmd(b); for (let d = parseYmd(a); d <= e; d.setDate(d.getDate() + 1)) if (isKerja(d)) n++; return n; }
function hariKerjaBulan(ym) {
  const o = S.set['HK_' + ym]; if (o !== undefined && o !== '' && isFinite(o)) return Number(o);
  const def = S.set.hariKerjaDefault; if (def !== undefined && def !== '' && isFinite(def)) return Number(def);
  const p = ym.split('-').map(Number); return hariKerjaRentang(ym + '-01', ymd(new Date(p[0], p[1], 0)));
}
function periode(mode, th, v) {
  th = Number(th); v = Number(v);
  if (mode === 'bulan') return { mode, dari: th + '-' + pad(v) + '-01', sampai: ymd(new Date(th, v, 0)), bulan: [th + '-' + pad(v)], label: BLN[v - 1] + ' ' + th };
  if (mode === 'triwulan') { const m0 = (v - 1) * 3 + 1; return { mode, dari: th + '-' + pad(m0) + '-01', sampai: ymd(new Date(th, m0 + 2, 0)), bulan: [m0, m0 + 1, m0 + 2].map(m => th + '-' + pad(m)), label: 'Triwulan ' + ['I', 'II', 'III', 'IV'][v - 1] + ' ' + th }; }
  return { mode: 'tahun', dari: th + '-01-01', sampai: th + '-12-31', bulan: Array.from({ length: 12 }, (_, i) => th + '-' + pad(i + 1)), label: 'Tahun ' + th };
}
const periodeBulan = ym => periode('bulan', ym.slice(0, 4), ym.slice(5, 7));

// ── Kehadiran (perilaku) ──
function kategoriKehadiran() { try { const a = JSON.parse(S.set.KategoriKehadiran); if (Array.isArray(a) && a.length) return a; } catch (e) { /* default */ } return DEF_KAT; }
function hitungKehadiran(id, per) {
  const kat = kategoriKehadiran(), rinci = {}; kat.forEach(k => { rinci[k.nama] = 0; });
  aktif(S.data.Kehadiran).filter(x => x.ID_Bawahan === id).forEach(x => {
    const k = kat.find(c => c.nama === x.Kategori); if (!k) return;
    const sel = x.TglSelesai || x.TglMulai;
    if (k.mode === 'kejadian') { rinci[k.nama] += (x.TglMulai >= per.dari && x.TglMulai <= per.sampai) ? 1 : 0; return; }
    const a = x.TglMulai > per.dari ? x.TglMulai : per.dari, b = sel < per.sampai ? sel : per.sampai;
    if (a <= b) rinci[k.nama] += hariKerjaRentang(a, b);
  });
  const hk = per.bulan.reduce((s, ym) => s + hariKerjaBulan(ym), 0);
  let kecuali = 0, kurang = 0;
  kat.forEach(k => { const n = rinci[k.nama]; if (k.mode === 'kecualikan') kecuali += n; else if (k.mode === 'kejadian') kurang += n * (Number(k.bobot) || 0); else kurang += n; });
  const efektif = hk - kecuali, hadir = efektif - kurang;
  const pct = efektif > 0 ? Math.max(0, Math.min(100, hadir / efektif * 100)) : null;
  return { hk, efektif, hadir, rinci, pct, kurang, kecuali, kat };
}

// ── Hasil kerja ──
function hitungHasilKerja(id, per) {
  const hr = hariIni();
  const ts = aktif(S.data.Tugas).filter(t => t.ID_Bawahan === id && t.TglDiberikan >= per.dari && t.TglDiberikan <= per.sampai);
  let tepat = 0, telat = 0, belum = 0, berjalan = 0, tagih = 0, luar = 0;
  ts.forEach(t => {
    tagih += Number(t.JumlahDitagih) || 0;
    if (t.SesuaiTugasPokok === 'Di luar tugas pokok') luar++;
    if (t.Status === 'Selesai') { (((t.TglSelesai || t.Tenggat) <= t.Tenggat) ? tepat++ : telat++); }
    else if (t.Tenggat < hr) belum++; else berjalan++;
  });
  const penyebut = tepat + telat + belum, bobot = setNum('bobotTerlambat', 0.5);
  const pct = penyebut > 0 ? (tepat + telat * bobot) / penyebut * 100 : null;
  return { total: ts.length, tepat, telat, belum, berjalan, tagih, luar, pct, penyebut, tugas: ts };
}
function levelEks(p) { if (p == null) return null; const s = setNum('ambangSesuai', 80), a = setNum('ambangAtas', 95); return p < s ? EKS[0] : p < a ? EKS[1] : EKS[2]; }
const clsEks = l => l === EKS[0] ? 'bad' : l === EKS[1] ? 'info' : 'ok';
const pillEks = l => l ? '<span class="pill ' + clsEks(l) + '">' + esc(l) + '</span>' : '<span class="pill neu">Belum ada data</span>';

// ── Pencocokan tugas pokok (heuristik kata kunci) ──
const STOP = new Set(['yang', 'dan', 'untuk', 'dengan', 'dari', 'pada', 'atau', 'agar', 'serta', 'dalam', 'oleh', 'kepada', 'sebelum', 'sesudah', 'jam', 'hari', 'besok', 'segera', 'mohon', 'tolong', 'buat', 'siapkan', 'susun', 'bahan', 'terkait', 'sore', 'pagi', 'minggu', 'bulan', 'ini', 'itu']);
const kata = s => (String(s || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(w => !STOP.has(w));
const AMBANG_COCOK = 30;
function cocokTupoksi(b, uraian) {
  const kunci = String(b.KataKunciTugas || '').split(/[,\n;]/).map(s => s.trim().toLowerCase()).filter(Boolean);
  const pokok = Array.from(new Set(kata(b.TugasPokok)));
  if (!kunci.length && !pokok.length) return { pct: null, ada: false };
  const u = String(uraian || '').toLowerCase(), uk = new Set(kata(uraian));
  const hitK = kunci.filter(k => u.includes(k)).length, hitP = pokok.filter(w => uk.has(w)).length;
  let pct;
  if (kunci.length && pokok.length) pct = Math.min(1, hitK / Math.min(kunci.length, 2)) * 70 + Math.min(1, hitP / 3) * 30;
  else if (kunci.length) pct = Math.min(1, hitK / Math.min(kunci.length, 2)) * 100;
  else pct = Math.min(1, hitP / 3) * 100;
  return { pct: Math.round(pct), ada: true };
}
function sarankanBawahan(uraian) {
  if (!String(uraian || '').trim()) return [];
  return bwAktif().map(b => ({ b, ...cocokTupoksi(b, uraian) })).filter(x => x.ada && x.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, 3);
}
function kesesuaian(bid, uraian) {
  const b = bw(bid); if (!b) return { ket: 'Sesuai', ada: false, pct: null };
  const c = cocokTupoksi(b, uraian);
  if (!c.ada) return { ket: 'Sesuai', ada: false, pct: null };
  return { ket: c.pct >= AMBANG_COCOK ? 'Sesuai' : 'Di luar tugas pokok', ada: true, pct: c.pct };
}

// ── Anggaran ──
function ringkasAnggaran(th) {
  const rows = aktif(S.data.Anggaran).filter(a => Number(a.TahunAnggaran) === Number(th));
  const pagu = rows.reduce((s, a) => s + (Number(a.Pagu) || 0), 0), real = rows.reduce((s, a) => s + (Number(a.Realisasi) || 0), 0);
  return { rows, pagu, real, sisa: pagu - real, pct: pagu > 0 ? real / pagu * 100 : null };
}
const serapan = a => (Number(a.Pagu) > 0 ? (Number(a.Realisasi) || 0) / Number(a.Pagu) * 100 : 0);


// ═══════════════════════════════════════════════════════════
// KOMPONEN UI BERSAMA
// ═══════════════════════════════════════════════════════════
const CLS = { Selesai: 'ok', Lancar: 'ok', Cair: 'ok', Berjalan: 'info', Ditagih: 'warn', Revisi: 'warn', 'SPJ belum lengkap': 'warn', Macet: 'bad', Terlambat: 'bad', Tertahan: 'bad', 'Proses verifikasi keuangan': 'neu', 'Draf di staf': 'neu', 'Paraf Kabid': 'info', 'Naik ke pimpinan': 'info', Aktif: 'ok', Nonaktif: 'neu' };
const pill = (t, c) => '<span class="pill ' + (c || CLS[t] || 'neu') + '">' + esc(t) + '</span>';
const pillTupoksi = v => v === 'Di luar tugas pokok' ? pill(v, 'sp') : pill('Sesuai', 'info');
const opt = (arr, val, semua) => (semua !== undefined ? '<option value="">' + esc(semua) + '</option>' : '') + arr.map(o => { const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('');
const optBw = (val, semua, semuaNonaktif) => opt((semuaNonaktif ? aktif(S.data.Bawahan) : bwAktif().concat(val && !bwAktif().find(b => b.ID === val) && bw(val) ? [bw(val)] : [])).map(b => [b.ID, b.NamaLengkap]), val, semua);
const hdr = (judul, sub, aksi, eyebrow) => '<div class="page-h"><div>' + (eyebrow ? '<div class="eyebrow">' + esc(eyebrow) + '</div>' : '') + '<h1>' + esc(judul) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div><div class="acts">' + (aksi || '') + '</div></div>';
const kosong = (ik, judul, teks, cta) => '<div class="kosong"><i class="bi ' + ik + '"></i><b>' + esc(judul) + '</b>' + esc(teks || '') + (cta ? '<div style="margin-top:12px">' + cta + '</div>' : '') + '</div>';
const fv = (path) => { const [a, b] = path.split('.'); return S.f[a][b]; };
const inF = (path, ph, cls) => '<input class="in ' + (cls || 'grow') + '" data-f="' + path + '" data-q value="' + esc(fv(path)) + '" placeholder="' + esc(ph) + '" aria-label="' + esc(ph) + '">';
const selF = (path, html, label) => '<select class="in sm" data-f="' + path + '" aria-label="' + esc(label) + '">' + html + '</select>';
function tabel(cols, rows, vazio) {
  if (!rows.length) return vazio || kosong('bi-inbox', 'Belum ada data', 'Data yang sesuai filter akan tampil di sini.');
  return '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + cols.map(c => '<th' + (c.r ? ' class="r"' : '') + '>' + esc(c.h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(r => '<tr' + (r.bad ? ' class="bad"' : '') + '>' + r.c.map((x, i) => '<td' + (cols[i].r ? ' class="r"' : '') + ' data-label="' + esc(cols[i].h) + '">' + x + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
}
const PER = 10;
function paging(nama, total) {
  const n = Math.max(1, Math.ceil(total / PER)), p = Math.min(S.hal[nama] || 1, n); S.hal[nama] = p;
  const dari = total ? (p - 1) * PER + 1 : 0, ke = Math.min(total, p * PER);
  let btn = '';
  for (let i = 1; i <= n; i++) if (n <= 7 || Math.abs(i - p) <= 1 || i === 1 || i === n) btn += '<button data-act="hal" data-p="' + nama + '" data-n="' + i + '" class="' + (i === p ? 'on' : '') + '" aria-label="Halaman ' + i + '">' + i + '</button>'; else if (Math.abs(i - p) === 2) btn += '<span>…</span>';
  return { slice: a => a.slice((p - 1) * PER, p * PER), html: '<div class="foot"><span>Menampilkan ' + dari + '–' + ke + ' dari ' + total + '</span><div class="pager"><button data-act="hal" data-p="' + nama + '" data-n="' + (p - 1) + '" ' + (p <= 1 ? 'disabled' : '') + ' aria-label="Sebelumnya">&lsaquo;</button>' + btn + '<button data-act="hal" data-p="' + nama + '" data-n="' + (p + 1) + '" ' + (p >= n ? 'disabled' : '') + ' aria-label="Berikutnya">&rsaquo;</button></div></div>' };
}
const aksiBaris = (ent, id, extra) => '<div class="act">' + (extra || '') + '<button class="btn sm" data-act="edit" data-ent="' + ent + '" data-id="' + id + '"><i class="bi bi-pencil"></i> Ubah</button><button class="btn sm ghost dng" data-act="arsip" data-ent="' + ent + '" data-id="' + id + '" aria-label="Arsipkan"><i class="bi bi-archive"></i></button></div>';
const arsipToggle = () => '<label class="small" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-act="toggleArsip" ' + (S.arsip ? 'checked' : '') + '> Tampilkan arsip</label>';
function skeleton() { return '<div class="card card-b">' + '<div class="skel" style="width:40%"></div>'.repeat(1) + '<div class="skel"></div>'.repeat(6) + '</div>'; }

// ── Grafik (Chart.js) ──
const CH = {};
function warnaTema() { const dark = document.documentElement.dataset.theme === 'dark'; return { tx: dark ? '#94A3B8' : '#64748B', grid: dark ? '#2A3553' : '#E2E8F0' }; }
function grafik(id, cfg) {
  const el = document.getElementById(id); if (CH[id]) { CH[id].destroy(); delete CH[id]; }
  if (!el || typeof Chart === 'undefined') return;
  const w = warnaTema(); Chart.defaults.font.family = 'Inter, sans-serif'; Chart.defaults.color = w.tx;
  CH[id] = new Chart(el, Object.assign({}, cfg, { options: Object.assign({ responsive: true, maintainAspectRatio: false, animation: { duration: 350 } }, cfg.options) }));
}
function grafikSerapan(id, rows) {
  const w = warnaTema();
  grafik(id, { type: 'bar', data: { labels: rows.map(a => String(a.Kegiatan).slice(0, 34)), datasets: [{ label: 'Serapan (%)', data: rows.map(a => Math.round(serapan(a) * 10) / 10), backgroundColor: '#3B5BDB', borderRadius: 4, maxBarThickness: 22 }] },
    options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.parsed.x + '% dari pagu' } } }, scales: { x: { min: 0, max: 100, grid: { color: w.grid }, ticks: { callback: v => v + '%' } }, y: { grid: { display: false } } } } });
}
const afterRender = [];

// ═══════════════════════════════════════════════════════════
// HALAMAN
// ═══════════════════════════════════════════════════════════
const PAGES = {};

// ── Radar Hari Ini ──
PAGES.radar = function () {
  if (!S.siap) return skeleton();
  const hr = hariIni(), batas = setNum('batasTenggatHari', 3), T = aktif(S.data.Tugas), terbuka = T.filter(t => t.Status !== 'Selesai');
  const telat = terbuka.filter(t => t.Tenggat < hr), dok = aktif(S.data.Dokumen).map(d => ({ d, i: dokInfo(d) })).filter(x => x.i.tertahan);
  const ag = ringkasAnggaran(tahunAng());
  const items = [];
  terbuka.forEach(t => { if (t.Tenggat < hr) items.push({ k: 0, t }); else if (t.Tenggat <= tambahHari(hr, batas)) items.push({ k: 1, t }); });
  dok.forEach(x => items.push({ k: 0, dok: x }));
  items.sort((a, b) => a.k - b.k);
  const alertHtml = items.length ? items.slice(0, 8).map(it => {
    if (it.t) {
      const t = it.t, lt = t.Tenggat < hr, hariL = Math.abs(selisihHari(hr, t.Tenggat));
      return '<div class="alert-row"><div><div class="t">' + esc(t.Uraian.length > 70 ? t.Uraian.slice(0, 68) + '…' : t.Uraian) + '</div><div class="s"><i class="bi bi-person"></i> ' + esc(namaBw(t.ID_Bawahan)) + ' · Tenggat ' + fmtTgl(t.Tenggat) + (Number(t.JumlahDitagih) ? ' · Ditagih ' + t.JumlahDitagih + '×' : '') + '</div></div><div class="acts">' + (lt ? pill('Terlambat ' + hariL + ' hari', 'bad') : pill('Mendekati tenggat', 'warn')) + '<button class="btn sm" data-act="tagih" data-id="' + t.ID + '"><i class="bi bi-check2"></i> Sudah Ditagih</button></div></div>';
    }
    const d = it.dok.d, i = it.dok.i;
    return '<div class="alert-row"><div><div class="t">' + esc(d.NomorPerihal.length > 70 ? d.NomorPerihal.slice(0, 68) + '…' : d.NomorPerihal) + '</div><div class="s"><i class="bi bi-person"></i> ' + esc(namaBw(d.ID_Pemroses)) + ' · ' + esc(d.Tahap) + (i.hari ? ' · diam ' + i.hari + ' hari' : '') + '</div></div><div class="acts">' + pill('Tertahan', 'bad') + '<button class="btn sm" data-act="edit" data-ent="Dokumen" data-id="' + d.ID + '">Buka</button></div></div>';
  }).join('') : kosong('bi-shield-check', 'Tidak ada peringatan', 'Semua tugas dan berkas aman terkendali hari ini.');
  const cnt = { Selesai: 0, Berjalan: 0, Ditagih: 0, Macet: 0, Terlambat: 0 }; T.forEach(t => { cnt[statusTugas(t)] = (cnt[statusTugas(t)] || 0) + 1; });
  const WARNA = { Selesai: '#16A34A', Berjalan: '#3B5BDB', Ditagih: '#F59E0B', Macet: '#7F1D1D', Terlambat: '#EF4444' };
  const terbaru = T.slice().sort((a, b) => String(b.DibuatPada).localeCompare(String(a.DibuatPada))).slice(0, 5);
  afterRender.push(() => {
    grafikSerapan('chSerapan', ag.rows.slice(0, 8));
    grafik('chStatus', { type: 'doughnut', data: { labels: Object.keys(cnt), datasets: [{ data: Object.values(cnt), backgroundColor: Object.keys(cnt).map(k => WARNA[k]), borderWidth: 0 }] }, options: { cutout: '68%', plugins: { legend: { display: false } } } });
  });
  return hdr('Radar Hari Ini', 'Ringkasan operasional dan kendali internal bidang per ' + fmtTgl(hr), '<button class="btn" data-act="sinkron"><i class="bi bi-arrow-repeat"></i> Sinkronkan</button><button class="btn pri hide-m" data-act="catatCepat"><i class="bi bi-plus-circle"></i> Catat Cepat</button>', 'Dasbor eksekutif kendali internal') +
    '<div class="grid g4">' +
    '<button class="card kpi" data-go="tugas" style="text-align:left;cursor:pointer"><div class="l">Tugas aktif</div><div class="v">' + terbuka.length + ' <small>tugas</small></div><span class="pill info">' + terbuka.filter(t => t.Status === 'Berjalan').length + ' berjalan</span> <span class="pill warn">' + terbuka.filter(t => t.Status === 'Ditagih').length + ' ditagih</span><span class="ic"><i class="bi bi-clipboard-check"></i></span></button>' +
    '<button class="card kpi danger" data-go="tugas" data-tg="telat" style="text-align:left;cursor:pointer"><div class="l">Tugas terlambat</div><div class="v">' + telat.length + ' <small>tugas</small></div><span class="pill bad">' + (telat.length ? 'Perlu tindak lanjut segera' : 'Tidak ada') + '</span><span class="ic" style="background:var(--bad-bg);color:var(--bad-tx)"><i class="bi bi-exclamation-triangle"></i></span></button>' +
    '<button class="card kpi" data-go="dok" style="text-align:left;cursor:pointer"><div class="l">Berkas tertahan</div><div class="v">' + dok.length + ' <small>berkas</small></div><span class="pill warn">Diam ≥ ' + setNum('batasTertahanHari', 3) + ' hari / lewat tenggat</span><span class="ic" style="background:var(--warn-bg);color:var(--warn-tx)"><i class="bi bi-file-earmark-lock"></i></span></button>' +
    '<button class="card kpi" data-go="ang" style="text-align:left;cursor:pointer"><div class="l">Sisa pagu anggaran ' + tahunAng() + '</div><div class="v">' + fmtRpR(ag.sisa) + '</div><span class="small muted">' + (ag.pct == null ? 'Belum ada data anggaran' : fmtPct(ag.pct) + ' terserap dari ' + fmtRpR(ag.pagu)) + '</span><span class="ic" style="background:var(--ok-bg);color:var(--ok-tx)"><i class="bi bi-wallet2"></i></span></button></div>' +
    '<div class="grid g2 mt"><div class="card"><div class="card-h"><h2>Peringatan Hari Ini &amp; Jatuh Tempo</h2>' + (items.length ? pill(items.length + ' butuh perhatian', 'bad') : '') + '</div>' + alertHtml + '</div>' +
    '<div class="card"><div class="card-h"><h2>Serapan Anggaran ' + tahunAng() + '</h2>' + (ag.pct == null ? '' : pill(fmtPct(ag.pct) + ' terserap', 'info')) + '</div><div class="card-b">' + (ag.rows.length ? '<div class="chart-box"><canvas id="chSerapan" role="img" aria-label="Grafik serapan anggaran per kegiatan"></canvas></div><div class="small muted" style="margin-top:8px">Realisasi ' + fmtRp(ag.real) + ' dari pagu ' + fmtRp(ag.pagu) + '</div>' : kosong('bi-bar-chart', 'Belum ada kegiatan anggaran', '', '<button class="btn sm" data-go="ang">Tambah kegiatan</button>')) + '</div></div></div>' +
    '<div class="grid g2e mt"><div class="card"><div class="card-h"><h2>Ringkasan Status Tugas</h2><span class="small muted">' + T.length + ' total</span></div><div class="card-b">' + (T.length ? '<div class="chart-box" style="height:200px"><canvas id="chStatus" role="img" aria-label="Diagram status tugas"></canvas></div><div class="legend">' + Object.keys(cnt).map(k => '<span><i style="background:' + WARNA[k] + '"></i>' + k + ': <b>' + cnt[k] + '</b></span>').join('') + '</div>' : kosong('bi-pie-chart', 'Belum ada tugas', '')) + '</div></div>' +
    '<div class="card"><div class="card-h"><h2>Tugas Terbaru Diberikan</h2><button class="btn sm ghost" data-go="tugas">Lihat semua <i class="bi bi-arrow-right"></i></button></div>' +
    tabel([{ h: 'Uraian' }, { h: 'Pelaksana' }, { h: 'Tenggat' }, { h: 'Status' }], terbaru.map(t => ({ c: ['<span class="nm">' + esc(t.Uraian.slice(0, 60)) + '</span>', esc(namaBw(t.ID_Bawahan)), fmtTgl(t.Tenggat), pill(statusTugas(t))] })), kosong('bi-inbox', 'Belum ada tugas', '')) + '</div></div>';
};

// ── Tugas Bawahan ──
const TG_PRESET = [['all', 'Tenggat: Semua'], ['telat', 'Terlambat'], ['hariini', 'Hari ini'], ['7hari', '7 hari ke depan'], ['bulan', 'Bulan ini']];
PAGES.tugas = function () {
  if (!S.siap) return skeleton();
  const f = S.f.tugas, hr = hariIni(), q = f.q.toLowerCase();
  let rows = S.data.Tugas.filter(t => S.arsip || !t.Diarsipkan).filter(t => {
    if (f.bw && t.ID_Bawahan !== f.bw) return false; if (f.asal && t.AsalPerintah !== f.asal) return false;
    if (f.st && statusTugas(t) !== f.st) return false;
    if (q && !(t.Uraian + ' ' + namaBw(t.ID_Bawahan)).toLowerCase().includes(q)) return false;
    if (f.tg === 'telat') return t.Status !== 'Selesai' && t.Tenggat < hr; if (f.tg === 'hariini') return t.Tenggat === hr;
    if (f.tg === '7hari') return t.Tenggat >= hr && t.Tenggat <= tambahHari(hr, 7); if (f.tg === 'bulan') return t.Tenggat.slice(0, 7) === hr.slice(0, 7);
    return true;
  });
  const rank = t => (statusTugas(t) === 'Selesai' ? 2 : statusTugas(t) === 'Terlambat' || t.Status === 'Macet' ? 0 : 1);
  rows.sort((a, b) => rank(a) - rank(b) || String(a.Tenggat).localeCompare(b.Tenggat));
  const pg = paging('tugas', rows.length);
  const body = tabel([{ h: 'Bawahan' }, { h: 'Uraian' }, { h: 'Asal' }, { h: 'Tenggat' }, { h: 'Status' }, { h: 'Ditagih' }, { h: 'Tugas pokok' }, { h: 'Aksi' }],
    pg.slice(rows).map(t => ({ c: ['<span class="nm">' + esc(namaBw(t.ID_Bawahan)) + '</span>', esc(t.Uraian) + (t.Diarsipkan ? ' ' + pill('Arsip', 'neu') : ''), esc(t.AsalPerintah), '<span class="nw">' + fmtTgl(t.Tenggat) + '</span>', pill(statusTugas(t)), (Number(t.JumlahDitagih) || 0) + '× <span class="muted small">(' + (t.TglTagihTerakhir ? fmtTgl(t.TglTagihTerakhir) : '–') + ')</span>', pillTupoksi(t.SesuaiTugasPokok), aksiBaris('Tugas', t.ID, linkBtn(t.LinkBukti) + (t.Status === 'Selesai' ? '' : '<button class="btn sm" data-act="tagih" data-id="' + t.ID + '"><i class="bi bi-check2"></i> Sudah Ditagih</button>'))] })),
    kosong('bi-clipboard', 'Belum ada tugas', 'Catat perintah pertama Anda agar tidak tercecer.', '<button class="btn pri" data-act="catatCepat">+ Catat Cepat</button>'));
  return hdr('Tugas Bawahan', 'Pantau penugasan, tenggat, dan penagihan setiap bawahan.', '<button class="btn pri" data-act="tambah" data-ent="Tugas"><i class="bi bi-plus-lg"></i> Tambah Tugas</button>') +
    '<div class="card filters">' + inF('tugas.q', 'Cari uraian atau nama…') + selF('tugas.bw', optBw(f.bw, 'Semua bawahan', true), 'Bawahan') + selF('tugas.st', opt(STATUS_TUGAS.concat(['Terlambat']), f.st, 'Semua status'), 'Status') + selF('tugas.tg', opt(TG_PRESET, f.tg), 'Tenggat') + selF('tugas.asal', opt(ASAL, f.asal, 'Semua asal perintah'), 'Asal perintah') + arsipToggle() + '</div>' +
    '<div class="card">' + body + (rows.length ? pg.html : '') + '</div>';
};

// ── Kendali Administrasi ──
PAGES.dok = function () {
  if (!S.siap) return skeleton();
  const f = S.f.dok, q = f.q.toLowerCase(), hr = hariIni();
  const semua = S.data.Dokumen.filter(d => S.arsip || !d.Diarsipkan).map(d => ({ d, i: dokInfo(d) }));
  const hitung = t => t === 'all' ? semua.length : t === 'tertahan' ? semua.filter(x => x.i.tertahan).length : semua.filter(x => x.d.Tahap === t).length;
  let rows = semua.filter(x => {
    if (f.tab === 'tertahan' && !x.i.tertahan) return false; if (f.tab !== 'all' && f.tab !== 'tertahan' && x.d.Tahap !== f.tab) return false;
    if (f.jenis && x.d.Jenis !== f.jenis) return false; if (f.bw && x.d.ID_Pemroses !== f.bw) return false;
    if (q && !(x.d.NomorPerihal + ' ' + (x.d.CatatanKoreksi || '')).toLowerCase().includes(q)) return false;
    if (f.tg === 'telat') return x.d.Tahap !== 'Selesai' && x.d.Tenggat && x.d.Tenggat < hr; if (f.tg === '7hari') return x.d.Tenggat && x.d.Tenggat >= hr && x.d.Tenggat <= tambahHari(hr, 7);
    return true;
  }).sort((a, b) => (b.i.tertahan - a.i.tertahan) || String(a.d.Tenggat || '9').localeCompare(b.d.Tenggat || '9'));
  const pg = paging('dok', rows.length);
  const stepper = t => { const n = TAHAP.indexOf(t); return '<div class="step" title="' + esc(t) + '">' + TAHAP.map((_, k) => (k ? '<s class="' + (k <= n ? 'd' : '') + '"></s>' : '') + '<i class="' + (k < n ? 'd' : k === n ? 'c' : '') + '">' + (k < n ? '✓' : k + 1) + '</i>').join('') + '</div><div class="small ' + (t === 'Selesai' ? '' : 'bold') + '" style="color:var(--accent);margin-top:4px">' + esc(t) + '</div>'; };
  const tabs = [['all', 'Semua berkas'], ['tertahan', 'Tertahan']].concat(TAHAP.map(t => [t, t]));
  return hdr('Kendali Administrasi', 'Pemantauan posisi naskah dinas, surat masuk, dan berkas layanan.', '<button class="btn pri" data-act="tambah" data-ent="Dokumen"><i class="bi bi-file-earmark-plus"></i> Registrasi Berkas</button>') +
    '<div class="tabs" role="tablist">' + tabs.map(t => '<button class="chip ' + (f.tab === t[0] ? 'on' : '') + '" data-act="tabDok" data-t="' + esc(t[0]) + '" role="tab">' + esc(t[1]) + ' <small>' + hitung(t[0]) + '</small></button>').join('') + '</div>' +
    '<div class="card filters">' + inF('dok.q', 'Cari nomor atau perihal…') + selF('dok.jenis', opt(JENIS_DOK, f.jenis, 'Semua jenis'), 'Jenis') + selF('dok.bw', optBw(f.bw, 'Semua pemroses', true), 'Pemroses') + selF('dok.tg', opt([['all', 'Tenggat: Semua'], ['telat', 'Lewat tenggat'], ['7hari', '7 hari ke depan']], f.tg), 'Tenggat') + arsipToggle() + '</div>' +
    '<div class="card">' + tabel([{ h: 'Nomor / Perihal' }, { h: 'Jenis' }, { h: 'Pemroses' }, { h: 'Tenggat' }, { h: 'Tahap alur' }, { h: 'Tupoksi' }, { h: 'Aksi' }],
      pg.slice(rows).map(x => ({ bad: x.i.tertahan, c: ['<span class="nm">' + esc(x.d.NomorPerihal) + '</span>' + (x.i.tertahan ? pill('Tertahan ' + x.i.hari + ' hari', 'bad') : '') + (x.d.CatatanKoreksi ? '<div class="small muted">' + esc(x.d.CatatanKoreksi) + '</div>' : ''), pill(x.d.Jenis, 'info'), esc(namaBw(x.d.ID_Pemroses)), x.d.Tenggat ? '<span class="nw ' + (x.i.lewat ? 'bold' : '') + '">' + fmtTgl(x.d.Tenggat) + '</span>' : '–', stepper(x.d.Tahap), pillTupoksi(x.d.SesuaiTugasPokok), aksiBaris('Dokumen', x.d.ID, linkBtn(x.d.LinkDokumen))] })),
      kosong('bi-file-earmark-text', 'Belum ada berkas', 'Registrasikan naskah dinas untuk memantau posisinya.', '<button class="btn pri" data-act="tambah" data-ent="Dokumen">Registrasi Berkas</button>')) + (rows.length ? pg.html : '') + '</div>';
};

// ── Kartu Anggaran ──
PAGES.ang = function () {
  if (!S.siap) return skeleton();
  const f = S.f.ang, th = Number(f.th) || tahunAng(), q = f.q.toLowerCase();
  const tahun = Array.from(new Set(aktif(S.data.Anggaran).map(a => Number(a.TahunAnggaran)).concat([tahunAng()]))).sort((a, b) => b - a);
  const ag = ringkasAnggaran(th), progs = Array.from(new Set(ag.rows.map(a => a.Program).filter(Boolean)));
  let rows = S.data.Anggaran.filter(a => Number(a.TahunAnggaran) === th && (S.arsip || !a.Diarsipkan)).filter(a => (!f.prog || a.Program === f.prog) && (!f.spj || a.StatusSPJ === f.spj) && (!q || (a.Program + ' ' + a.Kegiatan + ' ' + a.Subkegiatan).toLowerCase().includes(q)));
  const pg = paging('ang', rows.length);
  afterRender.push(() => grafikSerapan('chAng', ag.rows));
  return hdr('Kartu Anggaran', 'Pagu, realisasi, sisa, dan hambatan SPJ per kegiatan.', '<select class="in sm" data-f="ang.th" aria-label="Tahun anggaran">' + opt(tahun.map(t => [t, 'TA ' + t]), th) + '</select><button class="btn pri" data-act="tambah" data-ent="Anggaran"><i class="bi bi-plus-lg"></i> Tambah Kegiatan</button>') +
    '<div class="grid g3"><div class="card kpi"><div class="l">Total pagu</div><div class="v">' + fmtRp(ag.pagu) + '</div><span class="small muted">Alokasi anggaran TA ' + th + '</span></div><div class="card kpi"><div class="l">Total realisasi</div><div class="v">' + fmtRp(ag.real) + '</div><span class="small muted">' + fmtPct(ag.pct) + ' terserap</span></div><div class="card kpi"><div class="l">Total sisa</div><div class="v">' + fmtRp(ag.sisa) + '</div><span class="small muted">' + (ag.pct == null ? '–' : fmtPct(100 - ag.pct) + ' belum terserap') + '</span></div></div>' +
    '<div class="card filters mt">' + inF('ang.q', 'Cari program, kegiatan, atau subkegiatan…') + selF('ang.prog', opt(progs, f.prog, 'Semua program'), 'Program') + selF('ang.spj', opt(SPJ, f.spj, 'Semua status SPJ'), 'Status SPJ') + arsipToggle() + '</div>' +
    '<div class="card">' + tabel([{ h: 'Program / Kegiatan' }, { h: 'Pagu', r: 1 }, { h: 'Realisasi', r: 1 }, { h: 'Sisa', r: 1 }, { h: 'Serapan' }, { h: 'Status SPJ' }, { h: 'Catatan kendala' }, { h: 'Aksi' }],
      pg.slice(rows).map(a => { const p = serapan(a); return { c: ['<span class="nm">' + esc(a.Kegiatan) + '</span><span class="small muted">' + esc([a.Program, a.Subkegiatan].filter(Boolean).join(' • ')) + '</span>', fmtRp(a.Pagu), fmtRp(a.Realisasi), fmtRp(Number(a.Pagu) - Number(a.Realisasi)), '<div class="bar ' + (p >= 95 ? 'ok' : '') + '"><i style="width:' + Math.min(100, p) + '%"></i></div><span class="small tabular">' + fmtPct(p) + '</span>', pill(a.StatusSPJ), esc(a.CatatanKendala || '–'), aksiBaris('Anggaran', a.ID, linkBtn(a.LinkBukti))] }; }),
      kosong('bi-wallet2', 'Belum ada kegiatan', 'Tambahkan kegiatan untuk memantau serapan.', '<button class="btn pri" data-act="tambah" data-ent="Anggaran">Tambah Kegiatan</button>')) + (rows.length ? pg.html : '') + '</div>' +
    (ag.rows.length ? '<div class="card mt"><div class="card-h"><h2>Serapan per Kegiatan</h2><span class="small muted">TA ' + th + '</span></div><div class="card-b"><div class="chart-box tall"><canvas id="chAng" role="img" aria-label="Grafik serapan per kegiatan"></canvas></div></div></div>' : '');
};


// ── Rapor Staf ──
const evaluasiBulan = (id, ym) => aktif(S.data.Evaluasi).find(e => e.ID_Bawahan === id && e.Periode === ym);
function perRapor() { const f = S.f.rapor; return periode(f.mode, f.th, f.mode === 'tahun' ? 1 : f.v); }
function pickerPeriode() {
  const f = S.f.rapor, y = new Date().getFullYear(), tahun = [y - 3, y - 2, y - 1, y, y + 1];
  const v = f.mode === 'bulan' ? opt(BLN.map((b, i) => [i + 1, b]), f.v) : f.mode === 'triwulan' ? opt(['I', 'II', 'III', 'IV'].map((q, i) => [i + 1, 'Triwulan ' + q]), f.v) : '';
  return '<select class="in sm" data-f="rapor.th" aria-label="Tahun">' + opt(tahun, f.th) + '</select>' + (f.mode === 'tahun' ? '' : '<select class="in sm" data-f="rapor.v" aria-label="Periode">' + v + '</select>');
}
PAGES.rapor = function () { if (!S.siap) return skeleton(); return S.f.rapor.detail && bw(S.f.rapor.detail) ? raporDetail() : raporOverview(); };

function raporOverview() {
  const f = S.f.rapor, per = perRapor();
  const data = bwAktif().filter(b => !f.bw || b.ID === f.bw).map(b => ({ b, hk: hitungHasilKerja(b.ID, per), kh: hitungKehadiran(b.ID, per), ev: per.mode === 'bulan' ? evaluasiBulan(b.ID, per.bulan[0]) : null }));
  const s = setNum('ambangSesuai', 80), a = setNum('ambangAtas', 95);
  afterRender.push(() => { const w = warnaTema(); grafik('chRapor', { type: 'bar', data: { labels: data.map(x => x.b.NamaLengkap.split(',')[0]), datasets: [{ label: 'Capaian hasil kerja (%)', data: data.map(x => x.hk.pct == null ? 0 : Math.round(x.hk.pct * 10) / 10), backgroundColor: '#3B5BDB', borderRadius: 4 }, { label: 'Kehadiran (%)', data: data.map(x => x.kh.pct == null ? 0 : Math.round(x.kh.pct * 10) / 10), backgroundColor: '#16A34A', borderRadius: 4 }] }, options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { min: 0, max: 100, grid: { color: w.grid } }, x: { grid: { display: false } } } } }); });
  const fokus = data.filter(x => levelEks(x.hk.pct) === EKS[0] || levelEks(x.kh.pct) === EKS[0]);
  return hdr('Rapor Staf', 'Penilaian objektif hasil kerja dan perilaku bawahan, sebagai acuan di e-Kinerja BKN.', '<button class="btn" data-go="hadir"><i class="bi bi-calendar2-check"></i> Kehadiran</button>' + '<button class="btn" data-act="lapor" data-j="staf"><i class="bi bi-file-earmark-pdf"></i> Ekspor Rekap Staf</button>', 'Evaluasi berkala pegawai') +
    '<div class="card filters"><div class="seg" role="group" aria-label="Rentang">' + ['bulan', 'triwulan', 'tahun'].map(m => '<button data-act="raporMode" data-m="' + m + '" class="' + (f.mode === m ? 'on' : '') + '">' + m[0].toUpperCase() + m.slice(1) + '</button>').join('') + '</div>' + pickerPeriode() + selF('rapor.bw', optBw(f.bw, 'Semua bawahan (' + bwAktif().length + ')', true), 'Bawahan') + '<span class="small muted">' + esc(per.label) + '</span></div>' +
    '<div class="card card-b small" style="margin-bottom:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center"><b>Ambang batas penilaian sistem:</b> ' + pill('Di bawah ekspektasi (<' + s + '%)', 'bad') + pill('Sesuai ekspektasi (' + s + '–' + (a - 1) + '%)', 'info') + pill('Di atas ekspektasi (≥' + a + '%)', 'ok') + '</div>' +
    '<div class="card">' + tabel([{ h: 'Bawahan' }, { h: '% Capaian' }, { h: 'Saran hasil kerja' }, { h: '% Kehadiran' }, { h: 'Saran perilaku' }, { h: 'Di luar tupoksi' }, { h: per.mode === 'bulan' ? 'Penilaian Kabid' : 'Penilaian' }, { h: 'e-Kinerja' }, { h: 'Aksi' }],
      data.map(x => ({ c: ['<span class="nm">' + esc(x.b.NamaLengkap) + '</span><span class="small muted">' + esc(x.b.Jabatan) + '</span>', '<b class="num">' + fmtPct(x.hk.pct) + '</b><div class="small muted">' + x.hk.tepat + ' tepat · ' + x.hk.telat + ' telat · ' + x.hk.belum + ' belum</div>', pillEks(levelEks(x.hk.pct)), '<b class="num">' + fmtPct(x.kh.pct) + '</b>', pillEks(levelEks(x.kh.pct)), x.hk.luar ? pill(x.hk.luar + ' tugas', 'sp') : '0', x.ev ? '<span class="small">Hasil: ' + pillEks(x.ev.PenilaianHasilKerja) + '<br>Perilaku: ' + pillEks(x.ev.PenilaianPerilaku) + '</span>' : (per.mode === 'bulan' ? pill('Belum dinilai', 'neu') : '–'), x.ev && x.ev.KesesuaianDenganEKinerja ? pill(x.ev.KesesuaianDenganEKinerja, x.ev.KesesuaianDenganEKinerja === 'Sesuai' ? 'ok' : x.ev.KesesuaianDenganEKinerja === 'Tidak sesuai' ? 'bad' : 'warn') : '–', per.mode === 'bulan' ? '<button class="btn sm pri" data-act="bukaRapor" data-id="' + x.b.ID + '">Buka</button>' : '<span class="small muted">Pilih mode Bulan</span>'] })),
      kosong('bi-people', 'Belum ada bawahan aktif', 'Tambahkan data bawahan terlebih dahulu.', '<button class="btn pri" data-go="bw">Buka Daftar Bawahan</button>')) + '</div>' +
    '<div class="grid g2 mt"><div class="card"><div class="card-h"><h2>Komparasi Capaian Tugas vs Kehadiran</h2></div><div class="card-b">' + (data.length ? '<div class="chart-box"><canvas id="chRapor" role="img" aria-label="Grafik perbandingan capaian dan kehadiran"></canvas></div>' : kosong('bi-bar-chart', 'Belum ada data', '')) + '</div></div>' +
    '<div class="card"><div class="card-h"><h2>Fokus Pembinaan</h2></div><div class="card-b">' + (fokus.length ? fokus.map(x => '<div style="padding:8px 0;border-bottom:1px solid var(--border)"><b>' + esc(x.b.NamaLengkap) + '</b><div class="small muted">' + (levelEks(x.hk.pct) === EKS[0] ? 'Capaian ' + fmtPct(x.hk.pct) + ' · ' : '') + (levelEks(x.kh.pct) === EKS[0] ? 'Kehadiran ' + fmtPct(x.kh.pct) : '') + '</div></div>').join('') : '<span class="muted">Tidak ada staf di bawah ekspektasi pada periode ini.</span>') + '</div></div></div>';
}

function raporDetail() {
  const f = S.f.rapor, b = bw(f.detail), ym = f.th + '-' + pad(f.v), per = periodeBulan(ym);
  const hk = hitungHasilKerja(b.ID, per), kh = hitungKehadiran(b.ID, per), ev = evaluasiBulan(b.ID, ym);
  const sH = levelEks(hk.pct), sP = levelEks(kh.pct), key = b.ID + '|' + ym;
  if (!S.draft.rapor || S.draft.rapor._k !== key) S.draft.rapor = { _k: key, PenilaianHasilKerja: (ev && ev.PenilaianHasilKerja) || sH || '', PenilaianPerilaku: (ev && ev.PenilaianPerilaku) || sP || '', AlasanPerubahan: (ev && ev.AlasanPerubahan) || '', CatatanKualitatif: (ev && ev.CatatanKualitatif) || '', CatatanPembinaan: (ev && ev.CatatanPembinaan) || '', LinkBuktiHasilKerja: (ev && ev.LinkBuktiHasilKerja) || '', CapaianEKinerja: (ev && ev.CapaianEKinerja) || '', KesesuaianDenganEKinerja: (ev && ev.KesesuaianDenganEKinerja) || '' };
  const d = S.draft.rapor, beda = (sH && d.PenilaianHasilKerja && d.PenilaianHasilKerja !== sH) || (sP && d.PenilaianPerilaku && d.PenilaianPerilaku !== sP);
  const luar = hk.tugas.filter(t => t.SesuaiTugasPokok === 'Di luar tugas pokok');
  const dsel = (name, arr, ph) => '<select class="in" data-d="rapor.' + name + '" aria-label="' + name + '">' + opt(arr, d[name], ph) + '</select>';
  return hdr(b.NamaLengkap + ' — ' + per.label, b.Jabatan, '<button class="btn" data-act="tutupRapor"><i class="bi bi-arrow-left"></i> Kembali</button><button class="btn" data-act="keHadiran" data-id="' + b.ID + '"><i class="bi bi-calendar2-check"></i> Kehadiran</button>', ev ? 'Penilaian tersimpan' : 'Draf penilaian') +
    '<div class="grid g2 nobg"><div><div class="card"><div class="card-b"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div><div class="small muted bold">KOMPONEN 01</div><h2>Hasil Kerja</h2></div><div class="big num">' + fmtPct(hk.pct) + '</div></div>' +
    '<div class="tiles mt"><div class="tile"><div class="l">Selesai tepat waktu</div><div class="v">' + hk.tepat + '</div></div><div class="tile"><div class="l">Selesai terlambat</div><div class="v">' + hk.telat + '</div></div><div class="tile"><div class="l">Lewat tenggat, belum</div><div class="v">' + hk.belum + '</div></div><div class="tile"><div class="l">Penagihan</div><div class="v">' + hk.tagih + '×</div></div></div>' +
    '<div class="small muted" style="margin-top:8px">Dari ' + hk.total + ' tugas diberikan bulan ini (' + hk.berjalan + ' masih berjalan, tidak dihitung). Terlambat dihitung ' + Math.round(setNum('bobotTerlambat', 0.5) * 100) + '%. Di luar tugas pokok: ' + hk.luar + '.</div>' +
    '<div class="row2 mt"><div><label class="f">Saran sistem</label>' + pillEks(sH) + '</div><div><label class="f" for="pH">Penilaian Kepala Bidang</label>' + dsel('PenilaianHasilKerja', EKS, '— pilih —') + '</div></div>' +
    '<label class="f">Link bukti hasil kerja</label><input class="in" type="url" data-d="rapor.LinkBuktiHasilKerja" value="' + esc(d.LinkBuktiHasilKerja) + '" placeholder="https://drive.google.com/…">' +
    '<div class="row2"><div><label class="f">Capaian e-Kinerja BKN</label><input class="in" data-d="rapor.CapaianEKinerja" value="' + esc(d.CapaianEKinerja) + '" placeholder="mis. 88,5%"></div><div><label class="f">Kesesuaian dengan bukti</label>' + dsel('KesesuaianDenganEKinerja', KES_EK, '— pilih —') + '</div></div></div></div>' +
    '<div class="card mt"><div class="card-b"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div><div class="small muted bold">KOMPONEN 02</div><h2>Perilaku</h2></div><div class="big num">' + fmtPct(kh.pct) + '</div></div>' +
    '<div class="tiles mt"><div class="tile"><div class="l">Hari kerja</div><div class="v">' + kh.hk + '</div></div>' + kh.kat.map(k => '<div class="tile"><div class="l">' + esc(k.nama) + (k.mode === 'kejadian' ? ' (kali)' : '') + '</div><div class="v">' + kh.rinci[k.nama] + '</div></div>').join('') + '</div>' +
    '<div class="small muted" style="margin-top:8px">Hari kerja efektif ' + kh.efektif + ' (dikurangi kategori yang dikecualikan) → hadir ' + fmtNum(kh.hadir) + '. <a href="#" data-act="keHadiran" data-id="' + b.ID + '">Kelola rekap absen</a></div>' +
    '<div class="row2 mt"><div><label class="f">Saran sistem</label>' + pillEks(sP) + '</div><div><label class="f">Penilaian Kepala Bidang</label>' + dsel('PenilaianPerilaku', EKS, '— pilih —') + '</div></div></div></div></div>' +
    '<div><div class="card"><div class="card-h"><h2>Catatan &amp; Justifikasi</h2></div><div class="card-b">' +
    (beda ? '<div class="warn-box" style="margin:0 0 10px">Penilaian berbeda dari saran sistem. <b>Alasan perubahan wajib diisi.</b></div>' : '') +
    '<label class="f">Alasan perubahan ' + (beda ? '<span class="req">*</span>' : '') + '</label><textarea class="in" data-d="rapor.AlasanPerubahan" placeholder="Tuliskan alasan bila penilaian berbeda dari saran sistem…">' + esc(d.AlasanPerubahan) + '</textarea>' +
    '<label class="f">Catatan kualitatif</label><textarea class="in" data-d="rapor.CatatanKualitatif" placeholder="Ketelitian, kecepatan respons, inisiatif…">' + esc(d.CatatanKualitatif) + '</textarea>' +
    '<label class="f">Catatan pembinaan</label><textarea class="in" data-d="rapor.CatatanPembinaan" placeholder="Rekomendasi pembinaan atau tindak lanjut…">' + esc(d.CatatanPembinaan) + '</textarea></div></div>' +
    '<div class="card mt"><div class="card-h"><h2>Tugas di Luar Tugas Pokok</h2>' + pill(luar.length + ' tugas', luar.length ? 'sp' : 'neu') + '</div><div class="card-b">' + (luar.length ? luar.map(t => '<div style="padding:6px 0;border-bottom:1px solid var(--border)">' + esc(t.Uraian) + '<div class="small muted">Tenggat ' + fmtTgl(t.Tenggat) + ' · ' + esc(t.AsalPerintah) + '</div></div>').join('') : '<span class="muted">Tidak ada pada bulan ini.</span>') + '</div></div>' +
    '<div class="card card-b mt" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button class="btn" data-act="resetSaran">Reset ke saran sistem</button><button class="btn pri" data-act="simpanRapor"><i class="bi bi-check2-circle"></i> Simpan Penilaian</button></div></div></div>';
}

// ── Kehadiran ──
PAGES.hadir = function () {
  if (!S.siap) return skeleton();
  const f = S.f.hadir; if (!f.bw || !bw(f.bw)) f.bw = (bwAktif()[0] || {}).ID || '';
  const per = periodeBulan(f.ym), kh = f.bw ? hitungKehadiran(f.bw, per) : null;
  const ev = f.bw ? S.data.Kehadiran.filter(x => x.ID_Bawahan === f.bw && (S.arsip || !x.Diarsipkan) && x.TglMulai <= per.sampai && (x.TglSelesai || x.TglMulai) >= per.dari).sort((a, b) => a.TglMulai.localeCompare(b.TglMulai)) : [];
  const katCls = n => { const k = kategoriKehadiran().find(c => c.nama === n); return !k ? 'neu' : k.mode === 'kecualikan' ? 'info' : k.mode === 'kejadian' ? 'warn' : n === 'Tanpa keterangan' ? 'bad' : 'sp'; };
  return hdr('Kehadiran', 'Rekap absen per kejadian sebagai dasar penilaian perilaku kerja.', '<button class="btn pri" data-act="tambahHadir"><i class="bi bi-calendar-plus"></i> Tambah Kejadian</button>', 'Disiplin pegawai') +
    '<div class="card filters">' + selF('hadir.bw', optBw(f.bw, undefined, true), 'Bawahan') + '<input class="in sm" type="month" data-f="hadir.ym" value="' + esc(f.ym) + '" aria-label="Bulan"><label class="small" style="display:flex;gap:6px;align-items:center">Hari kerja bulan ini <input class="in sm" type="number" min="0" max="31" style="width:72px" data-set="HK_' + esc(f.ym) + '" value="' + hariKerjaBulan(f.ym) + '" aria-label="Hari kerja bulan ini"></label>' + arsipToggle() + '</div>' +
    (kh ? '<div class="card card-b" style="margin-bottom:16px"><div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between"><div><div class="small muted bold">PERSENTASE KEHADIRAN — ' + esc(per.label.toUpperCase()) + '</div><div class="big num">' + fmtPct(kh.pct) + '</div></div><div>' + pillEks(levelEks(kh.pct)) + '<div class="small muted" style="margin-top:6px">(' + kh.efektif + ' hari efektif − ' + fmtNum(kh.kurang) + ' pengurang) ÷ ' + kh.efektif + '</div></div></div><div class="tiles mt"><div class="tile"><div class="l">Hari kerja</div><div class="v">' + kh.hk + '</div></div>' + kh.kat.map(k => '<div class="tile"><div class="l">' + esc(k.nama) + (k.mode === 'kejadian' ? ' (kali)' : k.mode === 'kecualikan' ? ' · dikecualikan' : '') + '</div><div class="v">' + kh.rinci[k.nama] + '</div></div>').join('') + '</div></div>' : '') +
    '<div class="card">' + tabel([{ h: 'Kategori' }, { h: 'Dari' }, { h: 'Sampai' }, { h: 'Jumlah hari' }, { h: 'Keterangan' }, { h: 'Aksi' }], ev.map(x => ({ c: [pill(x.Kategori, katCls(x.Kategori)) + (x.Diarsipkan ? ' ' + pill('Arsip', 'neu') : ''), fmtTgl(x.TglMulai), fmtTgl(x.TglSelesai || x.TglMulai), '<b>' + x.JumlahHari + '</b>', esc(x.Keterangan || '–'), aksiBaris('Kehadiran', x.ID)] })), kosong('bi-calendar2-check', 'Belum ada kejadian bulan ini', 'Tanpa kejadian berarti hadir penuh.', '<button class="btn pri" data-act="tambahHadir">Tambah Kejadian</button>')) + '</div>';
};

// ── Daftar Bawahan ──
PAGES.bw = function () {
  if (!S.siap) return skeleton();
  const f = S.f.bw, q = f.q.toLowerCase();
  const rows = S.data.Bawahan.filter(b => S.arsip || !b.Diarsipkan).filter(b => (!f.st || b.Status === f.st) && (!q || (b.NamaLengkap + ' ' + b.NIP + ' ' + b.Jabatan + ' ' + b.KataKunciTugas).toLowerCase().includes(q)));
  const pg = paging('bw', rows.length);
  return hdr('Daftar Bawahan', 'Data master pegawai, tugas pokok jabatan, dan kata kunci penugasan.', '<button class="btn" data-act="imporBw"><i class="bi bi-upload"></i> Impor CSV</button><button class="btn pri" data-act="tambah" data-ent="Bawahan"><i class="bi bi-person-plus"></i> Tambah Bawahan</button>', 'Master data kepegawaian') +
    '<div class="card filters">' + inF('bw.q', 'Cari nama, NIP, jabatan, atau kata kunci…') + selF('bw.st', opt(['Aktif', 'Nonaktif'], f.st, 'Status: Semua'), 'Status') + arsipToggle() + '</div>' +
    '<div class="card">' + tabel([{ h: 'Nama lengkap' }, { h: 'NIP' }, { h: 'Jabatan' }, { h: 'Tugas pokok' }, { h: 'Kata kunci' }, { h: 'Status' }, { h: 'Aksi' }],
      pg.slice(rows).map(b => { const tp = String(b.TugasPokok || '').split('\n').filter(Boolean); return { c: ['<span class="nm">' + esc(b.NamaLengkap) + '</span>', '<span class="tabular">' + esc(b.NIP || '–') + '</span>', esc(b.Jabatan), tp.length ? '1. ' + esc(tp[0].slice(0, 60)) + (tp.length > 1 ? '<div class="small muted">+' + (tp.length - 1) + ' tugas lainnya</div>' : '') : '<span class="muted">Belum diisi</span>', String(b.KataKunciTugas || '').split(/[,\n;]/).filter(s => s.trim()).slice(0, 4).map(k => '<span class="pill info" style="margin:1px">' + esc(k.trim()) + '</span>').join('') || '–', pill(b.Status), aksiBaris('Bawahan', b.ID)] }; }),
      kosong('bi-people', 'Belum ada bawahan', 'Tambahkan data bawahan beserta tugas pokoknya.', '<button class="btn pri" data-act="tambah" data-ent="Bawahan">Tambah Bawahan</button>')) + (rows.length ? pg.html : '') + '</div>';
};

// ── Laporan ──
function lapJudul(j) { return { tugas: 'Rekap Tugas', dok: 'Posisi Administrasi', ang: 'Serapan Anggaran', staf: 'Rekap Staf' }[j]; }
function lapBuat(j) {
  const f = S.f.lap, per = perRapor(); let ket = '', head = [], rows = [];
  if (j === 'tugas') {
    const l = aktif(S.data.Tugas).filter(t => (!f.tugasBln || t.TglDiberikan.slice(0, 7) === f.tugasBln) && (!f.tugasSt || statusTugas(t) === f.tugasSt)).sort((a, b) => a.Tenggat.localeCompare(b.Tenggat));
    ket = 'Periode: ' + (f.tugasBln ? BLN[Number(f.tugasBln.slice(5)) - 1] + ' ' + f.tugasBln.slice(0, 4) : 'Semua') + ' · Status: ' + (f.tugasSt || 'Semua');
    head = ['No', 'Bawahan', 'Uraian', 'Asal', 'Tenggat', 'Status', 'Ditagih', 'Tupoksi']; rows = l.map((t, i) => [i + 1, namaBw(t.ID_Bawahan), t.Uraian, t.AsalPerintah, fmtTgl(t.Tenggat), statusTugas(t), (t.JumlahDitagih || 0) + '×', t.SesuaiTugasPokok]);
  } else if (j === 'dok') {
    const l = aktif(S.data.Dokumen).filter(d => !f.dokTahap || d.Tahap === f.dokTahap);
    ket = 'Tahap: ' + (f.dokTahap || 'Semua'); head = ['No', 'Nomor / Perihal', 'Jenis', 'Pemroses', 'Tenggat', 'Tahap', 'Catatan'];
    rows = l.map((d, i) => { const n = dokInfo(d); return [i + 1, d.NomorPerihal, d.Jenis, namaBw(d.ID_Pemroses), fmtTgl(d.Tenggat), d.Tahap + (n.tertahan ? ' (Tertahan ' + n.hari + ' hari)' : ''), d.CatatanKoreksi || '']; });
  } else if (j === 'ang') {
    const th = Number(f.angTh) || tahunAng(), ag = ringkasAnggaran(th); ket = 'Tahun anggaran ' + th;
    head = ['No', 'Program / Kegiatan', 'Pagu', 'Realisasi', 'Sisa', 'Serapan', 'Status SPJ', 'Kendala'];
    rows = ag.rows.map((a, i) => [i + 1, [a.Program, a.Kegiatan, a.Subkegiatan].filter(Boolean).join(' / '), fmtRp(a.Pagu), fmtRp(a.Realisasi), fmtRp(a.Pagu - a.Realisasi), fmtPct(serapan(a)), a.StatusSPJ, a.CatatanKendala || '']);
    rows.push(['', 'TOTAL', fmtRp(ag.pagu), fmtRp(ag.real), fmtRp(ag.sisa), fmtPct(ag.pct), '', '']);
  } else {
    ket = 'Periode: ' + per.label; head = ['No', 'Bawahan', '% Capaian', 'Saran hasil kerja', '% Kehadiran', 'Saran perilaku', 'Di luar tupoksi', 'Penilaian Kabid'];
    rows = bwAktif().map((b, i) => { const hk = hitungHasilKerja(b.ID, per), kh = hitungKehadiran(b.ID, per), ev = per.mode === 'bulan' ? evaluasiBulan(b.ID, per.bulan[0]) : null; return [i + 1, b.NamaLengkap, fmtPct(hk.pct), levelEks(hk.pct) || '–', fmtPct(kh.pct), levelEks(kh.pct) || '–', hk.luar, ev ? 'Hasil: ' + ev.PenilaianHasilKerja + '; Perilaku: ' + ev.PenilaianPerilaku : '–']; });
  }
  const html = '<div class="lap"><h1>RADAR KABID — ' + lapJudul(j) + '</h1><div class="muted">Tanggal cetak: ' + fmtTgl(hariIni()) + ' · ' + esc(ket) + '</div><table><thead><tr>' + head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') : '<tr><td colspan="' + head.length + '">Tidak ada data.</td></tr>') + '</tbody></table><p class="muted" style="margin-top:12px">Dicetak oleh: Kepala Bidang · RADAR KABID</p></div>';
  return { judul: lapJudul(j), html };
}
PAGES.lap = function () {
  if (!S.siap) return skeleton();
  const f = S.f.lap, per = perRapor(), kartu = (j, ik, body) => '<div class="card"><div class="card-h"><h2><i class="bi ' + ik + '"></i> ' + lapJudul(j) + '</h2></div><div class="card-b">' + body + '<button class="btn pri" style="width:100%;margin-top:14px" data-act="lapor" data-j="' + j + '"><i class="bi bi-file-earmark-pdf"></i> Pratinjau &amp; Ekspor PDF</button></div></div>';
  return hdr('Laporan', 'Ekspor ringkasan untuk rapat pimpinan atau evaluasi internal (PDF).') + '<div class="grid g2e">' +
    kartu('tugas', 'bi-clipboard-check', '<label class="f">Bulan tugas diberikan (kosong = semua)</label><input class="in" type="month" data-f="lap.tugasBln" value="' + esc(f.tugasBln) + '"><label class="f">Status</label><select class="in" data-f="lap.tugasSt">' + opt(STATUS_TUGAS.concat(['Terlambat']), f.tugasSt, 'Semua status') + '</select>') +
    kartu('dok', 'bi-file-earmark-text', '<label class="f">Tahap</label><select class="in" data-f="lap.dokTahap">' + opt(TAHAP, f.dokTahap, 'Semua tahap') + '</select>') +
    kartu('ang', 'bi-wallet2', '<label class="f">Tahun anggaran</label><input class="in" type="number" data-f="lap.angTh" value="' + esc(f.angTh || tahunAng()) + '">') +
    kartu('staf', 'bi-clipboard-data', '<p class="muted">Mengikuti periode di halaman Rapor Staf: <b>' + esc(per.label) + '</b></p><div class="acts mt"><div class="seg">' + ['bulan', 'triwulan', 'tahun'].map(m => '<button data-act="raporMode" data-m="' + m + '" class="' + (S.f.rapor.mode === m ? 'on' : '') + '">' + m[0].toUpperCase() + m.slice(1) + '</button>').join('') + '</div>' + pickerPeriode() + '</div>') + '</div>';
};

// ── Pengaturan ──
PAGES.set = function () {
  if (!S.siap) return skeleton();
  const kat = kategoriKehadiran(), tema = document.documentElement.dataset.theme;
  const num = (k, lbl, min, max, step, ph, hint) => '<div><label class="f">' + lbl + '</label><input class="in" type="number" min="' + min + '" max="' + max + '" step="' + step + '" data-set="' + k + '" value="' + esc(S.set[k] === undefined ? '' : S.set[k]) + '" placeholder="' + esc(ph || '') + '">' + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</div>';
  const im = S.imp || {};
  return hdr('Pengaturan', 'Parameter peringatan, penilaian, kategori kehadiran, keamanan, dan impor data.') + '<div class="grid g2e nobg" style="align-items:start">' +
    '<div class="card"><div class="card-h"><h2>Tampilan &amp; Aplikasi</h2></div><div class="card-b"><label class="f">Mode tampilan</label><div class="seg"><button data-act="setTema" data-t="light" class="' + (tema === 'light' ? 'on' : '') + '">Terang</button><button data-act="setTema" data-t="dark" class="' + (tema === 'dark' ? 'on' : '') + '">Gelap</button></div>' +
    '<div class="acts mt"><button class="btn" data-act="sinkron"><i class="bi bi-arrow-repeat"></i> Sinkronkan sekarang</button><button class="btn" data-act="pasang" id="btnPasang2" ' + (window._pwaPrompt ? '' : 'hidden') + '><i class="bi bi-download"></i> Pasang di perangkat</button></div><div class="hint">Mode: ' + (GAS_MODE ? 'Web App Apps Script' : 'PWA (GitHub Pages)') + ' · Antrean tersimpan: ' + Q.length + '</div></div></div>' +
    '<div class="card"><div class="card-h"><h2>Peringatan &amp; Tahun Anggaran</h2></div><div class="card-b"><div class="row2">' + num('batasTenggatHari', 'Batas "mendekati tenggat" (hari)', 0, 60, 1, '3') + num('batasTertahanHari', 'Dokumen dianggap tertahan (hari)', 0, 60, 1, '3') + '</div>' + num('tahunAnggaran', 'Tahun anggaran aktif', 2000, 2100, 1, String(new Date().getFullYear())) + '</div></div>' +
    '<div class="card"><div class="card-h"><h2>Parameter Penilaian</h2></div><div class="card-b"><div class="row2">' + num('ambangSesuai', 'Batas "Sesuai ekspektasi" (%)', 0, 100, 1, '80', 'Di bawah angka ini = Di bawah ekspektasi') + num('ambangAtas', 'Batas "Di atas ekspektasi" (%)', 0, 100, 1, '95', 'Mulai angka ini = Di atas ekspektasi') + '</div><div class="row2">' + num('bobotTerlambat', 'Bobot tugas selesai terlambat (0–1)', 0, 1, 0.1, '0.5', '1 = dihitung penuh, 0 = tidak dihitung') + num('hariKerjaDefault', 'Hari kerja per bulan (kosong = otomatis Senin–Jumat)', 1, 31, 1, 'otomatis') + '</div></div></div>' +
    '<div class="card"><div class="card-h"><h2>Kategori Kehadiran</h2><button class="btn sm" data-act="katTambah"><i class="bi bi-plus"></i> Tambah</button></div><div class="card-b">' + kat.map((k, i) => '<div style="display:grid;grid-template-columns:1.2fr 1.2fr .7fr auto;gap:8px;margin-bottom:8px;align-items:center"><input class="in" data-kat="' + i + '" data-k="nama" value="' + esc(k.nama) + '" aria-label="Nama kategori"><select class="in" data-kat="' + i + '" data-k="mode" aria-label="Cara hitung">' + opt([['kurang', 'Mengurangi hari hadir'], ['kecualikan', 'Dikecualikan (cuti/DL)'], ['kejadian', 'Per kejadian (berbobot)']], k.mode) + '</select><input class="in" type="number" step="0.1" min="0" max="1" data-kat="' + i + '" data-k="bobot" value="' + (k.bobot == null ? '' : k.bobot) + '" placeholder="bobot" ' + (k.mode === 'kejadian' ? '' : 'disabled') + ' aria-label="Bobot"><button class="icon-btn" data-act="katHapus" data-i="' + i + '" aria-label="Hapus kategori"><i class="bi bi-trash"></i></button></div>').join('') + '<div class="hint">Pulang awal dan Izin pagi dihitung per kejadian dengan bobot (nilai awal 0,5 hari).</div></div></div>' +
    '<div class="card"><div class="card-h"><h2>Keamanan</h2></div><div class="card-b"><form id="frmSandi" autocomplete="off"><label class="f">Kata sandi lama</label><input class="in" type="password" id="spLama" autocomplete="current-password" required><label class="f">Kata sandi baru (min. 12 karakter, huruf + angka)</label><input class="in" type="password" id="spBaru" autocomplete="new-password" minlength="12" required><label class="f">Ulangi kata sandi baru</label><input class="in" type="password" id="spUlang" autocomplete="new-password" required><div class="acts mt"><button class="btn pri" type="submit">Ganti kata sandi</button><button class="btn dng" type="button" data-act="cabutSemua">Keluarkan semua perangkat</button></div></form></div></div>' +
    '<div class="card"><div class="card-h"><h2>Impor Data (migrasi aman)</h2></div><div class="card-b"><p class="small muted">Baca dari spreadsheet lama (hanya dibaca, tidak diubah). Aman diulang, tanpa duplikat. Gunakan akun Google yang sama.</p><label class="f">URL atau ID spreadsheet sumber</label><input class="in" id="impSrc" placeholder="https://docs.google.com/spreadsheets/d/…" value="' + esc(im.src || '') + '"><div class="sugg" style="margin-top:10px">' + ['Bawahan', 'Tugas', 'Dokumen', 'Anggaran', 'Kehadiran', 'Evaluasi'].map(e => '<label style="display:flex;gap:4px;align-items:center"><input type="checkbox" class="impS" value="' + e + '" checked> ' + e + '</label>').join('') + '</div><label class="small" style="display:flex;gap:6px;margin-top:10px"><input type="checkbox" id="impTimpa"> Timpa data yang sudah ada (ID sama)</label><div class="acts mt"><button class="btn" data-act="impPindai">Pindai (dry-run)</button><button class="btn pri" data-act="impJalankan">Jalankan impor</button></div>' + (im.hasil ? impTabel(im.hasil) : '') + '</div></div></div>';
};
function impTabel(h) {
  return '<div style="margin-top:12px"><div class="small bold">' + (h.dryRun ? 'Hasil pindai (belum ada yang ditulis)' : 'Impor selesai') + ' — ' + esc(h.sumber.nama) + '</div>' + tabel([{ h: 'Data' }, { h: 'Di sumber', r: 1 }, { h: 'Ditambah', r: 1 }, { h: 'Diperbarui', r: 1 }, { h: 'Dilewati', r: 1 }], Object.keys(h.laporan).map(k => ({ c: [k, h.laporan[k].sumber, h.laporan[k].ditambah, h.laporan[k].diperbarui, h.laporan[k].dilewati] }))) + (h.peringatan.length ? '<div class="warn-box">' + h.peringatan.map(esc).join('<br>') + '</div>' : '') + '</div>';
}


// ═══════════════════════════════════════════════════════════
// PANEL (MODAL / DRAWER) & FORM
// ═══════════════════════════════════════════════════════════
let panel = null;
function bukaPanel(o) {
  tutupPanel(true);
  const ov = document.createElement('div'); ov.className = 'overlay' + (o.drawer ? ' drawer' : '');
  ov.innerHTML = '<div class="panel' + (o.lg ? ' lg' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(o.judul) + '"><div class="panel-h"><div><h2>' + esc(o.judul) + '</h2>' + (o.sub ? '<p>' + esc(o.sub) + '</p>' : '') + '</div><button type="button" class="icon-btn" data-act="tutupPanel" aria-label="Tutup"><i class="bi bi-x-lg"></i></button></div>' +
    '<form id="frmPanel" style="display:contents" novalidate><div class="panel-b">' + o.body + '</div><div class="panel-f">' + (o.foot || '') + '<button type="button" class="btn" data-act="tutupPanel">' + (o.onSimpan ? 'Batal' : 'Tutup') + '</button>' + (o.onSimpan ? '<button type="submit" class="btn pri"><i class="bi bi-check2"></i> ' + (o.label || 'Simpan') + '</button>' : '') + '</div></form></div>';
  document.getElementById('overlays').appendChild(ov);
  panel = { ov, opener: document.activeElement, o };
  ov.addEventListener('mousedown', e => { if (e.target === ov) tutupPanel(); });
  ov.querySelector('form').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target; if (!f.checkValidity()) { f.reportValidity(); return; }
    if (o.onSimpan && o.onSimpan(Object.fromEntries(new FormData(f)), ov) !== false) tutupPanel();
  });
  if (o.hook) { ov.addEventListener('input', () => o.hook(ov)); ov.addEventListener('change', e => { if (e.target.tagName === 'SELECT') o.hook(ov); }); o.hook(ov); }
  if (o.onOpen) o.onOpen(ov);
  const first = ov.querySelector('input:not([type=hidden]):not([disabled]),select,textarea'); if (first && !o.noFocus) setTimeout(() => first.focus(), 60);
}
function tutupPanel(diam) {
  if (!panel) return; panel.ov.remove(); const op = panel.opener; panel = null;
  if (!diam && op && op.focus && document.contains(op)) try { op.focus(); } catch (e) { /* abaikan */ }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel) tutupPanel(); });
function konfirmasi(judul, teks, label, fn, bahaya) {
  bukaPanel({ judul, body: '<p>' + esc(teks) + '</p>', label, onSimpan: () => { fn(); }, noFocus: false });
  if (bahaya) { const b = panel.ov.querySelector('.btn.pri'); if (b) { b.classList.add('dng'); b.style.background = '#DC2626'; b.style.borderColor = '#DC2626'; b.style.color = '#fff'; } }
}
const F = {
  txt: (n, l, v, o) => { o = o || {}; return '<label class="f" for="f_' + n + '">' + esc(l) + (o.req ? ' <span class="req">*</span>' : '') + '</label><input class="in" id="f_' + n + '" name="' + n + '" type="' + (o.type || 'text') + '" value="' + esc(v) + '"' + (o.req ? ' required' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + (o.min !== undefined ? ' min="' + o.min + '"' : '') + (o.step ? ' step="' + o.step + '"' : '') + (o.dis ? ' disabled' : '') + '>' + (o.hint ? '<div class="hint">' + o.hint + '</div>' : ''); },
  area: (n, l, v, o) => { o = o || {}; return '<label class="f" for="f_' + n + '">' + esc(l) + (o.req ? ' <span class="req">*</span>' : '') + '</label><textarea class="in" id="f_' + n + '" name="' + n + '"' + (o.req ? ' required' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + (o.rows ? ' rows="' + o.rows + '"' : '') + '>' + esc(v) + '</textarea>' + (o.hint ? '<div class="hint">' + o.hint + '</div>' : ''); },
  sel: (n, l, html, o) => { o = o || {}; return '<label class="f" for="f_' + n + '">' + esc(l) + (o.req ? ' <span class="req">*</span>' : '') + '</label><select class="in" id="f_' + n + '" name="' + n + '"' + (o.req ? ' required' : '') + '>' + html + '</select>'; }
};
const hapusTombol = (ent, id) => id && ent !== 'Evaluasi' ? '<button type="button" class="btn dng" style="margin-right:auto" data-act="hapus" data-ent="' + ent + '" data-id="' + id + '"><i class="bi bi-trash"></i> Hapus permanen</button>' : '';
const ambil = (fd, keys) => { const o = {}; keys.forEach(k => { if (fd[k] !== undefined) o[k] = String(fd[k]).trim(); }); return o; };
const val = (ov, n) => { const e = ov.querySelector('[name="' + n + '"]'); return e ? e.value : ''; };

// ── Form Tugas / Catat Cepat ──
function bukaTugas(id, cepat, prefill) {
  const ada = id ? S.data.Tugas.find(x => x.ID === id) : null;
  const t = ada || Object.assign({ Status: 'Berjalan', AsalPerintah: cepat ? 'Rapat' : 'Lisan', TglDiberikan: hariIni(), SesuaiTugasPokok: 'Sesuai', JumlahDitagih: 0 }, prefill || {});
  const body = F.sel('ID_Bawahan', 'Pelaksana tugas (Bawahan)', optBw(t.ID_Bawahan, '— Pilih bawahan —'), { req: 1 }) + '<div id="infoTp"></div>' +
    F.area('Uraian', 'Uraian perintah', t.Uraian || '', { req: 1, ph: 'Tuliskan uraian tugas secara jelas dan terukur…' }) + '<div id="saran"></div><div id="tpWarn"></div>' +
    '<div class="row2">' + F.sel('AsalPerintah', 'Asal perintah', opt(ASAL, t.AsalPerintah)) + F.txt('Tenggat', 'Tenggat', t.Tenggat || '', { type: 'date', req: 1 }) + '</div>' +
    (cepat ? '<input type="hidden" name="SesuaiTugasPokok" value="' + esc(t.SesuaiTugasPokok) + '">' :
      '<div class="row2">' + F.txt('TglDiberikan', 'Tanggal diberikan', t.TglDiberikan || hariIni(), { type: 'date' }) + F.sel('Status', 'Status', opt(STATUS_TUGAS, t.Status)) + '</div>' +
      '<div class="row3">' + F.txt('JumlahDitagih', 'Jumlah ditagih', t.JumlahDitagih || 0, { type: 'number', min: 0 }) + F.txt('TglTagihTerakhir', 'Ditagih terakhir', t.TglTagihTerakhir || '', { type: 'date' }) + F.txt('TglSelesai', 'Tanggal selesai', t.TglSelesai || '', { type: 'date' }) + '</div>' +
      '<label class="f">Kesesuaian tugas pokok</label><div class="radio-cards"><label><input type="radio" name="SesuaiTugasPokok" value="Sesuai" ' + (t.SesuaiTugasPokok !== 'Di luar tugas pokok' ? 'checked' : '') + '><span>Sesuai</span></label><label><input type="radio" name="SesuaiTugasPokok" value="Di luar tugas pokok" ' + (t.SesuaiTugasPokok === 'Di luar tugas pokok' ? 'checked' : '') + '><span>Di luar tugas pokok</span></label></div>' +
      F.area('CatatanKendala', 'Catatan kendala', t.CatatanKendala || '', { ph: 'Catat hambatan atau tindak lanjut…' }) + F.txt('LinkBukti', 'Link bukti', t.LinkBukti || '', { type: 'url', ph: 'https://drive.google.com/…' }));
  bukaPanel({
    judul: cepat ? 'Catat Perintah Baru' : (ada ? 'Ubah Tugas' : 'Tambah Tugas'), sub: cepat ? 'Pencatatan instan disposisi dan instruksi (< 30 detik)' : 'Penugasan dan progres', drawer: !cepat, body, foot: hapusTombol('Tugas', ada && ada.ID),
    hook: ov => {
      const b = bw(val(ov, 'ID_Bawahan')), u = val(ov, 'Uraian'), tp = ov.querySelector('#infoTp'), sg = ov.querySelector('#saran'), wr = ov.querySelector('#tpWarn');
      tp.innerHTML = b ? '<div class="info-box"><b>Tugas pokok:</b> ' + (String(b.TugasPokok || '').trim() ? esc(b.TugasPokok) : '<i>belum diisi</i>') + '</div>' : '';
      const sar = sarankanBawahan(u); sg.innerHTML = sar.length ? '<div class="sugg">Disarankan: ' + sar.map(x => '<button type="button" data-act="pilihBw" data-id="' + x.b.ID + '">' + esc(x.b.NamaLengkap.split(',')[0]) + ' (' + x.pct + '% cocok)</button>').join('') + '</div>' : '';
      const k = b && u.trim() ? kesesuaian(b.ID, u) : null;
      wr.innerHTML = !k ? '' : !k.ada ? '<div class="info-box">Tugas pokok bawahan ini belum diisi, kesesuaian tidak dapat dinilai.</div>' : k.ket === 'Sesuai' ? '<div class="ok-box"><i class="bi bi-check-circle"></i> Sesuai dengan tugas pokok bawahan ini (' + k.pct + '% cocok).</div>' : '<div class="warn-box"><i class="bi bi-exclamation-triangle"></i> Di luar tugas pokok bawahan ini (informasional, tetap dapat disimpan).</div>';
      if (k && !ov.dataset.manual) { const r = ov.querySelectorAll('[name="SesuaiTugasPokok"]'); r.forEach(x => { if (x.type === 'hidden') x.value = k.ket; else x.checked = x.value === k.ket; }); }
    },
    onOpen: ov => ov.querySelectorAll('input[type=radio][name="SesuaiTugasPokok"]').forEach(r => r.addEventListener('click', () => { ov.dataset.manual = '1'; })),
    onSimpan: fd => {
      if (!fd.ID_Bawahan) { toast('Pilih bawahan terlebih dahulu', 'warn'); return false; }
      const rec = Object.assign({}, ada || {}, ambil(fd, ['ID_Bawahan', 'Uraian', 'AsalPerintah', 'Tenggat', 'TglDiberikan', 'Status', 'TglTagihTerakhir', 'TglSelesai', 'CatatanKendala', 'LinkBukti', 'SesuaiTugasPokok']));
      if (fd.JumlahDitagih !== undefined) rec.JumlahDitagih = Number(fd.JumlahDitagih) || 0;
      if (!rec.TglDiberikan) rec.TglDiberikan = hariIni();
      if (rec.Status === 'Selesai' && !rec.TglSelesai) rec.TglSelesai = hariIni();
      simpan('Tugas', rec); toast(cepat ? 'Perintah dicatat' : 'Tugas disimpan', 'ok');
      if (cepat && S.halaman !== 'tugas') navigateTo('tugas');
    }
  });
}

// ── Form Dokumen ──
function bukaDokumen(id) {
  const ada = id ? S.data.Dokumen.find(x => x.ID === id) : null;
  const d = ada || { Jenis: 'Nota dinas', Tahap: 'Draf di staf', SesuaiTugasPokok: 'Sesuai' };
  bukaPanel({
    judul: ada ? 'Ubah Dokumen Administrasi' : 'Registrasi Berkas Baru', sub: 'Pemantauan posisi naskah dinas', drawer: true, foot: hapusTombol('Dokumen', ada && ada.ID),
    body: F.area('NomorPerihal', 'Nomor / Perihal', d.NomorPerihal || '', { req: 1, rows: 2 }) + F.sel('Jenis', 'Jenis dokumen', opt(JENIS_DOK, d.Jenis)) +
      F.sel('ID_Pemroses', 'Pemroses', optBw(d.ID_Pemroses, '— Pilih pemroses —'), { req: 1 }) + '<div id="infoTp"></div><div id="saran"></div><div id="tpWarn"></div><input type="hidden" name="SesuaiTugasPokok" value="' + esc(d.SesuaiTugasPokok) + '">' +
      '<div class="row2">' + F.txt('Tenggat', 'Tenggat', d.Tenggat || '', { type: 'date' }) + F.sel('Tahap', 'Tahap dokumen', opt(TAHAP, d.Tahap)) + '</div>' +
      F.area('CatatanKoreksi', 'Catatan koreksi', d.CatatanKoreksi || '') + F.txt('LinkDokumen', 'Link dokumen', d.LinkDokumen || '', { type: 'url', ph: 'https://drive.google.com/…' }),
    hook: ov => {
      const b = bw(val(ov, 'ID_Pemroses')), u = val(ov, 'NomorPerihal');
      ov.querySelector('#infoTp').innerHTML = b ? '<div class="info-box"><b>Tugas pokok pemroses:</b> ' + (String(b.TugasPokok || '').trim() ? esc(b.TugasPokok) : '<i>belum diisi</i>') + '<br><span class="small">Beban aktif: ' + aktif(S.data.Dokumen).filter(x => x.ID_Pemroses === b.ID && x.Tahap !== 'Selesai').length + ' dokumen</span></div>' : '';
      const sar = sarankanBawahan(u); ov.querySelector('#saran').innerHTML = sar.length ? '<div class="sugg">Saran staf sesuai tugas pokok: ' + sar.map(x => '<button type="button" data-act="pilihBw" data-id="' + x.b.ID + '">' + esc(x.b.NamaLengkap.split(',')[0]) + ' (' + x.pct + '%)</button>').join('') + '</div>' : '';
      const k = b && u.trim() ? kesesuaian(b.ID, u) : null; const w = ov.querySelector('#tpWarn');
      w.innerHTML = !k || !k.ada ? '' : k.ket === 'Sesuai' ? '<div class="ok-box">Sesuai dengan tugas pokok pemroses (' + k.pct + '% cocok).</div>' : '<div class="warn-box">Di luar tugas pokok pemroses (informasional).</div>';
      if (k) ov.querySelector('[name="SesuaiTugasPokok"]').value = k.ket;
    },
    onSimpan: fd => {
      const rec = Object.assign({}, ada || {}, ambil(fd, ['NomorPerihal', 'Jenis', 'ID_Pemroses', 'SesuaiTugasPokok', 'Tenggat', 'Tahap', 'CatatanKoreksi', 'LinkDokumen']));
      if (!ada || ada.Tahap !== rec.Tahap || !rec.TglTahapTerakhir) rec.TglTahapTerakhir = hariIni();
      simpan('Dokumen', rec); toast('Dokumen disimpan', 'ok');
    }
  });
}

// ── Form Anggaran ──
function bukaAnggaran(id) {
  const ada = id ? S.data.Anggaran.find(x => x.ID === id) : null, a = ada || { TahunAnggaran: Number(S.f.ang.th) || tahunAng(), StatusSPJ: 'Lancar', Pagu: 0, Realisasi: 0 };
  bukaPanel({
    judul: ada ? 'Ubah Kegiatan' : 'Tambah Kegiatan', sub: 'Pagu, realisasi, dan status SPJ', drawer: true, foot: hapusTombol('Anggaran', ada && ada.ID),
    body: F.txt('TahunAnggaran', 'Tahun anggaran', a.TahunAnggaran, { type: 'number', req: 1, min: 2000 }) + F.txt('Program', 'Program', a.Program || '') + F.txt('Kegiatan', 'Kegiatan', a.Kegiatan || '', { req: 1 }) + F.txt('Subkegiatan', 'Subkegiatan', a.Subkegiatan || '') +
      '<div class="row2">' + F.txt('Pagu', 'Pagu (Rp)', a.Pagu, { type: 'number', min: 0, step: 1, req: 1 }) + F.txt('Realisasi', 'Realisasi (Rp)', a.Realisasi, { type: 'number', min: 0, step: 1 }) + '</div><div id="angInfo" class="hint"></div>' +
      F.sel('StatusSPJ', 'Status SPJ / pencairan', opt(SPJ, a.StatusSPJ)) + F.area('CatatanKendala', 'Catatan kendala pencairan', a.CatatanKendala || '') + F.txt('LinkBukti', 'Link bukti pendukung', a.LinkBukti || '', { type: 'url' }),
    hook: ov => { const p = Number(val(ov, 'Pagu')) || 0, r = Number(val(ov, 'Realisasi')) || 0; ov.querySelector('#angInfo').innerHTML = 'Sisa: <b>' + fmtRp(p - r) + '</b> · Serapan ' + fmtPct(p > 0 ? r / p * 100 : 0) + (r > p ? ' <span class="err">Realisasi melebihi pagu</span>' : ''); },
    onSimpan: fd => { const rec = Object.assign({}, ada || {}, ambil(fd, ['Program', 'Kegiatan', 'Subkegiatan', 'StatusSPJ', 'CatatanKendala', 'LinkBukti'])); ['TahunAnggaran', 'Pagu', 'Realisasi'].forEach(k => { rec[k] = Number(fd[k]) || 0; }); simpan('Anggaran', rec); toast('Kegiatan disimpan', 'ok'); }
  });
}

// ── Form Bawahan (dengan input kata kunci berbentuk tag) ──
function bukaBawahan(id) {
  const ada = id ? S.data.Bawahan.find(x => x.ID === id) : null, b = ada || { Status: 'Aktif' };
  const tags = String(b.KataKunciTugas || '').split(/[,\n;]/).map(s => s.trim()).filter(Boolean);
  bukaPanel({
    judul: ada ? 'Ubah Data Bawahan' : 'Tambah Bawahan', sub: 'Tugas pokok dipakai untuk mencocokkan disposisi dan perintah', drawer: true, foot: hapusTombol('Bawahan', ada && ada.ID),
    body: F.txt('NamaLengkap', 'Nama lengkap (dengan gelar)', b.NamaLengkap || '', { req: 1 }) + F.txt('NIP', 'NIP', b.NIP || '', { ph: '18 digit', hint: 'Disimpan sebagai teks agar angka nol tidak hilang.' }) + F.txt('Jabatan', 'Jabatan', b.Jabatan || '', { req: 1, ph: 'mis. Analis Kebijakan Ahli Muda' }) +
      F.area('TugasPokok', 'Tugas pokok jabatan', b.TugasPokok || '', { rows: 5, hint: 'Satu butir per baris.' }) +
      '<label class="f">Kata kunci tugas</label><div class="tags" id="tags"></div><input type="hidden" name="KataKunciTugas" value=""><div class="hint">Ketik kata kunci lalu tekan Enter. Dipakai untuk saran penugasan otomatis.</div>' +
      '<label class="f">Status</label><div class="seg" id="segSt"><button type="button" data-st="Aktif">Aktif</button><button type="button" data-st="Nonaktif">Nonaktif</button></div><input type="hidden" name="Status" value="' + esc(b.Status) + '">',
    onOpen: ov => {
      let t = tags.slice();
      const box = ov.querySelector('#tags'), hid = ov.querySelector('[name="KataKunciTugas"]');
      const draw = () => { box.innerHTML = t.map((x, i) => '<span class="t">' + esc(x) + '<button type="button" data-rm="' + i + '" aria-label="Hapus ' + esc(x) + '">×</button></span>').join('') + '<input id="tagIn" placeholder="Ketik + Enter…" aria-label="Tambah kata kunci">'; hid.value = t.join(', '); };
      const tambah = v => { v = v.trim().replace(/,$/, ''); if (v && t.indexOf(v) < 0) { t.push(v); draw(); box.querySelector('#tagIn').focus(); } };
      box.addEventListener('keydown', e => { if (e.target.id === 'tagIn') { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); tambah(e.target.value); } else if (e.key === 'Backspace' && !e.target.value && t.length) { t.pop(); draw(); box.querySelector('#tagIn').focus(); } } });
      box.addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (r) { t.splice(Number(r.dataset.rm), 1); draw(); } });
      box.addEventListener('focusout', e => { if (e.target.id === 'tagIn' && e.target.value.trim()) tambah(e.target.value); });
      draw();
      const st = ov.querySelector('[name="Status"]'), segs = ov.querySelectorAll('#segSt button'), upd = () => segs.forEach(s => s.classList.toggle('on', s.dataset.st === st.value));
      segs.forEach(s => s.addEventListener('click', () => { st.value = s.dataset.st; upd(); })); upd();
    },
    onSimpan: (fd, ov) => { const inp = ov.querySelector('#tagIn'); let kk = fd.KataKunciTugas; if (inp && inp.value.trim()) kk = (kk ? kk + ', ' : '') + inp.value.trim(); const rec = Object.assign({}, ada || {}, ambil(fd, ['NamaLengkap', 'NIP', 'Jabatan', 'Status']), { TugasPokok: String(fd.TugasPokok || '').split('\n').map(s => s.trim()).filter(Boolean).join('\n'), KataKunciTugas: kk || '' }); simpan('Bawahan', rec); toast('Data bawahan disimpan', 'ok'); }
  });
}

// ── Form Kehadiran ──
function bukaHadir(id) {
  const ada = id ? S.data.Kehadiran.find(x => x.ID === id) : null, f = S.f.hadir, kat = kategoriKehadiran();
  const h = ada || { ID_Bawahan: f.bw, Kategori: kat[0].nama, TglMulai: f.ym === hariIni().slice(0, 7) ? hariIni() : f.ym + '-01', TglSelesai: '' };
  bukaPanel({
    judul: ada ? 'Ubah Kejadian Presensi' : 'Tambah Kejadian Presensi', sub: 'Rekap ketidakhadiran & penugasan luar', drawer: false, foot: hapusTombol('Kehadiran', ada && ada.ID),
    body: F.sel('ID_Bawahan', 'Pegawai (Bawahan)', optBw(h.ID_Bawahan, '— Pilih —'), { req: 1 }) + F.sel('Kategori', 'Kategori', opt(kat.map(k => k.nama), h.Kategori)) +
      '<div class="row2">' + F.txt('TglMulai', 'Dari tanggal', h.TglMulai, { type: 'date', req: 1 }) + F.txt('TglSelesai', 'Sampai tanggal', h.TglSelesai || h.TglMulai, { type: 'date' }) + '</div><div id="durasi" class="info-box"></div>' + F.area('Keterangan', 'Keterangan', h.Keterangan || '', { ph: 'Alasan atau nomor surat tugas…' }),
    hook: ov => {
      const k = kat.find(c => c.nama === val(ov, 'Kategori')) || kat[0], a = val(ov, 'TglMulai'), se = ov.querySelector('[name="TglSelesai"]');
      if (k.mode === 'kejadian') { se.value = a; se.disabled = true; } else { se.disabled = false; if (se.value < a) se.value = a; }
      const b = se.value || a;
      ov.querySelector('#durasi').innerHTML = !a ? '' : k.mode === 'kejadian' ? 'Dihitung <b>1 kejadian</b> (bobot ' + (k.bobot == null ? 0 : k.bobot) + ' hari).' : 'Durasi: <b>' + hariKerjaRentang(a, b) + ' hari kerja</b> · Sabtu–Minggu tidak dihitung' + (k.mode === 'kecualikan' ? ' · tidak mengurangi persentase kehadiran' : '') + '.';
    },
    onSimpan: fd => {
      const k = kat.find(c => c.nama === fd.Kategori) || kat[0], mulai = fd.TglMulai, selesai = k.mode === 'kejadian' ? mulai : (fd.TglSelesai || mulai);
      if (selesai < mulai) { toast('Tanggal sampai tidak boleh sebelum tanggal mulai', 'warn'); return false; }
      simpan('Kehadiran', Object.assign({}, ada || {}, { ID_Bawahan: fd.ID_Bawahan, Kategori: k.nama, TglMulai: mulai, TglSelesai: selesai, JumlahHari: k.mode === 'kejadian' ? 1 : hariKerjaRentang(mulai, selesai), Keterangan: String(fd.Keterangan || '').trim() }));
      if (fd.ID_Bawahan) S.f.hadir.bw = fd.ID_Bawahan; toast('Kejadian disimpan', 'ok');
    }
  });
}

// ── Pratinjau tautan (modal, bukan tab baru untuk file Drive) ──
function pratinjau(url) {
  const m = String(url).match(/\/file\/d\/([\w-]+)/) || String(url).match(/[?&]id=([\w-]+)/);
  const aman = /^https?:\/\//i.test(url) ? url : '#';
  bukaPanel({ judul: 'Pratinjau Dokumen', lg: true, body: m ? '<iframe src="https://drive.google.com/file/d/' + esc(m[1]) + '/preview" style="width:100%;height:65vh;border:0" title="Pratinjau"></iframe>' : '<p>Tautan ini tidak dapat ditampilkan di dalam aplikasi.</p>', foot: '<a class="btn pri" href="' + esc(aman) + '" target="_blank" rel="noopener noreferrer" style="margin-right:auto"><i class="bi bi-box-arrow-up-right"></i> Buka tautan</a>' });
}
const linkBtn = u => u ? '<button class="btn sm ghost" data-act="pratinjau" data-url="' + esc(u) + '" aria-label="Lihat lampiran"><i class="bi bi-paperclip"></i></button>' : '';

// ── Impor CSV bawahan ──
function parseCSV(t) {
  t = String(t).replace(/^\uFEFF/, ''); const l0 = t.split('\n')[0] || '', sep = (l0.match(/;/g) || []).length > (l0.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { r.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; r.push(c); c = ''; if (r.some(x => x !== '')) rows.push(r); r = []; } else c += ch; }
  r.push(c); if (r.some(x => x !== '')) rows.push(r); return rows;
}
function bukaImporBw() {
  const tmpl = 'NamaLengkap,NIP,Jabatan,TugasPokok,KataKunciTugas\n"Contoh Nama, S.E.",198405122010012014,Analis Kebijakan Ahli Muda,"Menyusun telaahan staf | Memverifikasi berkas","anggaran, telaahan"\n';
  bukaPanel({ judul: 'Impor Bawahan dari CSV', sub: 'Kolom: NamaLengkap, NIP, Jabatan, TugasPokok (pisahkan butir dengan |), KataKunciTugas', lg: true, label: 'Impor',
    body: '<label class="f">Pilih berkas CSV</label><input class="in" type="file" id="csvFile" accept=".csv,text/csv"><label class="f">…atau tempel isi CSV</label><textarea class="in" id="csvTxt" rows="6" placeholder="NamaLengkap,NIP,Jabatan,TugasPokok,KataKunciTugas"></textarea><div class="acts mt"><a class="btn sm" id="csvTpl" download="template-bawahan.csv" href="data:text/csv;charset=utf-8,' + encodeURIComponent(tmpl) + '"><i class="bi bi-download"></i> Unduh template</a></div><div id="csvInfo" class="hint"></div>',
    onOpen: ov => ov.querySelector('#csvFile').addEventListener('change', e => { const f = e.target.files[0]; if (f) { const r = new FileReader(); r.onload = () => { ov.querySelector('#csvTxt').value = r.result; }; r.readAsText(f); } }),
    onSimpan: (fd, ov) => {
      const rows = parseCSV(ov.querySelector('#csvTxt').value); if (rows.length < 2) { toast('CSV kosong atau tanpa baris data', 'warn'); return false; }
      const h = rows[0].map(s => s.trim()), ix = k => h.indexOf(k); if (ix('NamaLengkap') < 0 || ix('Jabatan') < 0) { toast('Header wajib: NamaLengkap dan Jabatan', 'bad'); return false; }
      const nipAda = new Set(S.data.Bawahan.map(b => String(b.NIP || '')).filter(Boolean)); let n = 0, lewat = 0;
      rows.slice(1).forEach(r => { const g = k => ix(k) < 0 ? '' : String(r[ix(k)] || '').trim(), nip = g('NIP'); if (!g('NamaLengkap') || !g('Jabatan') || (nip && nipAda.has(nip))) { lewat++; return; } if (nip) nipAda.add(nip);
        simpan('Bawahan', { NamaLengkap: g('NamaLengkap'), NIP: nip, Jabatan: g('Jabatan'), TugasPokok: g('TugasPokok').split('|').map(s => s.trim()).filter(Boolean).join('\n'), KataKunciTugas: g('KataKunciTugas'), Status: 'Aktif' }); n++; });
      toast(n + ' bawahan diimpor' + (lewat ? ', ' + lewat + ' dilewati (kosong/duplikat NIP)' : ''), n ? 'ok' : 'warn');
    } });
}

// ═══════════════════════════════════════════════════════════
// AKSI (delegasi klik) & PENANGAN INPUT
// ═══════════════════════════════════════════════════════════
const NAMA_ENT = { Tugas: 'tugas', Dokumen: 'dokumen', Anggaran: 'kegiatan anggaran', Bawahan: 'bawahan', Kehadiran: 'kejadian presensi', Evaluasi: 'evaluasi' };
function bukaForm(ent, id) { ({ Tugas: () => bukaTugas(id), Dokumen: () => bukaDokumen(id), Anggaran: () => bukaAnggaran(id), Bawahan: () => bukaBawahan(id), Kehadiran: () => bukaHadir(id) })[ent](); }
function tagih(id) {
  const t = S.data.Tugas.find(x => x.ID === id); if (!t || t.Status === 'Selesai') return;
  simpan('Tugas', Object.assign({}, t, { JumlahDitagih: (Number(t.JumlahDitagih) || 0) + 1, TglTagihTerakhir: hariIni(), Status: t.Status === 'Macet' ? 'Macet' : 'Ditagih' }));
  toast('Penagihan ke-' + ((Number(t.JumlahDitagih) || 0) + 1) + ' dicatat untuk ' + namaBw(t.ID_Bawahan).split(',')[0], 'ok');
}
function bukaRapor(id) { S.f.rapor.detail = id; S.draft.rapor = null; rerender(); window.scrollTo(0, 0); }
async function simpanRapor() {
  const f = S.f.rapor, b = bw(f.detail), ym = f.th + '-' + pad(f.v), per = periodeBulan(ym), d = S.draft.rapor; if (!b || !d) return;
  const hk = hitungHasilKerja(b.ID, per), kh = hitungKehadiran(b.ID, per), sH = levelEks(hk.pct), sP = levelEks(kh.pct);
  const beda = (sH && d.PenilaianHasilKerja && d.PenilaianHasilKerja !== sH) || (sP && d.PenilaianPerilaku && d.PenilaianPerilaku !== sP);
  if (beda && !String(d.AlasanPerubahan).trim()) { toast('Alasan perubahan wajib diisi bila penilaian berbeda dari saran sistem', 'warn', 5000); return; }
  if (d.LinkBuktiHasilKerja && !/^https?:\/\//i.test(d.LinkBuktiHasilKerja)) { toast('Link bukti harus diawali http:// atau https://', 'warn'); return; }
  const ev = evaluasiBulan(b.ID, ym);
  simpan('Evaluasi', Object.assign({}, ev || {}, { ID: ev ? ev.ID : 'ev-' + uuid(), ID_Bawahan: b.ID, Periode: ym, PersentaseCapaian: hk.pct == null ? '' : Math.round(hk.pct * 10) / 10, PersentaseKehadiran: kh.pct == null ? '' : Math.round(kh.pct * 10) / 10, SaranHasilKerja: sH || '', SaranPerilaku: sP || '' }, ambil(d, ['LinkBuktiHasilKerja', 'CapaianEKinerja', 'KesesuaianDenganEKinerja', 'PenilaianHasilKerja', 'PenilaianPerilaku', 'AlasanPerubahan', 'CatatanKualitatif', 'CatatanPembinaan'])));
  toast('Penilaian tersimpan', 'ok');
}
const ACT = {
  lihatSandi() { const i = $('#inPass'); i.type = i.type === 'password' ? 'text' : 'password'; },
  menu() { if (window.innerWidth <= 900) { document.body.classList.toggle('menu-open'); $('#scrim').hidden = !document.body.classList.contains('menu-open'); } else document.body.classList.toggle('collapsed'); },
  tutupMenu() { document.body.classList.remove('menu-open'); $('#scrim').hidden = true; },
  tema() { applyTema(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); },
  setTema(el) { applyTema(el.dataset.t); },
  async pasang() { const p = window._pwaPrompt; if (!p) { toast('Gunakan menu browser: Tambahkan ke layar utama', 'info', 5000); return; } p.prompt(); try { await p.userChoice; } catch (e) { /* abaikan */ } window._pwaPrompt = null; $('#btnPasang').hidden = true; },
  keluar() { keluar(); },
  catatCepat() { bukaTugas(null, true); },
  tambah(el) { bukaForm(el.dataset.ent); }, edit(el) { bukaForm(el.dataset.ent, el.dataset.id); },
  arsip(el) {
    const { ent, id } = el.dataset, r = S.data[ent].find(x => x.ID === id); if (!r) return;
    if (r.Diarsipkan) { arsipkan(ent, id, false); toast('Data dipulihkan', 'ok'); return; }
    konfirmasi('Arsipkan data?', 'Data tidak dihapus dan rekam jejak tetap tersimpan. Anda dapat memulihkannya lewat “Tampilkan arsip”.', 'Arsipkan', () => { arsipkan(ent, id, true); toast('Diarsipkan', 'ok'); });
  },
  hapus(el) { const { ent, id } = el.dataset; konfirmasi('Hapus permanen?', 'Gunakan hanya untuk salah input atau data uji coba. Data ' + NAMA_ENT[ent] + ' ini tidak dapat dikembalikan.', 'Hapus', () => { hapusPermanen(ent, id); toast('Dihapus permanen', 'ok'); }, true); },
  tagih(el) { tagih(el.dataset.id); },
  sinkron() { toast('Menyinkronkan…', 'info', 1200); refresh(false); },
  hal(el) { S.hal[el.dataset.p] = Number(el.dataset.n); rerender(); },
  toggleArsip(el) { S.arsip = el.checked; rerender(); },
  tabDok(el) { S.f.dok.tab = el.dataset.t; S.hal.dok = 1; rerender(); },
  raporMode(el) { const f = S.f.rapor, m = el.dataset.m; if (f.mode === 'bulan' && m === 'triwulan') f.v = Math.ceil(f.v / 3); else if (f.mode === 'triwulan' && m === 'bulan') f.v = (f.v - 1) * 3 + 1; f.mode = m; f.detail = ''; rerender(); },
  bukaRapor(el) { bukaRapor(el.dataset.id); }, tutupRapor() { S.f.rapor.detail = ''; rerender(); },
  keHadiran(el, e) { e.preventDefault(); const f = S.f.rapor; S.f.hadir.bw = el.dataset.id || S.f.hadir.bw; S.f.hadir.ym = f.th + '-' + pad(f.mode === 'bulan' ? f.v : 1); navigateTo('hadir'); },
  simpanRapor() { simpanRapor(); },
  resetSaran() { const f = S.f.rapor, per = periodeBulan(f.th + '-' + pad(f.v)), b = bw(f.detail); if (!b) return; S.draft.rapor.PenilaianHasilKerja = levelEks(hitungHasilKerja(b.ID, per).pct) || ''; S.draft.rapor.PenilaianPerilaku = levelEks(hitungKehadiran(b.ID, per).pct) || ''; S.draft.rapor.AlasanPerubahan = ''; rerender(); },
  tambahHadir() { if (!S.f.hadir.bw) { toast('Tambahkan bawahan terlebih dahulu', 'warn'); return; } bukaHadir(); },
  pilihBw(el) { const s = panel && panel.ov.querySelector('[name="ID_Bawahan"],[name="ID_Pemroses"]'); if (s) { s.value = el.dataset.id; s.dispatchEvent(new Event('change', { bubbles: true })); } },
  tutupPanel() { tutupPanel(); }, pratinjau(el) { pratinjau(el.dataset.url); },
  imporBw() { bukaImporBw(); },
  lapor(el) {
    const j = el.dataset.j, L = lapBuat(j); S.lapAktif = L;
    bukaPanel({ judul: 'Pratinjau — ' + L.judul, lg: true, noFocus: true, body: '<div id="lapMsg"></div><div style="overflow:auto;border:1px solid var(--border);border-radius:8px">' + L.html + '</div>', foot: '<button type="button" class="btn" data-act="cetakLap"><i class="bi bi-printer"></i> Cetak / Simpan PDF</button><button type="button" class="btn pri" data-act="lapDrive"><i class="bi bi-cloud-arrow-up"></i> Simpan PDF ke Drive</button>' });
  },
  cetakLap() { if (!S.lapAktif) return; $('#printArea').innerHTML = S.lapAktif.html; document.body.classList.add('printing'); setTimeout(() => window.print(), 60); setTimeout(() => document.body.classList.remove('printing'), 60000); },
  async lapDrive(el) {
    if (!S.lapAktif) return; el.disabled = true; const msg = $('#lapMsg'); if (msg) msg.innerHTML = '<div class="info-box">Membuat PDF…</div>';
    try { const r = await panggil('exportPdf', { judul: S.lapAktif.judul, html: S.lapAktif.html }); if (r.sesi) return sesiBerakhir(); if (!r.success) throw new Error(r.message);
      if (msg) msg.innerHTML = '<div class="ok-box">PDF tersimpan: <b>' + esc(r.data.nama) + '</b> · <a href="' + esc(r.data.url) + '" target="_blank" rel="noopener noreferrer">Buka di Drive</a></div>'; toast('PDF disimpan di Drive', 'ok');
    } catch (e) { if (msg) msg.innerHTML = '<div class="warn-box">Gagal: ' + esc(e.message) + '. Gunakan “Cetak / Simpan PDF”.</div>'; } finally { el.disabled = false; }
  },
  katTambah() { const a = kategoriKehadiran().slice(); a.push({ nama: 'Kategori baru', mode: 'kurang' }); setSetting('KategoriKehadiran', JSON.stringify(a)); },
  katHapus(el) { const a = kategoriKehadiran().slice(); if (a.length <= 1) { toast('Minimal satu kategori', 'warn'); return; } const k = a[Number(el.dataset.i)]; konfirmasi('Hapus kategori “' + k.nama + '”?', 'Catatan lama dengan kategori ini tidak akan dihitung lagi pada persentase kehadiran.', 'Hapus', () => { a.splice(Number(el.dataset.i), 1); setSetting('KategoriKehadiran', JSON.stringify(a)); }, true); },
  cabutSemua() { konfirmasi('Keluarkan semua perangkat?', 'Semua sesi, termasuk perangkat ini, akan berakhir dan perlu masuk ulang.', 'Keluarkan', async () => { try { await panggil('cabutSemua'); } catch (e) { /* tetap keluar */ } keluar('Semua perangkat telah dikeluarkan.'); }, true); },
  impPindai() { jalankanImpor(true); }, impJalankan() { konfirmasi('Jalankan impor?', 'Data dari spreadsheet sumber akan ditambahkan ke aplikasi ini (aman diulang, tanpa duplikat).', 'Jalankan', () => jalankanImpor(false)); }
};
async function jalankanImpor(dry) {
  const src = ($('#impSrc') || {}).value || '', sheets = $$('.impS').filter(x => x.checked).map(x => x.value);
  if (!src.trim()) { toast('Tempel URL atau ID spreadsheet sumber', 'warn'); return; } if (!sheets.length) { toast('Pilih minimal satu sheet', 'warn'); return; }
  if (Q.length) await flush();
  try {
    toast(dry ? 'Memindai sumber…' : 'Mengimpor…', 'info', 2000);
    const r = await panggil('import', { source: src, sheets, dryRun: dry, timpa: !!($('#impTimpa') || {}).checked });
    if (r.sesi) return sesiBerakhir(); if (!r.success) throw new Error(r.message);
    S.imp = { src, hasil: r.data }; rerender(); toast(dry ? 'Pindai selesai' : 'Impor selesai', 'ok'); if (!dry) refresh(true);
  } catch (e) { toast(e.message, 'bad', 6000); }
}

document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) { if (go.dataset.tg) S.f.tugas.tg = go.dataset.tg; navigateTo(go.dataset.go); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const fn = ACT[a.dataset.act]; if (fn) { if (a.tagName === 'A') e.preventDefault(); fn(a, e); }
});
function setFilter(path, v) {
  const p = path.split('.'), g = S.f[p[0]]; g[p[1]] = (path === 'rapor.th' || path === 'rapor.v') ? Number(v) : v;
  S.hal[p[0]] = 1; if (p[0] === 'rapor') S.draft.rapor = null;
}
const rerenderDeb = debounce(() => rerender(), 140);
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.f !== undefined && t.hasAttribute('data-q')) { setFilter(t.dataset.f, t.value); rerenderDeb(); }
  else if (t.dataset.d !== undefined) { const p = t.dataset.d.split('.'); if (S.draft[p[0]]) S.draft[p[0]][p[1]] = t.value; }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.f !== undefined && !t.hasAttribute('data-q')) { setFilter(t.dataset.f, t.value); rerender(); }
  else if (t.dataset.d !== undefined) { const p = t.dataset.d.split('.'); if (S.draft[p[0]]) S.draft[p[0]][p[1]] = t.value; if (t.tagName === 'SELECT') rerender(); }
  else if (t.dataset.set !== undefined) {
    const k = t.dataset.set, v = t.value.trim(); if (v !== '' && t.validity && !t.validity.valid) { toast('Nilai tidak valid', 'warn'); rerender(); return; }
    if (k === 'ambangSesuai' || k === 'ambangAtas') { const s = k === 'ambangSesuai' ? Number(v) : setNum('ambangSesuai', 80), a = k === 'ambangAtas' ? Number(v) : setNum('ambangAtas', 95); if (s >= a) { toast('Batas “Sesuai” harus lebih kecil dari batas “Di atas”', 'warn', 4500); rerender(); return; } }
    setSetting(k, v); toast('Pengaturan disimpan', 'ok', 1500);
  } else if (t.dataset.kat !== undefined) {
    const a = kategoriKehadiran().map(x => Object.assign({}, x)), k = a[Number(t.dataset.kat)], f = t.dataset.k; if (!k) return;
    if (f === 'bobot') { k.bobot = t.value === '' ? 0 : Number(t.value); } else if (f === 'nama') { const n = t.value.trim(); if (!n) { rerender(); return; } if (a.some((x, i) => i !== Number(t.dataset.kat) && x.nama.toLowerCase() === n.toLowerCase())) { toast('Nama kategori sudah ada', 'warn'); rerender(); return; } k.nama = n; } else { k.mode = t.value; if (k.mode === 'kejadian' && k.bobot == null) k.bobot = 0.5; }
    setSetting('KategoriKehadiran', JSON.stringify(a));
  }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'frmSandi') return; e.preventDefault();
  const lama = $('#spLama').value, baru = $('#spBaru').value, ulang = $('#spUlang').value;
  if (baru !== ulang) { toast('Ulangi kata sandi tidak sama', 'warn'); return; }
  try { const r = await panggil('gantiSandi', { lama, baru }); if (r.sesi) return sesiBerakhir(); if (!r.success) throw new Error(r.message); Sesi.simpan(r.data.token); S.wajibGanti = false; renderBanner(); e.target.reset(); toast('Kata sandi diganti. Perangkat lain dikeluarkan.', 'ok', 5000); } catch (err) { toast(err.message, 'bad', 5000); }
});

// ═══════════════════════════════════════════════════════════
// ROUTER SPA, NAVIGASI, TEMA, INISIALISASI
// ═══════════════════════════════════════════════════════════
const NAV = [['radar', 'Radar Hari Ini', 'bi-bullseye'], ['tugas', 'Tugas Bawahan', 'bi-clipboard-check'], ['dok', 'Kendali Administrasi', 'bi-file-earmark-text'], ['ang', 'Kartu Anggaran', 'bi-wallet2'], ['rapor', 'Rapor Staf', 'bi-clipboard-data'], ['bw', 'Daftar Bawahan', 'bi-people'], ['lap', 'Laporan', 'bi-file-earmark-pdf'], ['set', 'Pengaturan', 'bi-gear']];
const BNAV = [['radar', 'Radar', 'bi-bullseye'], ['tugas', 'Tugas', 'bi-clipboard-check'], ['dok', 'Berkas', 'bi-file-earmark-text'], ['ang', 'Anggaran', 'bi-wallet2']];
function updNav() {
  const hr = hariIni(), telat = aktif(S.data.Tugas).filter(t => t.Status !== 'Selesai' && t.Tenggat < hr).length, tahan = aktif(S.data.Dokumen).filter(d => dokInfo(d).tertahan).length;
  const cur = S.halaman === 'hadir' ? 'rapor' : S.halaman;
  $('#nav').innerHTML = NAV.map(n => '<li><button data-go="' + n[0] + '" class="' + (cur === n[0] ? 'on' : '') + '" ' + (cur === n[0] ? 'aria-current="page"' : '') + '><i class="bi ' + n[2] + '"></i><span class="lbl">' + n[1] + '</span>' + (n[0] === 'tugas' && telat ? '<span class="badge">' + telat + ' terlambat</span>' : '') + (n[0] === 'dok' && tahan ? '<span class="badge w">' + tahan + ' tertahan</span>' : '') + '</button></li>').join('');
  $('#bnav').innerHTML = BNAV.map(n => '<button data-go="' + n[0] + '" class="' + (cur === n[0] ? 'on' : '') + '"><i class="bi ' + n[2] + '"></i>' + n[1] + '</button>').join('') + '<button data-act="menu" aria-label="Menu lainnya"><i class="bi bi-three-dots"></i>Lainnya</button>';
}
// Jangan mengganti DOM saat pointer sedang ditekan (blur→change bisa mengganti tombol yang sedang diketuk → klik hilang)
let pointerDown = false, tundaRender = false;
document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => { pointerDown = false; if (tundaRender) { tundaRender = false; setTimeout(() => rerender(), 0); } }, true));
function rerender(bg) {
  if (pointerDown) { tundaRender = true; return; }
  const el = $('#page'); if (!el || $('#vApp').hidden || !PAGES[S.halaman]) return;
  const a = document.activeElement;
  if (bg && a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('.nobg')) return;
  const attr = a && el.contains(a) ? ['data-f', 'data-d', 'data-set'].find(k => a.hasAttribute(k)) : null, key = attr ? a.getAttribute(attr) : null, pos = attr ? a.selectionStart : null, sc = window.scrollY;
  Object.keys(CH).forEach(k => { try { CH[k].destroy(); } catch (e) { /* abaikan */ } delete CH[k]; });
  afterRender.length = 0;
  try { el.innerHTML = PAGES[S.halaman](); } catch (err) { console.error(err); el.innerHTML = kosong('bi-bug', 'Terjadi kesalahan tampilan', err.message); }
  afterRender.forEach(fn => { try { fn(); } catch (err) { console.error(err); } });
  if (key) { const n = $('[' + attr + '="' + key.replace(/"/g, '\\"') + '"]', el); if (n) { n.focus(); try { if (pos != null) n.setSelectionRange(pos, pos); } catch (e) { /* tipe tanpa seleksi */ } } }
  window.scrollTo(0, sc); updNav();
}
function navigateTo(n) { if (!PAGES[n]) return; S.halaman = n; ACT.tutupMenu(); if (n !== 'rapor') S.f.rapor.detail = ''; rerender(); window.scrollTo(0, 0); }
function renderBanner() { $('#banner').innerHTML = S.wajibGanti ? '<div class="banner"><i class="bi bi-shield-exclamation"></i><span>Anda masih memakai kata sandi awal. Ganti sekarang agar aman.</span><button class="btn sm" data-go="set">Ganti kata sandi</button></div>' : ''; }
function applyTema(t) {
  document.documentElement.dataset.theme = t; lsSet('rk_tema', t);
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0B1120' : '#1F2D5A';
  const ic = $('[data-act="tema"] i'); if (ic) ic.className = 'bi ' + (t === 'dark' ? 'bi-sun' : 'bi-moon-stars');
  if (!$('#vApp').hidden) rerender();
}
function mulaiApp() {
  $('#splash').hidden = true; $('#vLogin').hidden = true; $('#vApp').hidden = false;
  (() => { const d = new Date(), h = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][d.getDay()]; $('#tbDate').innerHTML = '<span class="d-lg">' + h + ', ' + d.getDate() + ' ' + BLN[d.getMonth()] + ' ' + d.getFullYear() + '</span><span class="d-sm">' + h.slice(0, 3) + ', ' + d.getDate() + ' ' + BLN3[d.getMonth()] + '</span>'; })();
  terakhirAktif = Date.now(); navigateTo(S.wajibGanti ? 'set' : S.halaman); renderBanner(); updSync();
  refresh(true); if (Q.length) jadwalFlush(500);
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); window._pwaPrompt = e; const b = $('#btnPasang'); if (b) b.hidden = false; });
$('#frmLogin').addEventListener('submit', async e => {
  e.preventDefault(); const btn = $('#btnLogin'), err = $('#loginErr'); btn.disabled = true; btn.textContent = 'Memeriksa…'; err.hidden = true;
  try {
    const r = await panggil('login', { password: $('#inPass').value });
    if (!r.success) { err.textContent = r.message || 'Gagal masuk'; err.hidden = false; $('#inPass').select(); return; }
    Sesi.simpan(r.data.token); S.wajibGanti = !!r.data.wajibGanti; muatLokal(); mulaiApp();
  } catch (x) { err.textContent = 'Tidak dapat terhubung: ' + x.message; err.hidden = false; }
  finally { btn.disabled = false; btn.textContent = 'Masuk'; $('#inPass').value = ''; }
});
(function init() {
  applyTema(lsGet('rk_tema', 'light'));
  if (!GAS_MODE && 'serviceWorker' in navigator && /^https:|^http:\/\/localhost/.test(location.href)) navigator.serviceWorker.register('./sw.js').catch(() => { /* PWA opsional */ });
  if (Sesi.valid()) { muatLokal(); mulaiApp(); } else tampilLogin('');
})();
