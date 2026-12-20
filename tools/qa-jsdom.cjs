/**
 * Local smoke harness for the standalone preview in jsdom. jsdom is installed
 * only under lab/qa-deps for development and is not a plugin dependency.
 *
 * It stubs only the 2D canvas context and Image decoding so the real
 * preview/core/preview.js code can be exercised without a browser binary.
 */
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require(path.join(__dirname, '..', 'lab', 'qa-deps', 'node_modules', 'jsdom'))

const pieces = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'art', 'pieces.json'), 'utf8')).pieces
const errors = []
const consoleLines = []
const ctxCalls = { drawImage: 0, clearRect: 0, fillText: 0 }

function makeContext() {
  return new Proxy({
    canvas: null,
    save() {}, restore() {}, translate() {}, rotate() {}, transform() {}, setTransform() {}, resetTransform() {}, scale() {},
    clearRect() { ctxCalls.clearRect += 1 },
    beginPath() {}, closePath() {}, clip() {}, ellipse() {}, arc() {}, rect() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, fill() {}, stroke() {}, fillRect() {},
    fillText() { ctxCalls.fillText += 1 },
    drawImage() { ctxCalls.drawImage += 1 },
    createRadialGradient() { return { addColorStop() {} } },
    createLinearGradient() { return { addColorStop() {} } },
    measureText(text) { return { width: String(text).length * 8 } },
  }, {
    set(target, key, value) { target[key] = value; return true },
    get(target, key) { return target[key] },
  })
}

const virtualConsole = new VirtualConsole()
virtualConsole.on('jsdomError', (error) => errors.push(String(error && error.stack || error)))
virtualConsole.on('error', (...args) => { errors.push(args.map(String).join(' ')) })
virtualConsole.on('log', (...args) => { consoleLines.push(args.map(String).join(' ')) })
virtualConsole.on('warn', (...args) => { consoleLines.push('WARN ' + args.map(String).join(' ')) })

async function wait(ms) { await new Promise(resolve => setTimeout(resolve, ms)) }

async function main() {
  const url = process.argv[2] || 'http://127.0.0.1:8791/preview.html'
  const dom = await JSDOM.fromURL(url, {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.fetch = (input, init) => fetch(new URL(String(input), window.location.href).href, init)
      window.matchMedia = window.matchMedia || function () {
        return { matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
      }
      window.HTMLCanvasElement.prototype.getContext = function () {
        if (!this.__ctxStub) { this.__ctxStub = makeContext(); this.__ctxStub.canvas = this }
        return this.__ctxStub
      }
      window.Image = class FakeImage {
        constructor() { this.width = 100; this.height = 100; this.decoding = 'async'; this._src = '' }
        set src(value) {
          this._src = String(value)
          const name = this._src.split('/').pop().split('?')[0].replace(/\.png$/, '')
          const piece = pieces[name]
          if (piece) { this.width = piece.width; this.height = piece.height }
          else {
            const match = /assets\/(?:lab|art)\/([^?#]+)$/.exec(this._src)
            if (match) {
              try {
                const abs = path.join(__dirname, '..', 'assets', match[1])
                const png = fs.readFileSync(abs)
                this.width = png.readUInt32BE(16)
                this.height = png.readUInt32BE(20)
              } catch (error) { /* keep stub size for smoke test */ }
            }
          }
          setTimeout(() => { try { if (typeof this.onload === 'function') this.onload() } catch (error) { errors.push(String(error.stack || error)) } }, 0)
        }
        get src() { return this._src }
      }
    },
  })
  const { window } = dom
  await wait(1200)
  const doc = window.document
  const before = {
    title: doc.title,
    core: Boolean(window.NaiwaPetCore),
    editor: Boolean(window.NaiwaLineEditor),
    shellOptions: doc.querySelectorAll('#naiwa-preview-skin option').length,
    rigCanvas: doc.querySelectorAll('.naiwa-rig-canvas').length,
    engine: doc.querySelector('#robot')?.dataset.engine,
    state: doc.querySelector('#robot')?.dataset.state,
    live2dDebug: doc.querySelector('#naiwa-preview-live2d-state')?.textContent,
    bodyClass: doc.querySelector('#naiwa-body')?.className,
    speech: doc.querySelector('#robot_speech')?.textContent?.slice(0, 80),
    lineEditorHidden: doc.querySelector('#naiwa-panel')?.hidden,
    ctxCalls: { ...ctxCalls },
  }
  // Exercise the visible debug state buttons and a pointer move.
  const btn = doc.querySelector('[data-preview-state="thinking"]')
  if (btn) btn.click()
  await wait(180)
  before.afterClick = doc.querySelector('#robot')?.dataset.state
  const ev = new window.Event('pointermove', { bubbles: true })
  Object.defineProperty(ev, 'clientX', { value: 1050 })
  Object.defineProperty(ev, 'clientY', { value: 240 })
  window.dispatchEvent(ev)
  await wait(160)
  before.afterPointer = { calls: { ...ctxCalls }, debug: window.NaiwaPetCore?.createLive2DController ? 'available' : 'missing' }
  const beforePointer = window.__naiwaPreviewDebug?.()
  const ev2 = new window.Event('pointermove', { bubbles: true })
  Object.defineProperty(ev2, 'clientX', { value: 1320 })
  Object.defineProperty(ev2, 'clientY', { value: 180 })
  window.dispatchEvent(ev2)
  await wait(260)
  const afterPointer = window.__naiwaPreviewDebug?.()
  before.pointerStage = {
    before: beforePointer?.stage,
    after: afterPointer?.stage,
  }
  // The second-round revision leaves only the two realtime skins. Switching
  // to the warm-night theme must reuse the same realtime stage and come back
  // to the light realtime default without any old Cubism/static option.
  const select = doc.querySelector('#naiwa-preview-skin')
  if (select) {
    select.value = '4'
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
    await wait(1000)
    before.nightRealtime = {
      engine: doc.querySelector('#robot')?.dataset.engine,
      status: doc.querySelector('#naiwa-preview-live2d-state')?.textContent,
      debug: window.__naiwaPreviewDebug?.()?.stage,
    }
    select.value = '1'
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
    await wait(1000)
    before.backToRealtime = {
      engine: doc.querySelector('#robot')?.dataset.engine,
      status: doc.querySelector('#naiwa-preview-live2d-state')?.textContent,
      debug: window.__naiwaPreviewDebug?.()?.stage,
    }
  }
  before.finalErrors = errors.slice(-30)
  before.console = consoleLines.slice(-20)
  before.errors = errors.slice(-30)
  console.log(JSON.stringify(before, null, 2))
  dom.window.close()
}
main().then(() => process.exit(0), (error) => { console.error(error && error.stack || error); process.exit(1) })
