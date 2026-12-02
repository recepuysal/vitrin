// Injected into every frame of the in-app player window (play mode).
// Finds the main video, starts it, fills the window, picks the best quality and Turkish tracks.
(() => {
  if (window.__vitrinPlayer) return;
  window.__vitrinPlayer = true;
  const top = window === window.top;
  const post = m => { try { window.chrome.webview.postMessage(m); } catch (e) {} };
  const log = m => post('log:' + (top ? '' : '[frame] ') + m);
  const TR = /^(tr|tur|turkish|türkçe)/i;

  function bigVideo() {
    let best = null, area = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect(), a = r.width * r.height;
      if (a > area && (v.readyState > 0 || v.currentSrc || v.src)) { best = v; area = a; }
    }
    return best;
  }

  const PLAY_SEL = ['.vjs-big-play-button', '.jw-display-icon-display', '.jw-icon-display', '.plyr__control--overlaid',
    '.bmpui-ui-hugeplaybacktogglebutton', '.shaka-play-button', '.fp-play', '.mejs__overlay-button', '.ytp-large-play-button',
    '[aria-label*="Play" i]', '[aria-label*="Oynat" i]', '[title*="Play" i]', '[data-testid*="play" i]', '[class*="play-button" i]', '[class*="playButton" i]'];
  const WORDS = /^(▶\s*)?(play|watch( now| free| movie)?|izle|şimdi izle|ücretsiz izle|oynat|start watching|watch for free|play now)$/i;
  let clicks = 0;
  function clickPlay() {
    if (clicks >= 4) return;
    const cands = [];
    for (const s of PLAY_SEL) document.querySelectorAll(s).forEach(e => cands.push(e));
    document.querySelectorAll('button,a,[role=button]').forEach(e => { if (WORDS.test((e.textContent || '').trim())) cands.push(e); });
    const el = cands.find(e => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 20 && getComputedStyle(e).visibility !== 'hidden'; });
    if (el) { clicks++; log('click ' + (el.className || el.textContent || el.tagName).toString().slice(0, 60)); el.click(); }
  }

  function bestQuality(v) {
    try { // hls.js instances commonly kept on window
      for (const k of Object.keys(window)) {
        const o = window[k];
        if (o && o.levels && 'currentLevel' in o && o.levels.length) { o.currentLevel = o.levels.length - 1; o.autoLevelCapping = -1; log('hls max'); }
      }
    } catch (e) {}
    try { if (window.jwplayer) { const p = window.jwplayer(); const q = p.getQualityLevels(); if (q && q.length > 1) { let bi = 0, bh = 0; q.forEach((l, i) => { const h = parseInt(l.label) || l.height || 0; if (h > bh) { bh = h; bi = i; } }); p.setCurrentQuality(bi); log('jw ' + q[bi].label); } } } catch (e) {}
    try { if (window.videojs) for (const p of Object.values(window.videojs.getPlayers())) { const ql = p && p.qualityLevels && p.qualityLevels(); if (ql && ql.length) { let mh = 0; for (let i = 0; i < ql.length; i++) mh = Math.max(mh, ql[i].height || 0); for (let i = 0; i < ql.length; i++) ql[i].enabled = (ql[i].height || 0) === mh; log('vjs ' + mh); } } } catch (e) {}
    try { const sp = v.ui && v.ui.getControls ? v.ui.getControls().getPlayer() : (window.shakaPlayer || null); if (sp && sp.getVariantTracks) { sp.configure({ abr: { enabled: false } }); const t = sp.getVariantTracks().sort((a, b) => (b.height || 0) - (a.height || 0) || (b.bandwidth - a.bandwidth)); const tr = t.find(x => TR.test(x.language || '')) || t[0]; if (tr) sp.selectVariantTrack(tr, true); if (sp.selectTextLanguage) { sp.selectTextLanguage('tr'); sp.setTextTrackVisibility(true); } log('shaka ' + (tr && tr.height)); } } catch (e) {}
  }

  function turkish(v) {
    try { if (v.audioTracks && v.audioTracks.length > 1) { let hit = false; for (const t of v.audioTracks) if (TR.test(t.language || t.label || '')) { t.enabled = true; hit = true; } if (hit) for (const t of v.audioTracks) if (!TR.test(t.language || t.label || '')) t.enabled = false; } } catch (e) {}
    try {
      const tt = [...v.textTracks].filter(t => t.kind === 'subtitles' || t.kind === 'captions');
      const tr = tt.find(t => TR.test(t.language || t.label || ''));
      // Turkish subtitles only when the audio isn't Turkish already
      const audioTr = v.audioTracks && [...v.audioTracks].some(t => t.enabled && TR.test(t.language || t.label || ''));
      if (tr && !audioTr) { tt.forEach(t => t.mode = t === tr ? 'showing' : 'disabled'); log('tr subs'); }
    } catch (e) {}
    // UI menus that list languages: click a "Türkçe/Turkish" item if one is visible
    try { for (const e of document.querySelectorAll('[role=menuitem],[role=menuitemradio],li,button')) { const t = (e.textContent || '').trim(); if (/^(türkçe|turkish)( \(.*\))?$/i.test(t) && e.getBoundingClientRect().width) { e.click(); log('menu tr'); break; } } } catch (e) {}
  }

  const STYLE = 'position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;z-index:2147483647!important;background:#000!important;object-fit:contain!important;transform:none!important;margin:0!important';
  function fill(v) {
    if (v.dataset.vitrin) return;
    v.dataset.vitrin = 1;
    // fixed positioning breaks under transformed ancestors: neutralize them
    for (let p = v.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.transform !== 'none' || cs.filter !== 'none' || cs.contain !== 'none') p.style.setProperty('transform', 'none', 'important'), p.style.setProperty('filter', 'none', 'important'), p.style.setProperty('contain', 'none', 'important');
    }
    v.style.cssText += ';' + STYLE;
    v.controls = true;
    document.documentElement.style.overflow = 'hidden';
  }

  let found = false, tries = 0;
  function tick() {
    tries++;
    const v = bigVideo();
    if (v) {
      if (!found) { found = true; log('video found ' + (v.currentSrc || v.src || '').slice(0, 80)); if (top) post('playing'); else post('frame-video'); }
      if (v.paused && tries < 90) { v.muted = false; const p = v.play(); if (p && p.catch) p.catch(() => { v.muted = true; v.play().catch(() => {}); }); }
      if (v.muted && !v.paused && tries % 4 === 0) v.muted = false;
      fill(v); bestQuality(v); turkish(v);
    } else if (tries > 2 && tries % 3 === 0) clickPlay();
    // an iframe holding the player: make it fill the page
    if (top && !v) {
      let fr = null, fa = 0;
      for (const f of document.querySelectorAll('iframe')) { const r = f.getBoundingClientRect(), a = r.width * r.height; if (a > fa && r.width > 300 && r.height > 160) { fr = f; fa = a; } }
      if (fr && window.__vitrinFrameVideo) { fr.style.cssText += ';' + STYLE; fr.allow = (fr.allow || '') + ';autoplay;fullscreen'; document.documentElement.style.overflow = 'hidden'; }
    }
    if (top && !found && tries === 30) post('novideo');
    if (tries < 120) setTimeout(tick, tries < 20 ? 700 : 1500);
  }
  if (top) window.addEventListener('message', e => { if (e.data === 'vitrin-frame-video') window.__vitrinFrameVideo = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && e.isTrusted) post('close'); }, true);
  const start = () => setTimeout(tick, 600);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  // tell the top page when a frame owns the video
  if (!top) { const iv = setInterval(() => { if (found) { try { window.top.postMessage('vitrin-frame-video', '*'); } catch (e) {} clearInterval(iv); } }, 1000); }
})();
