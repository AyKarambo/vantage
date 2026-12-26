---
name: ui-audit
description: Audit Vantage's UI before any UI change ships and whenever asked to review UI/UX. Two halves, both mandatory - (1) an automated layout sweep of every screen at every supported window size and text zoom (clipping, cut-off text, overflow, overlap, tiny text, small hit targets, unlabeled icons, and tab strips / titles that jump when switching sibling tabs), and (2) a usability pass against the bar set by Apple's and Google's own apps - intuitive for someone with no prior knowledge - translated to a desktop app. Use for "check the UI", "is anything clipped", "UX review", "test on different screen sizes", and before opening a PR that touches renderer/ or styles/.
---

# UI audit — layout sweep + usability bar

Vantage is a desktop app and stays one. What it borrows from Apple's and Google's
standard apps is the *feel*, not the phone layout: a first-time player opens a screen
and knows within 3 seconds **what it tells them** and **what to click next**, at any
window size the app allows. This skill checks both. A UI change is not done while
either half has open findings it introduced.

## Part 1 — Layout sweep (automated, every time)

1. Build the preview bundle: `node scripts/build-preview.mjs`
2. Run the sweep (ow-electron, never vanilla electron):
   ```
   npx ow-electron .claude/skills/ui-audit/audit.cjs <outDir>
   ```
   It walks every sidebar screen, every header tab of each screen (segmented
   controls in `.view-head`), plus the Log-match card, the command palette and the
   onboarding tour — at this matrix (the real window limits, `dashboardWindow.ts` +
   `core/zoom.ts`):

   | size | why |
   |---|---|
   | 960×640 @100% | minimum window (half a 1080p screen) |
   | 960×640 @130% | minimum window at max text zoom — the hardest case |
   | 1300×840 @100% / @130% | default window |
   | 1366×768 | most common laptop |
   | 1920×1080, 2560×1440 | maximized — check nothing stretches into unreadable line lengths |

   Narrow it while iterating: `AUDIT_SIZES="960x640@1.3" AUDIT_VIEWS="heroes,maps"`.
   **Interaction pass** — add `AUDIT_INTERACT=1` (one size is enough, e.g. `AUDIT_SIZES="1440x760@1"`): it clicks every safe button, chip and tab on each screen one at a time, from a fresh render, and reports what jumped, scrolled, broke, stuck or needed a second click (screenshots in `<size>/interact/`). Static screenshots miss exactly this; run it before shipping anything that changes how a screen reacts. Add `AUDIT_QUERY=pro=pro`, or Review's targets and the other Pro controls aren't on screen to be clicked. It takes minutes for all screens: run one process per screen side by side, each with its own `AUDIT_VIEWS`, `AUDIT_PORT` and output folder.
   **Never disturbs the user** — the audit window cannot take focus, has no taskbar entry and renders far outside every screen (sizes are corrected to the exact viewport), and errors go to the console, never a native dialog. The user may be in a fullscreen game: do not use ad-hoc scripts, `npm start` or the preview pane that open visible windows — use this runner.
   **Checking a flow by hand** — script it for `probe.cjs` (same off-screen window): `npx ow-electron .claude/skills/ui-audit/probe.cjs <steps.cjs> <outDir> [WxH]`, where `steps.cjs` exports `async (p) => …` using `p.js(code)`, `p.shot(name)`, `p.view(view)`, `p.wait(ms)`, `p.settle()`. `PROBE_QUERY=pro=pro` opens the preview with that query (e.g. to reach Pro-only steps).
   Zoom uses `webContents.setZoomFactor` like the app — never CSS `zoom`.
3. Read `<outDir>/report.json`. Each finding has `kind`, `el`, `detail`, `rect`,
   `size`, `state`. Kinds and what to do:

   | kind | meaning | bar |
   |---|---|---|
   | `clipped-x` / `clipped-y` | text cut by its own `overflow:hidden` box | **fix** |
   | `cut-by-ancestor` | text sticks out of a clipping card/panel | **fix** |
   | `off-screen` | text past the window edge, not in a scroller | **fix** |
   | `svg-label-clipped` | chart label outside its SVG | **fix** |
   | `text-overlap` | two visible text boxes overlap | **fix** |
   | `h-scroll` | element scrolls sideways | fix unless it's a deliberate wide table, and then the first column must stay pinned |
   | `truncated-no-tooltip` | ellipsis with no `title`/`aria-label` — full text unreachable | **fix** (add `title`) |
   | `tiny-text` | font < 11px | fix unless it's a chart tick |
   | `small-target` | button/link < 24px | fix; aim for 32px+ (44px for primary actions) |
   | `layout-shift` | switching sibling section tabs (Improve › Focus → Targets …) moves the tab strip, the page title or the content edge | **fix** — a UI that hops under the cursor loses the user's place. Include a wide size (e.g. `1920x1080@1`) so per-screen max-widths show up |
   | `disabled-no-reason` | a greyed-out button with no tooltip and no hint beside it | **fix** — say why (title, or a `.hint` next to it), or keep it clickable and explain on click (Log match Save) |
   | `jumped-under-cursor` | *(interaction pass, `AUDIT_INTERACT=1`)* after a click the control moved, or something else now sits under the pointer | **fix** unless the control removed itself (Dismiss). A toggle re-rendered with its other label in the same spot (+ another target ⇄ One target) is filtered out automatically |
   | `scroll-jump` | *(interaction pass)* the page scrolled > 40px by itself after a click | **fix** unless it's deliberate navigation (a library card scrolling to the form it filled), shorter content clamping the scroll at the page bottom, or a switch that swaps the whole screen for another state (Readiness coach off → the short "coach is off" page) |
   | `new-*` / `overlay-stuck` / `js-error` | *(interaction pass)* a click produced a new layout fault, opened something Escape can't close, or logged an error | **fix** |
   | `click-lost` | *(interaction pass)* the click worked, but the next background refresh (window focus, a save, a new match) undid it — to the user, "I have to click everything twice" | **fix** — a re-render must not rebuild what the user is filling in from scratch: carry the live nodes over (`liveItems` in `views/review.ts`) or keep the choice outside the render |
   | `click-swallowed` | *(interaction pass)* a refresh between mouse-down and mouse-up replaced the pressed control, so the browser drops the click | **fix** — mutate in place, or defer the render until release (`contentPressed` in `app/shell.ts`) |
   | `not-checked` | *(interaction pass)* a control was there at first but gone when its turn came, so nothing was tested | check it by hand with `probe.cjs` |
   | `icon-without-label` | icon-only control with no accessible name | **fix** |

   What the checks deliberately ignore (so the report stays signal): `.sr-only`
   text, content scrolled out of a scroller, text hidden under a modal or sticky bar.
   Example of a real catch: Players' table card (`overflow:hidden`, fixed height)
   cut off its last 7 rows and footer at every size up to 1366×768, and they could
   not be reached by scrolling (`clipped-y` + `cut-by-ancestor`).
4. **Look at the screenshots**, at least every state at 960×640@130% and 1300×840@100%.
   The checks miss things a human sees at once: a card squeezed to one word per line,
   a chart with no room left, a sticky bar covering content, a modal taller than the
   window, nav items that are only reachable by scrolling the sidebar (Settings/About/FAQ
   sit under the "Current session" box at 1300×840). Open the PNGs with Read; compare
   before/after for the screens you touched.
5. Compare against a baseline run from `main` when you changed layout: a finding that
   only exists on your branch is yours to fix.

`checks.js` is also a plain expression — paste it into the browser pane
(`javascript_tool`) to check one state while working interactively.

## Part 2 — Usability bar (judgment, every screen you touch)

The principles, from Apple's HIG and Material, applied to a desktop window: one thing
first · plain language · progressive disclosure · forgive instead of asking ·
instant visible feedback · same thing, same look.

Score each touched screen against these. Any "no" is a finding; write it with the
screen, the problem in the user's words, and a concrete fix.

**Understandable without prior knowledge**
- [ ] The screen title + one line say what question it answers ("Which maps cost me the most?"), not what it contains.
- [ ] No unexplained jargon or abbreviations: `net`, `pts`, `g`, `E/10`, `RTG`, `Δ WR`, `±SR`, `sitting`, `no-read`, `anchor`, `log scale`. Use the plain word, or a dotted-underline term that explains itself on hover/tap.
- [ ] Symbols (◎ ⚡ ▴ ▾ ⓘ) never carry meaning alone — always paired with a word.
- [ ] Numbers have units and a verdict ("50% winrate — about even"), not bare digits.
- [ ] Grammar and plurals are right ("Review 1 game", never "these 1 game").

**One obvious next step**
- [ ] Exactly one primary action per screen/card, visually dominant; secondary actions quieter.
- [ ] The most important insight is the first thing on the screen — details are one tap deeper (progressive disclosure), not all at once.
- [ ] Long forms are split into steps or collapsed sections; defaults are pre-filled; nothing asks for what the app already knows.
- [ ] Destructive actions are undoable (toast with Undo) rather than guarded by confirm dialogs.

**Navigation you never have to think about**
- [ ] The user always knows where they are (active nav, title) and how to go back (Esc / back).
- [ ] At the minimum window the navigation still shows labels or reveals them on hover — never icon-only guessing.
- [ ] Related screens are grouped; rarely used ones (Logs, About) don't compete with daily ones.

**Feels alive and direct**
- [ ] Every tap gets visible feedback within 100 ms (pressed state, selection, toast).
- [ ] Loading shows a skeleton of the final layout, not a blank area or spinner jump.
- [ ] Empty and demo states explain what will appear here and the one action that fills it.
- [ ] Hit targets: 32px+ for anything clickable, 44px for primary actions; rows are clickable as a whole.
- [ ] Tables wider than the window collapse into cards/rows with the 2–3 numbers that matter and expand for the rest.

**Consistent**
- [ ] Same thing, same name, everywhere (Review vs "need your read" vs "graded").
- [ ] Same component for the same job (segmented control for 2–5 options, chips for filters, sheet/modal for editing).

## Reporting

Group findings by screen, worst first: layout faults (Part 1) with the PNG path and
size, then usability findings (Part 2) with a one-line fix. When asked only for
proposals, change no app code — visualise before/after instead (a Design canvas
artifact with the screenshot next to a mockup of the fix).
