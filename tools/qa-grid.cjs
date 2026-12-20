/**
 * Headless 3x3 pointer-tracking proof for Naidan. It drives the real preview
 * pointer handlers (the same lookX/lookY values used by ParamAngleX/Y and
 * ParamEyeBallX/Y) and composes the nine actual canvas frames into one sheet.
 * Development-only; uses the temporary deps under lab/qa-deps.
 */
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require(path.join(__dirname, '..', 'lab', 'qa-deps', 'node_modules', 'jsdom'))
const { createCanvas, loadImage } = require(path.join(__dirname, '..', 'lab', 'qa-deps', 'node_modules', '@napi-rs', 'canvas'))

const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'lab', 'qa-render')
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const errors = []
const virtualConsole = new VirtualConsole()
virtualConsole.on('jsdomError', (error) => errors.push(String(error && error.stack || error)))
virtualConsole.on('error', (...args) => errors.push(args.map(String).join(' ')))

async function main() {
  const dom = await JSDOM.fromURL(process.argv[2] || 'http://127.0.0.1:8791/preview.html', {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole,
    beforeParse(window) {
      window.fetch = (input, init) => fetch(new URL(String(input), window.location.href).href, init)
      window.matchMedia = function () {
        return { matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
      }
      window.HTMLCanvasElement.prototype.getContext = function () {
        if (this.__qaCanvas) return this.__qaContext
        const canvas = createCanvas(this.width || 300, this.height || 150)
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
  await wait(1250)
  doc.querySelector('[data-preview-state="idle"]')?.click()
  await wait(300)
  const canvasEl = doc.querySelector('canvas.naiwa-rig-canvas')
  const looksX = [-0.9, 0, 0.9]
  const looksY = [0.9, 0, -0.9]
  const cellW = 340
  const cellH = 442
  const images = []
  const labels = []
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      const ev = new window.Event('pointermove', { bubbles: true })
      Object.defineProperty(ev, 'clientX', { value: (looksX[c] + 1) / 2 * window.innerWidth })
      Object.defineProperty(ev, 'clientY', { value: (1 - looksY[r]) / 2 * window.innerHeight })
      window.dispatchEvent(ev)
      await wait(650)
      let snap = window.__naiwaPreviewDebug?.()?.stage
      // A scheduled blink can overlap the first capture (~2.1s after load).
      // Wait for it to finish so this sheet documents the offset only.
      for (let retry = 0; retry < 4 && snap && snap.params.ParamEyeLOpen < 0.99; retry += 1) {
        await wait(250)
        snap = window.__naiwaPreviewDebug?.()?.stage
      }
      const file = path.join(outDir, `grid-look-${r}-${c}.png`)
      fs.writeFileSync(file, canvasEl.__qaCanvas.toBuffer('image/png'))
      images.push(file)
      labels.push(`lookX ${Number(snap?.params?.ParamEyeBallX ?? 0).toFixed(2)}  lookY ${Number(snap?.params?.ParamEyeBallY ?? 0).toFixed(2)}`)
    }
  }
  const sheet = createCanvas(20 + 3 * cellW + 2 * 12, 20 + 3 * (cellH + 26) + 2 * 12)
  const ctx = sheet.getContext('2d')
  ctx.fillStyle = '#111922'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  for (let i = 0; i < images.length; i += 1) {
    const c = i % 3
    const r = Math.floor(i / 3)
    const x = 20 + c * (cellW + 12)
    const y = 20 + r * (cellH + 26)
    const image = await loadImage(images[i])
    ctx.drawImage(image, x, y, cellW, cellH)
    ctx.fillStyle = '#e4d8b8'
    ctx.font = '15px system-ui, sans-serif'
    ctx.fillText(labels[i], x + 8, y + cellH + 19)
  }
  fs.writeFileSync(path.join(outDir, 'round7-naidan-3x3-look.png'), sheet.toBuffer('image/png'))
  console.log(JSON.stringify({ grid: 'round7-naidan-3x3-look.png', errors: errors.slice(-10) }, null, 2))
  window.close()
}
main().then(() => process.exit(0), (error) => { console.error(error && error.stack || error); process.exit(1) })
