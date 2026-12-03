/* Özet çevirisi: Cinemeta ve eklentilerden gelen film / dizi / bölüm özetleri çoğu zaman İngilizce.
   Ekrana gelen özetler Ayarlar › İçerik dili neyse ona çevrilir (Google Çeviri, anahtarsız).
   Zaten o dildeyse dokunulmaz; çeviriler bilgisayarda saklanır, aynı yazı bir daha sorulmaz. */
const TR_SEL = '#hero .in p, #pick .spot p, p.ov, .eplist .et p, #adList .adrow .lab > span';   // + kurulu eklenti açıklamaları (mağaza: store.js, görünür olanlar)
const trTarget = () => String(SET.lang || 'tr-TR').slice(0, 2);
const _trMem = new Map();
let _trStore = null;
const trStore = () => _trStore || (_trStore = (() => { try { return JSON.parse(localStorage.getItem('trcache') || '{}'); } catch { return {}; } })());
function trSave() {
  clearTimeout(trSave._t);
  trSave._t = setTimeout(() => {
    const S = trStore(), keys = Object.keys(S);
    if (keys.length > 1500) keys.slice(0, keys.length - 1200).forEach(k => delete S[k]);   // en eskiler gider
    try { localStorage.setItem('trcache', JSON.stringify(S)); } catch {}
  }, 1500);
}
const trKey = (t, tl) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return tl + ':' + t.length + ':' + h; };

let _trBusy = 0; const _trQ = [];
const trSlot = () => new Promise(r => { if (_trBusy < 3) { _trBusy++; r(); } else _trQ.push(r); });
const trDone = () => { const n = _trQ.shift(); n ? n() : _trBusy--; };

function translateText(text, tl = trTarget()) {
  text = String(text || '').trim();
  if (text.length < 12) return Promise.resolve(null);
  const k = trKey(text, tl), S = trStore();
  if (k in S) return Promise.resolve(S[k]);            // null = zaten o dilde
  if (_trMem.has(k)) return _trMem.get(k);
  const p = (async () => {
    await trSlot();
    try {
      const r = await afetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&dt=t&tl=' + tl + '&q=' + encodeURIComponent(text.slice(0, 4500)), { timeout: 12000 });
      const src = r && r[2], out = r && Array.isArray(r[0]) ? r[0].map(x => x && x[0] || '').join('').trim() : '';
      const v = !out || src === tl || out === text ? null : out;
      S[k] = v; trSave();
      return v;
    } catch { _trMem.delete(k); return null; }
    finally { trDone(); }
  })();
  _trMem.set(k, p);
  return p;
}

const _trSet = new WeakMap();   // eleman → bizim yazdığımız metin (kendi değişikliğimizi yeniden çevirmeyelim)
const trOn = () => { try { return SET.autoTr !== false; } catch { return false; } };   // ana betik yüklenmeden önce
function trElement(el) {
  if (!trOn()) return;
  const cur = el.textContent.trim();
  if (_trSet.get(el) === cur || el.dataset.trd === cur) return;
  if (cur.length < 12 || /^(Özet yok|Türkçe özet yok)/.test(cur)) return;
  el.dataset.trd = cur;
  translateText(cur).then(v => {
    if (!v || !el.isConnected || el.textContent.trim() !== cur) return;
    const set = t => { _trSet.set(el, t.trim()); el.textContent = t; };
    set(v);
    el.title = 'Otomatik çeviri — tıkla: orijinali göster';
    el.classList.add('trd');
    let showOrig = false;
    el.onclick = e => {
      e.stopPropagation();
      showOrig = !showOrig; set(showOrig ? cur : v);
      el.title = showOrig ? 'Orijinal metin — tıkla: çeviriyi göster' : 'Otomatik çeviri — tıkla: orijinali göster';
    };
  });
}
function trScan(root) {
  if (!root || !root.querySelectorAll) return;
  if (root.matches && root.matches(TR_SEL)) trElement(root);
  root.querySelectorAll(TR_SEL).forEach(trElement);
}
new MutationObserver(ms => {
  if (!trOn()) return;
  const seen = new Set();
  for (const m of ms) {
    const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (t && t.closest) { const e = t.closest(TR_SEL); if (e) seen.add(e); }
    m.addedNodes.forEach(n => n.nodeType === 1 && trScan(n));
  }
  seen.forEach(trElement);
}).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
setTimeout(() => trScan(document.body), 1500);

document.head.insertAdjacentHTML('beforeend', `<style>
.trd{cursor:help;animation:trfade .35s ease}
@keyframes trfade{from{opacity:.35}to{opacity:1}}
</style>`);
