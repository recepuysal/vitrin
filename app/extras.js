/* Vitrin — hesaplar ve ekstralar.
 * Stremio hesabından eklenti alma, Trakt (izleme geçmişi ve scrobble), anime ve IMDb dışı kimlikler (eklenti "meta"sı),
 * eklentilerde arama, oynatıcı içi kaynak/bölüm menüsü, resmî ücretsiz kaynaklar ve canlı TV için Vitrin oynatıcısı,
 * telefondan kumanda, senkron klasörü, stremio:// bağlantıları, güncellemeler.
 * addons.js'ten sonra, ana betikten önce yüklenir: yalnızca tanımlar.
 */

/* ---------- CORS'suz API'ler: exe üzerinden (api.strem.io, api.trakt.tv, api.github.com) ---------- */
const _hw = new Map(); let _hn = 0;
function hostHttp(method, url, headers = {}, body) {
  const b = body == null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  if (!host) return fetch(url, { method, headers, body: method === 'GET' ? undefined : b }).then(async r => ({ status: r.status, body: await r.text() }));
  return new Promise((res, rej) => {
    const id = 'h' + (++_hn);
    _hw.set(id, res);
    host.postMessage('http:' + JSON.stringify({ id, method, url, headers, body: b }));
    setTimeout(() => { if (_hw.delete(id)) rej(new Error('Sunucu yanıt vermedi')); }, 35000);
  });
}
const hjson = r => { try { return JSON.parse(r.body); } catch { return null; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isSer = ctx => !!ctx && (ctx.type === 'series' || ctx.type === 'anime' || ctx.ep != null);

// addons.js'teki onHostMsg tanımadığı mesajları buraya verir
function extrasMsg(m) {
  const j = p => { try { return JSON.parse(m.slice(p.length)); } catch { return null; } };
  if (m.startsWith('httpres:')) { const r = j('httpres:'), f = r && _hw.get(r.id); if (f) { _hw.delete(r.id); f(r); } return true; }
  if (m.startsWith('mpvmenu:')) { onMenu(j('mpvmenu:')); return true; }
  if (m.startsWith('mpvpick:')) { onPick(j('mpvpick:')); return true; }
  if (m.startsWith('install:')) { onInstallLink(m.slice(8)); return true; }
  if (m.startsWith('proto:')) { CAPS.proto = m.slice(6) === 'on'; const s = document.getElementById('protoSw'); if (s) s.checked = CAPS.proto; return true; }
  if (m.startsWith('remote:')) { onRemote(j('remote:')); return true; }
  if (m.startsWith('syncdir:')) { SET.syncDir = m.slice(8); applySettings(); syncNow(true); renderSyncInfo(); return true; }
  if (m.startsWith('syncdata:')) { onSyncData(j('syncdata:')); return true; }
  if (m.startsWith('updstatus:')) { onUpdStatus(m.slice(10)); return true; }
  return false;
}

/* ---------- küçük onay penceresi ---------- */
function askDialog(title, text, ok = 'Tamam') {
  return new Promise(res => {
    const D = document.createElement('div'); D.id = 'ask';
    D.innerHTML = `<div class="abox"><b>${esc(title)}</b><p>${esc(text)}</p><div class="btns"><button class="btn pri sm" data-r="1">${esc(ok)}</button><button class="btn sec sm" data-r="0">Vazgeç</button></div></div>`;
    document.body.appendChild(D);
    const done = v => { D.remove(); document.removeEventListener('keydown', key, true); res(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(false); } else if (e.key === 'Enter') done(true); };
    document.addEventListener('keydown', key, true);
    D.onclick = e => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); else if (e.target === D) done(false); };
    D.querySelector('[data-r="1"]').focus();
  });
}

/* ================= Stremio hesabından eklentiler ================= */
const STREMIO_API = 'https://api.strem.io/api/';
async function stremioImport(email, password) {
  const H = { 'Content-Type': 'application/json' };
  const lj = hjson(await hostHttp('POST', STREMIO_API + 'login', H, { type: 'Login', email, password, facebook: false }));
  const key = lj && lj.result && lj.result.authKey;
  if (!key) throw new Error('Giriş başarısız' + (lj && lj.error ? ': ' + (lj.error.message || lj.error) : ''));
  let list;
  try {
    const aj = hjson(await hostHttp('POST', STREMIO_API + 'addonCollectionGet', H, { type: 'AddonCollectionGet', authKey: key, update: true }));
    list = aj && aj.result && aj.result.addons;
  } finally { hostHttp('POST', STREMIO_API + 'logout', H, { type: 'Logout', authKey: key }).catch(() => {}); }   // oturumu hemen kapat, anahtar saklanmaz
  if (!Array.isArray(list)) throw new Error('Eklenti listesi alınamadı');
  const L = addonsGet(); let added = 0;
  for (const x of list) {
    const url = x.transportUrl, m = x.manifest;
    if (!url || !m || !/^https?:\/\//.test(url) || /\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) || !Array.isArray(m.resources)) continue;   // Stremio'nun yerel eklentileri
    if (L.some(a => a.url === url || a.manifest.id === m.id)) continue;
    // resmî eklentilerin (Cinemeta vb.) katalogları ana sayfayı TMDB satırlarıyla kalabalıklaştırmasın
    L.push({ url, manifest: slimManifest(m), on: true, home: !(x.flags && x.flags.official), t: Date.now() });
    added++;
  }
  addonsSave(); _scache.clear();
  return { added, total: list.length };
}

/* ================= anime ve IMDb dışı kimlikler: eklentinin kendi "meta"sı ================= */
const yearOf = s => (String(s || '').match(/\d{4}/) || [''])[0];
function metaItem(m, a, ctype) {
  return { id: m.id, type: ctype === 'movie' ? 'movie' : 'tv', title: m.name || m.id, poster: null, backdrop: null,
    posterUrl: m.poster || '', backdropUrl: m.background || m.poster || '', vote: parseFloat(m.imdbRating) || 0, date: yearOf(m.releaseInfo || m.year || m.released),
    genres: [], meta: { url: a.url, type: ctype } };
}
// katalog / arama sonucu: IMDb kimlikliler TMDB sayfasına, diğerleri eklentinin kendi sayfasına
async function metasToItems(metas, a, ctype, max = 20) {
  const L = (metas || []).slice(0, max);
  const out = await runPool(L, 4, m => {
    const tt = String(m.imdb_id || m.id || '').split(':')[0];
    if (lite()) return m.id ? metaItem(m, /^tt\d+$/.test(tt) ? CM : a, ctype) : null;   // anahtarsız: TMDB eşlemesi yok
    return /^tt\d+$/.test(tt) ? imdbToItem(tt, ctype) : m.id ? metaItem(m, a, ctype) : null;
  });
  return out.filter(Boolean).filter(x => !(SET.hideSeen && isSeen(x)));
}
const _metaCache = new Map();
async function loadMeta(it) {
  const type = it.meta.type, id = it.id, ck = type + ':' + id;
  if (_metaCache.has(ck)) return _metaCache.get(ck);
  const own = addonsGet().filter(a => a.url === it.meta.url);
  const cands = [...own, ...addonsFor('meta', type, id).filter(a => a.url !== it.meta.url)].filter(a => a.on !== false && supports(a.manifest, 'meta', type, id));
  if (/^tt\d+/.test(id) && !cands.some(a => a.url === CINEMETA)) cands.push(CM);   // IMDb kimlikleri için her zaman Cinemeta (lite.js)
  for (const a of cands) {
    try { const j = await afetch(resUrl(a, 'meta', type, id), { timeout: 20000 }); if (j && j.meta) { metaClean(j.meta); j.meta._addon = a.manifest.name; _metaCache.set(ck, j.meta); return j.meta; } } catch {}
  }
  return null;
}
// Eklentiden gelen sezon/bölüm numaraları sayfaya doğrudan yazılıyor: yalnızca sayı kalsın (kötü niyetli eklenti HTML sokamasın)
function metaClean(m) {
  const num = x => { if (x == null || x === '') return undefined; const n = Number(x); return Number.isFinite(n) ? n : undefined; };
  if (!Array.isArray(m.videos)) { if (m.videos != null) m.videos = []; return m; }
  m.videos = m.videos.filter(v => v && typeof v === 'object');
  for (const v of m.videos) { v.season = num(v.season); v.episode = num(v.episode); v.number = num(v.number); if (v.id != null) v.id = String(v.id); }
  return m;
}
const vidSort =(a, b) => ((a.season ?? 0) - (b.season ?? 0)) || ((a.episode ?? a.number ?? 0) - (b.episode ?? b.number ?? 0)) || String(a.released || '').localeCompare(String(b.released || ''));
const vidEp = v => v.episode ?? v.number;
function metaEpCtx(base, v, metaName) {
  const sn = v.season ?? 1, ep = vidEp(v);
  return Object.assign({}, base, { id: v.id, sn, ep, sub: ep != null ? `${sn}. Sezon ${ep}. Bölüm` : (v.title || v.name || ''), epName: v.title || v.name || '',
    key: ep != null ? `tv:${base.it.id}:${sn}:${ep}` : 'm:' + v.id, title: metaName || base.title, official: null, _done: false, _pre: false });
}
async function nextMetaEp(ctx) {
  const meta = await loadMeta(ctx.it); if (!meta || !meta.videos) return null;
  const vids = meta.videos.slice().sort(vidSort), i = vids.findIndex(v => v.id === ctx.id), v = vids[i + 1];
  if (i < 0 || !v || (v.released && new Date(v.released) > new Date())) return null;
  return metaEpCtx(ctx, v);
}

async function openAddonMeta(it) {
  const M = $('#modal'), B = $('#mbox');
  mstack.push({ k: 'i', it });
  M.classList.add('on'); document.body.style.overflow = 'hidden'; M.scrollTop = 0;
  B.innerHTML = `<div class="mhead skel"></div><div class="mbody" style="height:300px"></div>`;
  const meta = await loadMeta(it);
  if (!meta) { B.innerHTML = `<div class="mbody" style="padding:40px"><button class="mclose" id="mx">×</button>Bu yapımın bilgisi eklentiden alınamadı.</div>`; $('#mx').onclick = closeDetail; return; }
  const type = it.meta.type, full = Object.assign({}, it, { title: meta.name || it.title, posterUrl: meta.poster || it.posterUrl, backdropUrl: meta.background || it.backdropUrl, date: yearOf(meta.releaseInfo || meta.released) || it.date });
  const vids = (meta.videos || []).slice().sort(vidSort);
  const isMovie = type === 'movie' || vids.length <= 1;
  const base = { type, title: full.title, it: slim(full), backdrop: full.backdropUrl, olang: '' };
  const movieCtx = isMovie ? Object.assign({}, base, vids.length === 1 ? { id: vids[0].id } : { id: meta.id || it.id }, { sub: full.date, key: 'm:' + (meta.id || it.id) }) : null;
  const canStream = c => addonsFor('stream', type, c.id).length > 0;
  const cast = (meta.cast || []).slice(0, 12), dir = (meta.director || []).join(', ');
  B.innerHTML = `<div class="mhead" id="mh" style="background-image:url('${esc(full.backdropUrl)}')"><button class="mclose" id="mx">×</button>
      <div class="mtitle"><h2>${esc(full.title)}</h2>${meta._addon ? `<div class="tag">${esc(meta._addon)} eklentisinden</div>` : ''}</div></div>
    <div class="mbody">
      <div class="meta">${full.vote ? `<span class="star">★ ${full.vote.toFixed(1)}</span><span class="dot"></span>` : ''}<span>${esc(meta.releaseInfo || full.date || '')}</span>
        ${meta.runtime ? `<span class="dot"></span><span>${esc(meta.runtime)}</span>` : ''}${!isMovie ? `<span class="dot"></span><span>${vids.length} bölüm</span>` : ''}</div>
      <div class="btns" style="margin-top:18px">
        ${movieCtx && canStream(movieCtx) ? `<button class="btn srcb" id="mSrc">▶&nbsp; Kaynaklar</button>` : ''}
        <button class="btn sec" id="mList">${inList(full) ? '✓ Listemde' : '+ Listem'}</button>
        <button class="btn sec ${isSeen(full) ? 'on' : ''}" id="mSeen">${isSeen(full) ? '✓ İzledim' : 'İzledim'}</button>
        
      </div>
      <div class="mgrid"><div>
          <div class="genres">${(meta.genres || meta.genre || []).map(g => `<span>${esc(typeof trGenre === 'function' ? trGenre(g) : g)}</span>`).join('')}</div>
          <p class="ov">${esc(meta.description || 'Özet yok.')}</p></div>
        <div class="side">${dir ? `<div><b>Yönetmen</b><br>${esc(dir)}</div>` : ''}${cast.length ? `<div><b>Oyuncular</b><br>${cast.map(esc).join(', ')}</div>` : ''}
          ${meta.country ? `<div><b>Ülke</b><br>${esc(meta.country)}</div>` : ''}</div></div>
      <div id="mEps"></div></div>`;
  $('#mx').onclick = closeDetail;
  continueDetail(full);
  if ($('#mSrc')) $('#mSrc').onclick = () => openSources(movieCtx);
  $('#mList').onclick = e => { toggleList(full); e.target.textContent = inList(full) ? '✓ Listemde' : '+ Listem'; };
  $('#mSeen').onclick = e => { toggleSeen(full); e.target.textContent = isSeen(full) ? '✓ İzledim' : 'İzledim'; e.target.classList.toggle('on', isSeen(full)); };
  addBack();
  if (isMovie) return;
  // bölümler: sezonlara göre
  const seasons = [...new Set(vids.map(v => v.season ?? 1))];
  const today = new Date();
  $('#mEps').innerHTML = `<h3 style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">Bölümler ${seasons.length > 1 ? `<span class="seg" id="sseg">${seasons.map((s, i) => `<button data-s="${s}" class="${i === 0 ? 'on' : ''}">${s === 0 ? 'Özel' : s + '. Sezon'}</button>`).join('')}</span>` : ''}</h3><div class="eplist" id="eplist"></div>`;
  const show = sn => {
    const L = vids.filter(v => (v.season ?? 1) === sn);
    $('#eplist').innerHTML = L.map((v, i) => { const fut = v.released && new Date(v.released) > today, c = metaEpCtx(base, v);
      return `<div class="ep${fut ? ' future' : ''}" data-i="${i}"><div class="es" style="${v.thumbnail ? `background-image:url('${esc(v.thumbnail)}')` : ''}"><span>▶</span>${vidEp(v) != null ? epBadge(it.id, c.sn, c.ep) : ''}</div>
        <div class="et"><b>${vidEp(v) != null ? vidEp(v) + '. ' : ''}${esc(v.title || v.name || '')}</b><span>${v.released ? new Date(v.released).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</span>
        <p>${esc(String(v.overview || v.description || '').slice(0, 180))}</p></div></div>`; }).join('') || '<div class="empty">Bölüm yok.</div>';
    $('#eplist').querySelectorAll('.ep:not(.future)').forEach(r => r.onclick = () => openSources(metaEpCtx(base, L[+r.dataset.i], full.title)));
  };
  if ($('#sseg')) $('#sseg').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('#sseg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); show(+b.dataset.s); };
  show(seasons.find(s => s > 0) ?? seasons[0]);
  if ($('#sseg')) $('#sseg').querySelectorAll('button').forEach(x => x.classList.toggle('on', +x.dataset.s === (seasons.find(s => s > 0) ?? seasons[0])));
}

/* ================= eklentilerde arama ================= */
const typeTR = t => t === 'movie' ? 'Filmler' : t === 'anime' ? 'Anime' : 'Diziler';
function addonSearch(q, root) {
  const cats = [];
  for (const a of addonsGet()) {
    if (a.on === false) continue;
    for (const c of a.manifest.catalogs || []) {
      if (!['movie', 'series', 'anime'].includes(c.type)) continue;
      if ((c.extra || []).some(e => e.name === 'search') || (c.extraSupported || []).includes('search')) cats.push({ a, c });
    }
  }
  for (const { a, c } of cats.slice(0, 10))
    addRow(root, esc(c.name || c.id) + ' · ' + typeTR(c.type), esc(a.manifest.name) + ' eklentisinde', async () => {
      const j = await afetch(`${addonBase(a.url)}/catalog/${c.type}/${encodeURIComponent(c.id)}/search=${encodeURIComponent(q)}.json`, { timeout: 20000 });
      return metasToItems(j.metas, a, c.type);
    });
}

/* ================= oynatıcı içi menü (Vitrin oynatıcısında TAB / E) ================= */
let _menu = null;
async function episodeChoices(ctx) {
  if (ctx.it && ctx.it.meta) {
    const meta = await loadMeta(ctx.it); if (!meta) return [];
    const vids = (meta.videos || []).slice().sort(vidSort), i = Math.max(0, vids.findIndex(v => v.id === ctx.id));
    return vids.slice(Math.max(0, i - 30), i + 120).filter(v => !v.released || new Date(v.released) <= new Date()).map(v => ({ ctx: metaEpCtx(ctx, v) }));
  }
  const d = await api(`/tv/${ctx.it.id}`), today = new Date().toISOString().slice(0, 10), out = [];
  const seasons = (d.seasons || []).filter(s => s.season_number > 0 && s.episode_count > 0 && s.season_number >= ctx.sn).slice(0, 2);
  for (const s of seasons) {
    const sd = await api(`/tv/${ctx.it.id}/season/${s.season_number}`).catch(() => null);
    for (const e of (sd && sd.episodes) || []) if (!e.air_date || e.air_date <= today) out.push({ ctx: epCtx(ctx, s.season_number, e.episode_number, e.name) });
  }
  return out;
}
async function onMenu(m) {
  const ctx = m && ctxOf(m.key); if (!ctx || !host) return;
  let list = [], items = [];
  if (m.kind === 'sources' && ctx.id) {
    const st = await sourcesFor(ctx);
    list = arrange(st.items).filter(canPlay).map(x => ({ x, ctx }));
    items = list.map(({ x }) => `${x.kind === 'torrent' ? '[T] ' : ''}${qLabel(x.q)} · ${x.head}${x.size ? ' · ' + fmtSize(x.size) : ''}${x.tr ? ' · TR' : ''}${NOW && NOW.x && NOW.x.s === x.s ? '   ◀ şu an' : ''}`);
  } else if (m.kind === 'episodes' && isSer(ctx) && ctx.it) {
    const epw = store.get('epw', {})[String(ctx.it.id)] || [];
    list = await episodeChoices(ctx).catch(() => []);
    items = list.map(({ ctx: c }) => `${c.sn}×${String(c.ep).padStart(2, '0')}  ${c.epName || ''}${epw.includes(c.sn + ':' + c.ep) ? '  ✓' : ''}${c.key === ctx.key ? '   ◀ şu an' : ''}`);
  }
  _menu = { key: m.key, kind: m.kind, list };
  host.postMessage('mpvmenu:' + JSON.stringify({ key: m.key, kind: m.kind, items: JSON.stringify(items) }));
}
async function onPick(m) {
  if (!m || !_menu || _menu.key !== m.key || _menu.kind !== m.kind) return;
  const e = _menu.list[(+m.i) - 1]; if (!e) return;
  _cd = null;
  if (m.kind === 'sources') return playStream(e.x, e.ctx);   // konum kaydedildiği için aynı yerden sürer
  osd(m.key, e.ctx.sub + ' hazırlanıyor…', 3000);
  const st = await sourcesFor(e.ctx), x = choose(st.items, prevOf(NOW && NOW.x));
  x ? playStream(x, e.ctx) : osd(m.key, 'Bu bölüm için kaynak bulunamadı', 4000);
}

/* ================= resmî ücretsiz kaynaklar ve canlı TV → Vitrin oynatıcısı ================= */
// free.js'teki openPlayer önce buraya sorar; true dönerse Vitrin oynatıcısı devraldı
function routeFree(src, title, sub, key, info) {
  if (info) NOW = { x: null, ctx: Object.assign({ title, sub, key }, info), key };   // "izlemeye devam et" için
  if (src._noMpv || playMode() !== 'mpv' || !['live', 'direct', 'archive'].includes(src.kind)) return false;
  const go = (url, k, ref) => {
    if (!info) NOW = { x: null, ctx: { title, sub, key: k, live: src.kind === 'live', src }, key: k };
    const pos = src.kind === 'live' ? null : getPos(k);
    const c = NOW.ctx;
    host.postMessage('mpv:' + JSON.stringify({ url, key: k, title: title + (sub ? ' — ' + sub : ''), start: pos ? pos.t : 0, ref: ref || '', ua: '', alang: '', slang: '', sid: 'auto', cache: mpvCacheArg(),
      info: JSON.stringify(Object.assign(mpvInfo(c, null), { title, sub: sub || '', series: !!info && isSer(c) && !c.live })) }));
    mpvAfter(c, null, url, { ref: ref || '' });
  };
  if (src.kind === 'live') { go(src.url, 'live:' + title, src.ref); return true; }
  if (src.kind === 'direct') { const f = (src.files && src.files[0]) || { url: src.url }; go(f.url, key); return true; }
  iaFiles(src.id).then(r => {   // Internet Archive: en iyi dosya + altyazıları
    if (!r.files.length) return toast('Bu kayıtta oynatılabilir video yok');
    go(r.files[0].url, key);
    if (r.subs.length) host.postMessage('mpvsubs:' + JSON.stringify({ key, pref: SET.subLang ?? 'tur', subs: r.subs.map(s => ({ url: s.url, lang: s.lang === 'tr' ? 'tur' : s.lang === 'en' ? 'eng' : s.lang, title: s.name })) }));
  }, () => { src._noMpv = true; openPlayer(src, title, sub, key, info); });
  return true;
}
// tarayıcı oynatıcısındaki ücretsiz kaynaklar da konum ve "devam et" bildirsin
function trackVideo(v, key) {
  if (!key || !NOW || NOW.key !== key) return;
  let last = 0;
  v.addEventListener('timeupdate', () => { const n = Date.now(); if (n - last > 5000 && v.duration) { last = n; onPos({ key, t: v.currentTime, d: v.duration }); } });
  v.addEventListener('ended', () => onEnd({ key, t: v.duration, d: v.duration }));
}

/* ================= Trakt ================= */
const TRAKT = 'https://api.trakt.tv';
const traktGet = () => store.get('trakt', {});
const traktHeaders = t => ({ 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': t.cid, ...(t.token ? { Authorization: 'Bearer ' + t.token } : {}) });
async function traktToken(body) {
  const t = traktGet();
  const r = await hostHttp('POST', TRAKT + '/oauth/token', { 'Content-Type': 'application/json' }, Object.assign({ client_id: t.cid, client_secret: t.secret, redirect_uri: 'urn:ietf:wg:oauth:2.0:oob' }, body));
  const j = hjson(r); if (r.status !== 200 || !j) throw new Error('Trakt oturumu yenilenemedi');
  store.set('trakt', Object.assign(t, { token: j.access_token, refresh: j.refresh_token, exp: (j.created_at + j.expires_in) * 1000 }));
}
async function tk(method, path, body) {
  let t = traktGet(); if (!t.token) throw new Error('Trakt bağlı değil');
  if (t.exp && Date.now() > t.exp - 864e5) { await traktToken({ refresh_token: t.refresh, grant_type: 'refresh_token' }); t = traktGet(); }
  const r = await hostHttp(method, TRAKT + path, traktHeaders(t), body);
  return { status: r.status, json: hjson(r) };
}
async function traktConnect(cid, secret, onCode) {
  const r = await hostHttp('POST', TRAKT + '/oauth/device/code', { 'Content-Type': 'application/json' }, { client_id: cid });
  const c = hjson(r); if (!c || !c.device_code) throw new Error('Client ID geçersiz');
  onCode(c);
  const until = Date.now() + c.expires_in * 1000;
  while (Date.now() < until) {
    await sleep((c.interval || 5) * 1000);
    const t = await hostHttp('POST', TRAKT + '/oauth/device/token', { 'Content-Type': 'application/json' }, { code: c.device_code, client_id: cid, client_secret: secret });
    if (t.status === 200) { const j = hjson(t); store.set('trakt', { cid, secret, token: j.access_token, refresh: j.refresh_token, exp: (j.created_at + j.expires_in) * 1000 }); return; }
    if (t.status === 400 || t.status === 429) continue;   // kullanıcı henüz onaylamadı / yavaşla
    throw new Error(t.status === 418 ? 'İzin reddedildi' : t.status === 410 || t.status === 404 ? 'Kodun süresi doldu' : 'Bağlanamadı (' + t.status + ')');
  }
  throw new Error('Kodun süresi doldu, tekrar dene');
}
function traktBody(ctx) {
  if (!ctx || !ctx.it || ctx.live) return null;
  const ids = ctx.it.meta ? (/^tt\d+$/.test(ctx.it.id) ? { imdb: ctx.it.id } : null) : { tmdb: +ctx.it.id };   // TMDB ya da IMDb kimliği olanlar
  if (!ids) return null;
  return isSer(ctx) ? { show: { ids }, episode: { season: ctx.sn, number: ctx.ep } } : { movie: { ids } };
}
// izlemeye başlayınca/bitince Trakt'a bildir; %80 üstü "izlendi" sayılır
function scrobble(kind, ctx, pct) {
  if (!traktGet().token) return;
  const b = traktBody(ctx); if (!b) return;
  tk('POST', '/scrobble/' + kind, Object.assign(b, { progress: Math.round(Math.max(0, Math.min(100, pct || 0)) * 10) / 10 })).catch(() => {});
}
async function traktImport() {
  const [m, s] = await Promise.all([tk('GET', '/sync/watched/movies'), tk('GET', '/sync/watched/shows')]);
  let nm = 0, ne = 0;
  for (const x of m.json || []) { const id = x.movie && x.movie.ids && x.movie.ids.tmdb; if (id && !seen.includes('movie:' + id)) { seen.push('movie:' + id); nm++; } }
  const epw = store.get('epw', {});
  for (const x of s.json || []) {
    const id = x.show && x.show.ids && x.show.ids.tmdb; if (!id) continue;
    const set = new Set(epw[id] || []);
    for (const se of x.seasons || []) for (const e of se.episodes || []) { const t = se.number + ':' + e.number; if (!set.has(t)) { set.add(t); ne++; } }
    epw[id] = [...set];
  }
  store.set('seen', seen); store.set('epw', epw);
  return { nm, ne };
}

/* ================= stremio:// bağlantıları ================= */
async function onInstallLink(u) {
  let url; try { url = addonUrl(u); if (!new URL(url).host) throw 0; } catch { return toast('Bu bağlantı bir eklenti değil'); }
  if (!await askDialog('Eklenti kurulsun mu?', url, 'Kur')) return;
  try { const m = await addonInstall(url); _scache.clear(); toast(m.name + ' kuruldu'); if (current === 'settings') renderAddonList(); }
  catch (e) { toast(e.message || 'Kurulamadı'); }
}

/* ================= telefondan kumanda ================= */
let REMOTE = { on: false, url: '' };
function onRemote(r) {
  if (!r) return;
  REMOTE = r;
  const i = document.getElementById('rmInfo'), s = document.getElementById('rmSw');
  if (s) s.checked = r.on;
  if (i) i.innerHTML = r.on ? `Telefonun aynı Wi-Fi'deyse tarayıcısında aç:<br><code class="big">${esc(r.url)}</code>` : 'Telefonun tarayıcısından oynatmayı, sesi ve altyazıyı yönet. Açınca bir adres ve PIN gösterilir.';
  if (SET.remoteOn !== r.on) { SET.remoteOn = r.on; applySettings(); }
}

/* ================= senkron klasörü (OneDrive, Dropbox, Google Drive…) ================= */
// Birleştirme ekleyerek çalışır: bir cihazda silinen, diğerinde varsa geri gelebilir.
const syncName = () => (ME() && (ME().email || ME().name)) || 'vitrin';
let _syncLast = '', _syncT;
function syncNow(manual) {
  if (!host || !SET.syncDir) return manual && toast('Önce bir senkron klasörü seç');
  host.postMessage('syncread:' + JSON.stringify({ dir: SET.syncDir, name: syncName() }));
}
function syncPayload() {
  const cw = store.get('cw', []), pos = {};
  for (const e of cw) { try { const p = localStorage.getItem('pos.' + e.key); if (p) pos[e.key] = JSON.parse(p); } catch {} }
  // izleme istatistiği cihaz başına: her cihaz kendi payını yazar, ötekileri olduğu gibi taşır (toplam iki kez sayılmaz)
  const ws = Object.assign({}, store.get('wstatsOther', {})); try { ws[deviceId()] = wstats(); } catch {}
  return { app: 'vitrin-sync', v: 1, mylist: myList, seen, epw: store.get('epw', {}), hist: store.get('hist', []), cw, addons: addonsGet(), pos, watched, wstats: ws, gone: store.get('gone', {}), listGone: store.get('listGone', {}), seenGone: store.get('seenGone', {}), seenAt: store.get('seenAt', {}) };
}
function deviceId() { let d = localStorage.getItem('deviceId'); if (!d) { d = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem('deviceId', d); } return d; }
function mergeSync(r) {
  if (r.wstats && typeof r.wstats === 'object') { const o = Object.assign({}, store.get('wstatsOther', {})); for (const d in r.wstats) if (d !== deviceId() && r.wstats[d] && r.wstats[d].days) o[d] = r.wstats[d]; store.set('wstatsOther', o); }
  // çıkarma kayıtları: iki taraftakinin en yenisi geçerli
  const mx = (a, b) => { const o = Object.assign({}, a); for (const x in b || {}) o[x] = Math.max(o[x] || 0, +b[x] || 0); return o; };
  const lg = mx(store.get('listGone', {}), r.listGone), sg = mx(store.get('seenGone', {}), r.seenGone), sa = mx(store.get('seenAt', {}), r.seenAt);
  store.set('listGone', lg); store.set('seenGone', sg); store.set('seenAt', sa);
  for (const it of r.mylist || []) if (it && !inList(it)) myList.push(it);
  myList = myList.filter(it => !(lg[k(it)] && (it.at || 0) <= lg[k(it)]));
  seen = [...new Set([...seen, ...(r.seen || [])])].filter(x => !(sg[x] && (sa[x] || 0) <= sg[x]));
  const epw = store.get('epw', {}); for (const s in r.epw || {}) epw[s] = [...new Set([...(epw[s] || []), ...r.epw[s]])];
  const byAt = (a, b) => (b.at || 0) - (a.at || 0);
  const hk = h => h.key || h.it.type + ':' + h.it.id;
  const hist = [...store.get('hist', []), ...(r.hist || [])].filter(h => h && h.it).sort(byAt).filter((h, i, A) => A.findIndex(x => hk(x) === hk(h)) === i).slice(0, 300);
  const cw = [...store.get('cw', []), ...(r.cw || [])].sort(byAt).filter((e, i, A) => A.findIndex(x => x.key === e.key || (e.show && x.show === e.show)) === i).slice(0, 24);
  const L = addonsGet(); for (const a of r.addons || []) if (a && a.url && a.manifest && !L.some(x => x.url === a.url)) L.push(a);
  for (const key in r.pos || {}) if (!localStorage.getItem('pos.' + key)) try { localStorage.setItem('pos.' + key, JSON.stringify(r.pos[key])); } catch {}
  store.set('mylist', myList); store.set('seen', seen); store.set('epw', epw); store.set('hist', hist); store.set('cw', cw); addonsSave();
  watchedMerge(r.watched);
  // başka cihazda kaldırılan "İzledim" işareti İzlediklerim'den de kalksın (oynatılmışsa Yarım kalanlar'a döner)
  let wc = false;
  watched = watched.filter(x => { const g = sg[k(x)]; if (!g || !x.done || (x.at || 0) > g) return true; wc = true; if (x.played) { x.done = false; return true; } return false; });
  if (wc) store.set('watched', watched);
  if (r.gone && typeof r.gone === 'object') { const g = store.get('gone', {}); for (const x in r.gone) g[x] = Math.max(g[x] || 0, +r.gone[x] || 0); store.set('gone', g); }
  goneApply();
}
function onSyncData(r) {
  if (!r || !r.ok) return toast('Senkron klasörüne ulaşılamadı');
  let remote = null; try { remote = r.text ? JSON.parse(r.text) : null; } catch {}
  if (remote && remote.app === 'vitrin-sync') mergeSync(remote);
  const out = JSON.stringify(syncPayload());
  if (out !== _syncLast) { _syncLast = out; host.postMessage('syncwrite:' + JSON.stringify({ dir: SET.syncDir, name: syncName(), text: out })); }
  SET.syncAt = Date.now(); applySettings(); renderSyncInfo();
}
function renderSyncInfo() {
  const i = document.getElementById('syInfo'); if (!i) return;
  i.innerHTML = SET.syncDir ? `<code>${esc(SET.syncDir)}</code>${SET.syncAt ? ' · son eşitleme ' + new Date(SET.syncAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : ''}`
    : 'Listem, izlediklerin, kaldığın yerler ve eklentiler bu klasördeki dosyayla eşitlenir. Bulut klasörü (OneDrive vb.) seçersen bütün bilgisayarların aynı kalır.';
}

/* ================= güncellemeler ================= */
// GitHub Releases'teki son sürüm (v1.2.3 etiketi) kurulu sürümle (app/version.txt) karşılaştırılır. Yeniyse paket
// arka planda indirilip hazırlanır (exe: 'upddl:'); Vitrin kapanınca ya da "Yeniden başlat"la penceresiz kurulur.
// UPD.state: '' | 'dl' (indiriliyor, pct) | 'prep' (hazırlanıyor) | 'ready' (kurulmayı bekliyor) | 'fail'
let UPD = null;
const verCmp = (a, b) => { const x = String(a).split('.').map(n => parseInt(n) || 0), y = String(b).split('.').map(n => parseInt(n) || 0); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const UPD_REPO = 'recepuysal/vitrin';
const GH = { Accept: 'application/vnd.github+json' };
let _updManual = false;
async function checkUpdate(manual) {
  if (!host) { if (manual) toast('Güncelleme yalnızca masaüstü uygulamasında'); return; }
  if (UPD && ['dl', 'prep', 'ready'].includes(UPD.state)) { if (manual) toast(UPD.state === 'ready' ? `Vitrin ${UPD.ver} kurulmaya hazır` : `Vitrin ${UPD.ver} indiriliyor`); return renderUpd(); }
  const cur = CAPS.version || 'dev';
  try {
    if (manual) { UPD = Object.assign(UPD || {}, { busy: true }); renderUpd(); }
    const r = await hostHttp('GET', `https://api.github.com/repos/${UPD_REPO}/releases/latest`, GH), j = hjson(r);
    if (!j || !j.tag_name) throw new Error(r && r.status === 404 ? 'henüz yayınlanmış sürüm yok' : 'GitHub yanıt vermedi');
    const ver = j.tag_name.replace(/^v/i, ''), asset = (j.assets || []).find(a => /^Vitrin-.*-win64\.zip$/i.test(a.name));
    UPD = { ver, date: j.published_at, url: asset ? asset.browser_download_url : '', size: asset ? asset.size : 0,
      newer: cur === 'dev' || verCmp(ver, cur) > 0, log: [], state: '' };
    if (UPD.newer) {
      // neler değişti: sürüm notlarının madde satırları, yoksa iki etiket arasındaki commit başlıkları
      UPD.log = String(j.body || '').split('\n').map(s => s.trim()).filter(s => /^[-*] /.test(s)).map(s => s.slice(2).replace(/ by @\S+ in \S+$/, '')).slice(0, 12);
      if (!UPD.log.length && cur !== 'dev') try {
        const c = hjson(await hostHttp('GET', `https://api.github.com/repos/${UPD_REPO}/compare/v${cur}...${j.tag_name}`, GH));
        UPD.log = ((c && c.commits) || []).map(x => (x.commit.message || '').split('\n')[0]).filter(t => !/^README/i.test(t)).reverse().slice(0, 12);
      } catch {}
      if (!UPD.url) {   // hazır paket yok: etiketin kaynağı arka planda derlenir
        const t = hjson(await hostHttp('GET', `https://api.github.com/repos/${UPD_REPO}/commits/${j.tag_name}`, GH));
        if (t && t.sha) UPD.sha = t.sha; else UPD.newer = false;
      }
    }
    if (UPD.newer) {
      if (CAPS.updready === ver) onUpdStatus('ready:' + ver);
      else if (SET.autoUpd !== false || manual) { _updManual = manual; startUpdDownload(); if (manual) toast(`Vitrin ${ver} bulundu, arka planda indiriliyor`); }
      else if (!manual) toast(`Vitrin ${ver} çıktı — Ayarlar › Hakkında`);
    } else if (manual) toast(`Vitrin güncel (${cur})`);
  } catch (e) { UPD = Object.assign(UPD || {}, { busy: false }); if (manual) toast('Güncelleme denetlenemedi: ' + e.message); }
  renderUpd();
}
function startUpdDownload() {
  if (!UPD || !UPD.newer || !(UPD.url || UPD.sha)) return;
  UPD.state = 'dl'; UPD.pct = 0; UPD.busy = false;
  host.postMessage('upddl:' + JSON.stringify(UPD.url ? { url: UPD.url, version: UPD.ver } : { sha: UPD.sha, version: UPD.ver }));
  renderUpd();
}
function onUpdStatus(s) {
  if (!UPD) UPD = { newer: true, log: [], state: '' };
  if (s.startsWith('progress:')) { UPD.state = 'dl'; UPD.pct = +s.slice(9) || 0; }
  else if (s === 'prepare') UPD.state = 'prep';
  else if (s.startsWith('ready:')) { UPD.ver = s.slice(6); UPD.newer = true; UPD.state = 'ready'; updBanner(); }
  else if (s === 'fail') { UPD.state = 'fail'; if (_updManual) toast('Güncelleme indirilemedi, internet bağlantını kontrol et'); }
  renderUpd();
}
const fmtDay = d => { try { return new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return ''; } };
const mb = n => n ? Math.round(n / 1048576) + ' MB' : '';
function renderUpd() {
  const i = document.getElementById('upInfo'), b = document.getElementById('upGo'), c = document.getElementById('upChk'), L = document.getElementById('upLog'), P = document.getElementById('upBar');
  if (!i) return;
  const cur = CAPS.version || 'dev', st = UPD ? UPD.state : '';
  let txt = `Kurulu sürüm: ${cur}`, btn = '';
  if (UPD && UPD.busy) txt += ' · denetleniyor…';
  else if (st === 'dl') txt += ` · Vitrin ${UPD.ver} arka planda indiriliyor… %${UPD.pct || 0}${UPD.size ? ' / ' + mb(UPD.size) : ''}`;
  else if (st === 'prep') txt += ` · Vitrin ${UPD.ver} hazırlanıyor…`;
  else if (st === 'ready') { txt += ` · Vitrin ${UPD.ver} hazır. Vitrin'i kapattığında kendiliğinden kurulur, ya da şimdi yeniden başlat.`; btn = 'Yeniden başlat'; }
  else if (UPD && UPD.newer) { txt += ` · yeni sürüm: ${UPD.ver}${UPD.date ? ' (' + fmtDay(UPD.date) + (UPD.size ? ', ' + mb(UPD.size) : '') + ')' : ''}${st === 'fail' ? ' · indirilemedi' : ''}`; btn = st === 'fail' ? 'Tekrar dene' : `${UPD.ver} sürümünü indir`; }
  else if (UPD && UPD.ver) txt += ' · güncel';
  i.textContent = txt;
  if (b) { b.style.display = btn ? '' : 'none'; b.textContent = btn; }
  if (c) c.style.display = ['dl', 'prep', 'ready'].includes(st) ? 'none' : '';
  if (P) { P.style.display = st === 'dl' || st === 'prep' ? '' : 'none'; P.firstElementChild.style.width = (st === 'prep' ? 100 : (UPD && UPD.pct) || 0) + '%'; P.classList.toggle('prep', st === 'prep'); }
  if (L) L.innerHTML = UPD && UPD.newer && UPD.log ? UPD.log.map(t => `<li>${esc(t)}</li>`).join('') : '';
}
function updRestart() { if (UPD && UPD.state === 'ready') { toast('Vitrin güncelleniyor…'); host.postMessage('updapply'); } }
// güncelleme hazır olunca sağ altta küçük bildirim (sürüm başına bir kez; "Sonra" → kapanışta kurulur)
function updBanner() {
  if (!UPD || UPD.state !== 'ready' || document.getElementById('updBan') || updBanner.shown === UPD.ver) return;
  updBanner.shown = UPD.ver;
  document.body.insertAdjacentHTML('beforeend', `<div id="updBan"><img src="logo.svg" alt=""><div class="ut"><b>Vitrin ${esc(UPD.ver)} hazır</b>
    <span>Yeni sürüm indirildi. Yeniden başlatınca birkaç saniyede kurulur; şimdi istemezsen Vitrin'i kapattığında kurulur.</span>
    <div class="ub"><button class="btn pri sm" id="ubGo">Yeniden başlat</button><button class="btn sec sm" id="ubLater">Sonra</button></div></div></div>`);
  const ban = document.getElementById('updBan'), close = () => { ban.classList.remove('on'); setTimeout(() => ban.remove(), 250); };
  requestAnimationFrame(() => ban.classList.add('on'));
  document.getElementById('ubGo').onclick = () => { close(); updRestart(); };
  document.getElementById('ubLater').onclick = close;
}

/* ================= ayarlar: Hesaplar ve Cihazlar ================= */
function extrasSettingsHTML() {
  const t = traktGet();
  return `<section class="sblock" id="s-acc"><h2>Hesaplar</h2>${cloudSettingsHTML()}
      <div class="srow"><div class="lab"><b>Stremio hesabından eklentileri al</b><span>Stremio'da kurulu eklentilerinin hepsi tek seferde gelir. Şifren yalnızca bu giriş için kullanılır, kaydedilmez.</span></div><button class="btn sec sm" id="stOpen">Giriş yap</button></div>
      <div class="pwbox" id="stBox"><input id="stMail" type="email" placeholder="Stremio e-postası" autocomplete="off"><input id="stPw" type="password" placeholder="Şifre"><button class="btn pri sm" id="stGo">Eklentileri al</button></div>
      <div class="srow"><div class="lab"><b>Trakt</b><span id="tkInfo">${t.token ? 'Bağlı. İzlediğin film ve bölümler Trakt\'a işleniyor (%80 üstü "izlendi" sayılır).' : 'İzleme geçmişini Trakt\'la eşitle. trakt.tv/oauth/applications adresinde bir uygulama oluştur (Redirect URI: urn:ietf:wg:oauth:2.0:oob), Client ID ve Secret\'ı buraya yapıştır.'}</span></div>
        ${t.token ? '<button class="btn sec sm" id="tkImp">İzlediklerimi içe al</button><button class="btn danger sm" id="tkOff">Bağlantıyı kes</button>' : '<button class="btn sec sm" id="tkOpen">Bağlan</button>'}</div>
      <div class="pwbox" id="tkBox"><input id="tkId" placeholder="Client ID" value="${esc(t.cid || '')}" spellcheck="false"><input id="tkSec" type="password" placeholder="Client Secret" value="${esc(t.secret || '')}"><button class="btn pri sm" id="tkGo">Bağlan</button></div>
    </section>
    <section class="sblock" id="s-dev"><h2>Cihazlar</h2>
      <div class="srow"><div class="lab"><b>Telefondan kumanda</b><span id="rmInfo"></span></div><label class="switch"><input type="checkbox" id="rmSw" ${REMOTE.on ? 'checked' : ''} ${host ? '' : 'disabled'}><i></i></label></div>
      <div class="srow"><div class="lab"><b>Senkron klasörü</b><span id="syInfo"></span></div>
        <button class="btn sec sm" id="syPick" ${host ? '' : 'disabled'}>Klasör seç</button>${SET.syncDir ? '<button class="btn sec sm" id="syNow">Şimdi eşitle</button><button class="btn danger sm" id="syOff">Kapat</button>' : ''}</div>
      <div class="srow"><div class="lab"><b>stremio:// bağlantılarını Vitrin açsın</b><span>Eklenti sitelerindeki "Install" düğmesi eklentiyi doğrudan Vitrin'e kurar. Bilgisayarda Stremio varsa bu bağlantıları artık o değil Vitrin açar; kapatınca Stremio'ya geri verilir.</span></div>
        <label class="switch"><input type="checkbox" id="protoSw" ${CAPS.proto ? 'checked' : ''} ${host ? '' : 'disabled'}><i></i></label></div>
    </section>`;
}
function aboutUpdateHTML() {
  return `<div class="srow"><div class="lab"><b>Güncellemeler</b><span id="upInfo"></span><div id="upBar" class="upbar" style="display:none"><i></i></div><ul id="upLog" class="uplog"></ul></div><button class="btn sec sm" id="upChk">Güncellemeleri denetle</button><button class="btn pri sm" id="upGo" style="display:none"></button></div>
        <div class="srow"><div class="lab"><b>Güncellemeleri kendiliğinden indir</b><span>Yeni sürüm çıkınca arka planda iner, Vitrin'i kapattığında kurulur. Seni bölmez.</span></div><label class="switch"><input type="checkbox" id="upAuto" ${SET.autoUpd !== false ? 'checked' : ''} ${host ? '' : 'disabled'}><i></i></label></div>`;
}
function extrasSettingsBind(V) {
  onRemote(REMOTE); renderSyncInfo(); renderUpd(); cloudSettingsBind();
  $('#stOpen').onclick = () => $('#stBox').classList.toggle('on');
  $('#stGo').onclick = async e => {
    const b = e.target, mail = $('#stMail').value.trim(), pw = $('#stPw').value;
    if (!mail || !pw) return toast('E-posta ve şifreyi yaz');
    b.disabled = true; b.textContent = 'Alınıyor…';
    try { const r = await stremioImport(mail, pw); $('#stPw').value = ''; toast(r.added ? `${r.added} eklenti eklendi` : 'Yeni eklenti yok — hepsi zaten kurulu'); renderAddonList(); $('#stBox').classList.remove('on'); }
    catch (err) { toast(err.message || 'Alınamadı'); }
    finally { b.disabled = false; b.textContent = 'Eklentileri al'; }
  };
  if ($('#tkOpen')) $('#tkOpen').onclick = () => $('#tkBox').classList.toggle('on');
  $('#tkGo').onclick = async e => {
    const cid = $('#tkId').value.trim(), sec = $('#tkSec').value.trim(), b = e.target;
    if (!cid || !sec) return toast('Client ID ve Secret gerekli');
    b.disabled = true; b.textContent = 'Bekleniyor…';
    try {
      await traktConnect(cid, sec, c => {
        $('#tkInfo').innerHTML = `<b>${esc(c.verification_url)}</b> adresinde şu kodu gir: <code class="big">${esc(c.user_code)}</code>`;
        window.open(c.verification_url, '_blank');
      });
      toast('Trakt bağlandı'); traktImport().then(r => toast(`Trakt: ${r.nm} film, ${r.ne} bölüm içe alındı`)).catch(() => {});
      settings();
    } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Bağlan'; }
  };
  if ($('#tkImp')) $('#tkImp').onclick = async () => { try { const r = await traktImport(); toast(`Trakt: ${r.nm} film, ${r.ne} bölüm içe alındı`); } catch (e) { toast(e.message); } };
  if ($('#tkOff')) $('#tkOff').onclick = () => { store.set('trakt', { cid: traktGet().cid, secret: traktGet().secret }); toast('Trakt bağlantısı kesildi'); settings(); };
  $('#rmSw').onchange = e => host && host.postMessage('remote:' + (e.target.checked ? 'on' : 'off'));
  $('#syPick').onclick = () => host && host.postMessage('syncpick');
  if ($('#syNow')) $('#syNow').onclick = () => syncNow(true);
  if ($('#syOff')) $('#syOff').onclick = () => { SET.syncDir = ''; SET.syncAt = 0; applySettings(); settings(); };
  $('#protoSw').onchange = e => host && host.postMessage('proto:' + (e.target.checked ? 'on' : 'off'));
  $('#upChk').onclick = () => checkUpdate(true);
  $('#upGo').onclick = () => { if (UPD && UPD.state === 'ready') updRestart(); else { _updManual = true; startUpdDownload(); } };
  $('#upAuto').onchange = e => { SET.autoUpd = e.target.checked; applySettings(); toast('Kaydedildi'); if (SET.autoUpd && UPD && UPD.newer && !UPD.state) startUpdDownload(); };
}

/* ---------- açılışta ---------- */
function extrasStart() {
  if (!host) return;
  if (SET.remoteOn) host.postMessage('remote:on');
  if (SET.syncDir) { syncNow(); clearInterval(_syncT); _syncT = setInterval(syncNow, 120000); }
  // güncellemeler: açılıştan 8 sn sonra ve açık kaldıkça 6 saatte bir; indirilip bekleyen sürüm varsa hemen haber ver
  setTimeout(() => { if (CAPS.updready) onUpdStatus('ready:' + CAPS.updready); checkUpdate(false); }, 8000);
  setInterval(() => checkUpdate(false), 6 * 36e5);
  document.head.insertAdjacentHTML('beforeend', `<style>
.uplog{margin:8px 0 0;padding-left:18px;color:var(--tx2);font-size:13px;line-height:1.6}.uplog:empty{display:none}
.upbar{height:4px;border-radius:4px;background:#ffffff14;margin-top:10px;overflow:hidden;max-width:420px}
.upbar i{display:block;height:100%;width:0;background:var(--acc);border-radius:4px;transition:width .4s}
.upbar.prep i{animation:upPulse 1.2s ease-in-out infinite}@keyframes upPulse{50%{opacity:.4}}
#updBan{position:fixed;right:22px;bottom:22px;z-index:550;display:flex;gap:14px;width:min(400px,calc(100vw - 44px));padding:18px;background:var(--bg2);border:1px solid var(--line);border-radius:16px;box-shadow:0 20px 60px #000c;opacity:0;transform:translateY(16px);transition:opacity .25s,transform .25s}
#updBan.on{opacity:1;transform:none}
#updBan img{width:42px;height:42px;flex:none}
#updBan .ut{display:flex;flex-direction:column;gap:6px;min-width:0}
#updBan b{font-size:15px}#updBan span{color:var(--tx2);font-size:13px;line-height:1.5}
#updBan .ub{display:flex;gap:8px;margin-top:6px}
</style>`);
}

document.head.insertAdjacentHTML('beforeend', `<style>
#ask{position:fixed;inset:0;z-index:600;display:grid;place-items:center;background:#000b;backdrop-filter:blur(4px)}
#ask .abox{width:min(480px,92vw);background:var(--bg2);border:1px solid var(--line);border-radius:18px;padding:26px;box-shadow:0 30px 80px #000;animation:pop .2s ease-out}
#ask b{font-size:18px}#ask p{color:var(--tx2);font-size:13.5px;margin:10px 0 20px;word-break:break-all;font-family:Consolas,monospace}
code.big{display:inline-block;font-family:Consolas,monospace;font-size:17px;color:var(--acc);background:#ffffff10;padding:6px 12px;border-radius:10px;margin-top:6px;user-select:all;word-break:break-all}
#srcs.over{z-index:450}
.page>.row{margin:40px -44px 0}
@media (max-width:700px){.page>.row{margin:30px -16px 0}}
.pl-mini{height:42px;padding:0 14px;border-radius:10px;background:#ffffff1f;font-weight:700;font-size:13.5px}
.pl-mini:hover{background:#ffffff38}
</style>`);
