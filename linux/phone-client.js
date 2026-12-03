// Vitrin telefonda (TV kutusunun telefon sunucusu, phone.js): Vitrin arayüzü telefonda, film telefonda oynar.
// - Oynatma TV'deki mpv'de değil, sayfanın kendi oynatıcısında; adres C40'ın çeviri adresine (HLS) yönlendirilir.
// - TV'de bir şey açtıran mesajlar sunucuda zaten engelli; bağlantılar telefonun kendi tarayıcısında açılır.
(function () {
  window.VITRIN_PHONE = true;
  // ilk açılış: profiller TV'den gelir (aynı üyeler, Listem, geçmiş); sonrası telefonun kendi verisi + Vitrin hesabı eşitlemesi
  try {
    var us = JSON.parse(localStorage.getItem('users') || '[]');
    if (!us.length) {
      var x = new XMLHttpRequest(); x.open('GET', '/_phone/profile', false); x.send();
      if (x.status === 200) { var d = JSON.parse(x.responseText); for (var k in d) localStorage.setItem(k, d[k]); }
    }
  } catch (e) {}
  // http'de crypto.subtle yok: profil şifresi C40'ta hesaplanır (aynı PBKDF2)
  var srvHash = function (pw, salt) {
    return fetch('/_phone/pbkdf2', { method: 'POST', body: JSON.stringify({ pw: pw, salt: salt }) }).then(function (r) { return r.text(); });
  };
  if (!(window.crypto && crypto.subtle)) window.pwHash = srvHash;
  var wv = window.chrome && chrome.webview;
  if (wv) {
    var pm = wv.postMessage;
    wv.postMessage = function (m) {
      m = String(m);
      if (m.indexOf('browse:') === 0 || m.indexOf('watch:') === 0) { window.open(m.slice(m.indexOf(':') + 1), '_blank'); return; }
      return pm.call(wv, m);
    };
  }
  var phoneUrl = function (url, headers) {
    if (!url || /^\/_phone\//.test(url) || !/^https?:\/\//i.test(url)) return url;
    return '/_phone/play?' + new URLSearchParams({ u: url, h: JSON.stringify(headers || {}) });
  };
  addEventListener('DOMContentLoaded', function () {
    // her zaman sayfanın oynatıcısı (TV'deki mpv değil)
    window.playMode = function () { return 'internal'; };
    if (!(window.crypto && crypto.subtle)) window.pwHash = srvHash;   // sayfanın kendi tanımının üstüne
    var attach = window.addonAttach;
    if (attach) window.addonAttach = function (src) {
      if (src && src.url) { src = Object.assign({}, src, { url: phoneUrl(src.url, src.x && src.x.headers) }); }
      var r = attach.apply(this, [src].concat([].slice.call(arguments, 1)));
      var v = document.querySelector('#player video');
      if (v) { v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; }
      return r;
    };
    // özel başlık isteyen kaynaklar da telefonda (çeviri sunucusu başlıkları gönderir)
    window.playExternal = function (x, ctx, url) {
      try { closeSources(); } catch (e) {}
      openPlayer({ kind: 'addon', url: url, label: (x && x.a && x.a.manifest && x.a.manifest.name) || '', x: x, ctx: ctx, subs: typeof addonSubtitles === 'function' && ctx ? addonSubtitles(ctx.type, ctx.id) : [] }, ctx.title, ctx.sub, ctx.key);
    };
  });
  // telefon düzeni
  var st = document.createElement('style');
  st.textContent = 'html{-webkit-text-size-adjust:100%}body{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}' +
    '#player video{width:100%;height:100%;object-fit:contain;background:#000}' +
    '.pl-ext{display:none!important}';
  (document.head || document.documentElement).appendChild(st);
})();
