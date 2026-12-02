/* Vitrin — anahtarsız kullanım.
 * TMDB anahtarı girilmediyse film ve dizi bilgisi, afişler, bölümler ve arama Stremio'nun herkese açık
 * Cinemeta servisinden gelir (anahtar gerekmez, IMDb kimlikleri: eklentilerin kaynakları doğrudan çalışır).
 * TMDB anahtarı Ayarlar › Veri ve API'den eklenirse Vitrin Türkçe başlıklar, Bana Öner, oyuncu sayfaları ve
 * platform bilgisiyle tam haline geçer.
 */
const CINEMETA = 'https://v3-cinemeta.strem.io/manifest.json';
const CM = { url: CINEMETA, manifest: { id: 'com.linvo.cinemeta', name: 'Cinemeta', resources: ['catalog', 'meta'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } };
const lite = () => !KEY;
const GENRE_TR = { Action: 'Aksiyon', Adventure: 'Macera', Animation: 'Animasyon', Biography: 'Biyografi', Comedy: 'Komedi', Crime: 'Suç', Documentary: 'Belgesel',
  Drama: 'Dram', Family: 'Aile', Fantasy: 'Fantastik', History: 'Tarih', Horror: 'Korku', Mystery: 'Gizem', Romance: 'Romantik', 'Sci-Fi': 'Bilimkurgu', Sport: 'Spor',
  Thriller: 'Gerilim', War: 'Savaş', Western: 'Western', 'Reality-TV': 'Gerçeklik', 'Talk-Show': 'Talk show', 'Game-Show': 'Yarışma' };
const trGenre = g => GENRE_TR[g] || g;

async function cmCatalog(type, id, extra = {}) {
  const ex = Object.entries(extra).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const j = await afetch(`https://v3-cinemeta.strem.io/catalog/${type}/${id}${ex ? '/' + ex : ''}.json`, { timeout: 20000 });
  return (j.metas || []).filter(m => m.id && m.poster).map(m => cmItem(m, type));
}
function cmItem(m, type) {
  const it = metaItem(m, CM, type);
  it.overview = m.description || '';
  it.gtxt = (m.genres || m.genre || []).slice(0, 3).map(trGenre);
  it.runtime = parseInt(m.runtime) || 0;   // "142 min"
  return it;
}
const notSeen = L => L.filter(x => !(SET.hideSeen && isSeen(x)));

/* ---------- ana sayfa ---------- */
async function homeLite() {
  const V = $('#view');
  V.innerHTML = `<section id="hero"><div class="bd"></div><div class="in"></div><div id="hdots"></div></section><main id="rows"></main>`;
  const rows = $('#rows');
  continueRow(rows);
  cmCatalog('movie', 'top').then(L => hero(L.filter(x => x.backdropUrl && x.overview).slice(0, 6))).catch(() => {});
  const y = new Date().getFullYear();
  addRow(rows, 'Popüler filmler', '', async () => notSeen(await cmCatalog('movie', 'top')));
  addRow(rows, 'Popüler diziler', '', async () => notSeen(await cmCatalog('series', 'top')));
  addonRows(rows);   // kurulu eklentilerin katalogları
  addRow(rows, 'Bu yılın filmleri', String(y), async () => notSeen(await cmCatalog('movie', 'year', { genre: y }).catch(() => cmCatalog('movie', 'year', { genre: y - 1 }))), 'wide');
  addRow(rows, 'Öne çıkan filmler', 'IMDb puanı yüksek', async () => notSeen(await cmCatalog('movie', 'imdbRating')));
  addRow(rows, 'Öne çıkan diziler', 'IMDb puanı yüksek', async () => notSeen(await cmCatalog('series', 'imdbRating')));
  for (const [g, t] of [['Comedy', 'movie'], ['Animation', 'movie'], ['Thriller', 'movie'], ['Crime', 'series'], ['Documentary', 'movie']])
    addRow(rows, trGenre(g) + (t === 'series' ? ' dizileri' : ' filmleri'), '', async () => notSeen(await cmCatalog(t, 'top', { genre: g })));
  rows.insertAdjacentHTML('beforeend', `<div class="litehint">Bilgiler Cinemeta'dan, İngilizce geliyor. Türkçe başlık ve özetler, Bana Öner ve oyuncu sayfaları için
    <button class="more" id="lhKey">TMDB anahtarı ekle</button></div>`);
  $('#lhKey').onclick = () => showKey();
}

/* ---------- Filmler / Diziler ---------- */
async function browseLite(type) {
  const t = type === 'tv' ? 'series' : 'movie', V = $('#view');
  const genres = Object.keys(GENRE_TR).filter(g => t === 'series' || !/-(TV|Show)$/.test(g));
  const st = { cat: 'top', genre: '', skip: 0, items: [] };
  V.innerHTML = `<div class="page"><h1>${t === 'series' ? 'Diziler' : 'Filmler'}</h1><div class="sub">Cinemeta kataloğu</div>
    <div class="filters"><div><div class="lbl" style="font-size:12px;color:var(--tx3);font-weight:700;margin-bottom:8px">SIRALA</div>
      <span class="seg" id="lbCat"><button data-c="top" class="on">Popüler</button><button data-c="imdbRating">Öne çıkan</button><button data-c="year">Yeni</button></span></div>
      <div><div class="lbl" style="font-size:12px;color:var(--tx3);font-weight:700;margin-bottom:8px">TÜR</div>
      <select id="lbGen"><option value="">Hepsi</option>${genres.map(g => `<option value="${g}">${trGenre(g)}</option>`).join('')}</select></div></div>
    <div id="lbGrid"><div class="empty">Yükleniyor…</div></div><div style="text-align:center;margin-top:24px"><button class="btn sec" id="lbMore" style="display:none">Daha fazla</button></div></div>`;
  const load = async more => {
    if (!more) { st.skip = 0; st.items = []; $('#lbGrid').innerHTML = '<div class="empty">Yükleniyor…</div>'; }
    const extra = st.cat === 'year' ? { genre: new Date().getFullYear(), skip: st.skip || '' } : { genre: st.genre, skip: st.skip || '' };
    let L = []; try { L = await cmCatalog(t, st.cat, extra); } catch {}
    if (st.cat === 'year' && st.genre) L = L.filter(x => (x.gtxt || []).includes(trGenre(st.genre)));
    const have = new Set(st.items.map(k)); st.items.push(...L.filter(x => !have.has(k(x))));
    st.skip += 100;
    $('#lbGrid').innerHTML = st.items.length ? gridHTML(st.items) : '<div class="empty">Bir şey bulunamadı.</div>';
    bindCards($('#lbGrid'), st.items);
    $('#lbMore').style.display = L.length >= 50 ? '' : 'none';
  };
  $('#lbCat').onclick = e => { const b = e.target.closest('button'); if (!b) return; st.cat = b.dataset.c; $('#lbCat').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); load(); };
  $('#lbGen').onchange = e => { st.genre = e.target.value; load(); };
  $('#lbMore').onclick = () => load(true);
  load();
}

/* ---------- arama ---------- */
async function searchLite(q) {
  const V = $('#view');
  V.innerHTML = `<div class="page"><h1>“${esc(q)}”</h1><div class="sub">Arama sonuçları</div><div id="sgrid"><div class="empty">Aranıyor…</div></div></div>`;
  const [a, b] = await Promise.all(['movie', 'series'].map(t => cmCatalog(t, 'top', { search: q }).catch(() => [])));
  if (current !== 'search') return;
  const items = [...a, ...b].sort((x, y) => (y.vote || 0) - (x.vote || 0));
  $('#sgrid').innerHTML = items.length ? gridHTML(items) : `<div class="empty">Bir şey bulunamadı.</div>`;
  bindCards($('#sgrid'), items);
  addonSearch(q, V.querySelector('.page'));
}

/* ---------- Bana Öner: Cinemeta'nın tür, yıl ve IMDb puanıyla ---------- */
// Mod → Cinemeta türleri; dönem yayın yılından, "en az puan" IMDb puanından süzülür.
async function suggestLite(S, m, types) {
  const min = Math.max(S.min, m.min || 0);
  const okEra = y => !y ? S.era === 'any' : S.era === 'new' ? y >= 2020 : S.era === '10s' ? y >= 2010 && y <= 2019 : S.era === 'old' ? y <= 1999 : true;
  const genres = (m.cg && m.cg.length) ? m.cg : [''];
  const reqs = [];
  for (const type of types) {
    const t = type === 'tv' ? 'series' : 'movie';
    for (const g of genres) {
      // klasikler için puan sıralı katalog, diğerleri için popüler + puan sıralı; rastgele sayfa
      const cats = S.era === 'old' ? ['imdbRating'] : ['top', 'imdbRating'];
      for (const c of cats) {
        const skip = [0, 0, 100, 200][Math.floor(Math.random() * 4)];
        reqs.push(cmCatalog(t, c, { genre: g, skip: skip || '' }).catch(() => []));
      }
      if (S.era === 'new') reqs.push(cmCatalog(t, 'year', { genre: new Date().getFullYear() - Math.floor(Math.random() * 3) }).then(L => g ? L.filter(x => (x.gtxt || []).includes(trGenre(g))) : L).catch(() => []));
    }
  }
  const seenK = new Set();
  const all = (await Promise.all(reqs)).flat().filter(x => !seenK.has(k(x)) && seenK.add(k(x)));
  const short = x => !S.short || x.type !== 'movie' || !x.runtime || x.runtime <= 105;
  return shuffle(all.filter(x => x.vote >= min && okEra(+year(x.date)) && short(x) && !(SET.hideSeen && isSeen(x)) && (x.posterUrl || x.poster)));
}

document.head.insertAdjacentHTML('beforeend', `<style>
.litehint{color:var(--tx3);font-size:13px;padding:10px 44px 40px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.litehint .more{margin:0}
</style>`);
