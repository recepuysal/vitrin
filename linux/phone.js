// Vitrin TV kutusu: telefonda izleme.
// Aynı Wi-Fi'den (ve Tailscale'den) http://<C40>:8789/?k=<PIN> — Vitrin arayüzünün tamamı telefonda açılır.
// Oynatılan film iPhone'un oynatabildiği HLS'e (H.264 + AAC) çevrilir; çeviriyi ekran kartı (VAAPI) yapar.
// Oynatma listesi baştan filmin tam süresiyle yazılır (6 sn'lik parçalar); istenen parça yoksa ffmpeg o saniyeden
// başlatılır. Böylece telefonda ileri-geri sarma, kaldığın yerden devam ve süre çubuğu doğru çalışır.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const PORT = +process.env.VITRIN_PHONE_PORT || 8789;
// video hazırlanırken başka ağır işler (Immich fotoğraf işleme) dursun: işlemci videoya kalsın. Betik varsa çalışır; cron sonra kendisi sürdürür.
const BUSY = path.join(os.homedir(), 'immich', 'gece.sh');
// Telefona gönderim ile torrent indirmesi aynı Wi-Fi'yi paylaşır: telefon izlerken motorun indirme hızı sınırlanır, bitince eski değer geri gelir
const ENG = 'http://127.0.0.1:11470/settings';
let engSaved = null;
async function engineLimit(on) {
  try {
    if (on && !engSaved) {
      const v = (await (await fetch(ENG, { signal: AbortSignal.timeout(4000) })).json()).values || {};
      engSaved = { btDownloadSpeedSoftLimit: v.btDownloadSpeedSoftLimit, btDownloadSpeedHardLimit: v.btDownloadSpeedHardLimit };
      const lim = { btDownloadSpeedSoftLimit: Math.min(v.btDownloadSpeedSoftLimit || 1e12, 1258291), btDownloadSpeedHardLimit: Math.min(v.btDownloadSpeedHardLimit || 1e12, 1677721) };
      await fetch(ENG, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lim), signal: AbortSignal.timeout(4000) });
    } else if (!on && engSaved) {
      const b = JSON.stringify(engSaved); engSaved = null;
      await fetch(ENG, { method: 'POST', headers: { 'content-type': 'application/json' }, body: b, signal: AbortSignal.timeout(4000) });
    }
  } catch {}
}
function busyHook() { if (fs.existsSync(BUSY)) try { spawn(BUSY, ['pause'], { detached: true, stdio: 'ignore' }).unref(); } catch {} }
const SEG = 6;                                   // parça süresi (sn)
const TMP = path.join(os.tmpdir(), 'vitrin-telefon');
const RENDER = '/dev/dri/renderD128';
// telefon yalnızca bunları isteyebilir: TV'de bir şey açtıramaz, oynatıcıyı, sesi, pencereyi yönetemez
const ALLOW = /^(state$|caps$|http:|get:|cors:|offers:|torrent:|jserr:)/;

module.exports = function phone({ serve, wsAccept, log, pin, lanIp }) {
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });

  // ---------- giriş: ?k=PIN bir kez, sonra çerez; yanlış PIN denemesi sınırlı ----------
  const fails = new Map();
  const cookieOk = req => { const p = pin(); return !!p && new RegExp('(?:^|;\\s*)vp=' + p + '(?:;|$)').test(req.headers.cookie || ''); };
  function auth(req, res, u) {
    const ip = req.socket.remoteAddress || '', f = fails.get(ip) || { n: 0, t: 0 };
    if (f.n >= 10 && Date.now() - f.t < 10 * 60e3) { res.writeHead(429, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Çok fazla yanlış PIN. 10 dakika sonra dene.'); return false; }
    if (cookieOk(req)) return true;
    const k = u.searchParams.get('k');
    if (k && k === pin()) {
      fails.delete(ip);
      u.searchParams.delete('k');
      res.writeHead(302, { 'set-cookie': `vp=${k}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax`, location: u.pathname + (u.search || '') });
      res.end(); return false;
    }
    if (k) fails.set(ip, { n: f.n + 1, t: Date.now() });
    res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<meta name=viewport content="width=device-width,initial-scale=1"><body style="background:#0b0b10;color:#eee;font:18px -apple-system,sans-serif;padding:40px 24px">
      <h2>Vitrin</h2><p>Telefonda açmak için TV'deki Ayarlar › Telefon bölümündeki adresi kullan ya da PIN'i yaz:</p>
      <form><input name=k inputmode=numeric autocomplete=one-time-code style="font-size:22px;padding:10px;width:160px;border-radius:10px;border:0"> <button style="font-size:20px;padding:10px 18px;border-radius:10px;border:0">Aç</button></form>`);
    return false;
  }

  // ---------- çeviri oturumları ----------
  const S = new Map();                           // id -> oturum
  const run = (cmd, args, ms) => new Promise(r => execFile(cmd, args, { timeout: ms, maxBuffer: 8e6, encoding: 'utf8' }, (e, out) => r(e ? null : out)));
  const hdrArgs = h => { const s = Object.entries(h || {}).filter(([k, v]) => /^[\w-]+$/.test(k) && typeof v === 'string' && !/[\r\n]/.test(v)).map(([k, v]) => k + ': ' + v + '\r\n').join(''); return s ? ['-headers', s] : []; };

  async function probe(url, headers) {
    const out = await run('ffprobe', ['-v', 'error', ...hdrArgs(headers), '-show_entries', 'format=duration:stream=index,codec_type,codec_name,pix_fmt,width,height,color_transfer:stream_tags=language', '-of', 'json', url], 90000);
    if (!out) return null;
    try { return JSON.parse(out); } catch { return null; }
  }
  async function session(url, headers) {
    for (const s of S.values()) if (s.url === url) { s.last = Date.now(); await s.ready; if (!s.bad) return s; }
    for (const s of S.values()) stop(s, true);   // C40 aynı anda bir çeviri yapar
    busyHook(); engineLimit(true);
    const id = crypto.randomBytes(6).toString('hex'), dir = path.join(TMP, id);
    fs.mkdirSync(dir, { recursive: true });
    const s = { id, url, headers, dir, last: Date.now(), proc: null, from: -1, sw: false };
    S.set(id, s);
    s.ready = prepare(s, url, headers);
    await s.ready;
    if (s.bad) stop(s, true);                    // bozuk oturum akılda kalmasın: sonraki deneme baştan
    return s;
  }
  async function prepare(s, url, headers) {
    const id = s.id;
    // yeni açılan torrentte ilk inceleme boş dönebiliyor: bir kez daha dene
    let info = await probe(url, headers);
    if (!(info && info.format && +info.format.duration)) { await new Promise(r => setTimeout(r, 3000)); info = await probe(url, headers); }
    const st = (info && info.streams) || [], v = st.find(x => x.codec_type === 'video');
    const auds = st.filter(x => x.codec_type === 'audio');
    // ses: Türkçe varsa o (telefonda altyazı yok; dublaj tercih), yoksa ilk
    const a = auds.find(x => /^(tur|tr)$/i.test((x.tags && x.tags.language) || '')) || auds[0];
    s.dur = +(info && info.format && info.format.duration) || 0;
    s.v = v ? v.index : null; s.a = a ? a.index : null;
    // çıkış en çok 1920x1080 (oran korunur, çift sayı)
    if (v && v.width && v.height) { const k = Math.min(1, 1920 / v.width, 1080 / v.height); s.ow = Math.round(v.width * k / 2) * 2; s.oh = Math.round(v.height * k / 2) * 2; }
    s.hdr = !!(v && /smpte2084|arib-std-b67/.test(v.color_transfer || ''));
    if (!info || s.v === null || !s.dur) { log('telefon', 'çözümlenemedi', url.slice(0, 120)); s.bad = true; }
    else log('telefon', `oturum ${id}: ${Math.round(s.dur / 60)} dk, ${v.codec_name} ${v.height || '?'}p${s.hdr ? ' HDR' : ''}, ses ${a ? (a.codec_name + ' ' + ((a.tags && a.tags.language) || '')) : 'yok'}`);
  }
  // Safari önce "bytes=0-1" gibi kısmi istek yapar: 206 ile doğru parçayı ver
  const RAW = new Map();
  async function rawPipe(req, res, tok) {
    const t = RAW.get(tok); if (!t) { res.writeHead(404); return res.end(); }
    t.last = Date.now();
    const h = Object.assign({}, t.headers); if (req.headers.range) h.range = req.headers.range;
    const ac = new AbortController(); res.on('close', () => ac.abort());
    try {
      const r = await fetch(t.url, { headers: h, signal: ac.signal, redirect: 'follow' });
      const out = { 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
      for (const k of ['content-type', 'content-length', 'content-range']) { const v = r.headers.get(k); if (v) out[k] = v; }
      res.writeHead(r.status, out);
      if (req.method === 'HEAD' || !r.body) { ac.abort(); return res.end(); }
      require('stream').Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
    } catch (e) { if (!res.headersSent) { res.writeHead(502); res.end(); } else res.destroy(); }
  }
  function sendBuf(req, res, buf, type) {
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''), n = buf.length, h = { 'content-type': type, 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
    if (!r) { res.writeHead(200, Object.assign(h, { 'content-length': n })); return res.end(req.method === 'HEAD' ? undefined : buf); }
    let a = r[1] === '' ? Math.max(0, n - +r[2]) : +r[1], b = r[1] === '' || r[2] === '' ? n - 1 : Math.min(+r[2], n - 1);
    if (a > b || a >= n) { res.writeHead(416, { 'content-range': 'bytes */' + n }); return res.end(); }
    res.writeHead(206, Object.assign(h, { 'content-range': 'bytes ' + a + '-' + b + '/' + n, 'content-length': b - a + 1 }));
    res.end(req.method === 'HEAD' ? undefined : buf.subarray(a, b + 1));
  }
  function playlist(s) {
    const n = Math.ceil(s.dur / SEG), L = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:' + SEG, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD'];
    for (let i = 0; i < n; i++) L.push('#EXTINF:' + Math.min(SEG, s.dur - i * SEG).toFixed(3) + ',', '/_phone/s/' + s.id + '/seg' + i + '.ts');
    L.push('#EXT-X-ENDLIST');
    return L.join('\n') + '\n';
  }
  function start(s, i) {
    stop(s);
    for (const f of fs.readdirSync(s.dir)) if (/^seg\d+\.ts/.test(f) && +f.match(/\d+/)[0] >= i) try { fs.unlinkSync(path.join(s.dir, f)); } catch {}
    const t = i * SEG, hw = !s.sw && fs.existsSync(RENDER);
    const sz = s.ow ? s.ow + ':h=' + s.oh : '-2:h=\'min(ih,1080)\'';
    const vf = hw ? 'scale_vaapi=w=' + sz + ':format=nv12' : 'scale=w=' + sz + ',format=yuv420p';
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin',
      ...(hw ? ['-hwaccel', 'vaapi', '-hwaccel_device', RENDER, '-hwaccel_output_format', 'vaapi'] : []),
      '-rw_timeout', '20000000', '-ss', String(t), ...hdrArgs(s.headers), '-i', s.url,
      '-map', '0:' + s.v, ...(s.a !== null ? ['-map', '0:' + s.a] : []),
      '-vf', vf,
      ...(hw ? ['-c:v', 'h264_vaapi', '-b:v', '3500k', '-maxrate', '5M', '-bufsize', '7M'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23']),
      '-force_key_frames', 'expr:gte(t,n_forced*' + SEG + ')',
      '-c:a', 'aac', '-ac', '2', '-b:a', '160k',
      '-output_ts_offset', String(t), '-muxdelay', '0',
      '-f', 'hls', '-hls_time', String(SEG), '-hls_list_size', '0', '-hls_flags', 'temp_file+independent_segments',
      '-start_number', String(i), '-hls_segment_filename', path.join(s.dir, 'seg%d.ts'), path.join(s.dir, 'ff.m3u8')];
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-1500); });
    const t0 = Date.now();
    p.on('exit', code => {
      if (s.proc === p) s.proc = null;
      if (code && !p.killed) {
        log('telefon', 'ffmpeg ' + code + ': ' + err.trim().split('\n').slice(-2).join(' | '));
        // ekran kartıyla olmadıysa (örn. desteklenmeyen biçim) işlemciyle bir kez daha dene
        if (hw && Date.now() - t0 < 20000 && !/timed out|Connection|I\/O error|End of file|Server returned/i.test(err)) { s.sw = true; start(s, i); }
      }
    });
    log('telefon', 'çeviri ' + s.id + ' seg' + i + (hw ? '' : ' (işlemci)'));
    p.on('exit', code => log('telefon', 'çeviri bitti ' + s.id + ' seg' + i + '… kod ' + code + (p.killed ? ' (durduruldu)' : '') + ' · ' + produced(s)));
    s.proc = p; s.from = i;
  }
  function stop(s, drop) {
    if (s.proc) { try { s.proc.kill('SIGKILL'); } catch {} s.proc = null; }
    if (drop) { S.delete(s.id); fs.rmSync(s.dir, { recursive: true, force: true }); if (!S.size) setTimeout(() => { if (!S.size) engineLimit(false); }, 5000); }
  }
  const produced = s => { let m = -1, L = []; try { L = fs.readdirSync(s.dir); } catch {} for (const f of L) { const x = f.match(/^seg(\d+)\.ts$/); if (x && +x[1] > m) m = +x[1]; } return m; };
  async function segment(s, i, res) {
    const f = path.join(s.dir, 'seg' + i + '.ts');
    if (!fs.existsSync(f)) {
      // çalışan çeviri bu parçaya yakında gelecekse bekle, değilse o saniyeden yeniden başlat
      const p = produced(s);
      if (!s.proc || i < s.from || i > Math.max(p, s.from) + 4) start(s, i);
      let tries = 0, last = produced(s), lastT = Date.now();
      for (let w = 0; w < 600 && !fs.existsSync(f) && S.has(s.id); w++) {
        await new Promise(r => setTimeout(r, 100));
        const p2 = produced(s);
        if (p2 !== last) { last = p2; lastT = Date.now(); }
        else if (Date.now() - lastT > 12000 && tries < 3) {
          // torrent yeni açılınca ffmpeg ilk okumada takılabiliyor: baştan dene
          tries++; log('telefon', 'çeviri ilerlemiyor, yeniden ' + s.id + ' seg' + i + ' (' + tries + ')');
          start(s, i); lastT = Date.now();
        }
        if (!s.proc && !fs.existsSync(f) && w > 30 && tries >= 3) break;
      }
      if (!fs.existsSync(f)) { log('telefon', 'parça yetişmedi ' + s.id + ' seg' + i); res.writeHead(503); return res.end(); }
    }
    s.last = Date.now();
    sendBuf(res.req, res, fs.readFileSync(f), 'video/mp2t');
    // eski parçaları sil (geri sarınca yeniden üretilir): diski doldurmasın
    for (const g of fs.readdirSync(s.dir)) { const x = g.match(/^seg(\d+)\.ts$/); if (x && +x[1] < i - 20) try { fs.unlinkSync(path.join(s.dir, g)); } catch {} }
  }
  // kullanılmayan oturumu kapat: telefon kapandıysa ekran kartı boşuna çalışmasın
  setInterval(() => { for (const s of S.values()) if (Date.now() - s.last > 90e3) { log('telefon', 'oturum kapandı ' + s.id); stop(s, true); } }, 15e3);

  // ---------- sunucu ----------
  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/manifest.webmanifest') {
        res.writeHead(200, { 'content-type': 'application/manifest+json' });
        return res.end(JSON.stringify({ name: 'Vitrin', short_name: 'Vitrin', start_url: '/', display: 'standalone', background_color: '#0b0b10', theme_color: '#0b0b10', icons: [{ src: '/icon.png', sizes: '512x512', type: 'image/png' }] }));
      }
      if (u.pathname === '/icon.png') return serve(req, res, true);   // ana ekran simgesi girişsiz
      // Android uygulaması: video çevrilmeden, kaynağın kendisi geçirilir (tek kullanımlık, tahmin edilemez adres; uygulama ya da VLC çerez taşımadan açabilsin)
      { const m = u.pathname.match(/^\/_phone\/r\/([0-9a-f]{32})(?:\/.*)?$/); if (m) return rawPipe(req, res, m[1]); }
      // Android uygulamasının hata kaydı: yalnızca ev ağından, düz metin, en çok 64 KB; dosyaya eklenir (2 MB'ı geçince eskisi .1 olur)
      if (u.pathname === '/_applog' && req.method === 'POST') {
        const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        if (!/^(192\.168\.|10\.|127\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip)) { res.writeHead(403); return res.end(); }
        let n = 0; const parts = [];
        req.on('data', c => { n += c.length; if (n <= 65536) parts.push(c); });
        return req.on('end', () => {
          try {
            const dir = path.join(os.homedir(), '.local/share/vitrin'), f = path.join(dir, 'tablet.log');
            fs.mkdirSync(dir, { recursive: true });
            try { if (fs.statSync(f).size > 2 * 1048576) fs.renameSync(f, f + '.1'); } catch {}
            const dev = String(req.headers['x-device'] || '').replace(/[^\w .\-]/g, '').slice(0, 40);
            const txt = Buffer.concat(parts).toString('utf8').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
            fs.appendFileSync(f, `--- ${new Date().toISOString()} ${ip} ${dev}\n${txt}${txt.endsWith('\n') ? '' : '\n'}`);
          } catch {}
          res.writeHead(204); res.end();
        });
      }
      if (!auth(req, res, u)) { if (u.pathname.startsWith('/_phone/')) log('telefon', 'giriş reddedildi ' + u.pathname + ' ' + res.statusCode + ' · ' + String(req.headers['user-agent'] || '').slice(0, 60)); return; }
      if (u.pathname === '/_phone/profile') {
        // TV'deki profiller (bulut oturumu hariç: o jeton cihaza özel), telefon ilk açılışta bunları alır
        await new Promise(r => http.get('http://127.0.0.1:8791/wake?why=telefon', x => { x.resume(); x.on('end', r); }).on('error', r));   // uykudaki sayfa donmuş olur
        const out = await run(process.execPath, ['--experimental-websocket', path.join(__dirname, 'cdp-eval.js'),
          '(()=>{const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(!/(^|\\.)cloud$/.test(k))o[k]=localStorage.getItem(k);}return JSON.stringify(o);})()'], 15000);
        let body = null; try { body = out && JSON.parse(out); } catch {}
        res.writeHead(body ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store" });
        return res.end(body || "{}");
      }
      if (u.pathname === '/_phone/pbkdf2' && req.method === 'POST') {
        // http'de (güvenli olmayan bağlam) tarayıcıda crypto.subtle yok: profil şifresi burada hesaplanır
        let b = ''; for await (const c of req) { b += c; if (b.length > 4096) break; }
        let j = {}; try { j = JSON.parse(b); } catch {}
        if (typeof j.pw !== 'string' || typeof j.salt !== 'string') { res.writeHead(400); return res.end(); }
        return crypto.pbkdf2(j.pw, j.salt, 150000, 32, 'sha256', (e, k) => { res.writeHead(e ? 500 : 200, { 'content-type': 'text/plain' }); res.end(e ? '' : k.toString('hex')); });
      }
      if (u.pathname === '/_phone/open') {
        // telefon önce burayı bekler ("Hazırlanıyor…"), sonra videoya hazır listeyi verir
        const url = u.searchParams.get('u') || ''; let h = {}; try { h = JSON.parse(u.searchParams.get('h') || '{}'); } catch {}
        if (!/^https?:\/\//i.test(url)) { res.writeHead(400); return res.end(); }
        const s = await session(url, h);
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(s.bad ? { error: 'Video incelenemedi (kaynak yanıt vermiyor olabilir).' } : { list: '/_phone/s/' + s.id + '/list', dur: s.dur }));
      }
      if (u.pathname === '/_phone/rawopen') {
        // Android uygulaması oynatacağı kaynağı bildirir → tek kullanımlık adres + ses/görüntü bilgisi (VLC mi yerleşik oynatıcı mı, uygulama seçer)
        const url = u.searchParams.get('u') || ''; let h = {}; try { h = JSON.parse(u.searchParams.get('h') || '{}'); } catch {}
        if (!/^https?:\/\//i.test(url)) { res.writeHead(400); return res.end(); }
        const tok = crypto.randomBytes(16).toString('hex');
        for (const [k, t] of RAW) if (Date.now() - t.last > 6 * 3600e3) RAW.delete(k);
        RAW.set(tok, { url, headers: h, last: Date.now() });
        const info = await probe(url, h), st = (info && info.streams) || [];
        const ac = st.filter(x => x.codec_type === 'audio').map(x => x.codec_name), vc = (st.find(x => x.codec_type === 'video') || {}).codec_name || '';
        log('telefon', 'uygulama doğrudan oynatma: ' + vc + ' / ' + ac.join(','));
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ path: '/_phone/r/' + tok + '/video', video: vc, audio: ac, dur: +(info && info.format && info.format.duration) || 0 }));
      }
      if (u.pathname === '/_phone/warm') {
        // oynatıcı bağlanmadan önce başlangıç noktasından birkaç parça hazırlansın
        const s = S.get(u.searchParams.get('id') || ''), json = o => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
        if (!s) return json({ ready: true });
        s.last = Date.now();
        const i = Math.max(0, Math.floor((+u.searchParams.get('t') || 0) / SEG)), need = 3;
        let have = 0; while (have < need && fs.existsSync(path.join(s.dir, 'seg' + (i + have) + '.ts'))) have++;
        if (have < need && (!s.proc || i < s.from || i > Math.max(produced(s), s.from) + 4) && Date.now() - (s.warmT || 0) > 10000) { s.warmT = Date.now(); start(s, i); }
        return json({ ready: have >= need || (!s.proc && have > 0), have, need });
      }
      if (u.pathname === '/_phone/play') {
        // oynatılacak adres → oturum → oynatma listesi
        const url = u.searchParams.get('u') || ''; let h = {}; try { h = JSON.parse(u.searchParams.get('h') || '{}'); } catch {}
        if (!/^https?:\/\//i.test(url)) { res.writeHead(400); return res.end(); }
        const s = await session(url, h);
        if (s.bad) { res.writeHead(502); return res.end(); }
        // yönlendirme yok: liste doğrudan (parça adresleri tam yol)
        log('telefon', 'liste ' + s.id + (req.headers.range ? ' ' + req.headers.range : ''));
        return sendBuf(req, res, Buffer.from(playlist(s)), 'application/vnd.apple.mpegurl');
      }
      const m = u.pathname.match(/^\/_phone\/s\/([0-9a-f]{12})\/(index\.m3u8|list|seg(\d+)\.ts)$/);
      if (m) {
        const s = S.get(m[1]); if (!s) { res.writeHead(404); return res.end(); }
        s.last = Date.now();
        { const t0 = Date.now(), rg = req.headers.range || ''; res.on('finish', () => log('telefon', 'istek ' + m[2] + (rg ? ' ' + rg : '') + ' → ' + res.statusCode + ' ' + (Date.now() - t0) + ' ms')); res.on('close', () => { if (!res.writableFinished) log('telefon', 'istek ' + m[2] + ' yarıda kesildi ' + (Date.now() - t0) + ' ms'); }); }
        if (m[2] === "index.m3u8" || m[2] === "list") return sendBuf(req, res, Buffer.from(playlist(s)), 'application/vnd.apple.mpegurl');
        return segment(s, +m[3], res);
      }
      return serve(req, res, true);
    } catch (e) { log('telefon', req.url, e.message); try { res.writeHead(500); res.end(); } catch {} }
  });
  srv.on('upgrade', (req, sock) => {
    const host = req.headers.host || '', origin = req.headers.origin || '';
    if (req.url !== '/_linux/ws' || !cookieOk(req) || origin.replace(/^https?:\/\//, '') !== host) { sock.destroy(); return; }
    wsAccept(req, sock, m => ALLOW.test(m));
  });
  srv.on('error', e => log('telefon', e.message));
  srv.listen(PORT, '0.0.0.0', () => log('telefon: http://' + lanIp() + ':' + PORT + '/?k=…'));

  return {
    port: PORT,
    url: () => 'http://' + lanIp() + ':' + PORT + '/?k=' + pin(),
    // telefonda ana ekrana eklenebilen tam ekran uygulama; çentikli ekranlarda kenarlara taşmasın
    head: '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">' +
      '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Vitrin"><link rel="apple-touch-icon" href="/icon.png"><link rel="manifest" href="/manifest.webmanifest">',
  };
};
