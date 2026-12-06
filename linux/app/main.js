// Vitrin TV (Linux): Windows'taki Vitrin.exe'nin karşılığı. Tarayıcı yerine kendi penceresi olan uygulama.
// Arayüz app/ klasöründen, arka taraf linux/vitrin-server.js'ten (127.0.0.1:8790) gelir.
// Dış sayfalar (fragman, web kaynakları) uygulamanın kendi tam ekran penceresinde açılır; kumandanın
// Ana sayfa tuşu kapatır, Geri tuşu geri gider (başa gelince kapatır).
const { app, BrowserWindow, screen } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');

const HOME = 'http://127.0.0.1:8790/';
const CONF = path.join(os.homedir(), '.config');
const DATA = path.join(os.homedir(), '.local', 'share', 'vitrin');
const readText = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const SCALE = String(parseFloat(readText(path.join(CONF, 'vitrin-tv-scale'))) || 1.5);
// TV kenarları kesiyorsa (overscan): ~/.config/vitrin-tv-kenar içindeki yüzde kadar pay bırak (0 = tam ekran)
const EDGE = Math.min(10, Math.max(0, parseFloat(readText(path.join(CONF, 'vitrin-tv-kenar'))) || 0));
function fitWindow(w) {
  if (!EDGE) { w.setFullScreen(true); return; }
  const b = screen.getPrimaryDisplay().bounds, mx = Math.round(b.width * EDGE / 100), my = Math.round(b.height * EDGE / 100);
  w.setFullScreen(false);
  w.setBounds({ x: b.x + mx, y: b.y + my, width: b.width - 2 * mx, height: b.height - 2 * my });
  w.setAlwaysOnTop(true, 'screen-saver');   // kenar payındaki masaüstü paneli üstüne çıkmasın
}
const log = m => { try { fs.appendFileSync(path.join(DATA, 'vitrin.log'), new Date().toLocaleString('sv-SE') + ' uygulama: ' + m + '\n'); } catch {} };

app.setName('Vitrin');
app.setPath('userData', path.join(CONF, 'vitrin-tv'));
for (const [k, v] of [
  ['force-device-scale-factor', SCALE],            // TV uzaktan izlenir: arayüz büyük
  ['remote-debugging-port', '9222'],                // bakım/test için (yalnızca 127.0.0.1)
  ['remote-allow-origins', 'http://127.0.0.1:9222'],
  ['autoplay-policy', 'no-user-gesture-required'],
  ['ignore-gpu-blocklist'], ['enable-gpu-rasterization'], ['enable-zero-copy'],
  ['enable-features', 'VaapiVideoDecoder,VaapiVideoDecodeLinuxGL,AcceleratedVideoDecodeLinuxGL'],
  ['lang', 'tr-TR'], ['password-store', 'basic'],
]) app.commandLine.appendSwitch(k, v);

if (!app.requestSingleInstanceLock()) app.quit();

let main = null, web = null;

function createMain() {
  main = new BrowserWindow({
    fullscreen: !EDGE, frame: false, show: false, backgroundColor: '#0b0b10', title: 'Vitrin',
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, spellcheck: false },
  });
  main.setMenu(null);
  const wc = main.webContents;
  // arka taraf henüz açılmadıysa bekle, tekrar dene
  wc.on('did-fail-load', (e, code, desc, url, isMain) => { if (isMain) setTimeout(() => main && !main.isDestroyed() && main.loadURL(HOME), 1000); });
  wc.on('render-process-gone', (e, d) => { log('sayfa çöktü: ' + d.reason + ', yeniden yükleniyor'); setTimeout(() => main.loadURL(HOME), 500); });
  wc.on('unresponsive', () => log('sayfa yanıt vermiyor'));
  // sayfa dışına gidilmesin: dış adresler kendi penceresinde açılır
  wc.setWindowOpenHandler(({ url }) => { openWeb(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(HOME)) { e.preventDefault(); openWeb(url); } });
  wc.on('before-input-event', (e, i) => {
    // tarayıcı kısayolları kapalı (yeniden yükle hariç: F5)
    if (i.type === 'keyDown' && i.control && /^[wnt]$/i.test(i.key)) e.preventDefault();
  });
  main.once('ready-to-show', () => { fitWindow(main); main.show(); main.focus(); });
  screen.on('display-metrics-changed', () => { if (main && !main.isDestroyed()) fitWindow(main); if (web && !web.isDestroyed()) fitWindow(web); });
  wc.once('did-finish-load', importOldData);
  main.on('closed', () => { main = null; });
  main.loadURL(HOME);
}

function openWeb(url) {
  if (!/^https?:\/\//i.test(url)) return;
  if (asleep) wake('dış sayfa');
  if (web && !web.isDestroyed()) { web.loadURL(url); web.focus(); return; }
  web = new BrowserWindow({
    fullscreen: !EDGE, frame: false, backgroundColor: '#000', title: 'Vitrin',
    webPreferences: { contextIsolation: true, sandbox: true, partition: 'persist:web', spellcheck: false },
  });
  web.setMenu(null); fitWindow(web);
  const wc = web.webContents;
  wc.setWindowOpenHandler(({ url: u }) => { wc.loadURL(u); return { action: 'deny' }; });
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'Home' || i.key === 'BrowserHome') { e.preventDefault(); closeWeb(); }
    else if (i.key === 'BrowserBack') {
      e.preventDefault();
      const h = wc.navigationHistory;
      if (h && h.canGoBack()) h.goBack(); else closeWeb();
    }
  });
  web.on('closed', () => { web = null; if (main && !main.isDestroyed()) { main.focus(); main.webContents.focus(); } });
  web.loadURL(url);
  log('dış sayfa: ' + new URL(url).hostname);
}
function closeWeb() { if (web && !web.isDestroyed()) web.close(); }

// eski kiosk (Chromium) verilerini bir kez taşı: profiller, listeler, ayarlar
async function importOldData() {
  const mark = path.join(app.getPath('userData'), 'eski-veri-tasindi');
  const src = path.join(DATA, 'localstorage-yedek.json');
  if (fs.existsSync(mark) || !fs.existsSync(src)) return;
  try {
    const n = await main.webContents.executeJavaScript(`(() => { const d = ${fs.readFileSync(src, 'utf8')}; let n = 0; for (const k in d) { localStorage.setItem(k, d[k]); n++; } return n; })()`);
    fs.writeFileSync(mark, new Date().toISOString());
    log('eski veriler taşındı: ' + n + ' kayıt');
    main.webContents.reload();
  } catch (e) { log('veri taşıma: ' + e.message); }
}

// ---------------- uyku: boştayken sayfa çizilmesin (ısı/fan) ----------------
// 5 dk hiç giriş yoksa (TV başka kaynaktayken kumanda C40'a gelmez) (kumanda, telefon kumandası, klavye) ya da Home Assistant "TV kapandı" deyince:
// film/canlı yayın/dış sayfa açık değilse sayfa gizlenir, ekran kararır (çizim ve animasyonlar durur).
// Herhangi bir giriş gelince ya da /wake ile anında uyanır. Durum /tmp/vitrin-uyku dosyasında (gece işlemci sınırı için).
const { powerMonitor } = require('electron');
const { execFile } = require('child_process');
const SLEEP_AFTER = 5 * 60, SLEEP_FILE = '/tmp/vitrin-uyku';
let asleep = false, lastIdle = 0, forced = false, wokeAt = Date.now();
const mpvOn = () => new Promise(r => execFile('pgrep', ['-x', 'mpv'], e => r(!e)));
async function busy() {
  if (web && !web.isDestroyed()) return true;
  if (await mpvOn()) return true;
  try { return await main.webContents.executeJavaScript(`(() => { const p = document.getElementById('player'); return !!(p && p.classList.contains('on')); })()`); } catch { return true; }
}
// uykuda Vitrin penceresi gizlenir (Chromium gizli sayfayı çizmez, zamanlayıcıları kısar); önünde boş siyah bir pencere durur
let blank = null;
async function goSleep(why) {
  if (asleep || !main || main.isDestroyed() || await busy()) return false;
  asleep = true; forced = false;
  try { await main.webContents.executeJavaScript(`document.querySelectorAll('video').forEach(v => { try { v.pause(); } catch (e) {} })`); } catch {}
  blank = new BrowserWindow({ fullscreen: true, frame: false, show: false, backgroundColor: '#000000', title: 'Vitrin', skipTaskbar: true,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: false, spellcheck: false } });
  blank.setMenu(null);
  blank.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<html style="background:#000;cursor:none;height:100%"><body style="margin:0;height:100%;display:flex;align-items:center;justify-content:center;font:22px sans-serif;color:#3a3a44">Vitrin uyku modunda · kumandadan bir tuşa bas</body></html>'));
  blank.once('ready-to-show', () => { if (!blank || blank.isDestroyed()) return; blank.setAlwaysOnTop(true, 'screen-saver'); blank.show(); blank.focus(); main.webContents.setBackgroundThrottling(true); main.hide(); });
  try { fs.writeFileSync(SLEEP_FILE, why); } catch {}
  log('uyku: ' + why);
  return true;
}
async function wake(why) {
  if (!asleep || !main || main.isDestroyed()) return;
  asleep = false; wokeAt = Date.now();   // istekle uyandıysa (TV açıldı) yeni bir 5 dk beklesin
  main.webContents.setBackgroundThrottling(false);
  main.show(); fitWindow(main); main.focus(); main.webContents.focus();
  if (blank && !blank.isDestroyed()) blank.destroy(); blank = null;
  try { fs.unlinkSync(SLEEP_FILE); } catch {}
  log('uyandı: ' + why);
}
function sleepWatch() {
  try { fs.unlinkSync(SLEEP_FILE); } catch {}
  setInterval(async () => {
    const idle = powerMonitor.getSystemIdleTime();
    if (asleep && idle < lastIdle) await wake('giriş');
    else if (asleep && await mpvOn()) await wake('oynatıcı');
    else if (!asleep && idle >= SLEEP_AFTER && Date.now() - wokeAt >= SLEEP_AFTER * 1000) await goSleep('boşta ' + Math.round(idle / 60) + ' dk');
    lastIdle = idle;
  }, 3000);
}

// arka taraf dış sayfa açtırmak isteyince (browse:/watch:) buraya sorar: yalnızca 127.0.0.1
const ctl = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/sleep') { const ok = await goSleep(u.searchParams.get('why') || 'istek'); res.writeHead(200); return res.end(ok ? 'uyku' : asleep ? 'zaten uykuda' : 'meşgul'); }
  if (u.pathname === '/wake') { await wake(u.searchParams.get('why') || 'istek'); res.writeHead(200); return res.end('uyanık'); }
  if (u.pathname === '/sleepstate') { res.writeHead(200); return res.end(asleep ? '1' : '0'); }
  if (u.pathname === '/open' && u.searchParams.get('u')) { openWeb(u.searchParams.get('u')); res.writeHead(204); return res.end(); }
  if (u.pathname === '/ping') { res.writeHead(200); return res.end('ok'); }
  res.writeHead(404); res.end();
});
ctl.on('error', e => log('kontrol: ' + e.message));

// GPU çizimi kaybolursa (TV kapanıp açılınca olabiliyor) işlemciyle çizer, ısınır: uygulamayı yeniden başlat
function gpuWatch() {
  setInterval(() => {
    const s = app.getGPUFeatureStatus();
    if (/software/.test(s.gpu_compositing || '')) { log('GPU çizimi kayboldu, yeniden başlatılıyor'); app.relaunch(); app.exit(0); }
  }, 60000);
}

app.on('second-instance', () => { if (main) { main.show(); main.focus(); } });
app.on('child-process-gone', (e, d) => { if (d.type === 'GPU') log('GPU süreci: ' + d.reason); });
app.whenReady().then(() => {
  ctl.listen(8791, '127.0.0.1');
  createMain();
  gpuWatch();
  sleepWatch();
  log('açıldı (ölçek ' + SCALE + ', kenar %' + EDGE + ', Electron ' + process.versions.electron + ')');
});
app.on('window-all-closed', () => app.quit());
