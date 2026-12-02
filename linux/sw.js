// Vitrin Linux hizmet çalışanı: Windows'taki exe'nin CORS aracısının karşılığı.
// Sayfanın başka sitelere attığı fetch/XHR istekleri: bilinen yayın sunucularıysa doğrudan aracıya,
// değilse önce doğrudan; CORS yüzünden başarısız olursa aracıya (/_linux/relay) gider.
let hosts = new Set(), stamp = 0;
async function relayHosts() {
  if (Date.now() - stamp < 4000) return hosts;
  stamp = Date.now();
  try { hosts = new Set(await (await fetch('/_linux/relayhosts')).json()); } catch {}
  return hosts;
}
const matches = (set, h) => { for (const x of set) if (h === x || h.endsWith('.' + x)) return true; return false; };
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (u.origin === location.origin || !/^https?:$/.test(u.protocol)) return;
  if (r.destination !== '' || r.method !== 'GET') return;   // yalnızca fetch/XHR okumaları (resimler, video, iframe değil)
  const via = () => fetch('/_linux/relay?u=' + encodeURIComponent(r.url), { headers: r.headers.get('range') ? { range: r.headers.get('range') } : {} });
  e.respondWith((async () => {
    if (matches(await relayHosts(), u.hostname)) return via();
    try { return await fetch(r); } catch { return via(); }
  })());
});
