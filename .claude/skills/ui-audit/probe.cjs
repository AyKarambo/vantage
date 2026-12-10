// Off-screen probe for the ui-audit skill: load the browser preview, run a
// scripted interaction, save screenshots — without ever showing a window or
// taking focus (the user may be in a fullscreen game). Use this instead of
// ad-hoc Electron scripts or `npm start` when checking a flow by hand.
//
// Run (needs the preview bundle — `node scripts/build-preview.mjs` first):
//     npx ow-electron .claude/skills/ui-audit/probe.cjs <steps.cjs> <outDir> [WxH]
//
// <steps.cjs> exports `async (p) => { … }` where p offers:
//   p.js(code)          evaluate in the page (awaits promises), returns the value
//   p.shot(name)        save <outDir>/<name>.png
//   p.wait(ms), p.settle()
//   p.view(view)        jump to a view (the stored `vantagePref.view` value) on a fresh load
// Whatever the steps function returns is printed as JSON.
'use strict';

const { app, BrowserWindow, dialog } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '..', '..', '..', 'renderer');
const args = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.endsWith('probe.cjs'));
const [STEPS, OUT, SIZE = '1440x760'] = args;
const [WIDTH, HEIGHT] = SIZE.split('x').map(Number);
const PORT = Number(process.env.AUDIT_PORT ?? 5182);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const FILL_CSS = `
  html, body { margin:0 !important; padding:0 !important; overflow:hidden !important; }
  #frame { width:100vw !important; height:100vh !important; border:0 !important; border-radius:0 !important; }
  #app { height:100% !important; }
  *, *::before, *::after { animation-duration:0s !important; animation-delay:0s !important; transition-duration:0s !important; transition-delay:0s !important; }
`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  // Never visible, never focusable (see audit.cjs for why not offscreen rendering).
  const win = new BrowserWindow({
    x: -30000, y: -30000, width: WIDTH, height: HEIGHT, show: false, useContentSize: true,
    focusable: false, skipTaskbar: true, backgroundColor: '#0b0b0f', webPreferences: { backgroundThrottling: false },
  });
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const settle = async () => { await js('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'); await wait(250); };
  const load = async () => {
    await win.loadURL(`http://127.0.0.1:${PORT}/preview/preview.html${process.env.PROBE_QUERY ? "?" + process.env.PROBE_QUERY : ""}`);
    for (let t = 0; t < 60 && !(await js(`!!document.querySelector('.nav-item')`).catch(() => false)); t++) await wait(150);
    await win.webContents.insertCSS(FILL_CSS);
    await settle();
  };
  await win.loadURL(`http://127.0.0.1:${PORT}/preview/preview.html${process.env.PROBE_QUERY ? "?" + process.env.PROBE_QUERY : ""}`);
  await js(`localStorage.setItem('vantageOnboarded', '1'); true`);
  await load();
  win.showInactive();
  // Off-screen, Windows misreports the content size: correct via the outer size.
  for (let i = 0; i < 4; i++) {
    const [w, h] = await js('[innerWidth, innerHeight]');
    if (Math.abs(w - WIDTH) <= 1 && Math.abs(h - HEIGHT) <= 1) break;
    const [ow, oh] = win.getSize();
    win.setSize(ow - (w - WIDTH), oh - (h - HEIGHT));
    await settle();
  }
  const p = {
    js, wait, settle,
    shot: async (name) => fs.writeFileSync(path.join(OUT, `${name}.png`), (await win.webContents.capturePage()).toPNG()),
    view: async (view) => { await js(`localStorage.setItem('vantagePref.view', ${JSON.stringify(JSON.stringify(view))}); true`); await load(); },
  };
  const result = await require(path.resolve(STEPS))(p);
  console.log('PROBE', JSON.stringify(result ?? null));
  server.close();
  win.destroy();
  app.exit(0);
}

dialog.showErrorBox = (title, body) => console.error(`${title}\n${body}`);
process.on('uncaughtException', (err) => { console.error('probe failed:', err); app.exit(1); });
app.disableHardwareAcceleration();
app.whenReady().then(main).catch((err) => { console.error('probe failed:', err); app.exit(1); });
