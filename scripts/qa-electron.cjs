/**
 * Local QA harness: load the real preview page in the DSH Electron runtime,
 * collect console/runtime errors, optionally evaluate a diagnostic snippet,
 * and capture a PNG. This is a development tool only, not a shipped renderer.
 *
 * Usage:
 *   electron.exe scripts/qa-electron.cjs <url> <out.png> [waitMs] [jsFile]
 */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const [, , url, outPng, waitMsArg, jsFile] = process.argv
const waitMs = Number(waitMsArg) || 1400
const userData = path.join(__dirname, '..', 'lab', 'qa-electron-profile')
const resultFile = outPng ? `${outPng}.json` : null
function report(payload) {
  const text = JSON.stringify(payload, null, 2)
  if (resultFile) {
    try { fs.writeFileSync(resultFile, text) } catch (error) { /* ignore */ }
  }
  try { process.stdout.write(text + '\n') } catch (error) { /* ignore */ }
}
process.on('uncaughtException', (error) => {
  report({ ok: false, uncaught: String(error && error.stack || error) })
  app.exit(2)
})
fs.mkdirSync(userData, { recursive: true })
app.setPath('userData', userData)
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.disableHardwareAcceleration()

report({ stage: 'boot', argv: process.argv.slice(1) })

let finished = false
function done(code) {
  if (finished) return
  finished = true
  setTimeout(() => app.exit(code), 60)
}

app.whenReady().then(async () => {
  const logs = []
  const win = new BrowserWindow({
    show: false,
    width: 1440,
    height: 1000,
    useContentSize: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      offscreen: false,
    },
  })
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    logs.push({ level, message, line, sourceId })
  })
  win.webContents.on('did-fail-load', (_event, code, description, failedUrl) => {
    logs.push({ level: 3, message: `did-fail-load ${code} ${description}`, sourceId: failedUrl })
  })
  try {
    await win.loadURL(url)
    await new Promise((resolve) => setTimeout(resolve, waitMs))
    let value = null
    if (jsFile) {
      const snippet = fs.readFileSync(jsFile, 'utf8')
      value = await win.webContents.executeJavaScript(snippet, true)
    }
    if (outPng) {
      const image = await win.webContents.capturePage()
      fs.mkdirSync(path.dirname(outPng), { recursive: true })
      fs.writeFileSync(outPng, image.toPNG())
    }
    report({ ok: true, value, logs: logs.slice(-80) })
    done(0)
  } catch (error) {
    report({ ok: false, error: String(error), logs: logs.slice(-80) })
    done(1)
  }
})
