// UI audit runner for the ui-audit skill. Walks every Vantage screen in the
// browser-preview harness at several window sizes and text-zoom levels, saves
// a screenshot of each, and runs in-page layout checks (clipping, overflow,
// overlap, tiny text, small hit targets, unlabeled truncation).
//
// Run (needs the preview bundle — `node scripts/build-preview.mjs` first):
//     npx ow-electron .claude/skills/ui-audit/audit.cjs [outDir]
// Env: AUDIT_SIZES="960x640@1.3,1300x840@1" to override the matrix,
//      AUDIT_VIEWS="overview,maps" to limit screens, AUDIT_SHOTS=0 to skip PNGs,
//      AUDIT_INTERACT=1 to also click through every safe control on every
//      screen (see interactScreen) — slow; use one size, e.g. 1440x760@1.
//      AUDIT_QUERY="pro=pro" opens the preview with that query.
//
// Output: <outDir>/report.json (all findings) + <outDir>/<size>/<state>.png
'use strict';

const { app, BrowserWindow, dialog } = require('electron');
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
const INTERACT = process.env.AUDIT_INTERACT === '1';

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
const NAV_SEL = '.sidebar-nav .nav-item';
const MENU_BTN = `document.querySelector('.sidebar-more').click()`;
async function states(win) {
  const navs = await js(win, `[...document.querySelectorAll('${NAV_SEL}')].map(n => (n.querySelector('.nav-label') ?? n).textContent.trim())`);
  // Settings, Help, Logs and About sit in the menu at the bottom of the sidebar.
  await js(win, `${MENU_BTN}; true`);
  const more = await js(win, `[...document.querySelectorAll('.more-menu-item .acct-menu-name')].map(n => n.textContent.trim())`);
  await closeOverlays(win);
  await js(win, `document.querySelector('.popover-backdrop')?.click(); true`);
  return [
    ...navs.map((name, i) => ({ name: name.toLowerCase(), go: `document.querySelectorAll('${NAV_SEL}')[${i}].click()` })),
    ...more.map((name, i) => ({ name: name.toLowerCase(), go: `${MENU_BTN}; document.querySelectorAll('.more-menu-item')[${i}].click()` })),
  ];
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

/**
 * The interaction pass (user report, Dec 2026: "the UI jumps around, you lose
 * your place"). A static screenshot can't see that, so this clicks every safe
 * control on the screen — buttons, tabs, chips — one at a time, each from a
 * fresh render with the stored prefs put back, and reports:
 *   scroll-jump          the page scrolled by itself (> 40px) after the click
 *   jumped-under-cursor  what you clicked moved away (> 4px) or something else
 *                        now sits under the pointer
 *   new-<kind>           a layout fault (checks.js) that wasn't there before
 *   overlay-stuck        an opened dialog / panel / popover ignored Escape
 *   js-error             a console error during the click
 *   click-lost           the click worked, then a background refresh undid it —
 *                        the "I have to click everything twice" bug
 *   not-checked          a control seen at first that could not be clicked — a gap
 *                        in this run, not a fault in the app
 *   click-swallowed      a refresh landing between press and release replaced
 *                        the pressed control, so the browser drops the click
 * Destructive or outward controls (delete, reset, import, subscription …) are
 * skipped by label. Navigating away is fine and not reported.
 */
const SKIP_LABEL = /delete|remove|forget|skip|reset|cancel|clear|sign|subscri|re-?check|export|import|folder|move|undo|demo|turn (on|off)|log ?out|restart|quit|copy|report|label|add account|save|recount|finish|confirm|notion|update|install|open logs|diagnostic|close|✕|×/i;
const CONTROLS = `[...document.querySelectorAll('.content .view button, .content .view [role=tab]')]
  .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !b.disabled && !b.closest('.section-tabs, .settings-rail, [inert]') && getComputedStyle(b).visibility !== 'hidden'; })`;
const OVERLAY_SEL = '.overlay, .popover-backdrop, .modal-card, .drawer-panel, .palette';

/** The control with this label signature, as interactScreen picks it. */
const findControl = (sig) => `${CONTROLS}.find((b) => (b.className + '|' + b.textContent.trim().replace(/\\s+/g, ' ')).slice(0, 120) === ${JSON.stringify(sig)})`;

/** What the user has set on the screen: every control's label with its on/off state, every field's value. */
const CHOICES = `[...document.querySelectorAll('.content .view :is(button, [role=tab], [role=switch], input, select, textarea)')]
  .map((e) => {
    const on = /\\bis-(on|active|open)\\b/.test(e.className) || ['aria-pressed', 'aria-checked', 'aria-selected', 'aria-expanded'].some((a) => e.getAttribute(a) === 'true');
    const label = (e.tagName === 'BUTTON' ? e.textContent : e.getAttribute('aria-label') ?? '').trim().replace(/\\s+/g, ' ').slice(0, 60);
    const value = e.type === 'checkbox' || e.type === 'radio' ? String(e.checked) : e.tagName === 'BUTTON' ? '' : e.value ?? '';
    return label + (on ? ' [on]' : '') + (value ? ' = ' + value : '');
  })`;

/** What alt-tabbing back into the app does: window focus refetches the data and re-renders the screen. */
const REFRESH = `window.dispatchEvent(new Event('focus'))`;

/** Refresh and wait until the screen was really rebuilt (a new .view) — false if it wasn't within 2 s. */
const refreshed = (win) => js(win, `(async () => {
  const old = document.querySelector('.content .view');
  ${REFRESH};
  for (let i = 0; i < 40 && document.querySelector('.content .view') === old; i++) await new Promise((r) => setTimeout(r, 50));
  return document.querySelector('.content .view') !== old;
})()`);

/** One click must be enough: a refresh right after it, or in the middle of it, may not cost the user the click. */
async function clickSurvives(win, sig, label, add) {
  const chosen = await js(win, CHOICES);
  if (!(await refreshed(win))) {
    add('click-lost', label, 'could not check: the background refresh never re-rendered the screen');
    return false;
  }
  await settle(win);
  const kept = await js(win, CHOICES);
  const at = chosen.findIndex((c, i) => c !== kept[i]);
  const lost = at >= 0 || kept.length !== chosen.length;
  if (lost) add('click-lost', label, `a background refresh turned "${chosen[at] ?? '(nothing)'}" into "${kept[at] ?? '(gone)'}"`);
  const held = await js(win, `(async () => {
    const el = ${findControl(sig)};
    if (!el) return true; // the click relabelled or removed it
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    ${REFRESH};
    await new Promise((r) => setTimeout(r, 400));
    const connected = el.isConnected;
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return connected;
  })()`);
  if (!held) add('click-swallowed', label, 'a background refresh replaced the control while it was pressed');
  return !lost && held;
}

async function interactScreen(win, size, entry, s, errors) {
  const restoreNav = async () => {
    await closeOverlays(win);
    await js(win, `${entry.go}; true`);
    await settle(win);
    if (s.go) { await js(win, `${s.go}; true`); await settle(win); }
  };
  const prefs = await js(win, `JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith('vantagePref.') && k !== 'vantagePref.view'))`);
  const putPrefsBack = `(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('vantagePref.') && k !== 'vantagePref.view') localStorage.removeItem(k); for (const [k, v] of JSON.parse(${JSON.stringify(prefs)})) localStorage.setItem(k, v); return true; })()`;
  const sigs = await js(win, `${CONTROLS}.map((b) => (b.className + '|' + b.textContent.trim().replace(/\\s+/g, ' ')).slice(0, 120))`);
  const unique = [...new Set(sigs)].filter((sig) => !SKIP_LABEL.test(sig.split('|')[1] ?? '')).slice(0, 40);
  const baseline = new Set((await js(win, CHECKS)).map((f) => f.kind + '|' + f.el));
  const out = [];
  const add = (kind, trigger, detail) => out.push({ kind, size: size.key, state: s.name, el: trigger, detail });
  for (const sig of unique) {
    await js(win, putPrefsBack);
    await restoreNav();
    await refreshed(win); // redraw from the prefs just put back
    const label = sig.split('|')[1] || sig.split('|')[0];
    const locate = () => js(win, `(() => {
      const el = ${findControl(sig)};
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      window.__vt = el;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top, left: r.left, cls: el.className,
        scroll: document.querySelector('.content')?.scrollTop ?? 0, title: document.querySelector('.view-title')?.textContent ?? '' };
    })()`);
    let before = await locate();
    if (!before) {
      // An earlier click moved the screen to another of its tabs, and the app
      // remembers that in memory — only a reload brings the control back.
      await js(win, `${putPrefsBack}; location.reload(); true`);
      await wait(300);
      await waitReady(win);
      await restoreNav();
      before = await locate();
    }
    if (!before) { add('not-checked', label, 'the control was gone when its turn came, even after a reload'); continue; }
    errors.length = 0;
    await js(win, `window.__vt.click(); true`);
    await settle(win);
    await wait(250);
    const after = await js(win, `(() => {
      const el = window.__vt, r = el.isConnected ? el.getBoundingClientRect() : null;
      const at = document.elementFromPoint(${before.x}, ${before.y});
      const atCtl = at?.closest('button, [role=tab], a, input, select, label');
      return { connected: el.isConnected, top: r?.top, left: r?.left,
        scroll: document.querySelector('.content')?.scrollTop ?? 0, title: document.querySelector('.view-title')?.textContent ?? '',
        overlay: !!document.querySelector('${OVERLAY_SEL}'),
        atText: atCtl ? atCtl.textContent.trim().replace(/\\s+/g, ' ').slice(0, 60) : null,
        atSame: !!(at && (at === el || el.contains(at) || at.contains(el))),
        // A toggle re-rendered with its other label ("+ another" ⇄ "One") in
        // the same spot is the same control to the user, not a jump.
        atRelabelled: !!(atCtl && atCtl.className === ${JSON.stringify(before.cls)}
          && Math.abs(atCtl.getBoundingClientRect().top - ${before.top}) <= 4
          && Math.abs(atCtl.getBoundingClientRect().left - ${before.left}) <= 4) };
    })()`);
    for (const e of errors) add('js-error', label, e);
    if (after.overlay) {
      const fresh = (await js(win, CHECKS)).filter((f) => !baseline.has(f.kind + '|' + f.el) && !['tiny-text', 'small-target', 'icon-without-label'].includes(f.kind));
      for (const f of fresh) add(`new-${f.kind}`, label, `in what it opened: ${f.el} — ${f.detail}`);
      if (SHOTS && fresh.length) await shot(win, size, `${s.name}--click-${slug(label).slice(0, 40)}`);
      await js(win, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
      await settle(win);
      if (await js(win, `!!document.querySelector('${OVERLAY_SEL}')`)) add('overlay-stuck', label, 'Escape did not close what this opened');
      continue;
    }
    if (after.title !== before.title) continue; // navigated — fine
    const problems = [];
    if (Math.abs(after.scroll - before.scroll) > 40) {
      add('scroll-jump', label, `page scrolled ${Math.round(after.scroll - before.scroll)}px by itself`);
      problems.push(1);
    }
    if (after.connected && (Math.abs(after.top - before.top) > 4 || Math.abs(after.left - before.left) > 4) && Math.abs(after.scroll - before.scroll) <= 40) {
      add('jumped-under-cursor', label, `the control moved ${Math.round(after.left - before.left)}px across, ${Math.round(after.top - before.top)}px down`);
      problems.push(1);
    } else if (!after.connected && !after.atSame && !after.atRelabelled && after.atText && after.atText !== label.slice(0, 60)) {
      add('jumped-under-cursor', label, `after the click "${after.atText}" sits under the pointer instead`);
      problems.push(1);
    }
    const fresh = (await js(win, CHECKS)).filter((f) => !baseline.has(f.kind + '|' + f.el) && !['tiny-text', 'small-target', 'icon-without-label'].includes(f.kind));
    for (const f of fresh) { add(`new-${f.kind}`, label, `${f.el} — ${f.detail}`); problems.push(1); }
    if (!(await clickSurvives(win, sig, label, add))) problems.push(1);
    if (SHOTS && problems.length) await shot(win, size, `${s.name}--click-${slug(label).slice(0, 40)}`);
  }
  await js(win, putPrefsBack);
  await restoreNav();
  return out;
}

async function shot(win, size, name) {
  const dir = path.join(OUT, size.key, 'interact');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
}

async function runSize(win, size) {
  win.setContentSize(size.width, size.height);
  // The app zooms with webContents.setZoomFactor (W7), which shrinks the CSS
  // viewport like the real app; CSS zoom would not.
  win.webContents.setZoomFactor(size.zoom);
  await settle(win);
  // Off-screen, Windows doesn't honour the content size exactly (it handed back
  // 1456×799 for 1440×760): measure the real viewport and correct once.
  // Correct via the outer size — setContentSize re-adds the same error.
  for (let i = 0; i < 4; i++) {
    const [w, h] = await js(win, `[Math.round(innerWidth * ${size.zoom}), Math.round(innerHeight * ${size.zoom})]`);
    if (Math.abs(w - size.width) <= 1 && Math.abs(h - size.height) <= 1) break;
    const [ow, oh] = win.getSize();
    win.setSize(ow - (w - size.width), oh - (h - size.height));
    await settle(win);
  }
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
    if (INTERACT) {
      process.stdout.write(`  clicking through ${s.name}…\n`);
      all.push(...(await interactScreen(win, size, entry, s, win.__errors)));
    }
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
  // Never disturb the user (they may be in a fullscreen game): the window can't
  // take focus, has no taskbar entry and sits far outside every screen.
  // (Electron's offscreen rendering would be cleaner but only paints blank
  // frames in ow-electron 44.) Errors go to the console, never a native box.
  dialog.showErrorBox = (title, body) => console.error(`${title}
${body}`);
  const win = new BrowserWindow({
    x: -30000, y: -30000, width: 1300, height: 840, show: false, useContentSize: true,
    focusable: false, skipTaskbar: true, backgroundColor: '#0b0b0f', webPreferences: { backgroundThrottling: false },
  });
  await win.loadURL(`http://127.0.0.1:${PORT}/preview/preview.html${process.env.AUDIT_QUERY ? `?${process.env.AUDIT_QUERY}` : ''}`);
  await waitReady(win);
  win.__errors = [];
  win.webContents.on('console-message', (e, level, message) => { const lv = e.level ?? level; const msg = e.message ?? message; if (lv === 'error' || lv === 3) win.__errors.push(String(msg).slice(0, 200)); });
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
process.on('uncaughtException', (err) => { console.error('ui audit failed:', err); app.exit(1); });
