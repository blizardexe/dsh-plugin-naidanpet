/**
 * Host half of the Naiwa mascot pet bundle.
 *
 * Two responsibilities:
 *  - register the client-visible `naiwaPet` session projection derived from
 *    the durable session event log (the Client reads it through
 *    `useProjection` / `session.projections.faceOf('naiwaPet')`);
 *  - serve the local artwork, voices, Live2D models and `preview.html` from
 *    this package over `/naiwa-pet/...`. Nothing is hot-linked to naiwa.tv.
 *
 * The Host plugin intentionally has no npm dependencies: it only needs Node
 * built-ins and the services declared in `inject`.
 */
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createDesktopController,
  defaultStateFilePath,
  HELPER_TOKEN_HEADER,
  jsonResponse,
  matchesHelperToken,
  normalizeDesktopSnapshot,
  MAX_SYNC_BYTES,
} from './desktop-host.js'

const PACKAGE_ROOT = fileURLToPath(new URL('.', import.meta.url))
const ASSET_ROOT = resolve(PACKAGE_ROOT, 'assets')
const PREVIEW_FILE = resolve(PACKAGE_ROOT, 'preview.html')
const DESKTOP_FILE = resolve(PACKAGE_ROOT, 'desktop.html')
const ROUTE_PREFIX = '/naiwa-pet'
const ASSET_URL_PREFIX = `${ROUTE_PREFIX}/assets/`
export const PROJECTION_KEY = 'naiwaPet'

/** Required runtime service; the Web carrier (webServer) is attached optionally below. */
export const inject = ['sessionProjections']

const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
})

const PHASES = new Set(['idle', 'thinking', 'working', 'waiting', 'success', 'error'])

function emptyTokens() {
  return { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 }
}

function idleState(time = 0, seq = -1) {
  return {
    phase: 'idle',
    tools: [],
    turn: null,
    step: null,
    turnStartedAt: null,
    endedAt: null,
    durationMs: null,
    tokens: emptyTokens(),
    error: null,
    updatedAt: time,
    seq,
  }
}

function nextState(state, event, patch) {
  return {
    ...state,
    ...patch,
    updatedAt: event.time,
    seq: event.seq,
  }
}

function isTerminalPhase(phase) {
  return phase === 'success' || phase === 'error' || phase === 'idle'
}

/**
 * Pure fold over committed session events. Every branch that does not change
 * the pet's observable state returns the exact input reference so the
 * projection framework does no downstream work.
 *
 * `waiting` is resolved on the Client from the Session pending-interaction
 * store; the durable log cannot see approval/question UIs that never commit an
 * event. The projection still reports `working` for a live `ask_user_question`
 * tool call, which lets the Client degrade gracefully without that store.
 *
 * @param {object} state previous projection state
 * @param {object} event committed SessionEvent
 * @returns {object} next projection state
 */
export function applyPetEvent(state, event) {
  switch (event.type) {
    case 'turn/start': {
      const data = event.data ?? {}
      return nextState(state, event, {
        phase: 'thinking',
        tools: [],
        turn: data.turn ?? null,
        step: null,
        turnStartedAt: event.time,
        endedAt: null,
        durationMs: null,
        tokens: emptyTokens(),
        error: null,
      })
    }
    case 'step/start': {
      const data = event.data ?? {}
      return nextState(state, event, {
        phase: 'thinking',
        tools: [],
        turn: data.turn ?? state.turn,
        step: data.step ?? null,
        turnStartedAt: state.turnStartedAt ?? event.time,
        endedAt: null,
        error: null,
      })
    }
    case 'user/message': {
      // Ordinary turns open with turn/start and are already "thinking". Only a
      // message that arrives while the projected pet is idle/terminal starts a
      // new synthetic thinking interval (for example older logs or injected
      // context that reached the surface outside a closed turn).
      if (!isTerminalPhase(state.phase)) return state
      return nextState(state, event, {
        phase: 'thinking',
        tools: [],
        turn: null,
        step: null,
        turnStartedAt: event.time,
        endedAt: null,
        durationMs: null,
        tokens: emptyTokens(),
        error: null,
      })
    }
    case 'assistant/attempt': {
      return nextState(state, event, {
        phase: 'thinking',
        tools: [],
        turnStartedAt: state.turnStartedAt ?? event.time,
        endedAt: null,
      })
    }
    case 'assistant/message': {
      const data = event.data ?? {}
      const usage = data.usage
      let tokens = state.tokens
      if (usage && typeof usage === 'object') {
        const input = Number(usage.inputTokens) || 0
        const output = Number(usage.outputTokens) || 0
        const total = Number(usage.totalTokens) || input + output
        tokens = {
          input: state.tokens.input + input,
          output: state.tokens.output + output,
          total: state.tokens.total + total,
          cacheRead: state.tokens.cacheRead + (Number(usage.cacheReadTokens) || 0),
          cacheWrite: state.tokens.cacheWrite + (Number(usage.cacheWriteTokens) || 0),
        }
      }
      return nextState(state, event, {
        phase: 'thinking',
        tools: [],
        turn: data.turn ?? state.turn,
        step: data.step ?? state.step,
        turnStartedAt: state.turnStartedAt ?? event.time,
        endedAt: null,
        error: null,
        tokens,
      })
    }
    case 'tool/call': {
      const data = event.data ?? {}
      const id = String(data.callId ?? '')
      const tools = [
        ...state.tools.filter(tool => tool.id !== id),
        { id, name: String(data.name ?? 'tool') },
      ]
      return nextState(state, event, {
        phase: 'working',
        tools,
        turn: data.turn ?? state.turn,
        step: data.step ?? state.step,
        turnStartedAt: state.turnStartedAt ?? event.time,
        endedAt: null,
        error: null,
      })
    }
    case 'tool/result': {
      const data = event.data ?? {}
      const callId = data.message?.toolCallId
      const tools = callId === undefined
        ? state.tools
        : state.tools.filter(tool => tool.id !== String(callId))
      return nextState(state, event, {
        phase: tools.length > 0 ? 'working' : 'thinking',
        tools,
        turn: data.turn ?? state.turn,
        step: data.step ?? state.step,
      })
    }
    case 'turn/end': {
      const data = event.data ?? {}
      const reason = data.reason ?? { kind: 'completed' }
      let phase = 'idle'
      let error = null
      switch (reason.kind) {
        case 'completed':
          phase = 'success'
          break
        case 'error':
          phase = 'error'
          error = {
            code: String(reason.error?.code ?? 'ERROR'),
            message: String(reason.error?.message ?? 'The turn ended with an error.'),
          }
          break
        case 'blocked':
          phase = 'error'
          error = { code: 'BLOCKED', message: 'The turn was blocked.' }
          break
        case 'max-tokens':
          phase = 'error'
          error = { code: 'MAX_TOKENS', message: 'The output-token limit was reached.' }
          break
        case 'aborted':
        case 'interrupted':
        case 'forked':
        default:
          phase = 'idle'
          break
      }
      const durationMs = state.turnStartedAt === null
        ? null
        : Math.max(0, event.time - state.turnStartedAt)
      return nextState(state, event, {
        phase,
        tools: [],
        turn: data.turn ?? state.turn,
        endedAt: event.time,
        durationMs,
        error,
      })
    }
    default:
      return state
  }
}

/** Minimal validator implementing the `.parse()` face the projection registry uses. */
function createStateSchema() {
  return {
    parse(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('naiwaPet projection state must be an object')
      }
      if (!PHASES.has(value.phase)) {
        throw new TypeError(`naiwaPet projection has unknown phase: ${String(value.phase)}`)
      }
      if (!Array.isArray(value.tools)) {
        throw new TypeError('naiwaPet projection tools must be an array')
      }
      for (const tool of value.tools) {
        if (tool === null || typeof tool !== 'object' || typeof tool.name !== 'string' || typeof tool.id !== 'string') {
          throw new TypeError('naiwaPet projection tool entry is malformed')
        }
      }
      const tokens = value.tokens
      if (tokens === null || typeof tokens !== 'object') {
        throw new TypeError('naiwaPet projection tokens must be an object')
      }
      for (const key of ['input', 'output', 'total', 'cacheRead', 'cacheWrite']) {
        if (typeof tokens[key] !== 'number' || !Number.isFinite(tokens[key]) || tokens[key] < 0) {
          throw new TypeError(`naiwaPet projection token field "${key}" is invalid`)
        }
      }
      if (value.error !== null) {
        if (value.error === undefined || typeof value.error !== 'object'
          || typeof value.error.message !== 'string' || typeof value.error.code !== 'string') {
          throw new TypeError('naiwaPet projection error is malformed')
        }
      }
      return value
    },
  }
}

const projectionSchema = createStateSchema()

/**
 * Client-visible session projection definition. The Client reads the value
 * through the standard session projection face, so no polling or custom
 * Client-to-Host channel is needed.
 */
export const petProjectionDefinition = Object.freeze({
  key: PROJECTION_KEY,
  stateSchema: projectionSchema,
  init(header) {
    return idleState(Number(header?.createdAt) || 0, -1)
  },
  apply: applyPetEvent,
  wire: {
    viewSchema: projectionSchema,
    view(state) {
      return state
    },
    summary: false,
  },
  stateVersion: 1,
})

function textResponse(status, message) {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function contentTypeOf(file) {
  return MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
}

function isCacheFriendly(file) {
  const ext = extname(file).toLowerCase()
  return ext !== '.html' && ext !== '.css' && ext !== '.js' && ext !== '.json' && ext !== '.md'
}

async function fileResponse(request, file) {
  let data
  try {
    data = await readFile(file)
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : undefined
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') {
      return textResponse(404, 'Not found')
    }
    return textResponse(500, 'Unable to read resource')
  }
  const headers = {
    'content-type': contentTypeOf(file),
    'content-length': String(data.byteLength),
    'cache-control': isCacheFriendly(file) ? 'public, max-age=3600' : 'no-cache',
    'x-content-type-options': 'nosniff',
  }
  return new Response(request.method === 'HEAD' ? null : data, { status: 200, headers })
}

/**
 * Fetch-style resource handler registered on the Host Web server. Exported for
 * the test-suite so the static file boundary and desktop-sync boundary can be
 * checked without a browser.
 *
 * @param {Request} request incoming request
 * @param {{ desktop?: import('./desktop-host.js').DesktopHelperController }} [options]
 * @returns {Promise<Response>} response
 */
export async function handlePetRequest(request, options = {}) {
  const url = new URL(request.url)
  const pathname = url.pathname
  const desktop = options.desktop

  if (pathname === `${ROUTE_PREFIX}/desktop-snapshot`) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return textResponse(405, 'Method not allowed')
    const snapshot = desktop ? desktop.getSnapshot() : normalizeDesktopSnapshot({})
    return jsonResponse(snapshot, 200, request.method)
  }
  if (pathname === `${ROUTE_PREFIX}/persisted-state`) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return textResponse(405, 'Method not allowed')
    const persisted = desktop
      ? desktop.getPersistedState()
      : { persisted: false, settings: null, lineBook: null }
    return jsonResponse(persisted, 200, request.method)
  }
  if (pathname === `${ROUTE_PREFIX}/desktop-sync`) {
    if (request.method !== 'POST') return textResponse(405, 'Method not allowed')
    // Custom headers make cross-origin simple-form posts impossible: a
    // browser must first obtain CORS permission, which this route never grants.
    if (request.headers.get('x-naiwa-pet-desktop') !== '1') return textResponse(403, 'Forbidden')
    if (!desktop) return textResponse(503, 'Desktop helper is not available')
    const declared = Number(request.headers.get('content-length') || 0)
    if (Number.isFinite(declared) && declared > MAX_SYNC_BYTES) return textResponse(413, 'Snapshot too large')
    let text
    try { text = await request.text() } catch { return textResponse(400, 'Malformed snapshot') }
    if (text.length > MAX_SYNC_BYTES) return textResponse(413, 'Snapshot too large')
    let parsed
    try { parsed = JSON.parse(text) } catch { return textResponse(400, 'Malformed snapshot') }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return textResponse(400, 'Malformed snapshot')
    try {
      const status = desktop.setSnapshot(parsed)
      return jsonResponse({ ok: true, revision: desktop.revision, desktop: status }, 200, 'POST')
    } catch (error) {
      return jsonResponse({ ok: false, desktop: desktop.status(), error: error instanceof Error ? error.message : String(error) }, 500, 'POST')
    }
  }
  if (pathname === `${ROUTE_PREFIX}/desktop-command`) {
    if (request.method !== 'POST') return textResponse(405, 'Method not allowed')
    if (request.headers.get('x-naiwa-pet-desktop') !== '1') return textResponse(403, 'Forbidden')
    if (!desktop) return textResponse(503, 'Desktop helper is not available')
    const declared = Number(request.headers.get('content-length') || 0)
    if (Number.isFinite(declared) && declared > MAX_SYNC_BYTES) return textResponse(413, 'Command too large')
    let text
    try { text = await request.text() } catch { return textResponse(400, 'Malformed command') }
    if (text.length > MAX_SYNC_BYTES) return textResponse(413, 'Command too large')
    let parsed
    try { parsed = JSON.parse(text) } catch { return textResponse(400, 'Malformed command') }
    const entry = desktop.enqueueCommand(parsed)
    if (!entry) return textResponse(400, 'Invalid desktop command')
    return jsonResponse({ ok: true, seq: entry.seq }, 200, 'POST')
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return textResponse(405, 'Method not allowed')
  }

  if (pathname === ROUTE_PREFIX || pathname === `${ROUTE_PREFIX}/`) {
    return new Response(null, {
      status: 302,
      headers: { location: `${ROUTE_PREFIX}/preview.html`, 'cache-control': 'no-store' },
    })
  }
  if (pathname === `${ROUTE_PREFIX}/preview.html`) {
    return fileResponse(request, PREVIEW_FILE)
  }
  if (pathname === `${ROUTE_PREFIX}/desktop.html`) {
    return fileResponse(request, DESKTOP_FILE)
  }
  if (!pathname.startsWith(ASSET_URL_PREFIX)) {
    return textResponse(404, 'Not found')
  }

  let relative
  try {
    relative = decodeURIComponent(pathname.slice(ASSET_URL_PREFIX.length))
  } catch {
    return textResponse(400, 'Malformed path')
  }
  if (relative.includes('\0')) return textResponse(404, 'Not found')
  const file = resolve(ASSET_ROOT, relative)
  if (file !== ASSET_ROOT && !file.startsWith(ASSET_ROOT + sep)) {
    return textResponse(404, 'Not found')
  }
  return fileResponse(request, file)
}

/**
 * The generic WebResource contract only reaches GET/HEAD. Snapshot sync is a
 * POST from the Client, so it gets its own exact Node-style WebRoute and is
 * converted to the same Fetch Request handler used by the route tests.
 */
async function serveDesktopSync(req, res, desktop) {
  try {
    const method = req.method || 'GET'
    const declared = Number(req.headers['content-length'] || 0)
    if (Number.isFinite(declared) && declared > MAX_SYNC_BYTES) {
      res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      res.end('Snapshot too large')
      return
    }
    const chunks = []
    let size = 0
    if (method !== 'GET' && method !== 'HEAD') {
      for await (const chunk of req) {
        size += chunk.length
        if (size > MAX_SYNC_BYTES) {
          res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          res.end('Snapshot too large')
          return
        }
        chunks.push(chunk)
      }
    }
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item !== undefined) headers.append(name, String(item))
      }
    }
    const request = new Request('http://local' + (req.url || `${ROUTE_PREFIX}/desktop-sync`), {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks).toString('utf8'),
    })
    const response = await handlePetRequest(request, { desktop })
    res.statusCode = response.status
    response.headers.forEach((value, name) => { res.setHeader(name, value) })
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    }
    res.end('Desktop sync failed')
  }
}

/** SSE stream of helper-originated commands, consumed by the DSH Client. */
function serveDesktopEvents(req, res, desktop) {
  if (req.method !== 'GET') {
    res.writeHead(405, { allow: 'GET', 'content-type': 'text/plain; charset=utf-8' })
    res.end('Method not allowed')
    return
  }
  if (!desktop) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    res.end('Desktop helper is not available')
    return
  }
  desktop.attachEventClient(req, res)
}

function helperHeader(headers) {
  if (!headers) return undefined
  if (typeof headers.get === 'function') return headers.get(HELPER_TOKEN_HEADER) ?? undefined
  const value = headers[HELPER_TOKEN_HEADER]
  return Array.isArray(value) ? (value.length === 1 ? value[0] : undefined) : value
}

/**
 * Authenticate the separate Electron desktop helper without opening an
 * anonymous DSH route. The helper receives a random, per-load capability and
 * may present it only to this plugin's HTTP routes; the normal DSH Host/Origin
 * source checks still run before this provider is consulted.
 */
export function isHelperAuthenticated(request, helperToken) {
  if (!request || !helperToken) return false
  let pathname
  try {
    pathname = new URL(String(request.url ?? '/'), 'http://dsh.invalid').pathname
  } catch (error) {
    return false
  }
  if (pathname !== ROUTE_PREFIX && !pathname.startsWith(`${ROUTE_PREFIX}/`)) return false
  return matchesHelperToken(helperHeader(request.headers), helperToken)
}

/**
 * Register the projection and the authenticated local-asset routes.
 * @param {import('@deepseek-ai/cordis').Context} ctx Host plugin context
 */
export async function apply(ctx) {
  // Non-Web profiles (headless/CLI) still load the session projection but
  // simply have no static route to serve.
  // Resolve the associated authentication registry with ctx.get: its Cordis
  // key changed from `connection.authentication` to `connection:authentication`
  // in DSH 0.4, so static injection of either spelling would exclude the other.
  ctx.inject(['webServer', 'connection'], (webCtx) => {
    webCtx.effect(() => {
      const desktop = createDesktopController({
        packageRoot: PACKAGE_ROOT,
        stateFile: defaultStateFilePath(),
        getOrigin: () => (
          typeof webCtx.webServer.getOrigin === 'function' ? webCtx.webServer.getOrigin() : ''
        ),
      })
      // The helper's separate Electron cookie jar cannot carry the normal DSH
      // browser session. Admit its capability as a dedicated in-process Peer
      // through the regular Connection provider chain; source checks still run
      // before the provider is asked. The token is accepted only on this
      // plugin's paths and is never stored or returned in a snapshot.
      const helperPeer = webCtx.connection.createPeer({
        principal: { kind: 'owner' },
        interactions: 'none',
      })
      // Resolve the associated service with ctx.get so both the DSH 0.3
      // `connection.authentication` key and the DSH 0.4
      // `connection:authentication` key work without requiring both in a
      // static inject list. Direct property access requires that injection.
      const authentication = webCtx.get('connection:authentication')
        ?? webCtx.get('connection.authentication')
      if (!authentication || typeof authentication.register !== 'function') {
        throw new Error('naiwa-pet: DSH connection authentication service is unavailable')
      }
      const unregisterHelperAuth = authentication.register({
        authenticate: (request) => (
          isHelperAuthenticated(request, desktop.helperToken) ? helperPeer : undefined
        ),
      })
      const unregister = webCtx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        auth: 'required',
        resource: (request) => handlePetRequest(request, { desktop }),
      })
      const unregisterSync = webCtx.webServer.register({
        kind: 'exact',
        path: `${ROUTE_PREFIX}/desktop-sync`,
        auth: 'required',
        handler: (request, response) => serveDesktopSync(request, response, desktop),
      })
      const unregisterCommand = webCtx.webServer.register({
        kind: 'exact',
        path: `${ROUTE_PREFIX}/desktop-command`,
        auth: 'required',
        handler: (request, response) => serveDesktopSync(request, response, desktop),
      })
      const unregisterEvents = webCtx.webServer.register({
        kind: 'exact',
        path: `${ROUTE_PREFIX}/desktop-events`,
        auth: 'required',
        handler: (request, response) => serveDesktopEvents(request, response, desktop),
      })
      return async () => {
        try { unregisterEvents?.() } catch (error) { /* ignore */ }
        try { unregisterCommand?.() } catch (error) { /* ignore */ }
        try { unregisterSync?.() } catch (error) { /* ignore */ }
        try { unregister?.() } catch (error) { /* ignore */ }
        try { await unregisterHelperAuth?.() } catch (error) { /* ignore */ }
        desktop.dispose()
        try { await helperPeer.dispose?.() } catch (error) { /* ignore */ }
      }
    }, 'naiwa-pet: local assets, preview and optional desktop helper route')
  })

  await ctx.sessionProjections.register(petProjectionDefinition)
}
