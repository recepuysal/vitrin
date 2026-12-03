// Vitrin TV kutusu: kumanda ile gezinme. Ok tuşları en yakın afişi/düğmeyi seçer, OK (Enter) açar,
// Geri (Esc) sayfanın kendi kapatma davranışını kullanır. Fare kullanılınca çerçeve gizlenir.
(function () {
  var SEL = '.card[data-i], button, a[href], input, select, textarea, [data-v], [tabindex]:not([tabindex="-1"]), .chip, .ep, .season, [onclick]';
  var cur = null, back = [];
  var st = document.createElement('style');
  st.textContent = '/* seçili öğe: uygulamanın kendi diliyle — beyaz ince halka, hafif büyüme, yumuşak geçiş */.tvf{outline:none!important;position:relative;z-index:5}.card .ph{transition:transform .22s cubic-bezier(.2,.7,.2,1),box-shadow .22s,filter .22s}.card.tvf .ph{transform:scale(1.07);box-shadow:0 0 0 3px rgba(255,255,255,.92),0 14px 36px rgba(0,0,0,.65)!important}.card.tvf .t{color:#fff}body.tvkeys .scroller:has(.tvf) .card:not(.tvf) .ph{filter:brightness(.62)}body.tvkeys :is(button,a,[data-v],.chip,.ep,.season,[onclick],[tabindex]){transition:transform .18s,box-shadow .18s,background .18s,color .18s}.tvf:not(.card){box-shadow:0 0 0 2px rgba(255,255,255,.9),0 6px 20px rgba(0,0,0,.5)!important;transform:scale(1.05)}.btn.tvf:not(.pri){background:var(--tx,#f4f4f7)!important;color:#111!important}input.tvf,select.tvf,textarea.tvf{transform:none;box-shadow:0 0 0 2px rgba(255,255,255,.9)!important}' +
    '.bd,.bd *{animation:none!important}' +   // TV kutusu: büyük afişin sürekli yakınlaşması işlemciyi ısıtır, kapalı
    'body.tvkeys{cursor:none}body.tvkeys .card:hover .ph{transform:none}';
  document.head.appendChild(st);

  function visible(e) {
    if (!e.isConnected || e.disabled) return false;
    var r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    var cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || +cs.opacity === 0) return false;
    return e.offsetParent !== null || cs.position === 'fixed';
  }
  // en üstteki katman: soru kutusu > ayrıntı penceresi > sayfa
  function layer() {
    var a = document.getElementById('ask'); if (a) return a;
    var m = document.getElementById('modal'); if (m && m.classList.contains('on')) return m;
    var k = document.getElementById('keyscr'); if (k && k.classList.contains('on')) return k;
    return document;
  }
  function cands() {
    var L = layer(), out = [];
    L.querySelectorAll(SEL).forEach(function (e) {
      if (e.closest('.card[data-i]') && !e.matches('.card[data-i]')) return;   // kartın içindeki parçalar değil, kartın kendisi
      if (e.matches('.arrow')) return;                                         // satır okları gereksiz: kartlar arasında zaten kayıyoruz
      if (visible(e)) out.push(e);
    });
    return out;
  }
  function center(e) { var r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r }; }
  function pick(dir) {
    var L = cands(); if (!L.length) return null;
    if (!cur || !cur.isConnected || L.indexOf(cur) < 0) {
      var pri = L.filter(function (e) { return e.matches('.btn.pri, .pri'); })[0] || L.filter(function (e) { return e.matches('.btn, .src, .ep') && !e.matches('.mclose'); })[0]; if (pri && layer() !== document) return pri;
      // ekranın sol üstüne en yakın kart (yoksa herhangi bir öğe)
      var best = null, bd = 1e9;
      L.forEach(function (e) { var c = center(e), r = c.r; if (r.bottom < 0 || r.top > innerHeight) return;
        var d = Math.max(0, r.top) * 2 + Math.max(0, r.left) + (e.matches('.card') ? 0 : 400); if (d < bd) { bd = d; best = e; } });
      return best || L[0];
    }
    var a = center(cur), best2 = null, bs = 1e9;
    L.forEach(function (e) {
      if (e === cur) return;
      var b = center(e), dx = b.x - a.x, dy = b.y - a.y, main, side;
      if (dir === 'Right') { if (b.r.left < a.r.right - 8) return; main = dx; side = Math.abs(dy); }
      else if (dir === 'Left') { if (b.r.right > a.r.left + 8) return; main = -dx; side = Math.abs(dy); }
      else if (dir === 'Down') { if (b.r.top < a.r.bottom - 8) return; main = dy; side = Math.abs(dx); }
      else { if (b.r.bottom > a.r.top + 8) return; main = -dy; side = Math.abs(dx); }
      var s = main + side * (dir === 'Up' || dir === 'Down' ? 0.6 : 3);
      if (s < bs) { bs = s; best2 = e; }
    });
    return best2;
  }
  function setCur(e) {
    if (cur) cur.classList.remove('tvf');
    cur = e; if (!e) return;
    e.classList.add('tvf');
    if (e.matches('input,select,textarea,button,a')) e.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement !== document.body && !e.contains(document.activeElement)) document.activeElement.blur();
    e.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    var r = e.getBoundingClientRect();
    if (r.top < 90 || r.bottom > innerHeight - 20) e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  }
  function playing() { try { return typeof playerOpen === 'function' && playerOpen(); } catch (x) { return false; } }

  addEventListener('keydown', function (ev) {
    // kumandanın Geri tuşu (BrowserBack) sayfayı geçmişte geri götürmesin: Esc gibi davransın
    if (ev.key === 'BrowserBack' && ev.isTrusted) { ev.preventDefault(); ev.stopPropagation(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
    if (playing()) return;                                   // oynatıcı kendi tuşlarını kullanır
    var k = ev.key.replace('Arrow', ''), act = document.activeElement;
    var typing = act && (act.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test(act.type) || act.tagName === 'TEXTAREA');
    if (k === 'Up' || k === 'Down' || k === 'Left' || k === 'Right') {
      if (typing && (k === 'Left' || k === 'Right')) return;
      if (act && act.tagName === 'SELECT') return;
      ev.preventDefault(); ev.stopPropagation();
      document.body.classList.add('tvkeys');
      if (typing) act.blur();
      var n = pick(k); if (n) setCur(n);
      return;
    }
    if (k === 'Enter' && cur && cur.isConnected && !typing && !(act && act.tagName === 'SELECT')) {
      ev.preventDefault(); ev.stopPropagation();
      if (cur.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea')) { cur.focus(); return; }
      back.push(cur);
      cur.click();
      setTimeout(function () { if (!cur || !cur.isConnected || cands().indexOf(cur) < 0) { cur && cur.classList.remove('tvf'); cur = null; } }, 400);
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
  addEventListener('mousemove', function () { document.body.classList.remove('tvkeys'); }, { passive: true });
})();
