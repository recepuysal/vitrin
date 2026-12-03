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
      <button class="btn pri sm" id="clIn">Giriş yap</button><button class="btn sec sm" id="clNew">Hesap oluştur</button></div>`;
}
function renderCloudInfo() {
  const i = document.getElementById('clInfo'), b = document.getElementById('clBtns'); if (!i || !b) return;
  const c = cloudGet();
  if (c && c.rt) {
    i.innerHTML = `Bağlı: <b style="display:inline">${esc(c.email)}</b>. Listem, izlediklerin ve kaldığın yerler bu hesaba giriş yaptığın bütün cihazlarda eşleşir.${c.syncAt ? ' · son eşitleme ' + new Date(c.syncAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : ''}`;
    b.innerHTML = '<button class="btn sec sm" id="clNow">Şimdi eşitle</button><button class="btn danger sm" id="clOut">Çıkış</button>';
    document.getElementById('clNow').onclick = () => cloudSync(true);
    document.getElementById('clOut').onclick = e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Emin misin? Tekrar bas'; return; } cloudLogout(); toast('Vitrin hesabından çıkıldı; veriler bu cihazda kalır'); };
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
