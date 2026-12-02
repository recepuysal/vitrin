/* Bağlantı ve önbellek (Ayarlar › Oynatma'nın altında):
   - internet hızını ölç; kaliteyi, torrent bağlantı profilini ve önbelleği hıza göre otomatik ayarla
   - Vitrin oynatıcısının bellek önbelleği (ileriye ne kadar yüklensin)
   - torrent motorunun disk önbelleği (boyut sınırı, temizle) */
const NET_PROFILES = {
  soft: { n: 'Hafif', d: 'Az bağlantı; yavaş internet ya da aynı anda başka işler', btMaxConnections: 35, btDownloadSpeedSoftLimit: 1677721, btDownloadSpeedHardLimit: 2621440, btMinPeersForStable: 5 },
  default: { n: 'Dengeli', d: 'Stremio\'nun varsayılanı', btMaxConnections: 55, btDownloadSpeedSoftLimit: 2621440, btDownloadSpeedHardLimit: 3670016, btMinPeersForStable: 5 },
  fast: { n: 'Hızlı', d: 'Çok bağlantı; hızlı internette 4K torrentler', btMaxConnections: 200, btDownloadSpeedSoftLimit: 4194304, btDownloadSpeedHardLimit: 39321600, btMinPeersForStable: 10 },
};
const MPV_CACHE = {   // MB ileri, MB geri, saniye
  s: { n: 'Küçük', mb: 150, back: 50, secs: 30 },
  m: { n: 'Orta', mb: 400, back: 100, secs: 90 },
  l: { n: 'Büyük', mb: 1024, back: 256, secs: 180 },
  xl: { n: 'Çok büyük', mb: 2048, back: 512, secs: 300 },
};
const DISK_CACHE = [[2, '2 GB'], [5, '5 GB'], [10, '10 GB'], [20, '20 GB'], [50, '50 GB'], [-1, 'Sınırsız']];

const netMbps = () => (SET.net && SET.net.mbps) || 0;
function autoMax() { const m = netMbps(); return !m ? 0 : m >= 40 ? 0 : m >= 15 ? 1080 : m >= 6 ? 720 : 480; }
function autoProfile() { const m = netMbps(); return !m ? 'default' : m < 15 ? 'soft' : m >= 80 ? 'fast' : 'default'; }
function autoCache() {
  const ram = CAPS.ram || 8, m = netMbps();
  if (ram < 6) return 's';
  if (ram >= 16 && m >= 50) return 'l';
  if (m && m < 10) return 'l';   // yavaş bağlantıda daha çok ileriye yükle, takılmasın
  return 'm';
}
let _playing = false;   // video açık mı (oynatırken öncelik)
const boostOn = () => SET.playBoost !== false;
// otomatik profil: oynatırken bir kademe hızlı (yavaş hatta bile "dengeli"), boştayken seçilen / hıza göre
const curProfile = () => SET.netProfile && SET.netProfile !== 'auto' ? SET.netProfile
  : _playing && boostOn() ? (netMbps() && netMbps() < 10 ? 'default' : 'fast') : autoProfile();
const curCache = () => SET.mpvCache && SET.mpvCache !== 'auto' ? SET.mpvCache : autoCache();
function mpvCacheArg() { const c = MPV_CACHE[curCache()] || MPV_CACHE.m; return `${c.mb},${c.back},${c.secs}`; }
function sendEngineSettings() {
  if (!host) return;
  const p = NET_PROFILES[curProfile()] || NET_PROFILES.default, gb = SET.diskCache ?? 10;
  const o = { cacheSize: gb < 0 ? null : gb * 1073741824 };
  for (const k of ['btMaxConnections', 'btDownloadSpeedSoftLimit', 'btDownloadSpeedHardLimit', 'btMinPeersForStable']) o[k] = p[k];
  host.postMessage('engset:' + JSON.stringify(o));
}
function setPlaying(on, cast) {
  if (cast != null && host) host.postMessage('boost:cast:' + (cast ? 'on' : 'off'));
  if (_playing === on) return;
  _playing = on; sendEngineSettings();
}
setTimeout(() => { sendEngineSettings(); host && host.postMessage('boost:pref:' + (boostOn() ? 'on' : 'off')); }, 1200);
{
  const a0 = mpvAfter; mpvAfter = function () { setPlaying(true); return a0.apply(this, arguments); };
  const c0 = onClosed; onClosed = function (m) { setPlaying(!!CAST); return c0.apply(this, arguments); };
  const t0 = castTo; castTo = async function () { const ok = await t0.apply(this, arguments); if (ok) setPlaying(true, true); return ok; };
  const e0 = castEnd; castEnd = function () { const r = e0.apply(this, arguments); setPlaying(false, false); return r; };
}

// "En yüksek kalite: Hıza göre"
{
  const st0 = stOpt;
  stOpt = function () { const o = st0(); if (SET.stMax === 'auto') o.max = autoMax(); return o; };
}

const fmtBytes = n => n >= 1073741824 ? (n / 1073741824).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' GB' : Math.round(n / 1048576) + ' MB';
const qName = q => !q ? '4K' : q === 1080 ? '1080p' : q === 720 ? '720p' : 'SD';
function speedVerdict(m) {
  if (!m) return 'Henüz ölçülmedi. Bir kez ölç; kalite, torrent ve önbellek ayarları buna göre otomatik seçilsin.';
  if (m >= 40) return '4K HDR dahil her şey rahat oynar.';
  if (m >= 15) return '1080p rahat; 4K takılabilir (torrentte eş sayısına bağlı).';
  if (m >= 6) return '720p rahat; 1080p ara ara durabilir.';
  return 'Yavaş bağlantı: SD / 720p önerilir, önbellek büyütüldü.';
}

function netSettingsHTML() {
  const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const N = SET.net || {};
  return `<section class="sblock" id="s-net"><h2>Bağlantı ve önbellek</h2>
    <div class="spd">
      <div class="spdg"><b id="spdV">${N.mbps ? Math.round(N.mbps) : '—'}</b><span>Mbps</span></div>
      <div class="spdi"><b>İnternet hızı</b><span id="spdT">${N.mbps ? `Son ölçüm: ${new Date(N.at).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · gecikme ${N.ping} ms` : ''}</span>
        <p id="spdR">${esc(speedVerdict(N.mbps))}</p><i class="spdbar"><b id="spdB"></b></i></div>
      <button class="btn pri sm" id="spdGo" ${host ? '' : 'disabled'}>${N.mbps ? 'Yeniden ölç' : 'Hızı ölç'}</button>
    </div>
    <div class="srow"><div class="lab"><b>Oynatırken öncelik</b><span>Video açıkken Vitrin ve torrent motoru bilgisayarın diğer işlerinden önce gelir, Windows'un güç tasarrufu kısıtlaması kalkar, ekran ve bilgisayar uykuya geçmez; otomatik torrent profili de bir kademe hızlanır. Video kapanınca her şey normale döner.</span></div>
      <label class="switch"><input type="checkbox" id="netBoost" ${boostOn() ? 'checked' : ''}><i></i></label></div>
    <div class="srow"><div class="lab"><b>Torrent bağlantısı</b><span id="netPD">${esc(NET_PROFILES[curProfile()].d)}${SET.netProfile === 'auto' || !SET.netProfile ? ' · hıza göre seçildi' : ''}</span></div>
      ${sel('netProf', [['auto', 'Otomatik (hıza göre)'], ...Object.entries(NET_PROFILES).map(([k, p]) => [k, p.n])], SET.netProfile || 'auto')}</div>
    <div class="srow"><div class="lab"><b>Oynatıcı önbelleği</b><span id="netCD">Vitrin oynatıcısı videonun ilerisini belleğe yükler; büyük önbellek takılmayı azaltır, daha çok RAM kullanır.${CAPS.ram ? ` Bilgisayarında ${CAPS.ram} GB RAM var.` : ''}</span></div>
      ${sel('netCache', [['auto', `Otomatik (${MPV_CACHE[autoCache()].n})`], ...Object.entries(MPV_CACHE).map(([k, c]) => [k, `${c.n} · ${c.mb >= 1024 ? c.mb / 1024 + ' GB' : c.mb + ' MB'}, ${c.secs} sn`])], SET.mpvCache || 'auto')}</div>
    <div class="srow"><div class="lab"><b>Torrent disk önbelleği</b><span>İzlenen torrentlerin parçaları diskte en fazla bu kadar yer kaplar; dolunca en eskiler silinir.</span></div>
      ${sel('netDisk', DISK_CACHE, SET.diskCache ?? 10)}</div>
    <div class="srow"><div class="lab"><b>Önbelleği temizle</b><span id="cacheInf">${host ? 'Hesaplanıyor…' : 'Yalnızca masaüstü uygulamasında.'}</span></div>
      <button class="btn sec sm" id="cacheClr" ${host ? '' : 'disabled'}>Temizle</button></div>
  </section>`;
}
function netSettingsBind() {
  const save = (k, v) => { SET[k] = v; applySettings(); sendEngineSettings(); toast('Kaydedildi'); };
  const P = $('#netProf'), C = $('#netCache'), D = $('#netDisk');
  if (!P) return;
  P.onchange = () => { save('netProfile', P.value); $('#netPD').textContent = NET_PROFILES[curProfile()].d + (P.value === 'auto' ? ' · hıza göre seçildi' : ''); };
  C.onchange = () => save('mpvCache', C.value);
  $('#netBoost').onchange = e => { save('playBoost', e.target.checked); host && host.postMessage('boost:pref:' + (e.target.checked ? 'on' : 'off')); };
  D.onchange = () => save('diskCache', +D.value);
  $('#spdGo').onclick = () => {
    $('#spdGo').disabled = true; $('#spdGo').textContent = 'Ölçülüyor…'; $('#spdT').textContent = 'Yaklaşık 10 saniye sürer';
    $('#spdB').style.width = '0%'; $('.spd').classList.add('run');
    host.postMessage('speed');
  };
  $('#cacheClr').onclick = e => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Emin misin?'; return; }
    e.target.disabled = true; e.target.textContent = 'Temizleniyor…'; host.postMessage('cacheclear');
  };
  if (host) host.postMessage('cacheinfo');
}
function onSpeed(m) {
  const V = $('#spdV'), go = $('#spdGo');
  if (m.p != null) { if (V) { V.textContent = Math.round(m.mbps); $('#spdB').style.width = (m.p * 100).toFixed(0) + '%'; } return; }
  if (m.ok) {
    SET.net = { mbps: m.mbps, ping: m.ping, at: Date.now() }; applySettings(); sendEngineSettings();
    toast(`İnternet hızı: ${Math.round(m.mbps)} Mbps`);
  } else toast('Ölçülemedi: ' + (m.err || 'hata'));
  if (!V) return;
  $('.spd').classList.remove('run');
  const N = SET.net || {};
  V.textContent = N.mbps ? Math.round(N.mbps) : '—';
  $('#spdB').style.width = '100%';
  $('#spdT').textContent = !m.ok ? 'Ölçülemedi: ' + (m.err || 'hata') : N.mbps ? `Az önce ölçüldü${m.src ? ' (' + m.src + ')' : ''} · gecikme ${N.ping} ms · otomatik: en yüksek ${qName(autoMax())}, ${NET_PROFILES[autoProfile()].n.toLowerCase()} torrent, ${MPV_CACHE[autoCache()].n.toLowerCase()} önbellek` : '';
  $('#spdR').textContent = speedVerdict(N.mbps);
  go.disabled = false; go.textContent = 'Yeniden ölç';
  const C = $('#netCache'); if (C) C.options[0].textContent = `Otomatik (${MPV_CACHE[autoCache()].n})`;
  const P = $('#netPD'); if (P && (SET.netProfile || 'auto') === 'auto') P.textContent = NET_PROFILES[curProfile()].d + ' · hıza göre seçildi';
}
function onCacheInfo(m) {
  const I = $('#cacheInf'), B = $('#cacheClr'); if (!I) return;
  if (m.err) { toast(m.err); } else {
    I.textContent = `Torrent parçaları: ${fmtBytes(m.engine || 0)}${m.torrents ? ` (${m.torrents} torrent)` : ''} · uygulama önbelleği: ${fmtBytes(m.web || 0)}. Kaldığın yerler, geçmiş ve ayarlar silinmez.`;
    if (B && B.disabled) toast('Önbellek temizlendi');
  }
  if (B) { B.disabled = false; B.textContent = 'Temizle'; delete B.dataset.sure; }
}

// ayarlar sayfasına ekle, exe mesajlarını yakala
{
  const h0 = addonsSettingsHTML, b0 = addonsSettingsBind;
  addonsSettingsHTML = function () {
    return h0() + netSettingsHTML();
  };
  addonsSettingsBind = function (V) { b0(V); netSettingsBind(); };
  const ex0 = extrasMsg;
  extrasMsg = function (m) {
    const j = p => { try { return JSON.parse(m.slice(p.length)); } catch { return null; } };
    if (m.startsWith('speed:')) { onSpeed(j('speed:') || {}); return true; }
    if (m.startsWith('cacheinfo:')) { onCacheInfo(j('cacheinfo:') || {}); return true; }
    return ex0(m);
  };
}

document.head.insertAdjacentHTML('beforeend', `<style>
.spd{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:22px;padding:18px 20px;margin:6px 0 10px;border-radius:18px;
  background:radial-gradient(120% 160% at 0% 0%,#e8b84a22,transparent 55%),#15151d;border:1px solid #ffffff10}
.spdg{width:104px;height:104px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:conic-gradient(#e8b84a,#ff5e6c,#e8b84a);padding:4px;position:relative}
.spdg::before{content:'';position:absolute;inset:5px;border-radius:50%;background:#15151d}
.spdg b,.spdg span{position:relative}.spdg b{font-size:34px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}.spdg span{font-size:12px;color:var(--tx3);font-weight:700}
.spd.run .spdg{animation:spdspin 1.2s linear infinite}.spd.run .spdg b,.spd.run .spdg span{animation:spdspin 1.2s linear infinite reverse}
@keyframes spdspin{to{transform:rotate(360deg)}}
.spdi b{font-size:16px}.spdi span{display:block;color:var(--tx3);font-size:12.5px;margin-top:2px}
.spdi p{margin:8px 0 0;color:var(--tx2);font-size:14px}
.spdbar{display:block;height:4px;border-radius:3px;background:#ffffff10;margin-top:10px;overflow:hidden}.spdbar b{display:block;height:100%;width:0;background:#e8b84a;transition:width .4s}
</style>`);
