// Vitrin Linux köprüsü: sayfanın Windows'ta konuştuğu chrome.webview'i WebSocket ile taklit eder.
// index.html'in en başına sunucu ekler; böylece sayfa kendini Vitrin.exe'nin içinde sanar.
(function () {
  var L = [], Q = [], ws = null, open = false;
  function connect() {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/_linux/ws');
    ws.onopen = function () { open = true; while (Q.length) ws.send(Q.shift()); };
    ws.onmessage = function (e) { var ev = { data: e.data }; L.slice().forEach(function (f) { try { f(ev); } catch (x) { console.error(x); } }); };
    ws.onclose = function () { open = false; setTimeout(connect, 1000); };
  }
  connect();
  window.chrome = window.chrome || {};
  window.chrome.webview = {
    postMessage: function (m) { m = String(m); if (open) ws.send(m); else Q.push(m); },
    addEventListener: function (t, f) { if (t === 'message') L.push(f); },
    removeEventListener: function (t, f) { var i = L.indexOf(f); if (i >= 0) L.splice(i, 1); }
  };
  window.VITRIN_LINUX = true;
  // kanal yayınları için aracı: CORS göndermeyen adresleri sunucu üzerinden alır (vitrin-sw.js)
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/vitrin-sw.js').catch(function (e) { console.warn('sw', e); });
  // pencere düğmeleri (küçült/büyüt/kapat) TV'de yok
  var st = document.createElement('style');
  st.textContent = '#wc{display:none!important}';
  document.head.appendChild(st);
})();
