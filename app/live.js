/* Vitrin — live TV (official free streams) and new-episode notifications.
 * Loaded before the main script: definitions only; uses the main script's globals at call time.
 */

/* ---------- channels ----------
 * stream: fixed official URL (TRT's own CDN)
 * page:   the channel's own live page; the stream address is read from it each time (tokens change)
 * Channels whose page doesn't expose a readable address open in the in-app player window instead. */
const TRT = id => `https://tv-${id}.medya.trt.com.tr/master.m3u8`;
const LIVE = [
  { g: 'Ulusal', n: 'TRT 1', c: '#1c6dd0', stream: TRT('trt1') },
  { g: 'Ulusal', n: 'Kanal D', c: '#d81f26', page: 'https://www.kanald.com.tr/canli-yayin' },
  { g: 'Ulusal', n: 'Show TV', c: '#e4002b', page: 'https://www.showtv.com.tr/canli-yayin' },
  { g: 'Ulusal', n: 'Star TV', c: '#f5a300', page: 'https://www.startv.com.tr/canli-yayin' },
  { g: 'Ulusal', n: 'ATV', c: '#0055a5', page: 'https://www.atv.com.tr/canli-yayin' },
  { g: 'Ulusal', n: 'NOW', c: '#6b2fd6', page: 'https://www.nowtv.com.tr/canli-yayin' },
  { g: 'Ulusal', n: 'TV8', c: '#00a650', page: 'https://www.tv8.com.tr/canli-yayin' },
  { g: 'Ulusal', n: 'Teve2', c: '#ff6a00', page: 'https://www.teve2.com.tr/canli-yayin' },
  { g: 'Ulusal', n: 'Beyaz TV', c: '#7d8590', page: 'https://beyaztv.com.tr/canli-yayin' },
  { g: 'Haber', n: 'TRT Haber', c: '#c8102e', stream: TRT('trthaber') },
  { g: 'Haber', n: 'TVNET', c: '#c4161c', page: 'https://www.tvnet.com.tr/canli-yayin', yt: '@tvnet' },
  { g: 'Haber', n: 'Habertürk', c: '#e30613', page: 'https://www.haberturk.com/canliyayin' },
  { g: 'Haber', n: 'CNN Türk', c: '#cc0000', page: 'https://www.cnnturk.com/canli-yayin' },
  { g: 'Haber', n: 'NTV', c: '#0060a9', page: 'https://www.ntv.com.tr/canli-yayin/ntv' },
  { g: 'Haber', n: 'A Haber', c: '#b5121b', page: 'https://www.ahaber.com.tr/canli-yayin', yt: '@ahaber' },
  { g: 'Haber', n: 'Halk TV', c: '#d4002a', page: 'https://halktv.com.tr/canli-yayin', yt: '@halktvcomtr' },
  { g: 'Haber', n: 'Sözcü TV', c: '#e2001a', page: 'https://www.szctv.com.tr/canli-yayin-izle', yt: '@SozcuTelevizyonu' },
  { g: 'Haber', n: 'TV100', c: '#00a3e0', page: 'https://www.tv100.com/canli-yayin', yt: '@tv100' },
  { g: 'Haber', n: 'TRT World', c: '#0a4a8f', stream: TRT('trtworld') },
  { g: 'Spor · Çocuk · Belgesel', n: 'TRT Spor', c: '#008c45', stream: TRT('trtspor1') },
  { g: 'Spor · Çocuk · Belgesel', n: 'TRT Spor Yıldız', c: '#00a859', stream: TRT('trtspor2') },
  { g: 'Spor · Çocuk · Belgesel', n: 'TRT Çocuk', c: '#ff9e1b', stream: TRT('trtcocuk') },
  { g: 'Spor · Çocuk · Belgesel', n: 'TRT Belgesel', c: '#5b7f3b', stream: TRT('trtbelgesel') },
  { g: 'TRT', n: 'TRT 2', c: '#2f4f8f', stream: TRT('trt2') },
  { g: 'TRT', n: 'TRT Müzik', c: '#8e2a8e', stream: TRT('trtmuzik') },
  { g: 'TRT', n: 'TRT Türk', c: '#1f6fb2', stream: TRT('trtturk') },
  { g: 'TRT', n: 'TRT Avaz', c: '#2a8f8f', stream: TRT('trtavaz') },
  { g: 'TRT', n: 'TRT Kurdî', c: '#3b7d3b', stream: TRT('trtkurdi') },
  { g: 'TRT', n: 'TRT Arabi', c: '#6a4a2a', stream: TRT('trtarabi') },
];

/* ---------- logos (app/logos, from the iptv-org database) and programme guide keys ---------- */
const LKEY = { 'TRT 1': 'trt1', 'Kanal D': 'kanald', 'Show TV': 'showtv', 'Star TV': 'startv', 'ATV': 'atv', 'NOW': 'now', 'TV8': 'tv8', 'Teve2': 'teve2',
  'Beyaz TV': 'beyaztv', 'TRT Haber': 'trthaber', 'Habertürk': 'haberturk', 'CNN Türk': 'cnnturk', 'NTV': 'ntv', 'A Haber': 'ahaber', 'Halk TV': 'halktv',
  'Sözcü TV': 'sozcutv', 'TV100': 'tv100', 'TRT World': 'trtworld', 'TRT Spor': 'trtspor', 'TRT Spor Yıldız': 'trtsporyildiz', 'TRT Çocuk': 'trtcocuk',
  'TRT Belgesel': 'trtbelgesel', 'TRT 2': 'trt2', 'TRT Müzik': 'trtmuzik', 'TRT Türk': 'trtturk', 'TRT Avaz': 'trtavaz', 'TRT Kurdî': 'trtkurdi', 'TRT Arabi': 'trtarabi', 'TVNET': 'tvnet' };
// names as they appear in the guide files (normalized)
const EPGKEYS = { 'Star TV': ['startv', 'star'], 'NOW': ['nowtv', 'now'], 'Habertürk': ['haberturk', 'haberturktv'] };
const epgKeys = c => EPGKEYS[c.n] || (LKEY[c.n] ? [LKEY[c.n]] : [epgNorm(c.n), epgNorm(c.n.replace(/ tv$/i, '')), epgNorm(c.n + ' tv')]);
const logoOf = c => 'logos/' + (LKEY[c.n] || c.lg) + '.png';

/* ---------- categories + the larger catalog (app/channels.json: probed iptv-org streams) ---------- */
const CATS = [['ulusal', 'Ulusal'], ['haber', 'Haber'], ['spor', 'Spor'], ['cocuk', 'Çocuk'], ['belgesel', 'Belgesel & Kültür'], ['film', 'Film & Dizi'],
  ['muzik', 'Müzik'], ['ekonomi', 'Ekonomi'], ['dini', 'Dini'], ['yerel', 'Yerel'], ['diger', 'Diğer']];
const CURATED_CAT = { 'TRT Spor': 'spor', 'TRT Spor Yıldız': 'spor', 'TRT Çocuk': 'cocuk', 'TRT Belgesel': 'belgesel', 'TRT 2': 'belgesel', 'TRT Müzik': 'muzik',
  'TRT Türk': 'ulusal', 'TRT Avaz': 'ulusal', 'TRT Kurdî': 'ulusal', 'TRT Arabi': 'haber', 'TRT World': 'haber' };
for (const c of LIVE) c.cat = CURATED_CAT[c.n] || (c.g === 'Haber' ? 'haber' : 'ulusal');
let LIVECH = null;
async function allChannels() {
  if (LIVECH) return LIVECH;
  let cat = [];
  try { cat = await (await fetch('channels.json')).json(); } catch {}
  const key = n => epgNorm(n).replace(/tv$/, '');
  const byKey = new Map(LIVE.map(c => [key(c.n), c]));
  const extra = [];
  for (const c of cat) {
    const cur = byKey.get(key(c.n));
    if (cur) { if (!cur.stream) { cur.alt = c.url; cur.altRef = c.ref; } continue; }   // curated channel: keep, but remember the direct stream
    extra.push({ ...c, stream: c.url });
  }
  return (LIVECH = [...LIVE, ...extra]);
}
const hhmm = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

/* ---------- programme guide (open-epg.com XMLTV, Turkey) ---------- */
const EPG_FILES = ['https://www.open-epg.com/files/turkey4.xml', 'https://www.open-epg.com/files/turkey.xml'];
let EPG = null, _epgLoading = null;
const epgNorm = s => String(s).toLowerCase().replace(/\.tr$/, '').replace(/ hd$/, '').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const xmlText = s => (s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
const xmlTime = s => { const m = s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\s*([+-]\d{4})?/); if (!m) return 0;
  const off = m[7] ? (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(3)) : 0;
  return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - off * 60000; };
function parseXmltv(xml, from, to) {
  const names = {}; // xml channel id → normalized display name
  for (const m of xml.matchAll(/<channel id="([^"]+)">\s*<display-name[^>]*>([^<]+)</g)) names[m[1]] = epgNorm(m[2]);
  const out = {};
  for (const m of xml.matchAll(/<programme start="([^"]+)" stop="([^"]+)" channel="([^"]+)">([\s\S]*?)<\/programme>/g)) {
    const s = xmlTime(m[1]), e = xmlTime(m[2]);
    if (e < from || s > to) continue;
    const key = names[m[3]] || epgNorm(m[3]);
    const body = m[4];
    const t = xmlText((body.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]);
    const d = xmlText((body.match(/<desc[^>]*>([\s\S]*?)<\/desc>/) || [])[1]);
    const cat = xmlText((body.match(/<category[^>]*>([\s\S]*?)<\/category>/) || [])[1]);
    (out[key] = out[key] || []).push({ s, e, t, d: d.slice(0, 400), c: cat });
  }
  return out;
}
async function loadEpg(force) {
  if (EPG && !force) return EPG;
  try { const c = JSON.parse(localStorage.getItem('epg3') || 'null');
    if (c && !force && Date.now() - c.t < 6 * 3600e3) return (EPG = c.data); } catch {}
  if (!host) return (EPG = {});
  if (_epgLoading) return _epgLoading;
  _epgLoading = (async () => {
    const from = Date.now() - 3 * 3600e3, to = Date.now() + 40 * 3600e3, merged = {};
    for (const url of EPG_FILES) {
      try {
        const r = await proxyGet(url); if (r.status !== 200) continue;
        const part = parseXmltv(r.body, from, to);
        // per channel keep the source with the most programmes
        for (const [k, v] of Object.entries(part)) if (!merged[k] || v.length > merged[k].length) merged[k] = v.sort((a, b) => a.s - b.s);
      } catch {}
    }
    const data = {};
    for (const c of await allChannels()) for (const k of epgKeys(c)) if (merged[k]) { data[c.n] = merged[k]; break; }
    try { localStorage.removeItem('epg2'); localStorage.setItem('epg3', JSON.stringify({ t: Date.now(), data })); } catch {}
    _epgLoading = null;
    return (EPG = data);
  })();
  return _epgLoading;
}
function nowNext(name) {
  const list = (EPG && EPG[name]) || [], t = Date.now();
  const i = list.findIndex(p => p.s <= t && p.e > t);
  if (i < 0) { const nx = list.find(p => p.s > t); return { now: null, next: nx || null, list }; }
  return { now: list[i], next: list[i + 1] || null, list, pct: Math.round((t - list[i].s) / (list[i].e - list[i].s) * 100) };
}
const liveSub = name => { const nn = nowNext(name);
  return '● CANLI' + (nn.now ? ' · ' + nn.now.t + ' (' + hhmm(nn.now.s) + '–' + hhmm(nn.now.e) + ')' : '') + (nn.next ? ' · Sonra ' + hhmm(nn.next.s) + ' ' + nn.next.t : ''); };

/* ---------- page: hero + category chips + rows, styled like the film pages ---------- */
let _liveTick, _liveHero, liveCat = 'all', liveQ = '';
const FEATURED = ['TRT 1', 'Kanal D', 'Show TV', 'Star TV', 'ATV', 'NOW', 'TV8', 'TRT Haber'];
const findCh = n => (LIVECH || LIVE).find(c => c.n === n);

function lcard(c, fav) {
  const nn = nowNext(c.n);
  return `<div class="lcard" data-n="${esc(c.n)}" style="--lc:${c.c}">
    <div class="lthumb">
      <img class="llogo" src="${logoOf(c)}" alt="${esc(c.n)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'lname',textContent:this.alt}))">
      <span class="llive"><i></i>CANLI</span>
      <span class="lfav${fav.includes(c.n) ? ' on' : ''}" data-f="${esc(c.n)}" title="Favori">★</span>
      ${nn.now ? `<div class="lprog"><b>${esc(nn.now.t)}</b><div class="lbar"><i style="width:${nn.pct}%"></i></div></div>` : ''}
    </div>
    <div class="lmeta"><b>${esc(c.n)}</b>${nn.now ? `<span>${hhmm(nn.now.s)}–${hhmm(nn.now.e)}</span>` : ''}</div>
    <div class="lnext">${nn.next ? `Sonra ${hhmm(nn.next.s)} · ${esc(nn.next.t)}` : '&nbsp;'}</div>
  </div>`;
}
function lrow(title, list, fav) {
  return `<section class="row"><h2>${esc(title)}<small>${list.length} kanal</small></h2>
    <div class="track"><button class="arrow l"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6"><path d="m15 18-6-6 6-6"/></svg></button>
    <div class="scroller">${list.map(c => lcard(c, fav)).join('')}</div>
    <button class="arrow r"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6"><path d="m9 18 6-6-6-6"/></svg></button></div></section>`;
}

function liveHero(list) {
  const H = $('#lhero'); if (!H) return;
  let i = 0;
  const show = j => {
    i = j; const c = list[j], nn = nowNext(c.n);
    H.style.setProperty('--lc', c.c);
    H.innerHTML = `<div class="lhbg" style="background-image:url('${logoOf(c)}')"></div>
      <div class="in">
        <div class="kicker"><span class="llive inline"><i></i>CANLI</span> ${esc(CATS.find(x => x[0] === c.cat)?.[1] || '')}</div>
        <img class="lhlogo" src="${logoOf(c)}" alt="${esc(c.n)}" onerror="this.remove()">
        <h1>${esc(nn.now ? nn.now.t : c.n)}</h1>
        <div class="meta">${nn.now ? `<span>${esc(c.n)}</span><span class="dot"></span><span>${hhmm(nn.now.s)} – ${hhmm(nn.now.e)}</span>${nn.now.c ? `<span class="dot"></span><span>${esc(nn.now.c)}</span>` : ''}` : '<span>Canlı yayın</span>'}</div>
        ${nn.now ? `<div class="lhbar"><i style="width:${nn.pct}%"></i></div>` : ''}
        ${nn.now && nn.now.d && nn.now.d !== nn.now.t ? `<p>${esc(nn.now.d)}</p>` : '<p></p>'}
        ${nn.next ? `<div class="lhnext"><span>Sonra ${hhmm(nn.next.s)}</span> ${esc(nn.next.t)}</div>` : ''}
        <div class="btns"><button class="btn pri" id="lhPlay">▶&nbsp; Canlı izle</button>
          ${nn.list.length ? '<button class="btn sec" id="lhSched">Yayın akışı</button>' : ''}</div>
      </div>
      <div id="hdots">${list.map((_, k) => `<b data-j="${k}" class="${k === j ? 'on' : ''}"></b>`).join('')}</div>`;
    $('#lhPlay').onclick = () => playLive(c);
    if ($('#lhSched')) $('#lhSched').onclick = () => showSchedule(c.n);
    H.querySelector('#hdots').onclick = e => { if (e.target.dataset.j) { show(+e.target.dataset.j); restart(); } };
  };
  const restart = () => { clearInterval(_liveHero); _liveHero = setInterval(() => { if (current !== 'live') return clearInterval(_liveHero); show((i + 1) % list.length); }, 10000); };
  show(0); restart();
}

async function livePage() {
  if (liveSrc() !== 'vitrin') return iptvPage();   // eklentiden kanallar (iptv.js)
  const V = $('#view');
  const chans = await allChannels();
  if (current !== 'live') return;
  const fav = store.get('liveFav', []);
  const q = nrm(liveQ);
  const match = c => !q || nrm(c.n).includes(q) || nrm(nowNext(c.n).now?.t || '').includes(q);
  const counts = {}; chans.forEach(c => counts[c.cat] = (counts[c.cat] || 0) + 1);
  const chips = [['all', 'Tümü', chans.length], ['fav', '★ Favoriler', fav.length], ...CATS.filter(([k]) => counts[k]).map(([k, l]) => [k, l, counts[k]])];
  const heroList = [...fav.map(findCh).filter(Boolean), ...FEATURED.map(findCh).filter(c => c && !fav.includes(c.n))].slice(0, 8);
  let body;
  if (liveCat === 'all' && !q) {
    body = (fav.length ? lrow('★ Favoriler', fav.map(findCh).filter(Boolean), fav) : '')
      + CATS.map(([k, l]) => { const list = chans.filter(c => c.cat === k); return list.length ? lrow(l, list, fav) : ''; }).join('');
  } else {
    const list = chans.filter(c => (liveCat === 'all' || (liveCat === 'fav' ? fav.includes(c.n) : c.cat === liveCat)) && match(c));
    body = `<div class="lgrid2">${list.map(c => lcard(c, fav)).join('') || '<div class="empty">Bu filtrede kanal yok.</div>'}</div>`;
  }
  const keepScroll = window.scrollY;
  V.innerHTML = `<section id="lhero" class="lhero"></section>
    <main class="pull lmain">
      ${tvAddons().length ? `<div class="lbarline" style="margin-bottom:14px">${liveTabsHTML()}</div>` : ''}
      <div class="lbarline"><div class="chips" id="lchips">${chips.map(([k, l, n]) => `<button class="chip${liveCat === k ? ' on' : ''}" data-c="${k}">${esc(l)} <small>${n}</small></button>`).join('')}</div>
        <input id="lq" class="lsearch" placeholder="Kanal ya da program ara…" value="${esc(liveQ)}" autocomplete="off"></div>
      ${body}
      <div class="lnote">Yayınlar kanalların kendi sitelerinden ve herkese açık resmi yayın adreslerinden gelir · yayın akışı: open-epg.com</div>
    </main>`;
  liveHero(heroList);
  bindLiveTabs();
  V.querySelectorAll('.track').forEach(t => { const sc = t.querySelector('.scroller');
    t.querySelector('.l').onclick = () => sc.scrollBy({ left: -sc.clientWidth * .85 }); t.querySelector('.r').onclick = () => sc.scrollBy({ left: sc.clientWidth * .85 }); });
  $('#lchips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; liveCat = b.dataset.c; livePage(); };
  let qt; $('#lq').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { liveQ = e.target.value; livePage().then(() => { const i = $('#lq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 250); };
  V.onclick = e => {
    const f = e.target.closest('.lfav');
    if (f) { e.stopPropagation(); const list = store.get('liveFav', []); const n = f.dataset.f;
      store.set('liveFav', list.includes(n) ? list.filter(x => x !== n) : [...list, n]); return livePage(); }
    const t = e.target.closest('.lcard'); if (t) playLive(findCh(t.dataset.n));
  };
  if (keepScroll) window.scrollTo(0, keepScroll);
  // the guide loads in the background; refresh each minute while the page is open
  if (!EPG) loadEpg().then(() => { if (current === 'live') livePage(); });
  clearInterval(_liveTick);
  _liveTick = setInterval(() => { if (current !== 'live' || liveSrc() !== 'vitrin') return clearInterval(_liveTick);
    if (!playerOpen() && !$('#modal').classList.contains('on') && document.activeElement?.id !== 'lq') livePage(); }, 60000);
}

// full day schedule in the detail modal
function showSchedule(name) {
  const ch = findCh(name), nn = nowNext(name), M = $('#modal'), B = $('#mbox');
  mstack = [];
  M.classList.add('on'); document.body.style.overflow = 'hidden'; M.scrollTop = 0;
  const t = Date.now();
  let day = '';
  const rows = nn.list.filter(p => p.e > t - 3600e3).map(p => {
    const dd = new Date(p.s).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
    const head = dd !== day ? `<div class="sday">${dd}</div>` : ''; day = dd;
    const on = p.s <= t && p.e > t, past = p.e <= t;
    return head + `<div class="srow2${on ? ' on' : ''}${past ? ' past' : ''}"><span class="stime">${hhmm(p.s)}</span>
      <div><b>${esc(p.t)}</b>${on ? ' <em>ŞİMDİ</em>' : ''}${p.c ? `<span class="scat">${esc(p.c)}</span>` : ''}${p.d && p.d !== p.t ? `<p>${esc(p.d)}</p>` : ''}</div></div>`;
  }).join('');
  B.innerHTML = `<div class="schead" style="--lc:${ch.c}"><button class="mclose" id="mx">×</button>
      <img src="${logoOf(ch)}" alt="" onerror="this.remove()"><div><h2>${esc(name)}</h2><div class="meta">${nn.now ? 'Şimdi: ' + esc(nn.now.t) : 'Yayın akışı'}</div></div>
      <button class="btn pri" id="scPlay">▶&nbsp; Canlı izle</button></div>
    <div class="mbody">${rows || '<div class="empty">Yayın akışı bilgisi yok.</div>'}</div>`;
  $('#mx').onclick = closeDetail;
  $('#scPlay').onclick = () => { closeDetail(); playLive(ch); };
  const cur = B.querySelector('.srow2.on'); if (cur) setTimeout(() => cur.scrollIntoView({ block: 'center' }), 50);
}

function streamOfLivePage(html) {
  const h = html.replace(/&quot;/g, '"').replace(/&amp;/g, '&').split('\\/').join('/');
  const all = h.match(/https:[^"'\s<>()]+?\.m3u8[^"'\s<>()]*/g) || [];
  return all.find(u => !/fragman|trailer|vast|\/ads?\//i.test(u)) || null;
}

async function playLive(ch) {
  if (!ch) return;
  if (!host && !ch.stream) return window.open(ch.page, '_blank');
  let url = ch.stream;
  let ref = ch.ref || '';
  if (!url && ch.page) {
    toast(ch.n + ' açılıyor…');
    try { const r = await proxyGet(ch.page); if (r.status === 200) url = streamOfLivePage(r.body); } catch {}
  }
  if (!url && ch.alt) { url = ch.alt; ref = ch.altRef || ''; }   // public direct stream of a curated channel
  // channels that broadcast live on their official YouTube channel
  if (!url && ch.yt && host) {
    try {
      const r = await proxyGet('https://www.youtube.com/' + ch.yt + '/live');
      const mark = '<link rel="canonical" href="https://www.youtube.com/watch?v=';
      const at = r.body ? r.body.indexOf(mark) : -1;
      const m = at >= 0 ? [null, r.body.substr(at + mark.length, 11)] : null;
      if (m && /"isLive":true/.test(r.body)) { openPlayer({ kind: 'yt', id: m[1], label: 'YouTube' }, ch.n, liveSub(ch.n), null); return keepLiveSub(ch.n); }
    } catch {}
  }
  if (!url && ch.page) { toast('▶ ' + ch.n + ' kendi sayfasında açılıyor — Esc ile kapat'); return host.postMessage('watch:' + ch.page); }
  if (!url) return toast(ch.n + ' şu an açılamıyor');
  try { localStorage.setItem('liveLast', ch.n); } catch {}
  if (host) host.postMessage('cors:' + JSON.stringify({ url, ref }));   // let the exe relay this stream's host (no CORS on most CDNs)
  await loadEpg().catch(() => {});
  openPlayer({ kind: 'live', url, ref, page: ch.page, alt: ch.alt && ch.alt !== url ? ch.alt : null, altRef: ch.altRef, label: /medya\.trt/.test(url) ? 'TRT' : 'resmi yayın' }, ch.n, liveSub(ch.n), null);
  keepLiveSub(ch.n);
}
// keep "now / next" in the player's title bar current while the channel plays
let _subTick;
function keepLiveSub(name) {
  clearInterval(_subTick);
  _subTick = setInterval(() => {
    const P = document.getElementById('player');
    if (!playerOpen() || P.querySelector('.pl-t b').textContent !== name) return clearInterval(_subTick);
    const sp = P.querySelector('.pl-t span'), label = sp.textContent.split(' · ').pop();
    sp.textContent = liveSub(name) + ' · ' + label;
  }, 30000);
}

// hls.js (with the exe's CORS relay) for the channels' CDNs; native HLS as fallback
function liveAttach(src, stage, q) {
  const v = document.createElement('video');
  v.controls = true; v.autoplay = true;
  stage.innerHTML = ''; stage.appendChild(v);
  const fallback = () => {
    if (src.alt && host) {   // the channel's other public stream
      const alt = src.alt; src.alt = null; src.url = alt;
      if (stage._hls) { try { stage._hls.destroy(); } catch {} stage._hls = null; }
      host.postMessage('cors:' + JSON.stringify({ url: alt, ref: src.altRef || '' }));
      return liveAttach(src, stage, q);
    }
    if (src.page && host) { toast('Yayın doğrudan açılamadı, kanalın sayfası açılıyor'); closePlayer(); host.postMessage('watch:' + src.page); }
    else { stage.innerHTML = '<div class="pl-wait">Yayın şu an açılamıyor.</div>'; }
  };
  if (window.Hls && Hls.isSupported()) {
    const hls = new Hls({ lowLatencyMode: false, capLevelToPlayerSize: false, maxBufferLength: 30 });
    hls.loadSource(src.url); hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const lv = hls.levels;
      if (lv.length) { hls.nextLevel = lv.length - 1; }   // start at the best quality, ABR may step down
      // Turkish audio when the stream offers several
      const at = hls.audioTracks || [], tr = at.findIndex(t => /^(tr|tur)/i.test(t.lang || t.name || ''));
      if (tr >= 0) hls.audioTrack = tr;
      if (lv.length > 1) {
        q.innerHTML = '<option value="-1">Otomatik</option>' + lv.map((l, i) => `<option value="${i}">${l.height ? l.height + 'p' : Math.round(l.bitrate / 1000) + ' kbps'}</option>`).reverse().join('');
        q.value = String(lv.length - 1); q.style.display = '';
        q.onchange = () => { hls.currentLevel = +q.value; };
      }
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    });
    let tries = 0;
    hls.on(Hls.Events.ERROR, (e, data) => {
      if (!data.fatal) return;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && tries++ < 2) return hls.startLoad();
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && tries++ < 3) return hls.recoverMediaError();
      hls.destroy();
      // last try: the browser's own HLS
      v.src = src.url; v.play().catch(() => {});
      v.addEventListener('error', fallback, { once: true });
    });
    stage._hls = hls;
  } else {
    v.src = src.url; v.addEventListener('error', fallback, { once: true }); v.play().catch(() => {});
  }
}

/* ---------- new episodes of shows in Listem ---------- */
// per member: epstate = { [tvId]: { last: 'date|s|e', fresh: bool, label } }
const epState = () => store.get('epstate', {});
const isFresh = it => it && it.type === 'tv' && !!epState()[it.id]?.fresh;
function clearFresh(id) {
  const st = epState(); if (st[id]?.fresh) { st[id].fresh = false; store.set('epstate', st); }
}
let _epTimer;
async function checkNewEpisodes() {
  clearTimeout(_epTimer); _epTimer = setTimeout(checkNewEpisodes, 2 * 3600e3);
  const shows = myList.filter(x => x.type === 'tv');
  if (!shows.length) return;
  const st = epState(), today = new Date().toISOString().slice(0, 10), fresh = [];
  await runPool(shows, 3, async s => {
    let d; try { d = await api(`/tv/${s.id}`, { _t: today + new Date().getHours() }); } catch { return; }   // _t: skip our cache
    const e = d.last_episode_to_air; if (!e || !e.air_date || e.air_date > today) return;
    const key = `${e.air_date}|${e.season_number}|${e.episode_number}`;
    const prev = st[s.id];
    const label = `${e.season_number}. Sezon ${e.episode_number}. Bölüm${e.name && !/^(bölüm|episode) \d+$/i.test(e.name) ? ' · ' + e.name : ''}`;
    if (!prev) { st[s.id] = { last: key, fresh: false, label }; return; }   // first look: remember, don't announce old episodes
    if (prev.last !== key) { st[s.id] = { last: key, fresh: true, label }; fresh.push({ s, d, label }); }
  });
  store.set('epstate', st);
  if (!fresh.length) return;
  if (host) {
    const one = fresh[0];
    host.postMessage('notify:' + JSON.stringify(fresh.length === 1
      ? { title: 'Yeni bölüm: ' + (one.d.name || one.s.title), body: one.label, tag: 'tv:' + one.s.id }
      : { title: fresh.length + ' dizinde yeni bölüm var', body: fresh.map(f => f.d.name || f.s.title).join(', '), tag: 'tv:' + one.s.id }));
  }
  toast('🔔 ' + (fresh.length === 1 ? (fresh[0].d.name || fresh[0].s.title) + ' — yeni bölüm' : fresh.length + ' dizinde yeni bölüm'));
  if (current === 'home') home();
}
function freshRow(rows) {
  const st = epState();
  const items = myList.filter(x => x.type === 'tv' && st[x.id]?.fresh);
  if (!items.length) return;
  addRow(rows, '🔔 Listemden yeni bölümler', '', async () => items);
}
function onOpenTag(tag) {
  const [type, id] = String(tag).split(':');
  if (type === 'tv' && id) openDetail({ id: +id, type: 'tv' });
}
