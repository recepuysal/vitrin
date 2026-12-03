// Vitrin TV kutusu: kumanda ile gezinme. Ok tuşları en yakın afişi/düğmeyi seçer, OK (Enter) açar,
// Geri (Esc) sayfanın kendi kapatma davranışını kullanır. Fare kullanılınca çerçeve gizlenir.
(function () {
  var SEL = '.card[data-i], .lcard, .sitem, .switch, .avwrap, button, a[href], input, select, textarea, [data-v], [tabindex]:not([tabindex="-1"]), .chip, .ep, .season, [onclick]';
  var cur = null, back = [], last = null, lastLayer = null;
  var st = document.createElement('style');
  st.textContent = '/* seçili öğe: uygulamanın kendi diliyle — beyaz ince halka, hafif büyüme, yumuşak geçiş */.tvf{outline:none!important;position:relative;z-index:5}.card .ph{transition:transform .16s cubic-bezier(.2,.7,.2,1),box-shadow .16s,opacity .16s}.card.tvf .ph{transform:scale(1.07);box-shadow:0 0 0 3px rgba(255,255,255,.92),0 14px 36px rgba(0,0,0,.65)!important}.card.tvf .t{color:#fff}body.tvkeys .scroller:has(.tvf) .card:not(.tvf) .ph{opacity:.6}body.tvkeys :is(button,a,[data-v],.chip,.ep,.season,[onclick],[tabindex]){transition:transform .18s,box-shadow .18s,background .18s,color .18s}.tvf:not(.card){box-shadow:0 0 0 2px rgba(255,255,255,.9),0 6px 20px rgba(0,0,0,.5)!important;transform:scale(1.05)}.btn.tvf{box-shadow:0 0 0 3px #0b0b10,0 0 0 6px var(--acc,#e8b84a)!important;transform:scale(1.06);z-index:6}.btn.pri.tvf{background:var(--acc,#e8b84a)!important;color:#1a1205!important}input.tvf,select.tvf,textarea.tvf{transform:none;box-shadow:0 0 0 2px rgba(255,255,255,.9)!important}' +
    '.bd,.bd *{animation:none!important}' +
    // seçilince büyüyen afiş satır kutusunun üstünden/altından kırpılmasın: pay aç, düzen kaymasın diye boşluğu geri al
    '.scroller{padding-top:22px!important;padding-bottom:26px!important;margin-top:-14px;margin-bottom:-10px}' +   // TV kutusu: büyük afişin sürekli yakınlaşması işlemciyi ısıtır, kapalı
    '.lcard .lthumb{transition:transform .16s cubic-bezier(.2,.7,.2,1),box-shadow .16s,opacity .16s}.lcard.tvf .lthumb{transform:scale(1.06);box-shadow:0 0 0 3px rgba(255,255,255,.92),0 12px 30px rgba(0,0,0,.6)!important}body.tvkeys .scroller:has(.tvf) .lcard:not(.tvf) .lthumb{opacity:.6}.lcard.tvf:not(.card){transform:none;box-shadow:none!important}select.tvf{box-shadow:0 0 0 2px #fff!important}.switch.tvf i{box-shadow:0 0 0 2px #fff}.avwrap.tvf{border-radius:50%}.avwrap.tvf::after{opacity:1!important}body.tvkeys{cursor:none}body.tvkeys .card:hover .ph{transform:none}';
  document.head.appendChild(st);

  function visible(e) {
    if (!e.isConnected || e.disabled) return false;
    var r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.bottom < -innerHeight || r.top > innerHeight * 2 || r.right < -innerWidth || r.left > innerWidth * 2) return false;
    var cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || +cs.opacity === 0) return false;
    return e.offsetParent !== null || cs.position === 'fixed';
  }
  // en üstteki katman: soru kutusu > ayrıntı penceresi > sayfa
  // katman ve sabit-öğe sonuçları aynı tuş işlemi boyunca bir kez hesaplanır, sonra kendiliğinden silinir
  var LC = null, FX = null;
  function fresh() { if (!FX) { FX = new Map(); setTimeout(function () { LC = null; FX = null; }, 0); } }
  function layer() { fresh(); return LC || (LC = layer0()); }
  function layer0() {
    var a = document.getElementById('ask'); if (a) return a;
    // en üstteki açık tam ekran katman (kaynaklar listesi, ayrıntı penceresi, ayarlar vb.): z-index en yüksek olan
    var best = null, bz = -1;
    document.querySelectorAll('body > *, #view > *').forEach(function (e) {
      if (e.id === 'view' || e.id === 'top') return;
      var cs = getComputedStyle(e);
      if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return;
      var r = e.getBoundingClientRect(); if (r.width < innerWidth * 0.5 || r.height < innerHeight * 0.5) return;
      if (!e.querySelector(SEL)) return;
      var z = parseInt(cs.zIndex, 10) || 0; if (z >= bz) { bz = z; best = e; }
    });
    return best || document;
  }
  function cands() {
    var L = layer(), out = [];
    L.querySelectorAll(SEL).forEach(function (e) {
      if (e.closest('.card[data-i], .lcard, .sitem') && !e.matches('.card[data-i], .lcard, .sitem')) return;   // kartın içindeki parçalar değil, kartın kendisi
      if (e.matches('.arrow') || e.closest('.switch') && !e.matches('.switch')) return;   // açma/kapama: görünmez kutucuk değil, düğmenin kendisi                                         // satır okları gereksiz: kartlar arasında zaten kayıyoruz
      if (visible(e)) out.push(e);
    });
    return out;
  }
  function center(e) { var r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r }; }
  // ilk seçim: açılan pencerede kaynak > ana düğme > ilk düğme; sayfada sol üstteki afiş
  function initial(L) {
    if (!L.length) return null;
    var pri = L.filter(function (e) { return e.matches('.sitem'); })[0] || L.filter(function (e) { return e.matches('.btn.pri, .pri'); })[0] || L.filter(function (e) { return e.matches('.btn, .src, .ep') && !e.matches('.mclose'); })[0]; if (pri && layer() !== document) return pri;
    // ekranın sol üstüne en yakın kart (yoksa herhangi bir öğe)
    var best = null, bd = 1e9;
    L.forEach(function (e) { var c = center(e), r = c.r; if (r.bottom < 0 || r.top > innerHeight) return;
      var d = Math.max(0, r.top) * 2 + Math.max(0, r.left) + (e.matches('.card, .lcard') ? 0 : 400); if (d < bd) { bd = d; best = e; } });
    return best || L[0];
  }
  function pick(dir) {
    var L = cands(); if (!L.length) return null;
    if ((!cur || !cur.isConnected || L.indexOf(cur) < 0) && last && layer() === lastLayer) {
      // sayfa o bölümü yeniden çizdiyse (örn. öne çıkan afiş değişti) aynı yerdeki öğeyle devam et
      var bx = null, bdd = 1e9;
      L.forEach(function (e) { var c = center(e), d = Math.hypot(c.x - last.x, c.y - last.y) + (e.className === last.cls ? 0 : 60); if (d < bdd) { bdd = d; bx = e; } });
      if (bx && bdd < 250) { cur = bx; }
    }
    if (!cur || !cur.isConnected || L.indexOf(cur) < 0) return initial(L);
    var a = center(cur), C = [];
    L.forEach(function (e) {
      if (e === cur || e.contains(cur) || cur.contains(e)) return;
      var b = center(e);
      // ekranın altına yapışık (sabit) öğeler aşağı basınca 'en alta atlama'ya yol açıyordu: sayfa gezinmesinde yok say
      if (layer() === document && b.r.top > 120 && fixedish(e) === "fixed" && !fixedish(cur)) return;   // üst menü hariç yüzen düğmeler
      // üst menü hiçbir zaman "aşağıda" değildir (seçili öğe kaydırılıp ekranın üstüne çıkınca menüye atlıyordu: İstatistikler)
      if (dir === 'Down' && e.closest('#top') && !cur.closest('#top')) return;
      if (dir === 'Right' && b.r.left >= a.r.right - 8) C.push(e);
      else if (dir === 'Left' && b.r.right <= a.r.left + 8) C.push(e);
      else if (dir === 'Down' && b.r.top >= a.r.bottom - 8) C.push(e);
      else if (dir === 'Up' && b.r.bottom <= a.r.top + 8) C.push(e);
    });
    // üst menü (sabit) ancak sayfanın en başındayken ya da başka yer kalmadıysa seçilsin; ortada yukarı basınca menüye fırlamasın
    if (layer() === document) { var nt = C.filter(function (e) { return !e.closest('#top'); }); if (nt.length && scrollY > 60) C = nt; }
    // sayfanın ortasında yukarıda yalnızca üst menü kaldıysa önce sayfa kaysın (en başa gelince menü seçilir)
    if (layer() === document && dir === 'Up' && scrollY > 60 && C.length && C.every(function (e) { return e.closest('#top'); })) return null;
    var all = C.slice();
    if (!C.length) return null;
    var vert = dir === 'Up' || dir === 'Down';
    if (vert) {
      // aynı sütunda kal: içerikten ekrana yapışık menüye (ayarlardaki sol menü, üst çubuk) atlama; orada bir şey kalmadıysa geç
      var same = C.filter(function (e) { return !!fixedish(e) === !!fixedish(cur); });
      if (same.length) C = same;
      // en yakın sıra: yalnızca bir sonraki satırdakiler arasından seç (birkaç sıra atlamasın)
      var gap = function (e) { var r = e.getBoundingClientRect(); return dir === 'Down' ? r.top - a.r.bottom : a.r.top - r.bottom; };
      var g0 = Math.min.apply(null, C.map(gap));
      C = C.filter(function (e) { return gap(e) <= g0 + 40; });
      // o satırda ekranda görünenleri tercih et
      var vis = C.filter(function (e) { var r = e.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; });
      if (vis.length) C = vis;
    } else {
      // sağ/sol: yalnızca aynı satır (dikeyde örtüşenler); yoksa yerinde kal
      C = C.filter(function (e) { var r = e.getBoundingClientRect(); return r.bottom > a.r.top + a.r.height * 0.3 && r.top < a.r.bottom - a.r.height * 0.3; });
      // aynı satırda yoksa yalnızca yan sütuna geç (ayarlardaki sol menü ↔ içerik); kart satırlarında atlama olmasın
      if (!C.length) C = all.filter(function (e) { var f = fixedish(e), g = fixedish(cur); return f !== g && (f === 'sticky' || g === 'sticky'); });
      if (!C.length) return null;
    }
    var best2 = null, bs = 1e9;
    var pickMem = function (b) {
      // satır hafızası: yukarı/aşağı ile bir satıra dönünce o satırda en son seçilen afiş (ekrandaysa) seçilir
      if (!vert || !b) return b; var sc = b.closest('.scroller'), m = sc && rowMem.get(sc);
      if (!m || m === b || !m.isConnected || C.indexOf(m) < 0) return b;
      var r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth ? m : b;
    };
    C.forEach(function (e) {
      var b = center(e), main = vert ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x), side = vert ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
      var sc = vert ? side + main * 0.2 : main + side * 3;
      if (sc < bs) { bs = sc; best2 = e; }
    });
    return pickMem(best2);
  }
  function fixedish(e) { fresh(); if (FX.has(e)) return FX.get(e); var v = fixedish0(e); FX.set(e, v); return v; }
  function fixedish0(e) { for (var x = e; x && x !== document.body; x = x.parentElement) { var p = getComputedStyle(x).position; if (p === 'fixed' || p === 'sticky') return p; } return ''; }
  var rowMem = new WeakMap(), autoSel = 0;
  function setCur(e) {
    if (cur) cur.classList.remove('tvf');
    cur = e; if (!e) return;
    e.classList.add('tvf');
    var rsc = e.closest('.scroller'); if (rsc) rowMem.set(rsc, e);
    var lr = e.getBoundingClientRect(); last = { x: lr.left + lr.width / 2, y: lr.top + lr.height / 2, cls: e.className.replace(' tvf', '') }; lastLayer = layer();
    if (e.closest('#top') && layer() === document) scrollTo({ top: 0, behavior: 'smooth' });   // yalnızca üst menü seçilince başa dön
    if (e.matches('input,select,textarea,button,a')) e.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement !== document.body && !e.contains(document.activeElement)) document.activeElement.blur();
    var r = e.getBoundingClientRect(), off = r.top < 90 || r.bottom > innerHeight - 20;
    e.scrollIntoView({ block: off ? 'center' : 'nearest', inline: 'center', behavior: 'smooth' });
  }
  // seçili öğenin (yoksa üst katmanın) kaydırılabilir kutusunu bul ve bir adım kaydır; kaydırdıysa true
  function scroller(e) {
    for (var x = e; x && x !== document.body && x !== document.documentElement; x = x.parentElement) {
      var cs = getComputedStyle(x);
      if (/(auto|scroll)/.test(cs.overflowY) && x.scrollHeight > x.clientHeight + 4) return x;
    }
    return null;
  }
  function scrollStep(dir) {
    var L = layer(), box = (cur && cur.isConnected && scroller(cur)) || (L !== document && (scroller(L.querySelector('*') || L) || [].slice.call(L.querySelectorAll('*')).filter(function (x) { var cs = getComputedStyle(x); return /(auto|scroll)/.test(cs.overflowY) && x.scrollHeight > x.clientHeight + 4; })[0]));
    var el = box || document.scrollingElement, before = el.scrollTop, step = (box ? box.clientHeight : innerHeight) * 0.45 * dir;
    if (box) box.scrollBy({ top: step, behavior: 'smooth' }); else scrollBy({ top: step, behavior: 'smooth' });
    var max = el.scrollHeight - el.clientHeight;
    return dir > 0 ? before < max - 2 : before > 2;
  }
  function stepSelect(e, d) {
    var n = e.options.length; if (!n) return;
    e.selectedIndex = (e.selectedIndex + d + n) % n;
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    if (typeof toast === 'function') try { toast(e.options[e.selectedIndex].text); } catch (x) {}
  }
  function playing() { try { return typeof playerOpen === 'function' && playerOpen(); } catch (x) { return false; } }

  addEventListener('keydown', function (ev) {
    // kumandanın Geri tuşu (BrowserBack) sayfayı geçmişte geri götürmesin: Esc gibi davransın
    if (ev.key === 'BrowserBack' && ev.isTrusted) { ev.preventDefault(); ev.stopPropagation(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
    if (playing()) return;                                   // oynatıcı kendi tuşlarını kullanır
    var k = ev.key.replace('Arrow', ''), act = document.activeElement;
    var typing = act && (act.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test(act.type) || act.tagName === 'TEXTAREA');
    if (k === 'Up' || k === 'Down' || k === 'Left' || k === 'Right') {
      // yazı kutusunda sağ/sol imleci oynatır; imleç uçtaysa (ya da kutu boşsa) yandaki öğeye geçer
      if (typing && (k === 'Left' || k === 'Right')) {
        var atEdge; try { atEdge = act.selectionStart === act.selectionEnd && (k === 'Right' ? act.selectionEnd >= act.value.length : act.selectionStart === 0); } catch (x) { atEdge = true; }
        if (!atEdge) return;
      }
      // açılır liste: sağ/sol seçeneği değiştirir, yukarı/aşağı başka öğeye geçer (liste oklara kapılmasın)
      if (cur && cur.tagName === 'SELECT' && (k === 'Left' || k === 'Right')) { ev.preventDefault(); ev.stopPropagation(); stepSelect(cur, k === 'Right' ? 1 : -1); return; }
      ev.preventDefault(); ev.stopPropagation();
      document.body.classList.add('tvkeys'); autoSel = 0;
      if (typing) act.blur();
      var n = pick(k);
      if (k === 'Down' || k === 'Up') {
        // altta seçilecek bir şey yoksa ya da çok uzaktaysa önce metni kaydır (film bilgisi okunabilsin)
        var far = n && cur && layer() !== document && (k === 'Down' ? n.getBoundingClientRect().top > innerHeight : n.getBoundingClientRect().bottom < 0);
        if (!n || far) { if (scrollStep(k === 'Down' ? 1 : -1)) return; }
      }
      if (n) setCur(n);
      return;
    }
    if (k === 'Enter' && cur && cur.isConnected && !typing) {
      ev.preventDefault(); ev.stopPropagation();
      if (cur.tagName === 'SELECT') { stepSelect(cur, 1); return; }
      if (cur.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea')) { cur.focus(); return; }
      back.push(cur);
      cur.click();
      setTimeout(function () {
        if (cur && cur.isConnected && cands().indexOf(cur) >= 0) return;
        cur && cur.classList.remove('tvf'); cur = null;
        var n = initial(cands()); if (n) { setCur(n); autoSel = Date.now(); }   // açılan pencerede seçim hazır gelsin
      }, 450);
      return;
    }
    if ((k === 'Home' || k === 'BrowserHome') && !typing) {
      // kumandanın Ana sayfa tuşu: açık pencereleri kapat, ana sayfaya dön
      ev.preventDefault(); ev.stopPropagation();
      for (var i = 0; i < 4 && layer() !== document; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      try { if (typeof go === 'function') go('home'); } catch (x) {}
      scrollTo({ top: 0, behavior: 'smooth' });
      if (cur) cur.classList.remove('tvf'); cur = null; back = [];
      return;
    }
    if (k === 'Escape' || k === 'Backspace' && !typing) {
      // sayfa kendi kapatmasını yapsın, sonra önceki seçime dön
      setTimeout(function () {
        if (cur && cur.isConnected && cands().indexOf(cur) >= 0) return;
        while (back.length) { var b = back.pop(); if (b.isConnected && cands().indexOf(b) >= 0) { setCur(b); return; } }
        if (cur) cur.classList.remove('tvf'); cur = null;
      }, 350);
      if (k === 'Backspace' && !typing) { ev.preventDefault(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }
    }
  }, true);
  // seçili öğe yeniden çizildiyse (öne çıkan afiş döndü vb.) çerçeve kaybolmasın
  setInterval(function () {
    if (autoSel && Date.now() - autoSel < 8000 && layer() !== document && !(cur && cur.matches('.sitem'))) {
      var n0 = initial(cands()); if (n0 && n0 !== cur && n0.matches('.sitem')) setCur(n0);
    }
    if (!document.body.classList.contains('tvkeys') || !cur || cur.isConnected || !last || layer() !== lastLayer) return;
    var L = cands(), bx = null, bdd = 1e9;
    L.forEach(function (e) { var c = center(e), d = Math.hypot(c.x - last.x, c.y - last.y) + (e.className === last.cls ? 0 : 60); if (d < bdd) { bdd = d; bx = e; } });
    if (bx && bdd < 250) { cur = bx; bx.classList.add('tvf'); }
  }, 400);
  // test kancası (CDP ile otomatik gezinme testi için; davranışı değiştirmez)
  window.__tvnav = { cur: function () { return cur; }, set: setCur, pick: pick, cands: cands, layer: layer };
  addEventListener('mousemove', function () { document.body.classList.remove('tvkeys'); }, { passive: true });
})();
