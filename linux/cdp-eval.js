// node --experimental-websocket cdp-eval.js "<ifade>" — TV'deki Vitrin sayfasında ifadeyi çalıştırır (127.0.0.1:9222), sonucu yazar.
(async () => {
  const list = await (await fetch('http://127.0.0.1:9222/json')).json();
  const pg = list.find(p => p.type === 'page' && p.url.includes('8790'));
  if (!pg) process.exit(1);
  const ws = new WebSocket(pg.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = e => {
    const m = JSON.parse(e.data); if (m.id !== 1) return;
    const r = m.result || {};
    if (r.exceptionDetails || !r.result) process.exit(2);
    process.stdout.write(JSON.stringify(r.result.value), () => process.exit(0));
  };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: process.argv[2], awaitPromise: true, returnByValue: true } }));
  setTimeout(() => process.exit(3), 10000);
})().catch(() => process.exit(1));
