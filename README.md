# Vantage

A standalone **Overwatch stats coach**. Vantage turns your match history into a
dashboard of priority maps, exact hero stats, mental tracking and flexible
improvement targets — and tells you **where the points are hiding**. Built on
**ow-electron** (Overwolf's Electron); a frameless desktop app (1300×840) that runs
from a single Windows tray icon. Notion export is currently hidden from the UI (see
[Optional: Notion sync](#optional-notion-sync)); back up by pointing the data folder at a
cloud-synced folder or with **Settings → Data → Export backup**.

The visual design follows the **Vantage — Aurora** direction: a near-black canvas,
an aurora-purple accent, Geist / Geist Mono type, and a data model that separates
**⚡ tracked** signals (result · map · hero) from **◎ logged-by-hand** ones (tilt ·
comms · toxicity · leavers · your improvement target).

## Screens

Every screen sits behind a persistent sidebar: the account switcher (a specific tracked
account, or **All accounts** — with nothing pinned the chip says exactly that, and its rank
line names the account the rank belongs to, e.g. `Karambo · Dmg · GM4 · 16%` — ranks are written
short wherever the layout is tight, `B S G P E D M GM C` plus the division, with the full name in
the tooltip),
navigation, and a **Current session** card — a live recap
(W–L, net, winrate, streak, top map) of your current sitting, click-through to its games. A
sitting ends once you've gone longer than a configurable gap since your last game (default 3h;
adjustable in Settings → General → Coaching, named right in the card's own empty state), so a
late-night session spanning past midnight still reads as one, and the card never shows stale
data as "current." Once a sitting closes, Overview picks up with a **last-session debrief**
(S3) — the same real sitting, not a UTC-calendar-day recap that used to split a midnight
session in two or file a west-of-UTC evening under the next day — with W-L/net/winrate plus
whichever of SR change, best map, and targets-hit rate the sitting actually has, a "Review
these N games →" link when any are still ungraded, and a "View games →" link; dismissing it
collapses to a one-line reopen instead of hiding it until tomorrow.

The navigation names six **places** rather than every screen: **Home** (the Overview),
**Live**, **Review**, **Matches**, **Improve** and **Stats**. Improve holds Focus, Targets, Mental and
Readiness; Stats holds Heroes, Maps, Trends and Players — each switched with the tab strip at the
top of the page, and the sidebar entry returns to whichever tab you last had open. **Settings**,
**Help**, **Logs** and **About** sit in a compact row at the very bottom, below the session card,
so nothing ever covers them. Every screen keeps its own `Ctrl+<digit>` and its own row in the
command palette.

Nav items carry a real inline-SVG icon each — a distinct silhouette per screen (K6, e.g. a
crosshair for Focus, a battery for Readiness, a map pin for Maps) — replacing 15 Unicode text
glyphs that used to fall through to an inconsistent system symbol font, nine of them geometric
shapes from a small alphabet and five of those circles differing only by fill. Every nav
button's tooltip names its `Ctrl+<digit>` shortcut too, and the same icon set shows on the
command palette's own Screen rows (below), so a screen is recognizable there at a glance
instead of by label text alone. The sidebar **collapses to a narrow rail** (the `« Collapse`
bar directly under the account chip, or **Ctrl B**), which sticks between launches — useful on a
small screen, or whenever you want the chrome out of the way. Collapsed, each place keeps a small
label under its icon (on a very low window just the icon) and its name and shortcut as a tooltip, the toggle shrinks to just the `»` glyph, and the Review count
shows as a dot. If the navigation ever does run
out of room it scrolls, with the account switcher above and the session card and app row below
staying put. Opening the
account switcher lists every account as an aligned row — ✓ · name · rank — with the active
account's per-role lines beneath it.

- **Home** (the Overview) — greeting and date, then a **Today** card: the computed **coach
  headline** (whichever of rank movement, a role deficit, or session fade reads strongest right now)
  as one full sentence with a single **See why →** button to the screen that explains it. **Log
  match** lives once, in the title bar, on every screen. A "new games to review" prompt counts this
  week's games only, not the lifetime backlog. Three tiles each lead with a verdict: **Winrate**
  ("About even" / "Winning more than you lose" / "Losing more than you win", with W-L-D and the game
  count underneath; the trend and the period-over-period comparison are in its tooltip), **Rank**
  (a winrate-derived guess reads "≈ E3" with "Emerald 3 · estimated from your winrate" and a **Set
  rank** action) and **Streak** ("won your last game", "3 losses in a row — take a break"). **Every
  tile drills down** — Winrate → Trends, Streak → Matches, Rank → Manage-ranks or Settings → Accounts
  (O4) — and a **role strip** under them breaks the blended winrate down per role, "Tank 43% · 56
  games", one click to filter to it (hidden with fewer than 2 roles). The
  flagship
  *winrate × volume* scatter — every map its own dot (coloured by winrate, sized by games,
  never grouped by game mode) with its own collision-free label, hover/Tab highlight and a log
  games axis with numeric ticks — with a top-priority
  callout (each row now a real clickable control with Focus's own **"Track as target"**
  quick-create, O4), an activity heatmap (games/day, click a day to open its matches — the
  window now follows the active filter instead of a fixed 35 days, weekday and month labels
  orient the grid, and the legend explains what the opacity axis means, O5), and a
  mental snapshot. A **"Next up" strip** under the greeting names whatever needs attention right
  now — matches awaiting a result, games to review, a placement run ready to confirm — gone
  entirely with nothing pending (O3). The bottom row also carries **Active targets** (name,
  hit-rate sparkline, a stale tag when one's overdue for rotation) and **Heroes** (top 5 by
  games, click-through to Heroes with that row highlighted) — both previously invisible from
  the landing screen even though the data rides on every payload (O3).
- **Live** — the match you're in right now, updated as it plays: a **Briefing** card first
  (S5) — your own record on the map you're on, captioned with the active role/date scope
  since it follows the hidden filter bar, plus the active targets scoped to the hero or role
  you're currently on (falling back to every active target when none match) — then the
  scoreboard the game is showing (heroes, K/A/D, damage, healing, mitigation, split into your
  team and theirs), and **players you've met** — everyone on this roster you've shared a game
  with before, with your record **`with`** them when they're on your team this match and
  **`vs`** them when they're not, grouped **your team first, then the enemy** (S7) instead of
  interleaved by encounter count, each with the current hero they're on appended ("now on
  Genji") and a second line naming what they **usually** play — "usually Widowmaker (4 of 6)
  · last Ashe" — the most actionable pre-match fact stored history had and never surfaced. A
  player you generally lose against gets a subtle loss-toned flag. The match-detail page's
  own **Player history** card gets the same treatment: a **They play** column, the with/vs
  relation for THIS match, the same team-first sort, and the whole row (not just the name)
  opens their history. The header states a real **mm:ss elapsed** clock instead of
  a coarse "started 12m ago". The kill feed is now labelled **Kill feed** (not the bare
  "Recent") with its own **Hide** link, and a dim hint appears under the tally when it's off
  with a **turn on** link back. Outside the screen: a green dot appears on the nav item while
  a match is running, joined by a small **kills chip** ("3–4", your team – the enemy) once both
  sides' deaths have been reported; the Overview header shows a **"Live · `<map>` ·
  `<hero>` →"** pill the moment a match starts; and the Windows tray's hover tooltip and menu
  gain a **"Live: `<map>` · started `<N>`m ago"** line and a **"This sitting: `<W>`–`<L>`"**
  line, so the match and the sitting are visible without opening the dashboard at all. The
  screen returns to an idle state the moment it ends, or if the game closes — but for the
  next 30 minutes that idle state is a **"Just finished"** card (S2) linking straight to
  where the match landed, instead of the plain "it's in Matches now" copy with nowhere to
  go: result, map, heroes and an **E/A/D** line when hero stats were recorded, **Open
  match →**, and **Grade it on Review →** when it's still ungraded. A match GEP delivered
  with no result at all reads **"The game didn't report a win or loss for this one"** with
  a **Set result on Review →** link instead.
  Above it, **kills, damage, healing and true damage totalled per team** — the side ahead on each line
  (more of each) is the brighter one. **True damage** is a team's damage minus the other team's
  healing (floored at 0): roughly how much of the damage wasn't healed away. All three are read off the game's own scoreboard, so
  a team's kills line is exactly the sum of the **other** team's **D** column below it and
  they remain when the kill feed is off. Rows are ordered the way the game orders them: your
  team first, then tank, both DPS, both supports (the same ordering the stored match detail uses).
  **Players downed, not eliminations**: one death can credit up to five eliminations, so a team's
  elimination total can't be compared — a single solo death against five credited eliminations
  would read 5–1 although each side lost exactly one player. A team's kills are therefore the
  other team's deaths, taken from the scoreboard's own death counter, so a destroyed turret or
  pylon and a revive (a Mercy resurrect, Anran's self-revive) can never be counted: only players
  have one. They still show in the kill feed, as a destroy / a revive. A side that hasn't
  reported deaths yet shows no kills line rather than a 0. (In Stadium the game resets the scoreboard between rounds, so there the
  totals are per round.)
  There is deliberately **no score line**: Overwatch's event feed reports no objective
  score of any kind (its `match_info` updates are map, match id, outcome, and a
  Stadium-only round outcome), so Vantage shows team **kills** and labels them as such (the
  card's tooltip spells this out) rather than inventing a scoreline. The kill feed can
  be switched off in **Settings → General** — off means it isn't sent to the window at all,
  not merely hidden; the scoreboard, the team totals and the with/vs records are unaffected.
  **Whole match / 1 / 2 / 3 …** (a picker on the Scoreboard card that gains a button with every
  round) shows the scoreboard and the team totals for one round on its own: every counter minus
  where it stood when that round started. The newest round follows the game into the next one;
  **Live stats per round** (Settings → App behavior, off by default) opens Live on it. Between
  rounds it keeps the round that just ended; a match joined mid-round has no rounds until the
  next one starts. Finished matches keep their per-round scoreboards (from two rounds up), so
  the match details offer the same picker.
  **Open Live on match start** (Settings → App behavior, off by default) switches to this screen
  as a match begins — inside Vantage only: it never raises the window or takes focus from the
  game, and opening Vantage mid-match doesn't trigger it. **Open Review on match end** (same
  place, also off by default) does the mirror image: once a tracked match is recorded it opens
  that game's **Review** card — or the game's own page when your Role filter hides it from the
  inbox. A match that ended **without a confirmed result** opens Review at its **Needs result**
  card instead. A hand-logged game never triggers it, and nothing happens while Review is
  already open (so it never resets the card you're grading).
- **Matches** — the recent game log, grouped **by day or by sitting** (a "By day / By sitting"
  toggle, S4) — sitting grouping follows the same gap-based boundary as the sidebar's Current
  session card, so a sitting spanning midnight stays one block instead of splitting across two
  day headers. A range past 150 games says so honestly ("Showing the 150 most recent of 412
  games in range") instead of a bare count that used to disagree with the status bar right next
  to it, with a **"Show older games"** button to load the next 150 without losing your place
  (M1). A **filter row** narrows the list right there — result chips (W/L/D), map-type chips,
  and a search box matching map, hero or account — with an honest "N of M loaded games match
  your filter" count and a Clear-filter link; it resets when you leave the screen, and "Show
  older games" carries the active filter into its fetch so a search reaches past what's already
  loaded (M2). Day/sitting headers count draws instead of dropping them and show the block's own
  net SR swing, tinted win/loss, when any row logged one; each row shows a **clock time**
  instead of a relative age (hover for that); and opening a single day states its own tally
  ("6 games on Sat, Sep 12 · 4–2") with **‹ ›** buttons to step to the next day that has games
  (M3). Click any row for a full **match detail page** — its map name, account and every
  hero pill are click-through too (to Maps, a filter, and the hero drawer), the meta line
  states the **absolute date and time** rather than just a relative age, and a strip of
  small W/L/D letters between the Older/Newer buttons shows the current match's own day,
  captioned "Game 3 of 7 · Yesterday · 4–3", each one clickable straight to that match (M4) —
  (scoreboard with role icons and **5v5-ordered rosters** — tank, then damage ×2, then
  support ×2, a **per-team totals row** summing E/A/D/DMG/HEAL/MIT (blank, never zero-filled,
  when a team's rows don't report a stat), the higher team brightened per column — fewest,
  not most, wins the highlight on Deaths, on both the totals row and every individual row
  (M4) — per-hero tabs with stats **per 10 minutes played**, a **Played** time beside the
  wall-clock duration — the fight time those rates divide by, marked *est.* on older captures
  (see *Played time* below), each stat box compared **vs your own usual on that hero** — the
  trailing 30 games on it (5+ needed, else no comparison is shown), colour-coded win/loss same
  as elsewhere, with a one-line summary calling out the two biggest swings by how large they are
  *relative* to your usual rather than by raw size (H8) — competitive progress, a read-only **Grades card** with
  the match's target grades, performance rating and feel/leaver flags (also shown right in
  the header, M4), and player history — each section degrades gracefully to whatever the
  game feed actually reported for that match). **Click any player's name** — on the scoreboard, in the
  match's player-history table, on the Live roster, or from the **Players** screen —
  to open their **shared-match history**: a table of every game you played with or
  against them, showing what they played, what you played, on which account and
  role, and the rank you went in at (recorded at the time where possible,
  otherwise reconstructed and marked as an estimate). The match's own player-history
  card splits your record into *With you* and *Against you* — with/against is only
  known when the game feed reported both teams, so those two columns don't have to
  add up to the games column, and the card says so. Local, GEP-only, never exported. Every
  match is **editable** from here — both hand-logged and auto-tracked matches, down to
  their game facts (result, map, role, heroes) and their manual layer (mental flags,
  leaver-team, SR %, target grades). Correcting a game fact the feed got wrong on an
  auto-tracked match keeps its ⚡ tracked provenance and tags it **edited**. The row's
  **⋯ menu** carries the same actions without opening the row first: **Open match**, an
  ungraded game's own **Grade on Review** straight into its Review card, **Edit match…**,
  and Delete — one click, no "are you sure?". When the feed invents a game
  outright — a phantom match, a custom misread as tracked play — that's what clears it:
  it's gone from history and every stat recomputes without it. The message that follows offers
  **Undo**, which restores the real record (same id, same ⚡ provenance, same grades)
  rather than re-logging a copy; that window closes when the message does, and doesn't
  survive a restart. The detail page's own head carries **Edit match**, **Grade on
  Review** (while ungraded) and **Delete match** the same way.
  The editor mirrors the Log match card — the same shared controls, wording and field
  order: colour-coded **W/L/D** (the `W`/`L`/`D` keys work here too), the **locked map
  combobox** (type to search, recent maps first), the **most-played hero shortlist**
  with search, the **mouse-wheel nudge** on the SR field, the **three-state comms**
  switch (positive / banter / abusive), and a **"Set current rank"** mode — enter the
  rank you ended at and Vantage **back-calculates that match's SR %** (your live anchor
  is left as-is; switching role re-seeds the prefilled rank). Competitive
  progress shows the rank you held **after that specific match**: forward-calculated for
  matches at/after your anchor, and **reconstructed backward** (best-effort) for older
  ones, so a past game no longer just echoes today's rank.
  The editor no longer trails the log card either (L5): the same sticky header (title, a
  read-only map · role label, the `⚡ tracked`/`◎ logged by hand · <when>` badge plus the **edited**
  pill, and a real ✕ close), `Enter`/`Ctrl+Enter` to save (no "save & next" here, so
  `Ctrl+Enter` just saves too rather than doing nothing), and `↑`/`↓` + `H`/`P`/`M` to
  grade whichever target row is focused — all built from the exact same shared pieces the
  log card uses, so the two can't drift apart again. A **Played** `datetime-local` field
  also sits under Role now, for a hand-logged match only (a GEP capture's timestamp is the
  instant the game itself ended and stays locked): correcting it re-sorts the match
  everywhere that reads its timestamp — the Matches list's day grouping, the detail page's
  own day-strip stepper, rank-at-start.
  Each match also stores the **rank you went into it with** — shown on the detail page and
  available as a **Rank at start** field in the Matches list, so a session reads back as the
  climb it was rather than as one number repeated. It is a **snapshot**, written when that
  match's ±% is recorded, so correcting an older game later never rewrites what a newer one
  says you held at the time; matches with no ±% show nothing, since without one the rank did
  not move there.
  A **Customize view** popover lets you set role, heroes, account, SR delta, rank at start, duration,
  final score, performance rating, target grades, leaver/mental flags and **party size** (Solo /
  Duo / *N*-stack — the people you recorded as queued with plus you when set, else the size
  GEP reported, else Solo; hover it to see who. GEP only sends the party size when it changes, usually in
  the lobby, so Vantage carries it into every match until it changes, and a reported 0 counts
  as solo) each to hidden,
  inline (folded into the row's meta line), or its own aligned column — the choice
  persists across sessions. The grades-oriented fields start hidden and render compactly
  when enabled: the 0-100 self-rating as a small tinted stat, **target grades** as a
  Hit / Partial / Missed pill per active target (measured ⚡ targets auto-graded from
  that match's stats, self ◎ targets your stored grade), and flags as Tilt / Toxic /
  Leaver / +Comms / Abusive pills. The meta line only ever joins the fields you've set to inline that
  actually have a value for that row (no `—` placeholders or dangling `·`), and
  disappears entirely when nothing applies.
- **Players** — everyone you've met, searchable by name and sortable by shared games,
  your record with them, your record against them, or when you last saw them. A
  **relation chip row** (Any / Played with / Played against, M6) narrows the list to
  just teammates or just opponents, and the **Last seen** column carries a dim
  "with"/"vs" note for which side they were on last time. A
  **min. games** chip row hides the one-offs. The counts here follow the filter bar
  (role · season · account) and say so; opening a player shows their **complete
  all-time** record, which the filters never touch — the screen explains the
  difference rather than leaving two numbers to disagree. Their page leads with
  **who they are** (M6) — top 3 heroes by game count and a last-10 W/L dot strip —
  then **filter chips** (All / With you / Against you / Side unknown) that narrow
  the record itself, updating the W/L line to match, over a **sortable** shared-match
  table (Map, Mode, Side, Account, When). A **★ Mark as friend** toggle on a player's page
  tags them as a friend (they get a ★ on the list and in the "Queued with" picker; a new
  tracked match whose own team holds exactly the friends that make up the GEP-reported party
  size is filled in automatically — new games only, never older history). Local, GEP-only,
  never exported. Players are matched on the name before the `#`, so two BattleTags
  sharing a name fold into one row, flagged with a ⚠.
- **Maps** — winrate by game mode, then every map ranked best → worst; a **±SR** column/figure
  (a mode card's value line, and the ranking table) beside the net wins wherever you've logged
  one — a 3-loss map that cost −60% is a more urgent fix than one that cost −45%, and the data
  was already there. **Each mode card is clickable** (H4) — filters the ranking below to that
  mode and scrolls to it, staying in sync with the ranking's own **mode chip row**
  (`All`/`Control`/`Escort`/…), and states its own **best · worst map** in one line, plus a
  **close · decisive** round-margin split on Control/Clash/Flashpoint cards, whose score is an
  actual round tally (H9). The old fixed
  3-game floor is now a **min. games** chip row (`1+ · 3+ · 5+`, same pattern as Heroes/Players),
  the subtitle says how many maps that floor is hiding, and the ranking's **Table** view gains a
  **Mode** column. Rows stay one bar each — which maps are getting better or worse lives on
  **Trends › Maps** (*Map form*). Games without a recorded map ('Unknown') never show up as a
  game mode, here or on Trends. A cross-link from anywhere else in the app (the Overview scatter,
  a Focus row, a hero drawer's By-map rows, the palette) always lands on the map it points at now,
  even if it's below the current floor or outside the current mode filter — that filter state is
  never silently changed, just set aside for the one map you just asked to see.
- **Heroes** — opens on **cards**: each hero's winrate, games and a one-sentence verdict
  ("Winning more than you lose — 6 more wins"; "Too few games to tell yet" under 3 games), sorted
  by what helps you most. **Full table** (the switch beside min. games, remembered) is the exact
  per-hero table with the hero name pinned while the stats scroll sideways and a **Columns** menu
  to switch off what you never read (stats **per 10 minutes played**, with games and wins
  credited to each hero by its share of the match time, the way the in-game career profile
  does it — see *Played time* below), with a **W-L** column, a sortable **Net** column
  (losses − wins, so sorting by what's actually costing you games is one click), a **±SR**
  column (net SR change, weighted by the same time-share credit as the rest of the row), a
  sortable **Δ WR** column against the previous comparison window (period-over-period, greyed
  under a 5-game sample floor rather than hidden), a played-**Time** column (the real
  sample-size tell a rounded game count can't carry), a **Trend** column (▴/→/▾ — is this
  hero getting better or worse lately?), and no hidden games-floor or row cap — the min-games
  chips are the only filter, so a 1-game hero still shows and is reachable from the command
  palette. A hint line above the table names the hero costing you the most net losses right
  now alongside its role's overall winrate. A click-through drill-down drawer adds a role
  icon, a **＋ target** action pre-filled to the hero, and a scope line stating which
  filters the numbers follow, per-map winrate (each map opening that map's own games on
  Matches), and recent games that open straight into that match's detail page.
- **Focus** — the "what to work on" hub: your net-losing **roles, heroes and maps** in one
  list ranked by a sample-aware deficit — so a real, well-evidenced weakness outranks a
  same-sized but noisy small sample. The **three costliest** lead as cards, each with a concrete
  next step for its kind (a role: see which heroes and maps drag it down; a hero: warm up and
  watch a replay; a map: run it in a custom game) and a full-size **Track as target**; the rest
  follow as a quiet "Also costing you" list. Every entry carries a trend readout
  (improving/declining, with the point delta in whole points), the net SR swing beside the net wins when
  you've logged one, and — once you track it as a target — the winrate movement since you
  flagged it; a map row also shows its top heroes' own W-L and an "Out of pool" tag if it's
  outside the current competitive rotation. A hero row opens that
  hero's drawer, a role row opens Trends scoped to it, and **Track as target** opens a small
  popover explaining what it creates before pre-filling the builder's hero/role/map scope, not
  just the name — and links back to a target scoped that way directly, not just by matching
  its name.
- **Training mode** — a sitting about drilling a target rather than winning can be switched to
  **Training** (Stats ↔ Training in the sidebar's Current session card, the Matches header, or the
  palette; it needs an active self-rated target). Matches recorded while it is on are marked as
  training. The switch is a **view switch** on Matches: in **Training** it lists only training games,
  by **target execution** — a Hit / Partial / Missed pill per focus target and, in place of the W/L
  badge, a ✓ ◐ ✕ symbol in the win / draw / loss colours (one per target, dots from four), a **Grade
  targets** shortcut while ungraded, and a sitting header reading "Training · targets · 3 hit ·
  1 partial · 2 miss" with a Hit / Partial / Miss split bar — while the result and ±% stay hidden
  until you click "result hidden" (or turn on **Show results in training sittings** in Customize
  view), and the result filter is gone. Switch to **Stats** and every game is back with its
  win/loss (training ones keep a "Training" tag). The optional **Performance** field (Customize
  view) is a Loss → Draw → Win meter, the 0–100 in its tooltip. A row's or
  a whole sitting's ⋯ menu re-marks it as training or stats. Win/loss is still tracked: rank,
  readiness and Trends are unchanged. The sidebar's Current session card follows suit in a training sitting, showing how many games hit your
  targets ("2/4 targets hit"), the execution % and what's left to grade instead of the W–L.
  Training also turns practice focus on for Mental and Review.
  Stats mode (the default) looks exactly as before; an opt-in Coaching setting switches back to
  Stats when a new sitting starts.
- **Mental** — in **practice focus** (Settings › Coaching: Auto, Always on or Off), it leads with
  **target execution** and a **"What shapes your performance"** table (sleep, energy, mood and food from
  your check-ins, breaks and game number in a sitting); with it off, the stats view leads with calm/tilt state and a **"What it costs you"** card (the tilt tax generalized:
  winrate deltas for tilt, comms tone, toxic teammates, a my-team/enemy **leaver swing**,
  and the performance drop when tilted — each sample-gated), a **tilt-rate line chart**
  (rolling average included, same chart Trends uses for winrate) with an improving/worsening
  read that states the actual move ("22% → 15%") — its "shorter sessions, earlier breaks"
  advice needs 3 actual flagged games before it speaks, not just enough sample days, falling
  back to an honest "Early read" line below that (F6) — **tilt by game # in a sitting** (the
  "stop after game N" read, its bars dimmed under 5 games instead of drawing full-strength off
  one game, F6) plus **when-you-tilt triggers** — by time of day, right after a loss vs
  a win, and by map — flag counts with leavers split by team, and a **break-reminder setting**
  (on/off + loss threshold) that fires a tray notification after N consecutive losses.
- **Trends** — split into four tabs (remembered between visits): **Progress** (rank, winrate
  over time, by season), **Maps** (by game mode, close games, and **Map form** — every map with
  6+ games, its recent half vs its earlier half, listed as *getting better* / *getting worse*;
  click one to open it on Maps), **Lineup** (role, account, solo vs grouped) and **Patterns**
  (time of day, game # in session, game length). **Rank over time** leads Progress: one line per tracked (account, role)
  you have a rank anchor for, plotted by real date so a stretch with no known rank (an open
  placement run, a pre-reset match) shows as a real gap rather than a guessed interpolation; a
  hollow point marks a reconstructed (rather than recorded or replayed) rank, and a small diamond
  marks a cheater-compensation refund. Then winrate over
  time — a **momentum strip** states the trailing window vs. the one before it in numbers
  (winrate · games each side, signed point change), and the bold line is a real calendar-true,
  game-weighted rolling average (not just the last 7 *points* averaged unweighted — a schedule
  of a few evenings a week no longer stretches "7-day" across two and a half calendar weeks,
  and a 1-game day no longer swings it as much as a 12-game one); in daily mode, click a point
  or its table row to open that day's matches, and a **best day / worst day** pair beneath the
  chart does the same. Ticks and table rows show real calendar dates now, not a bare ISO week
  key with no year, thin markers label every season (and ladder reset) the chart crosses, and
  a dense chart's hit targets no longer overlap and steal the hover from the wrong point. A
  **By season** card answers "how did each season go" in one place — click a season to jump
  straight to it. Then splits by role/account (a thin-sample row sorts after the well-sampled
  ones and renders dimmed instead of ranking a 2-game 100% row above a 40-game 55% one, and
  every bar carries a reference tick at your own overall winrate, F6), **when you win** — a **weekday × time-of-day
  grid** (O5, 7 rows × 4 columns, colour = winrate, opacity = games, same encoding the
  Overview Activity heatmap uses) with a best-window callout that can now name a specific
  "Friday evening" instead of just a day-part — and the **session fatigue curve** (winrate by game number
  within a sitting, with a "you fade from game N" read when the sample supports it), and
  **your self-rating over time** (the 0–100 performance slider with the same real rolling
  average plus the avg-rating-on-wins vs -losses split — does your self-read track
  results, or your play? — gated on 8 rated games each side before it says so, a plain
  "N-point gap, needs 8 per side" below that instead (F6) — also click-through to that day's
  matches). Per-hero and per-map
  average self-ratings also appear as **Rating** columns on the Heroes and Maps tables. Two more
  splits answer questions the data already had but nothing showed (H9): **Close games** (win rate on a one-round margin vs a
  two-or-more-round blowout, Control/Clash/Flashpoint only — a clutch/mental read distinct from
  fundamentals), and **Game length** (Short/Typical/Long, tercile boundaries computed per mode
  so a Push-heavy sample doesn't read every Escort game as "long" for no reason but the format).
- **Readiness** — a **training-load & recovery** read borrowed from the sports-science idea
  of *supercompensation*, detecting **over- and undertraining**. One **score-first composite**
  (0–100, the band derives from it — score and verdict can't disagree) built from three
  families: **behavioral load** (volume vs *your own* norm — habit is not risk; a session only
  counts as long when it runs longer than 90% of *your own* sessions from the last 30 days, never
  under 2.5 h, and its cost ramps in rather than cliffing; the rest bonus from days off is used
  up over your first games of the day, not by the first one), **objective
  performance vs your own baselines** (winrate and elims/deaths/damage/healing per 10 minutes
  **played** — fight time, not the wall clock — per hero *and per account*, so an alt's lobbies
  never skew your main; the account you've played most lately is your **main** and carries the
  verdict, and games on another account count in full as long as they were played close to your
  main's usual rank — a second account near your own level isn't smurfing. Only a real rank gap
  costs anything, tapering down to **×0.15** for one that's clearly lower; the older flat **×0.35**
  now only applies as a fallback when a rank can't be compared at all. Credit is weighed the same
  as blame — a great or an awful week on a mismatched alt says less either way. Your **form** is
  a running average of how each game compares with your own baseline, so one game can never move
  it: a sustained slump costs points while it lasts and stops costing them as soon as your games
  are back at your usual, and a good stretch earns a small bonus. A game where you swapped heroes
  counts for the hero you mostly played (60%+ of the time), on that hero's own stats and minutes.
  A winrate dip only counts when it is 10+ points *and* beyond what luck explains (it fades in
  from 1.5 to 2.5 standard errors, so one game near the line never switches it on or off), and with live stats it only costs points to the extent your own form is down too —
  matchmaking pulls every winrate toward 50%, so losses while your stats hold are a note, not a
  penalty — except during heavy, uninterrupted play, where losing while grinding counts in full), and
  down-weighted **self-report** (tilt + your performance rating, hard-capped so a feeling
  never outweighs the evidence). Working on your **improvement targets** softens a results dip
  (deliberate practice makes you temporarily worse — that's normal) unless your tilt is clearly
  elevated; heroes you're still learning — fewer than 12 games **across all your accounts**,
  since hero experience is yours, not the account's — are exempt entirely. The screen leads with **one read**: a score ring,
  the band, the headline and the rest recommendation, with a **Rough estimate** note naming the one
  step that would firm it up while confidence isn't high. A **Why 79?** button opens a side panel
  with the evidence — a **"what moves the score"** subscore breakdown — the live equation ("75 − 4 + 0 − 3 = 68"),
  diverging bars centred at 0, and each family's real (asymmetric) weight range — the top reasons
  (a signal's colour reads off the actual verdict, not its severity alone, so a genuinely-fired but
  score-offset load streak reads amber under a green band, not the same red a real "loaded" verdict
  gets, and "Steady"/"Fresh" headlines say so explicitly when a load signal still fired), a rest
  recommendation, and the trend (faint per-day game columns, a hollow dot for a day you didn't play,
  and dashed lines at the actual fresh/loaded cuts instead of a plain 0/50/100 grid) — every card
  deep-links its own wiki article via a **"?"**. The verdict is **regime-aware**: a ⚡ stats / ⚡◎ hybrid / ◎
  manual badge shows how much of the read rests on live match stats vs your own logs, blending
  continuously as coverage rises or falls (a patch-day GEP outage eases it toward manual and back —
  missing stats are never counted against you). On manual logs alone (today's norm, pending Overwolf
  approval) results-vs-your-own-baseline are promoted and a norm-free absolute training-load read
  (consecutive days, daily volume, marathon sessions) fills in for unmeasurable outcomes, with
  confidence capped at medium; **load alone still never reads red in any regime**. **Confidence**
  reads *high* only when four checks on your recent games all pass: you played on 12 of the last
  21 days, at least half of your last week's games have comparable live stats, there are enough
  decided games on one account to compare your winrate (20 this week, 30 before), and at least 70%
  of the week's read comes from your main account (rank-weighted, so an alt at your main's level
  doesn't count as mixed). Total history size never counts, and the Why panel lists every check,
  met or not. A simultaneous
  drop in output *and* deaths reads as playing scared, not as improvement (deaths only earn credit
  while output holds). A week-plus layoff reads as **Rusty** (ramp-back-up nudge,
  not an alarm); a thin weekly rhythm gets a consistency nudge **only on proven rank stagnation**
  (~2 weeks of logged SR changes with no account climbing) — the coach never encourages volume
  for its own sake, and matches inside an open **placement run** count as no evidence either way,
  since the game shows no rank at all while you're placing. Below the 15-games/14-days gate, the
  screen shows real progress toward it ("3 of 15 games · 2 of 14 days") instead of a Training load
  card full of zeroed placeholder stats that used to read as a measurement. Deliberately
  conservative and framed as an evidence-informed **wellness nudge, not a diagnosis**. The screen itself stays
  data-first; all the explanation — a progressive-disclosure **help wiki** (plain → how it works
  → the real formulas), a personalized *"your readiness right now"* score walkthrough, and a
  curated library of player scenarios — lives behind a **Help** button
  (replacing the old single "How is this calculated?" modal), including its limits (e.g. a balance
  patch looks like a decline too). Optional opt-in tray reminder at launch; extends
  (doesn't replace) the Mental break reminder. It's the one screen that ignores the filter bar
  and account switcher entirely — readiness is about the person, not a slice of their history.
- **Review** — leads with **this week's** games ("1 new game to review"); anything older than
  7 days waits behind a single "N games from more than a week ago — Show them" row instead of
  making the inbox look endless (nothing is skipped or deleted). The keyboard keys sit on the
  buttons themselves (Hit **H**, Partial **P**, Missed **M**, Save & next **S**, Skip **N**).
  An open game asks **one question at a time** — by default your targets, then skill rating. The
  Targets step only exists while you have something to grade, so with no active targets it is
  skill rating alone. **Customize steps** on the card (or **Settings › Quick Log › Steps in
  Review**) turns any question into its own step or tucks it behind **More details**; it applies
  at once, keeps the step you're on and everything already typed. Grade your active **self-rated** (◎) targets (Hit / Partial / Missed), flag
  how each tracked game felt, rate your own **performance** on a 0-100 slider, and
  record who you **queued with** (Solo, your own-team teammates from that match's roster with
  friends starred, or any name typed in); **measured
  (⚡) targets are auto-graded from that match's stats and shown read-only**. In practice focus,
  you first pick **what you worked on that game** (chips per target, plus a break mark) — only the
  chosen targets are graded, so an unchosen one is never a miss — and a **sitting recap** sums up a
  session once every game in it is reviewed. An
  always-visible inbox of ungraded games, independent of the global filters, **grouped by day**
  ("Yesterday · 2 games · 1-1") — today's games stay open by default, older days collapse to a
  one-line header you expand when you're ready for them, and each header carries its own
  **Skip day**. Rows and cards name the **account** the game was played on, and the
  skill-rating section says which track its ±% moves — useful the moment you're tracking more
  than one account. The subtitle turns into a live "**7 of 12 graded this session**" counter the
  moment you start working through a backlog. Each collapsed row carries **inline quick-grade
  chips** for its self-rated targets plus a Tilt toggle — grade them right there and the game
  saves and clears itself, no need to open the full card unless you also want SR/performance/
  comms. **Skip** on an open card collapses it and jumps straight to the next pending game
  (opening its day if it's still collapsed), so a backlog is a straight line instead of
  scroll-and-hunt; keyboard shortcuts cover the whole loop (`H`/`P`/`M` grade, `S` save, `N`
  skip, `T`/`X` toggle Tilt/Toxic mates). A game that never should have been tracked can be
  **deleted** straight from its grading card instead of graded — distinct from the "Not a real
  match" dismiss above it, which drops a *held* match that never entered history. A deep
  backlog doesn't have to be graded one card at a time: **Skip older games** bulk-clears
  everything past an age cutoff (1 day / 7 days / all of it) with a live preview of how many
  that will affect, and a 12-second **Undo**. The sidebar's Review count is scoped to the last
  7 days — not the lifetime backlog, which would only ever grow — with the full total in its
  tooltip. An expanded card's own **Open match ›** link goes straight to that game's full
  detail page (round score and duration ride along on the meta line when GEP recorded them),
  and Matches/the detail page both link back — an ungraded row's **⋯ menu**, or the detail
  head itself, offers **Grade on Review**, so grading a game you happened to open first
  doesn't mean re-finding it in the inbox. A measured target with nothing to show on a
  given match folds into one muted line instead of a dead row each, and the active-targets
  strip badges a measured target **auto**, a self-rated one **manual**, matching how the
  cards below already read.
- **Targets** — with a live set already in place, the page opens on your **Active focus** and
  **Your targets** — "does it move your winrate?" — first, not a pre-filled form: the builder
  collapses behind a **"＋ New target"** button and starts on a genuinely blank name field when
  you do open it (build a target self-rated ◎, or measured ⚡ which **auto-grades from your
  stats per 10 minutes played** — no manual read). The **Target library** card offers curated
  starting points grouped by **Mechanics · Macro · Strategy · Training**, filterable by a
  **All / Tank / DPS / Support / Measured only** chip row; each entry shows a one-line coaching
  blurb and role tag, and you either **Customize** it (loads into the builder to review first)
  or hit its one-click **Add** to save it exactly as written — with a toast offering **Edit** —
  and an entry you already have marks itself **"✓ in your targets"**. A measured entry's fixed
  threshold is personalized before either path saves it, when you have the data for it — the
  library ships one number for everyone, equally wrong for a GM Genji and a Bronze Reaper; Add's
  toast says "— adjusted to your last 30 games" when it found one. The builder's own Measured
  pane shows the same idea live: a **"Your usual: …"** line under the rule (your median for that
  stat over your last 30 games, honoring the current scope) with **Use median** / **Use +10%** /
  **Use my average** buttons that write it straight into the threshold, updating as you change
  the stat or scope. A measured stat within a **configurable partial-credit margin** of its
  threshold (default 20%, in Settings → General → Coaching) scores **Partial** rather than
  Missed. Any target — self-rated or measured — can be
  **scoped to a role, one or more heroes, and/or one or more maps** (collapsed behind a
  one-line "Applies to: …" summary until you hit **Change**, since the full picker otherwise
  pushes Save off-screen), so it only applies to games it's actually relevant to: a scoped-out
  match skips a measured target's auto-grade and hides a self-rated target from Review entirely,
  for both auto-tracked and hand-logged games alike — a map scope gates the WHOLE match, since
  map isn't a per-hero property the way role/hero can vary within a swap. A scoped target now
  carries a compact **scope badge** (role icon + "Tank" / "Zarya, D.Va" / "Support · Ana ·
  Ilios") on its Targets row, its detail page, and its grade row on Review, and an out-of-scope
  self target on a Review card leaves behind a muted "1 target skipped — scoped to …" line
  instead of just silently not showing up. Each target
  carries a small **goal-flag** icon for at-a-glance identification. Measured thresholds take
  **scroll-to-adjust** (per-stat steps, hold Shift for bigger jumps). The **Targets list** shows
  each target in plain language — name, grading mode, hit-rate, one status sentence, and a
  signed **lift chip** (e.g. "+18 pts when hit", green/red/muted, once both sides of the split
  have real games) — with an **Active** toggle; click any row to open its **detail page** (back
  button, Escape), which carries the full breakdown: the rule, win-when-hit/when-missed **with
  each side's own sample size** — "62% · 12 games", or an honest "— · no games yet" instead of a
  bar drawn from nothing — a **"Recent attempts"** list of the last 10 games this target actually
  attempted (date · map · result · grade · the measured value when it has one), each one opening
  that match, the **Focus Trend** panel (before/after winrate, rolling chart with table toggle —
  a demo target and an archived one now each get their own honest "why there's nothing here"
  line instead of sharing one that was only ever true for a fresh live target), and actions
  (**Edit** pre-fills the builder, **Archive**, **Delete**). The status sentence itself is driven
  by the actual lift once there's enough evidence on both sides (≥8 decided games each) — "Worth
  keeping — +18 pts when you hit it (21 games)" or an honest "No effect yet"; hitting something
  on autopilot (a high hit-rate over 20+ games) instead reads "Habit is set — rotate it out".
  Rotate your focus with the **Active focus** panel (quick add/remove + an undoable **"start a
  fresh focus"**, toast with **Undo**); active targets that go stale (past a configurable
  days/matches threshold) get a rotate nudge. The **Focus** screen can create a practice target
  for a losing map, hero or role in one click (**Track as target** — a small popover explains
  what it creates before you confirm) — the builder opens with the matching hero/role/map scope
  already selected, not just a prefilled name, and Focus links its progress display back to that
  target by scope, not by guessing from its name.
- **Log match** — the quick-capture card that opens after a game, built to be **keyboard-fast**:
  `W`/`L`/`D` picks the result and jumps straight to the map; type a few letters and `Tab` takes
  the top match and moves on. Each button group (role, heroes, flags, grades…) is a single Tab
  stop with `←`/`→` inside it, and `Enter` in the hero search picks the top hero. The card only
  closes on purpose (#340): a click beside it does nothing, and ✕ / Cancel / `Esc` ask
  "Discard this match?" once you've entered anything. The **map is a locked combobox** — type to search (recent picks
  listed first), but the field can only ever hold a real map name; a rotated-out map is still
  reachable by typing its name (shown muted, deprioritized), just not offered by default. The
  search is **fuzzy, not prefix-only** (L4) — a typo, a missing apostrophe or a missing accent
  ("kings row", "esperanca") still finds the real map; a typed value that can't resolve to
  exactly one map keeps what you typed (instead of silently reverting to blank) and says why
  right away. `Enter`
  saves, and `Ctrl+Enter` is **Save & log another** (which carries your heroes over — it's the same
  sitting — and, when this game was itself backfilled, its own Played instant too, L5, so a missed
  SESSION doesn't mean re-clicking the same offset chip, measured from an ever-later "now", on every
  single form). The header and the Save row **stay on screen** (L2 — sticky top/bottom within the
  card) on a card taller than the window, instead of scrolling the Save button out of view. The
  compact **account** select lives in the header (rarely changed mid-session); pick the **queue**
  (5v5 RQ / 6v6 RQ / Open Queue) and, for a role queue, your **role** (Tank / Damage / Support — each
  6v6 role is ranked on its own); the **hero picker defaults to your most-played
  heroes** for that role and account (chip grid, same tap-to-toggle as before) — a fresh account,
  or a role you've never queued, no longer opens to an empty grid (L4): a shortlist too short gets
  padded out with the rest of the eligible heroes, alphabetically — **search** reaches
  any hero outside the shortlist, and how many heroes it suggests is configurable in **Settings ›
  Quick Log** (default 6). The optional fields — skill rating, targets, how it felt, how you played,
  queued with — follow an **Always show** setting: those stay in view, the
  rest wait behind a **More details** button that names what's inside. Choose them in words at the
  end of More details ("Show without opening More details": one chip per field) or in **Settings ›
  Quick Log** (default: skill rating and targets) — a change applies the next time the card opens,
  so nothing moves while you're filling it in. (Review has its own list, below.) Every logged
  match is competitive, so there's no mode picker. Forgot to
  log during the session? The **Played** chips backfill a game — Just now / 30m / 1h / 2h, or
  **Other…** for a `datetime-local` picker (max now) that reaches a session logged the next morning
  or a game from further back than the four presets honestly can (L5) — so session analytics stay
  honest; the header badge names the date too once the chosen instant isn't today. The **skill-rating**
  field **presets from the result** (+25 on a win, −25 on a loss) and takes a **mouse-wheel nudge**
  (±1, **Shift for ±5**) — or flip it to **"Set current rank"** to enter your rank directly (**prefilled from the rank
  already tracked** for that account+role, if any — also wheel-adjustable) and let Vantage work out
  the change (handy when you forgot to track a few). A **negative %** there (or in Settings ›
  Accounts) means you're **in rank protection**. Flag the **leaver** by team (my team / enemy), set
  the **comms** tone on a colour switch (**positive / banter / abusive** — the same switch now backs
  Review and the match editor), rate your own **performance** on a 0-100 slider (colored on the same
  red→green scale as winrate elsewhere; also editable later from Review or a match's detail page), and
  grade active improvement targets inline — `↑`/`↓` moves the focus outline across them and `H`/`P`/`M`
  grades whichever one is focused (L5, the same keyboard model Review itself uses, now shared with
  the match editor too). A **Queued with** field takes Solo or typed names (friends
  suggested), since a hand-logged match has no roster. Saving shows a toast naming what was
  actually stored —
  "Match logged — Loss · Oasis · Climb Damage · −25%" — with an **Undo** (omitted when the save also
  anchored a first rank or wrote a placement prediction, since undo only unwinds the match record
  itself); no OS notification fires for a hand-logged match, since you're already looking at the toast
  that just said more than it ever did.
  Vantage then **calculates your live rank** from that anchor plus each logged %, including Overwatch
  **rank protection** (a loss that would drop below 0% holds the division and keeps the true negative
  carry — matching the game's own negative display — until a win or draw pays it back above 0%; only
  a further loss demotes).
- **Notion sync** — connect a Notion integration token, pick (or auto-create) the
  target database, **push** your tracked games to it and **import** them back — an
  on-demand pull that reads the Gametracker rows into local history for restoring or
  migrating a season. The round-trip preserves each match's **time** (via a `Played At`
  column, so restored history lands on the right days), its **skill-rating change** (via
  an `SR Delta` column) and **round score**, and its **auto/manual provenance**; a
  just-imported season won't re-duplicate itself on the next Sync, and if the date
  filter would hide it all the Overview offers a one-click "view all time". Sync is
  **update-in-place**, not create-only: re-syncing a match you've since reviewed (target
  grades, comms) fills in its `Improvement Target`/`Comms` cells on the existing row, and
  clearing a flag or grade locally clears the matching cell on the next sync — no
  duplicate rows. Multi-target reviews export as one aggregate grade (all hit → `hit`,
  all missed → `missed`, any mix → `partially`). If you delete a row in Notion, the next
  sync recreates it and the sync result calls it out (`N recreated`). Importing a row you
  graded in Notion (`Improvement Target`) now **merges into the existing local match**
  instead of leaving it stuck in the pending queue — as hidden bookkeeping, so it never
  shows up as an extra target on the Targets or Review screens; a local review or mental
  record you already entered always wins over what's in Notion. Sync and import are
  **duplicate-proof by construction**: importing a hand-added row (one with an empty
  `Match ID` cell) **writes the generated match id back onto the row**, so the row itself
  carries the link from then on; and before ever creating a row, Sync **scans the
  database for an existing match** (by `Match ID` cell, or — for hand-added rows — by the
  id derived from the page itself) and updates it in place instead of re-creating it,
  even after a reinstall or on a new machine. If duplicates already crept in, the import
  summary reports them and a **"Clean up duplicate rows"** action (explicit, behind a
  confirm) keeps one row per match and moves the redundant copies to Notion's trash
  (restorable for ~30 days) — nothing in Notion is ever archived without that click.
  The schema also **stays in step with the app**: on connect, Vantage detects the
  columns it owns and expects but that your database is missing (e.g. an `SR Delta`
  or `Comms` column a later version added) and **creates them in place** — additively,
  so your own columns and data are never touched — then writes them on the very next
  sync. A column that used to hard-stop the sync ("Database is missing …") now
  self-heals instead; the status card notes what it added. A column present with the
  wrong type, or under a near-miss name, is **never overwritten** — it's surfaced for
  you to fix. If the integration token can't edit the schema, the sync still runs for
  the columns that already exist, and the reason is shown.
  Opening the Notion screen also shows a **per-column status** for the five optional
  subjective columns (Comms, Improvement Target, Leaver, Tilt, Toxic Mates): available,
  or skipped with a reason (missing, wrong type, or a near-miss name like `comms ` you
  probably meant). Unset select-type fields (no comms flag logged, no leaver, no grade
  yet) write the literal **`none`** value rather than leaving the Notion cell blank, so a
  filtered Notion view can tell "explicitly none" apart from "not yet synced." The screen
  also shows a live **count of matches not yet synced**, so you always know whether a
  push is needed. Only the manual **Sync**, **Import** and **Clean up** buttons ever
  send data outbound — no automatic traffic.
- **About** — the app's identity and version, the build/runtime facts (Electron, Chromium,
  Node, V8, platform/OS) with a one-click **Copy diagnostics** for bug reports, the
  account-safety ("GEP-only data source") and local-first promises restated in-app, a note
  that the app is **free to use**, and support/legal (support email, MIT © Timo Seikel).
  External links open via the sanctioned `shell.openExternal` path — the renderer window
  itself never navigates.

Vantage tracks **competitive matches only** — quick play and arcade games are never recorded,
live or manually logged, so every stat, count, and export is competitive by construction (existing
non-competitive rows from before this were simply hidden, not deleted). The one exception is
**scrims**: a full-lobby custom game on a competitive map is offered in Review as **Save as scrim?**,
and saved scrims sit in their own **Matches → Scrims** list, outside every stat. Filter by role and time
range — with a one-click **Reset** chip and savable presets. The time filter offers `Last 7 days`,
`Last 30 days`, one entry per **named competitive season** with data (e.g. `2026 Season 4`, newest
first, current season always listed), and `All time`; there's no account or game-mode filter in the
bar — the account switcher in the top-left already covers "which account", and mode no longer
applies. **Role icons appear app-wide** (filter bar, scoreboard, hero picker) so
tank/damage/support is always visually distinguishable at a glance. Quality-of-life
throughout: **Ctrl+K command palette** (jump to any screen — each showing its `Ctrl+<digit>` right
in the list — run actions, find a map/hero/target/player/recent match; a query it comes up thin on
also reaches into your FULL match history for map/hero/account/player-name/date, and a "Find player
on Players" fallback always offers the full Players search, M5), **Ctrl+L to log a match from
anywhere** in one step (L1 — also a real `+ Log match` titlebar button beside the search pill, not
just a palette action), keyboard
shortcuts (`Ctrl+1–9` and `Ctrl+0` screens — each digit is
pinned to its screen rather than to sidebar position, so adding one never renumbers the rest;
`Esc`, `Alt+←` or the mouse back button to go **back** to the previous screen
you were actually on, `?` cheatsheet — ordered Global → Navigate → Review → Log match rather than
whichever group's module happened to import first, with Navigate's own `Ctrl+0` sorted after
`Ctrl+9` instead of wherever it was declared (M5) — `←/→`
between match details, `Ctrl+Home/End` to jump to the top/bottom and `PageUp/PageDown` to page
through the current view — including the Heroes table and the Logs tail, `H/P/M/S` grading on
Review, `W/L/D`+`Enter` in the log dialog, `Ctrl+=`/`Ctrl+-`/`Ctrl+Shift+0` to step/reset the
app's text-size zoom (90–130%, also a Settings → App behavior select, W7)), the palette can also flip the MCP endpoint, the live
kill feed, Open Live on match start, Open Review on match end, the break reminder, demo data, log debug detail, the winrate colour scheme, or the list
density without a trip to Settings (M5, density W7), toasts with
**Undo** for reversible actions, day-grouped match log with hero/map cross-links, **drill-down
everywhere** (click a heatmap day, a Mental flag count, or any "open the map" surface app-wide —
the Overview scatter and its Top-priority callouts, Live's priority card, a hero drawer's By-map
rows, Focus's map rows, the command palette's Map entries — to open exactly those matches on
Matches), remembered role + account in the
quick-log, hover tooltips + a "view as table" toggle on charts, a last-session debrief once your sitting closes (S3), a
choice of **winrate colour schemes** (Aurora, Teal & coral, or a colorblind-safe blue–orange), a
**Comfortable/Compact density** toggle that tightens card, table-row and KPI padding app-wide (W7),
a **window that fits half a 1080p display** — `minWidth: 960` plus a sidebar that auto-collapses
to an icon rail below ~1180px (pin it open/closed with the toggle or `Ctrl+B` to opt out) so
Win+Left/Right snapping beside a windowed Overwatch or Discord never leaves the nav a keyhole (W7),
window-position memory that re-fits itself to whatever display it's actually opening on — clamped,
shifted back on-screen, or maximized as needed after a display change or undock, rather than ever
landing off-screen (W7), and a **Settings** screen with a **category rail** on the left (it wraps above the
cards in a narrow window): a **Search settings** box that filters the cards as you type and
understands everyday words ("zoom" finds Text size, "dark" finds Appearance, "sr" finds the rank
controls), then Vantage Pro, Accounts, Quick Log, Coaching, App behavior, Appearance, Diagnostics,
Data storage, Import, Developer (dev builds) and **Master Data** — click one and it scrolls to and
flashes that card, and About/FAQ's own links land pre-scrolled there too. It sits beside an
**accounts manager** (a tidy list of every account seen in your match history — name, game
count and a compact per-role rank summary per row, with create/edit/delete; everything
role-specific — the **Set rank…** anchor, the placement-run controls and **Cheater compensation**
(enter the rank % Overwatch refunds after banning a cheater from one of your matches; it moves
that role's rank like a match ±% would but never counts as a game — also in the command palette
as **Add cheater compensation…**) — lives behind each row's **Manage ranks…** button; the active account filter **auto-switches** when GEP reports a
different logged-in account), a **Master data**
editor (see below), and a **Coaching** card whose six editors — Quick Log (how many most-played
heroes the log-match hero picker suggests, and which optional fields Log match and Review always show — folded in as the first row), break reminder, readiness
coach, target rotation, current session, and grading margin — plus practice focus (Auto / Always on /
Off), the Training-mode auto-reset, break detection and the optional check-in questions — each get their own heading, a
one-line hint naming what they actually affect, and a "See it on X →" link to the screen they
govern, plus close-to-tray, run-at-login, diagnostics, and a **Data storage** card that relocates
*all* your data — match history, targets, outbox, and rank anchors — to any folder,
moved together with a copy-verify-then-delete guarantee. Point it at a OneDrive/Dropbox-synced
folder for off-machine backup (use it from one machine at a time — editing the same synced files
from two machines at once can corrupt them). The app restores your last view on launch and
refreshes without flicker.

The **first time you launch Vantage**, before any demo-data prompt, it asks where to keep your
data: the default app-data folder (preselected) or a folder you choose via the native picker,
validated as creatable and writable. Pointing it at a folder that already holds Vantage data (say,
an existing OneDrive backup) **adopts** that data as-is rather than overwriting or migrating it.
Existing installs updating to this version see no prompt and keep their current location.

Match history is stored on-device in an embedded **SQLite** database (`history.db`); a pre-SQLite
`history.json` is imported once on first launch and kept untouched as a frozen backup. Storage stays
**local-first** — the only outbound paths are the opt-in Notion export and the opt-in **Master data
update** below, both user-initiated.

### Master data (heroes, maps & seasons)

The lists behind Vantage — the **hero roster** (and each hero's role), the **maps** (and their game
modes), and the **competitive seasons** — are fully **editable** in *Settings › Master data*, so you
never have to wait for an app update when Blizzard adds a hero, a map, or starts a season. Add, edit,
or remove any entry; maps carry an **In pool / Out of pool** toggle for the current competitive map
pool (an out-of-pool map stays in your history and analytics but is hidden from new-log suggestions
and the demo generator). Season boundaries are hand-editable too, and the current season keeps
auto-extrapolating on its usual cadence between edits.

### Played time (what "per 10 minutes" divides by)

Every per-10-minute stat — the Heroes table and drawer, the per-hero card on a match, the
readiness decline detector and measured ⚡ target grades — divides by the time you could actually
**play**, not the wall-clock match length. A match's clock includes stretches nobody can fight in:
the hero-select phase before the first round, each round's setup lock (both teams behind their
spawn doors — about 40 s in every mode, the first round included) and the Victory/Defeat lineup,
Play of the Game and scoreboard at the end. Dividing by all of that understates every rate against
what the game's own career profile shows. So:

- **Measured** — matches captured with the game feed's round events carry their played time
  exactly: each round counts from the moment its doors open (when the opponents' heroes first
  show up in the feed), or from its mode's typical setup lock when that moment wasn't seen. The
  match's **Duration** is the summed round time *including* each round's setup — the number the
  game's own History/Replays list shows, without hero select and the end scoreboard — as `mm:ss`.
- **Joined late** — if Vantage (or the game feed) only caught a match after it had started, the
  match page says so and asks for the time from the in-game scoreboard; enter it as **Played
  time** in **Edit match**.
- **Estimated** — older captures without round events subtract the same phases as calibrated
  constants (28 s of hero select, 40 s of scoreboard, the mode's typical setup locks, floored so a
  short stomp is still mostly play), so old and new games stay comparable inside one baseline.
  Match detail labels these **Played (est.)**.
- **Reported** — a hand-logged duration is taken as typed; a person writing "12 min" isn't
  counting the scoreboard.

The same time shares decide **hero credit**: a hero played for a quarter of a game earns a quarter
of that game and of its win or loss (no minimum), so hero win rates line up with the in-game
career profile. The Matches list, map and role splits, and target scoping still count whole games.

An **Update** button fetches the latest heroes & maps from the community
[OverFast API](https://overfast-api.tekrop.fr) (MIT-licensed, derived from Blizzard's public
reference pages — there is no official Blizzard data API) and shows **new and changed** entries as a
preview you **accept or discard per item** — nothing is written until you accept, your manual edits
are never silently overwritten, and everything stays editable afterward. This is the only new
outbound path besides Notion: it is **user-initiated**, sends **no personal, account, or match
data**, treats the response as untrusted, and falls back to the bundled snapshot when offline. The
card states **when it last checked** and names the source and what it sends ("nothing about you"),
with a soft nudge to check again once that's over 60 days old or has never happened. The
endpoint is configurable in `appsettings.json` (`masterData.overfastBaseUrl`). Seasons are edited
by hand only — no public API exposes their dates. Your edits live in `masterData.json` alongside
the rest of your data and travel with it when you relocate the data folder.

## Vantage Pro

Overwolf only approves apps that use Overwolf monetization, so Vantage has a small, ad-free
subscription instead of ads.

- **Free, forever:** live tracking, manual logging, import, Notion export, and every stats screen —
  Overview, Matches, Maps, Heroes, Players, Trends and Focus. Review keeps the result, SR, "How you
  played" and "How it felt", and mood check-ins and the break reminder stay free. Those inputs keep
  being recorded, so Pro starts with your full history.
- **Pro:** Readiness, Targets (grading, practice focus, sitting recap, live-briefing targets),
  the Mental analytics, and the Vantage MCP server. €1.49/month or €9.99/year, 14-day trial.
- **When Pro ends:** nothing is deleted. Targets stay visible read-only, everything still exports,
  and renewing restores it as it was. Pro keeps working offline for 7 days after the last check.

Purchases go through Overwolf (Tebex as merchant of record). The check sends only your Overwolf
account token — never match data. **Status:** the gating ships first; the Overwolf purchase
connection lands once Overwolf DevRel registers the app's sign-in client. Until then a release
build is free-only.

## Account safety

The live data source is **Overwolf's Game Events Provider (GEP)** — the sanctioned
feed Overwolf apps use. Nothing here reads game memory, injects, or exposes hidden
info — every stat comes from events Overwolf already sanctions apps to read. (Going
live with GEP requires publishing the app through Overwolf's approval flow — see
*Status*.)

The desktop shell is hardened to match: the renderer runs with **context isolation**
and **sandbox** on, `nodeIntegration` off, behind a strict **CSP** (`default-src 'none'`),
and the window **denies in-page navigation and popups**. The main process **validates the
sender** of every IPC message (dropping anything not from the app's own renderer) — so the
renderer stays a contained surface. External links open only through the main process.

The optional **in-game quick log** (off by default) draws over Overwatch, so it is built only on
Overwolf's own overlay package — Vantage never injects or hooks anything itself. It opens only
between matches (never while one is running, or when GEP can't tell), shows no live data, and while
it is switched off Vantage doesn't ask Overwolf to inject Overwatch at all. Blizzard has no public
rule that names Overwolf overlays either way, so the choice to enable it is yours.

The optional **MCP endpoint** doesn't change any of that. It only surfaces data Vantage has
already stored and only writes the manual layer you could type in by hand — it never becomes
a second source of game data. It is off by default, listens on a local named pipe rather than
a network port, and Vantage sends nothing outward through it; see
*[AI coaching over MCP](#optional-ai-coaching-over-mcp)* for what enabling it exposes.

## Status

- The app, dashboard, analytics, and per-hero GEP plumbing are **built and working**.
- Until the app is approved by Overwolf for GEP, **no live match data flows**. On first
  launch the app **asks whether to load a realistic demo dataset or start fresh** (changeable
  later in Settings). Demo data is badged "Demo data" and yields to real games automatically
  once tracking starts — the pipeline is identical. With no demo and no authored targets, the
  Targets screen stays honestly empty rather than showing sample targets. Grading, editing or
  deleting a demo game on Review or its match page is a sandbox to try the flow in — nothing is
  actually saved, and every save says so honestly ("Not saved — … is a demo game") instead of
  claiming success and quietly losing it on restart. The demo season retiring is **announced**,
  not silent: your first tracked game shows a toast saying so, Overview names the sample-size
  floors coming up next (3 games on a map for Focus, 5 flagged for Mental, 15 over 14 days for
  Readiness) until dismissed, and an account filter pinned to a sample-only account resets to
  "All accounts" automatically instead of quietly scoping to one that no longer exists.
- Competitive **rank** follows the current Overwatch model: nine tiers Bronze→**Champion**
  (**Emerald** sits between Platinum and Diamond since 2026 Season 4),
  five divisions each (5 = lowest, 1 = highest), with within-division progress shown as a
  **percentage (0–100%)**. It is a winrate-derived heuristic (GEP does not report rank), not a
  value read from the game. **Rank protection** (a loss that would drop below 0% holds the
  division and carries the true negative, matching the game's own display) and the resulting
  **SR movement** are shown **consistently everywhere rank appears** — Overview, match rows,
  match detail, Log match, and Settings → Accounts. Vantage **offers** a placement run in two
  situations, both lazily per role and never unsolicited — the offer is raised only *after* a
  competitive match on that (account × role), whether it was tracked live or logged by hand:
  when a season is marked as a **ladder reset** (flagged per-season in Settings → Master data →
  Seasons) and the track's rank predates the boundary; and when Vantage has **no rank for that
  track at all** — a brand-new account, or a role never queued. Accepting an offer **counts the
  matches you have already played this season** on that track (up to a full run's worth), so a
  run started after the games it should cover isn't left reading short. Declining silences that
  track for the season. Placement runs can also be **started manually** at any time from the
  account's **Manage ranks…** dialog in Settings → Accounts, either from now or **from an
  earlier match** — and an open run's start can
  be **moved to a different match** later, for a run that was begun too late. For each of the
  **ten counted matches** the ±%
  input becomes a **predicted-rank picker** (tier and division only; entering a prediction is
  optional), and rank surfaces show **`Placements N/10`** plus your latest prediction instead of an
  absolute rank. Once the run has counted its ten matches a **confirmation dialog** prefilled from
  your prediction asks for the rank the game is showing you; confirming it writes a new rank
  anchor. That prompt is raised **whichever way the run finishes** — a live-tracked match graded on
  Review, a hand-logged one, an edit that pulls a tenth match in, or a backdated start that reaches
  ten the moment it begins. Until you answer it, the run is shown as
  **`Placements 10/10 · confirm your rank`** rather than as a prediction (a prediction is a guess,
  and the run is over), with a **Confirm rank** button on the Overview rank tile and
  **"Confirm revealed rank"** in the account's **Manage ranks…** dialog (Settings → Accounts).
  Dismissing the dialog writes nothing and
  leaves the run open — nothing is ever confirmed on your behalf.
  Keep playing before you confirm and those extra matches are **ordinary games**: the game has
  revealed your rank and shows a ±% again, so Vantage takes the ±% for them like any other match.
  It just holds them out of the rank arithmetic until you confirm — there is no settled rank for
  them to move from yet — and the rank you then enter is taken as-is, because it already reflects
  them. **Everything is
  reversible**: while a run is still open, **"Reset to begin"** rewinds to 0/10 and restores the
  pre-run rank, **"Cancel run"** removes the run and hands its matches back to normal ±%
  arithmetic, and **"Change start match…"** re-picks where it counts from — none of that applies
  once a run has finished, so a **completed** run instead offers **"Redo placements"** (undo the
  confirmed rank and replay the same ten matches) and **"Remove placement record"** (undo the
  confirmed rank and un-mark the run entirely); both are the same two-click confirm the open-run
  actions use. A run can be **backdated**
  to an already-logged match if you didn't catch it at the time. If a counted match is deleted or
  moved to a different role afterward, the run **flags the inconsistency** and offers **"Recount"**
  — no match history is silently altered. Matches logged before a completed run show **"before the
  rank reset"** in match detail rather than a reconstructed rank: a reset makes the ladder
  discontinuous, so walking backward across it would report ranks you never held.
- The manual (◎) surfaces now **persist**: Log match writes a real game to the local history
  (feeding every stat, including the mental composite), authored improvement targets are
  saved to a local store and shown in your Targets library, and grading a game on the
  **Review** screen (per-target grades + how-it-felt flags) persists to that game's record
  in the same local history — feeding Target hit-rates/win-splits and the Mental stats
  alongside the quick-log flags.
- The **break reminder** (Mental screen) is a real tray notification, not just a line of
  copy: it watches every finished game — live or manually logged — and nudges you after a
  configurable number of consecutive losses.
- **Notion sync** now includes an in-app database picker and an auto-create option, so
  connecting a database no longer requires hand-editing a config file.

## Run it

**Just want to use Vantage?** Grab the signed installer from
[Releases](https://github.com/AyKarambo/vantage/releases/latest) — or, once it's published to
winget-pkgs, install with `winget install AyKarambo.Vantage` (see [docs/winget.md](docs/winget.md)).

To run from source:

```bash
npm install
npm start
```

A tray icon appears and the dashboard opens. Double-click the tray icon to reopen it.
Enable **Run at login** from the tray to keep it in the background.

### Preview the UI in a browser

You don't need the Overwolf runtime to see the interface. The preview harness runs the
app's real data layer over the sample season (writes persist in localStorage) and renders
the full app in a plain browser:

```bash
npm run preview        # bundles the harness and serves it at http://localhost:5178
```

### Optional: AI coaching over MCP

Vantage can expose your stats to an **MCP** client — Claude Desktop or Claude Code — so an
AI coach can read your real match history and record matches, reviews and targets for you.
The dashboard read includes solo-vs-grouped and game-length splits and close-vs-decisive
score margins (round-tally modes only) alongside the map/hero/mental picture (H9).

It is **off by default**. Turn on **MCP endpoint** in *Settings → App behavior* — the card
then shows the exact, resolved path to the bridge script for **this machine** plus a
**Copy Claude Desktop config** button (W4), so you don't have to hand-find the path or type
the JSON block yourself:

```jsonc
// Claude Desktop: claude_desktop_config.json
{
  "mcpServers": {
    "vantage": {
      "command": "node",
      "args": ["X:/source/vantage/dist/mcp/stdio.js"]
    }
  }
}
```

In an installed build the bundle ships **unpacked**, at `<install dir>/resources/mcp/stdio.js`
— the client spawns it with a plain `node`, which cannot read inside an asar, so it goes in as
an ordinary resource (`build.extraResources`) rather than app content. Being a self-contained
esbuild bundle, it needs no `node_modules` beside it. In a dev checkout, `npm run build`
produces `dist/mcp/stdio.js` (and `npm run mcp` runs it directly, which is only useful for a
smoke test — the client normally spawns it). `AppInfo.mcpBridgePath` (`src/main/index.ts`)
resolves between the two at the main edge, so Settings and the copyable config always name
the path this exact install actually uses.

**How it works.** The bridge is a small separate process that holds no data of its own. It
forwards each call over a **local named pipe** to the running Vantage app, which answers it
through the same code the UI uses. So there is one writer and one source of truth, and:

- **Vantage must be running.** Every tool returns a clear "could not reach Vantage" when the
  app is closed or the endpoint is switched off.
- **Nothing listens on a network port.** A named pipe can't be reached from another machine,
  and Vantage itself sends nothing anywhere — only your MCP client sees the data.
- **Writes are limited to the manual layer**: what you could type into the app by hand. It
  never invents game facts; live match data still comes only from Overwolf's GEP feed.
- **Demo data is refused for writes** and every read is flagged, so a coach can't mistake the
  sample season for your real history.

**Two things worth knowing before you enable it.** The pipe is reachable by *any* program
running as your Windows user — there is no per-process permission on it — which is why it's
opt-in and why it's worth turning off when you're not using it. And destructive tools
(deleting a target, dismissing a held match, clearing a review, deactivating all targets)
are marked `destructive` so your MCP client asks you before running them; they also require
an explicit `confirm`. **That `confirm` flag is not consent on its own** — a model can set it
itself. The thing that actually puts you in the loop is your client's own approval prompt, so
don't disable those prompts for this server.

### Optional: Notion sync

> **Hidden for now.** The Notion screen, its tray items and the startup connection are
> switched off in the UI; the code below is unchanged. To bring it back, restore the
> `notion` entry in `NAV` (`renderer/src/app/shell.ts`), the tray items
> (`src/main/tray.ts`) and the startup `notion.rebuild()` (`src/main/index.ts`).

The **Notion sync** screen connects a Notion database and pushes your tracked games to
it. Create an internal integration at <https://www.notion.so/my-integrations>, add it to
your *Overwatch* page's connections, then paste the token on that screen. Once a token is
saved, a **Database** card lets you either **choose** a database the integration can
already see, or have Vantage **create one for you** (a Maps database plus a matching
Gametracker database, correctly shaped, under a page you pick). Then hit **Sync**. Match
IDs are deduped, so re-syncing never creates a duplicate row — but it does **update** an
already-exported match's row when its review or mental flags changed since the last sync
(and recreates it if you deleted it in Notion). When Vantage adds a stats column in a new
version, it's **created in your existing database automatically** on connect (additively —
your own columns are left alone), so exports never silently drop a field or refuse to run.
(The tray's **Set Notion token** still works too; a hand-edited `appsettings.json`
database id is still supported as a fallback.) The **last sync's outcome persists** — "Last
synced 2h ago — 12 synced · 1 failed (Notion rate limit)" — instead of resetting to a bare
timestamp the moment you leave the screen, and a failed sync lists exactly which matches
didn't go through with a **Retry failed** button scoped to just those.

## Architecture

```
Overwatch ─▶ GEP ─▶ aggregator ─▶ GameRecord ─▶ HistoryStore ───┐
                                                                ├─▶ core/dashboardData ─▶ IPC ─▶ renderer
                                                                ├─▶ Notion export (optional)
                                                                └─▶ MCP endpoint (optional, off by default)
                                                                        ▲ named pipe
                                                                        └── dist/mcp/stdio.js ◀─ stdio ─ AI coach
```

**Main process (`src/`)** — pure, Electron-free domain logic under `core/`, with the
Electron/Overwolf/Notion plumbing kept at the edges:

- `core/analytics/` — the stats engine (win/loss, groupings, trend, focus, per-hero,
  session, calendar, hero drill-down). Pure and fully unit-tested. Hero rows are credited by
  time share (`heroTimeShares`) and every per-10 rate divides by played minutes.
- `core/playedTime.ts` — **played time**, the per-10 divisor: `playedTimeOf` (measured from the
  aggregator's round spans; estimated from the wall clock via `PLAYED_TIME_ESTIMATE` +
  `ROUND_SETUP_SECONDS` on older captures; taken as typed on manual logs), plus
  `heroPlayedMinutes` / `heroTimeShares`. Shared by analytics, readiness, measured targets and
  match detail.
- `core/dashboardData.ts` — the **view-model**: raw games + filters → the exact payload
  the renderer consumes. Pure, so it powers both the app and the browser preview.
- `core/mental.ts` · `core/progression.ts` · `core/targets/` · `core/maps.ts` — the
  additional Vantage models (mental composite, rank heuristic, target library, map modes).
- `core/matchDetail.ts` · `core/playerIndex.ts` — the match detail page's payload
  (scoreboard, per-hero tabs, competitive estimate) and the local
  player-encounter index it draws Player History from.
- `core/breakReminder.ts` — the pure break-reminder state machine (consecutive-loss
  threshold, re-fire cadence, re-arm on a win), driven by the main process after every
  recorded game.
- `core/readiness/` — the pure readiness / training-load model: gap-based sessions, a local
  4am-day boundary, EWMA acute-vs-chronic load (`signals.ts` / `score.ts`: a personal
  long-session bar — the player's own P90 session length, floored at 2.5 h — and a play day that
  crossfades from its morning read to the live read over the first games, so rest days keep their
  1–2-day recovery curve and the first game is no cliff), per-account/per-hero stat **baselines** (a
  hero-swap game counts for its dominant hero) read through a **form curve** — an EWMA of per-game
  scores with a dead-band, a continuous penalty and a mirror-image bonus — and a winrate dip that
  must be statistically significant and, with live stats, backed by that form
  (`baselines.ts`, `performance.ts` — the still-learning count
  pools a hero's games across accounts, and `mainAccountOf` picks the main; the finished subscore
  is then damped per game by how far an alt's rank (`GameRecord.rankAtStart`) sits below the
  main's own MEDIAN rank over a trailing window — full weight when close, tapering to a floor
  (`altRankFloorWeight`, 0.15) for a genuine gap, `altAccountWeight` (0.35) only as the no-rank-data
  fallback; the detectors themselves stay account-blind), a disagreement-gated
  subjective read (`subjective.ts`), and the **score-first composite** — three bounded
  subscore deltas on a 75 anchor, with the band derived from (score, driver, hard gates)
  (`score.ts`), plus a continuous **stats↔manual blend** `b` (`regime.ts`, bit-identical to the
  old engine at `b=1`) and the regime label. Confidence comes from four recent-data gates
  (`index.ts`; the screen lists the unmet ones), never from history size. All thresholds are
  conservative, centrally tuned constants; every gate is unit-tested. Surfaced on `DashboardData`
  like `mental`.
- `shared/contract/` — the single typed IPC contract shared by main **and** renderer
  (import path stays `shared/contract`), including the channel map that preload and the
  renderer bridge are generated from.
- `main/dashboard/` — owns the frameless BrowserWindow and wires the contract to IPC.
- `main/matchPipeline.ts` · `main/dataProvider.ts` — factories the composition root
  (`main/index.ts`) feeds with injected stores/services: the GEP-message→history pipeline
  and the renderer-facing DataProvider, both unit-testable without Electron.
- `main/notionRuntime.ts` — the Notion client/exporter/admin lifecycle in one place:
  token state, database selection, cached shape validation, export short-circuiting.
- `notion/notionAdmin.ts` — the Notion database picker/auto-create admin operations
  (list databases/pages, create a shaped Gametracker + Maps pair, validate a shape).
- `main/dashboard/reads.ts` — the filter-scoped read compositions (competitive-only gate,
  season-window resolution) shared by the IPC handlers **and** the MCP endpoint, so a
  second consumer can't re-derive them differently.
- `main/overlay/` — the optional in-game quick log: Overwolf's overlay package, one hotkey, a window
  that loads the dashboard bundle with `?overlay=1`. `core/overlay.ts` holds the pure rules (valid
  hotkeys, when it may open).
- `main/mcp/` — the optional MCP endpoint: an op table over the *same* DataProvider plus a
  named-pipe server that only listens while the `mcpEnabled` setting is on. It is the
  allowlist that keeps out-of-scope operations (Notion, tokens, settings, data folder,
  account deletion) unreachable.
- `shared/mcp/` — the op contract and NDJSON framing shared by the app and the bridge.
  Node-only plumbing: deliberately **not** part of the renderer-facing `shared/contract`.
- `src/mcp/` — the bridge process an MCP client spawns, bundled by esbuild to a single
  self-contained `dist/mcp/stdio.js`. The MCP SDK and zod are devDependencies bundled into
  that one file, so the app itself gains **no** new runtime dependency.

**Renderer (`renderer/`)** — authored as TypeScript modules and bundled to one
CSP-friendly script by **esbuild**. Composition-first, framework-free:

- `src/dom.ts` — a tiny `h()` hyperscript, the composition primitive everything nests from.
- `src/components/` — reusable pieces (cards, KPIs, buttons, pills, segmented controls,
  stat bars, a sortable table, overlays, the match detail scoreboard). Views compose these
  rather than hand-rolling markup.
- `src/charts/` — dependency-free SVG charts (line, bars, the winrate×volume scatter, sparklines).
- `src/views/` — one module per screen, including the parameterized `matchDetail` drill-down.
- `src/app/` — the shell (frameless title bar, sidebar router, status bar) and the Log Match modal.
- `src/store.ts` — a small reactive store: the single source of truth for filters, view and data.
- `styles/` — design tokens, base, components and layout, driven by CSS custom properties.

## Development

New to the codebase? Start with the **[onboarding guide](docs/onboarding/README.md)** —
setup, architecture, a folder-by-folder tour, and recipes for common changes.

```bash
npm test           # vitest — analytics, aggregator, resolvers, store, and the Vantage models
npm run typecheck  # tsc for the main process, the renderer, and the MCP bridge
npm run build      # tsc (main) + esbuild (renderer bundle + MCP bridge)
npm run build:mcp  # just the MCP bridge → dist/mcp/stdio.js
npm run watch:renderer   # rebuild the renderer bundle on change
npm start          # runs with the demo dataset
npm run start:dev  # always forces Dev Mode on, ignoring the Settings toggle
```

Env helpers: `OW_SYNC_SIMULATE=1` replays a synthetic match through the live pipeline — with
round events, paced at 60× real time; `OW_SYNC_SIM_SPEED=1` runs it at real speed so the measured
played-time path is exercised like a live match; `OW_SYNC_SENSOR=gep|counterwatch` switches the
sensor; `OW_PRO_SIMULATE=free|trial|pro|lapsed` starts a dev run on a Vantage Pro tier (`npm run
preview` takes `?pro=` the same way). Dev builds and the preview also show **Settings › Developer**,
where the tier can be switched live; the release build (`npm run release`) compiles that card out.

**Developer key (any build, release included):** a `developer.key` file in the app's userData folder
(`%APPDATA%ow.vantage` on Windows) whose SHA-256 matches `DEVELOPER_KEY_SHA256` in
`src/main/entitlement/developerKey.ts` grants permanent Pro, checked offline at startup — no dev
UI, no network. Settings › Vantage Pro then reads "Activated by developer key". Only the hash is in
git; keep the key itself in a password manager and copy the file to each machine (restart Vantage
after adding it). To rotate: generate a new random key, write it to `developer.key`, and replace the
hash. Deleting the file drops back to the normal entitlement (which then reads as *lapsed*).

## Importing match history

Bring an existing tracker's matches into Vantage without giving up your own tool. A companion
PowerShell script converts an Obsidian match vault into a **Vantage import file** (JSON), and
Settings → **Backup & import** ingests it — imported matches are tagged so they can be cleared and
re-imported cleanly. The same card's **Export backup…** writes a fuller version of that same format
(every game with its review/mental layer, every account, every rank anchor, every target) for
moving your own history to another machine. See **[docs/import.md](docs/import.md)** for the
workflow and both file formats.

```powershell
npm run import:obsidian -- -VaultPath "C:\path\to\vault" -OutFile "vantage-import.json" -CurrentRank "Diamond 3"
```

## Build a release

Releasing is a deliberate **local** step, because the Certum cert signs via SimplySign — its cloud
key is only unlocked interactively (mobile OTP), so GitHub's cloud runners can't sign. Push to `main`
runs **CI quality gates only** ([`ci`](.github/workflows/ci.yml): typecheck + tests, no publish).

To cut a signed release, from the repo root with SimplySign Desktop unlocked:

```bash
npm run publish:release            # build, sign (Certum), verify, tag vX.Y.Z, publish the Release
npm run publish:release -- -DryRun # build + sign + verify only, no tag/Release
```

It derives the next version from the latest `v*` tag plus the
[Conventional Commits](https://www.conventionalcommits.org/) since it (`feat` → minor, `fix`/others →
patch, `type!:`/`BREAKING CHANGE` → major), builds + signs the app exe, uninstaller and installer
(required for the Overwolf gaming packages (GEP) to load), verifies the signature, then tags and
publishes the GitHub Release. It's **tag-driven** and fail-closed — nothing is published unless the
build verifies as signed. On a successful, non-dry-run publish it also commits the released version
into `package.json`/`package-lock.json` and pushes that to `main` — the "version floor" `npm start`'s
banner and an unpackaged `app.getVersion()` read (a dry run or a failed build leaves those files
untouched instead).

To build locally without releasing:

```bash
npm run release    # ow-electron-builder → release/Vantage-Setup-<ver>.exe
```

This is **unsigned** unless SimplySign is unlocked (fine for personal use — Windows SmartScreen →
*More info → Run anyway*). Setup, prerequisites and the full runbook: [docs/signing.md](docs/signing.md).

### Publish to winget

Once the manifest is merged into [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs),
Vantage installs with `winget install AyKarambo.Vantage`. Generate the manifest with
`npm run make:winget` and submit it per the runbook — including the pre-submission gates
(Overwolf ToS + clean-VM silent install) — in [docs/winget.md](docs/winget.md).

## Support

Questions or feedback: <timo.seikel@gmail.com> (also reachable from the tray's **Help & Support**
item).

The [Privacy Policy](https://aykarambo.github.io/vantage/privacy.html) and
[Terms of Use](https://aykarambo.github.io/vantage/terms.html) are published to GitHub Pages by
[`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main` that touches
them. Overwolf requires both at a public, login-free URL, and the installer's acceptance page links
them there. Their source lives under [`docs/legal/`](docs/legal) — and only that folder is
published; the rest of `docs/` is maintainer material.

## Live connection status

The status bar (and the tray icon) shows a feed indicator that never conflates
*attached* with *alive*: **No game** · **Connected — waiting for events** (GEP attached, nothing
flowing — e.g. in menus) · **Receiving data** (events demonstrably arriving) · **⚠ Stale** (a match
is running but the feed has been silent for 60s — the "says connected but nothing updates" failure,
surfaced instead of hidden) · **⚠ No game data** (Overwatch detected 2 minutes ago and not one event
since). That last one is GEP's game plugin failing to load (`failed to load plugin 'start-error'` in
`%APPDATA%\ow-electron\<app-uid>\logs\gep\gep.log`) while GEP still reports the game as detected;
only a restart of Vantage reloads it, so the app-wide banner offers a **one-click "Restart Vantage"**
(Overwatch can stay open) and a one-time notification fires under **GEP alerts**. Click the indicator for details: last event time, events this session,
match state, attach time. In demo mode it always reads "No live feed". State transitions are
written to the debug log.

When an **Overwatch patch breaks Overwolf's game-event feed** (events stop until Overwolf ships a
fixed GEP package), Vantage polls Overwolf's public status feed and shows an **app-wide banner**
making clear it's an Overwolf-side outage — not a Vantage bug — and clears it the moment the feed
recovers. It also fires an OS **notification** on the way down and back up (toggle in
**Settings → App behavior → GEP alerts**; the banner always shows regardless). When Overwolf's fix
lands as a staged package that needs a restart, the banner offers a **one-click "Restart to apply"**
(Vantage never restarts on its own); when the fix applies live, it re-arms automatically. The loaded
**GEP package version** is shown on the **About** screen so you can confirm a fix took.

The other classic post-patch failure is **"No game" while Overwatch is clearly running**: Overwolf
raises the minimum GEP package version it will inject (`min_gep_version_electron` in the same
status feed) and silently refuses an older one, so `game-detected` never reaches Vantage. Vantage
compares your loaded package against that minimum and shows a **GEP update needed** banner naming
both versions (plus the status-bar details row, and a one-time notification under **GEP alerts**).
Overwolf rolls new packages out in phases, so you may have to wait; the banner flips to **Restart
to apply** once the package has downloaded. If it persists, the `[WARN] Detected GEP Version …
is lower than the minimum allowed version` line in `%APPDATA%\ow-electron\<app-uid>\logs\gep\gep.log`
confirms it.

## Debug log

Every build — including releases — writes a structured log to `%APPDATA%/Vantage/logs/`
(`vantage.log`, rotating at 2 MB × 5 files): app lifecycle, GEP attach/detach, match-pipeline
milestones, Notion sync results, and uncaught errors from both processes. Notion tokens are
redacted before anything is written. The **Logs** screen (sidebar footer) live-tails the last
1000 entries with level filtering, a **scope filter** (gep/main/notion/pipeline/renderer), a
**text search** across the full formatted line (including `key=value` fields), a UTC/local-time
timestamp toggle, and **Copy visible** / **Save debug log…** for whatever's currently filtered.
Its **Debug detail** toggle raises verbosity to the full GEP event stream for the current session
(resets to `info` on restart). The feed starts tracking at launch, not just when you first open
Logs, so Settings → Diagnostics can show an honest "N errors · M warnings this session" — an
accent pill once there's an error, one click into Logs already filtered to it — and the sidebar's
Logs item gets a live dot the moment one is logged. Logs never leave the device.

## Testing the live pipeline

Two complementary ways to exercise the real GEP pipeline without waiting for Overwolf's
store approval:

- **ow-electron Dev Mode** — authenticate a local Overwolf Developer Console identity
  (`ow config`, one-time) and GEP attaches live during `npm start`/`npm run dev`, exactly
  as it would for an approved app. See
  [docs/onboarding/01-getting-started.md](docs/onboarding/01-getting-started.md) for setup.
  Requires the `@overwolf/ow-electron@44.11.3` / `@overwolf/ow-electron-builder@26.18.2`
  versions this repo is pinned to (any GA release satisfies this — Dev Mode reached stable
  on 2026-07-16 and the older betas stopped loading the gaming packages on 2026-08-06).
  Alternatively, use `npm run start:dev`
  to force Dev Mode on for just this launch, bypassing the in-app Settings toggle — useful
  for smoke-testing your dev credentials without changing Settings. A successful authentication
  shows a green **Dev mode** badge in the status bar; a failed one shows red **Dev mode failed**
  (with the failure reason in the tooltip) plus a clear error line in the same terminal you
  launched from.
- **Record/replay** — `OW_SYNC_RECORD=1` captures a real GEP session to
  `userData/recordings/*.jsonl`; replay it with `OW_SYNC_REPLAY=<file>` to exercise match
  start/stop and the history update without the game running at all. These are dev-only
  flags — the recorder is off in normal use.

## Roadmap

- **Publish to Overwolf** — the app is whitelisted; submission is prepped in
  [docs/overwolf-submission.md](docs/overwolf-submission.md) (store copy, proposal
  answers, compliance + monetization notes, and generated assets). Regenerate assets
  with `npm run assets:store` (icon/tile/hero/creator) and `npm run assets:screens`
  (real 1200×675 UI screenshots).
- More views (hero-vs-map matrix, time-of-day, role-queue trends).
