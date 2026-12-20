const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('naiwaPetDesktop', {
  isDesktopHelper: true,
  setVisible: (visible) => ipcRenderer.send('naiwa-pet-desktop:visibility', visible === true),
  setInteractive: (interactive) => ipcRenderer.send('naiwa-pet-desktop:set-interactive', interactive === true),
  setBounds: (rect) => ipcRenderer.send('naiwa-pet-desktop:set-bounds', rect || null),
  setBoundsSync: (rect) => ipcRenderer.sendSync('naiwa-pet-desktop:set-bounds-sync', rect || null),
  moveBy: (dx, dy) => ipcRenderer.send('naiwa-pet-desktop:move-by', Number(dx) || 0, Number(dy) || 0),
  isVisible: () => ipcRenderer.invoke('naiwa-pet-desktop:is-visible'),
  sendUi: (state) => ipcRenderer.send('naiwa-pet-desktop:ui', state || null),
  activateWindow: () => ipcRenderer.send('naiwa-pet-desktop:activate'),
  sendSettings: (settings) => ipcRenderer.send('naiwa-pet-desktop:settings', settings || null),
  onSettings: (callback) => {
    if (typeof callback !== 'function') return
    ipcRenderer.on('naiwa-pet-desktop:settings', (_event, payload) => callback(payload))
  },
  onSystemState: (callback) => {
    if (typeof callback !== 'function') return
    ipcRenderer.on('naiwa-pet-desktop:system', (_event, state) => callback(state))
  },
  onExternalFullscreen: (callback) => {
    if (typeof callback !== 'function') return
    ipcRenderer.on('naiwa-pet-desktop:external-fullscreen', (_event, active) => callback(active === true))
  },
  onPointer: (callback) => {
    if (typeof callback !== 'function') return
    ipcRenderer.on('naiwa-pet-desktop:pointer', (_event, point) => callback(point || null))
  },
  onUi: (callback) => {
    if (typeof callback !== 'function') return
    ipcRenderer.on('naiwa-pet-desktop:ui', (_event, payload) => callback(payload))
  },
})
