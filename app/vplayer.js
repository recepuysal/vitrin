/* Vitrin — oynatıcı ekleri:
   1) Vitrin oynatıcısının kontrol çubuğuna bilgi (başlık, dizi mi, sonraki bölüm var mı)
   2) İntro / jenerik atlama: dosyanın bölüm işaretleri (mpv betiği bakar) + AniSkip (anime) + IntroDB (diziler)
   3) İzleme istatistikleri (Listem › İstatistikler)
   4) Televizyona gönderme (DLNA, torrent motoru üzerinden) */

/* ================= oynatıcı çubuğu ================= */
const mpvMsg = (key, name, arg) => host && host.postMessage('mpvmsg:' + JSON.stringify({ key, name, arg: JSON.stringify(arg) }));
function mpvInfo(ctx, x) {
  return { title: ctx.title || '', sub: [ctx.sub, ctx.epName].filter(Boolean).join(' · '), series: isSer(ctx) && !ctx.live,
    next: false, sources: !!(x && x.a && ctx.id), cast: true,
    poster: ctx.it && ctx.it.poster ? (/^https?:/.test(ctx.it.poster) ? ctx.it.poster : IMG + 'w342' + ctx.it.poster) : '' };   // Home Assistant kartı için
}
// addons.js › mpvPlay ve extras.js › routeFree oynatmayı başlattıktan sonra çağırır
function mpvAfter(ctx, x, url, hdr) {
  if (NOW && NOW.key === ctx.key) { NOW.url = url; NOW.hdr = hdr || {}; }
  ctx._skipSent = false;
  if (isSer(ctx) && !ctx.live) nextEpOf(ctx).then(nx => {
    if (nx && NOW && NOW.key === ctx.key) mpvMsg(ctx.key, 'vitrin-info', Object.assign(mpvInfo(ctx, x), { next: true, reset: false }));
  }).catch(() => {});
}

/* ================= intro / jenerik ================= */
const _skc = new Map();
function skipsFor(ctx, d) {
  const k = ctx.key; if (!_skc.has(k)) _skc.set(k, findSkips(ctx, d).catch(() => []));
  return _skc.get(k);
}
async function kitsuToMal(id) {
  const M = store.get('k2m', {}); if (M[id] !== undefined) return M[id];
  const r = await afetch(`https://kitsu.app/api/edge/anime/${id}/mappings?filter[externalSite]=myanimelist/anime`, { timeout: 8000 });
  const m = ((r && r.data) || []).find(x => x.attributes && x.attributes.externalSite === 'myanimelist/anime');
  M[id] = m ? m.attributes.externalId : null; store.set('k2m', M);
  return M[id];
}
async function findSkips(ctx, d) {
  const ids = [String(ctx.id || ''), String((ctx.it && ctx.it.id) || '')];
  const out = [];
  let mal = null, m;
  for (const id of ids) {
    if (!mal && (m = /^mal:(\d+)/.exec(id))) mal = m[1];
    if (!mal && (m = /^kitsu:(\d+)/.exec(id))) mal = await kitsuToMal(m[1]).catch(() => null);
  }
  if (mal && ctx.ep != null) {   // AniSkip: topluluğun girdiği anime opening / ending zamanları
    try {
      const r = await afetch(`https://api.aniskip.com/v2/skip-times/${mal}/${ctx.ep}?types[]=op&types[]=ed&types[]=mixed-op&types[]=mixed-ed&types[]=recap&episodeLength=${Math.round(d)}`, { timeout: 8000 });
      for (const x of (r && r.results) || []) {
        const i = x.interval || {}, t = x.skipType || '';
        out.push({ type: /ed/.test(t) ? 'ed' : t === 'recap' ? 'recap' : 'op', s: +i.startTime, e: +i.endTime });
      }
    } catch {}
  }
  const imdb = [ctx.imdb, ...ids].map(x => /^(tt\d+)/.exec(x || '')).find(Boolean);
  if (!out.length && imdb && ctx.sn != null && ctx.ep != null) {   // IntroDB: diziler (IMDb kimliğiyle)
    try {
      const r = await afetch(`https://api.introdb.app/segments?imdb_id=${imdb[1]}&season=${ctx.sn}&episode=${ctx.ep}`, { timeout: 8000 });
      const seg = (k, type) => [].concat((r && r[k]) || []).forEach(o => {
        if (!o || typeof o !== 'object') return;
        const s = +(o.start_sec ?? o.start ?? 0), e = o.end_sec == null && o.end == null ? d : +(o.end_sec ?? o.end);
        out.push({ type, s, e });
      });
      seg('intro', 'op'); seg('recap', 'recap'); seg('outro', 'ed'); seg('credits', 'ed');
    } catch {}
  }
  return out.filter(x => isFinite(x.s) && isFinite(x.e) && x.e - x.s > 3 && x.s < d);
}

/* ================= konum mesajlarına eklenenler ================= */
{
  const pos0 = onPos;
  onPos = function (m) {
    pos0(m);
    if (!m) return;
    const ctx = ctxOf(m.key);
    statTick(m.key, ctx, m.t, m.d);
    if (NOW && NOW.key === m.key) NOW.t = m.t;
    if (ctx && !ctx.live && !ctx._skipSent && m.d > 120 && playMode() === 'mpv') {
      ctx._skipSent = true;
      skipsFor(ctx, m.d).then(L => L.length && NOW && NOW.key === m.key && mpvMsg(m.key, 'vitrin-skip', L));
    }
  };
}

/* ================= izleme istatistikleri ================= */
const dayKey = (ts = Date.now()) => { const d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const genreNames = it => (it && (it.gtxt && it.gtxt.length ? it.gtxt : (it.genres || []).map(g => typeof g === 'string' ? g : GENRES[g]).filter(Boolean))) || [];
function wstats() {
  let W = store.get('wstats', null);
  if (!W) {   // ilk açılış: izleme geçmişinden tahmini başlangıç (başka cihazların istatistiği zaten geldiyse yok: iki kez sayılmasın)
    W = { days: {}, items: {}, genres: {}, hours: Array(24).fill(0), bf: true };
    if (!Object.keys(store.get('wstatsOther', {})).length) for (const h of store.get('hist', [])) {
      const sec = h.done ? (h.d || 0) : (h.t || 0);
      if (h.it && sec > 60) statAdd(W, h.it, h.type, h.title, sec, h.at || Date.now(), h.ep != null);
    }
    store.set('wstats', W);
  }
  return W;
}
// bütün cihazların istatistiği (Vitrin hesabıyla eşitlenen; her cihaz kendi payını yükler, burada toplanır)
function wstatsAll() {
  const own = wstats(), others = Object.values(store.get('wstatsOther', {})).filter(o => o && o.days);
  if (!others.length) return own;
  const A = { days: {}, items: {}, genres: {}, hours: Array(24).fill(0) };
  const addM = (t, s) => { for (const k in s || {}) t[k] = (t[k] || 0) + s[k]; };
  for (const W of [own, ...others]) {
    addM(A.days, W.days);
    (W.hours || []).forEach((s, i) => { A.hours[i] += s || 0; });
    for (const id in W.items || {}) { const o = W.items[id], e = A.items[id] || (A.items[id] = Object.assign({}, o, { sec: 0, m: {}, last: 0 }));
      e.sec += o.sec || 0; addM(e.m, o.m); if ((o.last || 0) > e.last) { e.last = o.last; e.title = o.title || e.title; e.poster = o.poster || e.poster; e.posterUrl = o.posterUrl || e.posterUrl; } }
    for (const g in W.genres || {}) { const o = W.genres[g], e = A.genres[g] || (A.genres[g] = { sec: 0, m: {} }); e.sec += o.sec || 0; addM(e.m, o.m); }
  }
  return A;
}
function statAdd(W, it, type, title, sec, at, isEp) {
  const dk = dayKey(at), hr = new Date(at).getHours();
  W.days[dk] = (W.days[dk] || 0) + sec;
  W.hours[hr] = (W.hours[hr] || 0) + sec;
  if (!it) return;
  const id = (it.type || type || '') + ':' + it.id;
  const e = W.items[id] || (W.items[id] = { title: it.title || title || '', type: it.type === 'movie' || type === 'movie' ? 'movie' : 'tv',
    poster: it.poster || '', posterUrl: it.posterUrl || '', sec: 0, m: {} });
  e.sec += sec; e.last = at;
  const mk = dk.slice(0, 7); e.m[mk] = (e.m[mk] || 0) + sec;   // ay ay
  if (isEp) e.ep = 1;
  for (const g of genreNames(it).slice(0, 3)) {
    const G = W.genres[g] || (W.genres[g] = { sec: 0, m: {} });
    G.sec += sec; G.m[mk] = (G.m[mk] || 0) + sec;
  }
}
const _st = new Map();   // anahtar → { t, at }
let _stDirty = 0;
function statTick(key, ctx, t, d) {
  if (!key || !isFinite(t)) return;
  const now = Date.now(), p = _st.get(key);
  _st.set(key, { t, at: now });
  if (!p) return;
  const dt = t - p.t, wall = (now - p.at) / 1000;
  if (dt <= 0 || dt > wall + 3 || dt > 120) return;   // ileri sarma ya da duraklama sayılmaz
  const W = wstats();
  statAdd(W, ctx && !ctx.live ? ctx.it : null, ctx && ctx.type, ctx && ctx.title, dt, now, ctx && ctx.ep != null);
  if (ctx && ctx.live) { const id = 'live:' + (ctx.title || ''); const e = W.items[id] || (W.items[id] = { title: ctx.title || 'Canlı TV', type: 'live', sec: 0, m: {} }); e.sec += dt; e.last = now; const mk = dayKey(now).slice(0, 7); e.m[mk] = (e.m[mk] || 0) + dt; }
  if (now - _stDirty > 15000) { _stDirty = now; store.set('wstats', W); }
  else { clearTimeout(statTick._t); statTick._t = setTimeout(() => store.set('wstats', W), 16000); }
}

const fmtDur = s => { s = Math.round(s / 60); const h = Math.floor(s / 60), m = s % 60; return h ? `${h} sa${m ? ' ' + m + ' dk' : ''}` : `${m} dk`; };
const fmtH = s => (s / 3600).toLocaleString('tr-TR', { maximumFractionDigits: s < 36000 ? 1 : 0 });
function renderStats() {
  const box = document.getElementById('statBox'); if (!box) return;
  const W = wstatsAll(), now = new Date(), mk = dayKey().slice(0, 7);
  const lastMk = dayKey(new Date(now.getFullYear(), now.getMonth() - 1, 15)).slice(0, 7);
  const sumWhere = f => Object.entries(W.days).filter(([k]) => f(k)).reduce((a, [, v]) => a + v, 0);
  const month = sumWhere(k => k.startsWith(mk)), lastMonth = sumWhere(k => k.startsWith(lastMk));
  const wk0 = new Date(now); wk0.setHours(0, 0, 0, 0); wk0.setDate(wk0.getDate() - ((wk0.getDay() + 6) % 7));   // pazartesi
  const week = sumWhere(k => new Date(k + 'T12:00') >= wk0), total = sumWhere(() => true);
  let streak = 0; for (let d = new Date(now); W.days[dayKey(d)] > 300 || (streak === 0 && dayKey(d) === dayKey()); d.setDate(d.getDate() - 1)) { if (W.days[dayKey(d)] > 300) streak++; else if (dayKey(d) !== dayKey()) break; }
  if (total < 60) { box.innerHTML = `<div class="empty">Henüz istatistik yok. Vitrin'de izlediğin her dakika burada toplanır: bu ay kaç saat izlediğin, en sevdiğin türler, en çok izlediğin dizi.</div>`; return; }

  // son 30 gün
  const days = []; for (let i = 29; i >= 0; i--) { const d = new Date(now); d.setDate(d.getDate() - i); days.push({ d, v: W.days[dayKey(d)] || 0 }); }
  const dmax = Math.max(1800, ...days.map(x => x.v));
  // türler ve yapımlar (bu ay; bu ay boşsa tüm zamanlar)
  const scope = month > 600 ? 'm' : 'all', val = o => scope === 'm' ? (o.m && o.m[mk]) || 0 : o.sec;
  const genres = Object.entries(W.genres).map(([g, o]) => ({ g, v: val(o) })).filter(x => x.v > 60).sort((a, b) => b.v - a.v).slice(0, 6);
  const gmax = Math.max(1, ...genres.map(x => x.v));
  const items = Object.values(W.items).map(o => Object.assign({ v: val(o) }, o)).filter(x => x.v > 60);
  const top = t => items.filter(x => x.type === t).sort((a, b) => b.v - a.v).slice(0, 5);
  const series = top('tv'), films = top('movie');
  const hmax = Math.max(1, ...W.hours), peak = W.hours.indexOf(Math.max(...W.hours));
  const diff = lastMonth > 600 ? Math.round((month - lastMonth) / lastMonth * 100) : null;
  const monthName = now.toLocaleDateString('tr-TR', { month: 'long' });
  const img = o => o.posterUrl || (o.poster ? IMG + 'w185' + o.poster : '');
  const itemRow = (o, i) => `<div class="strow"><span class="strk">${i + 1}</span><div class="stpo" style="${img(o) ? `background-image:url('${esc(img(o))}')` : ''}"></div>
    <div class="stin"><b>${esc(o.title)}</b><span>${fmtDur(o.v)}</span></div><i class="stbar"><b style="width:${(o.v / (series[0] || films[0] || o).v * 100).toFixed(1)}%"></b></i></div>`;
  const C = ['#e8b84a', '#ff5e6c', '#7c8cff', '#3fc8a0', '#c77dff', '#5ab0ff'];

  box.innerHTML = `
  <div class="stcards">
    <div class="stc big"><span>${esc(monthName.charAt(0).toLocaleUpperCase('tr-TR') + monthName.slice(1))} ayında</span><b>${fmtH(month)}<small> saat</small></b>
      <em>${diff == null ? 'izleme' : diff >= 0 ? `geçen aydan %${diff} fazla` : `geçen aydan %${-diff} az`}</em></div>
    <div class="stc"><span>Bu hafta</span><b>${fmtH(week)}<small> sa</small></b></div>
    <div class="stc"><span>Seri</span><b>${streak}<small> gün</small></b><em>${streak > 1 ? 'üst üste izledin' : 'her gün izle, seri büyüsün'}</em></div>
    <div class="stc"><span>Toplam</span><b>${fmtH(total)}<small> sa</small></b><em>${Object.keys(W.items).length} yapım</em></div>
  </div>
  <div class="stgrid">
    <section class="stp wide"><h3>Son 30 gün</h3>
      <div class="stdays">${days.map(x => `<div class="sd${dayKey(x.d) === dayKey() ? ' today' : ''}" title="${x.d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} · ${fmtDur(x.v)}"><b style="height:${Math.max(x.v ? 3 : 0, x.v / dmax * 100).toFixed(1)}%"></b></div>`).join('')}</div>
      <div class="staxis"><span>${days[0].d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}</span><span>bugün</span></div></section>
    <section class="stp"><h3>En sevdiğin türler <small>${scope === 'm' ? 'bu ay' : 'tüm zamanlar'}</small></h3>
      ${genres.length ? genres.map((g, i) => `<div class="stg"><span>${esc(g.g)}</span><i><b style="width:${(g.v / gmax * 100).toFixed(1)}%;background:${C[i % C.length]}"></b></i><em>${fmtDur(g.v)}</em></div>`).join('') : '<p class="stno">Tür bilgisi olan bir yapım izleyince burada görünür.</p>'}</section>
    <section class="stp"><h3>Ne zaman izliyorsun</h3>
      <div class="sthrs">${W.hours.map((v, h) => `<div title="${String(h).padStart(2, '0')}:00 · ${fmtDur(v)}"><b style="height:${(v / hmax * 100).toFixed(1)}%"></b></div>`).join('')}</div>
      <div class="staxis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
      <p class="stno">En çok <b>${String(peak).padStart(2, '0')}:00–${String((peak + 1) % 24).padStart(2, '0')}:00</b> arası izliyorsun.</p></section>
    <section class="stp"><h3>En çok izlediğin diziler <small>${scope === 'm' ? 'bu ay' : 'tüm zamanlar'}</small></h3>${series.length ? series.map(itemRow).join('') : '<p class="stno">Henüz dizi yok.</p>'}</section>
    <section class="stp"><h3>En çok izlediğin filmler <small>${scope === 'm' ? 'bu ay' : 'tüm zamanlar'}</small></h3>${films.length ? films.map(itemRow).join('') : '<p class="stno">Henüz film yok.</p>'}</section>
  </div>
  <p class="stfoot">${W.bf ? 'İlk rakamlar izleme geçmişinden tahmin edildi; bundan sonrası dakikası dakikasına sayılır. ' : ''}İleri sarılan ve duraklatılan süre sayılmaz.</p>`;
}

/* ================= televizyona gönder (DLNA) ================= */
const _cw = new Map(); let _crid = 0;
function castCall(op, o = {}) {
  return new Promise((res, rej) => {
    if (!host) return rej(new Error('Yalnızca Vitrin uygulamasında'));
    const rid = String(++_crid);
    _cw.set(rid, { res, rej });
    host.postMessage('cast:' + JSON.stringify(Object.assign({ op, rid }, o)));
    setTimeout(() => { if (_cw.delete(rid)) rej(new Error('Televizyon yanıt vermedi')); }, op === 'list' ? 40000 : 35000);
  });
}
let _devs = null;
async function castDevices(fresh) {
  if (_devs && !fresh && Date.now() - _devs.at < 60000 && _devs.list.length) return _devs.list;
  let list = [];
  for (let i = 0; i < 2 && !list.length; i++) { const r = await castCall('list'); list = (r.devices || []).filter(d => d && d.id); }   // ilk arama boş dönebilir
  _devs = { at: Date.now(), list };
  return list;
}

let CAST = null;   // { dev, ctx, key, title, t, d, paused, lost }
async function castTo(dev, src) {
  toast(`📺 ${dev.name} — gönderiliyor…`);
  try {
    await castCall('play', { id: dev.id, url: src.url, ua: src.ua || '', ref: src.ref || '', time: Math.max(0, (src.t || 0) - 3) });
  } catch (e) { toast('Gönderilemedi: ' + e.message); return false; }
  CAST = { dev, ctx: src.ctx, key: src.ctx && src.ctx.key, title: src.title, t: src.t || 0, d: src.d || 0, paused: false, fails: 0 };
  _st.delete('cast:' + CAST.key);
  castBar(); castPoll();
  toast(`📺 ${dev.name} üzerinde oynatılıyor`);
  return true;
}
const hms = s => { const p = String(s || '').split(':').map(Number); return p.length === 3 && p.every(isFinite) ? p[0] * 3600 + p[1] * 60 + p[2] : NaN; };
async function castPoll() {
  const C = CAST; if (!C) return;
  clearTimeout(castPoll._t);
  try {
    const r = (await castCall('status', { id: C.dev.id })).r || {};
    if (C !== CAST) return;
    const t = hms(r.relTime), d = hms(r.trackDuration);
    C.fails = 0;
    if (isFinite(d) && d > 0) C.d = d;
    if (isFinite(t)) {
      if (t !== C.t) C.paused = false;
      C.t = t;
      if (C.key && C.d) { savePos(C.key, C.t, C.d); if (C.ctx) track(C.ctx, C.t, C.d); }
      statTick('cast:' + C.key, C.ctx, C.t, C.d);
    }
    if (C.d && C.t >= C.d - 3) { castEnd('Bitti'); return; }
  } catch { if (C === CAST && ++C.fails >= 4) { castEnd('Televizyonla bağlantı kesildi'); return; } }
  castBarDraw();
  if (C === CAST) castPoll._t = setTimeout(castPoll, 2000);
}
function castEnd(msg) {
  const C = CAST; CAST = null; clearTimeout(castPoll._t);
  const b = document.getElementById('castbar'); if (b) b.remove();
  if (C && msg) toast('📺 ' + msg);
  if (C && C.ctx && current === 'home') { const r = document.getElementById('cwRow'); r && continueRow(r.parentNode, r); }
}
function castBar() {
  let B = document.getElementById('castbar');
  if (!B) { B = document.createElement('div'); B.id = 'castbar'; document.body.appendChild(B); }
  B.innerHTML = `<div class="cbi"><span class="cbtv">📺</span><div><b id="cbT"></b><span id="cbS"></span></div></div>
    <div class="cbp" id="cbP"><i><b id="cbF"></b></i><span id="cbTm"></span></div>
    <div class="cbb"><button data-c="b">−30</button><button data-c="pp" id="cbPP" class="pri">❚❚</button><button data-c="f">+30</button><button data-c="stop" title="Televizyonda durdur">■</button><button data-c="pc" title="Bilgisayarda devam et">Bilgisayarda izle</button></div>`;
  B.onclick = async e => {
    const C = CAST, b = e.target.closest('[data-c]'); if (!C || !b) return;
    const c = b.dataset.c, seek = s => { C.t = Math.max(0, Math.min(C.d || 1e9, s)); castBarDraw(); return castCall('seek', { id: C.dev.id, time: C.t }).catch(err => toast(err.message)); };
    if (c === 'b') seek(C.t - 30);
    else if (c === 'f') seek(C.t + 30);
    else if (c === 'pp') { C.paused = !C.paused; castBarDraw(); castCall(C.paused ? 'pause' : 'play2', { id: C.dev.id }).catch(err => toast(err.message)); }
    else if (c === 'stop') { castCall('stop', { id: C.dev.id }).catch(() => {}); castEnd('Televizyonda durduruldu'); }
    else if (c === 'pc') {   // bilgisayarda kaldığı yerden
      castCall('stop', { id: C.dev.id }).catch(() => {});
      castEnd('');
      if (C.ctx && C.ctx.id) { const st = await sourcesFor(C.ctx), x = choose(st.items, prevOf(C.x)); x ? playStream(x, C.ctx) : openSources(C.ctx); }
      else if (C.ctx && C.ctx.src) openPlayer(C.ctx.src, C.ctx.title, C.ctx.sub, null);
    }
  };
  $('#cbP', B).onclick = e => { const C = CAST; if (!C || !C.d) return; const r = e.currentTarget.getBoundingClientRect(); C.t = (e.clientX - r.left) / r.width * C.d; castBarDraw(); castCall('seek', { id: C.dev.id, time: C.t }).catch(err => toast(err.message)); };
  castBarDraw();
}
function castBarDraw() {
  const C = CAST, B = document.getElementById('castbar'); if (!C || !B) return;
  B.querySelector('#cbT').textContent = C.title || '';
  B.querySelector('#cbS').textContent = C.dev.name + (C.paused ? ' · duraklatıldı' : '');
  B.querySelector('#cbF').style.width = (C.d ? Math.min(100, C.t / C.d * 100) : 0) + '%';
  B.querySelector('#cbTm').textContent = fmtTime(C.t) + (C.d ? ' / ' + fmtTime(C.d) : '');
  B.querySelector('#cbPP').textContent = C.paused ? '▶' : '❚❚';
}

// cihaz seçici (Vitrin penceresinde)
function pickDevice() {
  return new Promise(res => {
    const D = document.createElement('div'); D.id = 'castpick';
    D.innerHTML = `<div class="cpbox"><div class="cph"><b>Televizyona gönder</b><button class="mclose" data-x>×</button></div>
      <p class="cpn">Aynı Wi-Fi / ağdaki akıllı televizyonlar (DLNA) aranıyor…</p><div class="cpl"><div class="cpsp"></div></div>
      <div class="cpf"><button class="btn sec sm" data-r>Yeniden ara</button></div></div>`;
    document.body.appendChild(D);
    const done = v => { D.remove(); document.removeEventListener('keydown', key, true); res(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(null); } };
    document.addEventListener('keydown', key, true);
    const load = fresh => {
      D.querySelector('.cpl').innerHTML = '<div class="cpsp"></div>';
      castDevices(fresh).then(L => {
        if (!D.isConnected) return;
        D.querySelector('.cpn').textContent = L.length ? 'Bir cihaz seç:' : '';
        D.querySelector('.cpl').innerHTML = L.length ? L.map((d, i) => `<button class="cpd" data-i="${i}"><span>📺</span><b>${esc(d.name || 'Televizyon')}</b><em>${esc(d.model || d.type || '')}</em></button>`).join('')
          : `<div class="cpe"><b>Televizyon bulunamadı</b><ul><li>Televizyon açık ve bilgisayarla aynı ağda olmalı.</li><li>Televizyonda DLNA / “ekran paylaşımı / medya oynatıcı” açık olmalı (Samsung: AllShare, LG: SmartShare, Sony/Philips/Android TV: genelde hazır).</li><li>Windows Güvenlik Duvarı Vitrin'e izin sorduysa “Özel ağlar”a izin ver.</li></ul></div>`;
        D.querySelectorAll('.cpd').forEach(b => b.onclick = () => done(L[+b.dataset.i]));
      }, e => { if (D.isConnected) D.querySelector('.cpl').innerHTML = `<div class="cpe"><b>Aranamadı</b><p>${esc(e.message)}</p></div>`; });
    };
    D.onclick = e => { if (e.target === D || e.target.closest('[data-x]')) done(null); else if (e.target.closest('[data-r]')) load(true); };
    load(false);
  });
}
// kaynaklar listesindeki 📺 düğmesi
async function castStream(x, ctx) {
  if (!host || !CAPS.engine) return toast('Televizyona göndermek için Vitrin\'in torrent motoru gerekiyor');
  const dev = await pickDevice(); if (!dev) return;
  let url;
  try { url = x.kind === 'torrent' ? await resolveTorrent(x, ctx) : x.kind === 'url' ? x.s.url : null; }
  catch (e) { return toast(e.message); }
  if (!url) return toast('Bu kaynak televizyona gönderilemez');
  closeSources();
  const h = x.headers || {}, pick = k => h[k] || h[k.toLowerCase()] || '', pos = getPos(ctx.key);
  castTo(dev, { url, ua: pick('User-Agent'), ref: pick('Referer'), ctx, title: ctx.title + (ctx.sub ? ' — ' + ctx.sub : ''), t: pos ? pos.t : 0, d: pos ? pos.d : 0 })
    .then(ok => { if (ok) CAST.x = x; });
}
// oynatıcıdaki "TV'ye gönder" düğmesi: cihaz listesi oynatıcının içinde açılır
let _castMenu = null;
async function onMpvCast(m) {
  const ctx = m && ctxOf(m.key); if (!NOW || NOW.key !== m.key || !NOW.url) return osd(m && m.key, 'Bu yayın televizyona gönderilemez', 3000);
  osd(m.key, 'Televizyonlar aranıyor…', 8000);
  let L;
  try { L = await castDevices(); } catch (e) { return osd(m.key, 'Aranamadı: ' + e.message, 4000); }
  if (!L.length) return osd(m.key, 'Ağda televizyon bulunamadı\nTV açık ve aynı ağda mı? DLNA açık mı?', 6000);
  _castMenu = { key: m.key, list: L, t: m.t, d: m.d, url: NOW.url, hdr: NOW.hdr || {}, x: NOW.x, ctx: ctx || NOW.ctx };
  host.postMessage('mpvmenu:' + JSON.stringify({ key: m.key, kind: 'cast', items: JSON.stringify(L.map(d => `📺  ${d.name || 'Televizyon'}${d.model ? '  ·  ' + d.model : ''}`)) }));
}
{
  const pick0 = onPick;
  onPick = function (m) {
    if (m && m.kind === 'cast') {
      const M = _castMenu; if (!M || M.key !== m.key) return;
      const dev = M.list[(+m.i) - 1]; if (!dev) return;
      osd(m.key, `📺 ${dev.name} — gönderiliyor…`, 4000);
      return castTo(dev, { url: M.url, ua: M.hdr.ua, ref: M.hdr.ref, ctx: M.ctx, title: (M.ctx && M.ctx.title || '') + (M.ctx && M.ctx.sub ? ' — ' + M.ctx.sub : ''), t: M.t, d: M.d })
        .then(ok => { if (ok) { CAST.x = M.x; host.postMessage('mpvquit'); } });
    }
    return pick0(m);
  };
  const ex0 = extrasMsg;
  extrasMsg = function (m) {
    const j = p => { try { return JSON.parse(m.slice(p.length)); } catch { return null; } };
    if (m.startsWith('cast:')) { const r = j('cast:'), w = r && _cw.get(r.rid); if (w) { _cw.delete(r.rid); r.ok ? w.res(r) : w.rej(new Error(r.err || 'hata')); } return true; }
    if (m.startsWith('mpvcast:')) { onMpvCast(j('mpvcast:')); return true; }
    return ex0(m);
  };
}

document.head.insertAdjacentHTML('beforeend', `<style>
/* istatistikler */
.stcards{display:grid;grid-template-columns:1.6fr 1fr 1fr 1fr;gap:14px;margin:4px 0 18px}
.stc{background:linear-gradient(160deg,#1c1c26,#14141c);border:1px solid #ffffff0f;border-radius:18px;padding:18px 20px;display:flex;flex-direction:column;gap:4px;min-width:0}
.stc span{font-size:12.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--tx3)}
.stc b{font-size:34px;font-weight:800;letter-spacing:-.5px;line-height:1.1}
.stc b small{font-size:15px;font-weight:600;color:var(--tx2);letter-spacing:0}
.stc em{font-style:normal;font-size:13px;color:var(--tx2)}
.stc.big{background:radial-gradient(120% 140% at 0% 0%,#e8b84a33,transparent 60%),linear-gradient(160deg,#22202a,#15141c);border-color:#e8b84a33}
.stc.big b{font-size:46px;color:#f3cf72}
.stgrid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.stp{background:#15151dcc;border:1px solid #ffffff0c;border-radius:18px;padding:18px 20px;min-width:0}
.stp.wide{grid-column:1/-1}
.stp h3{margin:0 0 14px;font-size:15px;font-weight:800}
.stp h3 small{font-weight:600;color:var(--tx3);font-size:12.5px;margin-left:6px}
.stdays{display:flex;align-items:flex-end;gap:5px;height:150px}
.stdays .sd{flex:1;height:100%;display:flex;align-items:flex-end;border-radius:6px;background:#ffffff06}
.stdays .sd b{display:block;width:100%;border-radius:6px;background:linear-gradient(#ff5e6c,#e8b84a);opacity:.85;transition:opacity .15s}
.stdays .sd:hover b,.stdays .sd.today b{opacity:1}
.stdays .sd.today{outline:1px solid #e8b84a66;outline-offset:2px}
.staxis{display:flex;justify-content:space-between;font-size:12px;color:var(--tx3);margin-top:8px}
.stg{display:grid;grid-template-columns:110px 1fr 70px;align-items:center;gap:12px;margin:9px 0;font-size:14px}
.stg span{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stg i{height:10px;border-radius:6px;background:#ffffff0d;overflow:hidden}.stg i b{display:block;height:100%;border-radius:6px}
.stg em{font-style:normal;color:var(--tx2);font-size:12.5px;text-align:right}
.sthrs{display:flex;align-items:flex-end;gap:3px;height:110px}
.sthrs div{flex:1;height:100%;display:flex;align-items:flex-end;background:#ffffff05;border-radius:4px}
.sthrs b{display:block;width:100%;border-radius:4px;background:#7c8cff}
.stno{color:var(--tx2);font-size:13.5px;margin:12px 0 0}.stno b{color:var(--tx1,#fff)}
.strow{display:grid;grid-template-columns:22px 42px 1fr 90px;align-items:center;gap:12px;margin:8px 0}
.strk{font-weight:800;color:var(--tx3);text-align:center}
.stpo{width:42px;height:62px;border-radius:8px;background:#22222c center/cover}
.stin{min-width:0}.stin b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.stin span{font-size:12.5px;color:var(--tx2)}
.stbar{height:6px;border-radius:4px;background:#ffffff0d;overflow:hidden}.stbar b{display:block;height:100%;background:#e8b84a;border-radius:4px}
.stfoot{color:var(--tx3);font-size:12.5px;margin-top:16px;text-align:center}
@media (max-width:1100px){.stcards{grid-template-columns:1fr 1fr}.stgrid{grid-template-columns:1fr}}
/* televizyona gönder */
#castpick{position:fixed;inset:0;z-index:300;background:#05050acc;backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center}
.cpbox{width:min(460px,92vw);background:#16161f;border:1px solid #ffffff14;border-radius:20px;padding:20px 22px;box-shadow:0 30px 80px #000a}
.cph{display:flex;align-items:center;justify-content:space-between}.cph b{font-size:18px}
.cph .mclose{position:static}
.cpn{color:var(--tx2);font-size:13.5px;margin:6px 0 12px}
.cpl{display:flex;flex-direction:column;gap:8px;min-height:60px}
.cpd{display:grid;grid-template-columns:34px 1fr;grid-template-rows:auto auto;column-gap:10px;text-align:left;padding:12px 14px;border-radius:14px;border:1px solid #ffffff12;background:#1e1e29;color:inherit;cursor:pointer;font:inherit}
.cpd:hover{border-color:#e8b84a88;background:#252532}
.cpd span{grid-row:1/3;font-size:24px;align-self:center}.cpd b{font-size:15px}.cpd em{font-style:normal;font-size:12.5px;color:var(--tx3)}
.cpe b{display:block;margin:4px 0 6px}.cpe ul{margin:0;padding-left:18px;color:var(--tx2);font-size:13px;line-height:1.55}.cpe p{color:var(--tx2);font-size:13px}
.cpf{display:flex;justify-content:flex-end;margin-top:14px}
.cpsp{width:28px;height:28px;margin:14px auto;border-radius:50%;border:3px solid #ffffff1a;border-top-color:#e8b84a;animation:cpsp 1s linear infinite}
@keyframes cpsp{to{transform:rotate(360deg)}}
#castbar{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:250;display:flex;align-items:center;gap:18px;padding:12px 16px;border-radius:20px;
  background:#16161ff2;border:1px solid #e8b84a40;box-shadow:0 18px 50px #000b;backdrop-filter:blur(10px);width:min(900px,94vw)}
.cbi{display:flex;align-items:center;gap:10px;min-width:0;flex:0 1 260px}.cbtv{font-size:26px}
.cbi div{min-width:0}.cbi b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cbi span{font-size:12px;color:var(--tx3)}
.cbp{flex:1;display:flex;align-items:center;gap:10px;cursor:pointer;min-width:120px}
.cbp i{flex:1;height:6px;border-radius:4px;background:#ffffff14;overflow:hidden}.cbp i b{display:block;height:100%;background:#ff5e6c}
.cbp span{font-size:12.5px;color:var(--tx2);white-space:nowrap;font-variant-numeric:tabular-nums}
.cbb{display:flex;gap:6px}
.cbb button{border:0;border-radius:12px;padding:8px 11px;background:#ffffff12;color:#fff;font:700 13px 'Segoe UI',sans-serif;cursor:pointer}
.cbb button:hover{background:#ffffff22}.cbb button.pri{background:#e8b84a;color:#0b0b10}
.sact button[data-x="cast"]{font-size:15px}
</style>`);
