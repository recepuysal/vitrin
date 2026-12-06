/* Vitrin — Stremio eklenti desteği.
 * Stremio eklenti protokolü (https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md):
 * her eklenti bir manifest.json yayınlar ve /{resource}/{type}/{id}.json isteklerine yanıt verir.
 * Vitrin bilgi ve afişleri TMDB'den aldığı için eklentilerden şunları kullanır:
 *   stream    → detay ve bölüm sayfalarında "Kaynaklar" listesi
 *   subtitles → oynatıcıda altyazı seçimi
 *   catalog   → ana sayfada eklentinin satırları (IMDb kimlikleri TMDB'de eşleştirilir)
 * Vitrin varsayılan olarak hiçbir yayın eklentisi kurmaz; ne eklenirse kullanıcının tercihidir.
 * Ana betikten önce yüklenir: yalnızca tanımlar; ana betiğin globallerini (store, SET, host, api…) çağrı anında kullanır.
 */

/* ---------- kayıtlı eklentiler (üyeye özel: UKEYS içinde 'addons') ---------- */
// [{ url, manifest, on, home, t }]
let ADDONS = null;
// ilk açılışta hazır gelen: OpenSubtitles v3 (Stremio'nun resmî altyazı eklentisi)
const addonsGet = () => {
  if (ADDONS) return ADDONS;
  ADDONS = store.get('addons', null);
  if (!ADDONS) { ADDONS = [{ url: 'https://opensubtitles-v3.strem.io/manifest.json', on: true, home: false, t: 0,
    manifest: { id: 'org.stremio.opensubtitlesv3', name: 'OpenSubtitles v3', version: '', description: 'Film ve diziler için altyazılar', logo: '', resources: ['subtitles'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [], configurable: false } }];
    store.set('addons', ADDONS); }
  // bozuk / yarım kayıtlar (bilgisi inmemiş eklenti): sayfa çökmesin; adresi olan, bilgisi sonra tazelensin
  let fixed = false;
  ADDONS = (Array.isArray(ADDONS) ? ADDONS : []).filter(a => { const ok = a && typeof a.url === 'string' && a.url; if (!ok) fixed = true; return ok; });
  // hazır gelen ikinci altyazı eklentisi: TR Altyazı (ayar istemez). Bir kez eklenir; kullanıcı kaldırırsa geri gelmez.
  if (!ADDONS.some(a => a.trAlt || /tr-altyazi\.altyazi\.workers\.dev/.test(a.url)) && !store.get('trAltOff', false)) {
    ADDONS.push({ url: 'https://tr-altyazi.altyazi.workers.dev/manifest.json', on: true, home: false, t: 0, trAlt: true,
      manifest: { id: 'com.eternal.tr-altyazi', name: 'TR Altyazı', version: '', description: 'Türkçe altyazılar: AltyaziTR (turkcealtyazi.org), YIFY ve OpenSubtitles', logo: '', resources: ['subtitles'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [], configurable: false } });
    store.set('trAltOff', true);   // bir daha kendiliğinden eklenmesin
    fixed = true;
  }
  for (const a of ADDONS) {
    if (!a.manifest || typeof a.manifest !== 'object') {
      let h = a.url; try { h = new URL(a.url).hostname; } catch {}
      a.manifest = { id: a.url, name: h, version: '', description: 'Bilgileri yükleniyor…', logo: '', resources: [], types: [], catalogs: [] };
      a.t = 0; fixed = true;
    }
    if (!Array.isArray(a.manifest.resources)) { a.manifest.resources = []; a.t = 0; fixed = true; }
    if (!Array.isArray(a.manifest.catalogs)) { a.manifest.catalogs = []; fixed = true; }
  }
  if (fixed) { store.set('addons', ADDONS); if (window.__rep) window.__rep('eklenti kayıtları onarıldı', true); }
  return ADDONS;
};
const addonsSave = () => store.set('addons', ADDONS || []);

/* ---------- hep kurulu gelen eklentiler ----------
   app/addons-preset.json (kurulum paketiyle gelen hazır liste) ve app/addons-default.json'daki eklentiler
   (kişisel dosya, GitHub'a ve sürüm paketine girmez) yeni bilgisayarda / yeni profilde kendiliğinden
   kurulur; eksilen olursa açılışta geri eklenir. Kullanıcı birini kendisi silerse silinmiş kalır
   (Ayarlar › Eklentiler › "Hazır eklentileri geri yükle" ile döner). */
let DEFAULT_ADDONS = [];
const defaultAddons = async () => {
  const read = async f => { try { const j = await (await fetch(f, { cache: 'no-store' })).json(); return (j.addons || []).filter(u => /^https:\/\//.test(u)); } catch { return []; } };
  const [pre, own] = await Promise.all([read('addons-preset.json'), read('addons-default.json')]);
  return DEFAULT_ADDONS = [...new Set([...pre, ...own])];
};
async function ensureDefaultAddons(force) {
  if (force) store.set('addonsGone', []);
  await defaultAddons();
  const gone = store.get('addonsGone', []), L = addonsGet();
  const miss = DEFAULT_ADDONS.filter(u => !gone.includes(u) && !L.some(a => a.url === u));
  let n = 0;
  const ids = store.get('addonsDefIds', {});   // adres → eklenti kimliği (yapılandırılıp adresi değişen eklentiyi tanımak için)
  for (const u of miss) {   // sırayla: liste düzeni korunsun
    try {
      if (ids[u] && L.some(a => a.manifest && a.manifest.id === ids[u])) continue;
      const m = await afetch(u, { timeout: 12000 });
      if (!m || !m.id) continue;
      ids[u] = m.id; store.set('addonsDefIds', ids);
      if (L.some(a => a.manifest && a.manifest.id === m.id)) continue;   // aynı eklenti başka (yapılandırılmış) adresle kurulu
      await addonInstall(u); n++;
    } catch {}
  }
  if (n) _scache.clear();
  if (n) {
    if (typeof current !== 'undefined' && (current === 'home' || current === 'live')) go(current);
    if (force || miss.length === DEFAULT_ADDONS.length) toast(`${n} hazır eklenti kuruldu`);
  }
  return n;
}
const addonBase = url => url.replace(/\/manifest\.json(\?.*)?$/i, '');
const ADDON_SUGGEST = [
  { url: 'https://opensubtitles-v3.strem.io/manifest.json', name: 'OpenSubtitles v3', note: 'Stremio\'nun resmî altyazı eklentisi · Türkçe altyazılar' },
];

function addonUrl(raw) {
  let u = String(raw || '').trim();
  if (/^stremio:\/\//i.test(u)) u = 'https://' + u.slice(10);
  if (!/^https?:\/\//i.test(u)) throw new Error('Adres https:// ya da stremio:// ile başlamalı');
  if (!/\/manifest\.json(\?|$)/i.test(u)) u = u.replace(/\/+$/, '') + '/manifest.json';
  return u;
}
const slimManifest = m => ({ id: m.id, name: m.name || m.id, version: m.version || '', description: m.description || '', logo: m.logo || '',
  resources: m.resources || [], types: m.types || [], idPrefixes: m.idPrefixes || null, catalogs: m.catalogs || [],
  configurable: !!(m.behaviorHints && (m.behaviorHints.configurable || m.behaviorHints.configurationRequired)) });

/* ---------- ağ: önce doğrudan, CORS engeline takılırsa exe üzerinden ---------- */
const _relayed = new Set();
async function relayHost(url) {
  if (!host) return false;
  let h; try { h = new URL(url).host; } catch { return false; }
  if (_relayed.has(h)) return false;
  _relayed.add(h);
  host.postMessage('cors:' + JSON.stringify({ url }));
  await new Promise(r => setTimeout(r, 250));   // exe'nin listeye eklemesi için
  return true;
}
async function afetch(url, opt = {}) {
  const as = opt.as || 'json', timeout = opt.timeout || 15000;
  const once = async () => {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(url, { signal: ac.signal });
      if (!r.ok) { const e = new Error('HTTP ' + r.status); e.http = true; throw e; }
      return as === 'json' ? r.json() : as === 'buf' ? r.arrayBuffer() : r.text();
    } finally { clearTimeout(t); }
  };
  try { return await once(); }
  catch (e) {
    // "Failed to fetch" = büyük ihtimalle CORS başlığı yok → exe'nin aktarıcısıyla bir kez daha
    try { if (e.name !== 'AbortError' && !e.http && await relayHost(url)) return await once(); }
    catch (e2) { e = e2; }
    if (window.__rep && (afetch._n = (afetch._n || 0) + 1) <= 40) window.__rep('ağ: ' + String(url).slice(0, 160) + ' → ' + (e.name === 'AbortError' ? 'zaman aşımı' : e.message), true);
    throw e;
  }
}

/* ---------- protokol ---------- */
function supports(m, res, type, id) {
  const r = (m.resources || []).map(x => typeof x === 'string' ? { name: x } : x).find(x => x.name === res);
  if (!r) return false;
  const types = r.types || m.types || [];
  if (types.length && !types.includes(type)) return false;
  const pre = r.idPrefixes || m.idPrefixes;
  return !(pre && pre.length && id && !pre.some(p => id.startsWith(p)));
}
const addonsFor = (res, type, id) => addonsGet().filter(a => a.on !== false && supports(a.manifest, res, type, id));
const resUrl = (a, res, type, id) => `${addonBase(a.url)}/${res}/${type}/${encodeURIComponent(id)}.json`;

async function addonInstall(raw) {
  const url = addonUrl(raw);
  const m = await afetch(url).catch(e => { throw new Error(e.name === 'AbortError' ? 'Eklenti yanıt vermedi' : 'Manifest okunamadı (' + e.message + ')'); });
  if (!m || !m.id || !Array.isArray(m.resources)) throw new Error('Bu adres bir Stremio eklentisi değil');
  const L = addonsGet(), man = slimManifest(m);
  const i = L.findIndex(a => a.url === url || a.manifest.id === m.id);
  if (i >= 0) L[i] = Object.assign(L[i], { url, manifest: man, t: Date.now() });
  else L.push({ url, manifest: man, on: true, home: true, t: Date.now() });
  addonsSave();
  return man;
}
// manifestler günde bir kez tazelenir (yeni kataloglar, sürüm)
async function addonsRefresh() {
  if (host) host.postMessage('caps');
  const L = addonsGet(); let ch = false;
  await Promise.all(L.map(async a => {
    if (Date.now() - (a.t || 0) < 864e5) return;
    try { const m = await afetch(a.url, { timeout: 10000 }); if (m && m.id) { a.manifest = slimManifest(m); a.t = Date.now(); ch = true; } } catch {}
  }));
  if (ch) addonsSave();
}

/* ---------- yayın nesnesini okumak ---------- */
function parseStream(s, a, ai, si) {
  const bh = s.behaviorHints || {};
  const text = [s.name, s.title, s.description, bh.filename].filter(Boolean).join('\n');
  const t = text.toLowerCase();
  const q = /2160p|\b4k\b|\buhd\b/.test(t) ? 2160 : /1440p|\b2k\b/.test(t) ? 1440 : /1080p|\bfhd\b/.test(t) ? 1080 : /720p|\bhd\b/.test(t) ? 720 : /\b(480p|576p|360p|sd|dvdrip)\b/.test(t) ? 480 : 0;
  let size = +bh.videoSize || 0;
  if (!size) { const m = text.match(/(\d+(?:[.,]\d+)?)\s*(gb|gib|mb|mib)\b/i); if (m) size = parseFloat(m[1].replace(',', '.')) * (/^g/i.test(m[2]) ? 1073741824 : 1048576); }
  const kind = s.url ? 'url' : s.ytId ? 'yt' : s.infoHash ? 'torrent' : s.externalUrl ? 'ext' : 'none';
  const headers = bh.proxyHeaders && bh.proxyHeaders.request || null;
  return {
    s, a, ai, si, kind, q, size, headers,
    cam: /\b(cam|camrip|hdcam|hd-?ts|telesync|tc|telecine)\b|\bts\b(?!\w)/.test(t),
    tr: /🇹🇷|\btr\b|türkçe|turkce|turkish|dublaj|\btur\b/i.test(text),
    cached: /⚡|\[(rd|ad|pm|tb|dl|ed|oc|pk|ez)\+\]|\bcached\b|\binstant\b/i.test(text),
    hdr: /\bhdr(10)?\b|dolby ?vision|\bdv\b/.test(t),
    av1: /\bav1\b|\bav01\b/.test(t),
    webReady: !bh.notWebReady && !headers,
    head: String(s.name || a.manifest.name).replace(/\s*\n\s*/g, ' · '),
    body: String(s.title || s.description || bh.filename || '').trim(),
  };
}
const PLAYABLE = { url: 0, yt: 0, ext: 1, torrent: 2, none: 3 };   // torrent, motor varsa url'lerle aynı sırada (arrange)
const qLabel = q => q >= 2160 ? '4K' : q >= 1440 ? '1440p' : q >= 1080 ? '1080p' : q >= 720 ? '720p' : q ? 'SD' : '—';
const fmtSize = b => !b ? '' : b >= 1073741824 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1048576) + ' MB';

// kişisel kurallar: Ayarlar › Oynatma
function stOpt() {
  return { sort: SET.stSort || 'quality', max: +SET.stMax || 0, hideCam: SET.stHideCam !== false, trFirst: SET.stTrFirst !== false, hideTorrent: !!SET.stHideTorrent };
}
function arrange(items, f = {}) {
  const o = stOpt();
  let L = items.filter(x => x.kind !== 'none');
  if (o.max) L = L.filter(x => !x.q || x.q <= o.max);
  if (o.hideCam) L = L.filter(x => !x.cam);
  if (o.hideTorrent) L = L.filter(x => x.kind !== 'torrent');
  if (f.q) L = L.filter(x => f.q === 'sd' ? x.q && x.q < 720 : x.q === f.q);
  if (f.tr) L = L.filter(x => x.tr);
  const key = o.sort === 'size' ? (a, b) => b.size - a.size || b.q - a.q
    : o.sort === 'addon' ? (a, b) => a.ai - b.ai || a.si - b.si
    : (a, b) => b.q - a.q || b.cached - a.cached || b.size - a.size;
  const rank = x => x.kind === 'torrent' && canTorrent() ? 0 : PLAYABLE[x.kind];
  // TV kutusu (Linux): AV1 donanımla çözülemiyor, takılır; en sona
  const slow = x => window.VITRIN_LINUX && x.av1 ? 1 : 0;
  return L.sort((a, b) => rank(a) - rank(b) || slow(a) - slow(b) || (o.trFirst ? b.tr - a.tr : 0) || key(a, b) || a.ai - b.ai || a.si - b.si);
}

/* ---------- kaynakları toplamak (10 dk bellekte) ---------- */
const _scache = new Map();
function sourcesFor(ctx, onUpdate) {
  const k = ctx.type + ':' + ctx.id, c = _scache.get(k);
  if (c && Date.now() - c.t < 600e3) {
    if (onUpdate) { if (c.pending) c.listeners.push(onUpdate); onUpdate(c); }   // hâlâ geliyorsa sonrakileri de haber ver
    return c.done;
  }
  const st = { t: Date.now(), parts: [], items: [], pending: 0, listeners: onUpdate ? [onUpdate] : [] };
  const L = addonsFor('stream', ctx.type, ctx.id), order = addonsGet();
  st.pending = L.length;
  const emit = () => st.listeners.forEach(f => { try { f(st); } catch {} });
  st.done = Promise.all(L.map(async a => {
    const ai = order.indexOf(a);
    try {
      const j = await afetch(resUrl(a, 'stream', ctx.type, ctx.id), { timeout: 30000 });
      const items = (j.streams || []).map((s, si) => parseStream(s, a, ai, si));
      st.parts.push({ a, n: items.length }); st.items.push(...items);
    } catch (e) { st.parts.push({ a, err: e.name === 'AbortError' ? 'zaman aşımı' : e.message || 'hata' }); _scache.delete(k); }
    st.pending--; emit();
  })).then(() => st);
  _scache.set(k, st);
  if (!L.length) emit();
  return st.done;
}

/* ---------- kaynak listesi (alttan açılan pencere) ---------- */
let _sctx = null;
function closeSources() { const S = document.getElementById('srcs'); if (S) S.classList.remove('on', 'over'); _sctx = null; }
// Esc: önce oynatıcı, sonra bu pencere, sonra detay (ana betiğin dinleyicisinden önce kayıtlı)
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !_sctx || (playerOpen() && !document.getElementById('srcs').classList.contains('over'))) return;
  e.preventDefault(); e.stopImmediatePropagation(); closeSources();
});

function openSources(ctx) {
  let S = document.getElementById('srcs');
  if (!S) { S = document.createElement('div'); S.id = 'srcs'; document.body.appendChild(S); S.onclick = e => { if (e.target === S) closeSources(); }; }
  _sctx = ctx;
  const f = { q: 0, tr: false };
  S.innerHTML = `<div class="sbox">
    <div class="shead" style="${ctx.backdrop ? `background-image:linear-gradient(90deg,#14141cf2 35%,#14141cb0),url('${/^https?:/.test(ctx.backdrop) ? esc(ctx.backdrop) : IMG + 'w780' + ctx.backdrop}')` : ''}">
      <div class="stt"><div class="kicker">Kaynaklar</div><b>${esc(ctx.title)}</b><span>${esc(ctx.sub || '')}</span></div>
      <button class="btn pri sm" id="sBest" disabled>▶&nbsp; En iyisini oynat</button><button class="mclose" id="sX">×</button></div>
    <div class="sbar"><span class="seg" id="sQ">${[[0, 'Hepsi'], [2160, '4K'], [1080, '1080p'], [720, '720p'], ['sd', 'SD']].map(([v, l], i) => `<button data-q="${v}" class="${i ? '' : 'on'}">${l}</button>`).join('')}</span>
      <label class="tog"><input type="checkbox" id="sTr"> Yalnızca Türkçe</label><span class="sstat" id="sStat"></span></div>
    <div class="slist" id="sList"><div class="empty" style="padding:40px 0">Eklentiler soruluyor…</div></div>
    <div class="sfoot">${ctx.official ? `<button class="btn sec sm" id="sOff">Resmî ücretsiz yayını ara</button>` : ''}
      <span>Sıralama ve filtreler: Ayarlar › Oynatma</span><button class="btn sec sm" id="sSet">Ayarlar</button></div></div>`;
  S.classList.add('on'); S.classList.toggle('over', playerOpen());   // oynatıcının üstünde de açılabilir
  $('#sX').onclick = closeSources;
  $('#sSet').onclick = () => { closeSources(); closeDetail(); go('settings'); setTimeout(() => { const x = document.getElementById('s-play'); x && x.scrollIntoView(); }, 60); };
  if (ctx.official) $('#sOff').onclick = () => { closeSources(); ctx.official(); };
  $('#sQ').onclick = e => { const b = e.target.closest('button'); if (!b) return; f.q = b.dataset.q === 'sd' ? 'sd' : +b.dataset.q; $('#sQ').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  $('#sTr').onchange = e => { f.tr = e.target.checked; draw(); };
  let st = null, view = [];
  const draw = () => {
    if (_sctx !== ctx || !st) return;
    const all = arrange(st.items), L = arrange(st.items, f);
    view = L;
    const errs = st.parts.filter(p => p.err);
    $('#sStat').textContent = (st.pending ? `${st.pending} eklenti bekleniyor · ` : '') + `${all.length} kaynak` + (all.length !== st.items.length ? ` (${st.items.length - all.length} gizlendi)` : '');
    // "en iyisi": sıradaki ilk oynatılabilir kaynak (tarayıcı oynatıcısında tarayıcıya uygun olan önce)
    const P = all.filter(canPlay), best = (window.bestHook && window.bestHook(P)) || (playMode() === 'internal' && P.find(x => x.kind !== 'url' || x.webReady)) || P[0];
    $('#sBest').disabled = !best; $('#sBest').onclick = () => best && playStream(best, ctx);
    const list = $('#sList');
    if (!L.length) {
      list.innerHTML = `<div class="empty" style="padding:40px 0">${st.pending ? 'Eklentiler soruluyor…' : st.items.length ? 'Bu filtreyle kaynak yok.' : addonsFor('stream', ctx.type, ctx.id).length ? 'Eklentiler bu yapım için kaynak bulamadı.' : 'Yayın veren bir eklenti kurulu değil.'}</div>`;
    } else list.innerHTML = L.map((x, i) => {
      const note = x.kind === 'torrent' ? (canTorrent() ? 'Torrent · Vitrin motoruyla, açılışı biraz sürebilir' : 'Torrent · motor yok (build.ps1) ya da eklentiyi debrid ile yapılandır') : x.kind === 'ext' ? 'Dış bağlantı · tarayıcıda açılır' : !x.webReady && playMode() === 'internal' ? 'Tarayıcı oynatıcısında açılmayabilir · Vitrin oynatıcısı ya da harici önerilir' : '';
      return `<div class="sitem${canPlay(x) || x.kind === 'ext' ? '' : ' dim'}" data-i="${i}">
        <div class="sq${x.q >= 2160 ? ' k4' : ''}">${x.kind === 'yt' ? 'YT' : qLabel(x.q)}</div>
        <div class="sinf"><b>${esc(x.head)}</b>${x.body ? `<p>${esc(x.body)}</p>` : ''}
          <div class="stags">${x.cached ? '<i class="c">⚡ hazır</i>' : ''}${x.tr ? '<i class="t">TR</i>' : ''}${x.hdr ? '<i>HDR</i>' : ''}${x.av1 && window.VITRIN_LINUX ? '<i>AV1 · takılabilir</i>' : ''}${x.size ? `<i>${fmtSize(x.size)}</i>` : ''}<i class="a">${esc(x.a.manifest.name)}</i>${note ? `<em>${note}</em>` : ''}</div></div>
        <div class="sact">${(x.kind === 'url' || (x.kind === 'torrent' && canTorrent())) && host && CAPS.engine ? '<button data-x="cast" title="Televizyona gönder">📺</button>' : ''}${x.kind === 'url' && host ? '<button data-x="ext" title="Harici oynatıcıda aç">⧉</button>' : ''}${x.kind === 'url' || x.kind === 'torrent' ? '<button data-x="copy" title="Bağlantıyı kopyala">⎘</button>' : ''}</div></div>`;
    }).join('');
    if (errs.length && !st.pending) list.insertAdjacentHTML('beforeend', `<div class="serr">${errs.map(p => `${esc(p.a.manifest.name)}: ${esc(p.err)}`).join(' · ')}</div>`);
    list.querySelectorAll('.sitem').forEach(r => r.onclick = e => {
      const x = view[+r.dataset.i], b = e.target.closest('[data-x]');
      if (b && b.dataset.x === 'ext') return playExternal(x, ctx);
      if (b && b.dataset.x === 'copy') return copyLink(x);
      if (b && b.dataset.x === 'cast') return castStream(x, ctx);
      playStream(x, ctx);
    });
  };
  sourcesFor(ctx, s => { st = s; draw(); });
}

function copyLink(x) {
  const u = x.kind === 'torrent' ? `magnet:?xt=urn:btih:${x.s.infoHash}` + (x.s.sources || []).filter(t => /^tracker:/.test(t)).map(t => '&tr=' + encodeURIComponent(t.slice(8))).join('') : x.s.url;
  navigator.clipboard.writeText(u).then(() => toast('Bağlantı kopyalandı'), () => toast('Kopyalanamadı'));
}

/* ---------- oynatma ---------- */
// exe'nin bildirdikleri: libmpv kurulu mu, torrent motoru var mı
const CAPS = { mpv: false, engine: false };
// hangi oynatıcı: Otomatik = Vitrin oynatıcısı (mpv) varsa o, yoksa tarayıcı
function playMode() {
  const m = SET.plMode || 'auto', mpv = !!(host && CAPS.mpv);
  if (m === 'auto') return mpv ? 'mpv' : 'internal';
  if (m === 'mpv' && !mpv) return 'internal';
  if (m === 'external' && !host) return 'internal';
  return m;
}
// Android uygulaması kendi torrent motorunu window.VITRIN_TORRENT ile verir
const canTorrent = () => !!((host && CAPS.engine) || window.VITRIN_TORRENT);
const canPlay = x => x.kind === 'url' || (x.kind === 'torrent' && canTorrent()) || (x.kind === 'yt' && playMode() !== 'mpv');
let NOW = null;   // şu an oynayan: { x, ctx, key }

function playStream(x, ctx) {
  const s = x.s;
  if (x.kind === 'torrent') {
    if (!host && window.VITRIN_TORRENT) { closeSources(); return window.VITRIN_TORRENT(x, ctx); }
    if (!canTorrent()) return toast('Torrent motoru yok — build.ps1\'i yeniden çalıştır ya da Stremio\'yu aç');
    closeSources();
    return resolveTorrent(x, ctx).then(url => startPlayback(x, ctx, url), e => toast(e.message));
  }
  if (x.kind === 'ext') {
    if (/^https?:/i.test(s.externalUrl)) { closeSources(); return openIn(s.externalUrl); }
    return toast('Bu bağlantı Vitrin\'de açılamaz');
  }
  if (x.kind === 'yt') { closeSources(); return openPlayer({ kind: 'yt', id: s.ytId, label: x.a.manifest.name }, ctx.title, ctx.sub, ctx.key); }
  startPlayback(x, ctx, s.url);
}
function startPlayback(x, ctx, url) {
  const mode = playMode();
  NOW = { x, ctx, key: ctx.key };
  const p0 = getPos(ctx.key); scrobble('start', ctx, p0 && p0.d ? p0.t / p0.d * 100 : 0);   // Trakt (extras.js)
  // tarayıcı özel başlık gönderemez; mpv gönderir
  if (mode === 'external' || (x.headers && mode === 'internal')) return playExternal(x, ctx, url);
  closeSources();
  if (mode === 'mpv') return mpvPlay(x, ctx, url);
  openPlayer({ kind: 'addon', url, label: x.a.manifest.name + (x.q ? ' · ' + qLabel(x.q) : ''), x, ctx,
    subs: addonSubtitles(ctx.type, ctx.id) }, ctx.title, ctx.sub, ctx.key);
}

const ISO3 = { tr: 'tur', en: 'eng', de: 'ger,deu', fr: 'fre,fra', es: 'spa', it: 'ita', ja: 'jpn', ko: 'kor', ru: 'rus', ar: 'ara', hi: 'hin', zh: 'chi,zho', pt: 'por', nl: 'dut,nld', sv: 'swe', da: 'dan', no: 'nor', fa: 'per,fas' };
function mpvPlay(x, ctx, url) {
  const h = x.headers || {}, pick = k => h[k] || h[k.toLowerCase()] || '';
  const pos = getPos(ctx.key), sub = SET.subLang === undefined ? 'tur' : SET.subLang;
  const alang = SET.audioLang === 'orig' && ctx.olang ? [ctx.olang, ISO3[ctx.olang]].filter(Boolean).join(',') : 'tur,tr,' + (ctx.olang && ctx.olang !== 'tr' ? [ctx.olang, ISO3[ctx.olang]].filter(Boolean).join(',') : 'eng,en');
  host.postMessage('mpv:' + JSON.stringify({ url, key: ctx.key, title: ctx.title + (ctx.sub ? ' — ' + ctx.sub : ''), start: pos ? pos.t : 0, info: JSON.stringify(mpvInfo(ctx, x)), cache: mpvCacheArg(),
    note: pos ? `Kaldığın yerden devam · ${fmtTime(pos.t)}   (baştan izlemek için Home)` : '', ua: pick('User-Agent'), ref: pick('Referer'), alang, slang: sub ? [...new Set([sub, ...(LNG[sub] || [])])].filter(l => /^[a-z]{2,3}$/.test(l)).join(',') : '', sid: sub ? 'auto' : 'no' }));
  if (pos) toast('Kaldığın yerden: ' + fmtTime(pos.t));   // oynatıcıda da yazılır (note)
  mpvAfter(ctx, x, url, { ua: pick('User-Agent'), ref: pick('Referer') });   // vplayer.js: sonraki bölüm, TV'ye gönder
  if (sub) addonSubtitles(ctx.type, ctx.id).then(list => list.length && host.postMessage('mpvsubs:' + JSON.stringify({ key: ctx.key, pref: sub,
    subs: list.map(x => ({ url: x.url, lang: x.lang, title: (LNAME[x.lang] || x.lang || '?') + ' · ' + x.addon })) })));
}
const fmtTime = t => { t = Math.floor(t); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };

// torrent → exe yerel motora ekler, ana dosyayı bulur, http://127.0.0.1:11470/… adresi döner
const _tw = new Map();
function resolveTorrent(x, ctx) {
  return new Promise((res, rej) => {
    const key = ctx.key;
    _tw.set(key, { res, rej });
    toast('Torrent bağlanıyor… ilk açılış biraz sürebilir');
    host.postMessage('torrent:' + JSON.stringify({ key, ih: x.s.infoHash, idx: Number.isInteger(x.s.fileIdx) ? x.s.fileIdx : null, sources: x.s.sources || [] }));
    setTimeout(() => { if (_tw.delete(key)) rej(new Error('Torrent zaman aşımına uğradı')); }, 115000);
  });
}
function onTorrent(m) {
  const w = m && _tw.get(m.key); if (!w) return;
  _tw.delete(m.key);
  if (m.ok) return w.res(m.url);
  w.rej(new Error(m.err === 'metadata' ? 'Torrent bilgisi alınamadı — eş (seed) bulunamadı' : m.err === 'noengine' ? 'Torrent motoru bulunamadı — build.ps1\'i yeniden çalıştır' : 'Torrent motoru yanıt vermedi'));
}

function playExternal(x, ctx, url) {
  const s = x.s;
  url = url || s.url;
  if (!host) return copyLink(x);
  const h = x.headers || {}, pick = k => h[k] || h[k.toLowerCase()] || '';
  closeSources();
  toast('Harici oynatıcı açılıyor…');
  host.postMessage('ext:' + JSON.stringify({ url, title: ctx.title + (ctx.sub ? ' · ' + ctx.sub : ''), ua: pick('User-Agent'), ref: pick('Referer'), player: SET.extPlayer || '' }));
}
function onExtStatus(m) {
  if (m.startsWith('ok:')) toast('▶ ' + m.slice(3) + ' ile açıldı');
  else if (m === 'none') toast('Harici oynatıcı bulunamadı — VLC ya da mpv kurup Ayarlar › Oynatma\'dan seç');
  else toast('Harici oynatıcı açılamadı');
}

// free.js'teki openPlayer bu türü buraya devreder
function addonAttach(src, stage, q, s, key) {
  const P = document.getElementById('player');
  const v = document.createElement('video');
  v.controls = true; v.autoplay = true; v.preload = 'auto';   // crossOrigin yok: debrid sunucuları CORS vermeyebilir
  stage.innerHTML = ''; stage.appendChild(v);
  let xb = P.querySelector('.pl-ext');
  if (!xb) { xb = document.createElement('button'); xb.className = 'pl-ext'; xb.textContent = 'Harici oynatıcı'; P.querySelector('.pl-fs').before(xb); }
  xb.style.display = host ? '' : 'none';
  // kaynak değiştir / sonraki bölüm (tarayıcı oynatıcısında)
  P.querySelectorAll('.pl-mini').forEach(b => b.remove());
  const mk = (t, f) => { const b = document.createElement('button'); b.className = 'pl-mini'; b.textContent = t; b.onclick = f; xb.before(b); };
  if (src.ctx && src.ctx.id) mk('Kaynaklar', () => { const v = stage.querySelector('video'); if (v) { v.pause(); onPos({ key, t: v.currentTime, d: v.duration }); } openSources(src.ctx); });
  if (isSer(src.ctx)) mk('Sonraki bölüm ›', () => { const v = stage.querySelector('video'); if (v && v.duration) onPos({ key, t: v.currentTime, d: v.duration }); playNext(src.ctx); });
  xb.onclick = () => { closePlayer(); playExternal(src.x, src.ctx, src.url); };
  let failed = false;
  const fail = () => {
    if (failed || !document.body.contains(v)) return; failed = true;
    stage.insertAdjacentHTML('beforeend', `<div class="pl-wait"><div class="plerr"><b>Bu video uygulama içinde oynatılamadı</b>
      <span>Dosya biçimi ya da ses kodeki (MKV, HEVC, DTS/AC3 gibi) yerleşik oynatıcıda desteklenmiyor olabilir.</span>
      <div class="btns">${host ? '<button class="btn pri" data-a="ext">Harici oynatıcıda aç</button>' : ''}<button class="btn sec" data-a="back">Kaynaklara dön</button></div></div></div>`);
    stage.querySelector('[data-a="back"]').onclick = () => { closePlayer(); openSources(src.ctx); };
    const e = stage.querySelector('[data-a="ext"]'); if (e) e.onclick = () => { closePlayer(); playExternal(src.x, src.ctx, src.url); };
  };
  if (/\.m3u8(\?|$)/i.test(src.url) && window.Hls && Hls.isSupported()) {
    (async () => {
      await relayHost(src.url);   // hls.js XHR kullanır: CORS'suz sunucular için exe aktarır
      const hls = new Hls({ maxBufferLength: 40 });
      stage._hls = hls; hls.loadSource(src.url); hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { v.play().catch(() => {}); });
      hls.on(Hls.Events.ERROR, (e, d) => { if (d.fatal) { try { hls.destroy(); } catch {} stage._hls = null; fail(); } });
    })();
  } else {
    v.src = src.url;
    v.addEventListener('error', fail, { once: true });
    v.play().catch(() => {});
  }
  // ses var ama görüntü yoksa (HEVC vb.) harici oynatıcıyı öner
  v.addEventListener('playing', () => { if (!v.videoWidth && host) toast('Görüntü gelmiyorsa üstteki “Harici oynatıcı” ile aç'); }, { once: true });
  try { const pos = JSON.parse(localStorage.getItem('pos.' + key) || 'null'); if (pos && pos.t < (pos.d || 1e9) - 120) v.addEventListener('loadedmetadata', () => { v.currentTime = pos.t; toast('Kaldığın yerden devam ediliyor'); }, { once: true }); } catch {}
  attachSubs(v, s, src.subs);
  let lastP = 0;
  v.addEventListener('timeupdate', () => { const n = Date.now(); if (n - lastP > 5000 && v.duration) { lastP = n; onPos({ key, t: v.currentTime, d: v.duration }); } });
  v.addEventListener('ended', () => onEnd({ key, t: v.duration, d: v.duration }));
}

/* ---------- altyazılar ---------- */
const LNG = { tur: ['tr', 'tur', 'turkish', 'türkçe', 'turkce'], eng: ['en', 'eng', 'english'], ger: ['de', 'deu', 'ger', 'german'], fre: ['fr', 'fra', 'fre', 'french'],
  spa: ['es', 'spa', 'spanish', 'spn'], ara: ['ar', 'ara', 'arabic'], rus: ['ru', 'rus', 'russian'], aze: ['az', 'aze', 'azerbaijani'], ita: ['it', 'ita', 'italian'],
  por: ['pt', 'por', 'pob', 'pt-br', 'portuguese'], dut: ['nl', 'nld', 'dut', 'dutch'] };
const LNAME = { tur: 'Türkçe', eng: 'İngilizce', ger: 'Almanca', fre: 'Fransızca', spa: 'İspanyolca', ara: 'Arapça', rus: 'Rusça', aze: 'Azerbaycanca', ita: 'İtalyanca', por: 'Portekizce', dut: 'Felemenkçe' };
const langKey = l => { l = String(l || '').toLowerCase().trim(); for (const k in LNG) if (LNG[k].includes(l)) return k; return l; };

async function addonSubtitles(type, id) {
  const L = addonsFor('subtitles', type, id), out = [];
  await Promise.all(L.map(async a => {
    try {
      const j = await afetch(resUrl(a, 'subtitles', type, id), { timeout: 15000 });
      for (const x of j.subtitles || []) if (x.url) out.push({ url: x.url, lang: langKey(x.lang), addon: a.manifest.name });
    } catch {}
  }));
  return out;
}
async function subText(url) {
  const buf = await afetch(url, { as: 'buf', timeout: 20000 });
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { t = new TextDecoder('windows-1254').decode(buf); }   // eski Türkçe .srt dosyaları
  return t.replace(/^﻿/, '');
}
function attachSubs(v, sel, subsP) {
  if (!subsP) return;
  const pref = SET.subLang === undefined ? 'tur' : SET.subLang;
  subsP.then(list => {
    if (!list.length || !document.body.contains(v)) return;
    // tercih edilen dil önce, sonra İngilizce, sonra diğerleri
    const rank = l => l === pref ? 0 : l === 'eng' ? 1 : 2;
    list.sort((a, b) => rank(a.lang) - rank(b.lang) || String(a.lang).localeCompare(String(b.lang)));
    const n = {}, tot = {};
    list.forEach(x => tot[x.lang] = (tot[x.lang] || 0) + 1);
    sel.innerHTML = '<option value="">Altyazı yok</option>' + list.map((x, i) => { n[x.lang] = (n[x.lang] || 0) + 1; return `<option value="${i}">${esc(LNAME[x.lang] || x.lang || '?')}${tot[x.lang] > 1 ? ' ' + n[x.lang] : ''}</option>`; }).join('');
    sel.style.display = '';
    const set = async i => {
      v.querySelectorAll('track').forEach(t => t.remove());
      if (i === '') return;
      try {
        const txt = await subText(list[+i].url);
        if (!/^WEBVTT/.test(txt) && !/-->/.test(txt)) throw 0;   // .ass vb.
        const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.srclang = list[+i].lang; tr.label = sel.selectedOptions[0].text; tr.default = true;
        tr.src = URL.createObjectURL(new Blob([/^WEBVTT/.test(txt) ? txt : srtToVtt(txt)], { type: 'text/vtt' }));
        v.appendChild(tr); setTimeout(() => { for (const t of v.textTracks) t.mode = 'showing'; }, 300);
      } catch { toast('Altyazı yüklenemedi, başka birini dene'); }
    };
    sel.onchange = () => set(sel.value);
    if (pref && list[0].lang === pref) { sel.value = '0'; set('0'); }
  });
}

/* ---------- detay sayfası: filmler ---------- */
function addonDetail(it, d) {
  if (it.type !== 'movie') return;
  const imdb = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id;
  const slot = document.getElementById('mFreeSlot');
  if (!imdb || !slot || !addonsFor('stream', 'movie', imdb).length) return;
  (slot.closest('.btns') || slot.parentNode).insertAdjacentHTML('afterbegin', `<button class="btn srcb" id="mSrc">▶&nbsp; Kaynaklar <small></small></button>`);   // en solda
  const b = document.getElementById('mSrc');
  const ctx = { type: 'movie', id: imdb, title: it.title, sub: year(it.date), key: 'movie:' + it.id, backdrop: it.backdrop, it: slim(it), imdb, olang: d.original_language };
  b.onclick = () => openSources(ctx);
  sourcesFor(ctx).then(st => {
    if (!document.body.contains(b)) return;
    const n = arrange(st.items).filter(x => canPlay(x) || x.kind === 'yt').length;   // torrentler de sayılır
    b.querySelector('small').textContent = n ? '· ' + n : '';
    if (!n) b.classList.add('none');
  });
}

/* ---------- ana sayfa: eklenti katalogları ---------- */
const _i2t = (() => { try { return JSON.parse(localStorage.getItem('i2t') || '{}'); } catch { return {}; } })();
let _i2tT;
async function imdbToItem(imdb, type) {
  const ck = SET.lang + ':' + imdb, c = _i2t[ck];
  if (c && Date.now() - c.t < 7 * 864e5) return c.it;
  const r = await api('/find/' + imdb, { external_source: 'imdb_id' });
  const pick = type === 'series' ? (r.tv_results || [])[0] || (r.movie_results || [])[0] : (r.movie_results || [])[0] || (r.tv_results || [])[0];
  const it = pick ? norm(pick, (r.tv_results || []).includes(pick) ? 'tv' : 'movie') : null;
  const sl = it && it.poster ? Object.assign(slim(it), { genres: (it.genres || []).slice(0, 2) }) : null;
  _i2t[ck] = { t: Date.now(), it: sl };
  clearTimeout(_i2tT); _i2tT = setTimeout(() => { try { localStorage.setItem('i2t', JSON.stringify(_i2t)); } catch {} }, 1500);
  return sl;
}
async function addonCatalogItems(a, c) {
  const j = await afetch(resUrl(a, 'catalog', c.type, c.id), { timeout: 20000 });
  return metasToItems(j.metas, a, c.type);   // IMDb'liler TMDB sayfasına, diğerleri (anime vb.) eklentinin sayfasına (extras.js)
}
function addonRows(rows) {
  let n = 0;
  for (const a of addonsGet()) {
    if (a.on === false || a.home === false) continue;
    for (const c of a.manifest.catalogs || []) {
      if (n >= 12 || !['movie', 'series', 'anime'].includes(c.type)) continue;
      if ((c.extra || []).some(e => e.isRequired) || (c.extraRequired || []).length) continue;   // arama vb. zorunlu parametreli kataloglar
      n++;
      addRow(rows, esc(c.name || c.id) + ' · ' + typeTR(c.type), esc(a.manifest.name), () => addonCatalogItems(a, c));
    }
  }
}

/* ---------- ayarlar ---------- */
const RES_TR = { catalog: 'Katalog', meta: 'Bilgi', stream: 'Yayın', subtitles: 'Altyazı', addon_catalog: 'Eklenti listesi' };
function addonsSettingsHTML() {
  const sw = (key, label, desc, on) => `<div class="srow"><div class="lab"><b>${label}</b><span>${desc}</span></div><label class="switch"><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''}><i></i></label></div>`;
  const o = stOpt();
  const sel = (key, opts, cur) => `<select data-pset="${key}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<section class="sblock" id="s-addons"><h2>Eklentiler</h2>
      <div class="srow"><div class="lab"><b>Eklenti mağazası</b><span>Katalog, altyazı ve diğer eklentileri tek tıkla kur: Vitrin'in önerdikleri ve Stremio'nun topluluk kataloğu.</span></div><button class="btn pri sm" id="adStore">Mağazayı aç</button></div>
      <div class="srow"><div class="lab"><b>Stremio eklentisi ekle</b><span>Eklentinin manifest adresini yapıştır (…/manifest.json ya da stremio://…). Yayın, altyazı ve katalog veren eklentiler Vitrin'de çalışır.</span></div></div>
      <div class="srow adin"><input id="adUrl" placeholder="https://…/manifest.json" spellcheck="false"><button class="btn pri sm" id="adAdd">Ekle</button></div>
      <div id="adList"></div>
      <div class="srow"><div class="lab"><b>Hazır eklentiler</b><span id="adDefInfo">Kurulumla gelen eklentiler her açılışta kurulu tutulur; sildiğin geri gelmez.</span></div><button class="btn sec sm" id="adDef">Hazır eklentileri geri yükle</button></div>
      <div class="srow"><div class="lab"><span>Vitrin kendi başına hiçbir yayın eklentisi içermez; eklediğin eklentilerin sunduğu içeriklerin yasal olup olmadığından sen sorumlusun.</span></div></div>
    </section>
    <section class="sblock" id="s-play"><h2>Oynatma</h2>
      <div class="srow"><div class="lab"><b>Kaynak sıralaması</b><span>Kaynaklar listesinde neyin üstte duracağı</span></div>
        <div class="seg" id="stSort">${[['quality', 'Kalite'], ['size', 'Boyut'], ['addon', 'Eklenti sırası']].map(([v, l]) => `<button data-v="${v}" class="${o.sort === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="srow"><div class="lab"><b>En yüksek kalite</b><span>Bunun üstündekiler listede hiç görünmez (yavaş bağlantı ya da küçük ekran için).</span></div>
        ${sel('stMax', [['auto', 'Hıza göre' + (typeof autoMax === 'function' && netMbps() ? ' (' + qName(autoMax()) + ')' : '')], [0, 'Sınırsız'], [2160, '4K'], [1080, '1080p'], [720, '720p']], SET.stMax ?? 0)}</div>
      ${sw('stTrFirst', 'Türkçe kaynakları öne al', 'Adında TR, Türkçe ya da dublaj geçen kaynaklar en üstte.', o.trFirst)}
      ${sw('stHideCam', 'Sinema kayıtlarını gizle', 'CAM, TS, telesync gibi düşük kaliteli kayıtlar listelenmez.', o.hideCam)}
      ${sw('stHideTorrent', 'Torrent kaynaklarını gizle', 'Debrid kullanıyorsan torrentleri listede görmek istemeyebilirsin.', o.hideTorrent)}
      <div class="srow"><div class="lab"><b>Altyazı dili</b><span>Altyazı eklentisi kuruluysa oynatıcı bu dili kendiliğinden açar.</span></div>
        ${sel('subLang', [['tur', 'Türkçe'], ['eng', 'İngilizce'], ['ger', 'Almanca'], ['fre', 'Fransızca'], ['aze', 'Azerbaycanca'], ['ara', 'Arapça'], ['', 'Kendiliğinden açma']], SET.subLang === undefined ? 'tur' : SET.subLang)}</div>
      <div class="srow"><div class="lab"><b>Oynatıcı</b><span id="plCaps">${capsText()}</span></div>
        <div class="seg" id="plMode">${[['auto', 'Otomatik'], ['mpv', 'Vitrin (mpv)'], ['internal', 'Tarayıcı'], ['external', 'Harici']].map(([v, l]) => `<button data-v="${v}" class="${(SET.plMode || 'auto') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="srow"><div class="lab"><b>Ses dili</b><span>Vitrin oynatıcısında birden fazla ses varsa hangisi açılsın.</span></div>
        ${sel('audioLang', [['tur', 'Türkçe dublaj (varsa)'], ['orig', 'Orijinal ses']], SET.audioLang || 'tur')}</div>
      ${sw('autoNext', 'Sonraki bölüme otomatik geç', 'Bölüm bitince 8 saniyelik geri sayımla sıradaki bölüm aynı kaynaktan başlar. Vitrin oynatıcısında N tuşu hemen geçer.', SET.autoNext !== false)}
      <div class="srow"><div class="lab"><b>Harici oynatıcı</b><span id="plFound">${host ? 'VLC, mpv, PotPlayer ya da MPC-HC kuruluysa bulunur.' : 'Yalnızca masaüstü uygulamasında.'}</span></div>
        <select id="plExt" ${host ? '' : 'disabled'}><option value="">Otomatik</option>${SET.extPlayer ? `<option value="${esc(SET.extPlayer)}" selected>${esc(SET.extPlayer.split(/[\\/]/).pop())}</option>` : ''}</select></div>
    </section>`;
}
function renderAddonList() {
  const box = document.getElementById('adList'); if (!box) return;
  const L = addonsGet();
  const sugg = ADDON_SUGGEST.filter(s => !L.some(a => a.url === s.url));
  box.innerHTML = L.map((a, i) => {
    const m = a.manifest, res = [...new Set((m.resources || []).map(r => typeof r === 'string' ? r : r.name))];
    const cats = (m.catalogs || []).filter(c => ['movie', 'series', 'anime'].includes(c.type)).length;
    return `<div class="srow adrow${a.on === false ? ' off' : ''}" data-i="${i}">
      <div class="adlogo" style="${m.logo ? `background-image:url('${esc(m.logo)}')` : ''}">${m.logo ? '' : esc((m.name || '?')[0])}</div>
      <div class="lab"><b>${esc(m.name)} <small>${esc(m.version)}</small></b><span>${esc((m.description || '').slice(0, 140))}</span>
        <div class="adres">${res.map(r => `<i>${RES_TR[r] || esc(r)}</i>`).join('')}${cats ? `<label class="tog sm"><input type="checkbox" data-a="home" ${a.home !== false ? 'checked' : ''}> Katalogları ana sayfada (${cats})</label>` : ''}</div></div>
      <div class="adbtn"><button data-a="up" title="Yukarı" ${i ? '' : 'disabled'}>↑</button><button data-a="down" title="Aşağı" ${i < L.length - 1 ? '' : 'disabled'}>↓</button>
        ${m.configurable ? '<button data-a="conf" title="Eklentiyi yapılandır (tarayıcıda açılır)">⚙</button>' : ''}<button data-a="del" title="Kaldır">🗑</button></div>
      <label class="switch"><input type="checkbox" data-a="on" ${a.on !== false ? 'checked' : ''}><i></i></label></div>`;
  }).join('') + (L.length ? '' : '<div class="srow"><div class="lab"><span>Henüz eklenti yok.</span></div></div>')
    + sugg.map(s => `<div class="srow sugg"><div class="lab"><b>${esc(s.name)}</b><span>${esc(s.note)}</span></div><button class="btn sec sm" data-u="${esc(s.url)}">Ekle</button></div>`).join('');
  box.querySelectorAll('.adrow').forEach(row => {
    const i = +row.dataset.i, a = L[i];
    row.querySelectorAll('[data-a]').forEach(el => {
      const act = el.dataset.a;
      const fire = () => {
        if (act === 'on') { a.on = el.checked; }
        else if (act === 'home') { a.home = el.checked; }
        else if (act === 'up' || act === 'down') { const j = act === 'up' ? i - 1 : i + 1; [L[i], L[j]] = [L[j], L[i]]; }
        else if (act === 'conf') { window.open(addonBase(a.url) + '/configure', '_blank'); toast('Yapılandırma sayfası tarayıcıda açıldı — yeni manifest adresini buraya yapıştır'); return; }
        else if (act === 'del') { if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Emin misin?'; el.classList.add('sure'); return; } const g = store.get('addonsGone', []), ids = store.get('addonsDefIds', {});
          DEFAULT_ADDONS.filter(u => u === L[i].url || ids[u] === L[i].manifest.id).forEach(u => g.includes(u) || g.push(u)); store.set('addonsGone', g); L.splice(i, 1); }
        addonsSave(); _scache.clear(); renderAddonList();
      };
      el.type === 'checkbox' ? el.onchange = fire : el.onclick = fire;
    });
  });
  box.querySelectorAll('.sugg [data-u]').forEach(b => b.onclick = () => doInstall(b.dataset.u, b));
}
async function doInstall(url, btn) {
  const old = btn.textContent; btn.disabled = true; btn.textContent = 'Ekleniyor…';
  try { const m = await addonInstall(url); _scache.clear(); toast(m.name + ' eklendi'); const i = document.getElementById('adUrl'); if (i && i.value.trim() === url) i.value = ''; renderAddonList(); }
  catch (e) { toast(e.message || 'Eklenemedi'); }
  finally { btn.disabled = false; btn.textContent = old; }
}
function addonsSettingsBind(V) {
  renderAddonList();
  $('#adDef').onclick = async e => { e.target.disabled = true; e.target.textContent = 'Kuruluyor…'; const n = await ensureDefaultAddons(true);
    if (!DEFAULT_ADDONS.length) toast('Hazır eklenti listesi yok'); else if (!n) toast('Hazır eklentilerin hepsi zaten kurulu');
    e.target.disabled = false; e.target.textContent = 'Hazır eklentileri geri yükle'; renderAddonList(); };
  $('#adStore').onclick = () => openStore();
  $('#adAdd').onclick = () => { const v = $('#adUrl').value.trim(); if (v) doInstall(v, $('#adAdd')); };
  $('#adUrl').onkeydown = e => { if (e.key === 'Enter') $('#adAdd').click(); };
  const segs = (id, key) => { const el = document.getElementById(id); el.onclick = e => { const b = e.target.closest('button'); if (!b) return; SET[key] = b.dataset.v; applySettings(); el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); toast('Kaydedildi'); }; };
  segs('stSort', 'stSort'); segs('plMode', 'plMode');
  V.querySelectorAll('[data-pset]').forEach(s => s.onchange = () => { const k = s.dataset.pset; SET[k] = /^\d+$/.test(s.value) ? +s.value : s.value; applySettings(); toast('Kaydedildi'); });
  const pe = $('#plExt');
  pe.onchange = () => { SET.extPlayer = pe.value; applySettings(); toast('Kaydedildi'); };
  if (host) { host.postMessage('players'); host.postMessage('caps'); }
}
// exe kurulu oynatıcıları bildirir: [{name, path}]
function onPlayers(json) {
  let L; try { L = JSON.parse(json); } catch { return; }
  const pe = document.getElementById('plExt'); if (!pe) return;
  pe.innerHTML = '<option value="">Otomatik' + (L[0] ? ' (' + esc(L[0].name) + ')' : '') + '</option>' + L.map(p => `<option value="${esc(p.path)}" ${p.path === SET.extPlayer ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const f = document.getElementById('plFound');
  if (f) f.textContent = L.length ? 'Bulunanlar: ' + L.map(p => p.name).join(', ') : 'Kurulu oynatıcı bulunamadı — VLC (videolan.org) ya da mpv önerilir.';
}

/* ---------- görünüm ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
.btn.srcb{background:linear-gradient(135deg,#ff5e6c,#e8b84a);color:#0b0b10;box-shadow:0 8px 24px #ff5e6c40;order:-1}
.btn.srcb:hover{filter:brightness(1.08);transform:translateY(-1px)}
.btn.srcb.none{opacity:.6;box-shadow:none}
.btn.srcb small{opacity:.8;font-weight:700}
#srcs{position:fixed;inset:0;z-index:350;display:none;background:#000c;backdrop-filter:blur(6px);padding:84px 20px 24px;overflow-y:auto}
#srcs.on{display:block}
#srcs .sbox{max-width:860px;margin:0 auto;background:var(--bg2);border:1px solid var(--line);border-radius:20px;overflow:hidden;box-shadow:0 30px 80px #000;animation:pop .25s ease-out}
#srcs .shead{position:relative;display:flex;align-items:center;gap:16px;padding:26px 70px 22px 28px;background:var(--bg2) center/cover}
#srcs .shead .mclose{top:50%;transform:translateY(-50%)}
#srcs .stt{flex:1;min-width:0}
#srcs .stt b{display:block;font-size:24px;font-weight:800;letter-spacing:-.4px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#srcs .stt span{color:var(--tx2);font-size:14px;font-weight:600}
#srcs .btn:disabled{opacity:.4;cursor:default;transform:none}
#srcs .sbar{display:flex;align-items:center;gap:16px;flex-wrap:wrap;padding:12px 28px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
#srcs .sstat{margin-left:auto;color:var(--tx3);font-size:13px;font-weight:600}
#srcs .slist{padding:8px 14px;max-height:calc(100vh - 330px);overflow-y:auto}
#srcs .sitem{display:grid;grid-template-columns:64px 1fr auto;gap:14px;align-items:start;padding:12px 14px;border-radius:14px;cursor:pointer;transition:background .15s}
#srcs .sitem:hover{background:#ffffff0d}
#srcs .sitem.dim{opacity:.5}
#srcs .sq{height:34px;border-radius:9px;display:grid;place-items:center;font-weight:800;font-size:13px;background:#ffffff14;color:var(--tx2)}
#srcs .sq.k4{background:linear-gradient(135deg,var(--acc),#f08a4b);color:#1a1205}
#srcs .sinf{min-width:0}
#srcs .sinf b{display:block;font-size:14.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#srcs .sinf p{font-size:12.5px;color:var(--tx2);white-space:pre-line;line-height:1.45;margin-top:3px;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
#srcs .stags{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;align-items:center}
#srcs .stags i{font-style:normal;font-size:11.5px;font-weight:700;padding:3px 8px;border-radius:999px;background:#ffffff12;color:var(--tx2)}
#srcs .stags i.c{background:#3ecf8e26;color:var(--ok)}
#srcs .stags i.t{background:#e5484d26;color:#ff8a8f}
#srcs .stags i.a{background:none;border:1px solid var(--line);color:var(--tx3)}
#srcs .stags em{font-style:normal;font-size:11.5px;color:var(--tx3)}
#srcs .sact{display:flex;gap:6px}
#srcs .sact button{width:34px;height:34px;border-radius:10px;background:#ffffff12;color:var(--tx2);font-size:16px}
#srcs .sact button:hover{background:#ffffff26;color:var(--tx)}
#srcs .serr{font-size:12.5px;color:#ff8a8f;padding:10px 14px 4px}
#srcs .sfoot{display:flex;align-items:center;gap:12px;padding:14px 28px;border-top:1px solid var(--line);color:var(--tx3);font-size:13px}
#srcs .sfoot span{flex:1}
.adin input{flex:1;min-width:0;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px 14px;font-family:Consolas,monospace;font-size:13.5px}
.adin input:focus{outline:none;border-color:var(--acc)}
.adrow{align-items:flex-start}
.adrow.off .lab,.adrow.off .adlogo{opacity:.45}
.adlogo{width:46px;height:46px;flex:0 0 auto;border-radius:12px;background:var(--card) center/cover;display:grid;place-items:center;font-weight:800;font-size:20px;color:var(--tx2)}
.adrow .lab b small{color:var(--tx3);font-weight:600;font-size:12px;margin-left:4px}
.adres{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px}
.adres i{font-style:normal;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:#ffffff12;color:var(--tx2)}
.tog.sm{font-size:12.5px;gap:6px;margin-left:6px}
.tog.sm input{width:14px;height:14px}
.adbtn{display:flex;gap:6px}
.adbtn button{min-width:32px;height:32px;padding:0 8px;border-radius:9px;background:#ffffff12;color:var(--tx2);font-size:14px}
.adbtn button:hover:not(:disabled){background:#ffffff26;color:var(--tx)}
.adbtn button:disabled{opacity:.3;cursor:default}
.adbtn button.sure{background:#e5484d33;color:#ff8a8f;font-size:12.5px;font-weight:700}
.pl-ext{height:42px;padding:0 16px;border-radius:10px;background:#ffffff1f;font-weight:700;font-size:13.5px}
.pl-ext:hover{background:#ffffff38}
.pl-wait:has(.plerr){background:#000;z-index:1}
.plerr{max-width:520px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;padding:24px}
.plerr b{font-size:20px;color:var(--tx)}
.plerr span{font-size:14px;line-height:1.5}
.plerr .btns{justify-content:center;margin-top:8px}
</style>`);

/* ================= Vitrin oynatıcısı ile köprü, kaldığın yerden devam, sonraki bölüm ================= */
function capsText() {
  if (!host) return 'Masaüstü uygulamasında Vitrin oynatıcısı (mpv) her dosyayı açar.';
  return (CAPS.mpv ? 'Vitrin oynatıcısı hazır: MKV, HEVC, DTS, gömülü altyazı dahil her şeyi açar.' : 'Vitrin oynatıcısı kurulu değil (libmpv-2.dll yok) — build.ps1\'i yeniden çalıştır.')
    + (CAPS.engine ? ' Torrent motoru hazır.' : ' Torrent motoru yok.');
}
// exe'den gelen mesajlar (ana betiğin dinleyicisi önce buna sorar)
function onHostMsg(m) {
  const j = p => { try { return JSON.parse(m.slice(p.length)); } catch { return null; } };
  if (m.startsWith('caps:')) { Object.assign(CAPS, j('caps:') || {}); const c = document.getElementById('plCaps'); if (c) c.textContent = capsText(); return true; }
  if (m.startsWith('mpvpos:')) { onPos(j('mpvpos:')); return true; }
  if (m.startsWith('mpvend:')) { onEnd(j('mpvend:')); return true; }
  if (m.startsWith('mpvnext:')) { onNextKey(j('mpvnext:')); return true; }
  if (m.startsWith('mpvclosed:')) { onClosed(j('mpvclosed:')); return true; }
  if (m.startsWith('mpverr:')) { onMpvErr(m.slice(7)); return true; }
  if (m.startsWith('torrent:')) { onTorrent(j('torrent:')); return true; }
  return extrasMsg(m);   // extras.js
}

/* ---------- konum ---------- */
function getPos(key) {
  try { const p = JSON.parse(localStorage.getItem('pos.' + key) || 'null'); return p && p.t > 30 && p.t < (p.d || 1e9) - 120 ? p : null; } catch { return null; }
}
function savePos(key, t, d) {
  if (!key || !d) return;
  try { if (t / d >= 0.92) localStorage.removeItem('pos.' + key); else if (t > 60) localStorage.setItem('pos.' + key, JSON.stringify({ t, d })); } catch {}
}
const ctxOf = key => NOW && NOW.key === key ? NOW.ctx : null;
function onPos(m) {
  if (!m) return;
  savePos(m.key, m.t, m.d);
  const ctx = ctxOf(m.key); if (!ctx) return;
  track(ctx, m.t, m.d);
  if (isSer(ctx) && m.d && m.t / m.d > 0.85 && !ctx._pre) { ctx._pre = true; nextEpOf(ctx).then(nx => nx && sourcesFor(nx)).catch(() => {}); }   // sonraki bölümün kaynakları önceden
}
function onEnd(m) {
  if (!m) return;
  savePos(m.key, m.d, m.d);
  const ctx = ctxOf(m.key); if (!ctx) return;
  track(ctx, m.d || 1, m.d || 1);
  scrobble('stop', ctx, 100);
  if (isSer(ctx) && SET.autoNext !== false) countdownNext(ctx);
  else osd(m.key, isSer(ctx) ? 'Bölüm bitti' : 'Film bitti · Esc ile çık', 4000);
}
function onNextKey(m) {
  const ctx = m && ctxOf(m.key); if (!ctx || ctx.type !== 'series') return;
  if (m.d && m.t / m.d > 0.8) track(ctx, m.d, m.d);
  _cd = null;
  osd(m.key, 'Sonraki bölüm hazırlanıyor…', 3000);
  playNext(ctx);
}
function onClosed(m) {
  if (!m) return;
  savePos(m.key, m.t, m.d);
  const ctx = ctxOf(m.key);
  if (ctx) { track(ctx, m.t, m.d); if (m.d && !ctx._done) scrobble('stop', ctx, m.t / m.d * 100); NOW = null; }
  _cd = null;
  if (current === 'home') { const r = document.getElementById('cwRow'); r ? continueRow(r.parentNode, r) : document.getElementById('rows') && continueRow(document.getElementById('rows')); }
  if (current === 'list' && document.getElementById('histBox')) renderHistory();
  if (ctx && ctx.it && document.getElementById('modal').classList.contains('on')) setTimeout(() => continueDetail(ctx.it), 50);   // açık detay sayfasında "Devam et"
}
function onMpvErr(m) {
  if (m.startsWith('init')) {   // libmpv yüklenemedi: tarayıcı oynatıcısıyla devam
    CAPS.mpv = false;
    toast('Vitrin oynatıcısı başlatılamadı, tarayıcı oynatıcısı kullanılıyor');
    if (NOW) startPlayback(NOW.x, NOW.ctx, NOW.x.kind === 'url' ? NOW.x.s.url : undefined);
    return;
  }
  const ctx = ctxOf(m);
  if (ctx && ctx.live && ctx.src) { host.postMessage('mpvquit'); ctx.src._noMpv = true; NOW = null; return openPlayer(ctx.src, ctx.title, ctx.sub, null); }   // canlı TV: tarayıcı oynatıcısının yedek yollarıyla
  toast('Bu kaynak açılamadı — Esc ile çıkıp listeden başka birini dene');
  if (ctx) _scache.delete(ctx.type + ':' + ctx.id);
}
function osd(key, text, ms) {
  if (playMode() === 'mpv' && NOW && NOW.key === key) host.postMessage('mpvosd:' + JSON.stringify({ key, text, ms }));
  else toast(text.replace(/\n/g, ' · '));
}

// tarayıcı oynatıcısı kapanınca da konumu kaydet, geri sayımı durdur
{
  const close0 = closePlayer;
  closePlayer = function () {
    const P = document.getElementById('player'), v = P && P.querySelector('video');
    if (P && P._key && v && v.duration && NOW && NOW.key === P._key) onClosed({ key: P._key, t: v.currentTime, d: v.duration });
    _cd = null;
    return close0.apply(this, arguments);
  };
}

/* ---------- izlemeye devam et / izlendi / geçmiş ---------- */
function track(ctx, t, d) {
  if (!ctx || !ctx.it || !d || d < 120) return;
  if (t / d >= 0.92) return markDone(ctx);
  if (t < 60) return;
  const x = NOW && NOW.key === ctx.key ? NOW.x : null;
  const cw = store.get('cw', []).filter(e => e.key !== ctx.key && !(isSer(ctx) && e.show === ctx.it.id));
  cw.unshift({ key: ctx.key, it: ctx.it, show: isSer(ctx) ? ctx.it.id : null, type: ctx.type, sid: ctx.id, imdb: ctx.imdb, olang: ctx.olang,
    sn: ctx.sn, ep: ctx.ep, title: ctx.title, sub: ctx.sub, t, d, at: Date.now(),
    bg: x && x.s.behaviorHints && x.s.behaviorHints.bingeGroup || '', addon: x ? x.a.manifest.id : '', q: x ? x.q : 0 });
  store.set('cw', cw.slice(0, 24));
  histPut(ctx, t, d);
  watchedPut(ctx.it, false, true);   // Listem › İzlediklerim (kalıcı)
}
// izleme geçmişi: her oynatılan film/bölüm (Listem › İzleme geçmişi)
function histPut(ctx, t, d, done) {
  if (!ctx || !ctx.it || !ctx.key || ctx.live) return;
  const H = store.get('hist', []), old = H.find(h => h.key === ctx.key);
  const x = NOW && NOW.key === ctx.key ? NOW.x : null;
  const e = { key: ctx.key, it: ctx.it, type: ctx.type, sid: ctx.id, imdb: ctx.imdb, olang: ctx.olang, sn: ctx.sn, ep: ctx.ep, title: ctx.title, sub: ctx.sub,
    t: done ? (old && old.d) || t || 0 : t, d: done ? (old && old.d) || d || 0 : d, at: Date.now(), done: !!(done || (old && old.done)),
    bg: x ? (x.s.behaviorHints || {}).bingeGroup || '' : old && old.bg || '', addon: x ? x.a.manifest.id : old && old.addon || '', q: x ? x.q : old && old.q || 0 };
  store.set('hist', [e, ...H.filter(h => h.key !== ctx.key)].slice(0, 300));
}
async function markDone(ctx) {
  if (ctx._done) return; ctx._done = true;
  let cw = store.get('cw', []).filter(e => e.key !== ctx.key && !(isSer(ctx) && e.show === ctx.it.id));
  histPut(ctx, 0, 0, true);
  watchedPut(ctx.it, ctx.type === 'movie', true);   // film bitti: izlendi; dizi: izleniyor (bölümler ayrıca işaretlenir)
  if (ctx.type === 'movie') {
    if (!isSeen(ctx.it)) { seen.push(k(ctx.it)); store.set('seen', seen); }
    store.set('cw', cw);
    return;
  }
  const epw = store.get('epw', {}), id = String(ctx.it.id), tag = ctx.sn + ':' + ctx.ep;
  epw[id] = [...new Set([...(epw[id] || []), tag])]; store.set('epw', epw);
  store.set('cw', cw);
  // dizinin sıradaki bölümü "İzlemeye devam et"in başına
  const nx = await nextEpOf(ctx).catch(() => null);
  if (!nx) return;
  const x = NOW && NOW.ctx === ctx ? NOW.x : null;
  cw = store.get('cw', []).filter(e => e.show !== ctx.it.id);
  cw.unshift({ key: nx.key, it: ctx.it, show: ctx.it.id, type: 'series', sid: nx.id, imdb: ctx.imdb, olang: ctx.olang, sn: nx.sn, ep: nx.ep, title: ctx.title, sub: nx.sub,
    t: 0, d: 0, at: Date.now(), next: true, bg: x && x.s.behaviorHints && x.s.behaviorHints.bingeGroup || '', addon: x ? x.a.manifest.id : '', q: x ? x.q : 0 });
  store.set('cw', cw.slice(0, 24));
}
function epBadge(show, sn, ep) {
  const done = (store.get('epw', {})[String(show)] || []).includes(sn + ':' + ep);
  if (done) return '<i class="epdone">✓ İzlendi</i>';
  let pct = 0; try { const p = JSON.parse(localStorage.getItem(`pos.tv:${show}:${sn}:${ep}`) || 'null'); if (p && p.d) pct = Math.min(100, p.t / p.d * 100); } catch {}
  return pct > 2 ? `<i class="epbar"><b style="width:${pct.toFixed(1)}%"></b></i>` : '';
}

/* ---------- sonraki bölüm ---------- */
function epCtx(base, sn, ep, name) {
  return Object.assign({}, base, { id: `${base.imdb}:${sn}:${ep}`, sn, ep, sub: `${sn}. Sezon ${ep}. Bölüm`, key: `tv:${base.it.id}:${sn}:${ep}`, epName: name || '', official: null, _done: false, _pre: false });
}
async function nextEpOf(ctx) {
  if (ctx.it && ctx.it.meta) return nextMetaEp(ctx);   // anime vb. (extras.js)
  if (!ctx.imdb || !ctx.it) return null;
  const d = await api(`/tv/${ctx.it.id}`);
  const seasons = (d.seasons || []).filter(s => s.season_number > 0 && s.episode_count > 0);
  const cur = seasons.find(s => s.season_number === ctx.sn);
  let sn = ctx.sn, ep = ctx.ep + 1;
  if (!cur || ep > cur.episode_count) { const nx = seasons.find(s => s.season_number > ctx.sn); if (!nx) return null; sn = nx.season_number; ep = 1; }
  const today = new Date().toISOString().slice(0, 10);
  try {
    const sd = await api(`/tv/${ctx.it.id}/season/${sn}`), e = (sd.episodes || []).find(e => e.episode_number === ep);
    if (!e || (e.air_date && e.air_date > today)) return null;   // henüz yayınlanmadı
    return epCtx(ctx, sn, ep, e.name);
  } catch { return epCtx(ctx, sn, ep); }
}
// aynı "binge grubu" (aynı eklenti/kalite/sürüm ailesi) önce, sonra aynı eklenti ve kalite, sonra en iyisi
function choose(items, prev) {
  const L = arrange(items).filter(canPlay);
  if (!L.length) return null;
  const bg = prev && prev.bg;
  return (bg && L.find(x => (x.s.behaviorHints || {}).bingeGroup === bg)) || (prev && prev.addon && L.find(x => x.a.manifest.id === prev.addon && x.q === prev.q)) || L[0];
}
const prevOf = x => x ? { bg: (x.s.behaviorHints || {}).bingeGroup || '', addon: x.a.manifest.id, q: x.q } : null;
async function playNext(ctx, nx) {
  nx = nx || await nextEpOf(ctx).catch(() => null);
  if (!nx) return osd(ctx.key, 'Dizinin yayınlanan son bölümü buydu', 4000);
  const st = await sourcesFor(nx), x = choose(st.items, prevOf(NOW && NOW.ctx === ctx ? NOW.x : null));
  if (!x) { osd(ctx.key, 'Sonraki bölüm için kaynak bulunamadı', 4000); return; }
  playStream(x, nx);
}
let _cd = null;
async function countdownNext(ctx) {
  const id = ctx.key; _cd = id;
  const nx = await nextEpOf(ctx).catch(() => null);
  if (_cd !== id) return;
  if (!nx) { _cd = null; return osd(id, 'Dizinin yayınlanan son bölümü buydu', 5000); }
  sourcesFor(nx);   // geri sayım sürerken kaynaklar gelsin
  let n = 8;
  const step = () => {
    if (_cd !== id) return;
    if (n === 0) { _cd = null; return playNext(ctx, nx); }
    osd(id, `Sonraki bölüm: ${nx.sub}${nx.epName ? ' · ' + nx.epName : ''}\n${n} sn içinde başlıyor · N: hemen · Esc: kapat`, 1150);
    n--; setTimeout(step, 1000);
  };
  step();
}

/* ---------- ana sayfa: izlemeye devam et + geçmişe göre öneri ---------- */
function continueRow(rows, replace) {
  const L = store.get('cw', []).filter(e => e.it);
  if (replace && !L.length) return replace.remove();
  if (!L.length) return;
  const s = rowEl('İzlemeye devam et', '', 'wide'); s.id = 'cwRow';
  replace ? replace.replaceWith(s) : rows.prepend(s);
  const sc = s.querySelector('.scroller');
  sc.innerHTML = L.map((e, i) => {
    const pct = e.d ? Math.min(100, e.t / e.d * 100) : 0, left = e.d ? Math.max(1, Math.round((e.d - e.t) / 60)) : 0;
    return `<div class="card cw" data-i="${i}"><div class="ph">${e.it.backdrop || e.it.backdropUrl ? `<img loading="lazy" src="${e.it.backdrop ? IMG + 'w780' + e.it.backdrop : esc(e.it.backdropUrl)}" alt="">` : `<div class="noimg">${esc(e.title)}</div>`}
      <span class="badge${e.next ? ' fresh' : ''}">${e.type === 'series' ? (e.next ? 'SIRADAKİ BÖLÜM' : 'DİZİ') : 'FİLM'}</span>
      <button class="cwx" title="Listeden kaldır">×</button><div class="cwplay">▶</div>${pct ? `<div class="cwbar"><i style="width:${pct.toFixed(1)}%"></i></div>` : ''}</div>
      <div class="t">${esc(e.title)}</div><div class="s">${esc(e.sub || year(e.it.date))}${left ? ` · ${left} dk kaldı` : ''}</div></div>`;
  }).join('');
  sc.querySelectorAll('.card').forEach(c => c.onclick = ev => {
    const e = L[+c.dataset.i];
    if (ev.target.closest('.cwx')) { dropHalf(e.it); return continueRow(rows, s); }
    resume(e);
  });
}
async function resume(e) {
  const ctx = { type: e.type, id: e.sid, title: e.title, sub: e.sub, key: e.key, it: e.it, imdb: e.imdb, olang: e.olang, sn: e.sn, ep: e.ep, backdrop: e.it.backdrop || e.it.backdropUrl };
  if (!ctx.id || !addonsFor('stream', ctx.type, ctx.id).length) return openDetail(e.it);   // ücretsiz kaynaktan izlenenler: detay sayfası
  toast('Kaynak hazırlanıyor…');
  const st = await sourcesFor(ctx), x = choose(st.items, e);
  x ? playStream(x, ctx) : openSources(ctx);
}
function historyRow(rows) {
  const h = store.get('hist', []).filter(x => !x.it.meta); if (!h.length) return;
  const seed = h[Math.floor(Math.random() * Math.min(5, h.length))].it;
  addRow(rows, `Çünkü “${esc(seed.title)}” izledin`, '', async () =>
    list((await api(`/${seed.type}/${seed.id}/recommendations`)).results, seed.type).filter(x => !isSeen(x) && !(x.type === seed.type && x.id === seed.id)));
}

document.head.insertAdjacentHTML('beforeend', `<style>
.card.cw .ph{position:relative}
.cwplay{position:absolute;inset:0;display:grid;place-items:center;font-size:26px;opacity:0;transition:.2s;background:#0006}
.card.cw:hover .cwplay{opacity:1}
.cwbar{position:absolute;left:10px;right:10px;bottom:9px;height:4px;border-radius:4px;background:#ffffff40;overflow:hidden}
.cwbar i{display:block;height:100%;background:var(--acc2)}
.cwx{position:absolute;top:7px;right:7px;width:28px;height:28px;border-radius:50%;background:#000a;font-size:17px;opacity:0;transition:.2s;z-index:2}
.card.cw:hover .cwx,.card:hover .cwx.yx{opacity:1}
.card .ph{position:relative}
.cwx:hover{background:#e5484d}
.ep .es .epdone{position:absolute;left:8px;bottom:8px;font-style:normal;font-size:11.5px;font-weight:800;padding:3px 8px;border-radius:999px;background:var(--ok);color:#06210f}
.ep .es .epbar{position:absolute;left:8px;right:8px;bottom:7px;height:4px;border-radius:4px;background:#ffffff40;overflow:hidden}
.ep .es .epbar b{display:block;height:100%;background:var(--acc2)}
</style>`);

/* ---------- izleme geçmişi sayfası (Listem › İzleme geçmişi) ---------- */
function renderHistory(filter) {
  const box = document.getElementById('histBox'); if (!box) return;
  const f = filter || box.dataset.f || 'all'; box.dataset.f = f;
  const hs = store.get('hist', []).filter(h => h.it && h.key);
  const all = [...hs, ...store.get('cw', []).filter(c => c.it && !c.next && !hs.some(h => h.key === c.key))].sort((a, b) => (b.at || 0) - (a.at || 0));   // eski kayıtlar da
  const H = all.filter(h => f === 'all' || (f === 'movie' ? h.it.type === 'movie' : h.it.type === 'tv'));
  if (!H.length) { box.innerHTML = `<div class="empty">${all.length ? 'Bu filtrede kayıt yok.' : 'Henüz bir şey izlemedin. Vitrin\'de oynattığın her film ve bölüm burada görünür.'}</div>`; return; }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dayOf = ts => {
    const d = new Date(ts), d0 = new Date(ts); d0.setHours(0, 0, 0, 0);
    const n = Math.round((today - d0) / 864e5);
    return n === 0 ? 'Bugün' : n === 1 ? 'Dün' : n < 7 ? d.toLocaleDateString('tr-TR', { weekday: 'long' })
      : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  };
  let html = '', last = '';
  H.forEach((h, i) => {
    const g = dayOf(h.at); if (g !== last) { html += `<h3 class="hday">${esc(g)}</h3>`; last = g; }
    const it = h.it, img = it.backdrop ? IMG + 'w300' + it.backdrop : it.backdropUrl || (it.poster ? IMG + 'w185' + it.poster : it.posterUrl || '');
    const pct = h.d ? Math.min(100, h.t / h.d * 100) : 0, left = h.d && !h.done ? Math.max(1, Math.round((h.d - h.t) / 60)) : 0;
    html += `<div class="hrow" data-i="${i}"><div class="hph" style="${img ? `background-image:url('${esc(img)}')` : ''}">${!h.done && pct > 1 ? `<i class="cwbar"><b style="width:${pct.toFixed(1)}%"></b></i>` : ''}</div>
      <div class="hinf"><b>${esc(h.title || it.title)}</b><span>${esc(h.sub || year(it.date) || '')}${h.done ? ' · <em class="ok">✓ İzlendi</em>' : left ? ` · %${Math.round(pct)} · ${left} dk kaldı` : ''}</span></div>
      <span class="htime">${new Date(h.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
      ${h.sid ? `<button class="btn ${h.done ? 'sec' : 'pri'} sm hgo">${h.done ? '↺ Tekrar izle' : '▶ Devam et'}</button>` : ''}<button class="hx" title="Geçmişten sil">×</button></div>`;
  });
  box.innerHTML = html + `<div style="text-align:center;margin-top:26px"><button class="btn danger sm" id="hClear">Geçmişi temizle</button></div>`;
  box.querySelectorAll('.hrow').forEach(r => r.onclick = e => {
    const h = H[+r.dataset.i];
    if (e.target.closest('.hx')) {   // yarım kalan: her yerden kaldır · izlenmiş: yalnızca bu geçmiş satırı
      if (h.done) store.set('hist', store.get('hist', []).filter(x => x.key !== h.key)); else dropHalf(h.it);
      return renderHistory();
    }
    if (e.target.closest('.hgo')) return resume(h);
    openDetail(h.it);
  });
  $('#hClear').onclick = e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Emin misin? Tekrar bas'; return; } clearHistory(); renderHistory(); toast('Geçmiş temizlendi'); };
}

/* ---------- detay sayfasında "Devam et" ---------- */
function continueDetail(it) {
  const e = store.get('cw', []).find(x => x.it && x.sid && String(x.it.id) === String(it.id) && x.it.type === it.type);
  const btns = document.querySelector('#mbox .btns');
  const old = document.getElementById('mCont'); if (old) old.remove();
  if (!e || !btns) return;
  const pos = getPos(e.key);
  const label = e.next ? `▶ Sıradaki · ${e.sn}. Sezon ${e.ep}. Bölüm` : `▶ Devam et${isSer(e) && e.sn != null ? ` · ${e.sn}×${String(e.ep).padStart(2, '0')}` : ''}${pos ? ' · ' + fmtTime(pos.t) : ''}`;
  btns.insertAdjacentHTML('afterbegin', `<button class="btn pri" id="mCont">${esc(label)}</button>`);
  const tr = document.getElementById('mTr'); if (tr) tr.classList.replace('pri', 'sec');   // fragman ikinci planda
  document.getElementById('mCont').onclick = () => resume(e);
}

document.head.insertAdjacentHTML('beforeend', `<style>
.hday{font-size:13px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:var(--tx3);margin:26px 0 8px}
.hrow{display:flex;align-items:center;gap:16px;padding:10px;border-radius:14px;cursor:pointer;transition:background .15s}
.hrow:hover{background:#ffffff0a}
.hph{width:150px;aspect-ratio:16/9;flex:0 0 auto;border-radius:10px;background:var(--card) center/cover;position:relative}
.hph .cwbar{left:6px;right:6px;bottom:6px;height:3px}
.hph .cwbar b{display:block;height:100%;background:var(--acc2)}
.hinf{flex:1;min-width:0}.hinf b{display:block;font-size:15.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hinf span{display:block;font-size:13px;color:var(--tx2);margin-top:4px}.hinf em.ok{font-style:normal;color:var(--ok);font-weight:700}
.htime{color:var(--tx3);font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.hx{width:32px;height:32px;border-radius:50%;color:var(--tx3);font-size:18px;opacity:0;transition:.15s}
.hrow:hover .hx{opacity:1}.hx:hover{background:#e5484d33;color:#ff8a8f}
</style>`);
