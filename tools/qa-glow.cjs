/**
 * Warm-night halo gate QA. Loads the real preview page in JSDOM + a real
 * napi-canvas bitmap backend and checks the controller state while switching
 * only the host theme (shell 1) and then the warm-night shell (shell 4).
 * Development-only; needs lab/qa-deps and the preview server on 8791.
 */
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require(path.join(__dirname, '..', 'lab', 'qa-deps', 'node_modules', 'jsdom'))
const { createCanvas, loadImage } = require(path.join(__dirname, '..', 'lab', 'qa-deps', 'node_modules', '@napi-rs', 'canvas'))
const root = path.resolve(__dirname, '..')
const errors = []
const virtualConsole = new VirtualConsole()
virtualConsole.on('jsdomError', error => errors.push(String(error && error.stack || error)))
virtualConsole.on('error', (...args) => errors.push(args.map(String).join(' ')))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
;(async () => {
  const dom = await JSDOM.fromURL('http://127.0.0.1:8791/preview.html', {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole,
    beforeParse(window) {
      window.fetch = (input, init) => fetch(new URL(String(input), window.location.href).href, init)
      window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
      window.HTMLCanvasElement.prototype.getContext = function () {
        if (this.__qaCanvas) return this.__qaContext
        const canvas = createCanvas(this.width || 300, this.height || 150)
        this.__qaCanvas = canvas
        this.__qaContext = new Proxy(canvas.getContext('2d'), {
          get(target, key) {
            if (key === 'drawImage') return function (image, ...args) { return target.drawImage(image && image.__native ? image.__native : image, ...args) }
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
          loadImage(path.join(root, relative)).then(image => {
            this.__native = image; this.width = image.width; this.height = image.height
            if (this.onload) this.onload()
          }, () => { if (this.onerror) this.onerror() })
        }
        get src() { return this._src }
      }
    },
  })
  const { window } = dom
  const doc = window.document
  const debug = () => window.__naiwaPreviewDebug()
  await wait(1400)
  const report = { errors, steps: [] }
  function step(name) {
    const d = debug()
    report.steps.push({ name, shellId: d.shellId, engine: d.engine, theme: d.stage && d.stage.theme, warmGlow: d.stage && d.stage.warmGlow })
  }
  step('shell1-light')
  doc.querySelector('[data-preview-theme="dark"]').click()
  await wait(700)
  step('shell1-host-dark')
  const select = doc.querySelector('#naiwa-preview-skin')
  select.value = '4'
  select.dispatchEvent(new window.Event('change', { bubbles: true }))
  await wait(1000)
  step('shell4-warm-night')
  select.value = '1'
  select.dispatchEvent(new window.Event('change', { bubbles: true }))
  await wait(1000)
  step('shell1-back')
  report.ok = report.steps[0].warmGlow === false && report.steps[1].warmGlow === false && report.steps[1].theme === 'dark' &&
    report.steps[2].warmGlow === true && report.steps[3].warmGlow === false && errors.length === 0
  fs.writeFileSync(path.join(root, 'lab', 'round9-qa-glow-out.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
  dom.window.close()
  process.exit(report.ok ? 0 : 1)
})().catch(err => { console.error(err); process.exit(1) })
