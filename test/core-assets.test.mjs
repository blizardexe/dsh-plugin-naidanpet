import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const coreSource = fs.readFileSync(path.join(root, 'assets/ui/naiwa-core.js'), 'utf8')
vm.runInThisContext(coreSource, { filename: 'naiwa-core.js' })
const core = globalThis.NaiwaPetCore

function fileExists(relative) {
  return fs.existsSync(path.join(root, 'assets', relative))
}

function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

test('core exposes only the realtime skins with local files and valid fallback', () => {
  assert.ok(core)
  assert.deepEqual(core.SHELLS.map(shell => shell.id), [1, 4])
  for (const shell of core.SHELLS) {
    assert.equal(shell.engine, 'live2d', `${shell.id} is realtime only`)
    assert.equal(shell.kind, 'realtime', `${shell.id} kind`)
    assert.equal(shell.ui, 'naiwa-ui-stage', `${shell.id} stage class`)
    assert.ok(fileExists(shell.thumb), `thumb for shell ${shell.id}`)
    assert.ok(fileExists(shell.file), `file for shell ${shell.id}`)
    for (const theme of ['light', 'dark']) {
      assert.ok(fileExists(core.resolveFallback(shell, theme)), `fallback for ${shell.id}/${theme}`)
    }
    assert.ok(shell.motions.includes('Idle'), `idle motion for ${shell.id}`)
    assert.ok(shell.motions.includes('Sleeping'), `sleeping motion for ${shell.id}`)
  }
  assert.equal(core.shellById(2), null, 'Cubism experiment removed in the second-round revision')
  assert.equal(core.shellById(3), null, 'static is automatic fallback only, not a selectable mode')
  assert.equal(core.shellById(4).theme, 'dark')
  assert.equal('resolveModelPath' in core, false, 'no Cubism model path remains in the core API')
  assert.equal(fs.existsSync(path.join(root, 'assets/ui/naiwa-cubism.js')), false)
  assert.equal(fs.existsSync(path.join(root, 'assets/lab/cubism')), false)
})

test('theme and fallback resolution follow the realtime trial skins', () => {
  const realtime = core.shellById(1)
  const night = core.shellById(4)
  assert.equal(core.resolveTheme(realtime, 'light'), 'light')
  assert.equal(core.resolveTheme(realtime, 'dark'), 'dark')
  assert.equal(core.resolveTheme(night, 'light'), 'dark')
  assert.deepEqual(core.SHELLS.filter(shell => shell.theme === 'auto').map(shell => shell.id), [1])
  assert.deepEqual(core.SHELLS.filter(shell => shell.theme === 'dark').map(shell => shell.id), [4])
  for (const shell of core.SHELLS) {
    assert.equal(core.resolveFallback(shell, 'light'), 'art/static-idle.png')
    assert.equal(core.resolveFallback(shell, 'dark'), 'art/static-idle.png')
  }
})

test('shell labels are distinct product names rather than numeric placeholders', () => {
  const zh = new Set()
  const en = new Set()
  for (const shell of core.SHELLS) {
    assert.ok(shell.labelZh.length > 1, `Chinese label for shell ${shell.id}`)
    assert.ok(shell.labelEn.length > 1, `English label for shell ${shell.id}`)
    assert.doesNotMatch(shell.labelZh, /^shell\s*\d+$/i)
    assert.doesNotMatch(shell.labelEn, /^shell\s*\d+$/i)
    assert.equal(zh.has(shell.labelZh), false)
    assert.equal(en.has(shell.labelEn), false)
    zh.add(shell.labelZh)
    en.add(shell.labelEn)
  }
  assert.deepEqual(core.SHELLS.map(shell => shell.labelZh), ['奶蛋 · 实时绑定', '奶蛋 · 暖夜灯'])
  assert.deepEqual(core.SHELLS.map(shell => shell.labelEn), ['Naidan · Live rig', 'Naidan · Warm night'])
  assert.equal(/Bangumi|Harina|春菜/.test(coreSource), false, 'no old character names in the new core')
})

test('motion candidates cover every lifecycle phase for the realtime rig', () => {
  assert.deepEqual(core.motionCandidates(1, 'idle', false), ['Idle'])
  assert.deepEqual(core.motionCandidates(1, 'thinking', false), ['Think', 'Question'])
  assert.deepEqual(core.motionCandidates(1, 'working', false), ['Notify', 'Tap'])
  assert.deepEqual(core.motionCandidates(1, 'waiting', false), ['Question', 'Idle'])
  assert.deepEqual(core.motionCandidates(1, 'success', false), ['Smile', 'Tap@Body'])
  assert.deepEqual(core.motionCandidates(1, 'error', false), ['Shock', 'Sad'])
  assert.deepEqual(core.motionCandidates(1, 'idle', true), ['Sleeping', 'Idle'])
  assert.deepEqual(core.motionCandidates(4, 'working', false), ['Notify', 'Tap'])
  assert.deepEqual(core.motionCandidates(2, 'thinking', false), [], 'removed Cubism shell has no motion candidates')
})

test('dialogue pools substitute tools, duration, tokens, and errors', () => {
  const thinking = core.lineForPhase('thinking', null)
  assert.ok(core.STATE_LINES.thinking.includes(thinking))

  const projection = {
    phase: 'success',
    tools: [{ id: '1', name: 'pwsh' }, { id: '2', name: 'read' }],
    turnStartedAt: 1000,
    endedAt: 13500,
    durationMs: 12500,
    tokens: { input: 12000, output: 3400, total: 15400, cacheRead: 0, cacheWrite: 0 },
    error: { code: 'E', message: 'something failed' },
  }
  assert.equal(core.toolLabel(projection), 'pwsh / read')
  assert.equal(core.formatDuration(12500), '13s')
  assert.equal(core.formatDuration(12400), '12s')
  assert.equal(core.formatDuration(950), '950ms')
  assert.equal(core.formatTokens(15400), '15.4k')
  assert.equal(core.formatTokens(1200000), '1.2M')
  assert.equal(core.tokenTotal(projection.tokens), 15400)

  const successLines = Array.from({ length: 60 }, () => core.lineForPhase('success', projection))
  assert.ok(successLines.some(line => line.includes('13s')), 'duration placeholder substituted')
  assert.ok(successLines.some(line => line.includes('15.4k')), 'token placeholder substituted')
  const error = core.lineForPhase('error', projection)
  assert.ok(error.includes('something failed'))
  const working = core.lineForPhase('working', projection)
  assert.ok(working.includes('pwsh / read'))
  assert.ok(core.IDLE_QUOTES.includes(core.randomIdleLine()))
  assert.ok(core.IDLE_QUOTES.length > 15)
})

test('original idle pools are unique and the no-repeat picker covers the whole deck', () => {
  assert.ok(core.SITE_IDLE_QUOTES.length >= 25, 'original everyday lines are present')
  assert.ok(core.ORIGINAL_IDLE_QUOTES.length >= 25, 'original character lines are present')
  assert.ok(core.IDLE_QUOTES.length >= 50, 'idle pool is broad enough')
  assert.equal(new Set(core.IDLE_QUOTES).size, core.IDLE_QUOTES.length, 'no duplicate idle lines')
  assert.ok(core.IDLE_QUOTES.every(line => !/Bangumi|春菜|Harina|naiwa\.tv/i.test(line)), 'no copied third-party content')
  const picker = core.createLinePicker()
  const drawn = []
  for (let index = 0; index < core.IDLE_QUOTES.length; index += 1) drawn.push(picker(core.IDLE_QUOTES))
  assert.equal(new Set(drawn).size, core.IDLE_QUOTES.length, 'one full bag has no repeats')
  assert.notEqual(picker(core.IDLE_QUOTES), drawn[drawn.length - 1], 'next bag avoids the previous last line')
})

test('weighted line picker raises other lines, carries recency across rounds, and adopts new lines', () => {
  let roll = 0
  const ordered = core.createLinePicker(() => roll)
  const pool = ['A', 'B', 'C']
  assert.deepEqual(pool.map(() => ordered(pool)), ['A', 'B', 'C'], 'first round covers each line once')
  // A was drawn first last round and is therefore the longest-unseen at the
  // round boundary; 0.55 would pick B if the two candidates had equal weight.
  roll = 0.55
  assert.equal(ordered(pool), 'A', 'earlier-drawn lines retain more weight than recently-drawn lines')
  ordered(pool)
  ordered(pool)
  assert.equal(ordered(pool), 'A', 'same weighting continues on following complete rounds')

  let lastAddedRoll = 0.999999
  const added = core.createLinePicker(() => lastAddedRoll)
  assert.deepEqual(['A', 'B'].map(() => added(['A', 'B'])), ['B', 'A'])
  assert.equal(added(['A', 'B', '新包句']), '新包句', 'a newly added line joins the current round immediately')
  assert.deepEqual(
    [added(['A', 'B', '新包句']), added(['A', 'B', '新包句'])],
    ['B', '新包句'],
    'after the round resets the new line keeps fair recency weight',
  )

  const random = core.createLinePicker(seededRandom(42))
  const full = []
  for (let index = 0; index < core.IDLE_QUOTES.length; index += 1) full.push(random(core.IDLE_QUOTES))
  assert.equal(new Set(full).size, core.IDLE_QUOTES.length, 'weighted round still covers all 843 built-in idle lines')
  for (let index = 1; index < full.length; index += 1) assert.notEqual(full[index], full[index - 1], 'no adjacent repeat')
  const secondRound = []
  for (let index = 0; index < core.IDLE_QUOTES.length; index += 1) secondRound.push(random(core.IDLE_QUOTES))
  assert.equal(new Set(secondRound).size, core.IDLE_QUOTES.length, 'the next weighted round covers the whole pool again')
})

test('state selector applies weighted rounds to custom packs and keeps template weights across values', () => {
  const book = core.normalizeLineBook({
    customPacks: [{
      id: 'phase-pack',
      name: '新语句包',
      lines: [
        { text: '想甲', category: 'thinking' },
        { text: '想乙', category: 'thinking' },
        { text: '想丙', category: 'thinking' },
        { text: '处理 {tool}', category: 'working' },
        { text: '等待 {tool}', category: 'working' },
        { text: '睡甲', category: 'sleeping' },
        { text: '睡乙', category: 'sleeping' },
      ],
    }],
    activePacks: ['phase-pack'],
  })
  const selector = core.createLineSelector(seededRandom(7))
  const thoughts = [selector.phase('thinking', {}, book), selector.phase('thinking', {}, book), selector.phase('thinking', {}, book)]
  assert.deepEqual(new Set(thoughts), new Set(['想甲', '想乙', '想丙']), 'new pack thinking lines all enter the weighted round')
  const workOne = selector.phase('working', { tools: [{ name: 'pwsh' }] }, book)
  const workTwo = selector.phase('working', { tools: [{ name: 'read' }] }, book)
  assert.deepEqual(
    new Set([workOne.split(' ')[0], workTwo.split(' ')[0]]),
    new Set(['处理', '等待']),
    'placeholder templates keep weights when the rendered value changes',
  )
  assert.ok(workOne.endsWith('pwsh') && workTwo.endsWith('read'), 'picked templates render with the current projection')
  const sleeps = [selector.sleep(book), selector.sleep(book)]
  assert.deepEqual(new Set(sleeps), new Set(['睡甲', '睡乙']), 'sleep pool uses the same weighted mechanism')
})

test('live Client and preview route idle and state pools through the stateful weighted selector', () => {
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.match(client, /const lineSelectorRef = useRef\(null\)\s+if \(!lineSelectorRef\.current\) lineSelectorRef\.current = core\.createLineSelector\(\)/)
  assert.match(client, /lineSelectorRef\.current\.idle\(lineBookRef\.current\)/)
  assert.match(client, /lineSelectorRef\.current\.phase\(targetPhase, targetProjection, lineBookRef\.current, previousLine\)/)
  assert.match(client, /lineSelectorRef\.current\.sleep\(lineBookRef\.current, previous\)/)
  assert.doesNotMatch(client, /core\.lineForPhase\(|core\.sleepLine\(/)
  assert.match(previewJs, /var lineSelector = core\.createLineSelector\(\)/)
  assert.match(previewJs, /return lineSelector\.idle\(lineBook\)/)
  assert.match(previewJs, /return lineSelector\.phase\(state, mockProjectionFor\(state\), lineBook, currentLine\)/)
  assert.match(previewJs, /currentLine = lineSelector\.sleep\(lineBook, currentLine\)/)
  assert.doesNotMatch(previewJs, /core\.lineForPhase\(|core\.sleepLine\(|linePicker\(/)
})

test('original idle pools compose into a unique built-in deck with stable override indices', () => {
  const plain = core.SITE_IDLE_QUOTES.length + core.ORIGINAL_IDLE_QUOTES.length
  assert.equal(core.OFFICIAL_IDLE_QUOTES.length, 0, 'no scraped lines in the private trial')
  assert.equal(core.IDLE_QUOTES.length, plain)
  assert.equal(new Set(core.IDLE_QUOTES).size, plain)
  assert.deepEqual(core.IDLE_QUOTES.slice(0, plain), core.SITE_IDLE_QUOTES.concat(core.ORIGINAL_IDLE_QUOTES))
  assert.equal(core.IDLE_QUOTES.includes('人生就像一个茶几，上面摆满了杯具'), false)
})

test('line book edits built-in lines, adds custom lines, and feeds every pool', () => {
  assert.deepEqual(core.normalizeLineBook({
    overrides: { 'idle:0': '  改写第一句  ', 'bad:0': 'ignored', 'thinking:200': 'ignored' },
    custom: { idle: [' 我的句子 ', '', 'Second'], thinking: ['  new thought  '] },
  }), {
    overrides: { 'idle:0': '改写第一句' },
    customPacks: [{
      id: 'legacy-custom',
      name: '旧自定义语句',
      lines: [
        { text: '我的句子', category: 'idle' },
        { text: 'Second', category: 'idle' },
        { text: 'new thought', category: 'thinking' },
      ],
    }],
    activePacks: ['naiwa-native', 'dsh-state', 'legacy-custom'],
    nativeHiddenLines: [],
  })

  const book = {
    overrides: { 'idle:0': '改写的开头', 'thinking:1': '改写的思考' },
    custom: { idle: ['我自己写的句子'], thinking: ['自定义思考'], success: ['自定义完成 {duration}'] },
  }
  const idle = core.linePool('idle', book)
  assert.equal(idle[0], '改写的开头')
  assert.equal(idle.length, core.IDLE_QUOTES.length + 1)
  assert.equal(idle[idle.length - 1], '我自己写的句子')
  assert.equal(core.linePool('thinking', book)[1], '改写的思考')
  assert.equal(core.linePool('thinking', book).at(-1), '自定义思考')
  assert.equal(core.linePool('workingGeneric', book).length, core.STATE_LINES.workingGeneric.length)

  const customSuccess = Array.from({ length: 80 }, () => core.lineForPhase('success', { durationMs: 2300, tokens: { total: 99 } }, book))
  assert.ok(customSuccess.every(line => !line.includes('{duration}') && !line.includes('{tokens}')))
  assert.ok(customSuccess.some(line => line === '自定义完成 2.3s'))

  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => { store.set(key, String(value)) } },
  })
  try {
    core.saveLineBook('line-test', book)
    assert.deepEqual(core.loadLineBook('line-test'), core.normalizeLineBook(book))
    store.set('line-test', '{broken')
    assert.deepEqual(core.loadLineBook('line-test'), core.emptyLineBook())
  } finally {
    if (originalDescriptor) Object.defineProperty(globalThis, 'localStorage', originalDescriptor)
    else delete globalThis.localStorage
  }
})

test('statement packages separate BGM native / DSH state / custom, filter pools, and sum to the old source set', () => {
  const empty = core.emptyLineBook()
  assert.deepEqual(empty.activePacks, ['naiwa-native', 'dsh-state'])
  assert.deepEqual(empty.customPacks, [])
  const entries = core.linePackEntries(empty)
  const naiwa = entries.filter(entry => entry.packId === 'naiwa-native')
  const dsh = entries.filter(entry => entry.packId === 'dsh-state')
  assert.equal(naiwa.length, core.SITE_IDLE_QUOTES.length + core.OFFICIAL_IDLE_QUOTES.length)
  assert.equal(dsh.length, core.ORIGINAL_IDLE_QUOTES.length + core.LINE_CATEGORY_KEYS.filter(key => key !== 'idle').reduce((total, key) => total + core.linePool(key, { activePacks: ['dsh-state'] }).length, 0))
  assert.equal(core.linePool('idle', empty).length, core.IDLE_QUOTES.length)
  assert.equal(new Set(entries.map(entry => entry.text)).size, entries.length, 'package split keeps each built-in line once')
  assert.ok(entries.some(entry => entry.packId === 'naiwa-native' && entry.text === core.SITE_IDLE_QUOTES[0]))
  const hiddenBook = core.normalizeLineBook({ nativeHiddenLines: ['idle:0', 'not-a-line'] })
  assert.deepEqual(hiddenBook.nativeHiddenLines, ['idle:0'])
  assert.equal(core.linePool('idle', hiddenBook).length, core.IDLE_QUOTES.length - 1)
  assert.equal(core.linePackEntries(hiddenBook).find(entry => entry.packId === 'naiwa-native' && entry.index === 0).disabled, true)

  const book = core.normalizeLineBook({
    customPacks: [
      { id: 'mine', name: '我的包', lines: [{ text: '只属于我的待机句', category: 'idle' }, { text: '只属于我的思考句', category: 'thinking' }] },
      { id: 'extra', name: '另一个包', lines: [{ text: '第二条待机', category: 'idle' }] },
    ],
    activePacks: ['mine'],
  })
  assert.deepEqual(core.linePool('idle', book), ['只属于我的待机句'])
  assert.deepEqual(core.linePool('thinking', book), ['只属于我的思考句'])
  assert.deepEqual(core.linePool('idle', core.normalizeLineBook({ customPacks: book.customPacks, activePacks: ['mine', 'extra'] })), ['只属于我的待机句', '第二条待机'])
  const onlyBgm = core.normalizeLineBook({ activePacks: ['naiwa-native'] })
  assert.equal(core.linePool('idle', onlyBgm).length, naiwa.length)
  assert.equal(core.linePool('thinking', onlyBgm).length, 0)
  assert.ok(core.lineForPhase('thinking', {}, onlyBgm, '').length > 0, 'empty category falls back to the selected idle pool')
  const invalid = core.normalizeLineBook({ customPacks: [{ id: 'naiwa-native', name: 'x', lines: [] }], activePacks: ['missing'] })
  assert.notEqual(invalid.customPacks[0].id, 'naiwa-native', 'custom ids cannot shadow built-ins')
  assert.deepEqual(invalid.activePacks, ['naiwa-native', 'dsh-state', invalid.customPacks[0].id], 'empty selection normalizes to all packs')
})

test('model drag clamp follows the model center and allows clipping on every screen edge', () => {
  assert.deepEqual(core.clampModelCenter(400, 300, 170, 310, 1200, 900), { x: 400, y: 300 })
  assert.deepEqual(core.clampModelCenter(-9999, -9999, 170, 310, 1200, 900), { x: -85, y: -155 }, 'center may reach the top-left edge')
  assert.deepEqual(core.clampModelCenter(9999, 9999, 170, 310, 1200, 900), { x: 1115, y: 745 }, 'center may reach the bottom-right edge')
  assert.deepEqual(core.clampModelCenter(500, 800, 170, 310, 1200, 900), { x: 500, y: 745 }, 'bottom drag no longer stops at the stage edge')
})

test('voice volume and pet scale settings are clamped and the player follows volume', () => {
  assert.equal(core.DEFAULT_SETTINGS.volume, 20)
  assert.equal(core.normalizeSettings({ volume: 150 }).volume, 100)
  assert.equal(core.normalizeSettings({ volume: -5 }).volume, 0)
  assert.equal(core.normalizeSettings({ volume: 'loud' }).volume, 20)
  assert.equal(core.normalizeSettings({ scale: 9 }).scale, 1.6)
  assert.equal(core.normalizeSettings({ scale: 0.1 }).scale, 0.6)
  assert.equal(core.normalizeSettings({ scale: 1.234 }).scale, 1.25)
  assert.equal(core.normalizeSettings({}).bubbleScale, 1)
  assert.equal(core.normalizeSettings({ bubbleScale: 9 }).bubbleScale, 1.6)
  assert.equal(core.normalizeSettings({ bubbleScale: 0.1 }).bubbleScale, 0.6)
  assert.equal(core.normalizeSettings({ bubbleScale: 1.234 }).bubbleScale, 1.25)
  assert.equal(core.normalizeSettings({ displayMode: 'desktop' }).displayMode, 'both', 'legacy tray mode becomes both')
  assert.equal(core.normalizeSettings({ displayMode: 'dsh' }).displayMode, 'web', 'legacy dsh mode becomes web')
  assert.equal(core.normalizeSettings({ displayMode: 'desktopOnly' }).displayMode, 'both', 'old desktopOnly now also keeps the DSH dock')
  assert.equal(core.normalizeSettings({ displayMode: 'both' }).displayMode, 'both')
  assert.equal(core.normalizeSettings({ displayMode: 'none' }).displayMode, 'web', 'old none now falls back to in-DSH only')
  assert.equal(core.normalizeSettings({ displayMode: 'nonsense' }).displayMode, 'web')
  assert.equal(core.isWebDisplay('web'), true)
  assert.equal(core.isWebDisplay('desktopOnly'), true)
  assert.equal(core.isWebDisplay('both'), true)
  assert.equal(core.isWebDisplay('none'), true)
  assert.equal(core.isDesktopDisplay('web'), false)
  assert.equal(core.isDesktopDisplay('desktopOnly'), true)
  assert.equal(core.isDesktopDisplay('both'), true)
  assert.equal(core.isDesktopDisplay('none'), false)
  assert.equal(core.normalizeLineDwell(0), core.LINE_DWELL_MIN)
  assert.equal(core.normalizeLineDwell(999), core.LINE_DWELL_MAX)
  assert.equal(core.normalizeLineDwell(42.4), 42)
  assert.equal(core.normalizeLineDwell('bad'), core.LINE_DWELL_DEFAULT)
  assert.equal(core.idleDelay(42), 42000)
  assert.equal(core.idleDelay(), core.LINE_DWELL_DEFAULT * 1000)
  assert.deepEqual(core.normalizeSettings({ bubbleOffset: { x: 1.2, y: -4.6 }, menuOffset: 'bad' }).bubbleOffset, { x: 1, y: -5 })
  assert.deepEqual(core.normalizeSettings({ menuOffset: 'bad' }).menuOffset, { x: 0, y: 0 })
  assert.deepEqual(core.normalizeSettings({ dockOffset: { x: 20.4, y: 8.6 } }).dockOffset, { x: 20, y: 9 })
  assert.deepEqual(core.normalizeSettings({ dockOffset: 'bad' }).dockOffset, { x: 0, y: 0 })

  assert.equal(core.DEFAULT_SETTINGS.voice, false)
  assert.equal(core.normalizeSettings({ voice: true }).voice, true)
  const player = core.createVoicePlayer('assets/', 35)
  assert.equal(player.configured, true, 'local chirps are configured')
  assert.equal(player.play(29), null, 'an invalid voice ID is ignored')
  assert.equal(player.getVolume(), 35)
  player.setVolume(70)
  assert.equal(player.getVolume(), 70)
  player.setVolume(250)
  assert.equal(player.getVolume(), 100)
  assert.equal(player.play(), null)
})

test('Live2D viewport has extra headroom for the largest model bounds', () => {
  const originalMatchMedia = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia')
  try {
    if (originalMatchMedia) Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: () => ({ matches: false }) })
    else delete globalThis.matchMedia
    const desktop = core.viewportStage()
    assert.deepEqual(desktop, { width: 280, height: 450, scale: 1, x: 72, y: 72 })
    // Measured getBounds() of the classic model is 201.6 x 367.6 CSS px;
    // before 1.2 the 180 x 350 canvas clipped its right and bottom hair.
    assert.ok(desktop.width >= 201.6 && desktop.height >= 367.6)
    assert.ok(desktop.x + 201.6 <= desktop.width && desktop.y + 367.6 <= desktop.height, 'all model bounds fit with padding')

    // DSH animates its window from small to large on startup; the stage must
    // not shrink when a temporary narrow viewport matches a media query.
    Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: () => ({ matches: true }) })
    assert.deepEqual(core.viewportStage(), desktop, 'stage is width-independent')
  } finally {
    if (originalMatchMedia) Object.defineProperty(globalThis, 'matchMedia', originalMatchMedia)
    else delete globalThis.matchMedia
  }
})

test('settings normalize and persist through a localStorage-shaped store', () => {
  assert.deepEqual(core.normalizeSettings(null), core.DEFAULT_SETTINGS)
  assert.deepEqual(core.normalizeSettings({
    position: { right: 12.4, bottom: 88.8 },
    bubbleAnchor: { right: 40.4, bottom: 120.6 },
    menuAnchor: { right: 44.6, bottom: 55.4 },
    statusNote: '  今天也辛苦了  ',
    statusNoteColor: '#123456',
    shell: 4,
    balloon: false,
    voice: false,
    voicePack: 'clear',
    volume: 60,
    lineDwellSeconds: 42.4,
    voiceDwellSeconds: 73.6,
    menuGreeting: '  自定义  问候语  ',
    showStatus: false,
    hidden: true,
    scale: 1.25,
    bubbleScale: 1.3,
    rolling: true,
    rollDistance: 244,
    displayMode: 'both',
    bubbleOffset: { x: 10, y: -4 },
    menuOffset: { x: -6, y: 12 },
    dockOffset: { x: 5.6, y: -2.4 },
  }), {
    position: { right: 12, bottom: 89 },
    bubbleAnchor: { right: 40, bottom: 121 },
    menuAnchor: { right: 45, bottom: 55 },
    statusNote: '今天也辛苦了',
    statusNoteColor: '#123456',
    shell: 4,
    balloon: false,
    voice: false,
    voicePack: 'lark',
    volume: 60,
    lineDwellSeconds: 42,
    voiceDwellSeconds: 74,
    menuGreeting: '自定义 问候语',
    showStatus: false,
    hidden: true,
    scale: 1.25,
    bubbleScale: 1.3,
    rolling: true,
    rollDistance: 240,
    displayMode: 'both',
    bubbleOffset: { x: 10, y: -4 },
    menuOffset: { x: -6, y: 12 },
    dockOffset: { x: 6, y: -2 },
  })
  assert.equal(core.normalizeSettings({ shell: 999 }).shell, 1)
  assert.equal(core.normalizeSettings({ balloon: 'yes' }).balloon, true)
  assert.equal(core.normalizeSettings({ position: { right: 'nope', bottom: 1 } }).position, null)
  assert.equal(core.normalizeSettings({ position: { x: 15, y: 30 } }).position, null, 'legacy absolute positions are rejected')

  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)) },
    },
  })
  try {
    core.saveSettings('test-key', { shell: 4, balloon: false, position: { right: 3, bottom: 4 } })
    assert.ok(store.has('test-key'))
    assert.deepEqual(core.loadSettings('test-key'), {
      position: { right: 3, bottom: 4 },
      bubbleAnchor: null,
      menuAnchor: null,
      statusNote: '',
      statusNoteColor: null,
      shell: 4,
      balloon: false,
      voice: false,
      voicePack: 'lark',
      volume: 20,
      lineDwellSeconds: 25,
      voiceDwellSeconds: 25,
      menuGreeting: core.MENU_GREETING_DEFAULT,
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
    store.set('test-key', '{not json')
    assert.deepEqual(core.loadSettings('test-key'), core.DEFAULT_SETTINGS)
  } finally {
    if (originalDescriptor) Object.defineProperty(globalThis, 'localStorage', originalDescriptor)
    else delete globalThis.localStorage
  }
})

test('all runtime artwork and styles are local and deliberately independent of the old plugin', () => {
  const pieces = JSON.parse(fs.readFileSync(path.join(root, 'assets/art/pieces.json'), 'utf8')).pieces
  for (const [name, piece] of Object.entries(pieces)) {
    const file = path.join(root, 'assets/art', piece.file)
    assert.ok(fs.existsSync(file), `piece ${name}`)
    const bytes = fs.readFileSync(file)
    assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG', `${name} is a real PNG`)
    assert.ok(bytes.length > 500, `${name} is not empty`)
  }
  assert.ok(pieces.body && pieces.socket_l && pieces.socket_r && pieces.iris_l && pieces.iris_r && pieces.pupil_l && pieces.pupil_r && pieces.mouth_open && pieces.mouth_closed)
  for (const relative of ['art/static-idle.png', 'art/thumb-realtime.png', 'art/thumb-night.png']) {
    assert.ok(fileExists(relative), relative)
  }
  const uiCss = fs.readFileSync(path.join(root, 'assets/ui/naiwa-ui.css'), 'utf8')
  const urls = [...uiCss.matchAll(/url\("([^"]+)"\)/g)].map(match => match[1]).filter(value => !value.startsWith('data:'))
  assert.ok(urls.length >= 1)
  for (const relative of urls) assert.ok(fs.existsSync(path.join(root, 'assets/ui', relative)), `css asset ${relative}`)
  for (const selector of ['.naiwa-scope #robot {', '.naiwa-scope #naiwa_shell .naiwa_body {', '.naiwa-body-hit {', '.naiwa_balloon_pink .inner {', '.naiwa_rig-canvas'])
    if (selector === '.naiwa_rig-canvas') continue
    else assert.ok(uiCss.includes(selector), `base selector ${selector}`)
  assert.ok(uiCss.includes('--naiwa-paper-line'), 'honey/cream palette variables exist')
  assert.match(uiCss, /--naiwa-pet-text:\s*#57452a/i)
  assert.match(uiCss, /\.naiwa-scope #naiwa_shell \.naiwa_body\s*\{[\s\S]*?background:\s*url\("\.\.\/art\/static-idle\.png"\)/)
  assert.ok(!uiCss.includes('/img/ukagaka/'))
  for (const old of ['assets/shells', 'assets/live2d', 'assets/voices', 'assets/lines', 'assets/ui/naiwa-ukagaka.css', 'assets/ui/oml-cubism4.min.js']) {
    assert.equal(fs.existsSync(path.join(root, old)), false, `${old} must not be copied from the reference`)
  }
  for (const file of [
    'assets/ui/icons/ico_customize.svg', 'assets/ui/icons/ico_robot_open.svg', 'assets/ui/icons/ico_robot_close.svg',
    'assets/ui/naiwa-ui.css', 'assets/ui/naiwa-core.js', 'assets/ui/naiwa-preview.js', 'assets/ui/naiwa-line-editor.js',
    'desktop.html', 'desktop-host.js', 'desktop/main.cjs', 'desktop/preload.cjs', 'preview.html',
  ]) assert.ok(fs.existsSync(path.join(root, file)), file)
  for (const runtimeFile of ['index.js', 'desktop-host.js', 'client.js', 'assets/ui/naiwa-core.js', 'assets/ui/naiwa-line-editor.js', 'assets/ui/naiwa-preview.js', 'assets/ui/naiwa-ui.css', 'preview.html', 'desktop.html']) {
    const text = fs.readFileSync(path.join(root, runtimeFile), 'utf8')
    assert.ok(!/https?:\/\/naiwa\.tv/.test(text), `${runtimeFile} must not hot-link assets`)
    assert.ok(!/Bangumi|春菜|Harina/.test(text), `${runtimeFile} must not carry the old brand`)
  }
  assert.ok(!fs.existsSync(path.join(root, 'assets/ui/naiwa-ukagaka.css')))
})

test('realtime rig loads its own layered art and exposes motion/pointer controller hooks', async () => {
  assert.match(coreSource, /function createNaidanRig\(/)
  assert.match(coreSource, /function createLive2DController\(/)
  assert.match(coreSource, /RIG_PIECE_NAMES = \[/)
  for (const piece of core.RIG_PIECE_NAMES) assert.ok(fileExists('art/' + piece + '.png'), piece)
  assert.ok(coreSource.includes('NAIDAN_GEOMETRY') && coreSource.includes('NAIDAN_PARAM_IDS'))
  assert.ok(coreSource.includes('setPointer: function'))
  assert.ok(coreSource.includes('clearPointer: function'))
  assert.ok(coreSource.includes('function drawMoodMarks('))
  assert.ok(coreSource.includes("case 'thinking':"))
  const fallbacks = []
  const controller = core.createLive2DController({ assetBase: 'assets/', onFallback: (reason) => fallbacks.push(reason) })
  assert.equal(typeof controller.load, 'function')
  assert.equal(typeof controller.playMotion, 'function')
  assert.equal(typeof controller.playGroup, 'function')
  assert.equal(typeof controller.destroy, 'function')
  assert.equal(controller.ready, false)
  assert.equal(await controller.load({ shellId: 2, theme: 'light' }), false, 'removed experiment shell is not a stage')
  controller.destroy()
  assert.equal(fallbacks.length, 0, 'selecting a static skin does not invoke an async fallback')
})

test('bundle manifest matches the published loader and display contract', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-plugin-naiwapet')
  assert.equal('private' in pkg, false)
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.repository.url, 'git+https://github.com/blizardexe/dsh-plugin-naidanpet.git')
  assert.equal('publishConfig' in pkg, false)
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.exports['./client'], './client.js')
  for (const entry of ['assets/art', 'assets/icon-180.png', 'assets/ui', 'assets/chirps/lark', 'docs', 'screenshots.json', 'scripts', 'preview.html', 'desktop.html', 'desktop', 'desktop-host.js', 'icon.svg', 'README.md', 'THIRD_PARTY_NOTICES.md', 'LICENSE']) {
    assert.ok(pkg.files.includes(entry), `files entry ${entry}`)
  }
  assert.match(pkg.engines.dsh, /^\^0\.3\.0-rc\.2 \|\| \^0\.4\.0-rc\.1$/)
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  assert.match(client, /id: 'dsh-plugin-naiwapet'/)
  assert.match(client, /ctx\.slots\.inject\('shell\.overlay'/)
  assert.match(client, /name: 'shell\.overlay'/)
  assert.match(client, /name: 'settings\.section'/)
  const patch = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id: naiwa-pet/)
  assert.match(patch, /name: dsh-plugin-naiwapet/)
  for (const localeFile of ['locale/zh.json', 'locale/en.json']) {
    const locale = JSON.parse(fs.readFileSync(path.join(root, localeFile), 'utf8'))
    assert.ok(locale.meta.title.length > 3)
    assert.ok(locale.meta.description.length > 40)
  }
  assert.equal(pkg.icon, 'icon.svg')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./package.json'], './package.json')
  const iconSvg = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8')
  assert.ok(Buffer.byteLength(iconSvg) < 256 * 1024, 'DSH icon size limit')
  assert.match(iconSvg, /^<svg[^>]*viewBox="0 0 128 128"/)
  assert.match(iconSvg, /<\/svg>\s*$/)
})

test('preview.html loads only packaged assets and exposes every debug control', () => {
  const html = fs.readFileSync(path.join(root, 'preview.html'), 'utf8')
  const localRefs = [...html.matchAll(/(?:href|src)="(assets\/[^"]+)"/g)].map(match => match[1])
  assert.ok(localRefs.length >= 5)
  for (const relative of localRefs) assert.ok(fs.existsSync(path.join(root, relative)), `preview asset ${relative}`)
  assert.equal([...html.matchAll(/data-preview-state="(idle|thinking|working|waiting|success|error)"/g)].length, 6)
  assert.equal([...html.matchAll(/data-preview-theme="(light|dark|auto)"/g)].length, 3)
  for (const id of [
    'naiwa-preview-scope', 'naiwa_shell', 'robot_balloon', 'naiwa-preview-skin', 'naiwa-preview-panel',
    'naiwa-dock-panel', 'naiwa-dock-bubble', 'naiwa-dock-voice', 'naiwa-dock-robot', 'naiwa-dock-menu', 'naiwa-dock-grip',
    'naiwa-preview-volume', 'naiwa-preview-scale', 'naiwa-preview-bubble-scale', 'naiwa-preview-lines',
    'naiwa-preview-reset-drag', 'naiwa-preview-sleep', 'naiwa-preview-engine', 'naiwa-preview-live2d-state',
  ]) assert.match(html, new RegExp(`id="${id}"`), id)
  assert.match(html, /assets\/ui\/naiwa-core\.js/)
  assert.match(html, /assets\/ui\/naiwa-line-editor\.js/)
  assert.match(html, /assets\/ui\/naiwa-preview\.js/)
  assert.ok(!html.includes('naiwa-naiwa.css'))
  assert.ok(!/Bangumi|春菜|Harina/.test(html))
})

test('state lines avoid the rendered previous line as well as raw templates', () => {
  const projection = {
    phase: 'working',
    tools: [{ id: '1', name: 'pwsh' }],
    durationMs: null,
    tokens: { total: 0 },
    error: null,
  }
  const visiblePool = core.linePool('working', undefined).map(template => template.replaceAll('{tool}', 'pwsh'))
  assert.ok(visiblePool.length > 1)
  assert.equal(new Set(visiblePool).size, visiblePool.length)
  for (const previous of visiblePool) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const next = core.lineForPhase('working', projection, undefined, previous)
      assert.notEqual(next, previous, 'a manual click during working must visibly change the sentence when another exists')
      assert.ok(visiblePool.includes(next))
    }
  }
})

test('line and voice dwell calculations stay independent', () => {
  assert.equal(core.idleDelay(37), 37000)
  assert.equal(core.voiceDelay(9), 9000)
  assert.equal(core.idleDelay(), core.LINE_DWELL_DEFAULT * 1000)
  assert.equal(core.voiceDelay(), core.VOICE_DWELL_DEFAULT * 1000)
  assert.equal(core.voiceDelay(999), core.LINE_DWELL_MAX * 1000)
  assert.equal(core.idleDelay(0), core.LINE_DWELL_MIN * 1000)
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.match(previewJs, /beforeVoiceDwell !== settings\.voiceDwellSeconds/)
  assert.match(previewJs, /var lineDwellChanged = remoteInitialized && beforeLineDwell !== settings\.lineDwellSeconds/)
  assert.match(previewJs, /var voiceTimingChanged = remoteInitialized && \(/)
  assert.match(previewJs, /if \(lineDwellChanged\) clearRemoteLineTimer\(\)/)
  assert.match(previewJs, /if \(voiceTimingChanged\) clearRemoteVoiceTimer\(\)/)
  assert.match(previewJs, /function receiveRemoteSettings[\s\S]{0,600}Object\.assign\(\{\}, previous, nextSettings\)/)
  assert.match(previewJs, /voice\.play\(previewState, true\)\s+remoteAction\('voiceAuto'\)/)
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const tick = client.slice(client.indexOf("else if (command.action === 'voiceAuto')"), client.indexOf("else if (command.action === 'momo')"))
  assert.match(tick, /helperOwnsIdle && settings\.voice/)
  assert.doesNotMatch(tick, /voicePlayer\.play/)
  assert.match(previewJs, /command\.voiceHandled = true/)
  assert.match(client, /showNextLine\(!command\.voiceHandled\)/)
  assert.match(client, /handleMomo\(!command\.voiceHandled\)/)
  assert.match(previewJs, /remoteAction\('nextLineAuto'\)/)
})

test('menus, skin panel and editors are non-blocking surfaces for both timers', () => {
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.doesNotMatch(client, /if \(phase !== 'idle' \|\| sleeping \|\| menuOpen \|\| panelOpen \|\| settings\.hidden\)/)
  assert.match(client, /if \(!core\.phaseAllowsAutoRotation\(phase\) \|\| sleeping \|\| settings\.hidden \|\| !settings\.voice\) \{/)
  assert.doesNotMatch(client, /phase === 'idle' && !menuOpen/)
  assert.match(client, /const showNextLine = useCallback\(\(playVoice = true\) => \{\s*wake\(\)\s*resetTimers\(\)/, 'manual click no longer needs to dismiss the menu to keep timers alive')
  assert.match(previewJs, /function helperIdleAllowed\(\) \{\s*return !helperSuppressed && core\.isDesktopDisplay\(settings\.displayMode\)\s*&& core\.phaseAllowsAutoRotation\(previewState\) && !settings\.hidden && !sleeping\s*\}/)
  assert.match(previewJs, /function resetLocalTimers\(\)/)
  assert.match(previewJs, /var localVoiceTimer = null/)
  assert.match(previewJs, /nextMenuSignature === menuRenderSignature\) return/)
  assert.match(previewJs, /nextPanelSignature === panelRenderSignature\) return/)
  assert.match(previewJs, /if \(!core\.phaseAllowsAutoRotation\(previewState\) \|\| settings\.hidden \|\| sleeping\) \{\s*if \(idleRotationTimer !== null\)/)
  assert.doesNotMatch(previewJs, /if \(menuOpen \|\| panelOpen\)[\s\S]{0,120}menuOpen = false[\s\S]{0,100}panelOpen = false/)
})

test('display-mode handoff keeps independent deadlines without reconnecting SSE or resetting both timers', () => {
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.match(client, /const lineDueAtRef = useRef\(null\)/)
  assert.match(client, /const voiceDueAtRef = useRef\(null\)/)
  assert.match(client, /const helperOwnsIdle = core\.isDesktopDisplay\(settings\.displayMode\) && desktopStatus\.running/)
  assert.match(client, /const remaining = Math\.max\(0, lineDueAtRef\.current - Date\.now\(\)\)/)
  assert.match(client, /const remaining = Math\.max\(0, voiceDueAtRef\.current - Date\.now\(\)\)/)
  assert.match(client, /lineDueAt: Number\.isFinite\(lineDueAtRef\.current\) \? lineDueAtRef\.current : null/)
  assert.match(client, /voiceDueAt: Number\.isFinite\(voiceDueAtRef\.current\) \? voiceDueAtRef\.current : null/)
  assert.match(client, /if \(phase === 'idle' && !sleepingRef\.current\) \{\s*lineDueAtRef\.current = Date\.now\(\) \+ core\.idleDelay\(settings\.lineDwellSeconds\)/)
  assert.match(client, /command\.action === 'voiceAuto'[\s\S]{0,450}voiceDueAtRef\.current = \(command\.receivedAt \|\| Date\.now\(\)\) \+ core\.voiceDelay\(settings\.voiceDwellSeconds\)/)
  assert.match(client, /source\.close\(\)\s*\}\s*\}, \[\]\)/, 'SSE effect must not depend on displayMode')
  assert.match(client, /\[power, webOnlyVoiceSuppressed, phase, sleeping, settings\.hidden, settings\.lineDwellSeconds, nextIdleLine, nextPhaseLine, settings\.displayMode, desktopStatus\.running, lineTimerNonce\]/)
  assert.doesNotMatch(client, /\[phase, sleeping, settings\.hidden, settings\.shell, settings\.lineDwellSeconds/)
  const toggleVoice = client.slice(client.indexOf('const toggleVoice = () =>'), client.indexOf('const handleVoiceHotspot'))
  assert.match(client, /voicePlayer\.sync\(settings, phase, sleeping, mainId, !helperOwnsIdle && !oldResult && !webOnlyVoiceSuppressed\)/)
  assert.doesNotMatch(toggleVoice, /resetTimers\(\)/, 'toggling voice must not restart the sentence timer')

  assert.match(previewJs, /var remoteLineDueAt = null/)
  assert.match(previewJs, /var remoteVoiceDueAt = null/)
  assert.match(previewJs, /var remoteAwaitTimers = true/)
  assert.match(previewJs, /if \(remoteAwaitTimers\) return/)
  assert.match(previewJs, /remoteLineDueAt = snapshotLineDueAt/)
  assert.match(previewJs, /remoteVoiceDueAt = snapshotVoiceDueAt/)
  assert.match(previewJs, /if \(helperIdleOwnerNow && \(!wasHelperIdleOwner \|\| remoteAwaitTimers\)\)/)
  assert.match(previewJs, /previous\.displayMode !== settings\.displayMode\) \{\s*remoteAwaitTimers = remoteLayer === 'model' && helperIdleAllowed\(\)/)
  assert.doesNotMatch(previewJs, /if \(dwellChanged\) resetRemoteTimers\(\)/)
  assert.match(previewJs, /function resetRemoteTimers\(scope\)/)
  assert.match(previewJs, /if \(scope !== 'voice'\) clearRemoteLineTimer\(\)/)
  assert.match(previewJs, /if \(scope !== 'line'\) clearRemoteVoiceTimer\(\)/)
  assert.match(previewJs, /function resetLocalLineTimer\(\)/)
  assert.match(previewJs, /function resetLocalVoiceTimer\(\)/)
  const lineSlider = previewJs.slice(previewJs.indexOf("makeRangeControl('语句间隔'"), previewJs.indexOf("makeRangeControl('语音间隔'"))
  assert.match(lineSlider, /else resetLocalLineTimer\(\)/)
  assert.doesNotMatch(lineSlider, /resetLocalTimers\(\)/)
  const voiceRange = previewJs.slice(previewJs.indexOf("makeRangeControl('语音间隔'"), previewJs.indexOf("controls.appendChild(make('div', { className: 'naiwa-menu-modes' }", previewJs.indexOf("makeRangeControl('语音间隔'")))
  assert.match(voiceRange, /else resetLocalVoiceTimer\(\)/)
  assert.doesNotMatch(voiceRange, /resetLocalTimers\(\)/)
})

test('automatic line acknowledgement has no fixed timeout and manual interactions clear it', () => {
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.doesNotMatch(previewJs, /pendingAutoAdvanceTimer|1800/)
  assert.match(previewJs, /pendingAutoAdvance = true\s+remoteAction\('nextLineAuto'\)/)
  const slice = (start, end) => {
    const begin = previewJs.indexOf(start)
    const finish = previewJs.indexOf(end, begin + start.length)
    assert.ok(begin >= 0 && finish > begin, `missing slice ${start}`)
    return previewJs.slice(begin, finish)
  }
  const arm = slice('  function armIdleTimers() {', '    // Standalone preview mirrors')
  assert.match(arm, /if \(!idleAllowed\) \{\s*clearRemoteLineTimer\(\)\s*clearRemoteVoiceTimer\(\)\s*pendingAutoAdvance = false/)
  const showNext = slice('  function showNextLine() {', '  function openSkinPanel() {')
  assert.match(showNext, /if \(REMOTE\) \{[\s\S]{0,220}pendingAutoAdvance = false\s+resetRemoteTimers\(\)/)
  const momo = slice('  function momo() {', '  function handleVoiceHotspot(event) {')
  assert.match(momo, /if \(REMOTE\) \{[\s\S]{0,300}pendingAutoAdvance = false\s+remoteAction\('momo'\)/)
  assert.match(momo, /resetLocalTimers\(\)/, 'local momo still resets both timers')
  assert.match(momo, /if \(settings\.voice\) voice\.play\('pat'\)/, 'local momo still plays voice when enabled')
  const hotspot = slice('  function handleVoiceHotspot(event) {', '  function sendPreset(text) {')
  assert.match(hotspot, /if \(REMOTE\) \{\s*pendingAutoAdvance = false\s+resetRemoteTimers\(\)/)
  const preset = slice('  function sendPreset(text) {', '  function selectShell(id) {')
  assert.match(preset, /if \(REMOTE\) \{\s*pendingAutoAdvance = false\s+remoteAction\('preset'/)
  assert.match(previewJs, /var autoAdvance = pendingAutoAdvance[\s\S]{0,250}var phaseAdvance = beforePhase !== nextPreviewState[\s\S]{0,420}if \(!autoAdvance && !phaseAdvance\) \{[\s\S]{0,160}clearRemoteVoiceTimer\(\)[\s\S]{0,120}pendingAutoAdvance = false/)
})

test('thinking keeps both independent timers running while other busy states still pause', () => {
  assert.equal(core.phaseAllowsAutoRotation('idle'), true)
  assert.equal(core.phaseAllowsAutoRotation('thinking'), true)
  for (const phase of ['working', 'waiting', 'success', 'error', 'sleeping', undefined, 'unknown']) {
    assert.equal(core.phaseAllowsAutoRotation(phase), false, `phase ${phase} remains paused`)
  }
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.match(client, /const projectionRef = useRef\(projection\)\s+projectionRef\.current = projection/)
  assert.match(client, /if \(!core\.phaseAllowsAutoRotation\(phase\) \|\| sleeping \|\| settings\.hidden\) \{\s*lineDueAtRef\.current = null/)
  assert.match(client, /if \(!core\.phaseAllowsAutoRotation\(phase\) \|\| sleeping \|\| settings\.hidden \|\| !settings\.voice\) \{\s*voiceDueAtRef\.current = null/)
  assert.match(client, /setLine\(\(previousLine\) => phase === 'idle'\s+\? nextIdleLine\(\)\s+: nextPhaseLine\(phase, projectionRef\.current, previousLine\)\)/)
  assert.doesNotMatch(client, /if \(phase !== 'idle' \|\| sleeping \|\| settings\.hidden\) \{/)
  assert.match(previewJs, /function helperIdleAllowed\(\) \{\s*return !helperSuppressed && core\.isDesktopDisplay\(settings\.displayMode\)\s*&& core\.phaseAllowsAutoRotation\(previewState\) && !settings\.hidden && !sleeping\s*\}/)
  assert.match(previewJs, /if \(!core\.phaseAllowsAutoRotation\(previewState\) \|\| settings\.hidden \|\| sleeping\) \{/)
  assert.match(previewJs, /currentLine = previewState === 'idle' \? nextIdleLine\(\) : nextPhaseLine\(previewState\)/)
  assert.match(previewJs, /if \(core\.phaseAllowsAutoRotation\(previewState\) && !sleeping && !settings\.hidden && settings\.voice\)/)
  assert.match(previewJs, /var nextPreviewState = snap\.phase === 'sleeping' \? 'idle' :/)
  assert.match(previewJs, /var phaseAdvance = beforePhase !== nextPreviewState/)
  assert.match(previewJs, /if \(!autoAdvance && !phaseAdvance\) \{\s*clearRemoteVoiceTimer\(\)\s+remoteLineDueAt = null/)
  assert.match(previewJs, /previewState = nextPreviewState\s+sleeping = Boolean\(snap\.sleeping\)/)
})

test('choosing inside-DSH-only dismisses the shared helper menu and panel', () => {
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.match(client, /if \(previous !== 'web' && settings\.displayMode === 'web'\) \{\s*setMenuOpen\(false\)\s*setPanelOpen\(false\)\s*setGreetingEditing\(false\)\s*\}/)
  assert.match(previewJs, /function closeOverlaysForDisplayMode\(previousMode, nextMode\)/)
  assert.match(previewJs, /if \(previousMode !== 'web' && nextMode === 'web'\) \{\s*menuOpen = false\s*panelOpen = false\s*menuGreetingEditing = false/)
  assert.match(previewJs, /function setPreviewDisplayMode\(mode\) \{\s*var previousMode = settings\.displayMode\s*settings\.displayMode = core\.normalizeDisplayMode\(mode\)\s*closeOverlaysForDisplayMode\(previousMode, settings\.displayMode\)\s*persist\(\)/)
  assert.match(previewJs, /closeOverlaysForDisplayMode\(previous\.displayMode, settings\.displayMode\)\s*suspendRemoteSnapshots\(\)/)
  assert.match(previewJs, /var beforeDisplayMode = settings\.displayMode/)
  assert.match(previewJs, /closeOverlaysForDisplayMode\(beforeDisplayMode, settings\.displayMode\)/)
})

test('every built-in line can be hidden from its category pool, including DSH scene lines', () => {
  const empty = core.emptyLineBook()
  const entries = core.linePackEntries(empty)
  assert.ok(entries.every(entry => entry.builtin))
  assert.equal(new Set(entries.map(entry => entry.visibilityKey)).size, entries.length, 'visibility keys are unique')
  const builtinKeys = entries.map(entry => entry.category + ':' + entry.index)
  assert.equal(new Set(builtinKeys).size, entries.length, 'category:index keys are unique across both built-in packs')

  const everyHidden = core.normalizeLineBook({ nativeHiddenLines: builtinKeys })
  assert.equal(everyHidden.nativeHiddenLines.length, entries.length, 'every built-in category is accepted, not only idle')
  assert.ok(core.linePackEntries(everyHidden).every(entry => entry.disabled))
  assert.deepEqual(core.linePool('idle', everyHidden), [])
  assert.deepEqual(core.linePool('thinking', everyHidden), [])
  assert.deepEqual(core.linePool('workingGeneric', everyHidden), [])
  assert.deepEqual(core.linePool('sleeping', everyHidden), [])
  assert.equal(core.lineForPhase('thinking', {}, everyHidden, ''), '')
  assert.equal(core.lineForPhase('success', { durationMs: 1000, tokens: { total: 2 } }, everyHidden, ''), '')

  const thinking = entries.find(entry => entry.packId === 'dsh-state' && entry.category === 'thinking')
  const dshIdle = entries.find(entry => entry.packId === 'dsh-state' && entry.category === 'idle')
  assert.ok(thinking && dshIdle)
  const thinkingPoolSize = core.linePool('thinking', empty).length
  let book = core.setLineEntryVisible(empty, thinking.visibilityKey, false)
  book = core.setLineEntryVisible(book, dshIdle.visibilityKey, false)
  assert.deepEqual(book.nativeHiddenLines, [thinking.category + ':' + thinking.index, dshIdle.category + ':' + dshIdle.index])
  assert.equal(core.linePool('thinking', book).length, thinkingPoolSize - 1)
  assert.ok(!core.linePool('thinking', book).includes(thinking.text))
  assert.ok(!core.linePool('idle', book).includes(dshIdle.text))
  assert.ok(core.linePool('thinking', book).every(text => text !== thinking.text), 'state pool filters the hidden DSH line')
  assert.equal(core.linePool('idle', book).length, core.IDLE_QUOTES.length - 1)
  assert.equal(core.linePackEntries(book).find(entry => entry.visibilityKey === thinking.visibilityKey).disabled, true)

  // Editing an override must keep the visibility of its stable built-in slot.
  const overridden = core.normalizeLineBook({ ...book, overrides: { [thinking.category + ':' + thinking.index]: '改写的隐藏状态句' } })
  assert.equal(core.linePackEntries(overridden).find(entry => entry.visibilityKey === thinking.visibilityKey).disabled, true)
  assert.ok(!core.linePool('thinking', overridden).includes('改写的隐藏状态句'))

  const restored = core.setLineEntryVisible(book, thinking.visibilityKey, true)
  assert.ok(!restored.nativeHiddenLines.includes(thinking.category + ':' + thinking.index))
  assert.ok(core.linePool('thinking', restored).includes(thinking.text))
  assert.ok(restored.nativeHiddenLines.includes(dshIdle.category + ':' + dshIdle.index), 'restoring one line keeps the other hidden')
  assert.deepEqual(core.normalizeLineBook({ nativeHiddenLines: ['thinking:0', 'workingGeneric:0', 'bogus:0', 'idle:99999', 'custom:x', ''] }).nativeHiddenLines, ['thinking:0', 'workingGeneric:0'])
})

test('custom lines keep their own hidden flag through editing, deletion, persistence and snapshot export', () => {
  const original = core.normalizeLineBook({
    activePacks: ['mine'],
    customPacks: [{
      id: 'mine', name: '我的包', lines: [
        { text: '第一句', category: 'idle' },
        { text: '隐藏的待机句', category: 'idle' },
        { text: '隐藏的思考句', category: 'thinking' },
        { text: '最后一句', category: 'idle' },
      ],
    }],
  })
  const entries = core.linePackEntries(original)
  assert.equal(new Set(entries.map(entry => entry.visibilityKey)).size, entries.length)
  assert.deepEqual(entries.filter(entry => entry.builtin).map(entry => entry.disabled), entries.filter(entry => entry.builtin).map(() => false))
  const idleEntry = entries.find(entry => entry.text === '隐藏的待机句')
  const thinkingEntry = entries.find(entry => entry.text === '隐藏的思考句')
  assert.match(idleEntry.visibilityKey, /^custom:mine:1$/)
  let book = core.setLineEntryVisible(original, idleEntry.visibilityKey, false)
  assert.equal(book.customPacks[0].lines[1].hidden, true)
  assert.equal('hidden' in book.customPacks[0].lines[0], false)
  assert.deepEqual(core.linePool('idle', book), ['第一句', '最后一句'])
  book = core.setLineEntryVisible(book, thinkingEntry.visibilityKey, false)
  assert.equal(book.customPacks[0].lines[2].hidden, true)
  assert.deepEqual(core.linePool('thinking', book), [])
  assert.deepEqual(core.selectedPackLines(book), ['第一句', '最后一句'])
  assert.equal(core.linePackEntries(book).find(entry => entry.visibilityKey === idleEntry.visibilityKey).disabled, true)

  // The hidden flag belongs to the line object, so editing its text/category
  // keeps the line hidden and deleting a preceding line moves the flag with it.
  const editedRaw = JSON.parse(JSON.stringify(book))
  editedRaw.customPacks[0].lines[1].text = '改写后的隐藏句'
  editedRaw.customPacks[0].lines[1].category = 'idle'
  const edited = core.normalizeLineBook(editedRaw)
  assert.equal(edited.customPacks[0].lines[1].hidden, true)
  assert.ok(!core.linePool('idle', edited).includes('改写后的隐藏句'))
  assert.equal(core.linePackEntries(edited).find(entry => entry.text === '改写后的隐藏句').disabled, true)
  const afterDelete = core.normalizeLineBook({
    activePacks: ['mine'],
    customPacks: [{ id: 'mine', name: '我的包', lines: edited.customPacks[0].lines.filter((line, index) => index !== 0) }],
  })
  assert.equal(afterDelete.customPacks[0].lines[0].text, '改写后的隐藏句')
  assert.equal(afterDelete.customPacks[0].lines[0].hidden, true)
  assert.deepEqual(core.linePool('idle', afterDelete), ['最后一句'])

  // JSON persistence keeps custom visibility flags without adding hidden:false noise.
  const persisted = core.normalizeLineBook(JSON.parse(JSON.stringify(afterDelete)))
  assert.deepEqual(persisted, afterDelete)
  assert.equal('hidden' in persisted.customPacks[0].lines[1], true)
  assert.equal('hidden' in persisted.customPacks[0].lines[2], false)
  const currentKey = core.linePackEntries(persisted).find(entry => entry.text === '改写后的隐藏句').visibilityKey
  const shown = core.setLineEntryVisible(persisted, currentKey, true)
  assert.equal('hidden' in shown.customPacks[0].lines[0], false)
  assert.ok(core.linePool('idle', shown).includes('改写后的隐藏句'))

  const editor = fs.readFileSync(path.join(root, 'assets/ui/naiwa-line-editor.js'), 'utf8')
  assert.match(editor, /var showLabel = element\(doc, 'label', 'naiwa-line-editor-line-toggle'\)/)
  assert.match(editor, /if \(!isNative\) \{/)
  assert.match(editor, /showBox\.setAttribute\('data-editor-line-visible', entry\.visibilityKey\)/)
  assert.match(editor, /commit\(core\.setLineEntryVisible\(book, visibilityKey, lineToggle\.checked\), ''\)/)
})

test('parent menus put the theme-aware voice switch above the moved volume slider in playback and display', () => {
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  const css = fs.readFileSync(path.join(root, 'assets/ui/naiwa-ui.css'), 'utf8')

  const clientPlayback = client.indexOf("section('播放与显示')")
  const clientSwitch = client.indexOf('menuVoiceSwitch()', clientPlayback)
  const clientVolume = client.indexOf("menuSlider('menu.volume'", clientPlayback)
  const clientLine = client.indexOf("menuSlider('menu.lineDwell'", clientPlayback)
  assert.ok(clientPlayback > 0 && clientSwitch > clientPlayback, 'client voice switch exists immediately inside playback/display section')
  assert.ok(clientSwitch < clientVolume && clientVolume < clientLine, 'client volume comes after voice switch and before intervals')
  assert.equal((client.match(/menuSlider\('menu\.volume'/g) || []).length, 1, 'client volume slider moved, not duplicated')
  assert.ok(client.indexOf("menuSlider('menu.volume'") > client.indexOf("section('外观')"))
  assert.match(client, /'menu\.voiceEnabled': '启用语音'/)
  assert.match(client, /role: 'switch'[\s\S]{0,200}'aria-checked': settings\.voice[\s\S]{0,260}onClick: toggleVoice/)
  assert.match(client, /title: settings\.voice \? t\('menu\.voiceEnabledOn'\) : t\('menu\.voiceEnabledOff'\)/)

  const previewPlayback = previewJs.indexOf("section('播放与显示')")
  const previewSwitch = previewJs.indexOf('controls.appendChild(makeVoiceSwitch())', previewPlayback)
  const previewVolume = previewJs.indexOf("makeRangeControl('语音音量'", previewPlayback)
  const previewLine = previewJs.indexOf("makeRangeControl('语句间隔'", previewPlayback)
  assert.ok(previewPlayback > 0 && previewSwitch > previewPlayback, 'preview voice switch exists immediately inside playback/display section')
  assert.ok(previewSwitch < previewVolume && previewVolume < previewLine, 'preview volume comes after voice switch and before intervals')
  assert.equal((previewJs.match(/makeRangeControl\('语音音量'/g) || []).length, 1, 'preview volume slider moved, not duplicated')
  assert.ok(previewJs.indexOf("makeRangeControl('语音音量'") > previewJs.indexOf("section('外观')"))
  assert.match(previewJs, /function makeVoiceSwitch\(\)[\s\S]{0,900}role: 'switch'[\s\S]{0,450}'aria-checked': settings\.voice \? 'true' : 'false'[\s\S]{0,450}onClick: toggleVoice/)
  assert.match(previewJs, /function toggleVoice\(\) \{\s*settings\.voice = !settings\.voice/)
  assert.match(previewJs, /settings\.menuGreeting,\s*settings\.volume,\s*settings\.voice,\s*settings\.scale,/)

  assert.match(css, /\.naiwa-menu-switch-row\s*\{[\s\S]{0,220}justify-content:\s*space-between;/)
  assert.match(css, /\.naiwa-menu-switch\s*\{[\s\S]{0,420}border-radius:\s*999px;/)
  assert.match(css, /\.naiwa-menu-switch\[aria-checked="true"\]\s*\{[\s\S]{0,180}background:\s*#b5882e;/)
  assert.match(css, /\.naiwa-menu-switch\[aria-checked="true"\]::after\s*\{[\s\S]{0,150}translateX\(18px\)/)
  assert.match(css, /\.naiwa-scope\[data-theme="dark"\] \.naiwa-menu-switch\[aria-checked="true"\]\s*\{[\s\S]{0,200}background:\s*#6e7e4d;/)
  assert.match(css, /\.naiwa-scope\[data-theme="dark"\] \.naiwa-menu-switch:focus-visible\s*\{[\s\S]{0,80}outline-color:\s*#99ad72;/)
  assert.doesNotMatch(css, /data-host-theme="dark"\] \.naiwa-menu-switch/, 'bubble switch follows model theme, not dark dock chrome')
})

test('draggable bubble, menu and dock grip have no hover drag-hint text', () => {
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  const html = fs.readFileSync(path.join(root, 'preview.html'), 'utf8')
  for (const source of [client, previewJs, html]) {
    assert.doesNotMatch(source, /dragTitle|拖动气泡|拖动菜单|拖动控制栏/)
  }
  const clientSlice = (start, end) => {
    const begin = client.indexOf(start)
    const finish = client.indexOf(end, begin + start.length)
    assert.ok(begin >= 0 && finish > begin, `missing client slice ${start}`)
    return client.slice(begin, finish)
  }
  const bubbleClient = clientSlice("id: 'robot_balloon'", 'onPointerDown: startBubbleDrag')
  const menuClient = clientSlice("id: 'naiwa-menu-bubble'", 'onPointerDown: startBubbleDrag')
  const gripClient = clientSlice("className: 'naiwa-dock-grip'", "h('ul', null")
  assert.doesNotMatch(bubbleClient, /\btitle\s*:/)
  assert.doesNotMatch(menuClient, /\btitle\s*:/)
  assert.doesNotMatch(gripClient, /\btitle\s*:/)
  assert.match(gripClient, /'aria-label': t\('aria\.dockHandle'\)/)
  assert.match(client, /'aria\.dockHandle': '控制栏手柄'/)
  assert.match(client, /'aria\.dockHandle': 'Control bar handle'/)
  assert.match(client, /onPointerDown: startBubbleDrag/)
  assert.match(client, /onPointerDown: startDockDrag/)
  assert.doesNotMatch(previewJs, /\bballoon\.title\s*=/)
  assert.doesNotMatch(previewJs, /\bmenuBubble\.title\s*=/)
  assert.match(html, /id="naiwa-dock-grip"[^>]*aria-label="控制栏手柄"/)
  assert.doesNotMatch(html, /id="naiwa-dock-grip"[^>]*title=/)
  assert.match(previewJs, /function startBubbleDrag/)
  assert.match(previewJs, /function startDockDrag/)
})

test('Naidan rig follows all four latest specs: 15 parameters, exact geometry, mesh profiles, z-order and formulas', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'source-art/naidan_rig_spec.json'), 'utf8'))
  assert.equal(spec.schema_version, '1.0.0')
  assert.equal(spec.character_id, 'naidan')
  const cdi3 = JSON.parse(fs.readFileSync(path.join(root, 'source-art/naidan_eye_body_offset.cdi3.template.json'), 'utf8'))
  const allParts = JSON.parse(fs.readFileSync(path.join(root, 'source-art/naidan_all_parts_spec.json'), 'utf8'))
  const mouthSpec = JSON.parse(fs.readFileSync(path.join(root, 'source-art/naidan_mouth_spec.json'), 'utf8'))
  assert.deepEqual(Object.keys(spec.parameters), core.NAIDAN_PARAM_IDS.slice(0, 14))
  assert.deepEqual(cdi3.Parameters.map(item => item.Id), core.NAIDAN_PARAM_IDS)
  assert.equal(core.NAIDAN_PARAM_IDS.length, 15)
  assert.equal(core.NAIDAN_PARAM_IDS[14], 'ParamMouthForm')
  assert.equal('ParamMouthForm' in spec.parameters, false, 'rig_spec defines 14; cdi3 template supplies ParamMouthForm as #15')
  for (const [id, param] of Object.entries(spec.parameters)) {
    assert.deepEqual(core.NAIDAN_PARAM_LIMITS[id], [param.min, param.max], `limits ${id}`)
  }
  assert.deepEqual(core.NAIDAN_PARAM_LIMITS.ParamMouthForm, [-1, 1])
  assert.equal(spec.parameters.ParamAngleX.max - spec.parameters.ParamAngleX.min, 60)
  assert.equal(spec.parameters.ParamBreath.unit, 'ratio')
  assert.deepEqual(allParts.parts.body_blank.recommended_mesh.cols, core.NAIDAN_BODY_MESH.cols)
  assert.deepEqual(allParts.parts.body_blank.recommended_mesh.rows, core.NAIDAN_BODY_MESH.rows)
  assert.equal(core.NAIDAN_BODY_PROFILE.length, allParts.parts.body_blank.silhouette_and_color_profile.length)
  for (let i = 0; i < core.NAIDAN_BODY_PROFILE.length; i += 1) {
    const sample = allParts.parts.body_blank.silhouette_and_color_profile[i]
    assert.equal(core.NAIDAN_BODY_PROFILE[i].v, sample.v)
    assert.equal(core.NAIDAN_BODY_PROFILE[i].widthRatio, sample.width_ratio)
  }
  assert.equal(mouthSpec.mesh_and_deformation_rules.recommended_grid.cols, 7)
  assert.equal(mouthSpec.mesh_and_deformation_rules.recommended_grid.rows, 5)
  assert.equal(mouthSpec.placement_in_reference.anchor_relative_to_body_center_px.dx,
    core.NAIDAN_GEOMETRY.mouthClosed.x - core.NAIDAN_GEOMETRY.body.x)
  assert.equal(mouthSpec.placement_in_reference.anchor_relative_to_body_center_px.dy,
    core.NAIDAN_GEOMETRY.mouthClosed.y - core.NAIDAN_GEOMETRY.body.y)
  assert.equal(mouthSpec.states.mouth_closed.ref_target_size_px.w, core.NAIDAN_GEOMETRY.mouthClosed.w)
  assert.equal(mouthSpec.states.mouth_open.ref_target_size_px.h, core.NAIDAN_GEOMETRY.mouthOpen.h)
  assert.match(coreSource, /var RIG_MOUTH_FORM = \{/)
  assert.match(coreSource, /function drawBodyMesh\(/)
  assert.match(coreSource, /function drawMouthForm\(/)
  assert.match(coreSource, /ParamMouthForm: 0/)
  const m = (id) => spec.modules.find(item => item.id === id)
  const g = core.NAIDAN_GEOMETRY
  assert.equal(g.body.x, spec.proportions_measured_from_ref.body_center_px.x)
  assert.equal(g.body.y, spec.proportions_measured_from_ref.body_center_px.y)
  assert.equal(g.body.w, spec.proportions_measured_from_ref.body_bbox_px.w)
  assert.equal(g.body.h, spec.proportions_measured_from_ref.body_bbox_px.h)
  assert.equal(g.eyeLeft.x, g.body.x + m('eye_socket_L').offset_from_body_center_px.dx)
  assert.equal(g.eyeLeft.y, g.body.y + m('eye_socket_L').offset_from_body_center_px.dy)
  assert.equal(g.eyeRight.x, g.body.x + m('eye_socket_R').offset_from_body_center_px.dx)
  assert.equal(g.eyeRight.y, g.body.y + m('eye_socket_R').offset_from_body_center_px.dy)
  assert.equal(g.socketW, m('eye_socket_L').ref_target_size_px.w)
  assert.equal(g.eyeLeft.irisW, m('eye_iris_L').ref_target_size_px.w)
  assert.equal(g.eyeLeft.irisH, m('eye_iris_L').ref_target_size_px.h)
  assert.equal(g.eyeRight.irisH, m('eye_iris_R').ref_target_size_px.h)
  assert.equal(g.eyeLeft.pupilW, m('eye_pupil_L').ref_target_size_px.w)
  assert.equal(g.eyeLeft.pupilH, m('eye_pupil_L').ref_target_size_px.h)
  assert.equal(g.eyeRight.pupilW, m('eye_pupil_R').ref_target_size_px.w)
  assert.equal(g.eyeRight.pupilH, m('eye_pupil_R').ref_target_size_px.h)
  assert.equal(g.eyeLeft.pupilX, g.eyeLeft.x + m('eye_pupil_L').offset_from_parent_px.dx)
  assert.equal(g.eyeLeft.pupilY, g.eyeLeft.y + m('eye_pupil_L').offset_from_parent_px.dy)
  assert.equal(g.eyeRight.pupilX, g.eyeRight.x + m('eye_pupil_R').offset_from_parent_px.dx)
  assert.equal(g.lidW, m('eyelid_blink_L').ref_target_size_px.w)
  assert.equal(g.lidH, m('eyelid_blink_L').ref_target_size_px.h)
  assert.equal(g.smileW, m('eye_smile_arc_L').ref_target_size_px.w)
  assert.equal(g.smileH, m('eye_smile_arc_L').ref_target_size_px.h)
  assert.equal(g.mouthClosed.x, g.body.x + m('mouth_closed').offset_from_body_center_px.dx)
  assert.equal(g.mouthClosed.y, g.body.y + m('mouth_closed').offset_from_body_center_px.dy)
  assert.equal(g.mouthClosed.w, m('mouth_closed').ref_target_size_px.w)
  assert.equal(g.mouthClosed.h, m('mouth_closed').ref_target_size_px.h)
  assert.equal(g.mouthOpen.y, g.body.y + m('mouth_open').offset_from_body_center_px.dy)
  assert.equal(g.mouthOpen.w, m('mouth_open').ref_target_size_px.w)
  assert.equal(g.mouthOpen.h, m('mouth_open').ref_target_size_px.h)
  const bind = spec.bindings_and_formulas
  assert.equal(g.eyeShiftX, bind.eye_offset.max_socket_shift_px_in_ref.x)
  assert.equal(g.eyeShiftY, bind.eye_offset.max_socket_shift_px_in_ref.y)
  assert.equal(g.irisFollow, bind.eye_offset.iris_follow_ratio)
  assert.equal(g.pupilFollow, bind.eye_offset.pupil_follow_ratio)
  assert.equal(g.faceShiftX, bind.body_offset_parallax.face_max_shift_px_in_ref.x)
  assert.equal(g.faceShiftY, bind.body_offset_parallax.face_max_shift_px_in_ref.y)
  assert.equal(g.eyeNear, bind.body_offset_parallax.depth_parallax_multipliers.eye_socket_near)
  assert.equal(g.eyeFar, bind.body_offset_parallax.depth_parallax_multipliers.eye_socket_far)
  assert.equal(g.mouthDepth, bind.body_offset_parallax.depth_parallax_multipliers.mouth)
  // The numerical formulas themselves, as expressed in the spec and executed by the rig.
  for (const text of ['g.eyeShiftX * g.irisFollow', 'g.eyeShiftX * g.pupilFollow', 'g.faceShiftX * depth', 'g.faceShiftY * depth',
    'g.eyeShiftX * g.pupilFollow', '0.65 + mouthOpenY * 0.55', 'smoothstep(0.15, 0.45, mouthOpenY)',
    '1 - smile * 0.9', 'context.ellipse(0, 0, g.socketW / 2, g.socketH / 2', 'p.ParamBodyAngleX * g.rootTranslateX',
    'p.ParamBodyAngleY * g.rootTranslateY', 'p.ParamBodyAngleZ * g.rootRotateBody']) {
    assert.ok(coreSource.includes(text), `formula/source ${text}`)
  }
  assert.match(coreSource, /Math\.abs\(angleNormX\) \* \(far \? g\.farForeshorten : g\.nearForeshorten\)/)
  // Painter's order from the spec: body(10) < socket(20) < iris(30) < pupil(40) < eyelid(50) < smile(55) < mouths(60/61).
  const order = ["drawBodyMesh(p, sinBreath, motionScale)", "'socket' + suffix", "'iris' + suffix", "'pupil' + suffix", "'lid' + suffix", "'eye_arc' + suffix", "'mouth_closed'", "'mouth_open'"]
  const drawStart = coreSource.indexOf('function draw(seconds, deltaSeconds)')
  assert.ok(drawStart > 0)
  const positions = order.map(text => coreSource.indexOf(text, drawStart))
  for (let i = 0; i < positions.length; i += 1) assert.ok(positions[i] >= 0 && (i === 0 || positions[i] > positions[i - 1]), `painter order ${order[i]}`)
  for (const id of core.RIG_PIECE_NAMES) assert.ok(fileExists('art/' + id + '.png'), `rig piece ${id}`)
  assert.deepEqual([...core.RIG_PIECE_NAMES].sort(), ['body', 'eye_arc_l', 'eye_arc_r', 'iris_l', 'iris_r', 'lid_l', 'lid_r', 'mouth_closed', 'mouth_open', 'pupil_l', 'pupil_r', 'socket_l', 'socket_r'].sort())
  assert.ok(coreSource.includes('RIG_SPEC_SCALE = 1.27'))
  assert.ok(coreSource.includes('RIG_SPEC_TX = 400 - 279 * RIG_SPEC_SCALE'))
  const pieces = JSON.parse(fs.readFileSync(path.join(root, 'assets/art/pieces.json'), 'utf8')).pieces
  assert.equal(Object.keys(pieces).length, 13)
  assert.equal(pieces.body.width, 516)
  assert.equal(pieces.body.height, 588)
  for (const name of ['body', 'socket_l', 'iris_l', 'pupil_l', 'eye_arc_l', 'mouth_open', 'lid_l']) {
    assert.ok(pieces[name], `piece metadata for ${name}`)
    assert.ok(fs.statSync(path.join(root, 'assets/art', name + '.png')).size > 500)
  }
  assert.equal(fs.existsSync(path.join(root, 'assets/art/think_torso.png')), false, 'old Naiwa torso removed')
  const source = JSON.parse(fs.readFileSync(path.join(root, 'source-art/source-manifest.json'), 'utf8'))
  const hashes = new Set(source.sources.map(entry => entry.sha256))
  assert.ok(hashes.has('3cc413183cf4cdb4291f9eee46f24a5dabbf7d26624574f099bb3b931c99863d'))
  assert.ok(hashes.has('2d426e22a11023d659ac9feed1c02cdd0f604ea4e89d1adeb8c2cb13b3c6b9a7'))
  assert.ok(hashes.has('ebf7ffef568f64d73883c8f804ee9b6988e015f897da4972dfd3d49bf1646bb8'))
  assert.ok(hashes.has('27cf412b87de9d2e01cd4e8c6517a69c31d70ca1e4715e4460ec35fe577d39ed'))
  assert.ok(hashes.has('08c615a8561941e92a9c4362213b14d1f3f917b5cc21a01245faaa7d4263bbb3'))
  assert.ok(hashes.has('2d925571bcef45ec93985173592e9197569d8275ecc07ed99791a136410aba3e'))
  assert.ok(hashes.has('0e33be7a203860900b5ba7261397a55ab37dcd947215fc2b5ce5a90fc86188fc'))
  for (const oldSource of ['01_front_a_pose.jpg', '02_parts_atlas.jpg', '03_expression_sheet.jpg', '04_think_closeup.jpg', '05_laugh_hips_point.jpg']) {
    assert.equal(fs.existsSync(path.join(root, 'source-art', oldSource)), false, `old source ${oldSource} removed`)
  }
})

test('click, line-rotation and layer-priority rules remain aligned with the reference interaction rules', () => {
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const between = (startText, endText) => {
    const start = client.indexOf(startText)
    assert.ok(start >= 0, `missing client slice ${startText}`)
    const end = client.indexOf(endText, start + startText.length)
    assert.ok(end > start, `missing client slice end ${endText}`)
    return client.slice(start, end)
  }
  const showNext = between('const showNextLine = useCallback', '// Helper-driven sentence rotation')
  assert.match(showNext, /resetTimers\(\)/, 'manual sentence change resets both independent timers')
  assert.match(showNext, /nextIdleLine\(\)/ , 'idle uses the idle selector')
  assert.match(showNext, /nextPhaseLine\(phase, projection, previousLine\)/, 'other phases use the phase selector with the rendered line as avoid')
  assert.match(showNext, /playGroup\('Tap'\)/, 'click path plays the reference Tap group')
  const advance = between('const advanceLineAutomatically = useCallback', 'const togglePanel = useCallback')
  assert.match(advance, /nextIdleLine\(\)/)
  assert.match(advance, /nextPhaseLine\(phase, projection, previousLine\)/)
  const drag = between('const startDrag = useCallback', 'const startBubbleDrag = useCallback')
  assert.match(drag, /if \(drag\.moved\) \{[\s\S]*?\} else \{\s*showNextLine\(\)/, 'a click only (not a drag) advances the sentence')
  assert.match(drag, /updateSettings\(\{ position: posRef\.current \}\)/, 'a real drag saves anchor position instead')
  const momo = between('const handleMomo = useCallback', 'const selectShell = useCallback')
  assert.match(momo, /playGroup\('Tap'\)/, 'head-pat click uses the same Tap group')
  const uiCss = fs.readFileSync(path.join(root, 'assets/ui/naiwa-ui.css'), 'utf8')
  const z = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const block = new RegExp('^\\s*' + escaped + '\\s*\\{([^}]*)\\}', 'm').exec(uiCss)
    assert.ok(block, `selector ${selector}`)
    const match = /\bz-index:\s*(\d+)/.exec(block[1])
    return match ? Number(match[1]) : null
  }
  assert.equal(z('.naiwa-scope .naiwa-badge'), 95)
  assert.equal(z('.naiwa-scope #robot_balloon'), 90)
  assert.equal(z('.naiwa-scope #naiwa-menu-bubble'), 91)
  assert.equal(z('.naiwa-scope .naiwa-dock'), 99)
  assert.equal(z('.naiwa-scope .naiwa-panel'), 98)
  assert.equal(z('.naiwa-scope.naiwa-line-editor-scope'), 10000)
  // #robot must not become its own stacking context (the reference leaves it flat).
  const robotBlocks = [...uiCss.matchAll(/\.naiwa-scope #robot\s*\{([^}]*)\}/g)]
  assert.ok(robotBlocks.length >= 1)
  for (const block of robotBlocks) assert.doesNotMatch(block[1], /z-index\s*:/, '#robot stays flat like the reference so child priorities still apply')
})

test('bubble size only scales the speech bubble; fixed menu does not feed bubbleScale updates into anchor clamps', () => {
  const uiCss = fs.readFileSync(path.join(root, 'assets/ui/naiwa-ui.css'), 'utf8')
  const blockFor = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const block = new RegExp('^\\s*' + escaped + '\\s*\\{([^}]*)\\}', 'm').exec(uiCss)
    assert.ok(block, `CSS block ${selector}`)
    return block[1]
  }
  assert.match(blockFor('.naiwa-scope #robot_balloon'), /scale:\s*var\(--naiwa-bubble-scale,\s*1\)/)
  assert.match(blockFor('.naiwa-scope #robot_balloon'), /transform-origin:\s*right bottom/)
  assert.doesNotMatch(blockFor('.naiwa-scope #naiwa-menu-bubble'), /(?:^|[;{])\s*scale\s*:/, 'menu has a fixed visual size')
  assert.doesNotMatch(blockFor('.naiwa-scope #naiwa-menu-bubble'), /transform-origin\s*:/, 'menu must not be transformed by bubbleScale')
  assert.equal((uiCss.match(/scale:\s*var\(--naiwa-bubble-scale,\s*1\)/g) || []).length, 1, 'only the speech bubble consumes bubbleScale')
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  assert.match(client, /\[bubbleVisible, overlayDrag, settings\.bubbleOffset\.x, settings\.bubbleOffset\.y, viewportTick, updateSettings\]/)
  assert.match(client, /\[menuOpen, overlayDrag, settings\.menuOffset\.x, settings\.menuOffset\.y, viewportTick, updateSettings\]/)
  assert.doesNotMatch(client, /\[bubbleVisible, overlayDrag, settings, viewportTick, updateSettings\]/, 'bubbleScale slider updates must not re-run the bubble clamp')
  assert.doesNotMatch(client, /\[menuOpen, overlayDrag, settings, viewportTick, updateSettings\]/, 'menu clamp also ignores unrelated appearance updates')
  const preview = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  assert.match(preview, /scope\.style\.setProperty\('--naiwa-bubble-scale', String\(settings\.bubbleScale\)\)/, 'preview still owns the bubble-only CSS variable')
})

test('warm halo is shell 4 only and transparent model-box corners do not steal pointer hits', () => {
  const coreSource = fs.readFileSync(path.join(root, 'assets/ui/naiwa-core.js'), 'utf8')
  assert.match(coreSource, /var warmGlow = false/)
  assert.match(coreSource, /if \(warmGlow\) \{\s*var halo = context\.createRadialGradient/)
  assert.doesNotMatch(coreSource, /if \(darkTheme\) \{\s*var halo/)
  assert.match(coreSource, /setWarmGlow: function \(on\) \{ warmGlow = on === true \}/)
  assert.match(coreSource, /stage\.setWarmGlow\(selectedShell\.id === 4\)/, 'only the 暖夜灯 shell turns the halo on')
  const css = fs.readFileSync(path.join(root, 'assets/ui/naiwa-ui.css'), 'utf8')
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const robotBlocks = [...rules.matchAll(/^\.naiwa-scope #robot \{\n([^}]*)\n\}/gm)].map(match => match[1])
  assert.ok(robotBlocks.length >= 1)
  for (const block of robotBlocks) assert.match(block, /pointer-events:\s*none/, 'the transparent root rectangle is click-through')
  assert.doesNotMatch(rules, /^\.naiwa-scope #robot \{[^}]*pointer-events:\s*auto/m)
  const hit = /^\.naiwa-scope #naiwa_shell \.naiwa-body-hit \{([^}]*)\}/m.exec(css)
  assert.ok(hit, 'naiwa-body-hit overlay exists')
  assert.match(hit[1], /pointer-events:\s*auto/)
  assert.match(hit[1], /position:\s*absolute/)
  assert.match(hit[1], /clip-path:\s*ellipse\(33% 31% at 50\.4% 43\.5%\)/)
  assert.match(fs.readFileSync(path.join(root, 'client.js'), 'utf8'), /className: 'naiwa-body-hit'/)
  assert.match(fs.readFileSync(path.join(root, 'preview.html'), 'utf8'), /class="naiwa-body-hit"/)
})

test('the old voice hotspot yellow ring is removed from both Naidan entry points', () => {
  const html = fs.readFileSync(path.join(root, 'preview.html'), 'utf8')
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const css = fs.readFileSync(path.join(root, 'assets/ui/naiwa-ui.css'), 'utf8')
  assert.doesNotMatch(html, /id="naiwa_voice"/)
  assert.doesNotMatch(html, /播放奶蛋的语音/)
  assert.doesNotMatch(client, /id: 'naiwa_voice'/)
  assert.doesNotMatch(client, /onClick: handleVoiceHotspot/)
  assert.doesNotMatch(css, /#naiwa_voice\b/)
  assert.equal((html.match(/class="naiwa-body-hit"/g) || []).length, 1, 'the remaining body hit layer is the only model drag target')
  assert.equal((client.match(/className: 'naiwa-body-hit'/g) || []).length, 1, 'client also has the body hit layer but no voice button')
})

test('happy expressions keep the eyes large and open instead of squinting into a slit', () => {
  const coreSource = fs.readFileSync(path.join(root, 'assets/ui/naiwa-core.js'), 'utf8')
  assert.match(coreSource, /Happy states stay wide-eyed\. Maxing EyeSmile/, 'comment documents the eye-size tradeoff')
  assert.doesNotMatch(coreSource, /eyeSmile: 1(?:\s|,)/, 'no happy state may collapse the iris to the old 0.1 slit')
  assert.equal((coreSource.match(/eyeSmile: 0\.14,/g) || []).length, 2, 'the shared success/laugh block and smile use the wide-eyed preset')
  assert.match(coreSource, /case 'success':\s*case 'laugh':[\s\S]{0,420}eyeSmile: 0\.14, mouthOpen: 1 \}/)
  assert.match(coreSource, /case 'smile':[\s\S]{0,300}eyeSmile: 0\.14, mouthOpen: 0\.85 \}/)
  assert.match(coreSource, /eyeScaleY = Math\.max\(0\.05, open\) \* \(1 - smile \* 0\.9\)/, 'the spec scaleY formula is unchanged')
  assert.ok(1 - 0.14 * 0.9 > 0.8, 'iris/pupil height stays above 80% of their open height')
})

test('rolling mode rolls full 360-degree egg turns in a compact non-obstructing corridor and returns upright when stopped or sleeping', async () => {
  assert.equal(core.DEFAULT_SETTINGS.rolling, false)
  assert.equal(core.normalizeSettings({ rolling: true }).rolling, true)
  assert.equal(core.normalizeSettings({ rolling: 'yes' }).rolling, false)

  // Ground contact geometry keeps the bottom tangent to RIG_FLOOR across angles.
  const upright = core.naidanRollContact(0)
  const sideRight = core.naidanRollContact(Math.PI / 2)
  const upsideDown = core.naidanRollContact(Math.PI)
  const sideLeft = core.naidanRollContact(-Math.PI / 2)
  assert.ok(Math.abs(upright.supportY - 224.5) < 0.5, 'upright support matches bottom pole')
  assert.ok(Math.abs(upsideDown.supportY - 224.5) < 0.5, 'upside-down support matches top pole')
  assert.ok(sideRight.supportY < upright.supportY - 25 && sideRight.supportY > 185, 'lying on side lowers center to belly radius')
  assert.ok(Math.abs(sideRight.supportY - sideLeft.supportY) < 0.5, 'left and right sides are symmetric')
  assert.ok(sideRight.contactDx < -20 && sideLeft.contactDx > 20, 'pear belly contact point shifts toward the wider bottom end')
  assert.ok(sideRight.shadowScaleX > upright.shadowScaleX, 'ground shadow widens when egg lies sideways')

  // Default bottom-right corner keeps rolling compact and out of the center workspace.
  assert.equal(core.DEFAULT_SETTINGS.rollDistance, 160)
  assert.equal(core.normalizeRollDistance(10), 40)
  assert.equal(core.normalizeRollDistance(999), 480)
  assert.equal(core.normalizeRollDistance(216), 220)
  const cornerBounds = core.computeRollBounds({ left: 1116, right: 1416, width: 300 }, 1440, 1)
  assert.ok(cornerBounds.minX < 0 && cornerBounds.maxX > 0)
  assert.ok(cornerBounds.maxX - cornerBounds.minX <= 165, 'default total travel stays compact (~160 px at 1x)')
  assert.ok(Math.abs(cornerBounds.minX) <= 120, 'leftward travel from right corner stays out of the center workspace')
  const wideBounds = core.computeRollBounds({ left: 1116, right: 1416, width: 300 }, 1440, 1, 320)
  assert.equal(wideBounds.maxX - wideBounds.minX, 320, 'custom rollDistance adjusts the rolling corridor span')
  const tightBounds = core.computeRollBounds({ left: 1116, right: 1416, width: 300 }, 1440, 1, 60)
  assert.equal(tightBounds.maxX - tightBounds.minX, 60, 'small rollDistance shrinks the corridor tightly')

  // Simulate the real rig frame loop deterministically to verify full-circle roll,
  // turnaround reversal, and smooth upright return on disable / sleep.
  const savedDoc = globalThis.document
  const savedImage = globalThis.Image
  const savedRaf = globalThis.requestAnimationFrame
  const savedCaf = globalThis.cancelAnimationFrame
  const savedPerf = globalThis.performance
  let fakeNow = 1000
  let rafQueue = []
  let rafSeq = 1
  const hostChildren = []
  const fakeHost = {
    replaceChildren(...nodes) { hostChildren.length = 0; hostChildren.push(...nodes) },
    appendChild(node) { hostChildren.push(node) },
  }
  const fakeCtx = {
    clearRect() {}, save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    beginPath() {}, closePath() {}, ellipse() {}, arc() {}, moveTo() {}, lineTo() {},
    fill() {}, fillText() {}, clip() {}, drawImage() {},
    createRadialGradient() { return { addColorStop() {} } },
  }
  globalThis.document = {
    visibilityState: 'visible',
    getElementById(id) { return id === 'roll-test-host' ? fakeHost : null },
    createElement() {
      return {
        width: 0, height: 0, className: '', style: {},
        setAttribute() {},
        getContext() { return fakeCtx },
      }
    },
  }
  globalThis.Image = class FakeImg {
    constructor() { this.width = 100; this.height = 100 }
    set src(v) { this._src = v; Promise.resolve().then(() => this.onload && this.onload()) }
    get src() { return this._src }
  }
  globalThis.requestAnimationFrame = (cb) => {
    const id = rafSeq++
    rafQueue.push({ id, cb })
    return id
  }
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue = rafQueue.filter(item => item.id !== id)
  }
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    value: { now: () => fakeNow },
  })

  const offsets = []
  let controller = null
  try {
    controller = core.createLive2DController({
      assetBase: 'assets/',
      hostId: 'roll-test-host',
      onRollOffset: (x) => offsets.push(x),
    })
    const ok = await controller.load({ shellId: 1, theme: 'light' })
    assert.equal(ok, true)
    controller.setRollBounds(-100, 50)
    controller.setRolling(true)

    const step = (ms) => {
      const steps = Math.ceil(ms / 25)
      const dt = ms / steps
      for (let i = 0; i < steps; i += 1) {
        fakeNow += dt
        const batch = rafQueue.splice(0, rafQueue.length)
        for (const item of batch) item.cb(fakeNow)
      }
    }

    let seenLeftSide = false
    let seenUpsideDown = false
    let seenRightSide = false
    let minOffset = 0
    let maxOffset = 0
    // Roll through two legs (leftward + turnaround + rightward)
    for (let i = 0; i < 280; i += 1) {
      step(25)
      const snap = controller.debugState
      assert.ok(snap.rollOffsetX >= -100.5 && snap.rollOffsetX <= 50.5, 'offset stays inside corridor')
      if (snap.rollOffsetX < minOffset) minOffset = snap.rollOffsetX
      if (snap.rollOffsetX > maxOffset) maxOffset = snap.rollOffsetX
      const a = ((snap.rollAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
      if (Math.abs(a - Math.PI / 2) < 0.25) seenRightSide = true
      if (Math.abs(a - Math.PI) < 0.25) seenUpsideDown = true
      if (Math.abs(a - Math.PI * 1.5) < 0.25) seenLeftSide = true
    }
    assert.ok(seenRightSide && seenUpsideDown && seenLeftSide, 'rolling passes through 90deg right, 180deg inverted, and 270deg left')
    assert.ok(minOffset <= -95 && maxOffset >= 45, 'rolling sweeps smoothly between both corridor ends')
    assert.ok(offsets.length > 10, 'onRollOffset updates the DOM offset callback')

    // Turning rolling off smoothly returns Naidan upright to offset 0.
    controller.setRolling(false)
    step(1600)
    const rested = controller.debugState
    assert.equal(rested.rolling, false)
    assert.equal(rested.rollPhase, 'idle')
    assert.ok(Math.abs(rested.rollOffsetX) < 0.1, 'offset returns to home 0')
    assert.ok(Math.abs(rested.rollAngle) < 0.01, 'angle returns upright 0')

    // Sleep also pauses rolling and returns upright to home.
    controller.setRolling(true)
    step(1200)
    assert.ok(Math.abs(controller.debugState.rollOffsetX) > 5)
    controller.playMotion('idle', true)
    step(1600)
    assert.equal(controller.debugState.rollPhase, 'idle')
    assert.ok(Math.abs(controller.debugState.rollOffsetX) < 0.1)
    assert.ok(Math.abs(controller.debugState.rollAngle) < 0.01)
  } finally {
    if (controller) controller.destroy()
    globalThis.document = savedDoc
    globalThis.Image = savedImage
    globalThis.requestAnimationFrame = savedRaf
    globalThis.cancelAnimationFrame = savedCaf
    Object.defineProperty(globalThis, 'performance', { configurable: true, value: savedPerf })
  }

  // UI entry points exist in client, preview, and CSS without breaking layout rules.
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  const previewJs = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  const html = fs.readFileSync(path.join(root, 'preview.html'), 'utf8')
  const css = fs.readFileSync(path.join(root, 'assets/ui/naiwa-ui.css'), 'utf8')
  assert.match(client, /menuRollingSwitch\(\)/)
  assert.match(client, /menuSlider\('menu\.rollDistance'/)
  assert.match(client, /'dock\.roll': '滚动'/)
  assert.match(client, /__naiwaPetAssetOwner/, 'hot-reload asset ownership prevents old cleanup from wiping new core')
  assert.match(client, /\/naiwa-pet\/persisted-state/, 'empty localStorage hydrates from Host disk state before syncing')
  assert.match(client, /webOnlyVoiceSuppressed = power\.paused \|\| \(!core\.isDesktopDisplay\(settings\.displayMode\) && \(pageHidden \|\| !windowFocused\)\)/)
  assert.match(previewJs, /makeRollingSwitch\(\)/)
  assert.match(previewJs, /makeRangeControl\('滚动距离'/)
  assert.match(html, /id="naiwa-dock-roll"/)
  assert.match(html, /id="naiwa-preview-rolling"/)
  assert.match(html, /id="naiwa-preview-roll-distance"/)
  assert.match(css, /translate:\s*var\(--naiwa-roll-x,\s*0px\)\s*0px;/)
})

test('sleep/lock resume resets both timers and sleep clock without conflicting with display modes or fullscreen', () => {
  const main = fs.readFileSync(path.join(root, 'desktop/main.cjs'), 'utf8')
  const preload = fs.readFileSync(path.join(root, 'desktop/preload.cjs'), 'utf8')
  const preview = fs.readFileSync(path.join(root, 'assets/ui/naiwa-preview.js'), 'utf8')
  const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  assert.match(main, /function watchSystemState\(\)/)
  assert.match(main, /powerMonitor\.on\('suspend'/)
  assert.match(main, /powerMonitor\.on\('lock-screen'/)
  assert.match(main, /powerMonitor\.on\('resume'/)
  assert.match(main, /powerMonitor\.on\('unlock-screen'/)
  assert.match(main, /if \(systemSleeping \|\| externalFullscreenActive\)/)
  assert.match(main, /if \(!desiredVisible\.has\(role\)\) continue/)
  assert.match(preload, /onSystemState:/)
  assert.match(preview, /remoteBridge\.onSystemState/)
  assert.match(preview, /helperSuppressed = systemPaused \|\| fullscreenActive/)
  assert.match(preview, /if \(snapSystemAt < systemChangedAt\)/)
  assert.match(client, /if \(command\.kind === 'system'\)/)
  assert.match(client, /if \(!next\.paused\) wake\(\)/)
  assert.match(client, /systemChangedAt: power\.changedAt/)
})
