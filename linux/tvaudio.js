// Vitrin TV (Linux): Ayarlar › Ses — ses çıkışı (TV / kulaklık), Bluetooth kulaklık eşleştirme, gece modu.
// Kumandayla kullanılır; arka taraf linux/audio.js.
(function () {
  var S = null, wv = window.chrome && chrome.webview;
  if (!wv) return;
  var send = function (m) { wv.postMessage('audio:' + m); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var st = document.createElement('style');
  st.textContent = '#s-audio .aico{font-size:22px;width:30px;text-align:center;flex:0 0 auto}#s-audio .on-tag{display:inline-block;margin-left:8px;font-size:11.5px;font-weight:800;letter-spacing:.6px;color:#111;background:var(--acc,#e8b84a);border-radius:6px;padding:2px 7px;vertical-align:2px}' +
    '#s-audio .scan{display:flex;align-items:center;gap:10px;color:var(--tx2)}#s-audio .spin{width:16px;height:16px;border-radius:50%;border:2px solid #ffffff2a;border-top-color:var(--acc,#e8b84a);animation:aspin 1s linear infinite}@keyframes aspin{to{transform:rotate(360deg)}}';
  document.head.appendChild(st);

  wv.addEventListener('message', function (e) {
    var d = String(e.data);
    if (d.indexOf('audio:') === 0) { try { S = JSON.parse(d.slice(6)); } catch (x) { return; } render(); }
    else if (d.indexOf('audiomsg:') === 0) { try { toast(d.slice(9)); } catch (x) {} }
    else if (d.indexOf('audiovol:') === 0) { try { vol(JSON.parse(d.slice(9))); } catch (x) {} }
  });

  // ses düzeyi çubuğu (ekranın altında ortada, TV kenarından uzak)
  var vb = null, vt = 0;
  function vol(v) {
    if (!vb) {
      vb = document.createElement('div'); vb.id = 'tvvol';
      vb.style.cssText = 'position:fixed;left:50%;bottom:9%;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:16px;padding:16px 26px;border-radius:18px;background:#0b0b10e6;box-shadow:0 10px 40px #000a;font:700 22px/1 system-ui,sans-serif;color:#fff;transition:opacity .25s;pointer-events:none';
      vb.innerHTML = '<span class="i" style="font-size:28px"></span><div style="width:320px;height:10px;border-radius:6px;background:#ffffff2e;overflow:hidden"><i style="display:block;height:100%;background:var(--acc,#e8b84a);transition:width .15s"></i></div><b style="min-width:58px;text-align:right"></b>';
      document.body.appendChild(vb);
    }
    vb.querySelector('.i').textContent = v.muted || !v.pct ? '🔇' : v.pct < 40 ? '🔈' : v.pct < 75 ? '🔉' : '🔊';
    vb.querySelector('i').style.width = Math.min(100, v.muted ? 0 : v.pct) + '%';
    vb.querySelector('b').textContent = v.muted ? 'Sessiz' : '%' + v.pct;
    vb.style.opacity = '1'; clearTimeout(vt); vt = setTimeout(function () { vb.style.opacity = '0'; }, 1600);
  }
  function icon(k) { return k === 'tv' ? '📺' : k === 'bt' ? '🎧' : k === 'jack' ? '🎧' : '🔈'; }
  function html() {
    if (!S) return '<div class="srow"><div class="lab"><span>Yükleniyor…</span></div></div>';
    var h = '';
    // çıkışlar
    S.outputs.forEach(function (o) {
      h += '<div class="srow"><div class="aico">' + icon(o.kind) + '</div><div class="lab"><b>' + esc(o.label) + (o.on ? '<span class="on-tag">ŞU AN</span>' : '') + '</b>' +
        '<span>' + (o.kind === 'tv' ? 'Ses televizyonun hoparlöründen' : o.kind === 'bt' ? 'Bluetooth kulaklık · bağlı' : o.kind === 'jack' ? 'C40\'ın kulaklık girişine takılı kablolu kulaklık' : '') + '</span></div>' +
        (o.on ? '' : '<button class="btn pri sm" data-a="set" data-v2="' + esc(o.name) + '">Sesi buraya ver</button>') +
        (o.kind === 'bt' ? '<button class="btn sec sm" data-a="disconnect" data-v2="' + o.mac + '">Bağlantıyı kes</button>' : '') + '</div>';
    });
    // eşleşmiş ama bağlı olmayan kulaklıklar
    S.paired.filter(function (p) { return !p.connected; }).forEach(function (p) {
      var b = S.busy === p.mac;
      h += '<div class="srow"><div class="aico" style="opacity:.5">🎧</div><div class="lab"><b>' + esc(p.name) + '</b><span>' + (b ? 'Bağlanıyor…' : 'Kayıtlı · kapalı ya da kutusunda. Açınca kendiliğinden bağlanır.') + '</span></div>' +
        (b ? '<div class="spin"></div>' : '<button class="btn sec sm" data-a="connect" data-v2="' + p.mac + '">Bağlan</button><button class="btn danger sm" data-a="forget" data-v2="' + p.mac + '">Unut</button>') + '</div>';
    });
    // yeni kulaklık
    if (S.scanning) h += '<div class="srow"><div class="aico">🔎</div><div class="lab scan"><div class="spin"></div><span><b style="display:inline;color:var(--tx)">Aranıyor…</b> Kulaklığı eşleştirme moduna al: kutunun kapağı açıkken düğmesine 2-3 sn bas, ışık yanıp sönsün.</span></div></div>';
    S.found.forEach(function (f) {
      var b = S.busy === f.mac;
      h += '<div class="srow"><div class="aico">🆕</div><div class="lab"><b>' + esc(f.name) + '</b><span>' + (b ? 'Eşleştiriliyor… (15 sn kadar sürebilir)' : 'Bulundu') + '</span></div>' +
        (b ? '<div class="spin"></div>' : '<button class="btn pri sm" data-a="pair" data-v2="' + f.mac + '">Eşleştir</button>') + '</div>';
    });
    if (!S.scanning) h += '<div class="srow"><div class="aico">＋</div><div class="lab"><b>Bluetooth kulaklık ekle</b><span>Kulaklığı eşleştirme moduna al, sonra bu düğmeye bas. Bir kez eşleştirmen yeter.</span></div><button class="btn sec sm" data-a="scan">Ara</button></div>';
    // ayarlar
    h += sw('auto', S.auto, 'Kulaklık açılınca ses ona geçsin', 'Kulaklığı kutusundan çıkarınca ses kendiliğinden kulaklığa, kutusuna koyunca TV\'ye döner.');
    h += sw('night', S.night, 'Gece modu', 'Patlama gibi yüksek sesler bastırılır, fısıltı ve konuşmalar yükselir. Film oynarken de anında uygulanır.');
    return h;
  }
  function sw(k, on, t, d) { return '<div class="srow"><div class="aico">' + (k === 'night' ? '🌙' : '🔁') + '</div><div class="lab"><b>' + t + '</b><span>' + d + '</span></div><label class="switch"><input type="checkbox" data-asw="' + k + '"' + (on ? ' checked' : '') + '><i></i></label></div>'; }

  // Ayarlar sayfası her çizildiğinde bölümü ekle
  function mount() {
    var col = document.querySelector('.sett .scol'); if (!col || document.getElementById('s-audio')) return;
    var sec = document.createElement('section'); sec.className = 'sblock'; sec.id = 's-audio';
    sec.innerHTML = '<h2>Ses</h2><div id="aBody">' + html() + '</div>';
    var after = document.getElementById('s-gen') || col.querySelector('.sblock');
    after ? after.after(sec) : col.appendChild(sec);
    var menu = document.querySelector('.smenu'), gen = menu && menu.querySelector('a[href="#s-gen"]');
    if (gen && !menu.querySelector('a[href="#s-audio"]')) {
      var a = document.createElement('a'); a.href = '#s-audio'; a.textContent = 'Ses';
      a.onclick = function (e) { e.preventDefault(); sec.scrollIntoView({ behavior: 'smooth' }); };
      gen.after(a);
    }
    sec.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-a]'); if (!b) return;
      var a = b.dataset.a, v = b.dataset.v2 || '';
      if (a === 'forget' && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Emin misin? Tekrar bas'; return; }
      send(a + (v ? ':' + v : ''));
      if (a === 'scan' && S) { S.scanning = true; S.found = []; render(); }
    });
    sec.addEventListener('change', function (e) { var i = e.target.closest('input[data-asw]'); if (i) send(i.dataset.asw + ':' + (i.checked ? 'on' : 'off')); });
    send('list');
  }
  // yeniden çizerken kumanda seçimi aynı düğmede kalsın
  function render() {
    var body = document.getElementById('aBody'); if (!body) return;
    var T = window.__tvnav, c = T && T.cur(), key = null;
    if (c && body.contains(c)) key = c.matches('.switch') ? 'sw:' + c.querySelector('input').dataset.asw : (c.dataset.a || '') + '|' + (c.dataset.v2 || '');
    body.innerHTML = html();
    if (key && T) {
      var n = key.indexOf('sw:') === 0 ? (body.querySelector('input[data-asw="' + key.slice(3) + '"]') || {}).parentElement : body.querySelector('button[data-a="' + key.split('|')[0] + '"]' + (key.split('|')[1] ? '[data-v2="' + key.split('|')[1] + '"]' : ''));
      if (!n) n = body.querySelector('button, .switch');
      if (n) T.set(n);
    }
  }
  // yalnızca sayfa alanı değişince bak (Ayarlar her açılışta yeniden çizilir)
  var view = document.getElementById('view');
  if (view) new MutationObserver(function () { if (typeof current !== 'undefined' && current === 'settings') mount(); }).observe(view, { childList: true });
})();
