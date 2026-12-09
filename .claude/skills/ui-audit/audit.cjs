// UI audit runner for the ui-audit skill. Walks every Vantage screen in the
// browser-preview harness at several window sizes and text-zoom levels, saves
// a screenshot of each, and runs in-page layout checks (clipping, overflow,
// overlap, tiny text, small hit targets, unlabeled truncation).
//
// Run (needs the preview bundle — `node scripts/build-preview.mjs` first):
//     npx ow-electron .claude/skills/ui-audit/audit.cjs [outDir]
// Env: AUDIT_SIZES="960x640@1.3,1300x840@1" to override the matrix,
//      AUDIT_VIEWS="overview,maps" to limit screens, AUDIT_SHOTS=0 to skip PNGs.
//
// Output: <outDir>/report.json (all findings) + <outDir>/<size>/<state>.png
'use strict';

const { app, BrowserWindow } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const RENDERER = path.join(ROOT, 'renderer');
const OUT = path.resolve(process.argv.find((a, i) => i > 1 && !a.startsWith('-') && !a.endsWith('.cjs')) ?? path.join(ROOT, 'ui-audit-out'));
const PORT = Number(process.env.AUDIT_PORT ?? 5181);

// min window (dashboardWindow.ts), min at max text zoom (core/zoom.ts),
// default window, default at max zoom, common laptop, full HD, 1440p.
const DEFAULT_SIZES = '960x640@1,960x640@1.3,1300x840@1,1300x840@1.3,1366x768@1,1920x1080@1,2560x1440@1';
const SIZES = (process.env.AUDIT_SIZES ?? DEFAULT_SIZES).split(',').map((s) => {
  const [wh, zoom] = s.split('@');
  const [width, height] = wh.split('x').map(Number);
  return { width, height, zoom: Number(zoom ?? 1), key: `${width}x${height}@${zoom ?? 1}` };
});
const ONLY = process.env.AUDIT_VIEWS?.split(',');
const SHOTS = process.env.AUDIT_SHOTS !== '0';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.map': 'application/json' };

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        let p = decodeURIComponent((req.url ?? '/').split('?')[0]);
        if (p === '/') p = '/preview/preview.html';
        const file = path.join(RENDERER, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
        if (!file.startsWith(RENDERER)) return res.writeHead(403).end();
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
      } catch {
        res.writeHead(404).end();
      }
    });
    server.on('error', reject); // e.g. port taken by an earlier run still alive
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

// The preview frames the app at a fixed 1300x840; make it fill the window so the
// window size IS the app size. Kill animations so nothing is caught mid-fade.
const FILL_CSS = `
  html, body { margin:0 !important; padding:0 !important; overflow:hidden !important; }
  #frame { width:100vw !important; height:100vh !important; border:0 !important; border-radius:0 !important; }
  #app { height:100% !important; }
  *, *::before, *::after { animation-duration:0s !important; animation-delay:0s !important; transition-duration:0s !important; transition-delay:0s !important; }
`;

// In-page checks. Returns findings for the current state. Kept as a string so it
// can be pasted into a browser console / javascript_tool unchanged.
const CHECKS = fs.readFileSync(path.join(__dirname, 'checks.js'), 'utf8');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (win, code) => win.webContents.executeJavaScript(code, true);

async function settle(win) {
  await js(win, 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
  await wait(250);
}

async function closeOverlays(win) {
  for (let i = 0; i < 4; i++) {
    const open = await js(win, `(() => { const s = document.querySelector('.modal-backdrop, [role=dialog], .palette'); if (!s) return false;
      const skip = [...document.querySelectorAll('[role=dialog] button, .modal-card button')].find(b => /^(skip|close|not now|later|cancel|×|✕)$/i.test(b.textContent.trim()));
      if (skip) skip.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
    if (!open) return;
    await settle(win);
  }
}

/** Every state to audit: each nav view, each of its head tabs, plus key overlays. */
const NAV_SEL = '.sidebar-nav .nav-item, .sidebar-foot .nav-foot-item';
async function states(win) {
  const navs = await js(win, `[...document.querySelectorAll('${NAV_SEL}')].map(n => (n.querySelector('.nav-label') ?? n).textContent.trim())`);
  return navs.map((name, i) => ({ name: name.toLowerCase(), go: `document.querySelectorAll('${NAV_SEL}')[${i}].click()` }));
}

/** The screens behind one sidebar entry: each section tab (Improve › Focus …), or the entry itself. */
async function screensOf(win, entry) {
  const tabs = await js(win, `[...document.querySelectorAll('.section-tab')].map(b => b.firstChild.textContent.trim())`);
  return tabs.length
    ? tabs.map((t, i) => ({ name: slug(t), go: `document.querySelectorAll('.section-tab')[${i}].click()` }))
    : [{ name: entry.name, go: null }];
}

/**
 * Where the things that must NOT move between sibling tabs sit: the section tab
 * strip, the page title, and the content column's top edge. Switching Improve ›
 * Focus → Targets → … must leave all of them in place — a strip that slides or
 * a title that hops makes you lose your place (user report, Dec 2026).
 */
const ANCHORS = `(() => {
  const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect();
    return { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.width) }; };
  return { 'tab strip': r('.section-tabs'), 'page title': r('.view-title'), 'content area': r('.view') };
})()`;

/** Every anchor that moved by more than 1px against the first tab's — one 'layout-shift' finding each. */
function shiftFindings(base, now, size, from, to) {
  const out = [];
  for (const [what, a] of Object.entries(base)) {
    const b = now[what];
    if (!a || !b) continue;
    // A title's box width follows its header actions — only its position counts.
    const keys = what === 'page title' ? ['left', 'top'] : ['left', 'top', 'width'];
    const moved = keys.filter((k) => Math.abs(a[k] - b[k]) > 1);
    if (moved.length) {
      out.push({ kind: 'layout-shift', size: size.key, state: to, el: what,
        detail: `moves switching ${from} → ${to}: ${moved.map((k) => `${k} ${a[k]}→${b[k]}px`).join(', ')}` });
    }
  }
  return out;
}

async function auditState(win, size, name) {
  await settle(win);
  // A toast from an earlier state (e.g. a mode switch) would sit on every shot.
  await js(win, `document.querySelectorAll('.toast').forEach(t => t.remove()); true`);
  const findings = await js(win, CHECKS);
  if (SHOTS) {
    const dir = path.join(OUT, size.key);
    fs.mkdirSync(dir, { recursive: true });
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `${name}.png`), img.toPNG());
  }
  return findings.map((f) => ({ ...f, size: size.key, state: name }));
}

async function runSize(win, size) {
  win.setContentSize(size.width, size.height);
  // The app zooms with webContents.setZoomFactor (W7), which shrinks the CSS
  // viewport like the real app; CSS zoom would not.
  win.webContents.setZoomFactor(size.zoom);
  await settle(win);
  const all = [];
  for (const entry of await states(win)) {
   await closeOverlays(win);
   await js(win, `${entry.go}; true`);
   await settle(win);
   let base = null;
   let baseName = '';
   for (const s of await screensOf(win, entry)) {
    if (ONLY && !ONLY.includes(s.name)) continue;
    if (s.go) await js(win, `${s.go}; true`);
    await settle(win);
    // Sibling tabs must keep the strip, title and content edge in place.
    if (s.go) {
      const now = await js(win, ANCHORS);
      if (base) all.push(...shiftFindings(base, now, size, baseName, s.name));
      else { base = now; baseName = s.name; }
    }
    all.push(...(await auditState(win, size, s.name)));
    // Collapsed sections hide half a screen: open every "More details" (Review's
    // card) and audit that state too — the Played chips clipped in there unseen.
    if (await js(win, `!!document.querySelector('.more-details:not(.is-open)')`)) {
      await js(win, `document.querySelectorAll('.more-details:not(.is-open)').forEach(b => b.click()); true`);
      all.push(...(await auditState(win, size, `${s.name}--more-details`)));
    }
    // Head tabs (segmented controls in the view header) are separate screens.
    const tabs = await js(win, `[...document.querySelectorAll('.view-head .segmented-opt')].map(b => b.textContent.trim())`);
    for (let t = 1; t < tabs.length; t++) {
      await js(win, `document.querySelectorAll('.view-head .segmented-opt')[${t}].click(); true`);
      all.push(...(await auditState(win, size, `${s.name}--${slug(tabs[t])}`)));
    }
    // Some head tabs are modes (Matches › Training) — put them back.
    if (tabs.length > 1) await js(win, `document.querySelectorAll('.view-head .segmented-opt')[0].click(); true`);
   }
  }
  // Overlays: Log match, command palette, first match detail.
  const overlays = [
    ['log-match', `[...document.querySelectorAll('button')].find(b => /log match/i.test(b.textContent))?.click()`],
    ['palette', `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`],
    ['onboarding', `localStorage.clear(); location.reload()`],
  ];
  for (const [name, code] of overlays) {
    if (ONLY && !ONLY.includes(name)) continue;
    await closeOverlays(win);
    await js(win, `${code}; true`);
    if (name === 'onboarding') await waitReady(win);
    else await wait(1500); // Log match opens asynchronously
    all.push(...(await auditState(win, size, name)));
    if (await js(win, `!!document.querySelector('.more-details:not(.is-open)')`)) {
      await js(win, `document.querySelectorAll('.more-details:not(.is-open)').forEach(b => b.click()); true`);
      all.push(...(await auditState(win, size, `${name}--more-details`)));
    }
  }
  await closeOverlays(win);
  return all;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function waitReady(win) {
  for (let t = 0; t < 60; t++) {
    try {
      if (await js(win, `!!document.querySelector('.nav-item') && !!document.querySelector('.view')`)) break;
    } catch { /* loading */ }
    await wait(150);
  }
  await win.webContents.insertCSS(FILL_CSS);
  await settle(win);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const win = new BrowserWindow({ width: 1300, height: 840, show: false, useContentSize: true, backgroundColor: '#0b0b0f', webPreferences: { backgroundThrottling: false } });
  await win.loadURL(`http://127.0.0.1:${PORT}/preview/preview.html`);
  await waitReady(win);
  win.showInactive();
  const findings = [];
  for (const size of SIZES) {
    process.stdout.write(`auditing ${size.key}…\n`);
    findings.push(...(await runSize(win, size)));
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(findings, null, 2));
  const byKind = {};
  for (const f of findings) byKind[f.kind] = (byKind[f.kind] ?? 0) + 1;
  console.log(`\n${findings.length} findings → ${path.join(OUT, 'report.json')}`);
  console.table(byKind);
  server.close();
  win.destroy();
  app.quit();
}

app.disableHardwareAcceleration();
app.whenReady().then(main).catch((err) => { console.error('ui audit failed:', err); app.exit(1); });
