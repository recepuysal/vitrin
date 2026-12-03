// Vitrin TV (Linux): ses çıkışı ve Bluetooth kulaklık. Sayfa 'audio:...' mesajlarıyla konuşur.
//   audio:list | audio:set:<düğüm adı> | audio:scan | audio:pair:<MAC> | audio:connect:<MAC> | audio:disconnect:<MAC>
//   audio:forget:<MAC> | audio:night:on|off | audio:auto:on|off
// Yanıt: 'audio:' + JSON durum; bildirim: 'audiomsg:' + yazı.
// Kulaklık açılınca ses kendiliğinden ona geçer, kapanınca TV'ye döner (ayar: auto).
const { execFile, spawn } = require('child_process');
const fs = require('fs'), path = require('path');

const run = (cmd, args, ms = 8000) => new Promise(r => execFile(cmd, args, { timeout: ms, encoding: 'utf8' }, (e, out) => r(String(out || ''))));
const strip = s => s.replace(/\x1b\[[0-9;]*m/g, '').replace(/\r/g, '');
const MACRE = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;

module.exports = function audio({ post, osd, log, dataDir }) {
  const CONF = path.join(dataDir, 'audio.json');
  let conf = { auto: true, night: false, tv: '' };
  try { Object.assign(conf, JSON.parse(fs.readFileSync(CONF, 'utf8'))); } catch {}
  const save = () => { try { fs.writeFileSync(CONF, JSON.stringify(conf)); } catch {} };
  let found = [], scanning = false, busy = '';

  // ses çıkışları (PipeWire)
  async function sinks() {
    let d = []; try { d = JSON.parse(await run('pw-dump', [], 10000)); } catch { return { list: [], def: '' }; }
    let def = '';
    for (const o of d) if (o.type === 'PipeWire:Interface:Metadata' && o.props && o.props['metadata.name'] === 'default')
      for (const m of o.metadata || []) if (m.key === 'default.audio.sink') try { def = (typeof m.value === 'string' ? JSON.parse(m.value) : m.value).name; } catch {}
    const list = [];
    for (const o of d) {
      const p = o.info && o.info.props; if (!p || p['media.class'] !== 'Audio/Sink') continue;
      const name = p['node.name'] || '', bt = /^bluez_output\./.test(name);
      const kind = bt ? 'bt' : /hdmi/i.test(name) ? 'tv' : /analog/i.test(name) ? 'jack' : 'other';
      const label = kind === 'tv' ? 'TV hoparlörü' : kind === 'jack' ? 'Kablolu kulaklık (C40 ses girişi)' : (p['node.description'] || p['node.nick'] || name);
      list.push({ id: o.id, name, kind, label, mac: bt ? name.split('.')[1].replace(/_/g, ':').slice(0, 17) : '' });
    }
    // aynı tür birden fazlaysa (örn. HDMI 1-2) sırala: TV, Bluetooth, kablolu
    const ord = { tv: 0, bt: 1, jack: 2, other: 3 }; list.sort((a, b) => ord[a.kind] - ord[b.kind]);
    if (!conf.tv) { const tv = list.find(x => x.kind === 'tv'); if (tv) { conf.tv = tv.name; save(); } }
    return { list, def };
  }
  async function setSink(name, quiet) {
    const { list } = await sinks(); const s = list.find(x => x.name === name); if (!s) return false;
    await run('wpctl', ['set-default', String(s.id)]);
    if (s.kind === 'tv') { conf.tv = s.name; save(); }
    if (!quiet) msg((s.kind === 'bt' || s.kind === 'jack' ? '🎧 ' : '📺 ') + 'Ses: ' + s.label);
    return true;
  }

  // Bluetooth (bluetoothctl)
  async function btDevices() {
    const out = strip(await run('bluetoothctl', ['devices', 'Paired']));
    const macs = [...out.matchAll(/Device ([0-9A-F:]{17})/g)].map(m => m[1]);
    const res = [];
    for (const mac of macs) {
      const inf = strip(await run('bluetoothctl', ['info', mac]));
      const icon = (inf.match(/Icon: (\S+)/) || [])[1] || '';
      if (!/audio|headset|headphone/.test(icon) && !/Audio Sink/.test(inf)) continue;   // kumanda, fare vb. değil
      res.push({ mac, name: (inf.match(/Name: (.+)/) || [])[1] || mac, connected: /Connected: yes/.test(inf) });
    }
    return res;
  }
  // etkileşimli işlemler (eşleştirme ajanı gerektiği için) tek bluetoothctl oturumunda
  function btSession(cmds, waitMs) {
    return new Promise(resolve => {
      const p = spawn('bluetoothctl', [], { stdio: ['pipe', 'pipe', 'ignore'] }); let out = '';
      p.stdout.on('data', d => { out += d; });
      p.on('error', () => resolve(''));
      const w = s => { try { p.stdin.write(s + '\n'); } catch {} };
      let t = 0; for (const [c, ms] of cmds) { setTimeout(() => w(c), t); t += ms; }
      setTimeout(() => { w('quit'); setTimeout(() => { try { p.kill(); } catch {} resolve(strip(out)); }, 800); }, Math.max(t, waitMs || 0));
    });
  }
  async function scan() {
    if (scanning) return; scanning = true; found = []; await state();
    const out = await btSession([['power on', 300], ['scan bredr', 20000], ['scan off', 300], ['devices', 1200]]);
    const paired = new Set((await btDevices()).map(x => x.mac));
    const m = new Map();
    for (const x of out.matchAll(/Device ([0-9A-F:]{17}) ([^\n]+)/g)) {
      const name = x[2].trim();
      if (paired.has(x[1]) || /^(RSSI|TxPower|ManufacturerData|Class|Icon|UUIDs|Connected|Paired|Trusted|Name|Alias)\b/.test(name) || /^([0-9A-F]{2}[-:]){5}/.test(name) || /RSSI|TxPower/.test(name)) continue;
      m.set(x[1], name);
    }
    // yalnızca ses cihazları (kumanda, TV, fare listelenmesin)
    found = [];
    for (const [mac, name] of m) {
      const inf = strip(await run('bluetoothctl', ['info', mac]));
      const icon = (inf.match(/Icon: (\S+)/) || [])[1] || '';
      if (/audio|headset|headphone/.test(icon) || /Audio Sink/.test(inf) || /buds|pods|headphone|kulakl|airdots|earbud|jbl|sony wh|wf-/i.test(name)) found.push({ mac, name });
    }
    scanning = false; await state();
    if (!found.length) msg('Kulaklık bulunamadı. Kutunun kapağını açıp düğmesine basılı tutarak eşleştirme moduna al, tekrar ara.');
  }
  async function pair(mac) {
    busy = mac; await state();
    const out = await btSession([['agent NoInputNoOutput', 300], ['default-agent', 300], ['scan bredr', 4000], ['pair ' + mac, 12000], ['trust ' + mac, 800], ['connect ' + mac, 9000], ['scan off', 300]]);
    busy = '';
    const okp = /Pairing successful|AlreadyExists|Paired: yes/.test(out) || (await btDevices()).some(x => x.mac === mac);
    log('ses', 'eşleştirme ' + mac + ': ' + (okp ? 'tamam' : 'olmadı'));
    found = found.filter(x => x.mac !== mac);
    if (!okp) msg('Eşleştirilemedi. Kulaklık eşleştirme modunda mı (ışık beyaz yanıp sönmeli)? Tekrar dene.');
    await state();
  }
  async function btCmd(c, mac) {
    busy = mac; await state();
    await run('bluetoothctl', [c, mac], 15000);
    busy = ''; if (c === 'remove') msg('Kulaklık unutuldu'); await state();
  }

  // kulaklık açılınca/kapanınca otomatik geçiş
  let lastBt = null;
  async function watch() {
    try {
      const { list, def } = await sinks();
      const bts = list.filter(x => x.kind === 'bt').map(x => x.name);
      if (lastBt) {
        const added = bts.filter(n => !lastBt.includes(n)), removed = lastBt.filter(n => !bts.includes(n));
        if (added.length && conf.auto) { await setSink(added[0], true); const s = list.find(x => x.name === added[0]); msg('🎧 ' + s.label + ' bağlandı, ses kulaklıkta'); }
        if (removed.length) {
          const cur = list.find(x => x.name === def);
          if (!cur || cur.kind !== 'bt') { const tv = list.find(x => x.name === conf.tv) || list.find(x => x.kind === 'tv'); if (tv) await setSink(tv.name, true); msg('📺 Kulaklık ayrıldı, ses TV\'de'); }
        }
        if (added.length || removed.length) await state();
      }
      lastBt = bts;
    } catch (e) { log('ses', 'izleme: ' + e.message); }
  }
  setInterval(watch, 3000); watch();

  // ses düzeyi göstergesi: kumandayla ses açılıp kısılınca ortada çubuk (Xfce'nin köşe bildirimi TV kenarında kesiliyordu)
  let lastVol = null, volBusy = false;
  async function volPoll() {
    if (volBusy) return; volBusy = true;
    try {
      const m = (await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@'], 2000)).match(/Volume:\s*([\d.]+)(.*MUTED)?/);
      if (!m) return;
      const v = { pct: Math.round(+m[1] * 100), muted: !!m[2] }, key = v.pct + (v.muted ? 'm' : '');
      if (lastVol !== null && key !== lastVol) {
        post('audiovol:' + JSON.stringify(v));
        const n = Math.round(Math.min(100, v.pct) / 10);
        try { osd((v.muted ? '🔇 Sessiz' : '🔊 Ses  ' + '█'.repeat(n) + '░'.repeat(10 - n) + '  %' + v.pct), 3000); } catch {}
      }
      lastVol = key;
    } finally { volBusy = false; }
  }
  setInterval(volPoll, 400);

  function msg(t) { post('audiomsg:' + t); try { osd(t); } catch {} }
  async function state() {
    const { list, def } = await sinks(); const bt = await btDevices();
    const s = { outputs: list.map(x => ({ name: x.name, kind: x.kind, label: x.label, mac: x.mac, on: x.name === def })),
      paired: bt.map(x => ({ ...x, sink: (list.find(s => s.mac === x.mac) || {}).name || '' })),
      found, scanning, busy, auto: conf.auto, night: conf.night };
    post('audio:' + JSON.stringify(s)); return s;
  }

  // kumandadaki kulaklık tuşu (Prime Video): kayıtlı kulaklığı bağlar; bağlıysa ayırır, ses TV'ye döner
  async function toggle() {
    const bt = await btDevices(), on = bt.find(x => x.connected);
    if (on) { msg('🎧 ' + on.name + " ayrılıyor, ses TV'ye dönüyor"); await btCmd('disconnect', on.mac); return; }
    if (!bt.length) { msg('Kayıtlı kulaklık yok. Ayarlar › Ses › Bluetooth kulaklık ekle'); return; }
    const hp = bt[0]; msg('🎧 ' + hp.name + ' bağlanıyor… Kulaklık kutusundan çıkmış olmalı');
    await btCmd('connect', hp.mac);
    for (let i = 0; i < 10; i++) {   // ses çıkışı birkaç saniyede oluşur
      const { list, def } = await sinks(), s = list.find(x => x.mac === hp.mac);
      if (s) { if (def !== s.name) await setSink(s.name, true); msg('🎧 ' + hp.name + ' bağlandı, ses kulaklıkta'); return state(); }
      await new Promise(r => setTimeout(r, 800));
    }
    msg('Kulaklık bağlanamadı. Kutusundan çıkarıp tuşa yeniden bas.');
  }

  return {
    toggle,
    night: () => conf.night,
    async handle(m) {
      const [, op, ...rest] = m.split(':'); const arg = rest.join(':');
      if (op === 'list') return state();
      if (op === 'set') { await setSink(arg); return state(); }
      if (op === 'scan') return scan();
      if (['pair', 'connect', 'disconnect', 'forget'].includes(op)) {
        if (!MACRE.test(arg)) return;
        if (op === 'pair') return pair(arg);
        return btCmd(op === 'forget' ? 'remove' : op, arg);
      }
      if (op === 'auto') { conf.auto = arg === 'on'; save(); return state(); }
      if (op === 'night') { conf.night = arg === 'on'; save(); this.onNight && this.onNight(conf.night); msg(conf.night ? '🌙 Gece modu açık: yüksek sesler bastırılır, konuşmalar öne çıkar' : 'Gece modu kapalı'); return state(); }
    },
  };
};
