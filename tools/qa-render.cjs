/**
 * Render the real preview rig into PNGs without a browser binary.
 * jsdom executes the actual preview/core scripts; @napi-rs/canvas supplies a
 * real 2D bitmap backend for the canvas API. Development-only, not shipped as
 * a runtime dependency and not a substitute for the real DSH UI.
 */
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require(path.join(__dirname, '..', 'lab', 'qa-deps', 'node_modules', 'jsdom'))
const { createCanvas, loadImage } = require(path.join(__dirname, '..', 'lab', 'qa-deps', 'node_modules', '@napi-rs', 'canvas'))

const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'lab', 'qa-render')
fs.mkdirSync(outDir, { recursive: true })
const canvases = []
const errors = []
const virtualConsole = new VirtualConsole()
virtualConsole.on('jsdomError', (error) => errors.push(String(error && error.stack || error)))
virtualConsole.on('error', (...args) => errors.push(args.map(String).join(' ')))
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function main() {
  const dom = await JSDOM.fromURL(process.argv[2] || 'http://127.0.0.1:8791/preview.html', {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.fetch = (input, init) => fetch(new URL(String(input), window.location.href).href, init)
      window.matchMedia = function () {
        return { matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
      }
      window.HTMLCanvasElement.prototype.getContext = function () {
        if (this.__qaCanvas) return this.__qaContext
        const canvas = createCanvas(this.width || 300, this.height || 150)
        canvases.push(canvas)
        const raw = canvas.getContext('2d')
        this.__qaCanvas = canvas
        this.__qaContext = new Proxy(raw, {
          get(target, key) {
            if (key === 'drawImage') return function (image, ...args) {
              return target.drawImage(image && image.__native ? image.__native : image, ...args)
            }
            const value = target[key]
            return typeof value === 'function' ? value.bind(target) : value
          },
          set(target, key, value) { target[key] = value; return true },
        })
        return this.__qaContext
      }
      window.Image = class ReadyImage {
        constructor() { this.width = 1; this.height = 1; this._src = ''; this.__native = null }
        set src(value) {
          this._src = String(value)
          let relative = null
          if (this._src.includes('/assets/')) relative = this._src.slice(this._src.indexOf('/assets/') + 1)
          else if (this._src.startsWith('assets/')) relative = this._src
          if (!relative || !/\.(png|webp|jpg)$/i.test(relative)) { setTimeout(() => this.onerror && this.onerror(), 0); return }
          loadImage(path.join(root, relative)).then((image) => {
            this.__native = image
            this.width = image.width
            this.height = image.height
            if (this.onload) this.onload()
          }, () => { if (this.onerror) this.onerror() })
        }
        get src() { return this._src }
      }
    },
  })
  const { window } = dom
  const doc = window.document
  await wait(1300)
  let lastCanvas = null
  function save(name) {
    const el = doc.querySelector('canvas.naiwa-rig-canvas')
    if (el && el.__qaCanvas) lastCanvas = el.__qaCanvas
    const canvas = lastCanvas
    if (!canvas) return false
    fs.writeFileSync(path.join(outDir, name + '.png'), canvas.toBuffer('image/png'))
    return true
  }
  const report = {}
  save('01-idle')
  report.initialStage = window.__naiwaPreviewDebug?.()?.stage
  report.idle = doc.querySelector('#robot')?.dataset.engine + ' / ' + doc.querySelector('#naiwa-preview-live2d-state')?.textContent

  const clickState = async (state) => {
    const btn = doc.querySelector(`[data-preview-state="${state}"]`)
    if (btn) btn.click()
    await wait(720)
    save(state)
    report[state] = doc.querySelector('#robot')?.dataset.state
  }
  await clickState('thinking')
  await clickState('working')
  await clickState('waiting')
  await clickState('success')
  await clickState('error')
  await clickState('idle')
  doc.querySelector('#naiwa-preview-sleep')?.click()
  await wait(700)
  save('sleeping')
  report.sleeping = doc.querySelector('#naiwa-preview-sleep')?.checked
  doc.querySelector('#naiwa-preview-sleep')?.click()
  await wait(200)

  // Engine/skin switching through the same debug select the UI uses.
  const select = doc.querySelector('#naiwa-preview-skin')
  if (select) {
    for (const [value, name] of [['4', 'night-realtime'], ['1', 'back-to-realtime']]) {
      select.value = value
      select.dispatchEvent(new window.Event('change', { bubbles: true }))
      await wait(850)
      save(name)
      report['skin-' + value] = {
        engine: doc.querySelector('#robot')?.dataset.engine,
        status: doc.querySelector('#naiwa-preview-live2d-state')?.textContent,
        body: doc.querySelector('#naiwa-body')?.className,
      }
    }
  }
  report.errors = errors.slice(-20)
  console.log(JSON.stringify(report, null, 2))
  window.close()
}
main().then(() => process.exit(0), (error) => { console.error(error && error.stack || error); process.exit(1) })
