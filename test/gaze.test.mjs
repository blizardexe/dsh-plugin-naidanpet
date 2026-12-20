import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

// Exercise the real draw loop, recording eye-socket transforms in character
// coordinates. This separates unintended eye motion from breathing and sway.
const source = fs.readFileSync(new URL('../assets/ui/naiwa-core.js', import.meta.url), 'utf8')
async function stage() {
  const frames = new Map()
  const intervals = new Map()
  let time = 1000, seq = 0
  let translate, scale
  const eyes = {}
  const ctx = new Proxy({
    translate(x, y) { translate = { x, y } },
    scale(x) { scale = x },
    drawImage(img) {
      const side = /socket_(l|r)\.png$/.exec(img.src)?.[1]
      if (side) eyes[side] = { ...translate, scale }
    },
    createRadialGradient() { return { addColorStop() {} } },
  }, { get: (o, k) => o[k] ?? (() => {}) })
  const host = { replaceChildren() {} }
  const env = vm.createContext({
    Image: class { set src(path) { this.path = path; this.onload() } get src() { return this.path } },
    document: {
      createElement: () => ({ style: {}, setAttribute() {}, getContext: () => ctx }),
      getElementById: () => host, visibilityState: 'visible',
    },
    performance: { now: () => time },
    setTimeout, clearTimeout,
    setInterval(fn) { intervals.set(++seq, fn); return seq },
    clearInterval(id) { intervals.delete(id) },
    requestAnimationFrame(fn) { frames.set(++seq, fn); return seq },
    cancelAnimationFrame(id) { frames.delete(id) },
  })
  vm.runInContext(source, env)
  const controller = env.NaiwaPetCore.createLive2DController({ assetBase: 'assets/' })
  assert.equal(await controller.load({ shellId: 1, theme: 'light' }), true)
  function frame(ms = 1000 / 60) {
    time += ms
    const entries = [...frames.entries()]
    for (const [id, fn] of entries) { frames.delete(id); fn(time) }
    return { ...eyes, ...controller.debugState }
  }
  function idle(ms) {
    time += ms
    for (const fn of intervals.values()) fn()
  }
  frame()
  return { controller, frame, idle, frames, intervals }
}

test('moving horizontally through the center never swaps eye heights in one frame', async t => {
  for (const hz of [60, 120]) {
    const { controller, frame } = await stage()
    let worst = 0
    for (const y of [.9, -.9]) {
      let last
      for (let i = -hz; i <= hz*2; i++) {
        const x = -.84 * Math.cos(Math.PI * Math.max(0, i) / hz)
        controller.setPointer(x, y)
        const next = frame(1000 / hz)
        if (i > 0) for (const eye of ['l','r']) {
          worst = Math.max(worst, Math.abs(next[eye].y-last[eye].y))
        }
        last = next
      }
    }
    t.diagnostic(hz + ' Hz, largest vertical step, reference pixels: ' + worst.toFixed(4))
    controller.destroy()
    assert.ok(worst < 0.46 * 60 / hz, 'a smooth horizontal sweep must not jump vertically')
  }
})

test('both eyes keep the intended offsets at center and at the edges', async () => {
  const { controller, frame } = await stage()
  for (const x of [-1, 0, 1]) {
    controller.setPointer(x, 1)
    let last
    for (let i=0; i<100; i++) last = frame()
    for (const side of ['l', 'r']) {
      const left = side === 'l'
      const far = left ? x < 0 : x > 0
      const depth = far ? .82 : 1
      assert.ok(Math.abs(last[side].y - ((left ? 141 : 140.5) - 28 * depth)) < .001)
      assert.ok(Math.abs(last[side].x - ((left ? 216.5 : 340.5) + x * 38 * depth)) < .001)
      assert.ok(Math.abs(last[side].scale - (1 - Math.abs(x) * (far ? .22 : .04))) < .001)
    }
  }
  controller.destroy()
})

test('a stalled renderer recovers with one frame loop and a bounded gaze step', async () => {
  const { controller, frame, idle, frames, intervals } = await stage()
  controller.setPointer(-1, 0)
  for (let i=0; i<90; i++) frame()
  controller.setPointer(1, 0)
  idle(220)
  assert.equal(frames.size, 1)
  assert.ok(controller.debugState.params.ParamEyeBallX < -.78)
  idle(200)
  assert.equal(frames.size, 1)
  let previous = controller.debugState.params.ParamEyeBallX
  for (let i=0; i<80; i++) {
    const x = frame().params.ParamEyeBallX
    assert.ok(x >= previous && x <= 1)
    previous = x
  }
  assert.ok(previous > .995)
  controller.destroy()
  assert.equal(frames.size, 0)
  assert.equal(intervals.size, 0)
})

test('blinks close and reopen progressively while gaze tracking continues', async () => {
  const { controller, frame } = await stage()
  let worst = 0, prev = 1, min = 1
  for (let i=0; i<150; i++) {
    controller.setPointer((i-75)/100, .25)
    const p = frame().params
    assert.equal(p.ParamEyeLOpen, p.ParamEyeROpen)
    worst = Math.max(worst, Math.abs(prev-p.ParamEyeLOpen))
    min = Math.min(min, p.ParamEyeLOpen)
    prev = p.ParamEyeLOpen
  }
  assert.equal(min, 0)
  assert.ok(prev > .99)
  assert.ok(worst < .45, 'one frame should not collapse the eyelids')
  controller.destroy()
})

test('short pointer gaps retain gaze, longer absences ease back to idle', async () => {
  const { controller, frame } = await stage()
  controller.setPointer(.8, -.8)
  for (let i=0; i<80; i++) frame()
  controller.clearPointer()
  for (let i=0; i<3; i++) assert.ok(frame().params.ParamEyeBallX > .799)
  controller.setPointer(.8, -.8)
  assert.ok(frame().params.ParamEyeBallX > .799)
  controller.clearPointer()
  let x = .8
  for (let i=0; i<90; i++) {
    const next = frame().params.ParamEyeBallX
    assert.ok(next <= x + .00001 && x - next < .07)
    x = next
  }
  assert.ok(Math.abs(x) < .001)
  controller.destroy()
})

test('desktop samples remain continuous across monitor seams and back off when idle or hidden', () => {
  const main = fs.readFileSync(new URL('../desktop/main.cjs', import.meta.url), 'utf8')
  let time = 1000, x = -1, visible = true, delay, tick, reads = 0
  const sent = []
  const electron = {
    app: { setName() {}, on() {}, whenReady: () => ({ then() {} }) },
    ipcMain: { on() {}, handle() {} },
    screen: {
      getCursorScreenPoint() { reads++; return { x, y: 270 } },
      getAllDisplays: () => [-1920, 0].map(x => ({ bounds: { x, y: 0, width: 1920, height: 1080 } })),
    },
  }
  const env = vm.createContext({
    process: { env: {}, platform: 'win32' },
    require: name => name === 'electron' ? electron : {},
    model: {
      isDestroyed: () => false, isVisible: () => visible,
      webContents: { send: (channel, point) => sent.push({ channel, ...point }) },
    },
    Date: { now: () => time },
    setTimeout(fn, ms) { tick = fn; delay = ms; return { unref() {} } },
  })
  vm.runInContext(main + "\nwins.set('model', model)\npollPointer()", env)
  assert.equal(delay, 16)
  x = 1
  time += 16
  tick()
  assert.equal(sent[0].channel, 'naiwa-pet-desktop:pointer')
  assert.equal(sent[0].y, .5)
  assert.ok(sent[0].x < 0 && sent[1].x > 0 && sent[1].x - sent[0].x < .002)
  time += 400
  tick()
  assert.equal(delay, 48)
  assert.equal(sent.length, 2)
  time += 120
  tick()
  assert.equal(sent.length, 3)
  visible = false
  time += 500
  tick()
  assert.equal(reads, 4)
  assert.equal(sent.length, 3)
  visible = true
  tick()
  assert.equal(sent.length, 4)
  assert.equal(delay, 16)
})
