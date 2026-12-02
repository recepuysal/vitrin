/* Vitrin — Canlı TV: eklentilerden kanallar.
 * Kurulu eklentilerin "tv" türündeki katalogları Canlı TV sayfasında kendi sekmesinde listelenir.
 * Bölge (Ayarlar › Genel › Bölge) varsayılan listeyi seçer: Türkiye → Türkçe kanallar.
 * Vitrin hiçbir TV eklentisiyle birlikte gelmez; eklenen eklentinin sunduğu yayınlardan kullanıcı sorumludur.
 */
const LANG_RE = /^(Albanian|Arabic|Armenian|Azerbaijani|Bengali|Bosnian|Bulgarian|Catalan|Chinese|Croatian|Czech|Danish|Dutch|English|Estonian|Finnish|French|Georgian|German|Greek|Hebrew|Hindi|Hungarian|Indonesian|Italian|Japanese|Kannada|Kazakh|Khmer|Korean|Kurdish|Latvian|Lithuanian|Macedonian|Malay|Malayalam|Marathi|Mongolian|Norwegian|Panjabi|Pashto|Persian|Polish|Portuguese|Romanian|Russian|Serbian|Slovak|Slovenian|Spanish|Swedish|Tamil|Telugu|Thai|Turkish|Ukrainian|Urdu|Uzbek|Vietnamese)$/i;
const LANG_TR = { Turkish: 'Türkçe', English: 'İngilizce', German: 'Almanca', French: 'Fransızca', Spanish: 'İspanyolca', Arabic: 'Arapça', Russian: 'Rusça', Azerbaijani: 'Azerbaycanca',
  Kurdish: 'Kürtçe', Italian: 'İtalyanca', Dutch: 'Felemenkçe', Persian: 'Farsça', Greek: 'Yunanca', Bulgarian: 'Bulgarca', Albanian: 'Arnavutça', Bosnian: 'Boşnakça', Kazakh: 'Kazakça',
  Uzbek: 'Özbekçe', Portuguese: 'Portekizce', Polish: 'Lehçe', Romanian: 'Rumence', Ukrainian: 'Ukraynaca', Hindi: 'Hintçe', Japanese: 'Japonca', Korean: 'Korece', Chinese: 'Çince' };
const CAT_TR = { All: 'Tüm kanallar', Animation: 'Animasyon', Auto: 'Otomobil', Business: 'Ekonomi', Classic: 'Klasik', Comedy: 'Komedi', Cooking: 'Yemek', Culture: 'Kültür',
  Documentary: 'Belgesel', Education: 'Eğitim', Entertainment: 'Eğlence', Family: 'Aile', General: 'Genel', Kids: 'Çocuk', Legislative: 'Meclis', Lifestyle: 'Yaşam', Movies: 'Film',
  Music: 'Müzik', News: 'Haber', Outdoor: 'Doğa', Public: 'Kamu', Relax: 'Rahatla', Religious: 'Dini', Science: 'Bilim', Series: 'Dizi', Shop: 'Alışveriş', Sports: 'Spor',
  Travel: 'Gezi', Weather: 'Hava durumu' };
const REGION_LANG = { TR: /turk/i, AZ: /azerbaijan/i, US: /english/i, GB: /english/i, DE: /german/i, FR: /french/i, NL: /dutch/i };

const tvAddons = () => addonsGet().filter(a => a.on !== false && (a.manifest.catalogs || []).some(c => c.type === 'tv') && supports(a.manifest, 'stream', 'tv', ''));
// "All IPTV Turkish" → "Turkish" (eklenti adını katalog adından at)
const catLabel = (a, c) => { const n = String(c.name || c.id).replace(new RegExp('^' + a.manifest.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '').trim() || c.id; return n; };
// varsayılan: kurulu bir TV eklentisi varsa onun kanalları (kullanıcı "Vitrin kanalları"nı seçerse o hatırlanır)
const liveSrc = () => {
  const L = tvAddons(), s = SET.liveSrc;
  if (s === 'vitrin' || (s && L.some(a => a.url === s))) return s;
  return L.length ? L[0].url : 'vitrin';
};

// Canlı TV sayfasının üstündeki kaynak sekmeleri
function liveTabsHTML() {
  const L = tvAddons(); if (!L.length) return '';
  const s = liveSrc();
  return `<div class="ltabs" id="ltabs"><span class="seg"><button data-s="vitrin" class="${s === 'vitrin' ? 'on' : ''}">📡 Vitrin kanalları</button>${L.map(a => `<button data-s="${esc(a.url)}" class="${s === a.url ? 'on' : ''}">${esc(a.manifest.name)}</button>`).join('')}</span></div>`;
}
function bindLiveTabs() {
  const t = document.getElementById('ltabs'); if (!t) return;
  t.onclick = e => { const b = e.target.closest('button'); if (!b) return; SET.liveSrc = b.dataset.s; applySettings(); livePage(); };
}

/* ---------- eklenti kanalları sayfası (Vitrin kanallarıyla aynı tasarım) ---------- */
// her kanala adından türeyen sabit bir renk (Vitrin kanallarının paleti)
const TV_COLORS = ['#922b21', '#1f618d', '#117a65', '#7d3c98', '#b9770e', '#2e4053', '#239b56', '#a04000', '#2471a3', '#6c3483', '#c0392b', '#1e8449'];
const tvColor = n => { let h = 0; for (const ch of String(n)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return TV_COLORS[h % TV_COLORS.length]; };
// kanal adı (ve eklentinin verdiği türler) → grup
const TV_GROUPS = [
  ['cocuk', 'Çocuk', /çocuk|cocuk|kids|cartoon|minika|disney ?(jr|junior|channel)|nick|baby|cizgi|çizgi|boomerang|cbeebies|spacetoon|zarok|animation/i],
  ['spor', 'Spor', /spor|sport|bein|futbol|football|soccer|\bfb ?tv|\bgs ?tv|bjk|tjk|eurosport|arena|nba|golf|tennis|racing|\bufc\b|wwe/i],
  ['haber', 'Haber', /haber|news|\bntv\b|cnn|tgrt|halk ?tv|sözcü|sozcu|bloomberg|ekonomi|finans|business|tv100|global|\bdha\b|\baa\b|meclis|tbmm|weather|hava/i],
  ['belgesel', 'Belgesel', /belgesel|documentar|nat ?geo|national geographic|discovery|history|animal|earth|travel|gezi|science|bilim|doğa|doga|outdoor|cooking|yemek|food/i],
  ['muzik', 'Müzik', /müzik|muzik|music|power ?(tk|türk|turk|tv|love|dance)|kral|number ?1|dream ?t|\bmtv\b|radyo|\bfm\b|hits|tempo|ton tv|akustik/i],
  ['dini', 'Dini', /diyanet|dini|semerkand|lalegül|lalegul|kuran|quran|religious|hilal|beyaz tv|\bilke|vav tv|sercem|dost tv|mekke|islam/i],
  ['film', 'Film ve dizi', /film|movie|cine|sinema|dizi|series|drama|\bfx\b|action|yeşilçam|yesilcam|hbo|amc|axn|fox|comedy|classic|klasik/i],
];
const tvGroup = m => { const t = (m.name || '') + ' ' + (m.genres || []).join(' '); for (const [k, , re] of TV_GROUPS) if (re.test(t)) return k; return 'diger'; };
const TV_GLABEL = Object.fromEntries([...TV_GROUPS.map(([k, l]) => [k, l]), ['diger', 'Ulusal']]);
const TV_ORDER = ['diger', 'haber', 'spor', 'film', 'cocuk', 'muzik', 'belgesel', 'dini'];   // ekranda sıra (algılama sırası ayrı)
const _tvCache = new Map();
let _tvQ = '', _tvG = 'all', _tvHero;

function tvCard(m, list) {
  const fav = store.get('tvFav', []).some(f => f.id === m.id);
  return `<div class="lcard" data-id="${esc(m.id)}" style="--lc:${tvColor(m.name)}"><div class="lthumb">
      ${m.logo ? `<img class="llogo" src="${esc(m.logo)}" alt="${esc(m.name)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'lname',textContent:this.alt}))">` : `<span class="lname">${esc(m.name)}</span>`}
      <span class="llive"><i></i>CANLI</span><span class="lfav${fav ? ' on' : ''}" title="Favori">★</span></div>
    <div class="lmeta"><b>${esc(m.name)}</b><span>${esc(TV_GLABEL[m.g || tvGroup(m)] || '')}</span></div></div>`;
}
function tvRow(id, title, list) {
  return `<section class="row" data-row="${id}"><h2>${esc(title)}<small>${list.length} kanal</small></h2>
    <div class="track"><button class="arrow l"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6"><path d="m15 18-6-6 6-6"/></svg></button>
    <div class="scroller">${list.map(m => tvCard(m)).join('')}</div>
    <button class="arrow r"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6"><path d="m9 18 6-6-6-6"/></svg></button></div></section>`;
}
function tvHero(a, list, label) {
  const H = document.getElementById('lhero'); if (!H) return;
  clearInterval(_tvHero);
  H.style.display = '';
  if (!list.length) {   // kanallar gelene kadar: eklentinin adı (alan hiç gizlenmez, yoksa sayfa üst çubuğun altına kayıyor)
    H.style.setProperty('--lc', tvColor(a.manifest.name));
    H.innerHTML = `<div class="in"><div class="kicker"><span class="llive inline"><i></i>CANLI</span> ${esc(label)}</div><h1>${esc(a.manifest.name)}</h1>
      <div class="meta"><span>Kanallar yükleniyor…</span></div></div>`;
    return;
  }
  let i = 0;
  const show = j => {
    i = j; const m = list[j], fav = store.get('tvFav', []).some(f => f.id === m.id);
    H.style.setProperty('--lc', tvColor(m.name));
    H.innerHTML = `${m.logo ? `<div class="lhbg" style="background-image:url('${esc(m.logo)}')"></div>` : ''}
      <div class="in"><div class="kicker"><span class="llive inline"><i></i>CANLI</span> ${esc(m.why || TV_GLABEL[tvGroup(m)])}</div>
        ${m.logo ? `<img class="lhlogo" src="${esc(m.logo)}" alt="" onerror="this.remove()">` : ''}
        <h1>${esc(m.name)}</h1>
        <div class="meta"><span>${esc(a.manifest.name)}</span><span class="dot"></span><span>${esc(label)}</span></div>
        <div class="btns" style="margin-top:22px"><button class="btn pri" id="thPlay">▶&nbsp; İzle</button>
          <button class="btn sec" id="thFav">${fav ? '★ Favorilerde' : '☆ Favorilere ekle'}</button></div></div>
      ${list.length > 1 ? `<div id="hdots">${list.map((_, x) => `<b data-j="${x}" class="${x === j ? 'on' : ''}"></b>`).join('')}</div>` : ''}`;
    $('#thPlay').onclick = () => playChannel(a, m);
    $('#thFav').onclick = () => { toggleTvFav(a, m); iptvPage(); };
    const d = document.getElementById('hdots'); if (d) d.onclick = e => { if (e.target.dataset.j) { show(+e.target.dataset.j); restart(); } };
  };
  const restart = () => { clearInterval(_tvHero); if (list.length > 1 && SET.heroAuto !== false) _tvHero = setInterval(() => { if (current !== 'live' || !document.getElementById('lhero')) return clearInterval(_tvHero); show((i + 1) % list.length); }, 9000); };
  show(0); restart();
}
function toggleTvFav(a, m) {
  const F = store.get('tvFav', []);
  store.set('tvFav', F.some(f => f.id === m.id) ? F.filter(f => f.id !== m.id) : [{ id: m.id, name: m.name, logo: m.logo, addon: a.url }, ...F]);
}

async function iptvPage() {
  const V = $('#view'), a = tvAddons().find(x => x.url === liveSrc());
  const cats = (a.manifest.catalogs || []).filter(c => c.type === 'tv' && !(c.extra || []).some(e => e.isRequired && e.name !== 'skip'));
  const langs = cats.filter(c => LANG_RE.test(catLabel(a, c))), kinds = cats.filter(c => !langs.includes(c));
  const key = 'liveCat:' + a.url;
  let cur = SET[key] && cats.find(c => c.id === SET[key]);
  if (!cur) cur = langs.find(c => (REGION_LANG[SET.region] || /turk/i).test(catLabel(a, c))) || cats[0];
  const lab = c => { const n = catLabel(a, c); return LANG_TR[n] || CAT_TR[n] || n; };
  const ck = a.url + '|' + cur.id;
  const st = _tvCache.get(ck) || { items: [], skip: 0, done: false };
  _tvCache.set(ck, st);
  const keep = window.scrollY;
  V.innerHTML = `<section id="lhero" class="lhero"></section>
    <main class="pull lmain">
      <div class="lbarline" style="margin-bottom:14px">${liveTabsHTML()}
        <select id="tvCat" class="tvsel" title="Kanal listesi">
          ${langs.length ? `<optgroup label="Dil / bölge">${langs.map(c => `<option value="${esc(c.id)}" ${c === cur ? 'selected' : ''}>${esc(lab(c))}</option>`).join('')}</optgroup>` : ''}
          ${kinds.length ? `<optgroup label="Kategori">${kinds.map(c => `<option value="${esc(c.id)}" ${c === cur ? 'selected' : ''}>${esc(lab(c))}</option>`).join('')}</optgroup>` : ''}</select>
        <input id="tvQ" class="lsearch" placeholder="Kanal ara…" value="${esc(_tvQ)}" autocomplete="off"></div>
      <div class="lbarline"><div class="chips" id="tvChips"></div></div>
      <div id="tvBody"><div class="empty">Kanallar yükleniyor…</div></div>
      <div style="text-align:center;margin-top:10px"><button class="btn sec" id="tvMore" style="display:none">Daha fazla kanal</button></div>
      <div class="lnote">Kanallar ve yayınlar ${esc(a.manifest.name)} eklentisinden gelir; Vitrin bunları barındırmaz.</div>
    </main>`;
  bindLiveTabs();
  $('#tvCat').onchange = e => { SET[key] = e.target.value; _tvQ = ''; _tvG = 'all'; applySettings(); window.scrollTo(0, 0); iptvPage(); };
  let qt; $('#tvQ').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { _tvQ = e.target.value; draw(); }, 200); };

  const draw = () => {
    if (current !== 'live' || !document.getElementById('tvBody')) return;
    const items = st.items.map(m => (m.g = m.g || tvGroup(m), m));
    const fav = store.get('tvFav', []).filter(f => f.addon === a.url);
    const rec = store.get('tvRecent', []).filter(f => f.addon === a.url);
    const counts = {}; items.forEach(m => counts[m.g] = (counts[m.g] || 0) + 1);
    const groups = TV_ORDER.filter(k => counts[k]);
    $('#tvChips').innerHTML = [['all', 'Tümü', items.length], ...(fav.length ? [['fav', '★ Favoriler', fav.length]] : []), ...groups.map(k => [k, TV_GLABEL[k], counts[k]])]
      .map(([k, l, n]) => `<button class="chip${_tvG === k ? ' on' : ''}" data-g="${k}">${esc(l)} <small>${n}</small></button>`).join('');
    const q = nrm(_tvQ);
    let html, lists = {};
    if (_tvG === 'all' && !q) {
      html = (rec.length ? tvRow('rec', 'Son izlenenler', lists.rec = rec) : '') + (fav.length ? tvRow('fav', '★ Favoriler', lists.fav = fav) : '')
        + groups.map(k => tvRow(k, TV_GLABEL[k], lists[k] = items.filter(m => m.g === k))).join('');
    } else {
      const L = lists.grid = (_tvG === 'fav' ? fav : items).filter(m => (_tvG === 'all' || _tvG === 'fav' || m.g === _tvG) && (!q || nrm(m.name).includes(q)));
      html = `<div class="lgrid2" data-row="grid">${L.map(m => tvCard(m)).join('')}</div>` + (L.length ? '' : `<div class="empty">${st.loading ? 'Kanallar yükleniyor…' : q ? 'Aramaya uyan kanal yok.' : 'Bu grupta kanal yok.'}</div>`);
    }
    $('#tvBody').innerHTML = html || `<div class="empty">${st.loading ? 'Kanallar yükleniyor…' : 'Bu listede kanal yok.'}</div>`;
    $('#tvBody').querySelectorAll('.track').forEach(t => { const sc = t.querySelector('.scroller');
      t.querySelector('.l').onclick = () => sc.scrollBy({ left: -sc.clientWidth * .85 }); t.querySelector('.r').onclick = () => sc.scrollBy({ left: sc.clientWidth * .85 }); });
    $('#tvBody').querySelectorAll('[data-row]').forEach(r => { const L = lists[r.dataset.row] || [];
      r.querySelectorAll('.lcard').forEach(el => el.onclick = e => { const m = L.find(x => x.id === el.dataset.id); if (!m) return;
        if (e.target.closest('.lfav')) { toggleTvFav(a, m); return draw(); }
        playChannel(a, m); }); });
    $('#tvMore').style.display = st.done || _tvG === 'fav' ? 'none' : '';
    // tanıtım: son izlenenler, favoriler, sonra logosu olan ilk kanallar
    const seenId = new Set(), feat = [...rec.map(m => ({ ...m, why: 'Son izlediğin' })), ...fav.map(m => ({ ...m, why: 'Favorin' })), ...items.filter(m => m.logo).slice(0, 6)]
      .filter(m => !seenId.has(m.id) && seenId.add(m.id)).slice(0, 6);
    if (!document.querySelector('#lhero .in') || draw._hero !== feat.map(m => m.id).join()) { draw._hero = feat.map(m => m.id).join(); tvHero(a, feat, lab(cur)); }
  };
  $('#tvChips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; _tvG = b.dataset.g; draw(); };
  const more = async () => {
    if (st.loading || st.done) return;
    st.loading = true; draw();
    try {
      const j = await afetch(`${addonBase(a.url)}/catalog/tv/${encodeURIComponent(cur.id)}${st.skip ? '/skip=' + st.skip : ''}.json`, { timeout: 25000 });
      const metas = (j.metas || []).filter(m => m.id && m.name);
      const have = new Set(st.items.map(m => m.id));
      st.items.push(...metas.filter(m => !have.has(m.id)).map(m => ({ id: m.id, name: String(m.name).trim(), logo: m.logo || m.poster || '', genres: m.genres || m.genre || [] })));
      st.skip += metas.length; st.done = !metas.length || metas.length < 20;
    } catch { st.done = true; toast('Kanallar alınamadı'); }
    st.loading = false; draw();
  };
  $('#tvMore').onclick = more;
  draw();
  if (keep) window.scrollTo(0, keep);
  if (!st.items.length) more();
}

// kanalı oynat: eklentinin ilk oynatılabilir yayını; Vitrin oynatıcısında TAB ile diğer yayınlar
async function playChannel(a, m) {
  const ctx = { type: 'tv', id: m.id, title: m.name, sub: 'Canlı · ' + a.manifest.name, key: 'live:' + m.id, live: true };
  const R = store.get('tvRecent', []).filter(r => r.id !== m.id);
  store.set('tvRecent', [{ id: m.id, name: m.name, logo: m.logo, addon: a.url }, ...R].slice(0, 12));
  toast('▶ ' + m.name + ' açılıyor…');
  const st = await sourcesFor(ctx);
  const L = arrange(st.items).filter(canPlay);
  if (!L.length) return toast(st.items.length ? 'Bu kanalın yayını oynatılamıyor' : 'Bu kanal şu an yayında değil');
  playStream(L[0], ctx);
}

document.head.insertAdjacentHTML('beforeend', `<style>
.ltabs{flex:1;min-width:0}
.ltabs .seg{background:#0b0b10b0;backdrop-filter:blur(10px)}
.ltabs .seg button{white-space:nowrap}
.tvsel{background:#ffffff10;border:1px solid var(--line);border-radius:999px;padding:9px 16px;font-weight:700;outline:none;cursor:pointer}
.tvsel:focus{border-color:#ffffff40}
.tvsel option,.tvsel optgroup{background:var(--bg2);color:var(--tx)}
#tvBody .row{margin-bottom:30px}
#tvBody .lgrid2{margin-bottom:20px}
</style>`);
