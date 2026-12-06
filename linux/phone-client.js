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
  addEventListener('DOMContentLoaded', function () {
    // her zaman sayfanın oynatıcısı (TV'deki mpv değil)
    window.playMode = function () { return 'internal'; };
    var q = document.getElementById('q'); if (q) q.placeholder = 'Film, dizi, oyuncu ara';
    if (!(window.crypto && crypto.subtle)) window.pwHash = srvHash;   // sayfanın kendi tanımının üstüne
    var attach = window.addonAttach;
    var deco = function (v) {
      if (!v || v._vlog) return; v._vlog = 1;
      v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
      var rep = function (t) { try { chrome.webview.postMessage('jserr:telefon video ' + t + ' · ' + String(v.currentSrc || v.src).slice(-40)); } catch (e) {} };
      v.addEventListener('error', function () { rep('HATA ' + (v.error ? v.error.code + ' ' + (v.error.message || '') : '?')); });
      v.addEventListener('loadedmetadata', function () { rep('hazır ' + Math.round(v.duration) + ' sn'); });
    };
    // telefonda "En iyisini oynat": 4K yerine en fazla 1080p, önce ⚡ hazır (önbellekte) olanlar; telefon ekranına 4K gerekmez, C40'ı da yorar
    window.bestHook = function (P) {
      var ok = P.filter(function (x) { return x.kind === 'url' || x.kind === 'torrent'; });
      var fit = ok.filter(function (x) { return x.q && x.q <= 1080; });
      return fit.filter(function (x) { return x.cached; })[0] || fit[0] || ok.filter(function (x) { return x.q !== 2160; })[0] || null;
    };
    // önce C40 videoyu incelesin ("Hazırlanıyor…"), video ancak ilk parçalar hazır olunca bağlanır (yavaş kaynakta iPhone beklerken vazgeçmesin)
    if (attach) window.addonAttach = function (src, stage, q0, s0, key) {
      var self = this, rest = [].slice.call(arguments, 1);
      var go = function (url) { var r = attach.apply(self, [Object.assign({}, src, { url: url })].concat(rest)); deco(stage.querySelector('video')); return r; };
      if (!src || !src.url || !/^https?:\/\//i.test(src.url)) return attach.apply(self, arguments);
      // Android uygulaması: çevirme yok, kaynak doğrudan uygulamanın oynatıcısına (VLC kuruluysa o) gider
      if (window.VitrinApp) {
        stage.innerHTML = '<div class="pl-wait">Açılıyor…</div>';
        var at0 = 0; try { var p0 = JSON.parse(localStorage.getItem('pos.' + key) || 'null'); if (p0 && p0.t < (p0.d || 1e9) - 120) at0 = p0.t; } catch (e) {}
        var c = src.ctx || {};
        fetch('/_phone/rawopen?' + new URLSearchParams({ u: src.url, h: JSON.stringify((src.x && src.x.headers) || {}) })).then(function (r) { return r.json(); }).then(function (j) {
          VitrinApp.play(JSON.stringify({ url: location.origin + j.path, title: c.title || '', sub: c.sub || '', key: key || '', pos: at0, audio: j.audio || [], video: j.video || '' }));
          try { closePlayer(); } catch (e) {}
        }).catch(function () { stage.innerHTML = '<div class="pl-wait">C40 ile bağlantı kurulamadı.</div>'; });
        return;
      }
      stage.innerHTML = '<div class="pl-wait">C40 videoyu hazırlıyor…</div>';
      var q = new URLSearchParams({ u: src.url, h: JSON.stringify((src.x && src.x.headers) || {}) });
      var at = 0; try { var pos = JSON.parse(localStorage.getItem('pos.' + key) || 'null'); if (pos && pos.t < (pos.d || 1e9) - 120) at = pos.t; } catch (e) {}
      var warm = function (j, t0) {
        if (!document.body.contains(stage)) return;
        fetch('/_phone/warm?' + new URLSearchParams({ id: j.list.split('/')[3], t: at })).then(function (r) { return r.json(); }).then(function (w) {
          if (!document.body.contains(stage)) return;
          var sec = Math.round((Date.now() - t0) / 1000);
          if (w.ready || sec > 300) return go(j.list);
          stage.innerHTML = '<div class="pl-wait">C40 videoyu hazırlıyor… ' + (w.have || 0) + '/' + (w.need || 3) + '<br><small style="opacity:.6">' + (sec > 20 ? 'Kaynak yavaş iniyor, biraz sürebilir (' + sec + ' sn). 1080p ya da ⚡ işaretli kaynak daha hızlı açılır.' : '') + '</small></div>';
          setTimeout(function () { warm(j, t0); }, 1500);
        }).catch(function () { go(j.list); });
      };
      fetch('/_phone/open?' + q).then(function (r) { return r.json(); }).then(function (j) {
        if (!document.body.contains(stage)) return;
        if (j.list) warm(j, Date.now());
        else stage.innerHTML = '<div class="pl-wait">' + (j.error || 'Video açılamadı.') + '</div>';
      }).catch(function () { if (document.body.contains(stage)) stage.innerHTML = '<div class="pl-wait">C40 ile bağlantı kurulamadı.</div>'; });
    };
    // özel başlık isteyen kaynaklar da telefonda (çeviri sunucusu başlıkları gönderir)
    window.playExternal = function (x, ctx, url) {
      try { closeSources(); } catch (e) {}
      openPlayer({ kind: 'addon', url: url, label: (x && x.a && x.a.manifest && x.a.manifest.name) || '', x: x, ctx: ctx, subs: typeof addonSubtitles === 'function' && ctx ? addonSubtitles(ctx.type, ctx.id) : [] }, ctx.title, ctx.sub, ctx.key);
    };
  });
  // telefon düzeni
  var st = document.createElement('style');
  st.textContent = 'html{-webkit-text-size-adjust:100%}body{padding-bottom:env(safe-area-inset-bottom)}' +
    // üst çubuk iki satır: logo + arama + profil / altında kaydırılabilir menü
    '#top{flex-wrap:wrap;height:auto;gap:8px 10px;padding:calc(env(safe-area-inset-top) + 8px) 12px 8px;background:#0b0b10eb}' +
    '#top .logo span{display:none}#sbox{order:1;flex:1;min-width:0}#sbox input,#sbox input:focus{width:100%}#setBtn{order:2}' +
    '#nav{order:3;flex:0 0 100%;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}#nav::-webkit-scrollbar{display:none}' +
    'nav button{white-space:nowrap;flex:none}#wc{display:none!important}' +
    '.page{padding-top:calc(env(safe-area-inset-top) + 120px)}#hero{height:72vh;min-height:460px}' +
    '#player video{width:100%;height:100%;object-fit:contain;background:#000}' +
    '.pl-ext,.pl-mini,[data-a=ext],[data-x=ext],[data-x=cast]{display:none!important}' +
    // kartlar: ekrana ~3 poster sığsın
    ':root,body{--cw:118px!important}.card .t{font-size:12.5px;margin-top:6px}.card .s{font-size:11px}.badge{font-size:9.5px;padding:3px 6px;top:6px;left:6px}.badge.r{right:6px}' +
    '.grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}.chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin-right:-16px;padding-right:16px}.chips::-webkit-scrollbar{display:none}.chip{flex:none}' +
    '#modal{inset:0;z-index:120;padding:0}.mbox{border-radius:0;min-height:100%;padding-top:env(safe-area-inset-top)}' +
    '.sett{grid-template-columns:minmax(0,1fr)!important;gap:16px}.scol,.sblock{min-width:0}.smenu{flex-wrap:nowrap!important;overflow-x:auto;scrollbar-width:none}.smenu::-webkit-scrollbar{display:none}.smenu>*{flex:none}' +
    '.srow{flex-wrap:wrap;gap:10px 14px;padding:14px 16px}.srow>*{min-width:0}.srow .lab{flex:1 1 200px}.srow .lab b{overflow-wrap:anywhere}' +
    '.adrow .lab{flex-basis:calc(100% - 80px)}.adrow .adbtn{margin-left:auto}html,body{overflow-x:hidden}' +
    '.wide .card{width:230px!important}.rank .card{width:150px!important;padding-left:40px!important}.rank .num{font-size:96px;letter-spacing:-8px;bottom:24px}' +
    '.scroller{gap:10px}.row h2{font-size:18px}.grid{gap:16px 10px}.page h1{font-size:26px}.page .sub{margin-bottom:16px}' +
    // oynatıcı üst çubuğu: başlık ayrı satırda
    '.pl-top{flex-wrap:wrap;gap:8px;padding:calc(env(safe-area-inset-top) + 8px) 10px 24px}.pl-t{order:9;flex:0 0 100%}' +
    '.pl-t span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}.pl-q,.pl-s{max-width:120px;font-size:13px}';
  (document.head || document.documentElement).appendChild(st);
  // sayfanın kendi stillerinden sonra gelsin (aynı özgüllükte sonraki kazanır)
  addEventListener('DOMContentLoaded', function () { document.head.appendChild(st); });
  addEventListener('load', function () { document.head.appendChild(st); });
})();
// Android uygulamasının oynatıcısı kapanınca kalınan yer buraya bildirilir ("İzlemeye devam et" ve bulut eşitleme)
window.vitrinAppPos = function (key, t, d) { try { if (key && t > 0) onPos({ key: key, t: t, d: d }); } catch (e) {} };
