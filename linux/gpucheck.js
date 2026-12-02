// Chromium GPU çizimini kaybettiyse (ekran/TV kapanıp açılınca GPU süreci çökebilir, sonra işlemciyle çizer:
// işlemci %100, ısınma, fan sesi) çıkış kodu 1 verir; kiosk.sh bunu görünce tarayıcıyı yeniden açar.
(async () => {
  try {
    const v = await (await fetch('http://127.0.0.1:9222/json/version', { signal: AbortSignal.timeout(3000) })).json();
    const ws = new WebSocket(v.webSocketDebuggerUrl);
    const t = setTimeout(() => process.exit(0), 5000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'SystemInfo.getInfo' }));
    ws.onmessage = e => {
      const d = JSON.parse(e.data); clearTimeout(t);
      const st = d.result && d.result.gpu && d.result.gpu.featureStatus || {};
      process.exit(/software/.test(st.gpu_compositing || '') ? 1 : 0);
    };
    ws.onerror = () => process.exit(0);
  } catch { process.exit(0); }
})();
