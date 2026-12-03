// Vitrin telefonda (TV kutusunun telefon sunucusu, phone.js): Vitrin arayüzü telefonda, film telefonda oynar.
// - Oynatma TV'deki mpv'de değil, sayfanın kendi oynatıcısında; adres C40'ın çeviri adresine (HLS) yönlendirilir.
// - TV'de bir şey açtıran mesajlar sunucuda zaten engelli; bağlantılar telefonun kendi tarayıcısında açılır.
(function () {
  window.VITRIN_PHONE = true;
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
