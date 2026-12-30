/* eslint-disable no-undef */
/**
 * Optional transparent always-on-top helper for the desktop display modes.
 * Like dsh-pet's per-pet windows, each visible individual gets its OWN small
 * transparent BrowserWindow in this one Electron process:
 *
 *   model  -> the character (shell + status badge)
 *   bubble -> the speech bubble / its menu / the line editor dialog
 *   dock   -> the bottom control bar + skin panel
 *
 * The renderers load the same preview UI with `?layer=model|bubble|dock`; each
 * one only measures and moves its own window. Moving or hiding one individual
 * therefore cannot resize or re-transform the other two.
 *
 * Launched by desktop-host.js with the Electron runtime at $DSH_HOME/electron.
 */
const { app, BrowserWindow, ipcMain, screen, powerMonitor, session } = require('electron')
const path = require('node:path')
const { spawn } = require('node:child_process')

if (process.env.NAIWA_PET_USER_DATA) {
  app.setPath('userData', process.env.NAIWA_PET_USER_DATA)
}
app.setName('NaiwaPetDesktop')

const HELPER_TOKEN_HEADER = 'x-naiwa-pet-helper'
const HELPER_TOKEN = process.env.NAIWA_PET_HELPER_TOKEN || ''
const HELPER_PAGE_PREFIX = (() => {
  try { return new URL(process.env.NAIWA_PET_DESKTOP_URL).origin + '/naiwa-pet/' } catch { return '' }
})()

function helperAuthHeaders() {
  return HELPER_TOKEN ? { [HELPER_TOKEN_HEADER]: HELPER_TOKEN } : {}
}

// This helper has its own Electron cookie jar and cannot see the DSH browser
// session. Attach its plugin-scoped capability only to this pet's HTTP URLs;
// main-process fetches add the same header explicitly below.
function withHelperAuthHeader(headers, requestUrl) {
  if (!HELPER_TOKEN || !HELPER_PAGE_PREFIX || typeof requestUrl !== 'string' || !requestUrl.startsWith(HELPER_PAGE_PREFIX)) {
    return headers
  }
  return { ...headers, [HELPER_TOKEN_HEADER]: HELPER_TOKEN }
}

const FALLBACK_WIDTH = 600
const FALLBACK_HEIGHT = 660
const TOPMOST_LEVEL = process.platform === 'darwin' ? 'floating' : 'screen-saver'
const LAYER_ROLES = ['model', 'bubble', 'menu', 'dock', 'lineEditor']
// preview.js's syncRemoteWindowFit adds 28px transparent shadow padding
// around the dock's visible rectangle.
const DOCK_SHADOW_MARGIN = 28

/** role -> BrowserWindow */
const wins = new Map()
let systemSleeping = false
const desiredVisible = new Set()
const interactiveRoles = new Set()
let externalFullscreenActive = false
let fullscreenProbe = null
let fullscreenProbeBuffer = ''

// A resume can arrive while Windows still shows the sign-in screen.
// Keep independent blockers and restore only the roles still requested.
let suspended = false
let screenLocked = false
let systemChange = 0
let lockPollTimer = null
let lockPollStartedAt = 0

function isSystemLocked() {
  try { return powerMonitor.getSystemIdleState(1) === 'locked' } catch { return false }
}

function sendSystemState(win) {
  if (!win || win.isDestroyed()) return
  try {
    win.webContents.send('naiwa-pet-desktop:system', {
      paused: systemSleeping, changedAt: systemChange, fullscreen: externalFullscreenActive,
    })
  } catch (error) { /* window is closing */ }
}

// The DSH page owns timers in web mode even though all helper layers are
// hidden. Notify it from the main process, independently of renderer timers.
async function notifyClient(paused, changedAt, attempt = 0) {
  const address = process.env.NAIWA_PET_SNAPSHOT_URL
  if (!address || changedAt !== systemChange) return
  try {
    const response = await fetch(new URL('desktop-command', address), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3500),
      headers: { 'content-type': 'application/json', 'x-naiwa-pet-desktop': '1', ...helperAuthHeaders() },
      body: JSON.stringify({ kind: 'system', paused, changedAt }),
    })
    await response.text()
    if (response.ok || response.status < 500) return
  } catch (error) { /* local service may be resuming too */ }
  if (attempt < 4 && changedAt === systemChange) {
    setTimeout(() => notifyClient(paused, changedAt, attempt + 1), 500 * (attempt + 1)).unref?.()
  }
}

function syncLockFallbackPoll() {
  if (screenLocked && !suspended) {
    if (lockPollTimer) return
    lockPollStartedAt = Date.now()
    lockPollTimer = setInterval(() => {
      if (!screenLocked || suspended) {
        clearInterval(lockPollTimer)
        lockPollTimer = null
        return
      }
      if (Date.now() - lockPollStartedAt < 2000) return
      let idleState = 'unknown'
      try { idleState = powerMonitor.getSystemIdleState(1) } catch { idleState = 'unknown' }
      if (idleState === 'active' || idleState === 'idle') {
        screenLocked = false
        updateSystemState()
      }
    }, 1500)
    lockPollTimer.unref?.()
    return
  }
  if (lockPollTimer) {
    clearInterval(lockPollTimer)
    lockPollTimer = null
  }
}

function updateSystemState(forceNotify = false) {
  const paused = suspended || screenLocked
  syncLockFallbackPoll()
  if (paused === systemSleeping) {
    if (forceNotify) {
      systemChange = Math.max(Date.now(), systemChange + 1)
      void notifyClient(paused, systemChange)
    }
    return
  }
  systemSleeping = paused
  systemChange = Math.max(Date.now(), systemChange + 1)
  if (paused) {
    activeRole = null
    interactiveRoles.clear()
  }
  for (const win of wins.values()) sendSystemState(win)
  applyExternalFullscreenVisibility()
  void notifyClient(paused, systemChange)
}

function watchSystemState() {
  powerMonitor.on('suspend', () => { suspended = true; updateSystemState() })
  powerMonitor.on('lock-screen', () => { screenLocked = true; updateSystemState() })
  powerMonitor.on('resume', () => {
    suspended = false
    if (isSystemLocked()) screenLocked = true
    updateSystemState()
  })
  powerMonitor.on('unlock-screen', () => { screenLocked = false; updateSystemState() })
  screenLocked = isSystemLocked()
  updateSystemState(true)
}

/**
 * Hide every helper surface while a foreign full-screen app is in the
 * foreground (browser video full-screen, games, presentation). Normal
 * maximized windows do NOT match because they stop at the taskbar/work area;
 * DSH's own full-screen window is ignored by process name/PID. The renderer's
 * desired visibility is kept in `desiredVisible`, so ending full-screen puts
 * back exactly the windows that were supposed to be on screen, with their
 * settings/menu state intact.
 */
function applyExternalFullscreenVisibility() {
  if (systemSleeping || externalFullscreenActive) {
    for (const win of wins.values()) {
      if (!win || win.isDestroyed()) continue
      try { win.hide() } catch (error) { /* closing */ }
      try { win.setIgnoreMouseEvents(true, { forward: true }) } catch (error) { /* closing */ }
    }
    return
  }
  for (const role of zOrder) {
    if (!desiredVisible.has(role)) continue
    const win = wins.get(role)
    if (!win || win.isDestroyed()) continue
    try { win.setAlwaysOnTop(true, TOPMOST_LEVEL) } catch (error) { /* closing */ }
    try {
      win.setIgnoreMouseEvents(!interactiveRoles.has(role), { forward: true })
      if (typeof win.showInactive === 'function') win.showInactive()
      else win.show()
    } catch (error) { /* closing */ }
  }
  scheduleWindowOrder()
}

function setExternalFullscreen(active) {
  const next = active === true
  if (next === externalFullscreenActive) return
  externalFullscreenActive = next
  for (const win of wins.values()) {
    if (!win || win.isDestroyed()) continue
    try { win.webContents.send('naiwa-pet-desktop:external-fullscreen', next) } catch (error) { /* closing */ }
  }
  applyExternalFullscreenVisibility()
}

function startFullscreenProbe() {
  if (process.platform !== 'win32' || process.env.NAIWA_PET_DISABLE_FULLSCREEN_WATCH) return
  const hostPid = Number(process.env.NAIWA_PET_HOST_PID) || 0
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class BgmpForeground {',
    '  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }',
    '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
    '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);',
    '}',
    '"@',
    '$ignorePids = @(' + process.pid + ', ' + hostPid + ')',
    'function Is-ExternalFullscreen {',
    '  $h = [BgmpForeground]::GetForegroundWindow()',
    '  if ($h -eq [IntPtr]::Zero) { return $false }',
    '  if (-not ([BgmpForeground]::IsWindowVisible($h))) { return $false }',
    '  if ([BgmpForeground]::IsIconic($h)) { return $false }',
    '  if ([BgmpForeground]::IsZoomed($h)) { return $false }',
    '  $rect = New-Object BgmpForeground+RECT',
    '  if (-not ([BgmpForeground]::GetWindowRect($h, [ref]$rect))) { return $false }',
    '  $fgPid = [uint32]0',
    '  [BgmpForeground]::GetWindowThreadProcessId($h, [ref]$fgPid) | Out-Null',
    '  if ($ignorePids -contains [int]$fgPid) { return $false }',
    '  $proc = Get-Process -Id $fgPid -ErrorAction SilentlyContinue',
    '  if ($proc -and ($proc.ProcessName -like "*DeepSeek*Harness*" -or $proc.ProcessName -eq "explorer" -or $proc.ProcessName -eq "ShellExperienceHost" -or $proc.ProcessName -eq "StartMenuExperienceHost" -or $proc.ProcessName -eq "SearchHost" -or $proc.ProcessName -eq "LockApp")) { return $false }',
    '  $bounds = [System.Windows.Forms.Screen]::FromHandle($h).Bounds',
    '  return ($rect.Left -le $bounds.Left + 2 -and $rect.Top -le $bounds.Top + 2 -and $rect.Right -ge $bounds.Right - 2 -and $rect.Bottom -ge $bounds.Bottom - 2)',
    '}',
    '$last = "?"',
    'while ($true) {',
    '  try { $state = Is-ExternalFullscreen } catch { $state = $false }',
    '  $text = if ($state) { "1" } else { "0" }',
    '  if ($text -ne $last) { [Console]::Out.WriteLine($text); [Console]::Out.Flush(); $last = $text }',
    '  Start-Sleep -Milliseconds 450',
    '}',
  ].join('\r\n')
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  try {
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded,
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    fullscreenProbe = child
    fullscreenProbeBuffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      fullscreenProbeBuffer += chunk
      let at = fullscreenProbeBuffer.indexOf('\n')
      while (at !== -1) {
        const line = fullscreenProbeBuffer.slice(0, at).trim()
        fullscreenProbeBuffer = fullscreenProbeBuffer.slice(at + 1)
        if (line === '1' || line === '0') setExternalFullscreen(line === '1')
        at = fullscreenProbeBuffer.indexOf('\n')
      }
    })
    child.on('exit', () => { if (fullscreenProbe === child) fullscreenProbe = null })
    child.on('error', () => { if (fullscreenProbe === child) fullscreenProbe = null })
  } catch (error) { fullscreenProbe = null }
}

// Explicit bottom -> top order for the six same-level topmost windows.
// `moveTop()` / `setAlwaysOnTop()` called in arbitrary order (the old map
// iteration + blur handler) made a different window jump above the window the
// user just clicked: the source of the model/bubble z-order flicker. Keeping
// this list in one place makes the rule deterministic:
//   * a newly shown window goes above all unclicked windows;
//   * if a window has been clicked (or is being dragged) it stays topmost,
//     and new windows only open below it.
const zOrder = [...LAYER_ROLES]
let activeRole = null
let zOrderPending = false

function roleForWindow(win) {
  for (const [role, known] of wins.entries()) if (known === win) return role
  return null
}

function visibleRole(role) {
  const win = wins.get(role)
  if (!win || win.isDestroyed()) return false
  try { return win.isVisible() } catch (error) { return false }
}

function markWindowOpened(role) {
  const at = zOrder.indexOf(role)
  if (at !== -1) zOrder.splice(at, 1)
  if (activeRole && activeRole !== role && visibleRole(activeRole)) {
    // A clicked window keeps the top slot; a newly opened window sits just
    // below it but above every unclicked window.
    const activeAt = zOrder.indexOf(activeRole)
    if (activeAt !== -1) zOrder.splice(activeAt, 0, role)
    else zOrder.push(role)
  } else {
    zOrder.push(role)
  }
  scheduleWindowOrder()
}

function activateWindowRole(role) {
  if (!role || !wins.has(role)) return
  activeRole = role
  const at = zOrder.indexOf(role)
  if (at !== -1) zOrder.splice(at, 1)
  zOrder.push(role)
  scheduleWindowOrder()
}

/**
 * Keep visible helper windows above the Windows 11 taskbar. The taskbar is
 * itself topmost; clicking it or restarting Explorer can reorder that band.
 * Reasserting the level bottom -> top (never arbitrary map order) preserves
 * our active / newly-opened ordering instead of fighting it every 2.5 s.
 */
function applyWindowOrder() {
  if (systemSleeping || externalFullscreenActive) return
  if (activeRole && !visibleRole(activeRole)) activeRole = null
  if (activeRole) {
    const at = zOrder.indexOf(activeRole)
    if (at !== -1) zOrder.splice(at, 1)
    zOrder.push(activeRole)
  }
  for (const role of zOrder) {
    const win = wins.get(role)
    if (!win || win.isDestroyed() || !visibleRole(role)) continue
    try { win.setAlwaysOnTop(true, TOPMOST_LEVEL) } catch (error) { /* closing */ }
    if (process.platform === 'win32' && typeof win.moveTop === 'function') {
      try { win.moveTop() } catch (error) { /* closing */ }
    }
  }
}

function scheduleWindowOrder() {
  if (zOrderPending) return
  zOrderPending = true
  setTimeout(() => {
    zOrderPending = false
    applyWindowOrder()
  }, 0)
}

function fallbackBounds() {
  const area = screen.getPrimaryDisplay().workArea
  return {
    width: FALLBACK_WIDTH,
    height: FALLBACK_HEIGHT,
    x: Math.max(area.x, area.x + area.width - FALLBACK_WIDTH - 18),
    y: Math.max(area.y, area.y + area.height - FALLBACK_HEIGHT - 18),
  }
}

function validRect(rect) {
  if (!rect || typeof rect !== 'object') return null
  const x = Number(rect.x)
  const y = Number(rect.y)
  const width = Number(rect.width)
  const height = Number(rect.height)
  if (![x, y, width, height].every(Number.isFinite)) return null
  if (width < 1 || height < 1) return null
  return {
    x: Math.round(Math.max(-100000, Math.min(100000, x))),
    y: Math.round(Math.max(-100000, Math.min(100000, y))),
    width: Math.round(Math.min(20000, width)),
    height: Math.round(Math.min(20000, height)),
  }
}

function windowForEvent(event) {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || win.isDestroyed()) return null
  for (const known of wins.values()) if (known === win) return win
  return null
}

function createWindow(role) {
  const win = new BrowserWindow({
    ...fallbackBounds(),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    useContentSize: true,
    // Transparent windows may be moved/sized beyond a single display; never
    // let the OS clamp the invisible remainder of the virtual DSH viewport.
    enableLargerThanScreen: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // Hidden helper windows must not keep CSS animations, Live2D and the
      // rasteriser running at full rate (6 transparent windows were burning
      // ~1.2 CPU cores in the background and starving the desktop cursor).
      // IPC-driven renderAll still wakes a hidden window immediately when it
      // is about to be shown; its snapshot poll only needs to stay alive.
      // Keep only the small menu window responsive while hidden (it has no
      // model/animation; its 350ms snapshot poll makes in-DSH menu opens
      // instant). The five other hidden windows stay throttled.
      backgroundThrottling: role !== 'menu',
      // The model clock can fire before the first pointer interaction.
      ...(role === 'model' ? { autoplayPolicy: 'no-user-gesture-required' } : {}),
    },
  })
  wins.set(role, win)
  win.webContents.on('did-finish-load', () => sendSystemState(win))
  win.setAlwaysOnTop(true, TOPMOST_LEVEL)
  win.on('show', () => scheduleWindowOrder())
  win.on('restore', () => scheduleWindowOrder())
  // A real mouse click focuses the window; that makes it the clicked (top)
  // window. `blur` deliberately does NOT move the window: losing focus to a
  // click on another helper is handled by the new window's own focus, while
  // losing focus to an unrelated app must not raise the previous window.
  win.on('focus', () => activateWindowRole(role))
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }) } catch (error) { /* older Electron */ }
  win.setMenu(null)
  win.setIgnoreMouseEvents(true, { forward: true })
  win.on('closed', () => { if (wins.get(role) === win) wins.delete(role) })
  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`Naiwa pet desktop page (${role}) failed to load:`, code, description)
  })
  const url = process.env.NAIWA_PET_DESKTOP_URL
  if (!url) {
    console.error('NAIWA_PET_DESKTOP_URL is not set')
    app.quit()
    return
  }
  try {
    const nextUrl = new URL(url)
    nextUrl.searchParams.set('layer', role)
    win.loadURL(nextUrl.toString())
  } catch (error) {
    win.loadURL(url + (url.includes('?') ? '&' : '?') + 'layer=' + encodeURIComponent(role))
  }
}

function setWindowBounds(win, rect) {
  if (!win || win.isDestroyed()) return null
  const next = validRect(rect)
  if (!next) return null
  // The dock may touch the taskbar's top edge exactly, but its visible bottom
  // must never slide underneath the taskbar. screen.workArea already excludes
  // the taskbar/tray; the BrowserWindow has DOCK_SHADOW_MARGIN transparent px
  // below the visible bar, so allow that margin past the work-area bottom.
  if (roleForWindow(win) === 'dock') {
    try {
      const area = screen.getDisplayMatching(next).workArea
      const maxWindowBottom = area.y + area.height + DOCK_SHADOW_MARGIN
      if (next.y + next.height > maxWindowBottom) next.y = maxWindowBottom - next.height
    } catch (error) { /* display API unavailable before ready */ }
  }
  // setContentBounds (as used by dsh-pet) pins the *client* rect exactly.
  if (typeof win.setContentBounds === 'function') win.setContentBounds(next, false)
  else win.setBounds(next, false)
  try { return win.getContentBounds() } catch (error) { return next }
}

ipcMain.on('naiwa-pet-desktop:set-bounds', (event, rect) => {
  setWindowBounds(windowForEvent(event), rect)
})
// Synchronous acknowledgement for the drag loop: the renderer updates its
// virtual-viewport transform only after Windows actually moved THIS role's
// window. Other role windows are never touched by this channel.
ipcMain.on('naiwa-pet-desktop:set-bounds-sync', (event, rect) => {
  event.returnValue = setWindowBounds(windowForEvent(event), rect)
})

ipcMain.on('naiwa-pet-desktop:visibility', (event, visible) => {
  const win = windowForEvent(event)
  if (!win) return
  const role = roleForWindow(win)
  if (visible === true) {
    if (role) desiredVisible.add(role)
    if (systemSleeping || externalFullscreenActive) return
    let wasVisible = false
    try { wasVisible = win.isVisible() } catch (error) { /* destroyed */ }
    if (!wasVisible && role) markWindowOpened(role)
    win.setAlwaysOnTop(true, TOPMOST_LEVEL)
    if (typeof win.showInactive === 'function') win.showInactive()
    else win.show()
    scheduleWindowOrder()
    // Windows may finish raising the new HWND after showInactive returns;
    // apply the deterministic order once more after the native show.
    setTimeout(scheduleWindowOrder, 50)
  } else {
    if (role) desiredVisible.delete(role)
    if (role) interactiveRoles.delete(role)
    if (role && activeRole === role) activeRole = null
    win.hide()
    win.setIgnoreMouseEvents(true, { forward: true })
    scheduleWindowOrder()
  }
})

ipcMain.on('naiwa-pet-desktop:set-interactive', (event, interactive) => {
  const win = windowForEvent(event)
  if (!win) return
  const role = roleForWindow(win)
  if (role) {
    if (interactive === true) interactiveRoles.add(role)
    else interactiveRoles.delete(role)
  }
  win.setIgnoreMouseEvents(interactive !== true, { forward: true })
})

// Renderer-side pointerdown (any non-interactive area of a window) raises it
// immediately. Window `focus` also calls this, but a synthetic/touch pointer
// may not focus on every platform, so the renderer explicitly notifies.
ipcMain.on('naiwa-pet-desktop:activate', (event) => {
  const win = windowForEvent(event)
  if (!win) return
  activateWindowRole(roleForWindow(win))
})

ipcMain.handle('naiwa-pet-desktop:is-visible', (event) => {
  const win = windowForEvent(event)
  return Boolean(win && win.isVisible())
})

// Relay transient preview UI state (open menu / open skin panel / short
// bubble pulse) between the three windows so the independent windows still
// behave like one coherent UI.
ipcMain.on('naiwa-pet-desktop:ui', (event, payload) => {
  const senderId = event.sender.id
  for (const win of wins.values()) {
    if (!win || win.isDestroyed() || win.webContents.id === senderId) continue
    win.webContents.send('naiwa-pet-desktop:ui', payload)
  }
})

// Immediate peer relay for settings changed in one helper window (bubble
// visibility, hidden, theme-changing shell, display mode, …). Without this a
// dock click had to travel helper → Host → Client → snapshot poll before the
// bubble/model windows knew about it, so rapid menu/bubble clicks looked late
// or briefly inconsistent. The sender still sends its normal Host command.
ipcMain.on('naiwa-pet-desktop:settings', (event, payload) => {
  if (!payload || typeof payload !== 'object') return
  const senderId = event.sender.id
  for (const win of wins.values()) {
    if (!win || win.isDestroyed() || win.webContents.id === senderId) continue
    win.webContents.send('naiwa-pet-desktop:settings', payload)
  }
})

// Global pointer tracking for the always-on-top model window. The renderer
// only needs a normalized direction for the eyes/head; no click synthesis, no
// logging and no network request is involved. Inactive or hidden helper
// windows receive nothing.
// Use one continuous desktop coordinate system. Normalizing against the
// monitor under the cursor flips +1 to -1 when crossing a display seam.
let desktopArea = null
function pointerArea() {
  if (desktopArea) return desktopArea
  const all = screen.getAllDisplays().map(display => display.bounds)
  const x = Math.min(...all.map(b => b.x))
  const y = Math.min(...all.map(b => b.y))
  const width = Math.max(...all.map(b => b.x + b.width)) - x
  const height = Math.max(...all.map(b => b.y + b.height)) - y
  desktopArea = { x, y, width: Math.max(1, width), height: Math.max(1, height) }
  return desktopArea
}

let lastPoint = null
let lastMove = 0
let lastSent = 0
let pointerTimer
function pollPointer() {
  let delay = 100
  try {
    const win = wins.get('model')
    if (systemSleeping || externalFullscreenActive || !win || win.isDestroyed() || !win.isVisible()) {
      lastPoint = null
      return
    }
    const point = screen.getCursorScreenPoint()
    const now = Date.now()
    const moved = !lastPoint || point.x !== lastPoint.x || point.y !== lastPoint.y
    if (moved) lastMove = now
    delay = now - lastMove < 350 ? 16 : 48
    // A periodic refresh also initializes a newly loaded model if the cursor
    // happened to be stationary when its canvas became ready.
    if (!moved && now - lastSent < 500) return
    const area = pointerArea()
    const x = ((point.x - area.x) / area.width - 0.5) * 2
    const y = (0.5 - (point.y - area.y) / area.height) * 2
    win.webContents.send('naiwa-pet-desktop:pointer', { x, y })
    lastPoint = point
    lastSent = now
  } catch (error) {
    desktopArea = null
  } finally {
    pointerTimer = setTimeout(pollPointer, delay)
    pointerTimer.unref?.()
  }
}

// Kept for compatibility with older helper pages.
ipcMain.on('naiwa-pet-desktop:move-by', (event, dx, dy) => {
  const win = windowForEvent(event)
  if (!win) return
  const deltaX = Math.round(Number(dx) || 0)
  const deltaY = Math.round(Number(dy) || 0)
  if (deltaX === 0 && deltaY === 0) return
  const bounds = win.getBounds()
  win.setPosition(bounds.x + deltaX, bounds.y + deltaY, false)
})

app.whenReady().then(() => {
  if (HELPER_TOKEN && HELPER_PAGE_PREFIX) {
    session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
      callback({ requestHeaders: withHelperAuthHeader(details.requestHeaders, details.url) })
    })
  }
  for (const role of LAYER_ROLES) createWindow(role)
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, () => { desktopArea = null; lastPoint = null })
  }
  pollPointer()
  watchSystemState()
  startFullscreenProbe()
  app.on('before-quit', () => {
    clearTimeout(pointerTimer)
    if (lockPollTimer) {
      clearInterval(lockPollTimer)
      lockPollTimer = null
    }
    if (fullscreenProbe) {
      try { fullscreenProbe.kill() } catch (error) { /* already gone */ }
      fullscreenProbe = null
    }
  })
  if (process.platform === 'win32') {
    setInterval(applyWindowOrder, 2500).unref?.()
  }
  const hostPid = Number(process.env.NAIWA_PET_HOST_PID)
  if (Number.isInteger(hostPid) && hostPid > 0) {
    setInterval(() => {
      try { process.kill(hostPid, 0) } catch { app.quit() }
    }, 2000).unref?.()
  }
})

app.on('window-all-closed', () => app.quit())
