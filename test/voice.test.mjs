import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { handlePetRequest } from '../index.js'
import { DesktopHelperController } from '../desktop-host.js'

const source = fs.readFileSync(new URL('../assets/ui/naiwa-core.js', import.meta.url), 'utf8')
function setup() {
  const log = []
  let time = 1000
  class Audio {
    play() {
      this.playing = true
      this.path = this.src
      log.push(this)
      return new Promise((resolve, reject) => { this.reject = reject })
    }
    pause() { this.playing = false }
    removeAttribute(key) { delete this[key] }
    load() { this.released = true }
    finish() { this.playing = false; this.onended() }
  }
  const ctx = vm.createContext({ Audio, Date: { now: () => time } })
  vm.runInContext(source, ctx)
  const core = ctx.NaiwaPetCore
  const player = core.createVoicePlayer('/naiwa-pet/assets', 20)
  const settings = { ...core.DEFAULT_SETTINGS }
  const tick = (ms = 1000) => { time += ms }
  return { player, core, log, tick, settings }
}

test('Lark serves 16 distinct PCM WAVs even with a previous pack saved', async () => {
  const { player, core, log, tick, settings } = setup()
  const folder = 'chirps/lark/'
  player.sync({ ...settings, voice: true, voicePack: 'clear' }, 'idle', false)
  assert.equal(core.VOICE_IDS.length, 16)
  for (const id of core.VOICE_IDS) {
    player.play(id)
    const sound = log.at(-1)
    const url = sound.path
    assert.ok(url.startsWith('/naiwa-pet/assets/' + folder + String(id).padStart(2, '0') + '_'))
    const response = await handlePetRequest(new Request('http://local' + url))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'audio/wav')
    const wav = Buffer.from(await response.arrayBuffer())
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.toString('ascii', 8, 12), 'WAVE')
    assert.equal(wav.readUInt16LE(20), 1)
    assert.equal(wav.readUInt16LE(22), 1)
    assert.equal(wav.readUInt32LE(24), 48000)
    assert.equal(wav.readUInt16LE(34), 16)
    assert.equal(wav.readUInt32LE(40), wav.length - 44)
    assert.ok(wav.length > 24000 && wav.length < 130000)
    assert.ok(wav.subarray(44).some(x => x !== 0))
    sound.finish()
    tick()
  }
  assert.equal(new Set(log.map(x => x.path)).size, 16)
  for (const value of ['constructor', '__proto__', '../x.wav', 'https://example.org/', 0, 17, null]) {
    assert.equal(player.play(value), null)
  }
  assert.equal(log.length, 16)
})

test('voice opt-in, live gain, zero gain, hiding, reloading and toggling off', () => {
  const { player, settings, log, tick } = setup()
  const sync = () => player.sync(settings, 'idle', false)
  sync()
  assert.equal(player.play('tap'), null)
  settings.voice = true
  sync()
  sync()
  assert.equal(log.length, 1)
  assert.match(log[0].path, /02_hello/)
  assert.equal(log[0].volume, .2)
  settings.volume = 55
  sync()
  assert.equal(log[0].volume, .55)
  settings.volume = 0
  sync()
  assert.equal(log[0].playing, false)
  assert.equal(player.play('pat'), null)
  settings.volume = 60
  sync()
  tick()
  player.play('tap')
  assert.equal(log[1].volume, .6)
  settings.hidden = true
  sync()
  assert.ok(log[1].released)
  assert.equal(player.play('tap'), null)
  settings.hidden = false
  sync()
  assert.equal(log.length, 2)
  player.play('pat')
  settings.voice = false
  sync()
  assert.ok(log[2].released)
  assert.equal(player.play('idle', true), null)
  const fresh = setup()
  fresh.player.sync({ ...settings, voice: true }, 'success', false)
  assert.equal(fresh.log.length, 0)
})

test('no queued burst, overlapping audio, repeat within a pool or stale play rejection', async () => {
  const { player, log, tick } = setup()
  const first = player.play('tap')
  for (let i = 0; i < 40; i++) assert.equal(player.play('tap'), null)
  tick(300)
  assert.equal(player.play('idle', true), null)
  const second = player.play('tap')
  assert.notEqual(first, second)
  assert.ok(log[0].released)
  log[0].reject(new Error('late error'))
  await Promise.resolve()
  assert.equal(log.length, 2)
  assert.equal(log.filter(x => x.playing).length, 1)
  player.stop()
  assert.ok(log[1].released)
  assert.equal(log[1].src, undefined)
})

test('blocked autoplay retries only on a later call, bad media falls back at most once', async () => {
  const { player, log } = setup()
  player.play('idle', true)
  log[0].reject({ name: 'NotAllowedError' })
  await Promise.resolve()
  assert.equal(log.length, 1)
  player.play('success')
  assert.match(log[1].path, /08_success/)
  log[1].onerror({})
  log[1].reject({ name: 'NotSupportedError' })
  await Promise.resolve()
  assert.equal(log.length, 3)
  assert.match(log[2].path, /01_tap/)
  log[2].onerror({})
  assert.equal(log.length, 3)
  assert.equal(log.filter(x => x.playing).length, 0)
})

test('state cues fire once per change and stay quiet on restore or session switch', () => {
  const { player, log, settings, tick } = setup()
  settings.voice = true
  const update = (phase, asleep = false, session = 'a', fresh = true) => {
    tick()
    player.sync(settings, phase, asleep, session, fresh)
  }
  update('idle')
  update('thinking')
  update('working')
  assert.equal(log.length, 0)
  update('waiting')
  update('waiting')
  update('success')
  update('success')
  update('error')
  update('idle')
  update('idle', true)
  update('idle', true)
  assert.deepEqual(log.map(x => x.path.match(/(\d+)_/)[1]).slice(0, 3), ['04', '08', '09'])
  assert.match(log[3].path, /1[126]_/)
  update('success', false, 'b')
  update('error', false, 'b', false)
  assert.equal(log.length, 4)
})

test('desktop actions reject the removed audition command and still relay only fixed actions', () => {
  const desktop = new DesktopHelperController({ resolveElectron: () => null })
  try {
    assert.equal(desktop.enqueueCommand({ kind: 'action', action: 'voicePreview', url: 'file:///bogus' }), null)
    const entry = desktop.enqueueCommand({ kind: 'action', action: 'momo', url: 'file:///bogus' })
    assert.equal(entry.action, 'momo')
    assert.equal('url' in entry, false)
    assert.equal(desktop.enqueueCommand({ kind: 'action', action: 'playURL' }), null)
  } finally { desktop.dispose() }
})

test('the player ignores legacy pack changes without restarting audio', () => {
  const { player, core, settings, log, tick } = setup()
  for (const value of [undefined, 'clear', 'lark', '../unknown']) {
    assert.equal(core.normalizeSettings({ voicePack: value }).voicePack, 'lark')
  }
  settings.voice = true
  player.sync(settings, 'idle', false)
  player.play(1)
  assert.match(log[0].path, /chirps\/lark\/01_tap.wav$/)
  settings.voicePack = 'clear'
  player.sync(settings, 'idle', false)
  assert.equal(log.length, 1)
  assert.ok(log[0].playing)
  tick()
  player.play(2)
  assert.match(log[1].path, /chirps\/lark\/02_hello.wav$/)
  assert.ok(log[0].released)
})

test('web and preview menus keep voice controls without the audition button or a pack selector', () => {
  for (const file of ['client.js', 'assets/ui/naiwa-preview.js']) {
    const ui = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    assert.doesNotMatch(ui, /data-voice-pack|清澈版|voiceChoices/)
    assert.doesNotMatch(ui, /试听叫声|voicePreview|playVoiceFromMenu|handlePlayVoiceMenu/)
    assert.match(ui, /语音音量/)
    assert.match(ui, /语音间隔/)
  }
  const { player } = setup()
  assert.equal('preview' in player, false, 'the audition entry is gone from the player API')
  const coreSource = fs.readFileSync(new URL('../assets/ui/naiwa-core.js', import.meta.url), 'utf8')
  assert.doesNotMatch(coreSource, /previewId|function preview\(\)|Keep these in the same order as the audition/)
  const desktop = fs.readFileSync(new URL('../desktop-host.js', import.meta.url), 'utf8')
  assert.doesNotMatch(desktop, /voicePreview/)
})

test('desktop snapshots ignore a legacy tone across partial updates', () => {
  const desktop = new DesktopHelperController({ resolveElectron: () => null })
  try {
    assert.equal(desktop.getSnapshot().settings.voicePack, 'lark')
    desktop.setSnapshot({ settings: { voicePack: 'clear', volume: 30 } })
    desktop.setSnapshot({ settings: { volume: 35 } })
    assert.equal(desktop.getSnapshot().settings.voicePack, 'lark')
    assert.equal(desktop.enqueueCommand({ kind: 'settings', settings: { volume: 55 } }).settings.voicePack, 'lark')
    assert.equal(desktop.enqueueCommand({ kind: 'settings', settings: { voicePack: '../bad' } }).settings.voicePack, 'lark')
  } finally { desktop.dispose() }
})

test('web-only background suppression mutes state cues without replaying stale cues or greetings on refocus', () => {
  const { player, log, settings, tick } = setup()
  settings.voice = true
  settings.displayMode = 'web'
  // Initial active sync inside DSH
  player.sync(settings, 'working', false, 's1', true)
  assert.equal(log.length, 0)
  // User switches to a non-DSH window -> announce=false suppresses background cues
  tick()
  player.stop()
  player.sync(settings, 'success', false, 's1', false)
  tick()
  player.sync(settings, 'error', false, 's1', false)
  assert.equal(log.length, 0, 'no audio plays while DSH is unfocused in web-only mode')
  // User returns focus to DSH -> same state does not replay stale error or hello greeting
  tick()
  player.sync(settings, 'error', false, 's1', true)
  assert.equal(log.length, 0, 'refocusing DSH does not replay suppressed background cues')
  // Subsequent real state change while DSH is focused plays normally
  tick()
  player.sync(settings, 'waiting', false, 's1', true)
  assert.equal(log.length, 1)
})

test('idle sleep survives normal updates, while explicit unmute starts a fresh awake period', () => {
  const client = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const start = client.indexOf('const idleSinceRef =')
  const end = client.indexOf('const previousSleepingRef', start)
  assert.ok(start >= 0 && end > start)
  const { core } = setup()
  assert.equal(core.SLEEP_AFTER_MS, 180000)
  let now = 0, sleeping = false, check, cursor
  const hooks = []
  const settings = { voice: true, volume: 30, hidden: false }
  const env = {
    core, settings, power: { paused: false, changedAt: 0 }, powerRef: {}, phase: 'idle', Date: { now: () => now },
    setSleeping(value) { sleeping = value },
    setInterval(fn) { check = fn },
    useRef(initial) { return hooks[cursor++] ??= { current: initial } },
    useCallback(fn) { return fn },
    useEffect(fn, deps) {
      const i = cursor++
      if (deps.every((dep, j) => hooks[i]?.[j] === dep)) return
      hooks[i] = deps
      fn()
    },
  }
  env.powerRef.current = env.power
  const render = () => {
    cursor = 0
    vm.runInNewContext('{ ' + client.slice(start, end) + ' }', env)
  }
  render()
  now = 179999
  check()
  assert.equal(sleeping, false)
  now++
  check()
  assert.equal(sleeping, true)
  settings.volume = 40
  render()
  assert.equal(sleeping, true)
  settings.voice = false
  render()
  assert.equal(sleeping, true)
  settings.voice = true
  render()
  check()
  assert.equal(sleeping, false)
  now += core.SLEEP_AFTER_MS
  check()
  assert.equal(sleeping, true)
  settings.volume = 0
  render()
  settings.volume = 25
  render()
  check()
  assert.equal(sleeping, false)
})
