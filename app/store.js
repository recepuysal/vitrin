/* Vitrin — eklenti mağazası
 * Üstte Vitrin'in önerdikleri (app/addons-store.json), altında Stremio'nun topluluk eklenti kataloğu (canlı).
 * Tek tıkla kurulur; kurulu olanlar işaretlenir. Torrent / debrid / IPTV eklentileri mağazada listelenmez:
 * kullanıcı istediği eklentiyi Ayarlar › Eklentiler'den adresini yapıştırarak yine kendisi ekleyebilir. */
const STORE_CAT = { catalog: 'Katalog', subtitles: 'Altyazı', stream: 'Yayın', other: 'Diğer' };
const STORE_COLLECTION = 'https://api.strem.io/addonscollection.json';
let STORE = null;
const storeKind = m => {
  const r = (m.resources || []).map(x => typeof x === 'string' ? x : x && x.name);
  return r.includes('stream') ? 'stream' : r.includes('subtitles') ? 'subtitles' : r.includes('catalog') || r.includes('meta') ? 'catalog' : 'other';
};
const storeBlocked = m => /torrent|debrid|iptv|magnet|real-?debrid|premiumize|alldebrid/i.test((m.name || '') + ' ' + (m.description || ''));
const storeNorm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');

async function storeLoad() {
  if (STORE) return STORE;
  const out = [], by = new Map();
  const add = (raw, m, pick) => {
    let url; try { url = addonUrl(raw); } catch { return; }
    if (!m || storeBlocked(m)) return;
    const old = by.get(url);
    const cfg = !!(m.behaviorHints && m.behaviorHints.configurationRequired);   // adresi kişiye özel: önce sitesinde ayarlanır
    if (old) { if (!old.logo && m.logo) old.logo = m.logo; if (!old.id && m.id) old.id = m.id; if (cfg) old.cfg = true; return; }   // önerilen + katalogda da var
    const s = { url, id: m.id || '', name: m.name || url, desc: m.note || m.description || '', logo: m.logo || '', kind: m.kind || storeKind(m), pick, cfg };
    by.set(url, s); out.push(s);
  };
  try { const j = await (await fetch('addons-store.json', { cache: 'no-store' })).json(); (j.addons || []).forEach(a => add(a.url, a, true)); } catch {}
  let coll = false;
  try { const c = await afetch(STORE_COLLECTION, { timeout: 15000 }); (Array.isArray(c) ? c : []).forEach(a => a && a.manifest && add(a.transportUrl, a.manifest, false)); coll = true; } catch {}
  STORE = out; STORE.coll = coll;
  return STORE;
}
const storeHas = s => addonsGet().some(a => a.url === s.url || (a.manifest && (s.id ? a.manifest.id === s.id : a.manifest.name === s.name)));

function openStore(kind = '') {
  if (typeof pkTok !== 'undefined') pkTok++;
  $('#picker').classList.add('on'); document.body.style.overflow = 'hidden';
  $('#pkbox').innerHTML = `<div class="pkhead"><h2>Eklenti mağazası</h2><button class="mclose" style="position:static" id="pkX">×</button></div>
    <div class="pksearch"><input id="stQ" placeholder="Eklenti ara… (ör. altyazı, anime, Netflix)" autocomplete="off"></div>
    <div class="chips" id="stCat">${[['', 'Hepsi'], ...Object.entries(STORE_CAT)].map(([k, l]) => `<button class="chip${k === kind ? ' on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
    <div id="stRes"><div class="empty" style="padding:30px">Eklentiler yükleniyor…</div></div>
    <div class="stnote">Önerilenler Vitrin'in seçtikleri; altındakiler Stremio'nun topluluk eklenti kataloğundan. Eklentiler Vitrin'e ait değildir, sundukları içerikten eklentinin sahibi sorumludur.
      Burada olmayan bir eklentiyi Ayarlar › Eklentiler'den adresini yapıştırarak ekleyebilirsin.</div>`;
  $('#pkX').onclick = closePicker;
  $('#stCat').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; $('#stCat').querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b)); storeRender(); };
  let t; $('#stQ').oninput = () => { clearTimeout(t); t = setTimeout(storeRender, 200); };
  $('#stRes').onclick = async e => {
    const c = e.target.closest('[data-cfg]');
    if (c) { window.open(addonBase(c.dataset.cfg) + '/configure', '_blank'); toast('Ayar sayfası tarayıcıda açıldı. Sonunda verdiği eklenti adresini Ayarlar › Eklentiler\'e yapıştır.'); return; }
    const b = e.target.closest('[data-u]'); if (!b) return;
    b.disabled = true; b.textContent = 'Kuruluyor…';
    try { const m = await addonInstall(b.dataset.u); _scache.clear(); toast(m.name + ' kuruldu'); if (typeof renderAddonList === 'function') renderAddonList(); }
    catch (er) { toast(er.message || 'Kurulamadı'); }
    storeRender();
  };
  $('#stQ').focus();
  storeLoad().then(storeRender);
}
function storeRender() {
  const R = document.getElementById('stRes'); if (!R || !STORE) return;
  const q = storeNorm($('#stQ').value.trim()), k = $('#stCat .chip.on')?.dataset.k || '';
  const items = STORE.filter(s => (!k || s.kind === k) && (!q || storeNorm(s.name + ' ' + s.desc).includes(q)));
  const row = s => `<div class="srow adrow strow">
      <div class="adlogo" style="${s.logo ? `background-image:url('${esc(s.logo)}')` : ''}">${s.logo ? '' : esc((s.name || '?')[0])}</div>
      <div class="lab"><b>${esc(s.name)}</b><span>${esc(s.desc.slice(0, 170))}</span><div class="adres"><i>${STORE_CAT[s.kind]}</i></div></div>
      ${storeHas(s) ? '<button class="btn sec sm" disabled>Kurulu ✓</button>' : s.cfg ? `<button class="btn sec sm" data-cfg="${esc(s.url)}" title="Bu eklenti önce kendi sitesinde ayarlanır">Ayarla ↗</button>` : `<button class="btn pri sm" data-u="${esc(s.url)}">Kur</button>`}</div>`;
  const sec = (h, a) => a.length ? `<div class="pksub">${h} <small>${a.length}</small></div><div class="stlist">${a.map(row).join('')}</div>` : '';
  R.innerHTML = (sec('Önerilen', items.filter(s => s.pick)) + sec('Stremio topluluk kataloğu', items.filter(s => !s.pick)))
    || `<div class="empty" style="padding:30px">${STORE.length ? 'Aramana uyan eklenti yok.' : 'Mağaza yüklenemedi, internet bağlantını kontrol et.'}</div>`;
  // açıklamalar içerik diline çevrilir (translate.js): hepsi birden değil, ekrana yaklaşanlar; çeviriler önbellekte kalır
  if (typeof trElement === 'function') {
    const io = storeRender._io || (storeRender._io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { storeRender._io.unobserve(e.target); trElement(e.target); }
    }), { root: document.getElementById('picker'), rootMargin: '400px 0px' }));
    R.querySelectorAll('.strow .lab > span').forEach(s => io.observe(s));
  }
  if (STORE.length && !STORE.coll) R.insertAdjacentHTML('beforeend', '<div class="stnote">Stremio topluluk kataloğuna ulaşılamadı; yalnızca önerilenler gösteriliyor.</div>');
}

document.head.insertAdjacentHTML('beforeend', `<style>
.stlist{border-radius:14px;overflow:hidden;background:var(--card);margin-top:8px}
.stlist .srow:first-child{border-top:0}
#stRes .strow{display:flex;align-items:center;gap:16px;padding:14px 18px}
#stRes .strow .lab{flex:1;min-width:0}
#stRes .strow .btn{flex:0 0 auto;min-width:84px;justify-content:center}
#stRes .strow .adlogo{background-color:#ffffff14}
.pksub small{color:var(--tx3);font-weight:600;margin-left:4px}
.stnote{font-size:12.5px;color:var(--tx3);margin-top:18px;line-height:1.5}
</style>`);
