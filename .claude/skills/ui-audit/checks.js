// In-page layout checks for the ui-audit skill. A single expression that
// evaluates to an array of findings for whatever is on screen now. Paste it into
// the browser console / javascript_tool, or let audit.cjs run it per state.
(() => {
  const findings = [];
  const seen = new Set();
  const vw = document.documentElement.clientWidth;

  const name = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50);
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${text ? ` "${text}"` : ''}`;
  };
  const add = (kind, el, detail) => {
    const key = kind + '|' + name(el);
    if (seen.has(key)) return;
    seen.add(key);
    const r = el.getBoundingClientRect();
    findings.push({ kind, el: name(el), detail, rect: [r.x, r.y, r.width, r.height].map(Math.round) });
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return false; // also skips .sr-only (1×1 clip)
    if (!el.checkVisibility()) return false; // inside a closed <details>, which still reports a box
    const cs = style(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };
  const styles = new Map();
  const style = (el) => { let cs = styles.get(el); if (!cs) styles.set(el, (cs = getComputedStyle(el))); return cs; };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const clipsX = (cs) => /hidden|clip/.test(cs.overflowX);
  const clipsY = (cs) => /hidden|clip/.test(cs.overflowY);
  const scrollsX = (cs) => /auto|scroll/.test(cs.overflowX);
  const outside = (r, box) => Math.max(box.left - r.left, r.right - box.right, box.top - r.top, r.bottom - box.bottom);
  /** Nearest ancestor that clips (hidden/clip) or scrolls (auto/scroll). */
  const clipper = (el) => {
    for (let p = el.parentElement; p && p.id !== 'app'; p = p.parentElement) {
      const pcs = style(p);
      if (pcs.overflowX !== 'visible' || pcs.overflowY !== 'visible') {
        return { el: p, rect: p.getBoundingClientRect(), scrolls: /auto|scroll/.test(pcs.overflowX + pcs.overflowY) };
      }
    }
    return null;
  };
  /** Fully on screen: inside the window and inside every clipping/scrolling ancestor. */
  const fullyVisible = (el, r) => {
    if (outside(r, { left: 0, top: 0, right: vw, bottom: document.documentElement.clientHeight }) > 0) return false;
    for (let p = el.parentElement; p && p.id !== 'app'; p = p.parentElement) {
      const pcs = style(p);
      if ((pcs.overflowX !== 'visible' || pcs.overflowY !== 'visible') && outside(r, p.getBoundingClientRect()) > 1) return false;
    }
    return true;
  };

  const els = [...document.querySelectorAll('#app *')].filter(shown);
  for (const el of els) {
    if (el instanceof SVGElement && el.tagName !== 'svg') continue;
    const cs = style(el);

    // 1. Text cut inside a clipping box. Ellipsis without a tooltip = no way to read it.
    if (el.scrollWidth > el.clientWidth + 1 && clipsX(cs) && el.textContent.trim()) {
      if (cs.textOverflow === 'ellipsis') {
        if (!el.title && !el.closest('[title]') && !el.getAttribute('aria-label')) add('truncated-no-tooltip', el, `${el.scrollWidth}px text in ${el.clientWidth}px, no title`);
      } else add('clipped-x', el, `content ${el.scrollWidth}px > box ${el.clientWidth}px, overflow-x ${cs.overflowX}`);
    }
    if (el.scrollHeight > el.clientHeight + 2 && clipsY(cs) && el.textContent.trim() && cs.webkitLineClamp === 'none') {
      add('clipped-y', el, `content ${el.scrollHeight}px > box ${el.clientHeight}px`);
    }
    // 2. Unplanned horizontal scrolling.
    if (scrollsX(cs) && el.scrollWidth > el.clientWidth + 1 && el.tagName !== 'TEXTAREA') {
      add('h-scroll', el, `scrolls sideways: ${el.scrollWidth}px in ${el.clientWidth}px`);
    }
    // 3. Off the right/left edge of the window (and not inside a sideways scroller).
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 1 || r.left < -1) && ownText(el)) {
      let p = el.parentElement, inScroller = false;
      while (p && p.id !== 'app') { if (scrollsX(style(p))) { inScroller = true; break; } p = p.parentElement; }
      if (!inScroller) add('off-screen', el, `spans ${Math.round(r.left)}–${Math.round(r.right)}px of ${vw}px`);
    }
    // 4. Text cut by a clipping ancestor (e.g. a card with overflow:hidden).
    //    Sticking out of a SCROLLER is just "scrolled away", not a fault.
    if (ownText(el) && cs.position !== 'fixed') {
      const c = clipper(el);
      if (c && !c.scrolls) {
        const out = outside(r, c.rect);
        if (out > 2) add('cut-by-ancestor', el, `${Math.round(out)}px outside ${name(c.el).split(' ')[0]}`);
      }
    }
    // 5. Legibility and hit targets.
    if (ownText(el) && parseFloat(cs.fontSize) > 0 && parseFloat(cs.fontSize) < 11) add('tiny-text', el, `${cs.fontSize}`);
    if (el.matches('button, a[href], [role=button], input[type=checkbox], input[type=radio], select') && !el.disabled) {
      if (r.width < 24 || r.height < 24) add('small-target', el, `${Math.round(r.width)}×${Math.round(r.height)}px (min 24, ideal 32+)`);
      if (!el.textContent.trim() && !el.getAttribute('aria-label') && !el.title && el.tagName !== 'SELECT' && el.tagName !== 'INPUT') add('icon-without-label', el, 'no visible text, aria-label or title');
    }
    // A greyed-out button must say why (UX board 10): a tooltip, or a hint
    // right next to it. "Loading…" labels explain themselves.
    if (el.matches('button') && (el.disabled || el.getAttribute('aria-disabled') === 'true') && !el.title && !el.textContent.includes('…')) {
      const box = el.closest('.setting-row, .field, .log-save-wrap') ?? el.parentElement;
      const nearHint = box && [...box.querySelectorAll('.hint, .log-save-note, [aria-live]')].some((n) => n.textContent.trim());
      if (!nearHint) add('disabled-no-reason', el, 'greyed out with no tooltip or hint saying why');
    }
  }

  // 6. Chart labels outside their SVG (SVGs clip by default).
  for (const t of document.querySelectorAll('#app svg text')) {
    if (!shown(t)) continue;
    const svg = t.ownerSVGElement.getBoundingClientRect(), r = t.getBoundingClientRect();
    const out = Math.max(svg.left - r.left, r.right - svg.right, svg.top - r.top, r.bottom - svg.bottom);
    if (out > 2) add('svg-label-clipped', t, `${Math.round(out)}px outside the chart`);
  }

  // 7. Overlapping text (leaf text boxes that are not nested in each other).
  // Only text that is fully on screen: content scrolled under a sticky bar is not "overlapping".
  const leaves = els.filter((el) => ownText(el) && !(el instanceof SVGElement) && fullyVisible(el, el.getBoundingClientRect())).slice(0, 900);
  const rects = leaves.map((el) => el.getBoundingClientRect());
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      const a = rects[i], b = rects[j];
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 3 && h > 3 && !leaves[i].contains(leaves[j]) && !leaves[j].contains(leaves[i])) {
        // Skip pairs hidden under something else (e.g. content behind a modal).
        const hit = document.elementFromPoint(Math.max(a.left, b.left) + w / 2, Math.max(a.top, b.top) + h / 2);
        if (!hit || !(leaves[i].contains(hit) || leaves[j].contains(hit) || hit.contains(leaves[i]) || hit.contains(leaves[j]))) continue;
        add('text-overlap', leaves[i], `overlaps ${name(leaves[j])} by ${Math.round(w)}×${Math.round(h)}px`);
      }
    }
  }
  return findings;
})()
