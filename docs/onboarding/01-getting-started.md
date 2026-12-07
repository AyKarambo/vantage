# 01 — Getting started

## Prerequisites

- **Node.js 22.13+** (or the current LTS) and npm. `npm test` uses Node's built-in
  `node:sqlite`, which needs an unflagged build (22.13+); the ow-electron/-builder Dev
  Mode toolchain (below) separately wants Node ^20.19 or >=22.12 for its own tooling —
  22.13+ covers both. Everything else installs locally.
- Windows is required to run the real app (ow-electron targets Windows, and Overwatch
  only reports events there). The browser preview and the test suite run anywhere.

```bash
npm install
```

## The commands you'll actually use

```bash
npm test                 # vitest suite, one shot (npm run test:watch for watch mode)
npm run typecheck        # tsc, no emit — checks main AND renderer tsconfigs
npm run build            # tsc (main → dist/) + esbuild (renderer → renderer/dist/dashboard.js)
npm run watch:renderer   # rebuild the renderer bundle on change
npm start                # build + launch the app via ow-electron
npm run start:dev        # build + launch, but always forces Dev Mode on
npm run preview          # full UI in a plain browser at http://localhost:5178
```

A change isn't done until `npm test` and `npm run typecheck` are both clean — see the
Definition of Done in [`CLAUDE.md`](../../CLAUDE.md).

## Three ways to run the app

### 1. Browser preview (fastest — start here)

```bash
npm run preview          # → http://localhost:5178
```

No Electron, no Overwolf, no game. [`renderer/preview/preview.ts`](../../renderer/preview/preview.ts)
installs a `window.owstats` bridge that runs the app's *real* data layer — the
`DataProvider`, the dashboard handler table and the match pipeline — over the sample
season and stores kept in localStorage, so your clicks persist across reloads. Only what
has no browser equivalent (Notion, GEP status, file dialogs, the live match) is simulated.
This is the fastest loop for any UI or analytics work, because the browser preview and the
real app share all of `src/core/`, the provider and all of `renderer/src/`.

### 2. Desktop app with demo data

```bash
npm start
```

Launches the real frameless window from the tray. If you have no recorded history yet
(an empty `history.db`), the dashboard automatically falls back to the deterministic
sample dataset and shows a "demo" badge — so the app is fully explorable without ever
playing a match.

### 3. Desktop app with live/simulated data

With Overwatch running, GEP events flow in automatically **once ow-electron Dev Mode
authentication is set up** (one-time, below). Without the game, use the dev flags below
instead.

## Dev Mode — real GEP data before Overwolf approval

Normally GEP only binds once Overwolf has approved/whitelisted the app (see
[README.md](../../README.md) → *Status*). ow-electron's
[Dev Mode](https://dev.overwolf.com/ow-electron/guides/dev-tools/dev-mode) bypasses that
for local development: it loads the gaming packages (GEP, Overlay, Recorder) against an
unsigned, unpackaged build, as long as the process can authenticate with an Overwolf
Developer Console identity. Dev Mode went GA on 2026-07-16, and since 2026-08-06 the
gaming packages only load on the new runtime — so this repo's devDependencies are pinned
to `@overwolf/ow-electron@44.11.3`, `@overwolf/ow-electron-builder@26.18.2` and
`@overwolf/ow-electron-packages-types@1.1.15`. Older betas no longer work; keep these
three in step when you bump them.

`app-builder-lib` is a direct devDependency, and that one is load-bearing: the
`ow-electron-builder` CLI `require`s the *unscoped* `app-builder-lib` without declaring it, so
it only resolves when the package sits at the top of `node_modules`; otherwise a clean
`npm ci` fails `npm run release` with
`Cannot find module 'app-builder-lib/out/electron/electronVersion'`. Keep its range in step
with the `app-builder-lib` that `@overwolf/ow-electron-builder`'s `dmg-builder` pulls in, keep
the devDependency until the CLI declares it, and run a real `npm run release` from a fresh
`npm ci` after changing it. (Builder 26.18.2 ships the patched `builder-util-runtime` and
`app-builder-lib` itself, so the earlier overrides for those two are gone.)

The one audit `override` left is `tar` → `^8.1.4`: the builder (`app-builder-lib`,
`node-gyp`) still asks for `tar@^7`, and every 7.x carries the high-severity node-tar
advisories. Both only call `tar.create` / `tar.extract`, which tar 8 keeps; drop the override
once the builder depends on tar 8 itself.

`npm audit` still reports a moderate `minimatch` / `glob` chain inside the builder tooling. Its
only suggested fix is a downgrade to builder 24, so it is accepted: build-time only, and the
glob patterns are our own.

One-time setup:

1. Sign in to the [Overwolf Developer Console](https://console.overwolf.com/) and confirm
   (or create) an app registration matching this repo's `package.json` `name`
   (`ow.vantage`) + `author` (`Timo Seikel`) exactly — see
   [docs/overwolf-submission.md §1](../overwolf-submission.md).
2. Generate an API key: Console → **Profile → API Keys → "Revoke and get new API key"**.
   Copy it now — the console only shows it once.
3. `npx -y -p @overwolf/ow-cli ow config` — enter your Console login email + that API key.
   This writes a `[default]` profile to `~/.ow-cli/credentials`. (`@overwolf/ow-cli` is
   **not** a project dependency — it drags in vulnerable transitive packages and the app
   never runs it — so fetch it on demand with `npx`; nothing gets installed into the repo.
   Heads-up: the Dev Mode docs call this file `~/.ow/credentials`, but `@overwolf/ow-cli`
   0.1.x actually writes `~/.ow-cli/credentials` — the launcher below checks both, so either
   is fine. Prefer not to run it at all? Skip to the env-var route below.)

**Dev keys are deprecated.** Overwolf no longer issues or renews dev keys ([Dev Mode
guide](https://dev.overwolf.com/ow-electron/guides/dev-tools/dev-mode/#use-your-console-credentials));
an existing one works until it expires. Use the Console API key above. The launcher still
accepts a dev key (`OW_DEV_KEY`, or the token alone in `~/.ow-cli/dev-key`) as a **fallback
only** — whenever an API key is configured, the API key wins, so a stale dev-key file can't
shadow it. A dev key is **not** an API key: typing it into `ow config`'s API-key prompt makes
Overwolf reject it (401 `invalid verification`).

**How the credentials reach the app.** ow-electron's Dev Mode authenticates using *only* the
environment variables `OW_CLI_EMAIL` + `OW_CLI_API_KEY` (or a deprecated bearer `OW_DEV_KEY`) — it does
**not** read the `~/.ow-cli/credentials` file that `ow config` writes. `npm start` / `npm run dev`
launch through [`scripts/ow-dev.mjs`](../../scripts/ow-dev.mjs), which loads that file and
exports those env vars into the ow-electron process for you, so `ow config` alone is enough.
Prefer to manage it yourself? Set `OW_CLI_EMAIL` + `OW_CLI_API_KEY` in your shell and they
take precedence. Run `npm run dev:check` to confirm credentials resolve before
launching. (If you only ran `ow config` and GEP still won't attach, that env-vs-file gap was
almost certainly the cause.)

**Forcing Dev Mode on (npm run start:dev).** Normally the app respects the Settings toggle
for Dev Mode on/off. If you want to force Dev Mode on for just this launch — say, you've
turned it off in Settings but want to verify your credentials anyway, or you always want
dev-mode confidence without visiting Settings — use `npm run start:dev` instead of `npm start`.
The same authentication flow runs; it just bypasses the persisted toggle for that one session.

Once that's done, launch normally (`npm start`) with Overwatch running. Watch the status
bar's live-feed indicator (No game → Connected-waiting → Receiving data) and the Logs
screen (Debug detail on) for `gep package ready` / `game-detected`. If GEP attaches but
Overwatch isn't in the supported-games list, that's a Console-side registration gap, not
a Dev Mode problem — `src/main/gep.ts`'s `logSupportedGames()` diagnostic calls this out
explicitly in the log.

**Troubleshooting — GEP never loads (`invalid verification` / no `gep package ready`).**

The status bar now shows a **Dev mode** badge when authentication succeeds, or a red **Dev mode failed**
badge (hover for the failure reason) when it doesn't. A failed authentication also prints a clear
line to the terminal you launched from — check there first before diving into logs.

If the badge stays hidden or shows failed, ow-electron's own package-manager log is the next stop:
`%APPDATA%/ow-electron/<app-uid>/logs/owpm.log` (also echoed to the `npm start` terminal).
`[SECURITY] Dev credentials rejected (401)` → `closing package manager: 'invalid
verification'` means the credentials *reached* Overwolf and were **rejected** — the local
`ow config` / env-var wiring is fine, the credentials themselves aren't accepted. Common causes:
1. **A dev key where the API key belongs, or an expired dev key.** Dev keys are deprecated and
   can't be renewed. Create an API key in the Console (Profile → API Keys), run `ow config`, and
   check that `npm run dev:check` reports `(api key: …)`. A dev key typed into the `apiKey`
   slot of `~/.ow-cli/credentials` is sent as `OW_CLI_API_KEY` and rejected.
2. **Stale/incorrect API key** — regenerate it (Console → Profile → API Keys → "Revoke and
   get new API key") and re-run `ow config`; regenerating a key invalidates the previous one,
   so an old value left in `~/.ow-cli/credentials` will 401.
3. **Account/app not yet approved for dev-mode gaming packages** — if credentials are the right
   type and still 401, dev tooling access hasn't been granted. Overwolf grants gaming-package
   (GEP) access once the app idea is approved and the account is whitelisted (see
   [Status](../../README.md)); contact your Overwolf DevRel.

## Dev environment flags

All read at startup in [`src/main/index.ts`](../../src/main/index.ts) and
[`src/main/config/appConfig.ts`](../../src/main/config/appConfig.ts):

| Flag | Effect |
|------|--------|
| `OW_SYNC_SIMULATE=1` (or `--simulate`) | Feeds one synthetic competitive match through the *real* pipeline shortly after launch. Match IDs are prefixed `SIM-`. |
| `OW_SYNC_RECORD=1` | Records the live GEP stream to `userData/recordings/*.jsonl`. |
| `OW_SYNC_REPLAY=<file>` | Replays a recorded `.jsonl` through the pipeline at (capped) real-time speed — exercise match start/stop without the game. |
| `OW_SYNC_SENSOR=gep\|counterwatch` | Chooses the data sensor (see [architecture](02-architecture.md#the-two-sensors)). |
| `OW_SYNC_FILTER=<LogFilter>` | Overrides which game types get tracked (e.g. `Competitive`). |
| `NOTION_TOKEN=<token>` | Dev override for the Notion token — beats the encrypted token file. |
| `--hidden` | Start minimized to tray (used by auto-launch). |

Record once while you play, then replay forever — that's the intended way to debug the
live pipeline.

## Where the app keeps its data

Everything lives in a **data folder** — by default under Electron's `userData`
directory (`%APPDATA%/ow.vantage/data/` on Windows), but the user can point it
elsewhere. On first launch (before the demo-data prompt) Vantage asks where to keep
its data: the default folder, preselected, or a folder picked via the native dialog,
validated as creatable and writable. Pointing it at a folder that already holds
Vantage data (say, a OneDrive backup from another machine) **adopts** that data
as-is rather than overwriting or migrating it — no copy, no delete of either side.
Existing installs updating to this version keep their current location with no
prompt. The same choose/adopt flow is available later from *Settings → Data
storage*, which relocates every file with a copy-verify-then-delete guarantee (see
[`src/store/dataMigration.ts`](../../src/store/dataMigration.ts)).

```
<data folder>/             # default: userData/data/, or wherever the user pointed it
├── history.db             # every tracked game, SQLite (see src/store/history.ts)
├── history.json           # legacy pre-SQLite backup, imported once then left frozen
├── manual.json            # authored improvement targets
├── outbox.json            # Notion export dedupe + retry queue
├── rankAnchors.json       # per-(account, role) "this is my rank now" anchors
└── masterData.json        # user overrides to the hero/map/season catalog

userData/
├── data/                  # (see above, unless relocated)
├── recordings/            # OW_SYNC_RECORD output (.jsonl)
├── notion-token.bin       # Notion token, encrypted via Electron safeStorage
└── config.local.json      # user config overrides (merged over appsettings.json,
                            #   includes the chosen data-folder path)
```

`history.db` is the live, queryable store — a legacy `history.json` (if present from
before the SQLite migration) is imported once on first launch and then kept
untouched as a frozen backup; it is never written to or read from again. None of
this is ever committed — tokens and user data stay on the machine (guardrails 2 and
5 in [`CLAUDE.md`](../../CLAUDE.md)).

## A good first hour

1. `npm install && npm test && npm run typecheck` — confirm a green baseline.
2. `npm run preview` — click through every screen against sample data.
3. `npm start` then `OW_SYNC_SIMULATE=1 npm start` — see the real shell, tray, and a
   simulated match landing in history.
4. Read [02 — Architecture](02-architecture.md) with
   [`src/main/index.ts`](../../src/main/index.ts) open next to it.
