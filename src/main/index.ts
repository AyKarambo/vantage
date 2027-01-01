import { app, shell, dialog } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  loadConfig, saveLocalConfig, saveLocalUiConfig, saveLocalAccounts, getNotionToken, userConfigPath,
  type AppConfig,
} from './config';
import { NotionRuntime } from './notionRuntime';
import { OutboxStore } from '../store/outbox';
import { HistoryStore, DB_FILE } from '../store/history';
import { migrateJsonHistory } from '../store/historyMigration';
import { resolveDataDir } from '../store/historyLocation';
import { migrateDataFolder, type DataMigrationStores } from '../store/dataMigration';
import { ManualStore } from '../store/manualLog';
import { RankAnchorStore } from '../store/rankAnchors';
import { PlacementStore } from '../store/placements';
import { CheckInStore } from '../store/checkIns';
import { FriendStore } from '../store/friends';
import { MasterDataStore } from '../store/masterData';
import { jsonFiles } from '../store/jsonFiles';
import { fetchOverfast } from './masterDataUpdate';
import { fetchServiceStatus } from './statusFeed';
import { createGepServicePoller } from './gepServicePoller';
import { decideGepNotification, decideOutdatedNotification, nextNotifyBaseline, type ServiceStatus } from '../core/gepService';
import { decideSilentNotification, type GepHealthState } from '../core/gepHealth';
import { DEFAULT_MASTER_DATA, makeMapMode, mergeMasterData } from '../core/masterData';
import { GepService, type GepStatus } from './gep';
import { MatchAggregator } from '../core/matchAggregator';
import type { GepMessage } from '../core/model';
import { generateSampleGames } from '../core/sampleData';
import { computeDevModeAttempted, hasDevCredentials, decideDevModeAuthStrategy } from '../core/devMode';
import { clampZoom } from '../core/zoom';
import { createDevModeAuthMonitor } from './devModeAuthMonitor';
import { resolveMapId } from '../core/resolvers/mapId';
import { UNKNOWN_ACCOUNT, recoverableAccount } from '../core/accountsManage';
import { safeReadiness } from '../core/readiness';
import { parseProTier, resumeActivation } from '../core/entitlement';
import { createEntitlementService } from './entitlement/service';
import { noneSource } from './entitlement/source';
import { developerSource, hasDeveloperKey } from './entitlement/developerKey';
import { currentSession } from '../core/analytics';
import { isCompetitive } from '../core/matchFilter';
import { NOTION_IMPROVEMENT_TARGET_ID } from '../core/targets';
import type { NetErrorKind } from '../core/netError';
import { CounterwatchReader } from './counterwatch';
import { DashboardWindow } from './dashboard';
import { APP_USER_MODEL_ID } from './appId';
import { createMatchPipeline } from './matchPipeline';
import { MatchCheckpointStore } from '../store/matchCheckpoint';
import { createDataProvider } from './dataProvider';
import { createEventHub, type AppEvents } from './events';
import { createMcpBridge } from './mcp';
import { createLogger, type Logger } from './logger';
import { createGepStatusMonitor } from './gepStatusMonitor';
import { createLiveMatchMonitor } from './liveMatchMonitor';
import { OverlayService } from './overlay/overlayService';
import { isValidHotkey, overlayMayShow } from '../core/overlay';
import { EVENT_CHANNELS, type DataLocation, type DataLocationResult } from '../shared/contract';
import { TrayController, type TrayHandlers } from './tray';
import { setAutoLaunch } from './autolaunch';
import { runSimulation } from './simulate';
import { GepRecorder, readRecording, replayRecording } from './recorder';

/**
 * THE composition root of the main process: all wiring lives here; modules
 * receive dependencies, they never construct them. Owns the single-instance
 * lock, constructs every concrete service, feeds the factories (match pipeline,
 * data provider), picks the sensor, and starts the dev simulate/replay paths.
 */

/**
 * Network/API failure kinds (`core/netError.ts`) that must NOT ambush the user
 * with a native OS toast: these mean the transport never got a real answer
 * (offline, timed out, or the remote service itself being down) — not an app
 * fault, and in particular not something someone who simply launched offline
 * should see fired at them ~2s after opening the app (the reported bug,
 * AC-5). `auth`/`notFound`/an unclassified kind still toast: those are real,
 * actionable outcomes (a denied/missing configuration, or something this
 * runtime couldn't classify) worth surfacing immediately, not a transport
 * hiccup that resolves itself once the connection comes back.
 */
const SILENT_NET_ERROR_KINDS: ReadonlySet<NetErrorKind> = new Set(['offline', 'timeout', 'server']);

/**
 * Whether an `onError` failure of this classified kind should surface as a
 * native OS toast (policy decision kept here, at the composition root — see
 * the module doc above). Exported so the rule itself is unit-testable
 * without booting Electron.
 */
export function shouldToastNetError(kind: NetErrorKind | undefined): boolean {
  return !kind || !SILENT_NET_ERROR_KINDS.has(kind);
}

// Single instance: a second launch just focuses the existing one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId(APP_USER_MODEL_ID);
  app.on('window-all-closed', () => {}); // tray app — keep running with no windows
  app.whenReady().then(main).catch((err: unknown) => console.error('startup failed', err));
}

function main(): void {
  let config = loadConfig();

  // Subsystems publish here and never reach for the window or the tray, which
  // subscribe once they exist; whatever is emitted before then has no listener.
  const events = createEventHub<AppEvents>();

  // The release log exists before everything else so every subsystem can be
  // wired to it.
  const log = createLogger({
    dir: path.join(app.getPath('userData'), 'logs'),
    getSecrets: () => [getNotionToken() ?? ''].filter(Boolean),
    onEntry: (e) => events.emit('onLogEntry', e),
    mirrorToConsole: !app.isPackaged,
  });
  log.info('main', 'Vantage started', { version: app.getVersion(), sensor: config.sensor });
  // Monitor (not handler): logs fatal errors without changing crash semantics.
  process.on('uncaughtExceptionMonitor', (err) => {
    log.error('main', 'uncaughtException', { error: String(err?.stack ?? err) });
  });
  process.on('unhandledRejection', (reason) => {
    log.error('main', 'unhandledRejection', {
      error: String(reason instanceof Error ? reason.stack ?? reason.message : reason),
    });
  });

  const defaultDataDir = path.join(app.getPath('userData'), 'data');

  // The data folder is user-configurable (default <userData>/data) so it can
  // sit in a cloud-synced folder for backup. `dataDir` is mutable: a Settings
  // change or a first-run choice repoints it (and every store below) without
  // restarting the process. If a configured folder can't be opened, fail loud
  // rather than silently creating a second, empty database.
  let dataDir = resolveDataDir(config.dataFolder, defaultDataDir);

  // Backfill for installs that used the legacy `historyDbFolder` ("move
  // history DB" feature): that setting only ever relocated history.db, so its
  // manual.json/outbox.json/rankAnchors.json/history.json still
  // sit in the default userData/data dir. Once `dataFolder`/`historyDbFolder`
  // resolves every store (including the side-stores) to that legacy folder,
  // those files would silently look empty/missing there. One-time, idempotent,
  // per-file: move whatever's missing at `dataDir` but present at
  // `defaultDataDir` over, before any store constructs and reads/creates them.
  if (dataDir !== defaultDataDir) backfillLegacySideStores(defaultDataDir, dataDir, log);

  const outbox = new OutboxStore(jsonFiles(dataDir));

  let history: HistoryStore;
  try {
    history = new HistoryStore(dataDir);
  } catch (err) {
    log.error('store', 'failed to open history database', { dir: dataDir, error: String(err) });
    if (dataDir !== defaultDataDir) {
      dialog.showMessageBoxSync({
        type: 'error',
        title: 'Vantage — history database unavailable',
        message: 'Your Vantage match-history folder is unavailable.',
        detail: `Could not open the database in:\n${dataDir}\n\nIf this is a synced folder (OneDrive/Dropbox), reconnect it and restart Vantage. Vantage won't start, to avoid creating a second empty database and appearing to lose your history.`,
      });
      app.quit();
      return;
    }
    throw err;
  }
  // One-time import of a pre-SQLite history.json — kept frozen as a backup. The
  // legacy file always lived in the default data dir, wherever the DB is now.
  migrateJsonHistory(history, path.join(dataDir, 'history.json'));
  // One-time, idempotent backfill of existing rows now that the resolvers exist:
  //  - re-resolve numeric GEP map ids to names (e.g. "1207" → "Nepal", "4140" →
  //    "Neon Junction") and fold the legacy "Neon Junktion" spelling; and
  //  - re-attribute legacy `account: 'Unknown'` rows whose captured local roster
  //    BattleTag now maps to a configured account (Feedback F1) — only pre-#129
  //    rows that still carry a local roster tag; the rest stay Unknown.
  // A re-run rewrites nothing.
  const backfilled = history.reresolve((g) => ({
    map: resolveMapId(g.map),
    account: g.account === UNKNOWN_ACCOUNT ? recoverableAccount(g.roster, config.accounts) : undefined,
  }));
  if (backfilled) log.info('store', 'backfilled map names / recovered Unknown rows', { rows: backfilled });

  // First-run detection is config-driven, not file-existence: HistoryStore's
  // constructor above already created history.db in dataDir, so a "does
  // history.db exist" check would always be true and the prompt would never
  // fire. `dataFolder`/legacy `historyDbFolder` is only ever persisted once the
  // user has made (or accepted) a choice, so its absence plus an empty store is
  // the correct, self-clearing signal (Decision C.5). Mutable: the first-run
  // picker clears it explicitly once a choice is persisted, even when the
  // choice is "keep the default" — so it never re-triggers.
  let firstRunNeedsDataChoice =
    config.dataFolder === undefined && config.historyDbFolder === undefined && history.count() === 0;

  const manual = new ManualStore(jsonFiles(dataDir));
  // One-time, idempotent migration (Decision B.3): the pre-batch importer used
  // to seed a *visible* "Improvement Target" authored target so Notion-imported
  // grades had somewhere to render. That's gone (B2 keeps it hidden bookkeeping
  // only) — remove the stale seeded target by id. Matching by id (not name)
  // means a user-authored target that merely shares the name survives, along
  // with its grades; `removeTarget` is a no-op once the seeded target is gone.
  manual.removeTarget(NOTION_IMPROVEMENT_TARGET_ID);
  const rankAnchors = new RankAnchorStore(jsonFiles(dataDir));
  const placements = new PlacementStore(jsonFiles(dataDir));
  const checkIns = new CheckInStore(jsonFiles(dataDir));
  const friends = new FriendStore(jsonFiles(dataDir));
  const masterDataStore = new MasterDataStore(jsonFiles(dataDir));
  // Effective (defaults ⊕ overrides) map views for the Notion Maps seed (all maps)
  // and the sample generator's competitive pool (active only).
  const allMapNames = (): string[] =>
    mergeMasterData(DEFAULT_MASTER_DATA, masterDataStore.all()).maps.map((m) => m.name);
  const activeMapNames = (): string[] =>
    mergeMasterData(DEFAULT_MASTER_DATA, masterDataStore.all()).maps.filter((m) => m.isActive).map((m) => m.name);
  // The aggregator times a match's played minutes per game mode (setup locks
  // differ by mode), resolved through the user's map catalog so a map they
  // added or re-classified in Settings → Master Data is timed as that mode,
  // not as Unknown. Read at call time: the catalog can change mid-session.
  const aggregator = new MatchAggregator(undefined, {
    mapModeOf: (map) => makeMapMode(mergeMasterData(DEFAULT_MASTER_DATA, masterDataStore.all()).maps)(map),
  });
  // The match in progress survives an app restart: a checkpoint left by the
  // last run is held until GEP names the running match, and adopted only if it
  // is the same one (by the game's own match_id).
  const matchCheckpoints = new MatchCheckpointStore(jsonFiles(app.getPath('userData'), { compact: true }));
  aggregator.armResume(matchCheckpoints.load());
  const iconPath = path.join(app.getAppPath(), 'assets', 'tray.png');

  // The migration executor repoints every store at once.
  const migrationStores = (): DataMigrationStores => ({
    history,
    manualLog: manual,
    outbox,
    rankAnchors,
    placements,
    checkIns,
    friends,
    masterData: masterDataStore,
  });

  /** True iff `dir` already holds a Vantage history database. */
  function hasExistingData(dir: string): boolean {
    try {
      return fs.existsSync(path.join(dir, DB_FILE));
    } catch {
      return false;
    }
  }

  /** Run (or plan) a data-folder change and, on success, repoint `dataDir`. */
  function applyDataFolder(folder: string, adopt: boolean): DataLocationResult {
    const target = path.resolve(folder);
    const result = migrateDataFolder({
      fromDir: dataDir,
      toDir: target,
      stores: migrationStores(),
      adopt,
      persistFolder: (dir) => saveLocalConfig({ dataFolder: dir }),
    });
    if (!result.ok) return { ok: false, error: result.error ?? 'Data folder change failed.' };
    config = loadConfig();
    dataDir = target;
    firstRunNeedsDataChoice = false;
    log.info('store', result.adopted ? 'data folder adopted' : 'data folder migrated', { dir: dataDir });
    return {
      ok: true,
      changed: true,
      location: currentDataLocation(),
      ...(result.leftovers ? { leftovers: result.leftovers } : {}),
    };
  }

  /** First-run "keep the default folder" choice: nothing to move, but the
   *  choice must still be persisted explicitly so the first-run flag
   *  self-clears (Decision C.5) and never re-prompts on a later launch. */
  function keepDefaultDataFolder(): DataLocationResult {
    saveLocalConfig({ dataFolder: dataDir });
    config = loadConfig();
    firstRunNeedsDataChoice = false;
    return { ok: true, changed: false, location: currentDataLocation() };
  }

  function currentDataLocation(): DataLocation {
    return { folder: dataDir, isDefault: dataDir === defaultDataDir };
  }

  /** Native folder picker shared by the Settings "Change…" flow and first run. */
  async function pickDataFolder(): Promise<string | undefined> {
    const res = await dialog.showOpenDialog({
      title: 'Choose the Vantage data folder',
      // Electron 43+ otherwise opens in Downloads; start where the data lives now.
      defaultPath: dataDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return undefined;
    return res.filePaths[0];
  }

  /**
   * Native file picker for the Settings → Data "Import from file" action:
   * returns the parsed JSON of the chosen file, or `undefined` when cancelled.
   * Read/parse failures throw — the provider turns them into an error result.
   */
  async function pickImportFile(): Promise<unknown | undefined> {
    const res = await dialog.showOpenDialog({
      title: 'Choose a Vantage import file',
      properties: ['openFile'],
      filters: [{ name: 'Vantage import', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths.length) return undefined;
    return JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
  }

  /**
   * Native save dialog for "Report a bug" → export debug log: writes `contents`
   * verbatim to wherever the user picks and nowhere else. Cancelling returns
   * `undefined` and writes nothing — there is no automatic upload path
   * (guardrail 5, local-first).
   */
  async function saveTextFile(
    defaultName: string,
    contents: string,
    opts: { title?: string; filterName?: string; extensions?: string[] } = {},
  ): Promise<string | undefined> {
    const res = await dialog.showSaveDialog({
      title: opts.title ?? 'Save debug log',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: opts.filterName ?? 'Text log', extensions: opts.extensions ?? ['txt'] }],
    });
    if (res.canceled || !res.filePath) return undefined;
    await fs.promises.writeFile(res.filePath, contents, 'utf8');
    return res.filePath;
  }

  const notion = new NotionRuntime({
    outbox,
    config: () => config,
    reloadConfig: () => (config = loadConfig()),
    // Unfiltered history — NotionRuntime.status() counts the competitive games
    // that still need syncing (never-exported / changed-since-export) itself.
    historyGames: () => history.all(),
    importedMatches: () => history.importedCount('notion'),
    onTokenState: (tokenSet) => tray.setState({ tokenSet }),
    onError: (title, body, kind) => {
      log.error('notion', `${title}: ${body}`);
      // A transport failure (offline/timed out/remote down) is not an app
      // fault — toasting it would ambush someone who simply launched offline
      // (the reported AC-5 bug). Every other case, including an unclassified
      // error, still toasts, exactly as before this fix.
      if (shouldToastNetError(kind)) tray.notifyError(title, body);
    },
    onSyncProgress: (done, total) => events.emit('onSyncProgress', { done, total }),
    // Read live on every export: the user's own authored targets, active AND
    // archived — same "visible in-app" semantics `buildTargets` uses for the
    // dashboard's Targets library (everything except the hidden Notion
    // bookkeeping id). Archived targets still count because they keep their
    // accrued grades and still render (behind Restore) — only the bookkeeping
    // id is never a real, user-facing target.
    authoredTargetIds: () =>
      new Set(manual.targets().filter((t) => t.id !== NOTION_IMPROVEMENT_TARGET_ID).map((t) => t.id)),
    // The same visible authored targets WITH their rules, so measured (⚡) targets
    // can be auto-graded from each match's stats and folded into the exported
    // Improvement Target aggregate — matching the in-app numbers.
    authoredTargets: () =>
      manual.targets().filter((t) => t.id !== NOTION_IMPROVEMENT_TARGET_ID),
    // The live partial-credit margin, so a measured grade folded into the export
    // matches the in-app one even after the user tunes the margin.
    authoredPartialMargin: () => config.grading.partialMargin,
    // Seed a freshly auto-created Maps DB with ALL effective maps (active + inactive)
    // so historical matches on any map still relate to a page (spec AC 32).
    mapNames: allMapNames,
  });

  // GEP's getInfo(), bound once the GEP service exists (gep sensor only) — the
  // pipeline probes it at match_start when the lobby's party count was missed.
  let probeGepInfo: () => Promise<unknown> = () => Promise.resolve(null);
  // The in-game quick-log overlay (Overwolf's overlay package); only exists with the GEP sensor.
  let overlay: OverlayService | undefined;
  let gepAttached = false;
  const pipeline = createMatchPipeline({
    history,
    aggregator,
    getConfig: () => config,
    notify: (title, body) => tray.notify(title, body),
    log: log.adapter('pipeline'),
    // Read lazily: the entitlement service is built further down, before any match can arrive.
    trainingAllowed: () => dataProvider.proAccess().full,
    // Tell the renderer which account a newly recorded competitive match landed on
    // — drives the live dashboard refresh and the F4 account auto-switch.
    onGameLogged: (payload) => events.emit('onGameLogged', payload),
    // The pending ("needs result") set changed, so an open Review screen re-fetches.
    onPendingChanged: (payload) => events.emit('onPendingChanged', payload ?? {}),
    probeInfo: () => probeGepInfo(),
    // Read per match so a friend tagged mid-session labels the very next game.
    friendKeys: () => friends.keys(),
    checkpoints: matchCheckpoints,
  });

  // The in-progress match: the same GEP stream the pipeline consumes, folded
  // for READING rather than writing (the pipeline emits only at match end).
  const liveMatchMonitor = createLiveMatchMonitor({
    publish: (p) => events.emit('onLiveMatch', p),
    // Read per publish, never captured, so the Settings toggle applies at once.
    killFeedEnabled: () => config.ui.liveKillFeed,
  });

  // Truthful connection indicator: folds GEP signals into the four-state
  // health model and fans changes out to the window, tray, and log.
  const statusMonitor = createGepStatusMonitor({
    sensor: config.sensor === 'gep' ? 'gep' : 'counterwatch',
    log: (scope, message, fields) => log.info(scope, message, fields),
    publish: (p) => events.emit('onGepStatus', p),
  });

  // Dev-mode auth: a one-shot, runtime-verified confirmation that ow-electron
  // actually authenticated with the injected dev credentials — not just that
  // they were present in the env (see core/devMode.ts's doc comments). Resolves
  // at most once per process run; wiring for *how* it resolves lives further
  // down, independent of `config.sensor` (see the comment there for why).
  const devModeAttempted = computeDevModeAttempted({ packaged: app.isPackaged, env: process.env });
  const devModeAuthMonitor = createDevModeAuthMonitor({
    attempted: devModeAttempted,
    log: (scope, message, fields) => log.info(scope, message, fields),
    publish: (p) => events.emit('onDevModeAuthStatus', p),
  });

  // Vantage Pro (#337). Release builds have no purchase source yet (the
  // Overwolf/Tebex one waits on DevRel) and resolve to free; OW_PRO_SIMULATE
  // drives the tier in dev. The cache lives in userData (per machine), and the
  // source is the only thing that may ever talk to the network for it.
  // Unpackaged dev runs get the developer tier override (Settings › Developer);
  // OW_PRO_SIMULATE picks the tier it starts on. It sits on top of the real
  // cache and never writes it, so turning it off restores the real state.
  // A valid `<userData>/developer.key` grants permanent Pro in any build,
  // checked offline against a hash (no dev UI, no network).
  const devTools = !app.isPackaged;
  const entitlement = createEntitlementService({
    source: hasDeveloperKey(app.getPath('userData')) ? developerSource : noneSource,
    doc: jsonFiles(app.getPath('userData'))('entitlement.json'),
    devOverrides: devTools,
    initialOverride: devTools ? parseProTier(process.env.OW_PRO_SIMULATE) : undefined,
    onChange: () => events.emit('onDataChanged', undefined),
    onResume: (lapsedSince, resumedAt) =>
      manual.shiftActivations((at) => resumeActivation(at, lapsedSince, resumedAt)),
    log: (message, fields) => log.info('pro', message, fields),
  });
  void entitlement.refresh();
  // Re-check every few hours (so a running Pro app never coasts into the
  // offline grace), and look each minute for a tier change time alone caused —
  // a trial or grace period ending mid-session refreshes the open windows.
  setInterval(() => void entitlement.refresh(), 6 * 60 * 60_000).unref();
  setInterval(() => entitlement.tick(), 60_000).unref();

  const dataProvider = createDataProvider({
    history,
    manual,
    entitlement,
    devTools,
    rankAnchors,
    placements,
    checkIns,
    friends,
    masterDataStore,
    fetchMasterDataUpdate: () => fetchOverfast(config.masterData.overfastBaseUrl),
    notion,
    getConfig: () => config,
    persistAccounts: (accounts) => {
      saveLocalAccounts(accounts);
      config = loadConfig();
    },
    importFile: { pick: pickImportFile },
    persistConfig: (patch) => saveLocalConfig(patch),
    recordGame: (game) => pipeline.recordGame(game),
    resolvePending: (matchId, result, queue) => pipeline.resolvePending(matchId, result, queue),
    dismissPending: (matchId) => pipeline.dismissPending(matchId),
    notify: (title, body) => tray.notify(title, body),
    // Any write that moves the dashboard — including the MCP server's, which
    // reach no renderer callback of their own.
    announceChange: () => events.emit('onDataChanged', undefined),
    // Demo season draws only from the active competitive pool (spec AC 24).
    sampleGames: () => generateSampleGames(180, 42, activeMapNames()),
    logger: log,
    // Same source fed to the logger's own redaction — a registered Notion
    // token is stripped from an exported log bundle too.
    getSecrets: () => [getNotionToken() ?? ''].filter(Boolean),
    gepStatus: () => statusMonitor.current(),
    devModeAuthStatus: () => devModeAuthMonitor.current(),
    appSettings: {
      get: () => ({
        closeToTray: config.ui.closeToTray,
        // Display the persisted intent, not the OS read-back. On an unpackaged /
        // dev Windows build, getLoginItemSettings().openAtLogin does not reliably
        // reflect a value just written by setLoginItemSettings, which made the
        // toggle look "dead" (it re-painted with the stale old value).
        runAtLogin: config.runAtLogin,
        demoPreference: config.ui.demoPreference,
        devMode: config.ui.devMode,
        gepNotifications: config.ui.gepNotifications,
        liveKillFeed: config.ui.liveKillFeed,
        liveRoundStats: config.ui.liveRoundStats,
        autoSwitchToLive: config.ui.autoSwitchToLive,
        autoSwitchToReview: config.ui.autoSwitchToReview,
        scrimDetection: config.ui.scrimDetection,
        lastSeenVersion: config.ui.lastSeenVersion,
        mcpEnabled: config.ui.mcpEnabled,
        overlayEnabled: config.ui.overlayEnabled,
        overlayHotkey: config.ui.overlayHotkey,
        uiZoom: config.ui.uiZoom,
      }),
      apply: (patch) => {
        if (patch.closeToTray !== undefined) {
          saveLocalUiConfig({ closeToTray: patch.closeToTray });
          config = loadConfig();
        }
        if (patch.runAtLogin !== undefined) {
          setAutoLaunch(patch.runAtLogin);
          saveLocalConfig({ runAtLogin: patch.runAtLogin });
          config = loadConfig();
          tray.setState({ autoLaunch: patch.runAtLogin });
        }
        if (patch.demoPreference !== undefined) {
          saveLocalUiConfig({ demoPreference: patch.demoPreference });
          config = loadConfig();
        }
        // Dev Mode is a next-launch preference the launcher (scripts/ow-dev.mjs)
        // reads; persisting it here is enough — no live process change.
        if (patch.devMode !== undefined) {
          saveLocalUiConfig({ devMode: patch.devMode });
          config = loadConfig();
        }
        if (patch.gepNotifications !== undefined) {
          saveLocalUiConfig({ gepNotifications: patch.gepNotifications });
          config = loadConfig();
        }
        // The live-match monitor reads this on every publish, so switching the
        // kill feed off stops it crossing the bridge from the next push on —
        // no restart, and nothing to filter out on the renderer side.
        if (patch.liveKillFeed !== undefined) {
          saveLocalUiConfig({ liveKillFeed: patch.liveKillFeed });
          config = loadConfig();
        }
        // Pure renderer choice: every live push already carries both the
        // whole-match and the current-round numbers.
        if (patch.liveRoundStats !== undefined) {
          saveLocalUiConfig({ liveRoundStats: patch.liveRoundStats });
          config = loadConfig();
        }
        // Pure preference: the renderer reads it when a match start arrives, so
        // persisting it is enough — nothing in main reacts to it.
        if (patch.autoSwitchToLive !== undefined) {
          saveLocalUiConfig({ autoSwitchToLive: patch.autoSwitchToLive });
          config = loadConfig();
        }
        if (patch.autoSwitchToReview !== undefined) {
          saveLocalUiConfig({ autoSwitchToReview: patch.autoSwitchToReview });
          config = loadConfig();
        }
        // Read by the match pipeline when a custom game ends — nothing else to restart.
        if (patch.scrimDetection !== undefined) {
          saveLocalUiConfig({ scrimDetection: patch.scrimDetection });
          config = loadConfig();
        }
        if (patch.lastSeenVersion !== undefined) {
          saveLocalUiConfig({ lastSeenVersion: patch.lastSeenVersion });
          config = loadConfig();
        }
        // The MCP endpoint starts/stops live: unlike Dev Mode (a launcher
        // concern resolved at start-up) this is a running-process resource, so
        // switching it off must actually close the pipe now, not next launch.
        if (patch.mcpEnabled !== undefined) {
          saveLocalUiConfig({ mcpEnabled: patch.mcpEnabled });
          config = loadConfig();
          events.emit('mcpEnabled', config.ui.mcpEnabled);
        }
        // The overlay registers with / unregisters from Overwolf live. A hotkey that
        // isn't a valid combination (the Settings capture can't produce one) is dropped.
        if (patch.overlayEnabled !== undefined) {
          saveLocalUiConfig({ overlayEnabled: patch.overlayEnabled });
          config = loadConfig();
        }
        if (patch.overlayHotkey !== undefined && isValidHotkey(patch.overlayHotkey)) {
          saveLocalUiConfig({ overlayHotkey: patch.overlayHotkey });
          config = loadConfig();
        }
        if (patch.overlayEnabled !== undefined || patch.overlayHotkey !== undefined) overlay?.apply();
        // Text-size zoom (W7) — a running-window resource like mcpEnabled
        // above: applied to the live webContents now, not just next launch.
        // Clamped here too (not just in the renderer) since this is the one
        // path every caller — Settings select or the Ctrl+=/- shortcuts —
        // actually goes through.
        if (patch.uiZoom !== undefined) {
          const clamped = clampZoom(patch.uiZoom);
          saveLocalUiConfig({ uiZoom: clamped });
          config = loadConfig();
          events.emit('uiZoom', clamped);
        }
        return {
          closeToTray: config.ui.closeToTray,
          runAtLogin: config.runAtLogin,
          demoPreference: config.ui.demoPreference,
          devMode: config.ui.devMode,
          gepNotifications: config.ui.gepNotifications,
          liveKillFeed: config.ui.liveKillFeed,
          liveRoundStats: config.ui.liveRoundStats,
          autoSwitchToLive: config.ui.autoSwitchToLive,
          autoSwitchToReview: config.ui.autoSwitchToReview,
          scrimDetection: config.ui.scrimDetection,
          lastSeenVersion: config.ui.lastSeenVersion,
          mcpEnabled: config.ui.mcpEnabled,
          overlayEnabled: config.ui.overlayEnabled,
          overlayHotkey: config.ui.overlayHotkey,
          uiZoom: config.ui.uiZoom,
        };
      },
    },
    appInfo: () => ({
      version: app.getVersion(),
      supportEmail: 'timo.seikel@gmail.com',
      electron: process.versions.electron ?? '',
      chromium: process.versions.chrome ?? '',
      node: process.versions.node,
      v8: process.versions.v8,
      platform: process.platform,
      osRelease: os.release(),
      packaged: app.isPackaged,
      // Truthful dev-mode read: true only once ow-electron has actually
      // CONFIRMED the injected dev credentials authenticated (not merely that
      // they were present at launch) — see core/devMode.ts + devModeAuthMonitor.ts.
      devMode: devModeAuthMonitor.current().outcome === 'confirmed',
      // Synchronous launch-time fact — see AppInfo.devModeAttempted's doc comment
      // for why Settings needs this rather than the (async, resolves-later) devMode.
      devModeAttempted,
      // The loaded GEP package version (from the live status snapshot); '' until
      // the package reports ready. Changes when Overwolf ships a fix.
      gepPackageVersion: statusMonitor.current().gepPackageVersion ?? '',
      // W4 — packaged builds ship stdio.js under resourcesPath via the
      // `extraResources` mapping in package.json; the dev build runs it
      // straight out of dist/.
      mcpBridgePath: app.isPackaged
        ? path.join(process.resourcesPath, 'mcp', 'stdio.js')
        : path.join(app.getAppPath(), 'dist', 'mcp', 'stdio.js'),
    }),
    openExternal: (url) => shell.openExternal(url),
    saveTextFile,
    // Apply a staged GEP package fix by restarting the app — Overwolf installs
    // downloaded packages on launch. Only ever called from the user's explicit
    // "restart to apply" click (never automatic).
    applyGepUpdate: () => { app.relaunch(); app.exit(0); },
    dataLocation: {
      get: () => ({ ...currentDataLocation(), ...(firstRunNeedsDataChoice ? { needsFirstRunChoice: true } : {}) }),
      choose: async (): Promise<DataLocationResult> => {
        const chosen = await pickDataFolder();
        if (!chosen) return { ok: true, location: currentDataLocation(), changed: false };
        const target = path.resolve(chosen);
        if (target === dataDir) return { ok: true, location: currentDataLocation(), changed: false };
        if (hasExistingData(target)) {
          // Surface the PICKED folder, not the still-current one — the renderer's
          // confirm-adopt flow (settings.ts / dataLocationPrompt.ts) targets
          // whatever `location.folder` says, so returning the current folder here
          // made "adopt" a silent no-op that re-adopted the folder already in use.
          return { ok: true, location: { folder: target, isDefault: target === defaultDataDir }, changed: false, requiresAdopt: true };
        }
        return applyDataFolder(target, false);
      },
      set: async (input) => applyDataFolder(input.folder, input.adopt ?? false),
      chooseFirstRun: async (): Promise<DataLocationResult> => {
        const chosen = await pickDataFolder();
        if (!chosen) return keepDefaultDataFolder();
        const target = path.resolve(chosen);
        if (target === dataDir) return keepDefaultDataFolder();
        return applyDataFolder(target, hasExistingData(target));
      },
      // W3 — a convenience shortcut, same class as `openConfigFile` (tray.ts);
      // local-only, opens the CURRENT folder (reads the live `dataDir`
      // closure var, never a stale snapshot from when the provider was built).
      reveal: () => { void shell.openPath(dataDir); },
    },
  });

  // The MCP endpoint for an LLM coach (#174). Shares the SAME dataProvider the
  // renderer's IPC uses, so there is one writer and one source of truth. Opt-in
  // and default off — see UiConfig.mcpEnabled for why that's a security
  // property rather than a preference.
  const mcpBridge = createMcpBridge({
    provider: dataProvider,
    log: (message, fields) => log.info('mcp', message, fields),
  });
  events.on('mcpEnabled', (enabled) => void mcpBridge.setEnabled(enabled));
  void mcpBridge.setEnabled(config.ui.mcpEnabled);
  // Close the pipe on the way out rather than relying on process teardown, so a
  // restart never races a still-bound stale endpoint.
  app.on('will-quit', () => void mcpBridge.stop());

  const handlers: TrayHandlers = {
    onOpenDashboard: () => dashboard.open(),
    onToggleAutoLaunch: (enabled) => {
      setAutoLaunch(enabled);
      saveLocalConfig({ runAtLogin: enabled });
      tray.setState({ autoLaunch: enabled });
    },
    onImportToken: (token) => {
      notion.setToken(token);
    },
    onReloadConfig: () => {
      config = loadConfig();
      tray.notify('Config reloaded', 'Accounts and map aliases were re-read.');
    },
    onOpenGametracker: () => {
      if (config.notion.gametrackerUrl) void shell.openExternal(config.notion.gametrackerUrl);
    },
    onOpenConfig: () => tray.openConfigFile(userConfigPath(), configTemplate(config)),
    onOpenSupport: () => {
      void shell.openExternal('mailto:timo.seikel@gmail.com');
    },
    onQuit: () => {
      tray.destroy();
      app.quit();
    },
  };

  const tray = new TrayController(iconPath, handlers);
  const dashboard = new DashboardWindow(dataProvider, path.join(app.getAppPath(), 'assets', 'appicon.png'), {
    closeToTray: () => config.ui.closeToTray,
    savedBounds: () => config.ui.windowBounds,
    saveBounds: (windowBounds) => {
      saveLocalUiConfig({ windowBounds });
      config = loadConfig();
    },
    zoomFactor: () => config.ui.uiZoom ?? 1,
    hideOverlay: () => overlay?.close(),
  });
  events.on('uiZoom', (factor) => dashboard.setZoomFactor(factor));
  // Every renderer push goes out on its contract channel.
  // The overlay hears only that stored data changed (so its forms never show a stale inbox) —
  // never the live-match, status or log pushes.
  const OVERLAY_EVENTS = new Set<keyof typeof EVENT_CHANNELS>(['onGameLogged', 'onPendingChanged', 'onDataChanged']);
  for (const [event, channel] of Object.entries(EVENT_CHANNELS) as Array<[keyof typeof EVENT_CHANNELS, string]>) {
    events.on(event, (payload) => {
      dashboard.push(channel, payload);
      if (OVERLAY_EVENTS.has(event)) overlay?.push(channel, payload);
    });
  }
  // The tray reads three of them too.
  let prevService: ServiceStatus | null = null;
  let prevOutdated = false;
  let prevHealth: GepHealthState | null = null;
  events.on('onGepStatus', (p) => {
    tray.setHealth(p.state);
    // Notify on a service down/recovery transition (banner always shows; only the
    // toast is gated by the user's setting). prevService is tracked regardless, so
    // re-enabling mid-outage doesn't fire on a stale diff.
    const nextService: ServiceStatus | null = p.serviceStatus
      ? { level: p.serviceStatus, ...(p.serviceMessage ? { message: p.serviceMessage } : {}) }
      : null;
    if (config.ui.gepNotifications) {
      const note = decideGepNotification(prevService, nextService);
      if (note) tray.notify(note.title, note.body);
    }
    // Carry the last authoritative reading forward so a transient 'unknown' can't
    // mask a real down/recovery transition (nor re-fire on re-enable).
    prevService = nextNotifyBaseline(prevService, nextService);
    // Separately warn once when the loaded GEP package falls below Overwolf's
    // minimum — then Overwatch can't be seen at all ("No game" while it runs).
    const outdated = Boolean(p.gepOutdated);
    if (config.ui.gepNotifications) {
      const note = decideOutdatedNotification(prevOutdated, outdated, p.gepPackageVersion, p.gepMinVersion);
      if (note) tray.notify(note.title, note.body);
    }
    prevOutdated = outdated;
    // And once when an attached feed has stayed event-less (GEP's game plugin
    // failed to load): only a Vantage restart brings it back.
    if (config.ui.gepNotifications) {
      const note = decideSilentNotification(prevHealth, p.state);
      if (note) tray.notify(note.title, note.body);
    }
    prevHealth = p.state;
  });
  events.on('onGameLogged', (payload) => {
    // The tray's "This sitting" read (S5) — scoped to whichever account the
    // match just landed on, same gap threshold the dashboard's own Current
    // session card uses, so the two can never disagree.
    const scoped = history.all().filter((g) => g.account === payload.account);
    const session = currentSession(scoped, Date.now(), config.sessionSettings.gapMinutes);
    tray.setState({ session: session ? { wins: session.wins, losses: session.losses } : undefined });
  });
  events.on('onLiveMatch', (p) => {
    // The tray's "Live: …" read (S5) — outside the dashboard window is where
    // it's actually needed, since that's the one place a running match was
    // otherwise invisible.
    tray.setState({ live: p.live && p.startedAt ? { map: p.map, startedAt: p.startedAt } : undefined });
    // The overlay is a between-matches tool: a match starting closes it.
    if (p.live) overlay?.close();
  });
  statusMonitor.start();

  // Overwolf "front app" behaviour: relaunching the app (e.g. clicking its dock
  // icon while it's already running) must bring the window to the front.
  app.on('second-instance', () => dashboard.open());

  if (config.sensor === 'gep') {
    const gep = new GepService(config.overwatchGameId);
    probeGepInfo = () => gep.getActiveInfo();
    overlay = new OverlayService({
      overwatchGameId: config.overwatchGameId,
      enabled: () => config.ui.overlayEnabled,
      hotkey: () => config.ui.overlayHotkey,
      mayShow: () => overlayMayShow({
        enabled: config.ui.overlayEnabled, gepAttached, matchLive: liveMatchMonitor.snapshot().live,
      }),
      log: log.adapter('overlay'),
    });
    gep.on('message', pipeline.feed);
    gep.on('message', (msg: GepMessage) => statusMonitor.message(msg));
    gep.on('message', (msg: GepMessage) => liveMatchMonitor.message(msg));
    gep.on('status', (s: GepStatus) => {
      tray.setState({ status: statusText(s, history.count(), config.ui.demoPreference === 'on') });
      statusMonitor.setLastError(s.lastError);
      statusMonitor.setAttached(s.gameRunning && s.enabled);
      statusMonitor.setGepPackageVersion(s.gepVersion);
      statusMonitor.setUpdateStaged(Boolean(s.updateStaged));
      // Teed off the SAME signal the status indicator uses, so the live board
      // and the "match in progress" dot can never disagree. A game that
      // crashes or is alt-F4'd emits no match_end, so without this the board
      // would keep presenting a finished match as current.
      liveMatchMonitor.setAttached(s.gameRunning && s.enabled);
      gepAttached = s.gameRunning && s.enabled;
      // A held party size belongs to one game session: after Overwatch exits,
      // the next launch starts outside any party, and GEP only re-sends the
      // count when it changes — so a stale duo must not carry into it.
      if (!s.gameRunning) aggregator.clearPartyCount();
    });
    gep.on('log', log.adapter('gep'));

    // Poll Overwolf's public GEP service-status feed so an Overwatch-patch outage
    // (and its recovery) is surfaced authoritatively — not guessed from local
    // signals. Sends only the game id; makes no outage claim when unreachable.
    createGepServicePoller({
      fetchStatus: () => fetchServiceStatus(config.overwatchGameId),
      onStatus: (s) => statusMonitor.setServiceStatus(s),
      log: (scope, message, fields) => log.info(scope, message, fields),
    }).start();

    // Testing only: capture the live GEP stream to userData/recordings/*.jsonl so
    // a real session can be replayed later (OW_SYNC_REPLAY) without the game.
    if (process.env.OW_SYNC_RECORD === '1') {
      const recorder = new GepRecorder(path.join(app.getPath('userData'), 'recordings'));
      gep.on('message', (msg: GepMessage) => recorder.message(msg));
      gep.on('status', (s: GepStatus) => recorder.lifecycle(s.gameRunning ? 'game-running' : 'game-idle'));
      log.info('recorder', 'recording GEP session', { path: recorder.path });
    }
  } else {
    const cw = new CounterwatchReader();
    cw.on('match', (record) => pipeline.addMatch(record));
    cw.on('log', log.adapter('cw'));
    cw.start();
  }

  // Dev-mode auth verification — deliberately OUTSIDE the `config.sensor`
  // branch above: whether ow-electron authenticated with the injected dev
  // credentials is an Overwolf-level fact, not a Vantage-pipeline concern, so
  // it must not be gated behind the 'gep' sensor choice (a counterwatch/
  // dev-simulate run still deserves a truthful "did dev-mode auth work"
  // answer — or an honest "never attempted" when it wasn't relevant this run).
  {
    const packages = (app as any).overwolf?.packages; // eslint-disable-line @typescript-eslint/no-explicit-any -- matches GepService's own (electronApp as any).overwolf?.packages cast; overwolf.packages has no stable type-safe accessor at this layer.
    const strategy = decideDevModeAuthStrategy({
      attempted: devModeAttempted,
      hasCredentials: hasDevCredentials(process.env),
      packagesAvailable: Boolean(packages),
    });
    switch (strategy) {
      case 'not-attempted':
        break;
      case 'immediate-fail-no-credentials':
        devModeAuthMonitor.resolve('failed', 'no dev credentials were found — nothing to authenticate with');
        break;
      case 'immediate-fail-no-packages':
        devModeAuthMonitor.resolve('failed', 'overwolf.packages is unavailable — cannot confirm Dev Mode authentication');
        break;
      case 'listen':
        packages.on('ready', (_e: unknown, packageName: string) => {
          if (packageName !== 'gep') return;
          devModeAuthMonitor.resolve('confirmed', 'gep package reported ready');
        });
        packages.on('failed-to-initialize', (_e: unknown, packageName: string) => {
          if (packageName !== 'gep') return;
          devModeAuthMonitor.resolve('failed', 'ow-electron reported failed-to-initialize for the gep package');
        });
        devModeAuthMonitor.armTimeout(15_000);
        break;
    }
  }

  tray.init({
    status: tray0Status(history.count(), config.ui.demoPreference === 'on'),
    autoLaunch: config.runAtLogin,
    tokenSet: Boolean(getNotionToken()),
  });
  // Notion export is hidden from the UI (no screen, no tray item), so don't
  // connect at startup either — no calls to Notion, no error toasts. The
  // runtime stays wired; calling notion.rebuild() here brings it back.

  // Readiness launch nudge (opt-in, off by default): one tray toast when the
  // player is grinding into the hole. A post-hoc read of stored history only —
  // never touches the game (guardrail 1).
  // Readiness is Vantage Pro (#337): the toast stays silent without full access.
  if (config.readiness.enabled && config.readiness.launchToast && dataProvider.proAccess().full) {
    // Competitive-only, matching the dashboard's readiness feed (dashboardData.ts:51)
    // — previously this read the RAW history and could disagree with the dashboard
    // verdict for quickplay-heavy histories. Active targets feed the dampener.
    const readiness = safeReadiness(
      history.all().filter((g) => isCompetitive(g.gameType)),
      Date.now(),
      { targets: manual.targets(), rankAnchors: rankAnchors.map() },
    );
    if (readiness.band === 'in-the-hole') {
      tray.notify(
        'Readiness: time to rest',
        readiness.recommendationText || 'You may be grinding into the hole — a rest day should help your form rebound.',
      );
    }
  }

  // Open the dashboard on a manual launch; when auto-launched at login (--hidden),
  // stay in the tray so we never steal focus from a running game.
  if (!process.argv.includes('--hidden')) dashboard.open();

  if (process.argv.includes('--simulate') || process.env.OW_SYNC_SIMULATE === '1') {
    const battleTag = Object.keys(config.accounts)[0] ?? 'Karambo#0000';
    setTimeout(() => {
      void runSimulation(pipeline.feed, (m) => log.info('sim', m), { battleTag, map: "King's Row" });
    }, 1500);
  }

  // Testing only: replay a captured recording through the live pipeline.
  const replayFile = process.env.OW_SYNC_REPLAY;
  if (replayFile) {
    setTimeout(() => {
      try {
        const entries = readRecording(replayFile);
        void replayRecording(entries, pipeline.feed, { realtime: true, log: (m) => log.info('replay', m) });
      } catch (err) {
        log.error('replay', 'failed to read recording', { file: replayFile, error: String(err) });
      }
    }, 1500);
  }
}

/**
 * Legacy-`historyDbFolder` backfill (finding: side-stores silently orphaned).
 * That old setting only ever relocated `history.db`; every other data file
 * (`manual.json`, `outbox.json`, `rankAnchors.json`, and the frozen
 * `history.json` backup) still lives in `defaultDir`. Now that
 * `dataFolder`/`historyDbFolder` resolves every store to `targetDir`, those
 * files must move over too — but only per-file, only when the file is
 * genuinely missing at `targetDir` (never overwrite something already there),
 * and only when it's actually present at `defaultDir` (nothing to do
 * otherwise). Runs before any store constructs, so every store sees its file
 * already in place. Best-effort and non-fatal: a failed move is logged, not
 * thrown — Vantage should still start rather than block on backfill trouble.
 */
function backfillLegacySideStores(defaultDir: string, targetDir: string, log: Pick<Logger, 'info' | 'error'>): void {
  const fileNames = ['manual.json', 'outbox.json', 'rankAnchors.json', 'placements.json', 'history.json'];
  try {
    fs.mkdirSync(targetDir, { recursive: true });
  } catch (err) {
    log.error('store', 'legacy side-store backfill: could not create data dir', { targetDir, error: String(err) });
    return;
  }
  for (const name of fileNames) {
    const from = path.join(defaultDir, name);
    const to = path.join(targetDir, name);
    try {
      if (fs.existsSync(to) || !fs.existsSync(from)) continue;
      fs.renameSync(from, to);
      log.info('store', 'legacy side-store backfilled', { file: name, from, to });
    } catch (err) {
      log.error('store', 'legacy side-store backfill failed', { file: name, from, to, error: String(err) });
    }
  }
}

function statusText(s: GepStatus, count: number, demoOn: boolean): string {
  if (s.lastError) return `Issue: ${s.lastError.slice(0, 60)}`;
  if (s.gameRunning && s.enabled) return 'Overwatch detected — tracking';
  return tray0Status(count, demoOn);
}

function tray0Status(count: number, demoOn: boolean): string {
  if (count) return `${count} games tracked`;
  return demoOn ? 'No games yet — showing demo data' : 'No games yet — track a match to begin';
}

function configTemplate(config: AppConfig): string {
  return JSON.stringify(
    { runAtLogin: config.runAtLogin, accounts: config.accounts, mapAliases: config.mapAliases },
    null,
    2,
  );
}
