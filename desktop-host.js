/**
 * Host-side manager for the optional always-on-top desktop pet window.
 *
 * The browser page cannot paint outside its window, so desktop mode is a
 * separate transparent Electron window spawned by this Host plugin. It reuses
 * the Electron runtime already unpacked at `$DSH_HOME/electron` (for example
 * by the dsh-pet helper) and never downloads or modifies another plugin's
 * files. The small desktop renderer polls the snapshot served by this module;
 * the Client decides whether the window should be visible (only while the
 * DSH window is hidden).
 */
import { spawn as nodeSpawn } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PHASES = new Set(['idle', 'thinking', 'working', 'waiting', 'success', 'error', 'sleeping'])
const SHELL_IDS = new Set([1, 4])
const DISPLAY_MODES = new Set(['web', 'both'])
const MAX_SYNC_BYTES = 2_000_000
export const HELPER_TOKEN_HEADER = 'x-naiwa-pet-helper'
const LINE_CATEGORY_KEYS = new Set(['idle', 'thinking', 'working', 'workingGeneric', 'waiting', 'success', 'error', 'sleeping'])
const DEFAULT_MENU_GREETING = '嗨，今天想一起做点什么？'

/** Constant-time comparison for the per-load token held only by the desktop helper. */
export function matchesHelperToken(presented, expected) {
  if (typeof presented !== 'string' || typeof expected !== 'string' || !presented || !expected) return false
  const got = Buffer.from(presented)
  const want = Buffer.from(expected)
  return got.length === want.length && timingSafeEqual(got, want)
}

const DEFAULT_SETTINGS_SNAPSHOT = Object.freeze({
  position: null,
  bubbleAnchor: null,
  menuAnchor: null,
  statusNote: '',
  statusNoteColor: null,
  shell: 1,
  balloon: true,
  voice: false,
  voicePack: 'lark',
  volume: 20,
  lineDwellSeconds: 25,
  voiceDwellSeconds: 25,
  menuGreeting: DEFAULT_MENU_GREETING,
  showStatus: true,
  hidden: false,
  scale: 1,
  bubbleScale: 1,
  rolling: false,
  rollDistance: 160,
  displayMode: 'web',
  bubbleOffset: { x: 0, y: 0 },
  menuOffset: { x: 0, y: 0 },
  dockOffset: { x: 0, y: 0 },
})
const DEFAULT_SNAPSHOT = Object.freeze({
  version: 1,
  displayMode: 'web',
  pageHidden: false,
  hidden: false,
  shellId: 1,
  theme: 'light',
  hostTheme: 'light',
  scale: 1,
  bubbleScale: 1,
  balloon: true,
  showStatus: true,
  phase: 'idle',
  sleeping: false,
  line: '',
  lineDueAt: null,
  voiceDueAt: null,
  systemChangedAt: 0,
  statusChips: [],
  idleLines: [],
  locale: 'zh',
  settings: DEFAULT_SETTINGS_SNAPSHOT,
  lineBook: Object.freeze({ overrides: {}, custom: {} }),
  windowRect: null,
})

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cleanText(value, max) {
  if (typeof value !== 'string') return ''
  return value.replace(/\r\n?/g, '\n').slice(0, max)
}

function cleanStrings(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return []
  const result = []
  for (const item of value) {
    if (result.length >= maxItems) break
    if (typeof item !== 'string') continue
    const text = cleanText(item, maxLength)
    if (text.trim() !== '') result.push(text)
  }
  return result
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, number))
}

function normalizeSnapshotPosition(value) {
  if (!isObject(value)) return null
  const right = Number(value.right)
  const bottom = Number(value.bottom)
  if (!Number.isFinite(right) || !Number.isFinite(bottom)) return null
  return {
    right: Math.round(Math.max(-100000, Math.min(100000, right))),
    bottom: Math.round(Math.max(-100000, Math.min(100000, bottom))),
  }
}

function normalizeSnapshotOffset(value) {
  const source = isObject(value) ? value : {}
  return {
    x: Math.round(clampNumber(source.x, -100000, 100000, 0)),
    y: Math.round(clampNumber(source.y, -100000, 100000, 0)),
  }
}

function normalizeSnapshotColor(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(text)) {
    return ('#' + text[1] + text[1] + text[2] + text[2] + text[3] + text[3]).toLowerCase()
  }
  return null
}

/** dsh-pet-style display position; also accepts this plugin's older aliases. */
function normalizeSnapshotDisplayMode(value, fallback = 'web') {
  if (value === 'web' || value === 'dsh') return 'web'
  if (value === 'both' || value === 'desktop' || value === 'desktopOnly') return 'both'
  if (value === 'none') return 'web'
  return DISPLAY_MODES.has(fallback) ? fallback : 'web'
}

function includesDesktopDisplay(value) {
  const mode = normalizeSnapshotDisplayMode(value)
  return mode === 'both'
}

function normalizeSnapshotSettings(value, context) {
  const raw = isObject(value) ? value : {}
  // Missing fields mean "unchanged", not "reset to the factory default".
  // Client snapshots carry a full settings object, but older/partial Clients
  // and partial command patches must not wipe fields added in later versions
  // (voiceDwellSeconds / menuGreeting were lost this way). The caller passes
  // the current settings as context.
  const base = { ...DEFAULT_SETTINGS_SNAPSHOT, ...(isObject(context) ? context : {}) }
  const read = (key) => (Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : base[key])
  const baseShell = Number(base.shell)
  const shellFallback = SHELL_IDS.has(baseShell)
    ? baseShell
    : (SHELL_IDS.has(Number(base.shellId)) ? Number(base.shellId) : 1)
  const shellId = Number(read('shell'))
  const baseScale = Math.round(clampNumber(base.scale, 0.6, 1.6, 1) * 20) / 20
  const baseBubbleScale = Math.round(clampNumber(base.bubbleScale, 0.6, 1.6, 1) * 20) / 20
  const scale = Math.round(clampNumber(read('scale'), 0.6, 1.6, baseScale) * 20) / 20
  const bubbleScale = Math.round(clampNumber(read('bubbleScale'), 0.6, 1.6, baseBubbleScale) * 20) / 20
  const displayMode = normalizeSnapshotDisplayMode(
    read('displayMode'),
    DISPLAY_MODES.has(base.displayMode) ? base.displayMode : 'web',
  )
  const baseVolume = Math.round(clampNumber(base.volume, 0, 100, 20))
  const baseLineDwell = Math.round(clampNumber(base.lineDwellSeconds, 5, 120, 25))
  const baseVoiceDwell = Math.round(clampNumber(base.voiceDwellSeconds, 5, 120, 25))
  const baseRollDistance = Math.round(clampNumber(base.rollDistance, 40, 480, 160) / 10) * 10
  const rollDistance = Math.round(clampNumber(read('rollDistance'), 40, 480, baseRollDistance) / 10) * 10
  const baseMenuGreeting = typeof base.menuGreeting === 'string'
    ? (cleanText(base.menuGreeting, 60).replace(/\s+/g, ' ').trim() || DEFAULT_MENU_GREETING)
    : DEFAULT_MENU_GREETING
  const greetingValue = read('menuGreeting')
  return {
    position: normalizeSnapshotPosition(read('position')),
    bubbleAnchor: normalizeSnapshotPosition(read('bubbleAnchor')),
    menuAnchor: normalizeSnapshotPosition(read('menuAnchor')),
    statusNote: typeof read('statusNote') === 'string' ? cleanText(read('statusNote'), 80).replace(/\s+/g, ' ').trim() : '',
    statusNoteColor: normalizeSnapshotColor(read('statusNoteColor')),
    shell: SHELL_IDS.has(shellId) ? shellId : shellFallback,
    balloon: read('balloon') !== false,
    voice: read('voice') === true,
    voicePack: 'lark',
    volume: Math.round(clampNumber(read('volume'), 0, 100, baseVolume)),
    lineDwellSeconds: Math.round(clampNumber(read('lineDwellSeconds'), 5, 120, baseLineDwell)),
    voiceDwellSeconds: Math.round(clampNumber(read('voiceDwellSeconds'), 5, 120, baseVoiceDwell)),
    menuGreeting: typeof greetingValue === 'string'
      ? (cleanText(greetingValue, 60).replace(/\s+/g, ' ').trim() || DEFAULT_MENU_GREETING)
      : baseMenuGreeting,
    showStatus: read('showStatus') !== false,
    hidden: read('hidden') === true,
    scale,
    bubbleScale,
    rolling: read('rolling') === true,
    rollDistance,
    displayMode,
    bubbleOffset: normalizeSnapshotOffset(read('bubbleOffset')),
    menuOffset: normalizeSnapshotOffset(read('menuOffset')),
    dockOffset: normalizeSnapshotOffset(read('dockOffset')),
  }
}

function normalizeSnapshotLineBook(value) {
  const source = isObject(value) ? value : {}
  const overrides = {}
  const rawOverrides = isObject(source.overrides) ? source.overrides : {}
  for (const [key, text] of Object.entries(rawOverrides)) {
    if (Object.keys(overrides).length >= 2000) break
    const match = /^([A-Za-z]+):(\d+)$/.exec(key)
    if (!match || !LINE_CATEGORY_KEYS.has(match[1]) || typeof text !== 'string') continue
    const clean = cleanText(text, 500).trim()
    if (clean) overrides[key] = clean
  }
  const customPacks = []
  const usedIds = new Set(['naiwa-native', 'dsh-state'])
  const rawPacks = Array.isArray(source.customPacks) ? source.customPacks : []
  for (const raw of rawPacks) {
    if (!isObject(raw) || customPacks.length >= 40) continue
    const name = cleanText(raw.name, 80).trim() || ('语句包 ' + (customPacks.length + 1))
    let id = typeof raw.id === 'string' ? raw.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) : ''
    if (!id || usedIds.has(id)) {
      let seq = customPacks.length + 1
      id = 'pack-' + seq
      while (usedIds.has(id)) { seq += 1; id = 'pack-' + seq }
    }
    usedIds.add(id)
    const lines = []
    const rawLines = Array.isArray(raw.lines) ? raw.lines : []
    for (const rawLine of rawLines) {
      if (lines.length >= 300) break
      const item = isObject(rawLine) ? rawLine : { text: rawLine }
      const text = typeof item.text === 'string' ? cleanText(item.text, 500).trim() : ''
      if (!text) continue
      const line = {
        text,
        category: LINE_CATEGORY_KEYS.has(item.category) ? item.category : 'idle',
      }
      if (item.hidden === true) line.hidden = true
      lines.push(line)
    }
    customPacks.push({ id, name, lines })
  }
  const legacyLines = []
  const rawCustom = isObject(source.custom) ? source.custom : {}
  for (const category of LINE_CATEGORY_KEYS) {
    const list = rawCustom[category]
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (legacyLines.length >= 300) break
      const text = cleanStrings([item], 1, 500)[0]
      if (text && text.trim()) legacyLines.push({ text: text.trim(), category })
    }
  }
  if (legacyLines.length > 0) {
    let legacy = customPacks.find(pack => pack.id === 'legacy-custom')
    if (!legacy && customPacks.length < 40) {
      legacy = { id: 'legacy-custom', name: '旧自定义语句', lines: [] }
      customPacks.push(legacy)
    }
    if (legacy) {
      for (const line of legacyLines) {
        if (legacy.lines.length < 300) legacy.lines.push(line)
      }
    }
  }
  const allIds = ['naiwa-native', 'dsh-state', ...customPacks.map(pack => pack.id)]
  const activePacks = []
  if (Array.isArray(source.activePacks)) {
    for (const id of source.activePacks) {
      if (typeof id === 'string' && allIds.includes(id) && !activePacks.includes(id)) activePacks.push(id)
    }
  }
  return {
    overrides,
    customPacks,
    activePacks: activePacks.length > 0 ? activePacks : allIds,
    nativeHiddenLines: Array.isArray(source.nativeHiddenLines)
      ? Array.from(new Set(source.nativeHiddenLines.filter(key => {
        if (typeof key !== 'string') return false
        const match = /^([A-Za-z]+):(\d{1,4})$/.exec(key)
        return Boolean(match && LINE_CATEGORY_KEYS.has(match[1]))
      }))).slice(0, 2000)
      : [],
  }
}

function normalizeSnapshotWindow(value) {
  if (!isObject(value)) return null
  const x = Number(value.x)
  const y = Number(value.y)
  const width = Number(value.width)
  const height = Number(value.height)
  if (![x, y, width, height].every(Number.isFinite)) return null
  if (width < 1 || height < 1) return null
  return {
    x: Math.round(Math.max(-100000, Math.min(100000, x))),
    y: Math.round(Math.max(-100000, Math.min(100000, y))),
    width: Math.round(Math.min(20000, width)),
    height: Math.round(Math.min(20000, height)),
  }
}

/** Absolute epoch-ms deadline used to hand idle timers between page/helper. */
function normalizeSnapshotDeadline(value) {
  if (value === null || value === undefined || value === '') return null
  const timestamp = Number(value)
  if (!Number.isFinite(timestamp) || timestamp <= 0 || timestamp > Number.MAX_SAFE_INTEGER) return null
  return Math.round(timestamp)
}

/**
 * Accept only the tiny, JSON-safe presentation snapshot the desktop helper
 * needs. Unknown fields are dropped, strings are bounded, and the mode is
 * validated before it can start or stop a child process.
 */
export function normalizeDesktopSnapshot(value, previousSettings) {
  const source = isObject(value) ? value : {}
    const displayMode = normalizeSnapshotDisplayMode(source.displayMode)
  const uiSource = isObject(source.ui) ? source.ui : {}
  const shellId = SHELL_IDS.has(Number(source.shellId)) ? Number(source.shellId) : 1
  const scale = Math.round(clampNumber(source.scale, 0.6, 1.6, 1) * 20) / 20
  const bubbleScale = Math.round(clampNumber(source.bubbleScale, 0.6, 1.6, 1) * 20) / 20
  const balloon = source.balloon !== false
  const showStatus = source.showStatus !== false
  const hidden = source.hidden === true
  return {
    version: 1,
    displayMode,
    pageHidden: source.pageHidden === true,
    hidden,
    shellId,
    theme: source.theme === 'dark' ? 'dark' : 'light',
    hostTheme: source.hostTheme === 'dark' ? 'dark' : 'light',
    scale,
    bubbleScale,
    balloon,
    showStatus,
    phase: PHASES.has(source.phase) ? source.phase : 'idle',
    voiceSession: cleanText(source.voiceSession, 80),
    voiceResultAt: normalizeSnapshotDeadline(source.voiceResultAt),
    sleeping: source.sleeping === true,
    line: cleanText(source.line, 2000),
    lineDueAt: normalizeSnapshotDeadline(source.lineDueAt),
    voiceDueAt: normalizeSnapshotDeadline(source.voiceDueAt),
    systemChangedAt: normalizeSnapshotDeadline(source.systemChangedAt) ?? 0,
    ui: {
      menuOpen: uiSource.menuOpen === true,
      panelOpen: uiSource.panelOpen === true,
      bubblePulse: uiSource.bubblePulse === true,
    },
    statusChips: cleanStrings(source.statusChips, 12, 240),
    // Must carry the whole built-in idle deck (843 lines before user additions)
    // plus up to 300 custom lines. The old 500-line cap truncated the official
    // corpus in the desktop helper.
    idleLines: cleanStrings(source.idleLines, 1500, 500),
    locale: typeof source.locale === 'string' && source.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en',
    settings: normalizeSnapshotSettings(source.settings, {
      ...(isObject(previousSettings) ? previousSettings : {}),
      displayMode, shell: shellId, scale, bubbleScale, balloon, showStatus, hidden,
    }),
    lineBook: normalizeSnapshotLineBook(source.lineBook),
    windowRect: normalizeSnapshotWindow(source.windowRect),
  }
}

/** Runtime search path. Never borrows the running DSH Electron executable. */
export function electronRuntimeCandidates(env = process.env, platform = process.platform) {
  const home = env.DSH_HOME || join(env.USERPROFILE || env.HOME || homedir(), '.dsh')
  const candidates = []
  if (env.NAIWA_PET_ELECTRON_PATH) candidates.push(env.NAIWA_PET_ELECTRON_PATH)
  if (platform === 'win32') candidates.push(join(home, 'electron', 'electron.exe'))
  else if (platform === 'darwin') candidates.push(join(home, 'electron', 'Electron.app', 'Contents', 'MacOS', 'Electron'))
  else candidates.push(join(home, 'electron', 'electron'))
  return candidates
}

export function resolveElectronRuntime(env = process.env, platform = process.platform) {
  for (const candidate of electronRuntimeCandidates(env, platform)) {
    try {
      if (existsSync(candidate)) return candidate
    } catch {
      /* ignore an unreadable candidate and try the next */
    }
  }
  return null
}

function readBestError(stderr, code) {
  const text = String(stderr || '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' · ')
  if (text) return text
  return code === null || code === undefined ? '桌面显示进程意外退出' : `桌面显示进程退出（${code}）`
}

/**
 * Owns the lifetime of one optional helper child. The Client snapshot decides
 * the desired mode; a helper failure never throws into the Host plugin.
 */
export function defaultStateFilePath(env = process.env) {
  const home = env.DSH_HOME || join(env.USERPROFILE || env.HOME || homedir(), '.dsh')
  return join(home, 'naiwa-pet-state.json')
}

export class DesktopHelperController {
  constructor(options = {}) {
    this.options = options
    this.hostPid = options.hostPid ?? process.pid
    this.packageRoot = options.packageRoot ?? fileURLToPath(new URL('.', import.meta.url))
    // The helper runs in a separate Electron process with its own cookie jar,
    // so it cannot use a DSH browser session. Issue it a high-entropy
    // capability instead; the Host authentication provider accepts it only on
    // this plugin's routes. A fresh value is generated for every load.
    this.helperToken = typeof options.helperToken === 'string' && options.helperToken
      ? options.helperToken
      : randomBytes(32).toString('base64url')
    this.stateFile = typeof options.stateFile === 'string' && options.stateFile ? options.stateFile : null
    this.spawnImpl = options.spawnImpl ?? nodeSpawn
    this.resolveElectron = options.resolveElectron ?? (() => resolveElectronRuntime())
    this.getOrigin = options.getOrigin ?? (() => 'http://127.0.0.1:0')
    this.logger = options.logger ?? console
    this.child = null
    this.ready = false
    this.snapshot = normalizeDesktopSnapshot({})
    this.persisted = false
    this.lastSavedSignature = ''
    this.revision = 0
    this.error = null
    this.stderr = ''
    this.disposed = false
    this.commands = []
    this.nextCommandSeq = 1
    this.systemState = null
    this.eventClients = new Set()
    this.loadPersistedState()
  }

  loadPersistedState() {
    if (!this.stateFile) return
    try {
      if (!existsSync(this.stateFile)) return
      const raw = readFileSync(this.stateFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (!isObject(parsed)) return
      const settings = normalizeSnapshotSettings(parsed.settings)
      const lineBook = normalizeSnapshotLineBook(parsed.lineBook)
      this.snapshot = normalizeDesktopSnapshot({
        displayMode: settings.displayMode,
        hidden: settings.hidden,
        shellId: settings.shell,
        scale: settings.scale,
        bubbleScale: settings.bubbleScale,
        balloon: settings.balloon,
        showStatus: settings.showStatus,
        settings,
        lineBook,
      }, settings)
      this.persisted = true
      this.lastSavedSignature = JSON.stringify({ settings: this.snapshot.settings, lineBook: this.snapshot.lineBook })
    } catch (error) {
      /* corrupt or unreadable persisted file falls back cleanly to defaults */
    }
  }

  savePersistedState() {
    if (!this.stateFile) return
    const payload = {
      settings: this.snapshot.settings,
      lineBook: this.snapshot.lineBook,
    }
    const sig = JSON.stringify(payload)
    if (sig === this.lastSavedSignature) return
    try {
      mkdirSync(dirname(this.stateFile), { recursive: true })
      const tmp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`
      writeFileSync(tmp, JSON.stringify({ version: 1, savedAt: Date.now(), ...payload }, null, 2), 'utf8')
      renameSync(tmp, this.stateFile)
      this.persisted = true
      this.lastSavedSignature = sig
    } catch (error) {
      /* disk write failures must never crash Host plugin */
    }
  }

  getPersistedState() {
    return {
      persisted: this.persisted,
      settings: this.snapshot.settings,
      lineBook: this.snapshot.lineBook,
    }
  }

  getSnapshot() {
    return this.snapshot
  }

  status() {
    return {
      desired: this.snapshot.displayMode,
      running: Boolean(this.child),
      ready: Boolean(this.child && this.ready),
      available: Boolean(this.resolveElectron()),
      error: this.error,
    }
  }

  setSnapshot(value) {
    if (this.disposed) return this.status()
    this.snapshot = normalizeDesktopSnapshot(value, this.snapshot.settings)
    this.revision += 1
    this.savePersistedState()
    // Keep the helper process resident for every display mode. displayMode
    // now only controls which visual layers it shows; the menu / dialog
    // BrowserWindows survive a mode switch instead of being destroyed and
    // reloaded. `ready` still gates the desktop-layer hand-off, so reset it
    // in in-DSH-only mode and let the helper report helperReady when the
    // model layer becomes visible again.
    this.ensureStarted()
    if (!includesDesktopDisplay(this.snapshot.displayMode)) this.ready = false
    return this.status()
  }

  /**
   * Queue a command from the tray helper for the DSH Client that owns the
   * React state and localStorage. Commands are delivered through the SSE route
   * so they still arrive when Chromium throttles timers in the hidden window.
   */
  enqueueCommand(value) {
    if (this.disposed || !isObject(value)) return null
    const entry = { seq: this.nextCommandSeq, kind: value.kind }
    if (entry.kind === 'system') {
      if (typeof value.paused !== 'boolean' || !Number.isSafeInteger(value.changedAt)
        || value.changedAt <= 0 || value.changedAt > Date.now() + 5000) return null
      // An older request can finish after unlock, or be retried on resume.
      if (this.systemState && value.changedAt <= this.systemState.changedAt) return this.systemState
      if (!this.systemState && value.paused === false) {
        return { seq: 0, kind: 'system', paused: false, changedAt: value.changedAt }
      }
      entry.paused = value.paused
      entry.changedAt = value.changedAt
      this.systemState = entry
    } else if (entry.kind === 'settings') {
      entry.settings = normalizeSnapshotSettings(value.settings, this.snapshot.settings)
      // Keep Host snapshot + disk state immediately up to date so reloading the
      // plugin right after a helper edit cannot lose the latest setting.
      this.snapshot = normalizeDesktopSnapshot({
        ...this.snapshot,
        displayMode: entry.settings.displayMode,
        hidden: entry.settings.hidden,
        shellId: entry.settings.shell,
        scale: entry.settings.scale,
        bubbleScale: entry.settings.bubbleScale,
        balloon: entry.settings.balloon,
        showStatus: entry.settings.showStatus,
        settings: entry.settings,
      }, entry.settings)
      this.savePersistedState()
    } else if (entry.kind === 'lineBook') {
      entry.lineBook = normalizeSnapshotLineBook(value.lineBook)
      this.snapshot = { ...this.snapshot, lineBook: entry.lineBook }
      this.savePersistedState()
    } else if (entry.kind === 'ui') {
      if (!isObject(value.ui)) return null
      entry.ui = {
        menuOpen: value.ui.menuOpen === true,
        panelOpen: value.ui.panelOpen === true,
        bubblePulse: value.ui.bubblePulse === true,
      }
    } else if (entry.kind === 'action') {
    if (!['nextLine', 'nextLineAuto', 'voiceAuto', 'momo', 'preset', 'wake', 'helperReady'].includes(value.action)) return null
      entry.action = value.action
      if ((entry.action === 'nextLine' || entry.action === 'momo') && value.voiceHandled === true) {
        entry.voiceHandled = true
      }
      if (entry.action === 'helperReady') this.ready = true
      if (entry.action === 'preset') {
        const text = cleanText(value.text, 500).trim()
        if (!text) return null
        entry.text = text
      }
    } else {
      return null
    }
    entry.receivedAt = Date.now()
    this.nextCommandSeq += 1
    this.commands.push(entry)
    if (this.commands.length > 100) this.commands.splice(0, this.commands.length - 100)
    for (const client of [...this.eventClients]) {
      if (client.res.writableEnded || client.res.destroyed) {
        this.removeEventClient(client)
        continue
      }
      try {
        client.res.write('id: ' + entry.seq + '\ndata: ' + JSON.stringify(entry) + '\n\n')
      } catch (error) {
        this.removeEventClient(client)
      }
    }
    return entry
  }

  removeEventClient(client) {
    if (!this.eventClients.delete(client)) return
    if (client.heartbeat) clearInterval(client.heartbeat)
    try {
      if (!client.res.writableEnded) client.res.end()
    } catch (error) { /* already closed */ }
  }

  /** Attach a Node HTTP response as an SSE event stream for the Client. */
  attachEventClient(req, res) {
    if (this.disposed) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      res.end('Desktop events unavailable')
      return
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write(': naiwa-pet desktop events\n\n')
    const rawLastId = Array.isArray(req.headers['last-event-id']) ? req.headers['last-event-id'][0] : req.headers['last-event-id']
    const lastId = Number(rawLastId)
    // Reconnect with the current state, never with a backlog of power edges.
    if (this.systemState) {
      try { res.write('data: ' + JSON.stringify(this.systemState) + '\n\n') } catch (error) { /* close below */ }
    }
    if (Number.isFinite(lastId) && lastId > 0) {
      for (const command of this.commands) {
        if (command.kind === 'system') continue
        if (command.kind === 'action' && command.seq < (this.systemState?.seq ?? 0)
          && ['nextLineAuto', 'voiceAuto'].includes(command.action)) continue
        if (command.seq > lastId) {
          try { res.write('id: ' + command.seq + '\ndata: ' + JSON.stringify(command) + '\n\n') } catch (error) { /* close below */ }
        }
      }
    }
    const client = { res, heartbeat: null }
    const cleanup = () => { this.removeEventClient(client) }
    client.heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) return cleanup()
      try { res.write(': ping\n\n') } catch (error) { cleanup() }
    }, 15000)
    client.heartbeat.unref?.()
    req.on?.('close', cleanup)
    req.on?.('error', cleanup)
    res.on?.('close', cleanup)
    this.eventClients.add(client)
  }

  ensureStarted() {
    if (this.disposed || this.child) return
    this.ready = false
    const electron = this.resolveElectron()
    if (!electron) {
      this.error = '未找到 Electron 运行时（$DSH_HOME/electron）；需要本机已安装 dsh 桌面 Electron 运行时'
      return
    }
    let origin = ''
    try { origin = String(this.getOrigin() || '') } catch { /* use a diagnostic fallback below */ }
    if (!origin) {
      this.error = '无法确定本地 DSH 服务地址'
      return
    }
    const helperMain = resolve(this.packageRoot, 'desktop', 'main.cjs')
    const dshHome = process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || homedir(), '.dsh')
    const userData = join(dshHome, 'naiwa-pet-desktop')
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    Object.assign(env, {
      NAIWA_PET_HELPER: '1',
      NAIWA_PET_HOST_PID: String(this.hostPid),
      // The helper reuses the full preview UI (same menu/dock/panels/editor
      // as the DSH overlay), but hides its debug panel and connects to the
      // bidirectional desktop bridge in preview.js.
      NAIWA_PET_DESKTOP_URL: origin.replace(/\/+$/, '') + '/naiwa-pet/preview.html?desktop=1',
      NAIWA_PET_SNAPSHOT_URL: origin.replace(/\/+$/, '') + '/naiwa-pet/desktop-snapshot',
      NAIWA_PET_HELPER_TOKEN: this.helperToken,
      NAIWA_PET_USER_DATA: userData,
    })
    this.error = null
    this.stderr = ''
    let child
    try {
      child = this.spawnImpl(electron, [helperMain], {
        cwd: dshHome,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      this.error = '无法启动桌面显示：' + (error && error.message ? error.message : String(error))
      return
    }
    this.child = child
    const capture = (stream) => {
      if (!stream) return
      stream.on('data', (chunk) => {
        this.stderr = (this.stderr + String(chunk)).slice(-2400)
      })
    }
    capture(child.stdout)
    capture(child.stderr)
    if (typeof child.once === 'function') {
      child.once('error', (error) => {
        if (this.child !== child) return
        this.child = null
        this.ready = false
        this.error = '无法启动桌面显示：' + (error && error.message ? error.message : String(error))
      })
      child.once('exit', (code, signal) => {
        if (this.child !== child) return
        this.child = null
        this.ready = false
        if (!this.disposed && this.systemState?.paused) {
          this.enqueueCommand({
            kind: 'system',
            paused: false,
            changedAt: Math.max(Date.now(), this.systemState.changedAt + 1),
          })
        }
        if (!this.disposed && includesDesktopDisplay(this.snapshot.displayMode)) {
          this.error = signal ? `桌面显示进程被终止（${signal}）` : readBestError(this.stderr, code)
          this.logger?.warn?.('[naiwa-pet] desktop helper exited:', this.error)
        }
      })
    }
  }

  stop(reason = 'stop') {
    const child = this.child
    this.child = null
    this.ready = false
    if (!child) return
    try { child.kill() } catch { /* already gone */ }
    if (reason === 'dsh-only') this.error = null
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.stop('dispose')
    for (const client of [...this.eventClients]) this.removeEventClient(client)
    this.commands = []
  }
}

export { DEFAULT_SNAPSHOT, MAX_SYNC_BYTES }

export function createDesktopController(options) {
  return new DesktopHelperController(options)
}

/**
 * JSON response helper used by index.js for the two desktop endpoints.
 * Returned separately so the route handler stays a pure fetch style function.
 */
export function jsonResponse(body, status = 200, requestMethod = 'GET') {
  const data = JSON.stringify(body)
  return new Response(requestMethod === 'HEAD' ? null : data, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(Buffer.byteLength(data)),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
