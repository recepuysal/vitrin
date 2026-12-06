#!/usr/bin/env node
// Vitrin — Linux sürümünün arka tarafı (Windows'taki Vitrin.exe'nin karşılığı).
// app/ klasörünü http://127.0.0.1:8790 adresinde sunar; sayfa exe'yle konuştuğu mesajları (chrome.webview)
// burada bir WebSocket üzerinden konuşur (bridge.js). Yaptıkları: CORS'suz API'ler ve kanal yayınları için
// aracılık, mpv oynatıcı (JSON IPC), torrent motoru, telefondan kumanda, eşitleme klasörü.
// Bağımlılık yok: Node 18+ yeter. Çalıştırma: node linux/vitrin-server.js
'use strict';
const http = require('http'), fs = require('fs'), fsp = fs.promises, path = require('path'), crypto = require('crypto');
const net = require('net'), os = require('os'), { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..'), APP = path.join(ROOT, 'app');
const PORT = +process.env.VITRIN_PORT || 8790;
const DATA = process.env.VITRIN_DATA || path.join(os.homedir(), '.local', 'share', 'vitrin');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
fs.mkdirSync(DATA, { recursive: true });

// ---------------- kayıt ----------------
const LOG = path.join(DATA, 'vitrin.log');
function log(...a) {
  const line = new Date().toLocaleString('sv-SE') + ' ' + a.join(' ');
  try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 2e6) fs.renameSync(LOG, LOG + '.1'); fs.appendFileSync(LOG, line + '\n'); } catch {}
  if (process.stdout.isTTY) console.log(line);
}
const which = c => { try { return execFileSync('sh', ['-c', 'command -v ' + c], { encoding: 'utf8' }).trim() || null; } catch { return null; } };
const readText = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const version = () => readText(path.join(APP, 'version.txt')) || readText(path.join(ROOT, 'VERSION')) || 'dev';

// ---------------- WebSocket (sayfa ↔ sunucu), bağımlılıksız ----------------
const clients = new Set();
function wsAccept(req, sock, allow) {   // allow: yalnızca izin verilen mesajlar (telefon)
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  sock.setNoDelay(true);
  let buf = Buffer.alloc(0), frags = [];
  const c = {
    send(s) {
      if (sock.destroyed) return;
      const p = Buffer.from(s, 'utf8'), n = p.length;
      const h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
      sock.write(Buffer.concat([h, p]));
    }
  };
  clients.add(c);
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const mask = masked ? buf.subarray(off, off + 4) : null; if (masked) off += 4;
      if (buf.length < off + len) return;
      const p = Buffer.from(buf.subarray(off, off + len)); buf = buf.subarray(off + len);
      if (mask) for (let i = 0; i < p.length; i++) p[i] ^= mask[i & 3];
      if (op === 8) { sock.end(); return; }
      if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, p.length]), p])); continue; }
      if (op === 0 || op === 1) { frags.push(p); if (fin) { const m = Buffer.concat(frags).toString('utf8'); frags = []; if (!allow || allow(m)) onMessage(m, c); } }
    }
  });
  const bye = () => clients.delete(c);
  sock.on('close', bye); sock.on('error', bye);
}
// sayfaya mesaj: exe'deki Post() — açık bütün sayfalara
function post(m) { for (const c of clients) try { c.send(m); } catch {} }

// ---------------- sayfanın mesajları (Vitrin.cs OnMessage karşılığı) ----------------
function J(s) { try { return JSON.parse(s); } catch { return null; } }
function onMessage(m, c) {
  const after = p => m.slice(p.length);
  try {
    if (m === 'state') return c.send('maximized');
    if (m === 'min' || m === 'max' || m === 'close') return;
    if (m === 'caps') return sendCaps();
    if (m.startsWith('http:')) return httpCall(J(after('http:')));
    if (m.startsWith('get:')) return proxyGet(J(after('get:')));
    if (m.startsWith('cors:')) { const d = J(after('cors:')); try { allowRelay(new URL(d.url).hostname, d.ref, d.ua); } catch {} return; }
    if (m.startsWith('offers:')) return getOffers(J(after('offers:')));
    if (m.startsWith('play:')) return startPlay(J(after('play:')));
    if (m.startsWith('browse:')) return openUrl(after('browse:'));
    if (m.startsWith('watch:')) return openUrl(after('watch:'));
    if (m === 'players') return post('players:[]');
    if (m.startsWith('ext:')) return post('extstatus:none');
    if (m.startsWith('mpv:')) return startMpv(J(after('mpv:')));
    if (m.startsWith('mpvsubs:')) { const d = J(after('mpvsubs:')); if (player && d) player.subs(d.key, d.subs || [], d.pref || ''); return; }
    if (m.startsWith('mpvosd:')) { const d = J(after('mpvosd:')); if (player && d && d.key === player.key) player.osd(d.text || '', Math.max(500, +d.ms || 0)); return; }
    if (m === 'mpvquit') { if (player) player.quit(); return; }
    if (m.startsWith('mpvmenu:')) { const d = J(after('mpvmenu:')); if (player && d && d.key === player.key) player.cmd('script-message-to', 'vitrin', 'vitrin-menu', d.kind || '', d.items || '[]'); return; }
    if (m.startsWith('mpvmsg:')) { const d = J(after('mpvmsg:')); if (player && d && d.key === player.key && (d.name === 'vitrin-info' || d.name === 'vitrin-skip')) player.cmd('script-message', d.name, d.arg || ''); return; }
    if (m.startsWith('torrent:')) return resolveTorrent(J(after('torrent:')));
    if (m.startsWith('engset:')) return engineSet(J(after('engset:')));
    if (m === 'cacheinfo') return cacheInfo();
    if (m === 'cacheclear') return cacheClear();
    if (m === 'speed') return speedTest();
    if (m.startsWith('cast:')) { const d = J(after('cast:')) || {}; return post('cast:' + JSON.stringify({ op: d.op, rid: d.rid, id: d.id, ok: false, err: 'Bu cihaz zaten televizyona bağlı' })); }
    if (m.startsWith('boost:')) return boost(after('boost:'));
    if (m.startsWith('proto:')) return post('proto:off');
    if (m.startsWith('audio:')) return void AUDIO.handle(m).catch(e => log('ses', e.message));
    if (m.startsWith('remote:')) return remoteSet(after('remote:') === 'on');
    if (m === 'syncpick') { const d = path.join(os.homedir(), 'Vitrin-Esitleme'); fs.mkdirSync(d, { recursive: true }); return post('syncdir:' + d); }
    if (m.startsWith('syncread:')) return syncRead(J(after('syncread:')));
    if (m.startsWith('syncwrite:')) return syncWrite(J(after('syncwrite:')));
    if (m.startsWith('upddl:') || m === 'updapply') return post('updstatus:fail');   // Linux güncellemesi: install.sh (git)
    if (m.startsWith('notify:')) return;
    if (m.startsWith('jserr:')) return log('sayfa:', after('jserr:').slice(0, 1500));
    log('bilinmeyen mesaj:', m.slice(0, 80));
  } catch (e) { log('mesaj hatası', m.slice(0, 40), e.stack || e); }
}

function sendCaps() {
  post('caps:' + JSON.stringify({ mpv: !!which('mpv'), engine: fs.existsSync(ENGINE) || false, version: version(), commit: readText(path.join(APP, 'commit.txt')).startsWith('$') ? '' : readText(path.join(APP, 'commit.txt')),
    proto: false, updready: '', ram: Math.round(os.totalmem() / 1073741824 * 10) / 10, platform: 'linux' }));
}

async function fetchText(url, opt = {}, ms = 30000) {
  const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(ms) }, opt));
  return { status: r.status, body: await r.text() };
}

// ---------------- CORS'suz API'ler (Stremio hesabı, Trakt, GitHub) ----------------
const HTTP_HOSTS = ['api.strem.io', 'api.trakt.tv', 'api.github.com'];
async function httpCall(d) {
  if (!d) return;
  let u; try { u = new URL(d.url); } catch { return; }
  const method = (d.method || 'GET').toUpperCase();
  if (u.protocol !== 'https:' || !HTTP_HOSTS.includes(u.hostname) || !['GET', 'POST', 'DELETE'].includes(method)) return;
  const h = { 'user-agent': 'Vitrin/' + version(), accept: 'application/json' };
  for (const [k, v] of Object.entries(d.headers || {})) if (typeof v === 'string' && !/^(user-agent|accept)$/i.test(k)) h[k.toLowerCase()] = v;
  if (method === 'POST' && !h['content-type']) h['content-type'] = 'application/json';
  let status = 0, body = '';
  try { ({ status, body } = await fetchText(u, { method, headers: h, body: method === 'POST' ? d.body || '' : undefined })); } catch (e) { log('http', u.hostname, e.message); }
  post('httpres:' + JSON.stringify({ id: d.id, status, body }));
}

// ---------------- sayfa okuma (YouTube, kanal siteleri, yayın akışı) ----------------
const PROXY_HOSTS = ['www.youtube.com', 'youtube.com', 'www.kanald.com.tr', 'www.startv.com.tr', 'www.atv.com.tr', 'www.showtv.com.tr', 'www.nowtv.com.tr', 'www.trthaber.com', 'www.trt.net.tr', 'www.tv8.com.tr', 'www.haberturk.com', 'www.cnnturk.com', 'www.teve2.com.tr', 'www.ntv.com.tr', 'www.ahaber.com.tr', 'www.szctv.com.tr', 'www.tv100.com', 'halktv.com.tr', 'beyaztv.com.tr', 'www.open-epg.com', 'www.tvnet.com.tr'];
async function proxyGet(d) {
  if (!d) return;
  let u; try { u = new URL(d.url); } catch { return; }
  if (u.protocol !== 'https:' || !PROXY_HOSTS.includes(u.hostname)) return;
  let status = 0, body = '';
  try { ({ status, body } = await fetchText(u, { headers: { 'user-agent': UA, 'accept-language': 'tr-TR,tr;q=0.9', cookie: 'CONSENT=YES+cb; SOCS=CAI' } })); if (status >= 400) body = ''; }
  catch (e) { log('get', u.hostname, e.message); }
  post('got:' + JSON.stringify({ id: String(d.id), status, body }));
}

// ---------------- kanal yayınları: CORS göndermeyen CDN'ler için aracı ----------------
// Sayfadaki istekleri hizmet çalışanı (vitrin-sw.js) yakalar; CORS'u olmayan adresleri /_linux/relay'e yollar.
const CORS_HOSTS = ['daioncdn.net', 'duhnet.tv', 'medya.trt.com.tr'];
const relayHosts = new Map();   // host → [referer, ua]
function allowRelay(host, ref, ua) { if (host) relayHosts.set(host.toLowerCase(), [ref || '', ua || '']); }
function refererFor(h) {
  const i = relayHosts.get(h); if (i && i[0]) return i[0];
  if (h.startsWith('demiroren')) return 'https://www.kanald.com.tr/';
  if (h.startsWith('nowtv')) return 'https://www.nowtv.com.tr/';
  if (h.startsWith('tv8')) return 'https://www.tv8.com.tr/';
  if (h.startsWith('ciner')) return 'https://www.showtv.com.tr/';
  if (h.startsWith('tv2.')) return 'https://www.teve2.com.tr/';
  if (h.endsWith('duhnet.tv')) return 'https://www.cnnturk.com/';
  if (h.endsWith('medya.trt.com.tr')) return 'https://www.trt.net.tr/';
  return null;
}
const isLocal = h => /^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1\]?$|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
async function relay(req, res, target) {
  let u; try { u = new URL(target); } catch { res.writeHead(400); return res.end(); }
  if (!/^https?:$/.test(u.protocol) || isLocal(u.hostname)) { res.writeHead(403); return res.end(); }
  const info = relayHosts.get(u.hostname) || [];
  const h = { 'user-agent': info[1] || UA }; const rf = refererFor(u.hostname); if (rf) h.referer = rf;
  if (req.headers.range) h.range = req.headers.range;
  try {
    const r = await fetch(u, { headers: h, signal: AbortSignal.timeout(25000) });
    const ct = r.headers.get('content-type') || 'application/octet-stream';
    const buf = Buffer.from(await r.arrayBuffer());
    // oynatma listesi başka CDN'leri gösterebilir: onlara da aynı referer/UA ile izin ver
    if (buf.length < 400000 && buf.subarray(0, 7).toString() === '#EXTM3U') {
      for (let l of buf.toString('utf8').split('\n')) {
        l = l.trim(); const q = l.match(/URI="([^"]+)"/); if (q) l = q[1];
        if (/^https?:\/\//.test(l)) try { const lh = new URL(l).hostname; if (!relayHosts.has(lh)) allowRelay(lh, info[0] || rf || '', info[1] || ''); } catch {}
      }
    }
    const out = { 'content-type': ct, 'cache-control': 'no-store', 'content-length': buf.length };
    const cr = r.headers.get('content-range'); if (cr) out['content-range'] = cr;
    res.writeHead(r.status, out); res.end(buf);
  } catch (e) { log('relay', u.hostname, e.message); res.writeHead(502); res.end(); }
}
const relayList = () => [...new Set([...CORS_HOSTS, ...relayHosts.keys()])];

// ---------------- JustWatch: platformlar ve ücretsiz kaynak ----------------
const JW = 'https://apis.justwatch.com/graphql';
async function jwQuery(q, vars) {
  const r = await fetchText(JW, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0' }, body: JSON.stringify({ query: q, variables: vars }) });
  return JSON.parse(r.body);
}
async function getOffers(d) {
  if (!d) return;
  const list = [];
  try {
    const Q = 'query($c:Country!,$q:String!,$t:[ObjectType!]){popularTitles(country:$c,first:8,filter:{searchQuery:$q,objectTypes:$t}){edges{node{content(country:$c,language:"tr"){externalIds{tmdbId}} offers(country:$c,platform:WEB){monetizationType presentationType standardWebURL retailPrice(language:"tr") package{clearName technicalName}}}}}}';
    for (const k of ['title', 'orig']) {
      if (!d[k] || list.length) continue;
      const root = await jwQuery(Q, { c: d.region || 'TR', q: d[k], t: [d.type === 'tv' ? 'SHOW' : 'MOVIE'] });
      for (const { node } of root.data.popularTitles.edges) {
        if (String(node.content?.externalIds?.tmdbId) !== String(d.id)) continue;
        const seen = new Set();
        for (const of of node.offers) {
          const name = of.package.clearName; if (!of.standardWebURL || seen.has(name + of.monetizationType)) continue;
          seen.add(name + of.monetizationType);
          list.push({ name, type: of.monetizationType, url: of.standardWebURL, price: of.retailPrice || '' });
        }
        break;
      }
    }
  } catch (e) { log('offers', e.message); }
  post('offers:' + JSON.stringify({ id: String(d.id), offers: list }));
}
async function startPlay(d) {
  if (!d) return;
  let url = null, provider = null;
  try {
    const Q = 'query($c:Country!,$q:String!,$t:[ObjectType!]){popularTitles(country:$c,first:8,filter:{searchQuery:$q,objectTypes:$t}){edges{node{content(country:$c,language:"tr"){externalIds{tmdbId}} offers(country:$c,platform:WEB){monetizationType presentationType standardWebURL package{technicalName clearName}}}}}}';
    outer: for (const t of [...new Set([d.title, d.orig].filter(Boolean))]) {
      const root = await jwQuery(Q, { c: d.region || 'TR', q: t, t: [d.type === 'tv' ? 'SHOW' : 'MOVIE'] });
      for (const { node } of root.data.popularTitles.edges) {
        if (String(node.content?.externalIds?.tmdbId) !== String(d.id)) continue;
        let best = -1;
        for (const of of node.offers) {
          if (!['FREE', 'ADS'].includes(of.monetizationType) || !of.standardWebURL || of.package.technicalName === 'justwatchtvbeta') continue;
          const s = of.presentationType === '_4K' ? 3 : of.presentationType === 'HD' ? 2 : 1;
          if (s > best) { best = s; url = of.standardWebURL; provider = of.package.clearName; }
        }
        break outer;
      }
    }
  } catch (e) { log('play', e.message); }
  if (url) { post('playstatus:open:' + provider); openUrl(url); }
  else if (d.fallback) { post('playstatus:fallback'); openUrl(d.fallback); }
  else post('playstatus:none');
}
// dış site: Vitrin uygulamasının (linux/app) kendi tam ekran penceresinde açılır; Ana sayfa tuşu kapatır
function openUrl(url) {
  let u; try { u = new URL(url); } catch { return; }
  if (!/^https?:$/.test(u.protocol)) return;
  const fallback = () => { const p = spawn("xdg-open", [u.href], { detached: true, stdio: "ignore" }); p.on("error", e => log("aç", e.message)); p.unref(); };
  const req = http.get("http://127.0.0.1:8791/open?u=" + encodeURIComponent(u.href), r => { r.resume(); if (r.statusCode !== 204) fallback(); });
  req.on("error", fallback);
  req.setTimeout(3000, () => req.destroy());
}

// TV kutusunun tümleşik ekran kartı (Vega) için hafif çizim: 4K HDR film 1080p TVye küçültülürken
// varsayılan ölçekleyiciler ve HDR tepe ölçümü kare attırıyor ve ısıtıyordu (20 sn de 46 kare, 85°C → 0 kare, 59°C)
const GPU_LIGHT = ['--scale=bilinear', '--dscale=bilinear', '--cscale=bilinear', '--deband=no', '--hdr-compute-peak=no',
  '--correct-downscaling=no', '--linear-downscaling=no', '--sigmoid-upscaling=no'];

// TV kenarları kesiyorsa (overscan, ~/.config/vitrin-tv-kenar yüzde): video, altyazı ve yazılar o payın içinde kalsın
function edgeArgs() {
  let p = 0; try { p = parseFloat(fs.readFileSync(path.join(os.homedir(), '.config', 'vitrin-tv-kenar'), 'utf8')) || 0; } catch {}
  if (p <= 0) return [];
  const r = Math.min(0.1, p / 100);
  return ['--video-margin-ratio-left=' + r, '--video-margin-ratio-right=' + r, '--video-margin-ratio-top=' + r, '--video-margin-ratio-bottom=' + r,
    '--osd-margin-x=' + Math.round(1280 * r + 25), '--osd-margin-y=' + Math.round(720 * r + 22)];
}

// ---------------- mpv oynatıcı (ayrı pencere, JSON IPC) ----------------
// Windows'taki gömülü libmpv'nin karşılığı. Aynı mpv/ klasörü (input.conf, vitrin.lua, vitrin_osc.lua) kullanılır.
let player = null;
// gece modu: sessiz konuşmaları yükseltir, ani yüksek sesleri bastırır (dinamik ses normalleştirme)
const NIGHT_AF = '@night:lavfi=[dynaudnorm=f=250:g=15:p=0.95:m=8]';
// ses çıkışı / Bluetooth kulaklık (linux/audio.js)
const AUDIO = require('./audio')({ post, log, dataDir: DATA, osd: (t, ms) => { if (player && !player.closed) player.osd(t, ms || 3500); } });
AUDIO.onNight = on => { if (player && !player.closed) player.cmd('af', on ? 'add' : 'remove', on ? NIGHT_AF : '@night'); };
class Player {
  constructor() {
    this.key = ''; this.alive = false; this.closed = false; this.prop = {}; this.reqs = new Map(); this.rid = 0; this.q = [];
    this.lastT = 0; this.lastD = 0; this.tickN = 0; this.endSent = false; this.loaded = false; this.pendingSubs = null; this.subPref = '';
    this.sock = path.join(os.tmpdir(), 'vitrin-mpv-' + process.pid + '.sock');
    try { fs.unlinkSync(this.sock); } catch {}
    const args = ['--idle=yes', '--force-window=immediate', '--fullscreen', '--keep-open=yes', '--osc=no', '--terminal=no',
      '--config-dir=' + path.join(ROOT, 'mpv'), '--input-ipc-server=' + this.sock, '--user-agent=' + UA, '--title=Vitrin — oynatıcı',
      '--demuxer-max-bytes=5GiB',   // TV kutusunda bellek bol (14 GB): yavaş kaynakta durdurunca önden çok dolsun; film kapanınca boşalır
      '--hwdec=vaapi,auto-safe', '--vo=gpu', ...GPU_LIGHT, ...edgeArgs(), ...(AUDIO.night() ? ['--af=' + NIGHT_AF] : []), '--cursor-autohide=2500', '--sub-font=Noto Sans', '--osd-font=Noto Sans', '--background-color=#000000'];
    this.proc = spawn('mpv', args, { stdio: 'ignore' });
    this.proc.on('error', e => { log('mpv başlatılamadı', e.message); post('mpverr:init'); this.finish(); });
    this.proc.on('exit', code => { log('mpv kapandı', code); this.finish(); });
    boostSet('player', true);
    this.connect(0);
    this.timer = setInterval(() => this.tick(), 1000);
  }
  connect(n) {
    const s = net.connect(this.sock);
    s.on('connect', () => {
      this.c = s; this.alive = true; let buf = '';
      s.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l) this.onLine(l); } });
      s.on('error', () => {});
      // TV kumandası: OK duraklat/oynat, Geri ve Ana sayfa oynatıcıdan çıkar (Windows'taki ENTER=tam ekran burada gereksiz)
      [['ENTER', 'cycle pause'], ['KP_ENTER', 'cycle pause'], ['GO_BACK', 'quit'], ['HOME', 'quit'], ['PLAYPAUSE', 'cycle pause']].forEach(([k, c]) => this.send({ command: ['keybind', k, c] }));
      this.send({ command: ['script-message', 'vitrin-tv'] });   // alt çubukta kumandayla gezinme (vitrin_osc.lua)
      [['time-pos'], ['duration'], ['eof-reached'], ['paused-for-cache'], ['core-idle'], ['pause'], ['volume'], ['media-title'], ['fullscreen']].forEach(([p], i) => this.send({ command: ['observe_property', i + 1, p] }));
      for (const m of this.q.splice(0)) this.send(m);
    });
    s.on('error', () => { if (n < 60 && !this.closed) setTimeout(() => this.connect(n + 1), 100); });
  }
  send(o) { if (this.c && this.alive) this.c.write(JSON.stringify(o) + '\n'); else this.q.push(o); }
  cmd(...a) { this.send({ command: a.map(String) }); }
  set(k, v) { this.send({ command: ['set_property', k, v] }); }
  onLine(l) {
    const e = J(l); if (!e) return;
    if (e.event === 'property-change') { this.prop[e.name] = e.data; return; }
    if (e.event === 'file-loaded') { log('mpv: dosya açıldı', this.key); this.loaded = true; this.applySubs(); return; }
    if (e.event === 'end-file' && e.reason === 'error') { log('mpv: açılamadı', this.key, e.file_error || ''); post('mpverr:' + this.key); this.osd('Bu kaynak açılamadı', 4000); return; }
    if (e.event === 'client-message') {
      const a = e.args || [], name = a[0];
      if (name === 'vitrin-fullscreen') { this.set('fullscreen', !this.prop.fullscreen); setTimeout(() => this.cmd('script-message', 'vitrin-fullstate', this.prop.fullscreen ? 'yes' : 'no'), 150); }
      else if (name === 'vitrin-next') post('mpvnext:' + this.pos());
      else if (name === 'vitrin-cast') this.osd('Bu cihaz zaten televizyonda', 2500);
      else if (name === 'vitrin-sources' || name === 'vitrin-episodes') post('mpvmenu:' + JSON.stringify({ key: this.key, kind: name.slice(7) }));
      else if (name === 'vitrin-pick' && a.length >= 3) post('mpvpick:' + JSON.stringify({ key: this.key, kind: a[1], i: a[2] }));
      return;
    }
    if (e.request_id && this.reqs.has(e.request_id)) { const f = this.reqs.get(e.request_id); this.reqs.delete(e.request_id); f(e); }
  }
  get(p) { return new Promise(res => { const id = ++this.rid; this.reqs.set(id, e => res(e.error === 'success' ? e.data : null)); this.send({ command: ['get_property', p], request_id: id }); setTimeout(() => { if (this.reqs.delete(id)) res(null); }, 2000); }); }
  osd(text, ms) { this.cmd('show-text', text, Math.round(ms)); }
  quit() { this.cmd('quit'); }
  load(d) {
    // oynatırken Immich gibi ağır işler dursun (~/immich/gece.sh varsa; cron sonra sürdürür)
    { const g = path.join(os.homedir(), 'immich', 'gece.sh'); if (fs.existsSync(g)) try { require('child_process').spawn(g, ['pause'], { detached: true, stdio: 'ignore' }).unref(); } catch {} }
    const url = d.url;
    this.set('force-media-title', d.title || '');
    this.set('user-agent', d.ua || UA);
    this.set('referrer', d.ref || '');
    this.set('start', d.start > 5 ? String(Math.floor(d.start)) : 'none');
    if (d.alang) this.set('alang', d.alang);
    if (d.slang) this.set('slang', d.slang);
    this.set('sid', d.sid === 'no' ? 'no' : 'auto');
    const cm = String(d.cache || '').match(/^(\d{2,5}),(\d{1,4}),(\d{1,4})$/);
    if (cm) { this.set('demuxer-max-bytes', cm[1] + 'MiB'); this.set('demuxer-max-back-bytes', cm[2] + 'MiB'); this.set('demuxer-readahead-secs', cm[3]); }
    this.loaded = false; this.endSent = false; this.pendingSubs = null; this.lastT = 0; this.lastD = 0; this.prop['time-pos'] = null; this.prop['eof-reached'] = false;
    this.key = d.key || ''; this.startNote = d.note || null; this.waiting = true;
    const inf = J(d.info || '{}') || {}; this.meta = { title: inf.title || d.title || '', sub: inf.sub || '', poster: /^https:\/\//.test(inf.poster || '') ? inf.poster : '' };
    this.statsUrl = /^http:\/\/127\.0\.0\.1:11470\/[0-9a-f]{40}\/\d+$/.test(url) ? url + '/stats.json' : null;
    this.osd(this.statsUrl ? 'Torrent bağlanıyor… İlk açılış eş bulmaya bağlı, biraz sürebilir' : 'Yükleniyor…', 600000);
    log('mpv: yükleniyor', this.key, url.slice(0, 120));
    this.cmd('loadfile', url, 'replace');
    this.cmd('script-message', 'vitrin-info', d.info || '{}');
  }
  subs(key, subs, pref) { if (key !== this.key) return; this.pendingSubs = subs; this.subPref = pref || ''; if (this.loaded) this.applySubs(); }
  async applySubs() {
    const subs = this.pendingSubs; this.pendingSubs = null; if (!subs) return;
    const cur = await this.get('current-tracks/sub/lang');
    let picked = !!(this.subPref && cur && langIs(cur, this.subPref));
    for (const s of subs) {
      let u; try { u = new URL(s.url); } catch { continue; }
      if (!/^https?:$/.test(u.protocol)) continue;
      const sel = !picked && this.subPref && langIs(s.lang || '', this.subPref); if (sel) picked = true;
      this.cmd('sub-add', u.href, sel ? 'select' : 'auto', s.title || s.lang || '', s.lang || '');
    }
  }
  async tick() {
    if (!this.alive) return;
    const p = this.prop, t = p['time-pos'], d = p.duration;
    const waiting = p['paused-for-cache'] === true || t == null;
    if (this.statsUrl && waiting) this.torrentStats();
    if (typeof t === 'number') this.lastT = t;
    if (typeof d === 'number') this.lastD = d;
    if (t != null && this.waiting) { log('mpv: oynuyor', this.key); this.waiting = false; this.osd(this.startNote || '', this.startNote ? 5000 : 1); this.startNote = null; }
    if (p['eof-reached'] === true && !this.endSent) { this.endSent = true; post('mpvend:' + this.pos()); }
    else if (++this.tickN % 5 === 0 && this.lastD > 0) post('mpvpos:' + this.pos());
  }
  async torrentStats() {
    if (this.statsBusy) return; this.statsBusy = true;
    try {
      const st = JSON.parse((await fetchText(this.statsUrl, {}, 3000)).body);
      const f = n => n.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      const txt = `Torrent · ${st.peers || 0} eş · ${f((st.downloadSpeed || 0) / 1048576)} MB/s` + (st.streamProgress > 0 ? ` · %${f(st.streamProgress * 100)}` : '');
      this.osd(txt, 1500);
    } catch {}
    this.statsBusy = false;
  }
  pos() { return JSON.stringify({ key: this.key, t: Math.round(this.lastT * 10) / 10, d: Math.round(this.lastD * 10) / 10 }); }
  remote(c, v) {
    const x = String(+v || 0);
    if (c === 'pause') this.cmd('cycle', 'pause');
    else if (c === 'seek') this.cmd('seek', x);
    else if (c === 'to') this.cmd('seek', x, 'absolute');
    else if (c === 'vol') this.cmd('add', 'volume', x);
    else if (c === 'mute') this.cmd('cycle', 'mute');
    else if (c === 'sub') { this.subOff = !this.subOff; this.cmd('set', 'sub-visibility', this.subOff ? 'no' : 'yes'); this.cmd('show-text', this.subOff ? 'Altyazı kapalı' : 'Altyazı açık'); }
    else if (c === 'subt') { this.subOff = false; this.cmd('set', 'sub-visibility', 'yes'); this.cmd('cycle', 'sub'); }
    else if (c === 'subd') this.cmd('add', 'sub-delay', x);
    else if (c === 'audio') this.cmd('cycle', 'audio');
    else if (c === 'fs') this.cmd('cycle', 'fullscreen');
    else if (c === 'next') post('mpvnext:' + this.pos());
    else if (c === 'quit') this.quit();
  }
  state() { const p = this.prop; return this.alive ? { playing: true, title: p['media-title'] || '', t: Math.round(this.lastT), d: Math.round(this.lastD), paused: !!p.pause, vol: p.volume || 0, subOff: !!this.subOff } : { playing: false }; }
  finish() {
    if (this.closed) return;
    this.closed = true; this.alive = false; clearInterval(this.timer);
    try { this.c && this.c.destroy(); } catch {} try { fs.unlinkSync(this.sock); } catch {}
    boostSet('player', false);
    post('mpvclosed:' + this.pos());
    if (player === this) player = null;
  }
}
const SAME = [['tur', 'tr'], ['eng', 'en'], ['ger', 'deu', 'de'], ['fre', 'fra', 'fr'], ['aze', 'az'], ['ara', 'ar']];
function langIs(a, b) { a = a.toLowerCase(); b = b.toLowerCase(); return a === b || SAME.some(g => g.includes(a) && g.includes(b)); }
function startMpv(d) {
  if (!d) return;
  let u; try { u = new URL(d.url); } catch { return; }
  if (!/^https?:$/.test(u.protocol)) return;
  if (!which('mpv')) return post('mpverr:init');
  if (!player || player.closed) player = new Player();
  if (!d.ref) d.ref = refererFor(u.hostname) || '';
  player.load(d);
}

// ---------------- oynatırken uyku/ekran koruyucu engeli ----------------
const boostOn = new Set(); let inhibit = null;
function boostSet(k, on) {
  on ? boostOn.add(k) : boostOn.delete(k);
  if (boostOn.size && !inhibit && which('systemd-inhibit')) { inhibit = spawn('systemd-inhibit', ['--what=idle:sleep', '--who=Vitrin', '--why=Video oynuyor', 'sleep', 'infinity'], { stdio: 'ignore' }); inhibit.on('error', () => { inhibit = null; }); }
  else if (!boostOn.size && inhibit) { try { inhibit.kill(); } catch {} inhibit = null; }
}
function boost(v) { if (v === 'cast:on') boostSet('cast', true); else if (v === 'cast:off') boostSet('cast', false); }

// ---------------- torrent motoru (Rivulet Engine, Linux sürümü engine/ klasöründe) ----------------
const ENGINE = path.join(ROOT, 'engine', 'rivulet-engine'), ENGINE_PORT = 11470, ENGINE_DATA = path.join(DATA, 'engine');
let engineProc = null, engineSettings = null;
const portOpen = port => new Promise(res => { const s = net.connect(port, '127.0.0.1'); const done = v => { s.destroy(); res(v); }; s.on('connect', () => done(true)); s.on('error', () => done(false)); setTimeout(() => done(false), 500); });
async function ensureEngine() {
  if (await portOpen(ENGINE_PORT)) return true;
  if (!fs.existsSync(ENGINE)) return false;
  if (!engineProc || engineProc.exitCode != null) {
    fs.mkdirSync(ENGINE_DATA, { recursive: true });
    engineProc = spawn(ENGINE, [], { cwd: path.dirname(ENGINE), stdio: 'ignore', env: Object.assign({}, process.env, { BIND_ADDRESS: '127.0.0.1', HTTP_PORT: String(ENGINE_PORT), HTTPS_PORT: '0', APP_PATH: ENGINE_DATA }) });
    engineProc.on('error', e => log('motor', e.message));
  }
  for (let i = 0; i < 40; i++) { if (await portOpen(ENGINE_PORT)) { applyEngineSettings(); return true; } await new Promise(r => setTimeout(r, 250)); }
  return false;
}
async function applyEngineSettings() {
  if (!engineSettings || !engineProc || engineProc.exitCode != null) return;
  try { await fetch(`http://127.0.0.1:${ENGINE_PORT}/settings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: engineSettings, signal: AbortSignal.timeout(5000) }); } catch (e) { log('motor ayar', e.message); }
}
function engineSet(d) {
  if (!d) return; const o = {};
  for (const k of ['cacheSize', 'btMaxConnections', 'btDownloadSpeedSoftLimit', 'btDownloadSpeedHardLimit', 'btMinPeersForStable']) if (k in d) o[k] = d[k];
  engineSettings = JSON.stringify(o); applyEngineSettings();
}
async function resolveTorrent(d) {
  if (!d) return;
  const ih = String(d.ih || '').toLowerCase(); if (!/^[0-9a-f]{40}$/.test(ih)) return;
  let idx = d.idx != null ? +d.idx : -1;
  const sources = (d.sources || []).filter(x => typeof x === 'string' && /^(tracker|dht):/.test(x)).slice(0, 80); if (!sources.length) sources.push('dht:' + ih);
  const res = { key: d.key };
  try {
    if (!await ensureEngine()) throw Object.assign(new Error('noengine'), { code: 'noengine' });
    const r = await fetch(`http://127.0.0.1:${ENGINE_PORT}/${ih}/create`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(100000),
      body: JSON.stringify({ torrent: { infoHash: ih }, peerSearch: { sources, min: 40, max: 200 }, guessFileIdx: {} }) });
    if (!r.ok) throw Object.assign(new Error('http'), { code: r.status === 504 ? 'metadata' : 'engine' });
    const st = await r.json().catch(() => ({}));
    if (idx < 0 && st.guessedFileIdx != null) idx = +st.guessedFileIdx;
    if (idx < 0) idx = 0;
    Object.assign(res, { ok: true, url: `http://127.0.0.1:${ENGINE_PORT}/${ih}/${idx}` });
  } catch (e) { Object.assign(res, { ok: false, err: e.code || 'engine' }); }
  post('torrent:' + JSON.stringify(res));
}
async function dirSize(d) {
  let n = 0;
  try { for (const e of await fsp.readdir(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) n += await dirSize(f); else try { n += (await fsp.stat(f)).size; } catch {} } } catch {}
  return n;
}
async function cacheInfo() {
  let eng = 0, n = 0;
  try { for (const e of await fsp.readdir(ENGINE_DATA)) if (/^[0-9a-f]{40}$/.test(e)) { eng += await dirSize(path.join(ENGINE_DATA, e)); n++; } } catch {}
  post('cacheinfo:' + JSON.stringify({ engine: eng, torrents: n, web: 0, ram: Math.round(os.totalmem() / 1073741824 * 10) / 10 }));
}
async function cacheClear() {
  if (player && !player.closed) return post('cacheinfo:{"err":"Önce oynatıcıyı kapat"}');
  if (engineProc && engineProc.exitCode == null) { engineProc.kill(); await new Promise(r => setTimeout(r, 800)); }
  try { for (const e of await fsp.readdir(ENGINE_DATA)) if (/^[0-9a-f]{40}$/.test(e)) await fsp.rm(path.join(ENGINE_DATA, e), { recursive: true, force: true }); } catch {}
  cacheInfo();
}

// ---------------- internet hızı ----------------
const SPEED_URLS = ['https://speed.cloudflare.com/__down?bytes=25000000', 'https://fsn1-speed.hetzner.com/100MB.bin', 'https://proof.ovh.net/files/100Mb.dat'];
let speedBusy = false;
async function speedTest() {
  if (speedBusy) return; speedBusy = true;
  const res = {};
  try {
    let src = null, ping = -1; const errs = [];
    for (const u of SPEED_URLS) {
      try { const t0 = Date.now(); const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) }); ping = Date.now() - t0; const rd = r.body.getReader(); let got = 0; while (got < 65536) { const { done, value } = await rd.read(); if (done) break; got += value.length; } rd.cancel().catch(() => {}); if (got >= 65536) { src = u; break; } }
      catch (e) { errs.push(new URL(u).hostname + ': ' + e.message); }
    }
    if (!src) throw new Error('Hız sunucularına ulaşılamadı (' + errs.join(' · ') + ')');
    let total = 0; const t0 = Date.now(), limit = 8000;
    const worker = async () => { while (Date.now() - t0 < limit) { try { const ac = AbortSignal.timeout(limit + 1000); const r = await fetch(src, { headers: { 'user-agent': UA }, signal: ac }); const rd = r.body.getReader(); while (Date.now() - t0 < limit) { const { done, value } = await rd.read(); if (done) break; total += value.length; } rd.cancel().catch(() => {}); } catch { await new Promise(r => setTimeout(r, 300)); } } };
    const prog = setInterval(() => { const t = (Date.now() - t0) / 1000; post('speed:' + JSON.stringify({ p: Math.min(1, t * 1000 / limit), mbps: Math.round(total * 8 / 1e6 / Math.max(0.5, t) * 10) / 10 })); }, 1000);
    await Promise.all(Array.from({ length: 6 }, worker)); clearInterval(prog);
    const secs = Math.max(0.5, Math.min((Date.now() - t0) / 1000, limit / 1000 + 0.5));
    Object.assign(res, { ok: total > 100000, mbps: Math.round(total * 8 / 1e6 / secs * 10) / 10, ping: Math.round(ping), src: new URL(src).hostname });
    if (total <= 100000) res.err = 'Yeterli veri indirilemedi';
  } catch (e) { Object.assign(res, { ok: false, err: e.message }); }
  speedBusy = false;
  post('speed:' + JSON.stringify(res));
}

// ---------------- eşitleme klasörü ----------------
function syncFile(dir, name) {
  name = String(name || '').toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  if (!name || !dir || !fs.existsSync(dir)) return null;
  return path.join(dir, 'vitrin-sync-' + name + '.json');
}
function syncRead(d) { const f = d && syncFile(d.dir, d.name); let text = null, ok = !!f; try { if (f && fs.existsSync(f)) text = fs.readFileSync(f, 'utf8'); } catch { ok = false; } post('syncdata:' + JSON.stringify({ ok, text })); }
function syncWrite(d) { const f = d && syncFile(d.dir, d.name); if (!f || !d.text) return; try { fs.writeFileSync(f + '.tmp', d.text); fs.renameSync(f + '.tmp', f); } catch (e) { log('eşitleme', e.message); } }

// ---------------- telefondan kumanda (aynı ağdan, PIN'li) ----------------
const REMOTE_PORT = 8787; let remoteSrv = null, remotePin = '';
const lanIp = () => { for (const l of Object.values(os.networkInterfaces())) for (const a of l) if (a.family === 'IPv4' && !a.internal && /^(192\.168|10\.|172\.)/.test(a.address)) return a.address; return '127.0.0.1'; };
// TV kutusunda telefon ekranın tamamını yönetir: fare (touchpad), tuşlar, yazı → xinput.py (XTest)
let xin = null;
function xinput(line) {
  if (!process.env.DISPLAY) return;
  if (!xin || xin.exitCode !== null) {
    xin = spawn('python3', [path.join(__dirname, 'xinput.py')], { stdio: ['pipe', 'ignore', 'pipe'] });
    xin.stderr.on('data', d => log('xinput', String(d).trim()));
    xin.on('error', e => { log('xinput', e.message); xin = null; });
  }
  xin.stdin.write(line.replace(/[\r\n]/g, ' ') + '\n');
}
const KEYS = new Set(['Up', 'Down', 'Left', 'Right', 'Return', 'Escape', 'BackSpace', 'Tab', 'space', 'F11', 'Home', 'Page_Up', 'Page_Down']);
function remoteInput(q) {
  const c = q.get('c') || '', n = v => Math.max(-400, Math.min(400, Math.round(+q.get(v) || 0)));
  if (c === 'm') xinput(`m ${n('x')} ${n('y')}`);
  else if (c === 'c') xinput(`c ${q.get('b') === '3' ? 3 : 1}`);
  else if (c === 's') xinput(`s ${n('y')}`);
  else if (c === 'k' && KEYS.has(q.get('v'))) xinput('k ' + q.get('v'));
  else if (c === 't') xinput('t ' + String(q.get('v') || '').slice(0, 200));
}
const PIN_FILE = path.join(DATA, 'remote-pin');
const remoteFails = new Map();
function remoteSet(on) {
  if (on && !remoteSrv) {
    // PIN kalıcı: telefondaki yer imi her açılışta çalışsın
    remotePin = readText(PIN_FILE);
    if (!/^\d{6}$/.test(remotePin)) { remotePin = String(100000 + crypto.randomInt(900000)); try { fs.writeFileSync(PIN_FILE, remotePin); } catch {} }
    const page = readText(path.join(__dirname, 'remote.html'));
    remoteSrv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x'), send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
      // yanlış PIN denemesi sınırlı (telefon sayfasındaki gibi): IP başına 10 yanlış → 10 dk kilit
      const ip = req.socket.remoteAddress || '', f = remoteFails.get(ip) || { n: 0, t: 0 };
      if (f.n >= 10 && Date.now() - f.t < 10 * 60e3) return send(429, 'text/plain; charset=utf-8', 'Çok fazla yanlış PIN. 10 dakika sonra dene.');
      if (u.searchParams.get('k') !== remotePin) { remoteFails.set(ip, { n: (Date.now() - f.t < 10 * 60e3 ? f.n : 0) + 1, t: Date.now() }); return send(403, 'text/html; charset=utf-8', "<meta name=viewport content='width=device-width'><p style='font:18px sans-serif;padding:30px'>Vitrin: PIN yanlış. Ayarlar › Telefondan kumanda'daki adresi aç.</p>"); }
      if (u.pathname === '/') return send(200, 'text/html; charset=utf-8', readText(path.join(__dirname, 'remote.html')) || page);
      if (u.pathname === '/in') { remoteInput(u.searchParams); return send(204, 'text/plain', ''); }
      if (u.pathname === '/cmd' && player && !player.closed) player.remote(u.searchParams.get('c') || '', u.searchParams.get('v') || '');
      send(200, 'application/json; charset=utf-8', JSON.stringify(player && !player.closed ? player.state() : { playing: false }));
    });
    remoteSrv.on('error', e => { log('kumanda', e.message); remoteSrv = null; });
    remoteSrv.listen(REMOTE_PORT, '0.0.0.0');
  } else if (!on && remoteSrv) { remoteSrv.close(); remoteSrv = null; }
  post('remote:' + JSON.stringify({ on: !!remoteSrv, url: remoteSrv ? `http://${lanIp()}:${REMOTE_PORT}/?k=${remotePin}` : '', pin: remoteSrv ? remotePin : '' }));
}

// ---------------- HTTP sunucusu: sayfa, köprü, hizmet çalışanı, aracı ----------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2' };
const OWN = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
const srv = http.createServer((req, res) => serve(req, res, false));
// phone: telefon sunucusundan gelen istek (phone.js); arayüz aynı, TV'ye özgü betikler yerine telefon betiği eklenir
async function serve(req, res, phone) {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/_linux/kulaklik') {
      if (phone) { res.writeHead(403); return res.end(); }   // kumandadaki kulaklık tuşu (focusguard.py); yalnızca bu makineden, POST
      if (req.method !== 'POST' || req.headers['sec-fetch-site'] || req.headers.origin) { res.writeHead(403); return res.end(); }
      AUDIO.toggle().catch(e => log('ses', 'kulaklık tuşu: ' + e.message)); res.writeHead(204); return res.end();
    }
    // Home Assistant (aynı makinede, host ağı): durum + kumanda. Yalnızca bu makineden, tarayıcı istekleri değil.
    if (u.pathname === '/_ha/state' || u.pathname === '/_ha/cmd') {
      const local = /^(::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress || '');
      if (phone || !local || req.headers.origin || req.headers['sec-fetch-site']) { res.writeHead(403); return res.end(); }
      const on = player && !player.closed, c = u.searchParams.get('c') || '';
      if (u.pathname === '/_ha/cmd') {
        if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
        if (c === 'sleep' || c === 'wake') await new Promise(r => http.get('http://127.0.0.1:8791/' + c + '?why=home-assistant', x => { x.resume(); x.on('end', r); }).on('error', r));   // ekran uykusu (linux/app/main.js)
        else if (on) player.remote(c, u.searchParams.get('v') || '');
      }
      const s = on ? Object.assign(player.state(), player.meta || {}) : { playing: false };
      s.sleep = fs.existsSync('/tmp/vitrin-uyku');
      if (on) { s.state = player.waiting ? 'buffering' : s.paused ? 'paused' : 'playing'; s.pct = s.d ? Math.round(s.t / s.d * 1000) / 10 : 0; s.left = Math.max(0, s.d - s.t); } else s.state = 'idle';
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); return res.end(JSON.stringify(s));
    }
    if (u.pathname === '/_linux/relay') {
      const site = req.headers['sec-fetch-site']; if (site && site !== 'same-origin') { res.writeHead(403); return res.end(); }
      return relay(req, res, u.searchParams.get('u') || '');
    }
    if (u.pathname === '/_linux/relayhosts') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(relayList())); }
    const LJS = { '/_linux/bridge.js': 'bridge.js', '/_linux/tvnav.js': 'tvnav.js', '/_linux/tvaudio.js': 'tvaudio.js', '/_linux/phone-client.js': 'phone-client.js', '/vitrin-sw.js': 'sw.js' };
    if (LJS[u.pathname]) {
      const f = path.join(__dirname, LJS[u.pathname]);
      res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-cache' }); return res.end(fs.readFileSync(f));
    }
    let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
    const f = path.normalize(path.join(APP, p));
    if (!f.startsWith(APP + path.sep)) { res.writeHead(403); return res.end(); }
    let body; try { body = await fsp.readFile(f); } catch { res.writeHead(404); return res.end(); }
    if (p === '/index.html') body = Buffer.from(body.toString('utf8').replace(/<head>/i, phone
      ? '<head><script src="/_linux/bridge.js"></script><script src="/_linux/phone-client.js"></script>' + PHONE.head
      : '<head><script src="/_linux/bridge.js"></script><script src="/_linux/tvnav.js" defer></script><script src="/_linux/tvaudio.js" defer></script>'));
    res.writeHead(200, { 'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch (e) { log('istek', req.url, e.message); try { res.writeHead(500); res.end(); } catch {} }
}
// telefonda izleme: aynı ağdan (ve Tailscale'den) PIN'li ikinci sunucu, filmi iPhone'a HLS olarak çevirir (phone.js)
const PHONE = require('./phone')({ serve, wsAccept, log, DATA, pin: () => readText(PIN_FILE), lanIp });
srv.on('upgrade', (req, sock) => {
  if (req.url !== '/_linux/ws' || !OWN.has(req.headers.origin)) { sock.destroy(); return; }   // başka sitelerin bağlanmasına izin yok
  wsAccept(req, sock);
});
// TV kutusu: telefondan kumanda açılışta hep açık (kapatmak için ~/.config/vitrin-tv-noremote)
if (!fs.existsSync(path.join(os.homedir(), '.config', 'vitrin-tv-noremote'))) setTimeout(() => remoteSet(true), 500);
srv.listen(PORT, '127.0.0.1', () => log(`Vitrin ${version()} · http://127.0.0.1:${PORT} · mpv ${which('mpv') ? 'var' : 'yok'} · motor ${fs.existsSync(ENGINE) ? 'var' : 'yok'}`));
const bye = () => { try { player && player.quit(); } catch {} try { engineProc && engineProc.kill(); } catch {} process.exit(0); };
process.on('SIGTERM', bye); process.on('SIGINT', bye);
process.on('uncaughtException', e => log('hata', e.stack || e));
process.on('unhandledRejection', e => log('hata', (e && e.stack) || e));
