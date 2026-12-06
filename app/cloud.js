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
/* ---------- İstatistikler ekranı (#vAdmin) ---------- */
const VA = { days: 30, view: 'all', uid: null, mail: '', posters: {} };
const vaHm = s => { s = Math.round(+s || 0); const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h ? h + ' sa' + (m ? ' ' + m + ' dk' : '') : m + ' dk'; };
const vaDt = x => x ? new Date(x).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const vaAgo = x => {
  if (!x) return '—';
  const s = (Date.now() - new Date(x)) / 1000;
  if (s < 90) return 'az önce'; if (s < 3600) return Math.round(s / 60) + ' dk önce'; if (s < 86400) return Math.round(s / 3600) + ' sa önce';
  if (s < 172800) return 'dün'; if (s < 7 * 86400) return Math.floor(s / 86400) + ' gün önce';
  return new Date(x).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
};
const vaHue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const vaAv = (mail, big) => `<span class="va-av${big ? ' big' : ''}" style="background:hsl(${vaHue(mail)} 45% 32%)">${esc(String(mail || '?')[0].toUpperCase())}</span>`;
const vaDevs = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean).map(d => `<span class="va-pill">${esc(d)}</span>`).join('') || '<span class="va-mut">—</span>';
const vaEmpty = (t, s) => `<div class="va-empty"><b>${t}</b><span>${s || ''}</span></div>`;
const vaPt = t => t === 'movie' ? 'movie' : 'tv';
function vaPosters(root) {
  root.querySelectorAll('[data-tm]').forEach(el => {
    const k = el.dataset.tm; if (!k || k.endsWith(':')) return;
    const set = p => { if (p) el.style.backgroundImage = `url('${IMG}w185${p}')`; };
    if (k in VA.posters) return void Promise.resolve(VA.posters[k]).then(set);
    const [t, id] = k.split(':');
    VA.posters[k] = api('/' + t + '/' + id).then(r => (VA.posters[k] = r.poster_path || '')).catch(() => (VA.posters[k] = ''));
    VA.posters[k].then(set);
  });
}
// günlük izleme süresi (saat) çubuk grafiği
function vaChart(ev, days) {
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const b = Array.from({ length: days }, (_, i) => ({ d: new Date(day0 - (days - 1 - i) * 864e5), s: 0 }));
  ev.forEach(e => { const i = days - 1 - Math.floor((day0 - new Date(new Date(e.at).setHours(0, 0, 0, 0))) / 864e5); if (b[i]) b[i].s += e.secs || 0; });
  const max = Math.max(...b.map(x => x.s));
  if (!max) return vaEmpty('Bu dönemde izleme yok', 'Biri bir şey izlemeye başlayınca günlük süre burada görünür.');
  const W = 1000, H = 150, gap = days > 60 ? 2 : 4, bw = (W - gap * (days - 1)) / days;
  const fmt = d => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
  const bars = b.map((x, i) => { const h = x.s ? Math.max(3, x.s / max * (H - 8)) : 0;
    return `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, bw / 2).toFixed(1)}"><title>${fmt(x.d)}: ${vaHm(x.s)}</title></rect>`; }).join('');
  const base = b.map((x, i) => `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${H - 2}" width="${bw.toFixed(1)}" height="2" rx="1" class="b"/>`).join('');
  return `<div class="va-chart"><div class="va-ymax">${vaHm(max)}</div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${base}${bars}</svg>
    <div class="va-x"><span>${fmt(b[0].d)}</span><span>${fmt(b[Math.floor(days / 2)].d)}</span><span>bugün</span></div></div>`;
}
function vaShell(body) {
  let o = document.getElementById('vAdmin');
  if (!o) {
    o = document.createElement('div'); o.id = 'vAdmin'; o.tabIndex = -1;
    document.body.appendChild(o);
    o.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (VA.uid) openAdmin(); else o.remove(); } });
  }
  const per = [7, 30, 90].map(d => `<button class="va-seg${VA.days === d ? ' on' : ''}" data-d="${d}">${d} gün</button>`).join('');
  o.innerHTML = `<style>
#vAdmin{position:fixed;inset:0;z-index:200;background:var(--bg);overflow:auto;outline:none;color:var(--tx)}
#vAdmin .va-in{max-width:1180px;margin:0 auto;padding:0 max(16px,3vw) 60px}
#vAdmin .va-hd{position:sticky;top:0;z-index:2;background:linear-gradient(var(--bg) 75%,transparent);padding:calc(env(safe-area-inset-top) + 22px) 0 18px;display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap}
#vAdmin .va-eye{font-size:11px;letter-spacing:2.5px;color:var(--acc);font-weight:700;margin-bottom:4px}
#vAdmin h1{font-size:28px;margin:0;font-weight:800;letter-spacing:-.5px}#vAdmin .va-sp{flex:1}
#vAdmin .va-segs{display:flex;background:var(--bg2);border:1px solid var(--line);border-radius:12px;padding:3px}
#vAdmin .va-seg{background:none;border:0;color:var(--tx2);padding:7px 13px;border-radius:9px;font:inherit;font-size:13px;cursor:pointer}
#vAdmin .va-seg.on{background:var(--card);color:var(--tx);font-weight:700}
#vAdmin .va-ib{background:var(--bg2);border:1px solid var(--line);color:var(--tx);width:38px;height:38px;border-radius:12px;font-size:16px;cursor:pointer;display:grid;place-items:center}
#vAdmin .va-ib:hover,#vAdmin .va-seg:hover{color:var(--tx);border-color:#ffffff2a}
#vAdmin .va-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin:6px 0 26px}
#vAdmin .va-kpi{background:var(--bg2);border:1px solid var(--line);border-radius:16px;padding:18px 20px;position:relative;overflow:hidden}
#vAdmin .va-kpi:before{content:"";position:absolute;left:0;top:18px;bottom:18px;width:3px;border-radius:0 3px 3px 0;background:var(--c,var(--acc))}
#vAdmin .va-kpi span{font-size:13px;color:var(--tx2)}#vAdmin .va-kpi b{display:block;font-size:32px;font-weight:800;letter-spacing:-1px;margin:6px 0 2px;line-height:1.1}
#vAdmin .va-kpi i{font-style:normal;font-size:12px;color:var(--tx3)}
#vAdmin .va-card{background:var(--bg2);border:1px solid var(--line);border-radius:18px;padding:20px 22px;margin-bottom:18px;min-width:0}
#vAdmin .va-card h2{font-size:16px;margin:0 0 16px;font-weight:700;display:flex;align-items:baseline;gap:8px}#vAdmin .va-card h2 small{font-weight:400;color:var(--tx3);font-size:12.5px}
#vAdmin .va-cols{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:18px}@media (max-width:900px){#vAdmin .va-cols{grid-template-columns:minmax(0,1fr)}}
#vAdmin .va-cols>.va-card{margin:0}#vAdmin .va-cols{margin-bottom:18px}
#vAdmin .va-chart{position:relative;padding-top:18px}#vAdmin .va-chart svg{width:100%;height:150px;display:block}#vAdmin .va-chart rect{fill:var(--acc)}#vAdmin .va-chart rect.b{fill:#ffffff10}
#vAdmin .va-chart rect:hover{fill:#f5cf74}#vAdmin .va-ymax{position:absolute;top:0;left:0;font-size:11.5px;color:var(--tx3)}
#vAdmin .va-x{display:flex;justify-content:space-between;font-size:11.5px;color:var(--tx3);margin-top:8px}
#vAdmin .va-av{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:15px;flex:none;color:#fff}
#vAdmin .va-av.big{width:64px;height:64px;font-size:26px}
#vAdmin .va-u{display:flex;align-items:center;gap:14px;width:100%;background:none;border:0;border-top:1px solid var(--line);padding:13px 6px;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:0}
#vAdmin .va-u:first-of-type{border-top:0}#vAdmin .va-u:hover,#vAdmin .va-u:focus-visible{background:#ffffff06;outline:none;border-radius:12px}
#vAdmin .va-u .m{flex:1;min-width:0}#vAdmin .va-u .m b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14.5px}
#vAdmin .va-u .m span{font-size:12.5px;color:var(--tx2)}#vAdmin .va-u .n{text-align:right;font-size:12.5px;color:var(--tx2);white-space:nowrap}#vAdmin .va-u .n b{display:block;color:var(--tx);font-size:14px}
#vAdmin .va-u .ch{color:var(--tx3);font-size:20px}
#vAdmin .va-pill{display:inline-block;font-size:11.5px;padding:3px 9px;border-radius:99px;background:var(--card);border:1px solid var(--line);color:var(--tx2);margin:4px 5px 0 0}
#vAdmin .va-t{display:flex;align-items:center;gap:13px;padding:9px 0;border-top:1px solid var(--line)}#vAdmin .va-t:first-of-type{border-top:0}
#vAdmin .va-rk{width:22px;text-align:center;font-weight:800;color:var(--tx3);font-size:15px;flex:none}#vAdmin .va-t:nth-of-type(-n+3) .va-rk{color:var(--acc)}
#vAdmin .va-po{width:40px;height:60px;border-radius:7px;background:var(--card) center/cover;flex:none}
#vAdmin .va-t .m{flex:1;min-width:0}#vAdmin .va-t .m b{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#vAdmin .va-t .m span{font-size:12.5px;color:var(--tx2)}#vAdmin .va-t .r{text-align:right;font-size:12.5px;color:var(--tx2);white-space:nowrap}
#vAdmin .va-bar{max-width:420px;height:4px;border-radius:4px;background:#ffffff12;margin-top:7px;overflow:hidden}#vAdmin .va-bar i{display:block;height:100%;background:var(--acc);border-radius:4px}
#vAdmin .va-ok{color:var(--ok);font-weight:700}
#vAdmin .va-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:30px 10px;text-align:center}#vAdmin .va-empty b{font-size:14.5px}#vAdmin .va-empty span{font-size:13px;color:var(--tx3);max-width:360px}
#vAdmin .va-mut{color:var(--tx3)}
#vAdmin .va-prof{display:flex;align-items:center;gap:18px;margin:4px 0 22px;flex-wrap:wrap}#vAdmin .va-prof b{font-size:20px;display:block}#vAdmin .va-prof span{color:var(--tx2);font-size:13px}
#vAdmin .va-days{display:flex;gap:4px;flex-wrap:wrap}#vAdmin .va-days i{width:14px;height:14px;border-radius:4px;background:#ffffff0d}#vAdmin .va-days i.on{background:var(--acc)}
#vAdmin .va-load{padding:60px 0;text-align:center;color:var(--tx3)}
</style>
<div class="va-in"><div class="va-hd">${VA.uid ? '<button class="va-ib" id="vaBack" title="Üyeler">‹</button>' : ''}<div><div class="va-eye">YÖNETİM</div><h1>${VA.uid ? 'Üye ayrıntısı' : 'İstatistikler'}</h1></div>
<span class="va-sp"></span><div class="va-segs">${per}</div><button class="va-ib" id="vaRe" title="Yenile">↻</button><button class="va-ib" id="vaX" title="Kapat (Esc)">✕</button></div>${body}</div>`;
  o.focus();
  o.querySelector('#vaX').onclick = () => o.remove();
  o.querySelector('#vaRe').onclick = () => VA.uid ? openAdminUser(VA.uid, VA.mail) : openAdmin();
  const bk = o.querySelector('#vaBack'); if (bk) bk.onclick = () => openAdmin();
  o.querySelectorAll('.va-seg').forEach(s => s.onclick = () => { VA.days = +s.dataset.d; VA.uid ? openAdminUser(VA.uid, VA.mail) : openAdmin(); });
  return o;
}
const vaSince = () => new Date(Date.now() - VA.days * 864e5).toISOString();
async function openAdmin() {
  VA.uid = null;
  vaShell('<div class="va-load">Yükleniyor…</div>').scrollTop = 0;
  try {
    const [us, ev] = await Promise.all([cloudRpc('vitrin_admin_users'),
      cloudGetRows('vitrin_events?select=user_id,at,title,sub,type,tmdb,secs,done,key,dev&kind=eq.watch&at=gte.' + encodeURIComponent(vaSince()) + '&order=at.desc&limit=5000')]);
    const mail = {}; us.forEach(u => mail[u.user_id] = u.email);
    const since = Date.now() - VA.days * 864e5, wk = Date.now() - 7 * 864e5;
    const newU = us.filter(u => new Date(u.created_at) > since).length;
    const activeSet = new Set(ev.map(e => e.user_id)); us.forEach(u => { if (u.last_seen && new Date(u.last_seen) > since) activeSet.add(u.user_id); });
    const tot = ev.reduce((a, e) => a + (e.secs || 0), 0);
    const items = new Set(ev.map(e => e.key)).size;
    // en çok izlenenler: dizi bölümleri tek başlıkta
    const top = {};
    ev.forEach(e => { const k = (e.type || '') + ':' + (e.tmdb || e.title); const x = top[k] || (top[k] = { title: e.title, type: e.type, tmdb: e.tmdb, n: new Set(), s: 0, done: 0 }); x.n.add(e.user_id); x.s += e.secs || 0; if (e.done) x.done++; });
    const topL = Object.values(top).sort((a, b) => b.n.size - a.n.size || b.s - a.s).slice(0, 8);
    // son izlemeler: aynı üye + aynı film/bölüm tek satır
    const rec = new Map();
    ev.forEach(e => { const k = e.user_id + '|' + e.key, r = rec.get(k); if (r) { r.secs += e.secs || 0; r.done = r.done || e.done; } else rec.set(k, Object.assign({}, e)); });
    const recent = [...rec.values()].slice(0, 25);
    const o = vaShell(`
<div class="va-kpis">
  <div class="va-kpi"><span>Üyeler</span><b>${us.length}</b><i>${newU ? '+' + newU + ' yeni · son ' + VA.days + ' gün' : 'son ' + VA.days + ' günde yeni üye yok'}</i></div>
  <div class="va-kpi" style="--c:var(--ok)"><span>Aktif üye</span><b>${activeSet.size}</b><i>son ${VA.days} günde açan ya da izleyen</i></div>
  <div class="va-kpi" style="--c:var(--acc2)"><span>İzleme süresi</span><b>${vaHm(tot)}</b><i>${activeSet.size ? 'üye başına ' + vaHm(tot / Math.max(1, new Set(ev.map(e => e.user_id)).size)) : 'son ' + VA.days + ' gün'}</i></div>
  <div class="va-kpi" style="--c:#7c8cff"><span>İzlenen içerik</span><b>${items}</b><i>film ve bölüm</i></div>
</div>
<div class="va-card"><h2>Günlük izleme <small>son ${VA.days} gün</small></h2>${vaChart(ev, VA.days)}</div>
<div class="va-cols">
  <div class="va-card"><h2>Üyeler <small>${us.length} kişi · ayrıntı için seç</small></h2>
  ${us.map(u => `<button class="va-u" data-u="${esc(u.user_id)}">${vaAv(u.email)}<span class="m"><b>${esc(u.email || '')}</b><span>Son görülme ${vaAgo(u.last_seen || u.last_sign_in_at)} · kayıt ${vaAgo(u.created_at)}</span><br>${vaDevs(u.devices)}</span>
    <span class="n"><b>${vaHm(u.secs)}</b>${+u.watches || 0} içerik${+u.finished ? ' · ' + u.finished + ' bitti' : ''}</span><span class="ch">›</span></button>`).join('') || vaEmpty('Henüz üye yok', '')}</div>
  <div class="va-card"><h2>En çok izlenenler <small>son ${VA.days} gün</small></h2>
  ${topL.map((x, i) => `<div class="va-t"><span class="va-rk">${i + 1}</span><span class="va-po" data-tm="${x.tmdb ? vaPt(x.type) + ':' + x.tmdb : ''}"></span><span class="m"><b>${esc(x.title || '?')}</b><span>${x.n.size} kişi${x.done ? ' · ' + x.done + ' kez bitirildi' : ''}</span></span><span class="r">${vaHm(x.s)}</span></div>`).join('') || vaEmpty('Henüz izleme yok', 'İzlenen filmler ve diziler burada sıralanır.')}</div>
</div>
<div class="va-card"><h2>Son izlemeler</h2>
${recent.map(e => `<div class="va-t">${vaAv(mail[e.user_id] || '?')}<span class="va-po" style="width:34px;height:50px" data-tm="${e.tmdb ? vaPt(e.type) + ':' + e.tmdb : ''}"></span><span class="m"><b>${esc(e.title || '')}${e.sub ? ' <span class="va-mut" style="font-weight:400">· ' + esc(e.sub) + '</span>' : ''}</b><span>${esc(mail[e.user_id] || '')} · ${esc(e.dev || '')}</span></span>
  <span class="r">${e.done ? '<span class="va-ok">✓ bitti</span><br>' : ''}${vaHm(e.secs)} · ${vaAgo(e.at)}</span></div>`).join('') || vaEmpty('Henüz izleme yok', 'Vitrin hesabıyla giriş yapan biri 1 dakikadan uzun izleyince burada görünür.')}</div>`);
    o.querySelectorAll('.va-u').forEach(r => r.onclick = () => openAdminUser(r.dataset.u, mail[r.dataset.u]));
    vaPosters(o);
  } catch (e) { vaShell(vaEmpty('Açılamadı', esc(e.message) + (/40[13]/.test(e.message) ? ' · bu hesap yönetici değil' : ''))); }
}
async function openAdminUser(uid, mail) {
  VA.uid = uid; VA.mail = mail || '';
  vaShell('<div class="va-load">Yükleniyor…</div>').scrollTop = 0;
  try {
    const [ev, sync, us] = await Promise.all([
      cloudGetRows('vitrin_events?select=at,kind,title,sub,type,tmdb,secs,t,d,done,dev,ver,key&user_id=eq.' + encodeURIComponent(uid) + '&order=at.desc&limit=3000'),
      cloudRpc('vitrin_admin_sync', { uid }).catch(() => null), cloudRpc('vitrin_admin_users').catch(() => [])]);
    const u = us.find(x => x.user_id === uid) || {};
    const since = Date.now() - VA.days * 864e5;
    const w = ev.filter(e => e.kind === 'watch'), wp = w.filter(e => new Date(e.at) > since), by = new Map();
    w.forEach(e => { let x = by.get(e.key); if (!x) by.set(e.key, x = { title: e.title, sub: e.sub, type: e.type, tmdb: e.tmdb, s: 0, at: e.at, done: false, t: e.t, d: e.d, dev: e.dev }); x.s += e.secs || 0; if (e.done) x.done = true; });
    const d = sync || {}, cnt = k => Array.isArray(d[k]) ? d[k].length : d[k] && typeof d[k] === 'object' ? Object.keys(d[k]).length : 0;
    const openDays = new Set(ev.filter(e => e.kind === 'open' || e.kind === 'watch').map(e => new Date(e.at).toDateString()));
    const strip = Array.from({ length: VA.days }, (_, i) => { const x = new Date(Date.now() - (VA.days - 1 - i) * 864e5); return `<i class="${openDays.has(x.toDateString()) ? 'on' : ''}" title="${x.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}"></i>`; }).join('');
    const lastVer = (ev.find(e => e.ver) || {}).ver;
    const o = vaShell(`
<div class="va-prof">${vaAv(mail, true)}<div><b>${esc(mail || uid)}</b><span>Kayıt ${vaDt(u.created_at)} · son görülme ${vaAgo(u.last_seen || u.last_sign_in_at)}${lastVer ? ' · sürüm ' + esc(lastVer) : ''}</span><div>${vaDevs(u.devices)}</div></div></div>
<div class="va-kpis">
  <div class="va-kpi"><span>İzleme süresi</span><b>${vaHm(wp.reduce((a, e) => a + (e.secs || 0), 0))}</b><i>son ${VA.days} gün · toplam ${vaHm(u.secs)}</i></div>
  <div class="va-kpi" style="--c:#7c8cff"><span>İzlediği</span><b>${by.size}</b><i>film ve bölüm${[...by.values()].filter(x => x.done).length ? ' · ' + [...by.values()].filter(x => x.done).length + ' bitti' : ''}</i></div>
  <div class="va-kpi" style="--c:var(--ok)"><span>Kullandığı gün</span><b>${[...openDays].filter(x => new Date(x) > since - 864e5).length}</b><i>son ${VA.days} günde</i></div>
  <div class="va-kpi" style="--c:var(--acc2)"><span>Listem · İzlediklerim</span><b>${cnt('mylist')} · ${cnt('watched')}</b><i>hesabında kayıtlı</i></div>
</div>
<div class="va-card"><h2>Günlük izleme <small>son ${VA.days} gün</small></h2>${vaChart(wp, VA.days)}
  <div style="margin-top:16px;font-size:12.5px;color:var(--tx3)">Kullandığı günler</div><div class="va-days" style="margin-top:8px">${strip}</div></div>
<div class="va-card"><h2>İzledikleri <small>${by.size} içerik</small></h2>
${[...by.values()].map(x => { const p = x.done ? 100 : x.d ? Math.min(100, Math.round(x.t / x.d * 100)) : 0;
  return `<div class="va-t"><span class="va-po" data-tm="${x.tmdb ? vaPt(x.type) + ':' + x.tmdb : ''}"></span><span class="m"><b>${esc(x.title || '')}</b><span>${x.sub ? esc(x.sub) + ' · ' : ''}${esc(x.dev || '')} · ${vaAgo(x.at)}</span><div class="va-bar"><i style="width:${p}%"></i></div></span>
  <span class="r">${x.done ? '<span class="va-ok">✓ bitti</span>' : '%' + p}<br>${vaHm(x.s)}</span></div>`; }).join('') || vaEmpty('Henüz izleme yok', '')}</div>`);
    vaPosters(o);
  } catch (e) { vaShell(vaEmpty('Açılamadı', esc(e.message))); }
}
