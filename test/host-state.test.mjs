import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { apply, applyPetEvent, handlePetRequest, isHelperAuthenticated, petProjectionDefinition } from '../index.js'
import { DesktopHelperController, normalizeDesktopSnapshot } from '../desktop-host.js'

let seq = 0
function at(type, data, time) {
  seq += 1
  return { type, data, time, seq }
}

function fresh() {
  seq = 0
  return petProjectionDefinition.init({ createdAt: 1000 })
}

function createFakeChild() {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.killed = false
  child.kill = () => {
    child.killed = true
    child.emit('exit', 0, null)
  }
  return child
}

test('projection starts idle and exposes a stable identity view', () => {
  const state = fresh()
  assert.equal(state.phase, 'idle')
  assert.deepEqual(state.tokens, { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 })
  assert.equal(petProjectionDefinition.key, 'naiwaPet')
  assert.equal(petProjectionDefinition.wire.summary, false)
  assert.equal(petProjectionDefinition.wire.view(state), state)
  assert.equal(petProjectionDefinition.wire.viewSchema.parse(state), state)
})

test('turn and tool events drive thinking -> working -> thinking', () => {
  let state = fresh()
  state = applyPetEvent(state, at('turn/start', { turn: 1 }, 2000))
  assert.equal(state.phase, 'thinking')
  assert.equal(state.turnStartedAt, 2000)

  state = applyPetEvent(state, at('step/start', { turn: 1, step: 1 }, 2100))
  state = applyPetEvent(state, at('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'pwsh', arguments: '{}' }, 2200))
  assert.equal(state.phase, 'working')
  assert.deepEqual(state.tools, [{ id: 'c1', name: 'pwsh' }])

  state = applyPetEvent(state, at('tool/call', { turn: 1, step: 1, callId: 'c2', name: 'read', arguments: '{}' }, 2300))
  assert.equal(state.tools.length, 2)

  state = applyPetEvent(state, at('tool/result', {
    turn: 1,
    step: 1,
    message: { role: 'tool', toolCallId: 'c1', content: [], source: { kind: 'tool', callId: 'c1' } },
  }, 2400))
  assert.equal(state.phase, 'working')
  assert.deepEqual(state.tools, [{ id: 'c2', name: 'read' }])

  state = applyPetEvent(state, at('tool/result', {
    turn: 1,
    step: 1,
    message: { role: 'tool', toolCallId: 'c2', content: [], source: { kind: 'tool', callId: 'c2' } },
  }, 2500))
  assert.equal(state.phase, 'thinking')
  assert.deepEqual(state.tools, [])
})

test('assistant usage accumulates and completed turn reports duration', () => {
  let state = fresh()
  state = applyPetEvent(state, at('turn/start', { turn: 1 }, 5000))
  state = applyPetEvent(state, at('assistant/message', {
    turn: 1,
    step: 1,
    message: { role: 'assistant', content: [], source: { kind: 'model', provider: 'p', model: 'm' } },
    stream: [],
    usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 5 },
  }, 6000))
  state = applyPetEvent(state, at('assistant/message', {
    turn: 1,
    step: 2,
    message: { role: 'assistant', content: [], source: { kind: 'model', provider: 'p', model: 'm' } },
    stream: [],
    usage: { inputTokens: 40, outputTokens: 10 },
  }, 8000))
  assert.equal(state.tokens.input, 140)
  assert.equal(state.tokens.output, 30)
  assert.equal(state.tokens.total, 170)
  assert.equal(state.tokens.cacheRead, 5)

  state = applyPetEvent(state, at('turn/end', { turn: 1, reason: { kind: 'completed' } }, 12000))
  assert.equal(state.phase, 'success')
  assert.equal(state.endedAt, 12000)
  assert.equal(state.durationMs, 7000)
  assert.equal(state.error, null)
  assert.deepEqual(state.tools, [])
})

test('error, blocked, max-tokens and cancelled turn endings map correctly', () => {
  let state = fresh()
  state = applyPetEvent(state, at('turn/start', { turn: 1 }, 100))
  state = applyPetEvent(state, at('turn/end', {
    turn: 1,
    reason: { kind: 'error', error: { code: 'RATE_LIMIT', message: 'too many requests' } },
  }, 1100))
  assert.equal(state.phase, 'error')
  assert.deepEqual(state.error, { code: 'RATE_LIMIT', message: 'too many requests' })
  assert.equal(state.durationMs, 1000)

  state = applyPetEvent(state, at('turn/start', { turn: 2 }, 2000))
  state = applyPetEvent(state, at('turn/end', { turn: 2, reason: { kind: 'aborted', reason: { kind: 'user' } } }, 2500))
  assert.equal(state.phase, 'idle')
  assert.equal(state.error, null)

  state = applyPetEvent(state, at('turn/start', { turn: 3 }, 3000))
  state = applyPetEvent(state, at('turn/end', { turn: 3, reason: { kind: 'blocked' } }, 3500))
  assert.equal(state.phase, 'error')
  assert.equal(state.error.code, 'BLOCKED')

  state = applyPetEvent(state, at('turn/start', { turn: 4 }, 4000))
  state = applyPetEvent(state, at('turn/end', { turn: 4, reason: { kind: 'max-tokens' } }, 4500))
  assert.equal(state.phase, 'error')
  assert.equal(state.error.code, 'MAX_TOKENS')
})

test('new turn resets per-turn state and ignores unrelated events by reference', () => {
  let state = fresh()
  state = applyPetEvent(state, at('turn/start', { turn: 1 }, 100))
  state = applyPetEvent(state, at('assistant/message', {
    turn: 1,
    step: 1,
    message: { role: 'assistant', content: [], source: { kind: 'model', provider: 'p', model: 'm' } },
    stream: [],
    usage: { inputTokens: 10, outputTokens: 5 },
  }, 200))
  state = applyPetEvent(state, at('turn/end', { turn: 1, reason: { kind: 'error', error: { code: 'E', message: 'boom' } } }, 300))
  const terminal = state
  const after = applyPetEvent(terminal, at('goal/changed', { anything: true }, 350))
  assert.equal(after, terminal)
  const afterStepEnd = applyPetEvent(terminal, at('step/end', { turn: 1, step: 1 }, 360))
  assert.equal(afterStepEnd, terminal)

  state = applyPetEvent(terminal, at('turn/start', { turn: 2 }, 400))
  assert.equal(state.phase, 'thinking')
  assert.equal(state.error, null)
  assert.equal(state.durationMs, null)
  assert.equal(state.endedAt, null)
  assert.equal(state.tokens.total, 0)
})

test('projection schema rejects malformed values', () => {
  const schema = petProjectionDefinition.stateSchema
  assert.throws(() => schema.parse(null), TypeError)
  assert.throws(() => schema.parse({ ...fresh(), phase: 'nope' }), TypeError)
  assert.throws(() => schema.parse({ ...fresh(), tools: [{ id: 'x' }] }), TypeError)
  assert.throws(() => schema.parse({ ...fresh(), tokens: { input: -1, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 } }), TypeError)
  assert.throws(() => schema.parse({ ...fresh(), error: { code: 'E' } }), TypeError)
})

test('local asset route serves the preview and packaged artwork only', async () => {
  const preview = await handlePetRequest(new Request('http://local/naiwa-pet/preview.html'))
  assert.equal(preview.status, 200)
  assert.match(preview.headers.get('content-type') ?? '', /text\/html/)
  assert.match(await preview.text(), /naiwa-preview-scope/)

  const desktopPage = await handlePetRequest(new Request('http://local/naiwa-pet/desktop.html'))
  assert.equal(desktopPage.status, 200)
  assert.match(desktopPage.headers.get('content-type') ?? '', /text\/html/)
  assert.match(await desktopPage.text(), /preview\.html\?desktop=1/)

  const redirect = await handlePetRequest(new Request('http://local/naiwa-pet/'))
  assert.equal(redirect.status, 302)
  assert.equal(redirect.headers.get('location'), '/naiwa-pet/preview.html')

  const png = await handlePetRequest(new Request('http://local/naiwa-pet/assets/art/static-idle.png'))
  assert.equal(png.status, 200)
  assert.equal(png.headers.get('content-type'), 'image/png')
  assert.ok((await png.arrayBuffer()).byteLength > 1000)

  const coreFile = await handlePetRequest(new Request('http://local/naiwa-pet/assets/ui/naiwa-core.js'))
  assert.equal(coreFile.status, 200)
  assert.match(coreFile.headers.get('content-type') ?? '', /javascript/)
  assert.match(await coreFile.text(), /NaiwaPetCore/)

  const model = await handlePetRequest(new Request('http://local/naiwa-pet/assets/art/pieces.json'))
  assert.equal(model.status, 200)
  assert.match(model.headers.get('content-type') ?? '', /application\/json/)

  const icon = await handlePetRequest(new Request('http://local/naiwa-pet/assets/ui/icons/ico_customize.svg'))
  assert.equal(icon.status, 200)
  assert.equal(icon.headers.get('content-type'), 'image/svg+xml')
  assert.match(await icon.text(), /<svg/)

  const head = await handlePetRequest(new Request('http://local/naiwa-pet/assets/ui/icons/ico_customize.svg', { method: 'HEAD' }))
  assert.equal(head.status, 200)
  assert.equal((await head.arrayBuffer()).byteLength, 0)

  for (const path of [
    '/naiwa-pet/assets/%2e%2e/package.json',
    '/naiwa-pet/assets/does-not-exist.png',
    '/naiwa-pet/assets/',
    '/naiwa-pet/elsewhere',
  ]) {
    const response = await handlePetRequest(new Request(`http://local${path}`))
    assert.equal(response.status, 404, path)
  }

  const post = await handlePetRequest(new Request('http://local/naiwa-pet/preview.html', { method: 'POST' }))
  assert.equal(post.status, 405)
})

test('Host apply registers the projection and authenticated Web routes', async () => {
  const routes = []
  let projection = null
  let provider = null
  let peerOptions = null
  let cleanup = null
  const helperPeer = { id: 'test-helper-peer', dispose: async () => {} }
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['webServer', 'connection'])
      callback({
        effect(fn) {
          cleanup = fn()
          return cleanup
        },
        webServer: {
          register(nextRoute) {
            routes.push(nextRoute)
            return () => {}
          },
        },
        get(name) {
          if (name === 'connection:authentication' || name === 'connection.authentication') {
            return this.connection.authentication
          }
          return undefined
        },
        connection: {
          createPeer(options) {
            peerOptions = options
            return helperPeer
          },
          authentication: {
            register(nextProvider) {
              provider = nextProvider
              return async () => {}
            },
          },
        },
      })
    },
    sessionProjections: {
      async register(definition) {
        projection = definition
        return {}
      },
    },
  }
  await apply(ctx)
  assert.equal(projection.key, 'naiwaPet')
  const route = routes.find((item) => item.kind === 'prefix')
  const syncRoute = routes.find((item) => item.path === '/naiwa-pet/desktop-sync')
  assert.ok(route)
  assert.ok(syncRoute)
  assert.equal(routes.length, 4)
  for (const item of routes) assert.equal(item.auth, 'required')
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, '/naiwa-pet')
  assert.equal(typeof route.resource, 'function')
  assert.equal(syncRoute.kind, 'exact')
  assert.equal(typeof syncRoute.handler, 'function')
  assert.deepEqual(peerOptions, { principal: { kind: 'owner' }, interactions: 'none' })
  assert.equal(typeof provider?.authenticate, 'function')
  assert.equal(provider.authenticate({ url: '/naiwa-pet/desktop-snapshot', headers: {} }), undefined)
  assert.equal(typeof cleanup, 'function')
  const preview = await route.resource(new Request('http://local/naiwa-pet/preview.html'))
  assert.equal(preview.status, 200)
})

test('helper capability is accepted only on the pet routes and with the matching token', () => {
  const token = 'unit-test-helper-token-0123456789abcdef0123456789'
  const header = { 'x-naiwa-pet-helper': token }
  assert.equal(isHelperAuthenticated({ url: '/naiwa-pet/desktop-snapshot', headers: new Headers(header) }, token), true)
  assert.equal(isHelperAuthenticated({ url: 'http://127.0.0.1:52077/naiwa-pet/assets/art/static-idle.png', headers: header }, token), true)
  assert.equal(isHelperAuthenticated({ url: '/naiwa-pet', headers: header }, token), true)
  assert.equal(isHelperAuthenticated({ url: '/naiwa-pet-other/desktop-snapshot', headers: header }, token), false)
  assert.equal(isHelperAuthenticated({ url: '/api/remote', headers: header }, token), false)
  assert.equal(isHelperAuthenticated({ url: '/naiwa-pet/desktop-snapshot', headers: {} }, token), false)
  assert.equal(isHelperAuthenticated({ url: '/naiwa-pet/desktop-snapshot', headers: { 'x-naiwa-pet-helper': token + 'x' } }, token), false)
  assert.equal(isHelperAuthenticated({ url: '/naiwa-pet/desktop-snapshot', headers: { 'x-naiwa-pet-helper': [token, token] } }, token), false)
  assert.equal(isHelperAuthenticated({ url: '/naiwa-pet/desktop-snapshot', headers: header }, ''), false)
})

test('desktop snapshot normalization drops unknown fields and clamps values', () => {
  const snapshot = normalizeDesktopSnapshot({
    displayMode: 'both',
    pageHidden: true,
    shellId: 999,
    scale: 9,
    bubbleScale: 9,
    line: 'x'.repeat(3000),
    statusChips: ['a', 3, null, 'b'],
    idleLines: [1, 'one', '', 'two'],
    unknown: 'ignored',
  })
  assert.equal(snapshot.displayMode, 'both')
  assert.equal(normalizeDesktopSnapshot({ displayMode: 'desktop' }).displayMode, 'both', 'legacy desktop value becomes both')
  assert.equal(normalizeDesktopSnapshot({ displayMode: 'desktop' }).settings.displayMode, 'both')
  assert.equal(normalizeDesktopSnapshot({ displayMode: 'desktopOnly' }).displayMode, 'both', 'old helper-only becomes inside+outside')
  assert.equal(normalizeDesktopSnapshot({ displayMode: 'none' }).displayMode, 'web', 'old all-hidden becomes inside-only so the dock never vanishes')
  assert.equal(normalizeDesktopSnapshot({ displayMode: 'dsh' }).displayMode, 'web', 'legacy dsh value becomes web')
  assert.equal(snapshot.pageHidden, true)
  assert.equal(snapshot.shellId, 1)
  assert.equal(snapshot.scale, 1.6)
  assert.equal(snapshot.bubbleScale, 1.6)
  assert.equal(snapshot.line.length, 2000)
  assert.deepEqual(snapshot.statusChips, ['a', 'b'])
  assert.deepEqual(snapshot.idleLines, ['one', 'two'])
  assert.equal('unknown' in snapshot, false)
  assert.equal(snapshot.lineDueAt, null, 'older snapshots without deadlines use null')
  assert.equal(snapshot.voiceDueAt, null)
  const deadlines = normalizeDesktopSnapshot({ lineDueAt: 1800000005000.4, voiceDueAt: '1800000007000' })
  assert.equal(deadlines.lineDueAt, 1800000005000, 'absolute timer deadlines survive snapshot normalization')
  assert.equal(deadlines.voiceDueAt, 1800000007000)
  const invalidDeadlines = normalizeDesktopSnapshot({ lineDueAt: -1, voiceDueAt: 'soon' })
  assert.equal(invalidDeadlines.lineDueAt, null)
  assert.equal(invalidDeadlines.voiceDueAt, null)
  assert.equal(normalizeDesktopSnapshot({
    idleLines: Array.from({ length: 900 }, (_, index) => `line-${index}`),
  }).idleLines.length, 900, 'desktop snapshot must not truncate the full built-in deck')
})

test('desktop snapshot and command bridge carry the full editable state', async () => {
  const snap = normalizeDesktopSnapshot({
    displayMode: 'both',
    pageHidden: true,
    shellId: 4,
    settings: {
      position: { right: 12.4, bottom: 33.6 },
      shell: 2,
      balloon: false,
      voice: false,
      volume: 150,
      showStatus: false,
      hidden: true,
      scale: 9,
      bubbleScale: 0.1,
      displayMode: 'both',
      bubbleOffset: { x: 2.2, y: -3.8 },
      menuOffset: { x: 5, y: 6 },
      dockOffset: { x: -12.6, y: 7.4 },
    },
    lineBook: {
      overrides: { 'idle:0': ' 改一改 ', 'bad:1': 'no', 'thinking:2': 3 },
      custom: { idle: ['  我的 ', ''], thinking: [' new '] },
    },
    windowRect: { x: 10.4, y: 20.6, width: 1200.2, height: 900.7 },
  })
  assert.deepEqual(snap.settings.position, { right: 12, bottom: 34 })
  assert.equal(snap.settings.shell, 4, 'a removed persisted skin id inherits the snapshot shellId (which is 4)')
  assert.equal(snap.settings.voice, false)
  assert.equal(snap.settings.volume, 100)
  assert.equal(snap.settings.scale, 1.6)
  assert.equal(snap.settings.bubbleScale, 0.6)
  assert.deepEqual(snap.settings.bubbleOffset, { x: 2, y: -4 })
  assert.deepEqual(snap.settings.menuOffset, { x: 5, y: 6 })
  assert.deepEqual(snap.settings.dockOffset, { x: -13, y: 7 })
  assert.equal(snap.settings.displayMode, 'both')
  assert.deepEqual(snap.lineBook, {
    overrides: { 'idle:0': '改一改' },
    customPacks: [{
      id: 'legacy-custom',
      name: '旧自定义语句',
      lines: [
        { text: '我的', category: 'idle' },
        { text: 'new', category: 'thinking' },
      ],
    }],
    activePacks: ['naiwa-native', 'dsh-state', 'legacy-custom'],
    nativeHiddenLines: [],
  })
  assert.deepEqual(snap.windowRect, { x: 10, y: 21, width: 1200, height: 901 })

  const desktop = new DesktopHelperController({
    resolveElectron: () => null,
    spawnImpl: () => { throw new Error('must not spawn for command tests') },
  })
  const command = (body) => handlePetRequest(new Request('http://local/naiwa-pet/desktop-command', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-naiwa-pet-desktop': '1' },
    body: JSON.stringify(body),
  }), { desktop })
  let response = await command({ kind: 'settings', settings: { volume: 65, shell: 4, position: { right: 1, bottom: 2 }, displayMode: 'both', dockOffset: { x: 44.4, y: -9.6 }, lineDwellSeconds: 999 } })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).seq, 1)
  assert.equal(desktop.commands[0].settings.volume, 65)
  assert.equal(desktop.commands[0].settings.shell, 4)
  assert.deepEqual(desktop.commands[0].settings.position, { right: 1, bottom: 2 })
  assert.deepEqual(desktop.commands[0].settings.dockOffset, { x: 44, y: -10 })
  assert.equal(desktop.commands[0].settings.displayMode, 'both')
  assert.equal(desktop.commands[0].settings.lineDwellSeconds, 120)
  response = await command({ kind: 'action', action: 'preset', text: '' })
  assert.equal(response.status, 400)
  response = await command({ kind: 'action', action: 'unknown' })
  assert.equal(response.status, 400)
  response = await command({ kind: 'lineBook', lineBook: { overrides: { 'idle:0': '改' }, custom: { idle: [' 新句 '] } } })
  assert.equal(response.status, 200)
  assert.deepEqual(desktop.commands[1].lineBook, {
    overrides: { 'idle:0': '改' },
    customPacks: [{ id: 'legacy-custom', name: '旧自定义语句', lines: [{ text: '新句', category: 'idle' }] }],
    activePacks: ['naiwa-native', 'dsh-state', 'legacy-custom'],
    nativeHiddenLines: [],
  })

  const req = new EventEmitter()
  req.headers = {}
  const writes = []
  const res = {
    destroyed: false,
    writableEnded: false,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers },
    write(chunk) { writes.push(String(chunk)); return true },
    end() { this.writableEnded = true },
  }
  desktop.attachEventClient(req, res)
  assert.equal(res.statusCode, 200)
  desktop.enqueueCommand({ kind: 'action', action: 'momo' })
  assert.ok(writes.some(chunk => chunk.includes('"action":"momo"')))
  desktop.dispose()
  assert.equal(res.writableEnded, true)
})

test('desktop sync starts one persistent helper and keeps it alive across display modes', async () => {
  const spawnCalls = []
  let electronAvailable = true
  const desktop = new DesktopHelperController({
    packageRoot: fileURLToPath(new URL('..', import.meta.url)),
    getOrigin: () => 'http://127.0.0.1:52077',
    resolveElectron: () => (electronAvailable ? 'C:/Users/test/.dsh/electron/electron.exe' : null),
    spawnImpl: (command, args, options) => {
      const child = createFakeChild()
      spawnCalls.push({ command, args, options, child })
      return child
    },
    logger: { warn() {} },
  })
  try {
    let response = await handlePetRequest(new Request('http://local/naiwa-pet/desktop-snapshot'), { desktop })
    assert.equal(response.status, 200)
    assert.equal((await response.json()).displayMode, 'web')

    const noHeader = await handlePetRequest(new Request('http://local/naiwa-pet/desktop-sync', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    }), { desktop })
    assert.equal(noHeader.status, 403)

    const badJson = await handlePetRequest(new Request('http://local/naiwa-pet/desktop-sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-naiwa-pet-desktop': '1' },
      body: '{not json',
    }), { desktop })
    assert.equal(badJson.status, 400)

    const sync = (body) => handlePetRequest(new Request('http://local/naiwa-pet/desktop-sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-naiwa-pet-desktop': '1' },
      body: JSON.stringify(body),
    }), { desktop })

    response = await sync({ displayMode: 'both', pageHidden: false, shellId: 4, theme: 'dark', line: '你好', idleLines: ['你好', '再见'] })
    assert.equal(response.status, 200)
    let result = await response.json()
    assert.equal(result.ok, true)
    assert.equal(result.revision, 1)
    assert.equal(result.desktop.running, true)
    assert.equal(result.desktop.available, true)
    assert.equal(result.desktop.desired, 'both')
    assert.equal(spawnCalls.length, 1)
    assert.equal(spawnCalls[0].command, 'C:/Users/test/.dsh/electron/electron.exe')
    assert.match(spawnCalls[0].args[0], /desktop[\\/]main\.cjs$/)
    assert.equal(spawnCalls[0].options.cwd, process.env.DSH_HOME || spawnCalls[0].options.cwd)
    assert.equal(spawnCalls[0].options.env.NAIWA_PET_DESKTOP_URL, 'http://127.0.0.1:52077/naiwa-pet/preview.html?desktop=1')
    assert.equal(spawnCalls[0].options.env.NAIWA_PET_SNAPSHOT_URL, 'http://127.0.0.1:52077/naiwa-pet/desktop-snapshot')
    assert.equal(spawnCalls[0].options.env.NAIWA_PET_HELPER_TOKEN, desktop.helperToken)
    assert.ok(desktop.helperToken.length >= 43, 'helper capability is a high-entropy random token')
    assert.equal(JSON.stringify(desktop.getSnapshot()).includes(desktop.helperToken), false, 'snapshots never expose the helper token')
    assert.equal('ELECTRON_RUN_AS_NODE' in spawnCalls[0].options.env, false)

    response = await sync({ displayMode: 'both', pageHidden: true, shellId: 4, line: '第二句' })
    result = await response.json()
    assert.equal(result.revision, 2)
    assert.equal(spawnCalls.length, 1, 'second sync keeps the single helper')
    response = await handlePetRequest(new Request('http://local/naiwa-pet/desktop-snapshot'), { desktop })
    const current = await response.json()
    assert.equal(current.displayMode, 'both')
    assert.equal(current.line, '第二句')
    assert.equal(current.pageHidden, true)

    response = await sync({ displayMode: 'web', pageHidden: false })
    result = await response.json()
    assert.equal(result.desktop.running, true, 'web mode keeps the same helper process resident')
    assert.equal(result.desktop.ready, false, 'web mode clears the desktop hand-off readiness')
    assert.equal(result.desktop.desired, 'web')
    assert.equal(spawnCalls.length, 1)
    assert.equal(spawnCalls[0].child.killed, false)

    response = await sync({ displayMode: 'both', pageHidden: false })
    result = await response.json()
    assert.equal(result.desktop.running, true, 'both starts the helper even while the page is visible')
    assert.equal(result.desktop.desired, 'both')
    assert.equal(spawnCalls.length, 1, 'switching back reuses the same helper process')
    assert.equal(spawnCalls[0].child.killed, false)

    response = await sync({ displayMode: 'none', pageHidden: false })
    result = await response.json()
    assert.equal(result.desktop.running, true, 'legacy none normalizes to web and keeps the helper')
    assert.equal(result.desktop.desired, 'web')
    assert.equal(spawnCalls.length, 1)
    assert.equal(spawnCalls[0].child.killed, false)

    electronAvailable = false
    const withoutRuntime = new DesktopHelperController({
      packageRoot: fileURLToPath(new URL('..', import.meta.url)),
      getOrigin: () => 'http://127.0.0.1:52077',
      resolveElectron: () => null,
      spawnImpl: () => { throw new Error('must not spawn without Electron') },
      logger: { warn() {} },
    })
    try {
      response = await handlePetRequest(new Request('http://local/naiwa-pet/desktop-sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-naiwa-pet-desktop': '1' },
        body: JSON.stringify({ displayMode: 'both', pageHidden: false }),
      }), { desktop: withoutRuntime })
      result = await response.json()
      assert.equal(result.desktop.running, false)
      assert.equal(result.desktop.available, false)
      assert.match(result.desktop.error, /Electron/)
      assert.equal(spawnCalls.length, 1, 'no spawn when the Electron runtime is missing')
    } finally {
      withoutRuntime.dispose()
    }
  } finally {
    desktop.dispose()
  }
})

test('independent dwell timers and menu greeting survive Host snapshots and partial commands', () => {
  const withSettings = normalizeDesktopSnapshot({
    displayMode: 'web',
    pageHidden: false,
    shellId: 4,
    settings: {
      lineDwellSeconds: 37,
      voiceDwellSeconds: 9,
      menuGreeting: '  自己的  开场白  ',
      statusNote: '自定义状态',
      statusNoteColor: '#123456',
      volume: 40,
      shell: 4,
      voice: true,
    },
  })
  assert.equal(withSettings.settings.lineDwellSeconds, 37)
  assert.equal(withSettings.settings.voiceDwellSeconds, 9)
  assert.equal(withSettings.settings.menuGreeting, '自己的 开场白')

  const desktop = new DesktopHelperController({
    resolveElectron: () => null,
    spawnImpl: () => { throw new Error('must not spawn for snapshot tests') },
  })
  try {
    desktop.setSnapshot(withSettings)
    // A partial settings command must merge over the live snapshot instead
    // of filling every omitted property with a factory default.
    const volumeOnly = desktop.enqueueCommand({ kind: 'settings', settings: { volume: 55 } })
    assert.equal(volumeOnly.settings.volume, 55)
    assert.equal(volumeOnly.settings.lineDwellSeconds, 37)
    assert.equal(volumeOnly.settings.voiceDwellSeconds, 9)
    assert.equal(volumeOnly.settings.menuGreeting, '自己的 开场白')
    assert.equal(volumeOnly.settings.shell, 4)
    assert.equal(volumeOnly.settings.statusNote, '自定义状态')
    assert.equal(volumeOnly.settings.statusNoteColor, '#123456')

    const timingOnly = desktop.enqueueCommand({
      kind: 'settings',
      settings: { voiceDwellSeconds: 14, menuGreeting: '改后的 开场白' },
    })
    assert.equal(timingOnly.settings.lineDwellSeconds, 37)
    assert.equal(timingOnly.settings.voiceDwellSeconds, 14)
    assert.equal(timingOnly.settings.menuGreeting, '改后的 开场白')

    // A snapshot from an older Client that doesn't yet know a field must not
    // wipe the value already held by the Host.
    desktop.setSnapshot({
      ...withSettings,
      settings: {
        ...withSettings.settings,
        lineDwellSeconds: 37,
        voiceDwellSeconds: 14,
        menuGreeting: '改后的 开场白',
      },
    })
    const { voiceDwellSeconds, menuGreeting, ...olderSettings } = desktop.getSnapshot().settings
    desktop.setSnapshot({
      ...withSettings,
      settings: { ...olderSettings, volume: 66 },
    })
    assert.equal(desktop.getSnapshot().settings.volume, 66)
    assert.equal(desktop.getSnapshot().settings.lineDwellSeconds, 37)
    assert.equal(desktop.getSnapshot().settings.voiceDwellSeconds, 14)
    assert.equal(desktop.getSnapshot().settings.menuGreeting, '改后的 开场白')
  } finally {
    desktop.dispose()
  }

  const defaults = normalizeDesktopSnapshot({}).settings
  assert.equal(defaults.lineDwellSeconds, 25)
  assert.equal(defaults.voiceDwellSeconds, 25)
  assert.equal(defaults.menuGreeting, '嗨，今天想一起做点什么？')
})

test('desktop lineBook normalization keeps built-in hide keys and custom per-line hidden flags', async () => {
  const lineBook = {
    overrides: { 'thinking:0': '改写的思考句' },
    activePacks: ['naiwa-native', 'dsh-state', 'mine'],
    nativeHiddenLines: ['idle:0', 'thinking:0', 'workingGeneric:0', 'success:1', 'sleeping:0', 'bad:0', 'not-a-key'],
    customPacks: [{
      id: 'mine',
      name: '我的包',
      lines: [
        { text: '隐藏的待机句', category: 'idle', hidden: true },
        { text: '显示的待机句', category: 'idle' },
        { text: '隐藏的思考句', category: 'thinking', hidden: true },
        { text: '显式可见标志被忽略', category: 'idle', hidden: false },
      ],
    }],
  }
  const snap = normalizeDesktopSnapshot({ lineBook })
  assert.equal(snap.settings.rolling, false)
  assert.equal(snap.settings.rollDistance, 160)
  const rollingSnap = normalizeDesktopSnapshot({ settings: { rolling: true, rollDistance: 320 } })
  assert.equal(rollingSnap.settings.rolling, true)
  assert.equal(rollingSnap.settings.rollDistance, 320)
  const preservedSnap = normalizeDesktopSnapshot({ settings: { volume: 40 } }, rollingSnap.settings)
  assert.equal(preservedSnap.settings.rolling, true, 'partial updates preserve rolling mode')
  assert.equal(preservedSnap.settings.rollDistance, 320, 'partial updates preserve rollDistance')
  assert.deepEqual(snap.lineBook.nativeHiddenLines, ['idle:0', 'thinking:0', 'workingGeneric:0', 'success:1', 'sleeping:0'])
  assert.deepEqual(snap.lineBook.customPacks[0].lines, [
    { text: '隐藏的待机句', category: 'idle', hidden: true },
    { text: '显示的待机句', category: 'idle' },
    { text: '隐藏的思考句', category: 'thinking', hidden: true },
    { text: '显式可见标志被忽略', category: 'idle' },
  ])
  const desktop = new DesktopHelperController({
    resolveElectron: () => null,
    spawnImpl: () => { throw new Error('must not spawn for lineBook tests') },
  })
  try {
    desktop.setSnapshot(snap)
    const command = desktop.enqueueCommand({ kind: 'lineBook', lineBook })
    assert.deepEqual(command.lineBook.nativeHiddenLines, snap.lineBook.nativeHiddenLines)
    assert.deepEqual(command.lineBook.customPacks[0].lines, snap.lineBook.customPacks[0].lines)
    assert.equal(command.lineBook.customPacks[0].lines[0].hidden, true)
    assert.equal(command.lineBook.customPacks[0].lines[2].hidden, true)
    assert.equal('hidden' in command.lineBook.customPacks[0].lines[1], false)
    // A snapshot from the Client (normalized by shared core) round-trips intact.
    desktop.setSnapshot({
      ...snap,
      settings: { ...snap.settings, displayMode: 'web' },
      lineBook: command.lineBook,
    })
    assert.deepEqual(desktop.getSnapshot().lineBook, command.lineBook)
  } finally {
    desktop.dispose()
  }
})

test('Host persists settings and lineBook to disk across plugin reloads and helper commands', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'naiwa-pet-persist-'))
  const stateFile = join(dir, 'naiwa-pet-state.json')
  try {
    const first = new DesktopHelperController({
      stateFile,
      resolveElectron: () => null,
      spawnImpl: () => { throw new Error('must not spawn') },
    })
    assert.equal(first.getPersistedState().persisted, false)
    first.setSnapshot({
      displayMode: 'web',
      shellId: 4,
      settings: {
        shell: 4,
        voice: true,
        volume: 55,
        rolling: true,
        rollDistance: 300,
        menuGreeting: '重载后也在',
        position: { right: 80, bottom: 120 },
      },
      lineBook: {
        overrides: { 'idle:0': '自定义的待机句' },
      },
    })
    // A helper command right before reload must also persist immediately.
    first.enqueueCommand({ kind: 'settings', settings: { rollDistance: 360 } })
    first.dispose()

    // Simulate a fresh Host plugin activation after reload.
    const reloaded = new DesktopHelperController({
      stateFile,
      resolveElectron: () => null,
      spawnImpl: () => { throw new Error('must not spawn') },
    })
    try {
      const state = reloaded.getPersistedState()
      assert.equal(state.persisted, true)
      assert.equal(state.settings.shell, 4)
      assert.equal(state.settings.voice, true)
      assert.equal(state.settings.volume, 55)
      assert.equal(state.settings.rolling, true)
      assert.equal(state.settings.rollDistance, 360)
      assert.equal(state.settings.menuGreeting, '重载后也在')
      assert.deepEqual(state.settings.position, { right: 80, bottom: 120 })
      assert.equal(state.lineBook.overrides['idle:0'], '自定义的待机句')

      const res = await handlePetRequest(new Request('http://local/naiwa-pet/persisted-state'), { desktop: reloaded })
      assert.equal(res.status, 200)
      const body = await res.json()
      assert.equal(body.persisted, true)
      assert.equal(body.settings.rollDistance, 360)
    } finally {
      reloaded.dispose()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('system sleep/lock commands sync current state, filter stale auto ticks, and recover if helper exits', () => {
  const spawnCalls = []
  const desktop = new DesktopHelperController({
    resolveElectron: () => 'C:/Users/test/.dsh/electron/electron.exe',
    getOrigin: () => 'http://127.0.0.1:52077',
    spawnImpl: () => {
      const child = createFakeChild()
      spawnCalls.push(child)
      return child
    },
    logger: { warn() {} },
  })
  try {
    desktop.setSnapshot({ displayMode: 'both', systemChangedAt: 12345 })
    assert.equal(desktop.getSnapshot().systemChangedAt, 12345)
    assert.equal(spawnCalls.length, 1)

    const now = Date.now()
    const initial = desktop.enqueueCommand({ kind: 'system', paused: false, changedAt: now - 500 })
    assert.equal(initial.seq, 0)
    assert.equal(desktop.systemState, null)
    assert.equal(desktop.commands.length, 0)

    assert.equal(desktop.enqueueCommand({ kind: 'system', paused: 'yes', changedAt: now }), null)
    assert.equal(desktop.enqueueCommand({ kind: 'system', paused: true, changedAt: 0 }), null)
    assert.equal(desktop.enqueueCommand({ kind: 'system', paused: true, changedAt: now + 60000 }), null)

    const prior = desktop.enqueueCommand({ kind: 'action', action: 'wake' })
    const preLine = desktop.enqueueCommand({ kind: 'action', action: 'nextLineAuto' })
    const preVoice = desktop.enqueueCommand({ kind: 'action', action: 'voiceAuto' })
    const lock = desktop.enqueueCommand({ kind: 'system', paused: true, changedAt: now - 100 })
    assert.equal(desktop.systemState.paused, true)
    assert.equal(desktop.enqueueCommand({ kind: 'system', paused: false, changedAt: now - 200 }), lock, 'older edge is ignored')
    const unlock = desktop.enqueueCommand({ kind: 'system', paused: false, changedAt: now })
    assert.equal(desktop.systemState.paused, false)
    const postLine = desktop.enqueueCommand({ kind: 'action', action: 'nextLineAuto' })

    const req = new EventEmitter()
    req.headers = { 'last-event-id': String(prior.seq) }
    const writes = []
    const res = {
      destroyed: false,
      writableEnded: false,
      writeHead() {},
      write(chunk) { writes.push(String(chunk)); return true },
      end() { this.writableEnded = true },
    }
    desktop.attachEventClient(req, res)
    const joined = writes.join('')
    assert.ok(joined.includes('"kind":"system"') && joined.includes('"paused":false'))
    assert.equal(joined.includes('"seq":' + preLine.seq), false, 'pre-lock nextLineAuto is filtered on reconnect')
    assert.equal(joined.includes('"seq":' + preVoice.seq), false, 'pre-lock voiceAuto is filtered on reconnect')
    assert.ok(joined.includes('"seq":' + postLine.seq), 'post-unlock auto actions are delivered')

    desktop.enqueueCommand({ kind: 'system', paused: true, changedAt: now + 10 })
    assert.equal(desktop.systemState.paused, true)
    spawnCalls[0].emit('exit', 1, null)
    assert.equal(desktop.systemState.paused, false)
    assert.ok(writes.join('').includes('"paused":false'))
  } finally {
    desktop.dispose()
  }
})
