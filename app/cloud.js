/* ================= Vitrin hesabı: bulut eşitleme (Supabase) =================
 * Aynı Vitrin hesabıyla giriş yapılan bütün cihazlarda Listem, izlediklerim, izledim işaretleri,
 * kaldığın yerler ve eklentiler eşleşir. Birleştirme extras.js'deki senkron klasörüyle aynı
 * (syncPayload / mergeSync): ekleyerek birleştirir.
 * Veri: tablo vitrin_sync (user_id, data jsonb), satır düzeyinde güvenlik: herkes yalnızca kendi satırını görür.
 * Anahtar herkese açık "publishable/anon" anahtardır; yetki kullanıcının oturum jetonundan gelir.
 */
const CLOUD = { url: 'https://dewtevknpbyzucihvoxw.supabase.co', key: 'sb_publishable_dbWQMpoavxtpENO5g7RXog_bdfiKC0G' };
const cloudOn = () => !/^__/.test(CLOUD.url);
const cloudGet = () => store.get('cloud', null);
const cloudSet = v => store.set('cloud', v);
// anahtar sırasından bağımsız karşılaştırma (veritabanı jsonb anahtarları yeniden sıralar)
const canon = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, x) => (a[x] = v[x], a), {}) : v);
let _cloudLast = '', _cloudT = 0, _cloudBusy = false, _cloudSoonT = 0, _cloudUID = '';

async function cloudAuth(path, body) {
  const r = await fetch(CLOUD.url + '/auth/v1/' + path, { method: 'POST', headers: { apikey: CLOUD.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = j.msg || j.error_description || j.message || j.error || ('HTTP ' + r.status);
    throw new Error(/invalid login/i.test(m) ? 'E-posta ya da şifre yanlış' : /already registered|already exists/i.test(m) ? 'Bu e-postayla zaten bir Vitrin hesabı var, giriş yap' : /password.*(6|short|weak)/i.test(m) ? 'Şifre en az 6 karakter olmalı' : m);
  }
  return j;
}
function cloudKeep(j, email) {
  if (!j.access_token) throw new Error('Hesap oluşturuldu ama oturum açılamadı; giriş yapmayı dene');
  cloudSet({ email: email || (j.user && j.user.email) || '', uid: j.user && j.user.id, at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, syncAt: (cloudGet() || {}).syncAt || 0 });
}
async function cloudToken() {
  const c = cloudGet(); if (!c || !c.rt) return null;
  if (c.exp - Date.now() > 120000) return c.at;
  try { cloudKeep(await cloudAuth('token?grant_type=refresh_token', { refresh_token: c.rt }), c.email); return cloudGet().at; }
  catch (e) { if (/invalid|not found|revoked|expired/i.test(e.message)) { cloudSet(Object.assign(c, { rt: '', at: '' })); toast('Vitrin hesabı oturumu sona erdi, Ayarlar › Hesaplar\'dan yeniden giriş yap'); renderCloudInfo(); } return null; }
}
async function cloudLogin(email, pw, create) {
  email = String(email || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Geçerli bir e-posta yaz');
  if (String(pw || '').length < 6) throw new Error('Şifre en az 6 karakter olmalı');
  const j = await cloudAuth(create ? 'signup' : 'token?grant_type=password', { email, password: pw });
  cloudKeep(j, email); _cloudLast = '';
  await cloudSync(true);
}
function cloudLogout() { cloudSet(null); _cloudLast = ''; renderCloudInfo(); }

// çek → birleştir → gönder
async function cloudSync(manual) {
  if (!cloudOn() || _cloudBusy || !UID) return;
  const tok = await cloudToken(); if (!tok) return;
  _cloudBusy = true;
  try {
    const h = { apikey: CLOUD.key, Authorization: 'Bearer ' + tok };
    const r = await fetch(CLOUD.url + '/rest/v1/vitrin_sync?select=data,updated_at', { headers: h });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rows = await r.json(), remote = rows[0] && rows[0].data;
    if (remote && remote.app === 'vitrin-sync') {
      const before = JSON.stringify(syncPayload());
      mergeSync(remote);
      if (JSON.stringify(syncPayload()) !== before) cloudRefreshView();
    }
    const out = JSON.stringify(syncPayload());
    // bulutta duran, bu cihazın birleştirdiği hâlden farklıysa (yeni yerel değişiklik ya da başka cihazın eski kopyası) gönder
    if (!remote || canon(JSON.parse(out)) !== canon(remote)) {
      const w = await fetch(CLOUD.url + '/rest/v1/vitrin_sync', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, h), body: JSON.stringify({ user_id: cloudGet().uid, data: JSON.parse(out) }) });
      if (!w.ok) throw new Error('yazılamadı, HTTP ' + w.status);
      _cloudLast = out;
    }
    const c = cloudGet(); if (c) { c.syncAt = Date.now(); cloudSet(c); }
    if (manual) toast('Eşitlendi');
  } catch (e) { if (manual) toast('Eşitlenemedi: ' + e.message); }
  finally { _cloudBusy = false; renderCloudInfo(); }
}
// başka cihazdan gelen değişiklik açık sayfaya yansısın
function cloudRefreshView() {
  try { if (typeof current !== 'undefined' && ['home', 'list'].includes(current) && !document.querySelector('#modal.on, #ask')) go(current); } catch (e) {}
}
// yerel değişiklikten birkaç saniye sonra gönder
function cloudSoon() { if (!cloudGet()) return; clearTimeout(_cloudSoonT); _cloudSoonT = setTimeout(() => cloudSync(false), 4000); }

function cloudStart() {
  if (!cloudOn() || !UID || _cloudUID === UID) { if (UID) cloudSync(false); return; }
  _cloudUID = UID; _cloudLast = '';
  if (!cloudStart._hooked) {
    cloudStart._hooked = true;
    const SYNCED = ['mylist', 'seen', 'epw', 'hist', 'cw', 'addons', 'watched', 'gone', 'listGone', 'seenGone', 'seenAt'];
    const set0 = store.set; store.set = (k, v) => { set0(k, v); if (SYNCED.includes(k)) cloudSoon(); };
    clearInterval(_cloudT); _cloudT = setInterval(() => cloudSync(false), 60000);
    addEventListener('focus', () => cloudSync(false));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cloudSync(false); });
  }
  cloudSync(false);
}

/* ---------- Ayarlar › Hesaplar ---------- */
function cloudSettingsHTML() {
  if (!cloudOn()) return '';
  return `<div class="srow"><div class="lab"><b>Vitrin hesabı</b><span id="clInfo"></span></div><span id="clBtns"></span></div>
    <div class="pwbox" id="clBox"><input id="clMail" type="email" placeholder="E-posta" autocomplete="off" value="${esc((cloudGet() || {}).email || (ME() && ME().email) || '')}"><input id="clPw" type="password" placeholder="Şifre (en az 6)">
      <button class="btn pri sm" id="clIn">Giriş yap</button><button class="btn sec sm" id="clNew">Hesap oluştur</button>
      <span style="flex-basis:100%;font-size:12px;opacity:.6">Vitrin hesabıyla izlediğin film ve bölümler, izleme süren ve kullandığın cihaz türü istatistik için Vitrin yöneticisine görünür.</span></div>`;
}
function renderCloudInfo() {
  const i = document.getElementById('clInfo'), b = document.getElementById('clBtns'); if (!i || !b) return;
  const c = cloudGet();
  if (c && c.rt) {
    i.innerHTML = `Bağlı: <b style="display:inline">${esc(c.email)}</b>. Listem, izlediklerin ve kaldığın yerler bu hesaba giriş yaptığın bütün cihazlarda eşleşir.${c.syncAt ? ' · son eşitleme ' + new Date(c.syncAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : ''}`;
    b.innerHTML = '<button class="btn sec sm" id="clNow">Şimdi eşitle</button><button class="btn danger sm" id="clOut">Çıkış</button>';
    document.getElementById('clNow').onclick = () => cloudSync(true);
    document.getElementById('clOut').onclick = e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Emin misin? Tekrar bas'; return; } cloudLogout(); toast('Vitrin hesabından çıkıldı; veriler bu cihazda kalır'); };
    // master hesap: üye istatistikleri
    cloudAdminCheck().then(a => {
      if (!a || document.getElementById('clAdm') || !document.getElementById('clNow')) return;
      const s = document.createElement('button'); s.className = 'btn pri sm'; s.id = 'clAdm'; s.textContent = 'İstatistikler'; s.onclick = () => openAdmin();
      b.insertBefore(s, b.firstChild);
    });
  } else {
    i.textContent = 'Listem, izlediklerin, "izledim" işaretlerin ve kaldığın yerler bütün cihazlarında (iş, ev, TV) eşleşsin. Her cihazda aynı hesapla bir kez giriş yap.';
    b.innerHTML = '<button class="btn pri sm" id="clOpen">Giriş yap / Hesap oluştur</button>';
    document.getElementById('clOpen').onclick = () => { const x = document.getElementById('clBox'); x.classList.toggle('on'); if (x.classList.contains('on')) document.getElementById(document.getElementById('clMail').value ? 'clPw' : 'clMail').focus(); };
  }
}
function cloudSettingsBind() {
  if (!cloudOn() || !document.getElementById('clInfo')) return;
  renderCloudInfo();
  const go1 = async create => {
    const btn = document.getElementById(create ? 'clNew' : 'clIn'), t = btn.textContent; btn.disabled = true; btn.textContent = '…';
    try { await cloudLogin(document.getElementById('clMail').value, document.getElementById('clPw').value, create); document.getElementById('clPw').value = ''; document.getElementById('clBox').classList.remove('on'); toast(create ? 'Vitrin hesabı oluşturuldu, eşitleme açık' : 'Giriş yapıldı, eşitleme açık'); }
    catch (e) { toast(e.message); }
    finally { btn.disabled = false; btn.textContent = t; renderCloudInfo(); }
  };
  document.getElementById('clIn').onclick = () => go1(false);
  document.getElementById('clNew').onclick = () => go1(true);
  document.getElementById('clPw').onkeydown = e => { if (e.key === 'Enter') go1(false); };
}

/* ---------- İstatistik: Vitrin hesabıyla giriş yapanların izleme özeti (yalnızca yönetici okur) ----------
 * Olaylar: 'open' (uygulama açılışı, cihaz başına günde bir) ve 'watch' (film/bölüm başına izlenen saniye, konum, bitti mi).
 * Tablo vitrin_events; okuma yetkisi yalnızca vitrin_admins'teki hesapta (Supabase SQL: supabase-istatistik.sql). */
const _ev = { q: {}, last: {}, t: 0 };
const cloudDev = () => window.VITRIN_PHONE ? 'Telefon' : window.VITRIN_LINUX ? 'TV kutusu' : 'Windows';
function cloudEvQueue(ctx, t, d, done) {
  const c = cloudGet();
  if (!cloudOn() || !c || !c.rt || !ctx || !ctx.key || ctx.live) return;
  const k = ctx.key, prev = _ev.last[k];
  let add = 0;
  if (prev != null && t > prev && t - prev < 900) add = Math.round(t - prev);   // ileri sarma izleme sayılmaz
  _ev.last[k] = t;
  const e = _ev.q[k] || (_ev.q[k] = { kind: 'watch', key: k, title: String(ctx.title || '').slice(0, 200), sub: String(ctx.sub || '').slice(0, 200),
    type: ctx.type || '', tmdb: (ctx.it && +ctx.it.id) || null, secs: 0, done: false });
  e.secs = Math.min(7200, e.secs + add); e.t = Math.round(t || 0); if (d) e.d = Math.round(d); if (done) e.done = true;
  clearTimeout(_ev.t); _ev.t = setTimeout(cloudEvFlush, 60000);
}
async function cloudEvFlush(keep) {
  const rows = Object.values(_ev.q); if (!rows.length) return;
  _ev.q = {};
  const tok = await cloudToken().catch(() => null); if (!tok) return;
  const dev = cloudDev(), ver = (typeof CAPS !== 'undefined' && CAPS.version) || '';
  try {
    await fetch(CLOUD.url + '/rest/v1/vitrin_events', { method: 'POST', keepalive: !!keep,
      headers: { apikey: CLOUD.key, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(rows.map(r => Object.assign({ key: null, title: null, sub: null, type: null, tmdb: null, secs: 0, t: null, d: null, done: false, dev, ver }, r))) });
  } catch (e) {}
}
function cloudEvOpen() {
  const c = cloudGet(); if (!cloudOn() || !c || !c.rt) return;
  const day = new Date().toISOString().slice(0, 10); if (c.openDay === day) return;
  c.openDay = day; cloudSet(c);
  _ev.q['open:' + day] = { kind: 'open' }; cloudEvFlush();
}
(function cloudEvHook() {
  const tr0 = window.track, md0 = window.markDone;
  if (typeof tr0 === 'function') window.track = function (ctx, t, d) { try { cloudEvQueue(ctx, t, d, d && t / d >= 0.92); } catch (e) {} return tr0.apply(this, arguments); };
  if (typeof md0 === 'function') window.markDone = function (ctx) { try { if (ctx && _ev.last[ctx.key] != null) cloudEvQueue(ctx, _ev.last[ctx.key], 0, true); } catch (e) {} return md0.apply(this, arguments); };
  addEventListener('pagehide', () => cloudEvFlush(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) cloudEvFlush(true); });
  setTimeout(cloudEvOpen, 8000);
})();

/* ---------- Yönetim: üye istatistikleri (yalnızca master hesap; yetkiyi veritabanı denetler) ---------- */
async function cloudRpc(fn, body) {
  const tok = await cloudToken(); if (!tok) throw new Error('Vitrin hesabına giriş yapılmamış');
  const r = await fetch(CLOUD.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CLOUD.key, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function cloudGetRows(path) {
  const tok = await cloudToken(); if (!tok) throw new Error('Vitrin hesabına giriş yapılmamış');
  const r = await fetch(CLOUD.url + '/rest/v1/' + path, { headers: { apikey: CLOUD.key, Authorization: 'Bearer ' + tok } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function cloudAdminCheck() {
  const c = cloudGet(); if (!cloudOn() || !c || !c.rt) return false;
  if (c.admin != null && Date.now() - (c.adminAt || 0) < 6 * 3600e3) return c.admin;
  let a = false; try { a = (await cloudRpc('vitrin_is_admin')) === true; } catch (e) { return !!c.admin; }
  const c2 = cloudGet(); if (c2) { c2.admin = a; c2.adminAt = Date.now(); cloudSet(c2); }
  return a;
}
const _hm = s => { s = Math.round(+s || 0); const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h ? h + ' sa ' + m + ' dk' : m + ' dk'; };
const _dt = x => x ? new Date(x).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
function adminShell(html) {
  let o = document.getElementById('vAdmin');
  if (!o) {
    o = document.createElement('div'); o.id = 'vAdmin'; o.tabIndex = -1;
    o.style.cssText = 'position:fixed;inset:0;z-index:200;background:#0b0b10f7;overflow:auto;padding:calc(env(safe-area-inset-top) + 24px) max(16px,4vw) 40px;outline:none';
    document.body.appendChild(o);
    o.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); o.remove(); } });
  }
  o.innerHTML = `<style>#vAdmin h1{font-size:24px;margin:0}#vAdmin .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:18px 0}
    #vAdmin .tile{background:#15151d;border:1px solid #ffffff14;border-radius:14px;padding:14px}#vAdmin .tile b{display:block;font-size:24px}#vAdmin .tile span{color:#a6a6b5;font-size:13px}
    #vAdmin table{width:100%;border-collapse:collapse;font-size:14px}#vAdmin th{text-align:left;color:#a6a6b5;font-weight:600;padding:8px;border-bottom:1px solid #ffffff1a;white-space:nowrap}
    #vAdmin td{padding:9px 8px;border-bottom:1px solid #ffffff0d;vertical-align:top}#vAdmin tr.u{cursor:pointer}#vAdmin tr.u:hover td{background:#ffffff08}
    #vAdmin h2{font-size:17px;margin:26px 0 8px}#vAdmin .top{display:flex;gap:10px;align-items:center;flex-wrap:wrap}#vAdmin .sp{flex:1}#vAdmin .wrap{overflow-x:auto}#vAdmin .mut{color:#a6a6b5}</style>
    <div class="top"><h1>Vitrin istatistikleri</h1><span class="sp"></span><span id="vaBack"></span><button class="btn sec sm" id="vaRe">Yenile</button><button class="btn sec sm" id="vaX">Kapat</button></div>${html}`;
  o.focus();
  o.querySelector('#vaX').onclick = () => o.remove();
  o.querySelector('#vaRe').onclick = () => (o._uid ? openAdminUser(o._uid, o._mail) : openAdmin());
  return o;
}
async function openAdmin() {
  const o0 = adminShell('<p class="mut">Yükleniyor…</p>'); o0._uid = null;
  try {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const [us, ev] = await Promise.all([cloudRpc('vitrin_admin_users'),
      cloudGetRows('vitrin_events?select=user_id,at,title,sub,secs,done,key,dev&kind=eq.watch&at=gte.' + encodeURIComponent(since) + '&order=at.desc&limit=3000')]);
    const mail = {}; us.forEach(u => mail[u.user_id] = u.email);
    const wk = Date.now() - 7 * 864e5;
    const active = us.filter(u => u.last_seen && new Date(u.last_seen) > wk).length;
    const newU = us.filter(u => new Date(u.created_at) > wk).length;
    const tot = us.reduce((a, u) => a + (+u.secs || 0), 0);
    const top = {}; ev.forEach(e => { const k = e.title || '?'; const x = top[k] || (top[k] = { n: new Set(), s: 0 }); x.n.add(e.user_id); x.s += e.secs || 0; });
    const topL = Object.entries(top).sort((a, b) => b[1].n.size - a[1].n.size || b[1].s - a[1].s).slice(0, 10);
    // son izlemeler: aynı üye + aynı film/bölüm tek satır
    const recent = [], seenK = new Set();
    ev.forEach(e => { const k = e.user_id + '|' + e.key; if (seenK.has(k)) { const r = recent.find(x => x.k === k); r.secs += e.secs || 0; r.done = r.done || e.done; return; } seenK.add(k); recent.push(Object.assign({ k }, e)); });
    const o = adminShell(`<div class="tiles"><div class="tile"><b>${us.length}</b><span>üye</span></div><div class="tile"><b>${newU}</b><span>son 7 günde yeni üye</span></div>
      <div class="tile"><b>${active}</b><span>son 7 günde aktif</span></div><div class="tile"><b>${_hm(tot)}</b><span>toplam izleme</span></div></div>
      <h2>Üyeler <span class="mut" style="font-size:13px;font-weight:400">· ayrıntı için satıra tıkla</span></h2><div class="wrap"><table><tr><th>E-posta</th><th>Kayıt</th><th>Son görülme</th><th>İzlediği</th><th>Bitirdiği</th><th>Süre</th><th>Son izlediği</th><th>Cihaz</th></tr>
      ${us.map(u => `<tr class="u" data-u="${esc(u.user_id)}"><td><b>${esc(u.email || '')}</b></td><td>${_dt(u.created_at)}</td><td>${_dt(u.last_seen || u.last_sign_in_at)}</td><td>${+u.watches || 0}</td><td>${+u.finished || 0}</td><td>${_hm(u.secs)}</td><td>${esc(u.last_title || '—')}</td><td>${esc(u.devices || '—')}</td></tr>`).join('')}</table></div>
      <h2>Son 30 günün en çok izlenenleri</h2><div class="wrap"><table><tr><th>#</th><th>Başlık</th><th>Kişi</th><th>Süre</th></tr>
      ${topL.map(([t, x], i) => `<tr><td>${i + 1}</td><td>${esc(t)}</td><td>${x.n.size}</td><td>${_hm(x.s)}</td></tr>`).join('') || '<tr><td colspan=4 class="mut">Henüz izleme yok</td></tr>'}</table></div>
      <h2>Son izlemeler</h2><div class="wrap"><table><tr><th>Zaman</th><th>Üye</th><th>Ne</th><th>Süre</th><th>Cihaz</th></tr>
      ${recent.slice(0, 60).map(e => `<tr><td>${_dt(e.at)}</td><td>${esc(mail[e.user_id] || '')}</td><td>${esc(e.title || '')}${e.sub ? ' — ' + esc(e.sub) : ''}${e.done ? ' ✓' : ''}</td><td>${_hm(e.secs)}</td><td>${esc(e.dev || '')}</td></tr>`).join('') || '<tr><td colspan=5 class="mut">Henüz izleme yok</td></tr>'}</table></div>`);
    o.querySelectorAll('tr.u').forEach(r => r.onclick = () => openAdminUser(r.dataset.u, mail[r.dataset.u]));
  } catch (e) { adminShell('<p>Açılamadı: ' + esc(e.message) + (/40[13]/.test(e.message) ? ' (bu hesap yönetici değil)' : '') + '</p>'); }
}
async function openAdminUser(uid, mail) {
  const o0 = adminShell('<p class="mut">Yükleniyor…</p>'); o0._uid = uid; o0._mail = mail;
  try {
    const [ev, sync] = await Promise.all([cloudGetRows('vitrin_events?select=at,kind,title,sub,secs,t,d,done,dev,ver,key&user_id=eq.' + encodeURIComponent(uid) + '&order=at.desc&limit=1000'), cloudRpc('vitrin_admin_sync', { uid }).catch(() => null)]);
    const w = ev.filter(e => e.kind === 'watch'), by = {};
    w.forEach(e => { const x = by[e.key] || (by[e.key] = { title: e.title, sub: e.sub, s: 0, at: e.at, done: false, t: e.t, d: e.d, dev: e.dev }); x.s += e.secs || 0; if (e.done) x.done = true; });
    const d = sync || {}, cnt = k => Array.isArray(d[k]) ? d[k].length : d[k] && typeof d[k] === 'object' ? Object.keys(d[k]).length : 0;
    const opens = ev.filter(e => e.kind === 'open');
    const o = adminShell(`<p class="mut" style="margin:6px 0 0">${esc(mail || uid)}</p>
      <div class="tiles"><div class="tile"><b>${Object.keys(by).length}</b><span>izlediği film/bölüm</span></div><div class="tile"><b>${_hm(w.reduce((a, e) => a + (e.secs || 0), 0))}</b><span>toplam izleme</span></div>
      <div class="tile"><b>${opens.length}</b><span>uygulamayı açtığı gün</span></div><div class="tile"><b>${cnt('mylist')}</b><span>Listem</span></div><div class="tile"><b>${cnt('watched')}</b><span>İzlediklerim</span></div></div>
      <h2>İzledikleri</h2><div class="wrap"><table><tr><th>Son</th><th>Ne</th><th>Süre</th><th>Konum</th><th>Cihaz</th></tr>
      ${Object.values(by).map(x => `<tr><td>${_dt(x.at)}</td><td>${esc(x.title || '')}${x.sub ? ' — ' + esc(x.sub) : ''}${x.done ? ' ✓' : ''}</td><td>${_hm(x.s)}</td><td>${x.done ? 'bitti' : x.d ? Math.round(x.t / x.d * 100) + '%' : '—'}</td><td>${esc(x.dev || '')}</td></tr>`).join('') || '<tr><td colspan=5 class="mut">Henüz izleme yok</td></tr>'}</table></div>
      <h2>Açılışlar</h2><p class="mut">${opens.slice(0, 30).map(e => _dt(e.at) + ' · ' + esc(e.dev || '') + (e.ver ? ' ' + esc(e.ver) : '')).join('<br>') || '—'}</p>`);
    o._uid = uid; o._mail = mail;
    const b = o.querySelector('#vaBack'); b.innerHTML = '<button class="btn sec sm">‹ Üyeler</button>'; b.firstChild.onclick = () => openAdmin();
  } catch (e) { adminShell('<p>Açılamadı: ' + esc(e.message) + '</p>'); }
}
