/* Vitrin — free, legal sources and the built-in player.
 * Sources: Internet Archive (public-domain films, direct video files) and YouTube uploads
 * from verified channels (rights holders such as Arzu Film, TV channels' full episodes).
 * Loaded before the main script: only definitions here; it uses the main script's globals at call time.
 */

/* ---------- proxy (YouTube has no CORS; the exe fetches for us) ---------- */
const _pending = new Map();
let _reqN = 0;
function proxyGet(url) {
  return new Promise((res, rej) => {
    if (!host) return rej(new Error('no host'));
    const id = 'r' + (++_reqN);
    _pending.set(id, { res, rej });
    host.postMessage('get:' + JSON.stringify({ id, url }));
    setTimeout(() => { if (_pending.delete(id)) rej(new Error('timeout')); }, 20000);
  });
}
function onProxy(json) {
  let m; try { m = JSON.parse(json); } catch { return; }
  const p = _pending.get(m.id); if (!p) return;
  _pending.delete(m.id); p.res(m);
}

/* ---------- helpers ---------- */
const nrm = s => String(s || '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' ve ').replace(/[^a-z0-9]+/g, ' ').trim();
const BAD = /\b(fragman|trailer|teaser|inceleme|ozet|recap|explained|reaction|tepki|klip|kamera arkasi|behind the scenes|sahne|scene|clip|making of|review|soundtrack|muzik|full album|oyun|gameplay|analysis|analiz|analizi|breakdown|facts|bildikleriniz|neden|why|ending)\b/;
function secs(t) { if (!t) return 0; return t.split(':').map(Number).reduce((a, b) => a * 60 + b, 0); }
const fcache = {
  get(k) { try { const v = JSON.parse(localStorage.getItem('free2.' + k) || 'null'); return v && Date.now() - v.t < 7 * 864e5 ? v : null; } catch { return null; } },
  set(k, src) { try { localStorage.setItem('free2.' + k, JSON.stringify({ t: Date.now(), src })); } catch {} }
};
async function runPool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const j = i++; try { out[j] = await fn(items[j], j); } catch { out[j] = null; } } }));
  return out;
}

/* ---------- YouTube ---------- */
// pull the JSON object that starts right after `marker`, by brace counting (string-aware)
function extractJson(text, marker) {
  const i = text.indexOf(marker); if (i < 0) return null;
  let j = i + marker.length; while (text[j] === ' ') j++;
  if (text[j] !== '{') return null;
  let depth = 0, inStr = false, escp = false;
  for (let k = j; k < text.length; k++) {
    const c = text[k];
    if (inStr) { if (escp) escp = false; else if (c === '\\') escp = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(j, k + 1);
  }
  return null;
}
async function ytSearch(q, filterLong, tries = 3) {
  const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + (filterLong ? '&sp=EgIYAg%253D%253D' : '');
  const r = await proxyGet(url);
  if (r.status !== 200) return [];
  const json = extractJson(r.body, 'var ytInitialData = ') || extractJson(r.body, 'ytInitialData"] = ');
  if (!json) { if (tries > 1) { await new Promise(r => setTimeout(r, 600)); return ytSearch(q, filterLong, tries - 1); } return []; }
  const out = [];
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    if (o.videoRenderer) {
      const v = o.videoRenderer;
      out.push({ id: v.videoId, title: v.title?.runs?.map(x => x.text).join('') || '', channel: v.ownerText?.runs?.[0]?.text || '',
        sec: secs(v.lengthText?.simpleText), verified: (v.ownerBadges || []).some(b => /VERIFIED|OFFICIAL/.test(b.metadataBadgeRenderer?.style || '')) });
      return;
    }
    for (const k in o) walk(o[k]);
  })(JSON.parse(json));
  // YouTube now and then answers with a layout without classic video results: ask again
  if (!out.length && tries > 1) { await new Promise(r => setTimeout(r, 600)); return ytSearch(q, filterLong, tries - 1); }
  return out;
}
async function ytEmbeddable(id) {
  try { const r = await proxyGet('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id)); return r.status === 200; }
  catch { return false; }
}
// video title without the channel's decorations ("| FULL HD", "Türk Filmi Tek Parça" …)
const NOISE = /\b(full hd|full film|full movie|tek parca|turk filmi|turk komedi filmi|eski turk filmi|yerli film|komedi filmi|dram filmi|restorasyonlu|hd|4k|1080p|720p|izle|film|movie|official|resmi)\b/g;
const cleanTitle = t => nrm(String(t).split(/[|｜]| - | – /)[0]).replace(NOISE, " ").replace(/\b(19|20)\d\d\b/g, " ").replace(/\s+/g, " ").trim();
async function ytPick(cands) {
  for (const c of cands.slice(0, 4)) if (await ytEmbeddable(c.id)) return c;
  return null;
}

async function ytMovie(it, d) {
  const y = +year(it.date) || 0;
  const names = [...new Set([it.title, d.original_title || d.original_name].filter(Boolean))];
  const nn = names.map(nrm).filter(x => x.length >= 2);
  const tr = d.original_language === 'tr';
  const qs = tr ? [`${it.title} ${y || ''} tek parça`, `${it.title} full film`] : [`${names[names.length - 1]} ${y || ''} full movie`, `${it.title} full film türkçe`];
  for (const q of qs) {
    const res = await ytSearch(q, true);
    const ok = res.filter(v => {
      if (!(v.verified || (tr && isPref(v.channel))) || v.sec < 55 * 60 || v.sec > 4 * 3600) return false;
      const t = nrm(v.title);
      // the video title must START with the film's name ("Başlangıç" must not match "Korku Kapanı: Başlangıç")
      const ct = cleanTitle(v.title);
      if (BAD.test(t) || !nn.some(n => ct === n || ct.startsWith(n + ' '))) return false;
      const ys = (v.title.match(/\b(19|20)\d\d\b/g) || []).map(Number);
      if (y && ys.length && !ys.some(x => Math.abs(x - y) <= 1)) return false;   // other year → probably a remake/sequel
      return true;
    });
    // exact title first (sequels later), then the rights holders' own channels
    ok.sort((a, b) => (nn.includes(cleanTitle(b.title)) - nn.includes(cleanTitle(a.title))) || (isPref(b.channel) - isPref(a.channel)));
    const pick = await ytPick(ok);
    if (pick) return { kind: 'yt', id: pick.id, label: 'YouTube · ' + pick.channel, foreign: !tr };
  }
  return null;
}

async function ytEpisode(show, d, season, ep, absNo) {
  const name = show.title, nn = [nrm(name), nrm(d.original_name)].filter(Boolean);
  const tr = d.original_language === 'tr';
  const nums = [...new Set([absNo, ep])];
  const qs = tr ? nums.map(n => `${name} ${n}. Bölüm`) : [`${d.original_name || name} season ${season} episode ${ep} full episode`];
  for (const q of qs) {
    const res = await ytSearch(q, false);
    const ok = res.filter(v => {
      if (!v.verified || v.sec < 15 * 60) return false;
      const t = nrm(v.title);
      if (BAD.test(t) || !nn.some(n => t.includes(n))) return false;
      if (tr) return nums.some(n => new RegExp('(^| )' + n + ' bolum( |$)').test(t) || new RegExp('bolum ' + n + '( |$)').test(t));
      return new RegExp(`s0?${season} ?e0?${ep}\\b|season ${season} episode ${ep}\\b`).test(t);
    });
    const pick = await ytPick(ok);
    if (pick) return { kind: 'yt', id: pick.id, label: 'YouTube · ' + pick.channel, foreign: !tr };
  }
  return null;
}

/* ---------- Internet Archive ---------- */
// only films clearly free to watch: public-domain / CC licence, or pre-1930; no adult/exploitation titles
const IA_COLL = 'collection:(feature_films OR silent_films OR classic_cartoons OR sci-fi_horror OR film_noir OR comedy_films) AND (licenseurl:*publicdomain* OR licenseurl:*creativecommons* OR year:[1890 TO 1929]) AND -subject:(sex OR sexy OR erotic OR erotica OR burlesque OR nudity OR nudist OR nudism OR naturism OR exploitation OR stag OR adult OR porn)';
async function iaSearch(q, rows = 5) {
  const u = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q) + '&fl[]=identifier&fl[]=title&fl[]=year&fl[]=downloads&sort[]=downloads+desc&rows=' + rows + '&output=json';
  const r = await fetch(u); if (!r.ok) return [];
  return (await r.json()).response.docs || [];
}
async function iaMovie(it, d) {
  const y = +year(it.date) || 0;
  const names = [...new Set([d.original_title, it.title].filter(Boolean))];
  for (const n of names) {
    const clean = n.replace(/["():]/g, ' ').trim();
    if (clean.length < 2) continue;
    const docs = await iaSearch(`title:("${clean}") AND mediatype:movies AND ${IA_COLL}` + (y ? ` AND year:[${y - 1} TO ${y + 1}]` : ''));
    const hit = docs.find(x => { const a = nrm(x.title), b = nrm(n); return a === b || a.startsWith(b + ' ') || a.replace(/^the /, '') === b.replace(/^the /, ''); });
    if (hit) return { kind: 'archive', id: hit.identifier, label: 'Internet Archive' };
  }
  return null;
}
async function iaFiles(id) {
  const j = await (await fetch('https://archive.org/metadata/' + encodeURIComponent(id))).json();
  const base = `https://archive.org/download/${encodeURIComponent(id)}/`;
  const vids = (j.files || []).filter(f => /\.mp4$/i.test(f.name) && !/_512kb\.mp4$/i.test(f.name) || /_512kb\.mp4$/i.test(f.name))
    .map(f => ({ url: base + encodeURIComponent(f.name).replace(/%2F/g, '/'), h: +f.height || (/512kb/i.test(f.name) ? 240 : 360), size: +f.size || 0, name: f.name, len: +f.length || 0 }))
    .sort((a, b) => b.h - a.h || b.size - a.size);
  const seen = new Set(), files = vids.filter(v => !seen.has(v.h) && seen.add(v.h));
  const subs = (j.files || []).filter(f => /\.(srt|vtt)$/i.test(f.name)).map(f => ({ url: base + encodeURIComponent(f.name).replace(/%2F/g, '/'), name: f.name,
    lang: /(^|[._-])(tr|tur|turkish|turkce)([._-]|$)/i.test(f.name) ? 'tr' : /(^|[._-])(en|eng|english)([._-]|$)/i.test(f.name) || /\.asr\./i.test(f.name) ? 'en' : '' }));
  return { files, subs, title: j.metadata?.title };
}

/* ---------- lookup with cache ---------- */
const _inflight = new Map();
function findFree(it, d) {
  const key = it.type + ':' + it.id;
  const c = fcache.get(key); if (c) return Promise.resolve(c.src);
  if (_inflight.has(key)) return _inflight.get(key);
  const p = (async () => {
    let src = null;
    if (it.type === 'movie') {
      try { src = await iaMovie(it, d); } catch {}
      if (!src && host) try { src = await ytMovie(it, d); } catch {}
    }
    fcache.set(key, src);
    return src;
  })().finally(() => _inflight.delete(key));
  _inflight.set(key, p);
  return p;
}

/* ---------- player ---------- */
let _plHide;
function playerEl() {
  let P = document.getElementById('player');
  if (P) return P;
  P = document.createElement('div'); P.id = 'player';
  P.innerHTML = `<div class="pl-top"><button class="pl-back" title="Geri (Esc: duraklat, tekrar Esc: çık)">‹</button><div class="pl-t"><b></b><span></span></div>
    <select class="pl-q" title="Kalite"></select><select class="pl-s" title="Altyazı"></select><button class="pl-fs" title="Tam ekran">⛶</button></div><div class="pl-stage"></div>
    <div class="pl-pause"><button class="pl-resume">▶&nbsp; Devam et</button><button class="pl-exit">‹&nbsp; Geri dön</button><span>Esc ile çık</span></div>`;
  document.body.appendChild(P);
  P.querySelector('.pl-back').onclick = closePlayer;
  P.querySelector('.pl-exit').onclick = closePlayer;
  P.querySelector('.pl-resume').onclick = resumePlayer;
  P.querySelector('.pl-fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : P.requestFullscreen().catch(() => {});
  P.addEventListener('mousemove', plWake); P.addEventListener('click', plWake);
  // Esc pressed inside the browser's fullscreen: the browser leaves fullscreen first → treat it as the first Esc
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && playerOpen() && !P._closing && !P.classList.contains('paused')) escPlayer();
  });
  return P;
}
function plWake() {
  const P = document.getElementById('player'); if (!P) return;
  P.classList.remove('idle'); clearTimeout(_plHide);
  if (!P.classList.contains('paused')) _plHide = setTimeout(() => P.classList.add('idle'), 2800);
}
// the YouTube frame swallows keys and mouse moves; our injected frame script forwards them
window.addEventListener('message', e => {
  if (!playerOpen()) return;
  if (e.data === 'vitrin-esc') escPlayer();
  else if (e.data === 'vitrin-move') plWake();
});
function ytCmd(func) {
  const f = document.querySelector('#player iframe');
  try { f && f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*'); } catch {}
}
// first Esc: pause and show controls; second Esc: leave the player
let _lastEsc = 0;
function escPlayer() {
  const P = document.getElementById('player'); if (!P) return;
  const now = Date.now(); if (now - _lastEsc < 450) return;   // fullscreen-exit and keydown can both arrive for one press
  _lastEsc = now;
  if (P.classList.contains('paused')) return closePlayer();
  const v = P.querySelector('video'); if (v) v.pause();
  ytCmd('pauseVideo');
  P.classList.add('paused'); plWake();
  try { document.activeElement && document.activeElement.blur(); window.focus(); } catch {}
  P.querySelector('.pl-resume').focus();
}
function resumePlayer() {
  const P = document.getElementById('player'); if (!P) return;
  P.classList.remove('paused');
  const v = P.querySelector('video'); if (v) v.play().catch(() => {});
  ytCmd('playVideo');
  P.requestFullscreen().catch(() => {});
  plWake();
}
const playerOpen = () => document.getElementById('player')?.classList.contains('on');
function closePlayer() {
  const P = document.getElementById('player'); if (!P) return;
  P._closing = true; setTimeout(() => P._closing = false, 800);
  P.classList.remove('paused');
  const v = P.querySelector('video');
  if (v && P._key && v.currentTime > 60) try { localStorage.setItem('pos.' + P._key, JSON.stringify({ t: v.currentTime, d: v.duration })); } catch {}
  const stg = P.querySelector('.pl-stage');
  if (stg._hls) { try { stg._hls.destroy(); } catch {} stg._hls = null; }
  stg.innerHTML = '';
  P.classList.remove('on');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function srtToVtt(s) { return 'WEBVTT\n\n' + s.replace(/\r/g, '').replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2'); }

async function openPlayer(src, title, sub, key, track) {
  if (routeFree(src, title, sub, key, track)) return;   // Vitrin oynatıcısı devraldı (extras.js)
  const P = playerEl(), stage = P.querySelector('.pl-stage'), q = P.querySelector('.pl-q'), s = P.querySelector('.pl-s');
  P.querySelector('.pl-t b').textContent = title;
  P.querySelector('.pl-t span').textContent = (sub ? sub + ' · ' : '') + src.label;
  P._key = key;
  P.classList.add('on'); P.classList.remove('idle', 'paused');
  P.requestFullscreen().catch(() => {});
  q.style.display = s.style.display = 'none';
  const xb = P.querySelector('.pl-ext'); if (xb) xb.style.display = 'none';
  P.querySelectorAll('.pl-mini').forEach(b => b.remove());
  stage.innerHTML = '<div class="pl-wait">Yükleniyor…</div>';
  if (src.kind === 'yt') {
    const p = new URLSearchParams({ autoplay: 1, rel: 0, modestbranding: 1, playsinline: 1, hl: 'tr', vq: 'hd1080', cc_lang_pref: 'tr', enablejsapi: 1, origin: location.origin });
    if (src.foreign) p.set('cc_load_policy', 1);
    stage.innerHTML = `<iframe src="https://www.youtube.com/embed/${src.id}?${p}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  } else if (src.kind === 'live') {
    liveAttach(src, stage, q);
  } else if (src.kind === 'addon') {
    addonAttach(src, stage, q, s, key);   // Stremio eklentisinden gelen yayın (addons.js)
  } else if (src.kind === 'direct') {
    // official channel stream (Kanal D / ATV / Show TV): mp4 or HLS, played natively (no crossorigin: their CDNs refuse CORS)
    const v = document.createElement('video');
    v.controls = true; v.autoplay = true; v.preload = 'auto';
    const files = (src.files && src.files.length ? src.files : [{ url: src.url, h: 0 }]);
    v.src = files[0].url;
    stage.innerHTML = ''; stage.appendChild(v); trackVideo(v, key);
    try { const pos = JSON.parse(localStorage.getItem('pos.' + key) || 'null'); if (pos && pos.t < (pos.d || 1e9) - 120) v.addEventListener('loadedmetadata', () => { v.currentTime = pos.t; toast('Kaldığın yerden devam ediliyor'); }, { once: true }); } catch {}
    v.addEventListener('error', () => { if (src.page) { toast('Doğrudan oynatılamadı, kanalın sayfası açılıyor'); closePlayer(); host.postMessage('watch:' + src.page); } }, { once: true });
    v.play().catch(() => {});
    if (files.length > 1) {
      q.innerHTML = files.map((f, i) => `<option value="${i}">${f.label || f.h + 'p'}</option>`).join('');
      q.style.display = '';
      q.onchange = () => { const t = v.currentTime, pl = !v.paused; v.src = files[+q.value].url; v.addEventListener('loadedmetadata', () => { v.currentTime = t; if (pl) v.play(); }, { once: true }); };
    }
  } else {
    let info; try { info = await iaFiles(src.id); } catch { stage.innerHTML = '<div class="pl-wait">Video dosyası alınamadı.</div>'; return; }
    if (!info.files.length) { stage.innerHTML = '<div class="pl-wait">Bu kayıtta oynatılabilir video yok.</div>'; return; }
    const v = document.createElement('video');
    v.controls = true; v.autoplay = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.src = info.files[0].url;
    stage.innerHTML = ''; stage.appendChild(v); trackVideo(v, key);
    try { const pos = JSON.parse(localStorage.getItem('pos.' + key) || 'null'); if (pos && pos.t < (pos.d || 1e9) - 120) v.addEventListener('loadedmetadata', () => { v.currentTime = pos.t; toast('Kaldığın yerden devam ediliyor'); }, { once: true }); } catch {}
    v.play().catch(() => {});
    if (info.files.length > 1) {
      q.innerHTML = info.files.map((f, i) => `<option value="${i}">${f.h >= 1080 ? '1080p' : f.h >= 720 ? '720p' : f.h + 'p'}</option>`).join('');
      q.style.display = '';
      q.onchange = () => { const t = v.currentTime, pl = !v.paused; v.src = info.files[+q.value].url; v.addEventListener('loadedmetadata', () => { v.currentTime = t; if (pl) v.play(); }, { once: true }); };
    }
    const subs = info.subs.sort((a, b) => (b.lang === 'tr') - (a.lang === 'tr'));
    if (subs.length) {
      s.innerHTML = '<option value="">Altyazı yok</option>' + subs.map((x, i) => `<option value="${i}">${x.lang === 'tr' ? 'Türkçe' : x.lang === 'en' ? 'İngilizce' : x.name}</option>`).join('');
      s.style.display = '';
      const setSub = async i => {
        v.querySelectorAll('track').forEach(t => t.remove());
        if (i === '') return;
        try {
          const txt = await (await fetch(subs[+i].url)).text();
          const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.srclang = subs[+i].lang || 'xx'; tr.label = s.selectedOptions[0].text; tr.default = true;
          tr.src = URL.createObjectURL(new Blob([/^WEBVTT/.test(txt) ? txt : srtToVtt(txt)], { type: 'text/vtt' }));
          v.appendChild(tr); setTimeout(() => { for (const t of v.textTracks) t.mode = 'showing'; }, 300);
        } catch { toast('Altyazı yüklenemedi'); }
      };
      s.onchange = () => setSub(s.value);
      if (subs[0].lang === 'tr') { s.value = '0'; setSub('0'); }   // Turkish on by default when available
    }
  }
  clearTimeout(_plHide); _plHide = setTimeout(() => P.classList.add('idle'), 3000);
}

/* ---------- detail integration ---------- */
async function freeDetail(it, d) {
  const slot = document.getElementById('mFreeSlot');
  if (slot && it.type === 'movie') {
    slot.innerHTML = '<button class="btn sec" disabled style="opacity:.6">Ücretsiz kaynak aranıyor…</button>';
    const src = await findFree(it, d);
    if (!document.body.contains(slot)) return;
    slot.innerHTML = src ? `<button class="btn free" title="${esc(src.label)}">▶&nbsp; Ücretsiz izle <small style="opacity:.75;font-weight:600">· ${src.kind === 'yt' ? 'YouTube' : 'Archive'}</small></button>` : '';
    if (src) slot.firstElementChild.onclick = () => openPlayer(src, it.title, year(it.date), it.type + ':' + it.id, { type: 'movie', it: slim(it), olang: d.original_language });
    loadOffers(it, d, slot, !src);
  }
  if (slot && it.type === 'tv') loadOffers(it, d, slot, true);
  const eps = document.getElementById('mEps');
  if (eps && it.type === 'tv' && d.seasons?.length) {
    const seasons = d.seasons.filter(x => x.season_number > 0 && x.episode_count > 0);
    if (!seasons.length) return;
    eps.innerHTML = `<h3 style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">Bölümler <span class="seg" id="sseg">${seasons.map((x, i) => `<button data-s="${x.season_number}" class="${i === 0 ? 'on' : ''}">${x.season_number}. Sezon</button>`).join('')}</span></h3>
      <div class="eplist" id="eplist"></div><div class="epnote">${d.external_ids?.imdb_id && addonsFor('stream', 'series', d.external_ids.imdb_id + ':1:1').length ? 'Bölüme basınca eklentilerinden gelen kaynaklar listelenir; resmî ücretsiz yayın da oradan aranabilir.' : host ? 'Bölüme basınca ' + (channelOf(d) ? channelOf(d).name + ' sitesindeki resmi yayın, yoksa ' : '') + 'kanalın resmi YouTube yüklemesi aranır ve uygulama içinde oynar.' : ''}</div>`;
    const before = sn => seasons.filter(x => x.season_number < sn).reduce((a, x) => a + x.episode_count, 0);
    const imdb = d.external_ids && d.external_ids.imdb_id;
    const show = async sn => {
      const L = document.getElementById('eplist'); L.innerHTML = '<div class="empty" style="padding:20px">Yükleniyor…</div>';
      let sd; try { sd = await api(`/tv/${it.id}/season/${sn}`); } catch { L.innerHTML = '<div class="empty">Yüklenemedi.</div>'; return; }
      const today = new Date().toISOString().slice(0, 10);
      L.innerHTML = (sd.episodes || []).map(e => `<div class="ep${e.air_date && e.air_date > today ? ' future' : ''}" data-e="${e.episode_number}">
          <div class="es" style="${e.still_path ? `background-image:url(${IMG}w300${e.still_path})` : ''}"><span>▶</span>${epBadge(it.id, sn, e.episode_number)}</div>
          <div class="et"><b>${e.episode_number}. ${esc(e.name || '')}</b><span>${e.air_date ? new Date(e.air_date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}${e.runtime ? ' · ' + e.runtime + ' dk' : ''}</span>
          <p>${esc((e.overview || '').slice(0, 180))}${(e.overview || '').length > 180 ? '…' : ''}</p></div></div>`).join('') || '<div class="empty">Bölüm bilgisi yok.</div>';
      L.querySelectorAll('.ep:not(.future)').forEach(row => row.onclick = async () => {
        const ep = +row.dataset.e, abs = before(sn) + ep, key = `tv:${it.id}:${sn}:${ep}`;
        const official = async () => {
          if (!host) return toast('Bölüm oynatma sadece uygulamada çalışır');
          const c = fcache.get(key);
          row.classList.add('busy');
          const src = c ? c.src : await episodeSource(it, d, sn, ep, abs).catch(() => null);
          row.classList.remove('busy');
          if (!c && src && src.kind !== 'page') fcache.set(key, src);
          if (!src) return toast('Bu bölümün resmi ücretsiz yayını bulunamadı');
          if (src.kind === 'page') { toast('▶ ' + src.label + ' açılıyor — Esc ile kapat'); return host.postMessage('watch:' + src.url); }
          if (src.kind === 'site') { toast(src.label + ' açılıyor'); return openIn(src.url); }
          openPlayer(src, it.title, `${sn}. Sezon ${ep}. Bölüm`, key, { type: 'series', it: slim(it), sn, ep, imdb, olang: d.original_language });
        };
        // yayın veren bir Stremio eklentisi kuruluysa önce kaynak listesi (resmî yayın da oradan aranabilir)
        const sid = imdb && `${imdb}:${sn}:${ep}`;
        if (sid && addonsFor('stream', 'series', sid).length)
          return openSources({ type: 'series', id: sid, title: it.title, sub: `${sn}. Sezon ${ep}. Bölüm`, key, backdrop: it.backdrop || d.backdrop_path, official: host ? official : null,
            it: slim(it), imdb, olang: d.original_language, sn, ep, epName: row.querySelector('.et b').textContent.replace(/^\d+\.\s*/, '') });
        official();
      });
    };
    document.getElementById('sseg').onclick = e => { const b = e.target.closest('button'); if (!b) return;
      document.querySelectorAll('#sseg button').forEach(x => x.classList.toggle('on', x === b)); show(+b.dataset.s); };
    show(seasons[0].season_number);
  }
}

/* ---------- home rows: only things that really play ---------- */
async function iaRowItems() {
  try { const c = JSON.parse(localStorage.getItem('iaRow3') || 'null'); if (c && Date.now() - c.t < 3 * 864e5 && c.lang === SET.lang) return c.items; } catch {}
  const docs = await iaSearch(`mediatype:movies AND ${IA_COLL} AND year:[1915 TO 1990]`, 80);
  const seenIds = new Set();
  const found = await runPool(docs, 6, async doc => {
    const r = await api('/search/movie', { query: doc.title.replace(/\(.*?\)|\[.*?\]/g, '').trim(), year: doc.year || '' });
    const m = (r.results || []).find(x => x.poster_path && !x.adult && x.vote_count >= 30 && nrm(x.original_title) === nrm(doc.title.replace(/\(.*?\)|\[.*?\]/g, '')));
    if (!m || seenIds.has(m.id) || /nudis|naturis|sex|erotic|burlesque|stag/i.test(m.original_title + ' ' + doc.title)) return null;
    seenIds.add(m.id);
    fcache.set('movie:' + m.id, { kind: 'archive', id: doc.identifier, label: 'Internet Archive' });
    return slim(norm(m, 'movie'));
  });
  const items = found.filter(Boolean);
  try { localStorage.setItem('iaRow3', JSON.stringify({ t: Date.now(), lang: SET.lang, items })); } catch {}
  return items;
}
async function ytRowItems(onItem) {
  try { const c = JSON.parse(localStorage.getItem('ytRow2') || 'null'); if (c && Date.now() - c.t < 3 * 864e5 && c.lang === SET.lang) { c.items.forEach(onItem); return; } } catch {}
  const pages = await Promise.all([1, 2].map(page => api('/discover/movie', { with_original_language: 'tr', 'primary_release_date.lte': '1999-12-31', sort_by: 'vote_count.desc', 'vote_count.gte': 25, page })));
  const cands = pages.flatMap(p => list(p.results, 'movie')).slice(0, 24);
  const items = [];
  await runPool(cands, 3, async it => { if (await findFree(it, { original_title: it.title, original_language: 'tr' })) { const x = slim(it); items.push(x); onItem(x); } });
  try { localStorage.setItem('ytRow2', JSON.stringify({ t: Date.now(), lang: SET.lang, items })); } catch {}
}
function addFreeRows(rows, after) {
  const mark = arr => arr.map(x => (x.free = true, x));
  if (host) {   // fills in as each film is confirmed on an official channel
    const sec = rowEl('Yeşilçam — tam film', 'Hak sahiplerinin resmi YouTube kanallarından, ücretsiz');
    rows.insertBefore(sec, rows.children[1] || null);
    const sc = sec.querySelector('.scroller'), items = [];
    ytRowItems(x => { x.free = true; items.push(x); sc.innerHTML = items.map((it, i) => cardHTML(it, i)).join('') + (items.length < 4 ? '<div class="card"><div class="ph skel"></div></div>'.repeat(4 - items.length) : ''); bindCards(sc, items); })
      .then(() => { if (!items.length) sec.remove(); else sc.querySelectorAll('.skel').forEach(e => e.closest('.card').remove()); });
  }
  addRow(rows, 'Ücretsiz klasikler', 'Internet Archive · telifi dolmuş tam filmler, reklamsız', async () => mark(shuffle(await iaRowItems())));
}
/* ---------- official Turkish TV channels ---------- */
// Episode pages follow fixed patterns; Kanal D / ATV / Show TV pages carry the stream address (JSON-LD contentUrl / player data).
const slugify = s => nrm(s).replace(/ /g, '-');
const CHANNELS = [
  { re: /^kanal ?d$/i, name: 'Kanal D', page: (sl, n) => `https://www.kanald.com.tr/${sl}/bolumler/${sl}-${n}-bolum` },
  { re: /^atv$/i, name: 'ATV', page: (sl, n) => `https://www.atv.com.tr/${sl}/${n}-bolum/izle` },
  { re: /^star( ?tv)?$/i, name: 'Star TV', page: (sl, n) => `https://www.startv.com.tr/dizi/${sl}/bolumler/${n}-bolum` },
  { re: /^(now|fox)( ?tv)?( turkey| türkiye)?$/i, name: 'NOW', page: (sl, n) => `https://www.nowtv.com.tr/${sl.split('-').map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join('-')}/bolum/${n}` },
  { re: /^show ?tv$/i, name: 'Show TV', find: showTvPage },
  { re: /^trt ?1$|^trt$/i, name: 'TRT · tabii', tabii: true },
];
const channelOf = d => { for (const n of d.networks || []) { const c = CHANNELS.find(c => c.re.test(n.name.trim())); if (c) return c; } return null; };

async function showTvPage(sl, n) {
  const idx = await proxyGet('https://www.showtv.com.tr/diziler');
  const m = idx.body && idx.body.match(new RegExp('/dizi/tanitim/' + sl + '/([0-9]+)'));
  if (!m) return null;
  const p = await proxyGet(`https://www.showtv.com.tr/dizi/tanitim/${sl}/${m[1]}`);
  const e = p.body && p.body.match(new RegExp('/dizi/tum_bolumler/' + sl + '-sezon-[0-9]+-bolum-' + n + '-izle/[0-9]+'));
  return e ? 'https://www.showtv.com.tr' + e[0] : null;
}

// "722. Bölüm", "722-bolum", "722 Bölüm" … (no backslashes: built from character classes)
const epRe = n => new RegExp('(^|[^0-9])' + n + '[.\\- ][ ]*b[oö]l[uü]m', 'i');
// read the stream address out of an official episode page
function streamFromPage(html, n) {
  const h = html.replace(/&quot;/g, '"').split('\\/').join('/');
  if (!epRe(n).test(h)) return null;   // not that episode's page
  const mp4s = [...h.matchAll(/"src":"(https:[^"]+?_(\d+)x(\d+)\.mp4)"/g)].map(x => ({ url: x[1], h: +x[3], label: x[3] + 'p' }));
  if (mp4s.length) { const seen = new Set(); return { files: mp4s.sort((a, b) => b.h - a.h).filter(f => !seen.has(f.h) && seen.add(f.h)) }; }
  const cu = h.match(/"contentUrl"\s*:\s*"(https:[^"]+\.(?:m3u8|mp4)[^"]*)"/);
  if (cu && !/fragman|trailer/i.test(cu[1])) return { url: cu[1] };
  return null;
}

async function episodeSource(show, d, season, ep, abs) {
  const ch = d.original_language === 'tr' ? channelOf(d) : null;
  const names = [...new Set([show.title, d.original_name].filter(Boolean))];
  let pageUrl = null;
  if (ch && !ch.tabii) {
    for (const name of names) {
      const sl = slugify(name);
      for (const n of [...new Set([abs, ep])]) {
        const url = ch.find ? await ch.find(sl, n).catch(() => null) : ch.page(sl, n);
        if (!url) continue;
        let r; try { r = await proxyGet(url); } catch { continue; }
        if (r.status !== 200 || !r.body) continue;
        const s = streamFromPage(r.body, n);
        if (s) return { kind: 'direct', ...s, page: url, label: ch.name + ' · resmi yayın' };
        if (epRe(n).test(r.body)) pageUrl = pageUrl || url;   // right page, stream not readable
      }
    }
  }
  const yt = await ytEpisode(show, d, season, ep, abs).catch(() => null);
  if (yt) return yt;
  if (pageUrl) return { kind: 'page', url: pageUrl, label: ch.name };
  if (ch && ch.tabii) return { kind: 'site', url: 'https://www.tabii.com/', label: 'tabii (TRT, ücretsiz üyelikle)' };
  return null;
}

/* ---------- film companies: their own YouTube channels count even without the verified badge ---------- */
const PREF = ['arzu film', 'erler film', 'bkm', 'tukenmez kalem', 'kenda film', 'ugur film', 'acar film', 'saner film', 'fida film', 'trt arsiv'];
const isPref = ch => { const c = nrm(ch); return PREF.some(p => c === nrm(p) || c.startsWith(nrm(p) + ' ')); };

/* ---------- where to watch: provider buttons straight to their pages ---------- */
const _offerWait = new Map();
function onOffers(json) {
  let m; try { m = JSON.parse(json); } catch { return; }
  const f = _offerWait.get(m.id); if (f) { _offerWait.delete(m.id); f(m.offers || []); }
}
function fetchOffers(it, d) {
  return new Promise(res => {
    if (!host) return res([]);
    _offerWait.set(String(it.id), res);
    host.postMessage('offers:' + JSON.stringify({ id: it.id, type: it.type, title: it.title, orig: d.original_title || d.original_name || '', region: SET.region }));
    setTimeout(() => { if (_offerWait.delete(String(it.id))) res([]); }, 15000);
  });
}
const OFFER_RANK = { FLATRATE: 0, FREE: 1, ADS: 2, RENT: 3, BUY: 4 };
const OFFER_VERB = { FLATRATE: 'izle', FREE: 'ücretsiz izle', ADS: 'ücretsiz izle', RENT: 'kirala', BUY: 'satın al' };
async function loadOffers(it, d, slot, showButtons) {
  const offers = (await fetchOffers(it, d)).sort((a, b) => (OFFER_RANK[a.type] ?? 9) - (OFFER_RANK[b.type] ?? 9));
  if (!offers.length || !document.body.contains(slot)) return;
  // platform logos in "Nerede izlenir" open that platform's own page for this title
  const byName = new Map(); offers.forEach(o => { if (!byName.has(nrm(o.name))) byName.set(nrm(o.name), o); });
  document.querySelectorAll('#mbox .prov img').forEach(im => {
    const o = byName.get(nrm(im.title)) || [...byName.entries()].find(([n]) => n.startsWith(nrm(im.title).split(' ')[0]))?.[1];
    if (o) { im.classList.add('click'); im.title = o.name + ' — ' + OFFER_VERB[o.type]; im.onclick = () => window.open(o.url, '_blank'); }
  });
  if (!showButtons) return;
  const top = []; for (const o of offers) { if (top.length >= 2) break; if (!top.some(t => t.name === o.name)) top.push(o); }
  slot.insertAdjacentHTML('afterbegin', top.map((o, i) => `<button class="btn ${i === 0 ? 'acc' : 'sec'} offer" data-u="${esc(o.url)}">▶&nbsp; ${esc(o.name)}'${/[aıou]$/i.test(o.name) ? 'da' : 'de'} ${OFFER_VERB[o.type]}${o.price ? ` <small style="opacity:.7">${esc(o.price)}</small>` : ''}</button>`).join(''));
  slot.querySelectorAll('.offer').forEach(b => b.onclick = () => window.open(b.dataset.u, '_blank'));
}
