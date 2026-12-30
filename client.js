/**
 * Client half of the Naiwa mascot pet bundle.
 *
 * Registers one `shell.overlay` entry and one `settings.section` entry. The
 * overlay component reads the local asset files and the shared browser core from `/naiwa-pet/assets/...`,
 * follows the current main-view Session through `ctx.sessions`, and renders
 * the pet, bubble, glass control bar and skin/settings panel.
 *
 * DSH Client modules have no JSX transform: React is obtained from the module
 * table and elements are built with `React.createElement`.
 *
 * This private trial keeps the full interaction surface: independent line and
 * voice timers that survive web ↔ both hand-off, per-line visibility and
 * custom line packs, anchored drag positions, theme-aware controls, and a
 * local player for the original Naidan chirps. Every
 * visible skin now uses the Naiwa Canvas realtime rig. The experimental
 * Cubism and static skin selectors were removed after the second-round
 * feedback; the static artwork remains only as an automatic fallback.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-naiwapet',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useMemo } = React

    const BASE = '/naiwa-pet/assets/'
    const STORAGE_KEY = 'naiwa-pet:v1'
    const LINEBOOK_KEY = STORAGE_KEY + ':lines'
    const LOCALE_NS = 'naiwaPet'
    const PROJECTION_KEY = 'naiwaPet'
    const EMPTY_STATUS_MAP = new Map()
    const DISPLAY_MODE_CHANGED_EVENT = 'naiwa-pet:display-mode-changed'
    const DISPLAY_MODE_REQUEST_EVENT = 'naiwa-pet:display-mode-request'
    const PROMPTS = Object.freeze({
      summary: '总结当前进度',
      failure: '检查报错',
      next: '继续下一步',
    })

    /** UI chrome strings, served through the Client locale service. */
    const MESSAGES = {
      zh: {
        'aria.dock': '奶蛋桌宠控制栏',
        'aria.dockHandle': '控制栏手柄',
        'aria.voice': '语音热区',
        'aria.pet': '奶蛋桌宠',
        'dock.customize': '皮肤',
        'dock.customizeTitle': '切换皮肤与设置',
        'dock.menu': '菜单',
        'dock.menuTitle': '打开桌宠菜单',
        'dock.bubble': '气泡',
        'dock.bubbleShow': '显示气泡',
        'dock.bubbleHide': '隐藏气泡',
        'dock.voice': '语音',
        'dock.voiceOn': '开启语音开关',
        'dock.voiceOff': '关闭语音开关',
        'dock.roll': '滚动',
        'dock.rollOn': '开启滚动模式',
        'dock.rollOff': '关闭滚动模式',
        'dock.hide': '隐藏',
        'dock.summon': '召唤',
        'dock.hideTitle': '隐藏奶蛋',
        'dock.summonTitle': '召唤奶蛋',
        'panel.title': '切换皮肤',
        'panel.close': '关闭',
        'panel.hint': '选择实时绑定或暖夜灯主题；两者都使用实时绑定舞台。实时模型加载失败时自动回退为静态立绘。',
        'panel.showStatus': '气泡内显示状态信息',
        'panel.resetPosition': '重置位置',
        'panel.engine': '当前舞台：{engine}',
        'engine.live2d': '动态舞台',
        'engine.static': '静态奶蛋',
        'engine.loading': '动态模型加载中…',
        'engine.fallback': '静态奶蛋回退',
        'skin.live2dTag': '可动',
        'skin.realtimeTag': '实时绑定',
        'state.idle': '待机',
        'state.thinking': '思考中',
        'state.working': '工作中',
        'state.waiting': '等待确认',
        'state.success': '完成',
        'state.error': '异常',
        'state.sleeping': '休息中',
        'status.state': '状态：{state}',
        'status.tool': '工具：{tool}',
        'status.duration': '耗时 {duration}',
        'status.tokens': 'Tokens {tokens}',
        'status.on': '显示',
        'status.off': '隐藏',
        'menu.title': '嗨，今天想一起做点什么？',
        'menu.greetingEditTitle': '点击修改菜单顶部的这句话',
        'menu.greetingPlaceholder': '输入菜单顶部的文字',
        'menu.greetingSave': '保存',
        'menu.greetingCancel': '取消',
        'menu.skin': '切换皮肤 / 主题',
        'menu.momo': '摸摸头',
        'menu.lines': '创建自己的语句',
        'menu.summary': '总结当前进度',
        'menu.failure': '检查报错',
        'menu.next': '继续下一步',
        'menu.status': '状态信息：{state}',
        'menu.hide': '隐藏奶蛋',
        'menu.back': '返回',
        'menu.voiceEnabled': '启用语音',
        'menu.voiceEnabledOn': '语音已开启，点击关闭',
        'menu.voiceEnabledOff': '语音已关闭，点击启用',
        'menu.volume': '语音音量',
        'menu.scale': '模型大小',
        'menu.bubbleScale': '对话框大小',
        'menu.rolling': '滚动模式',
        'menu.rollingOn': '滚动模式已开启，点击停止',
        'menu.rollingOff': '滚动模式已关闭，点击开启',
        'menu.rollDistance': '滚动距离',
        'menu.rollDistanceValue': '{value} px',
        'menu.displayMode': '显示位置',
        'menu.lineDwell': '语句间隔',
        'menu.voiceDwell': '语音间隔',
  'menu.lineDwellValue': '{value} 秒',
  'menu.modeWeb': '仅 DSH 内部显示',
  'menu.modeDesktopOnly': '仅 DSH 内部显示',
  'menu.modeBoth': 'DSH 内外均显示',
  'menu.modeNone': '仅 DSH 内部显示',
  'menu.desktopHint': '仅 DSH 内部显示：主菜单始终在 DSH 内可用；DSH 内外均显示：额外显示独立的桌面助手窗口。',
        'menu.desktopStarting': '正在准备桌面窗口…',
        'menu.desktopReady': '桌面窗口已就绪。',
        'menu.desktopUnavailable': '无法启用桌面窗口：{error}',
        'menu.desktopError': '桌面显示同步失败：{error}',
        'settings.nav': '奶蛋桌宠',
        'settings.title': '奶蛋桌宠 · 显示位置',
        'settings.displayPosition': '显示位置',
  'settings.hint': '仅 DSH 内部显示：只在 DSH 窗口内显示，主菜单始终可用；DSH 内外均显示：同时在 DSH 内和桌面置顶助手窗口中显示。两种模式都不会隐藏 DSH 内的主菜单。修改立即生效。',
        'editor.unavailable': '语句编辑器暂时不可用，请刷新页面后再试。',
        'voice.disabled': '请先开启语音。',
        'send.sending': '正在发送指令：{text}',
        'send.sent': '已发送指令：{text}',
        'send.noSession': '当前没有可以接收指令的会话。',
        'send.failed': '发送失败：{error}',
      },
      en: {
        'aria.dock': 'Naidan pet control bar',
        'aria.dockHandle': 'Control bar handle',
        'aria.voice': 'Voice hotspot',
        'aria.pet': 'Naidan desktop pet',
        'dock.customize': 'Skins',
        'dock.customizeTitle': 'Switch skin and settings',
        'dock.menu': 'Menu',
        'dock.menuTitle': 'Open pet menu',
        'dock.bubble': 'Bubble',
        'dock.bubbleShow': 'Show bubble',
        'dock.bubbleHide': 'Hide bubble',
        'dock.voice': 'Voice',
        'dock.voiceOn': 'Turn voice on',
        'dock.voiceOff': 'Turn voice off',
        'dock.roll': 'Roll',
        'dock.rollOn': 'Turn rolling mode on',
        'dock.rollOff': 'Turn rolling mode off',
        'dock.hide': 'Hide',
        'dock.summon': 'Summon',
        'dock.hideTitle': 'Hide Naidan',
        'dock.summonTitle': 'Summon Naidan',
        'panel.title': 'Switch skin',
        'panel.close': 'Close',
        'panel.hint': 'Choose the light or warm-night realtime skin. Both use the realtime rig; a failed load falls back to static artwork.',
        'panel.showStatus': 'Show compact status in the bubble',
        'panel.resetPosition': 'Reset position',
        'panel.engine': 'Stage: {engine}',
        'engine.live2d': 'Dynamic rig',
        'engine.static': 'Static still',
        'engine.loading': 'Loading dynamic model…',
        'engine.fallback': 'Static fallback',
        'skin.live2dTag': 'Animated',
        'skin.realtimeTag': 'Realtime rig',
        'state.idle': 'Idle',
        'state.thinking': 'Thinking',
        'state.working': 'Working',
        'state.waiting': 'Waiting',
        'state.success': 'Completed',
        'state.error': 'Error',
        'state.sleeping': 'Sleeping',
        'status.state': 'State: {state}',
        'status.tool': 'Tool: {tool}',
        'status.duration': 'Duration {duration}',
        'status.tokens': 'Tokens {tokens}',
        'status.on': 'on',
        'status.off': 'off',
        'menu.title': 'Hi! Want to do something together today?',
        'menu.greetingEditTitle': 'Click to edit the line at the top of the menu',
        'menu.greetingPlaceholder': 'Text at the top of the menu',
        'menu.greetingSave': 'Save',
        'menu.greetingCancel': 'Cancel',
        'menu.skin': 'Skins / themes',
        'menu.momo': 'Head pat',
        'menu.lines': 'Create your own lines',
        'menu.summary': 'Summarize current progress',
        'menu.failure': 'Check the error',
        'menu.next': 'Continue to the next step',
        'menu.status': 'Status info: {state}',
        'menu.hide': 'Hide Naidan',
        'menu.back': 'Back',
        'menu.voiceEnabled': 'Enable voice',
        'menu.voiceEnabledOn': 'Voice is on. Click to disable',
        'menu.voiceEnabledOff': 'Voice is off. Click to enable',
        'menu.volume': 'Voice volume',
        'menu.scale': 'Model size',
        'menu.bubbleScale': 'Bubble size',
        'menu.rolling': 'Rolling mode',
        'menu.rollingOn': 'Rolling mode is on. Click to stop',
        'menu.rollingOff': 'Rolling mode is off. Click to enable',
        'menu.rollDistance': 'Roll distance',
        'menu.rollDistanceValue': '{value} px',
        'menu.displayMode': 'Display position',
        'menu.lineDwell': 'Sentence interval',
        'menu.voiceDwell': 'Voice interval',
  'menu.lineDwellValue': '{value} s',
  'menu.modeWeb': 'Inside DSH only',
  'menu.modeDesktopOnly': 'Inside DSH only',
  'menu.modeBoth': 'Inside and outside DSH',
  'menu.modeNone': 'Inside DSH only',
  'menu.desktopHint': 'Inside DSH only: the main menu always stays available in DSH. Inside and outside DSH: adds the independent desktop helper windows.',
        'menu.desktopStarting': 'Preparing desktop display…',
        'menu.desktopReady': 'Desktop display is ready.',
        'menu.desktopUnavailable': 'Desktop display unavailable: {error}',
        'menu.desktopError': 'Desktop display sync failed: {error}',
        'settings.nav': 'Naidan pet',
        'settings.title': 'Naidan pet · Display position',
        'settings.displayPosition': 'Display position',
  'settings.hint': 'Inside DSH only shows the pet in the DSH window and always keeps the in-DSH main menu available. Inside and outside DSH additionally shows the topmost desktop helper windows. The in-DSH main menu is never hidden. Changes apply immediately.',
        'editor.unavailable': 'The line editor is not ready yet. Refresh the page and try again.',
        'voice.disabled': 'Turn on voice to hear the chirps.',
        'send.sending': 'Sending prompt: {text}',
        'send.sent': 'Prompt sent: {text}',
        'send.noSession': 'No active Session can receive a prompt right now.',
        'send.failed': 'Failed to send: {error}',
      },
    }

    // ------------------------------------------------------------ assets ----

    const ASSET_REV = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    const shared = { refs: 0, promise: null, nodes: [], loadedCore: false }

    function hasStoredRecord(key) {
      try {
        return Boolean(window.localStorage && window.localStorage.getItem(key) !== null)
      } catch (error) {
        return false
      }
    }

    function loadPetCore(forceReload) {
      if (!forceReload && window.NaiwaPetCore) return Promise.resolve(window.NaiwaPetCore)
      return new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = `${BASE}ui/naiwa-core.js?rev=${ASSET_REV}`
        script.async = true
        script.setAttribute('data-naiwa-pet-asset', 'core')
        script.addEventListener('load', () => {
          if (window.NaiwaPetCore) resolve(window.NaiwaPetCore)
          else reject(new Error('naiwa-core.js loaded without NaiwaPetCore'))
        }, { once: true })
        script.addEventListener('error', () => reject(new Error('Failed to load naiwa-core.js')), { once: true })
        document.head.appendChild(script)
        shared.nodes.push(script)
      })
    }

    function loadLineEditor(forceReload) {
      if (!forceReload && window.NaiwaLineEditor) return Promise.resolve(window.NaiwaLineEditor)
      return new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = `${BASE}ui/naiwa-line-editor.js?rev=${ASSET_REV}`
        script.async = true
        script.setAttribute('data-naiwa-pet-asset', 'line-editor')
        script.addEventListener('load', () => {
          if (window.NaiwaLineEditor) resolve(window.NaiwaLineEditor)
          else reject(new Error('naiwa-line-editor.js loaded without NaiwaLineEditor'))
        }, { once: true })
        script.addEventListener('error', () => reject(new Error('Failed to load naiwa-line-editor.js')), { once: true })
        document.head.appendChild(script)
        shared.nodes.push(script)
      })
    }

    function loadStyle(href) {
      return new Promise((resolve, reject) => {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = `${href}?rev=${ASSET_REV}`
        link.setAttribute('data-naiwa-pet-asset', 'style')
        link.addEventListener('load', () => resolve(), { once: true })
        link.addEventListener('error', () => reject(new Error(`Failed to load ${href}`)), { once: true })
        document.head.appendChild(link)
        shared.nodes.push(link)
      })
    }

    function ensureSharedAssets() {
      if (shared.promise) return shared.promise
      // Claim asset ownership for this bundle activation and always fetch the
      // latest naiwa-core.js in browser environments so hot-reloading never
      // runs an older core build that could strip newly-added settings keys.
      window.__naiwaPetAssetOwner = shared
      shared.nodes = []
      const canLoadFromDom = typeof document !== 'undefined' && Boolean(document.head)
      if (!canLoadFromDom && window.NaiwaPetCore) {
        shared.promise = Promise.resolve(window.NaiwaPetCore)
        return shared.promise
      }
      shared.promise = Promise.all([
        loadStyle(`${BASE}ui/naiwa-ui.css`),
        loadPetCore(true),
        loadLineEditor(true),
      ]).then(() => {
        shared.loadedCore = true
        return window.NaiwaPetCore
      })
      shared.promise.catch(() => {})
      return shared.promise
    }

    function acquireSharedAssets() {
      shared.refs += 1
      const promise = ensureSharedAssets()
      let released = false
      return {
        promise,
        release() {
          if (released) return
          released = true
          shared.refs -= 1
          if (shared.refs > 0) return
          for (const node of shared.nodes) {
            try { node.remove() } catch (error) { /* already gone */ }
          }
          shared.nodes = []
          shared.promise = null
          // Only clear globals if a newer plugin reload has not already taken
          // ownership; otherwise an old cleanup during hot-reload would wipe
          // the newly loaded NaiwaPetCore out from under the new activation.
          if (window.__naiwaPetAssetOwner === shared) {
            window.__naiwaPetAssetOwner = null
            if (shared.loadedCore) {
              shared.loadedCore = false
              try { delete window.NaiwaPetCore } catch (error) { window.NaiwaPetCore = undefined }
            }
            try { delete window.NaiwaLineEditor } catch (error) { window.NaiwaLineEditor = undefined }
          }
        },
      }
    }

    // ------------------------------------------------------------- icons ----

    function iconImg(file) {
      return h('img', {
        className: 'naiwa-dock-icon',
        src: `${BASE}ui/icons/${file}`,
        alt: '',
        'aria-hidden': true,
        draggable: false,
      })
    }

    function bubbleGlyph() {
      return h('svg', {
        className: 'naiwa-dock-icon naiwa-dock-glyph',
        viewBox: '0 0 16 16',
        'aria-hidden': true,
        focusable: false,
      }, h('path', {
        d: 'M2 2.5h12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 14 11.5H8.8l-3.3 3v-3H2A1.5 1.5 0 0 1 .5 10V4A1.5 1.5 0 0 1 2 2.5Z',
        fill: 'currentColor',
      }))
    }

    function voiceGlyph() {
      return h('svg', {
        className: 'naiwa-dock-icon naiwa-dock-glyph',
        viewBox: '0 0 16 16',
        'aria-hidden': true,
        focusable: false,
      },
      h('path', { d: 'M2 6h2.4L8 3.4v9.2L4.4 10H2z', fill: 'currentColor' }),
      h('path', { d: 'M10.2 5.4a4 4 0 0 1 0 5.2M12.3 3.5a6.6 6.6 0 0 1 0 9', fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
    }

    function rollGlyph() {
      return h('svg', {
        className: 'naiwa-dock-icon naiwa-dock-glyph',
        viewBox: '0 0 16 16',
        'aria-hidden': true,
        focusable: false,
      },
      h('path', {
        d: 'M13 8a5 5 0 1 1-1.35-3.42',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
      }),
      h('path', {
        d: 'M11.65 2.1v2.6H9.05',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }),
      h('ellipse', { cx: 8, cy: 8.2, rx: 2.3, ry: 1.85, fill: 'currentColor' }))
    }

    function menuGlyph() {
      return h('svg', {
        className: 'naiwa-dock-icon naiwa-dock-glyph',
        viewBox: '0 0 16 16',
        'aria-hidden': true,
        focusable: false,
      }, h('path', {
        d: 'M2.5 4h11M2.5 8h11M2.5 12h11',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
      }))
    }

    function measureOverflow(robotEl) {
      const rect = robotEl.getBoundingClientRect()
      const overflow = { left: 0, top: 0, right: 0, bottom: 0 }
      const bubble = robotEl.querySelector('#robot_balloon')
      if (bubble) {
        const bubbleRect = bubble.getBoundingClientRect()
        if (bubbleRect.width > 0 && bubbleRect.height > 0) {
          overflow.left = Math.max(0, rect.left - bubbleRect.left)
          overflow.top = Math.max(0, rect.top - bubbleRect.top)
          overflow.right = Math.max(0, bubbleRect.right - rect.right)
          overflow.bottom = Math.max(0, bubbleRect.bottom - rect.bottom)
        }
      }
      // The scaled character/Live2D stage is allowed to overflow the small
      // logical shell box visually. Include it when clamping drag so the hair
      // (and the canvas top) never leaves the viewport.
      for (const part of ['.naiwa_body', '#oml-stage']) {
        const child = robotEl.querySelector(part)
        if (!child) continue
        const partRect = child.getBoundingClientRect()
        if (partRect.width <= 0 || partRect.height <= 0) continue
        overflow.left = Math.max(overflow.left, rect.left - partRect.left)
        overflow.top = Math.max(overflow.top, rect.top - partRect.top)
        overflow.right = Math.max(overflow.right, partRect.right - rect.right)
        overflow.bottom = Math.max(overflow.bottom, partRect.bottom - rect.bottom)
      }
      return overflow
    }

    function clampToViewport(x, y, width, height, overflow) {
      // The model may be partially outside the viewport at any screen edge;
      // only its center must stay inside. (The old overflow-based clamp meant
      // a far-away bubble or the Live2D canvas stopped the model early.)
      return window.NaiwaPetCore.clampModelCenter(x, y, width, height, window.innerWidth || 0, window.innerHeight || 0)
    }

    // Integer-only correction for the passive viewport-clamp effects. Using
    // the rounded clamp difference there could ask for a sub-pixel update on
    // every render (state loop / visible twitch at an edge).
    function centerClampDelta(rect, viewportWidth, viewportHeight) {
      var cx = rect.left + rect.width / 2
      var cy = rect.top + rect.height / 2
      var dx = 0
      var dy = 0
      if (cx < 0) dx = Math.ceil(-cx)
      else if (cx > viewportWidth) dx = -Math.ceil(cx - viewportWidth)
      if (cy < 0) dy = Math.ceil(-cy)
      else if (cy > viewportHeight) dy = -Math.ceil(cy - viewportHeight)
      return { dx: dx, dy: dy }
    }

    return {
      inject: ['slots', 'sessions', 'theme', 'locale'],
      apply(ctx) {
        function PetInner(props) {
          const core = window.NaiwaPetCore
          const t = ctx.locale.bind(LOCALE_NS)
          const statusMap = props.statusMap || EMPTY_STATUS_MAP

          // Locale: rerender t() consumers and shell labels on language switches.
          const [localeSnapshot, setLocaleSnapshot] = useState(() => ctx.locale.getLocale())
          useEffect(() => ctx.locale.subscribe(() => setLocaleSnapshot(ctx.locale.getLocale())), [])
          const activeLocale = localeSnapshot && localeSnapshot.active ? localeSnapshot.active : 'en'
          const localeRef = useRef(activeLocale)
          localeRef.current = activeLocale

          // Host theme (light/dark resolution belongs to the theme service).
          const [themeSnapshot, setThemeSnapshot] = useState(() => ctx.theme.getTheme())
          useEffect(() => ctx.on('theme/change', (snapshot) => {
            setThemeSnapshot(snapshot || ctx.theme.getTheme())
          }), [])
          const hostScheme = themeSnapshot && themeSnapshot.active && themeSnapshot.active.colorScheme === 'dark'
            ? 'dark'
            : 'light'

          // Persistent pet settings. When localStorage is empty (e.g. a fresh
          // webview port/origin after plugin reload or DSH restart), restore
          // from Host's disk-backed `$DSH_HOME/naiwa-pet-state.json` before
          // sending the first desktop-sync snapshot so defaults never clobber it.
          const hadLocalSettingsRef = useRef(null)
          if (hadLocalSettingsRef.current === null) hadLocalSettingsRef.current = hasStoredRecord(STORAGE_KEY)
          const [hydratingPersisted, setHydratingPersisted] = useState(() => !hadLocalSettingsRef.current)
          const [settings, setSettings] = useState(() => core.loadSettings(STORAGE_KEY))
          const updateSettings = useCallback((patch) => {
            setSettings((previous) => {
              const next = core.normalizeSettings(Object.assign({}, previous, patch))
              core.saveSettings(STORAGE_KEY, next)
              return next
            })
          }, [])
          // The optional DSH settings section edits the same localStorage
          // record. These window events keep its display-position buttons and
          // this live PetInner state in sync without duplicating state.
          useEffect(() => {
            if (typeof window.addEventListener !== 'function') return undefined
            const onDisplayModeRequest = (event) => {
              const requested = event && event.detail ? event.detail.displayMode : undefined
              if (typeof requested !== 'string') return
              updateSettings({ displayMode: requested })
            }
            window.addEventListener(DISPLAY_MODE_REQUEST_EVENT, onDisplayModeRequest)
            return () => window.removeEventListener(DISPLAY_MODE_REQUEST_EVENT, onDisplayModeRequest)
          }, [updateSettings])
          useEffect(() => {
            if (typeof window.dispatchEvent !== 'function' || typeof window.CustomEvent !== 'function') return
            window.dispatchEvent(new window.CustomEvent(DISPLAY_MODE_CHANGED_EVENT, {
              detail: { displayMode: settings.displayMode },
            }))
          }, [settings.displayMode])
          const [lineBook, setLineBook] = useState(() => core.loadLineBook(LINEBOOK_KEY))
          const lineBookRef = useRef(lineBook)
          lineBookRef.current = lineBook
          const updateLineBook = useCallback((next) => {
            const normalized = core.normalizeLineBook(next)
            core.saveLineBook(LINEBOOK_KEY, normalized)
            lineBookRef.current = normalized
            setLineBook(normalized)
            return normalized
          }, [])
          useEffect(() => {
            if (!hydratingPersisted) return undefined
            if (typeof fetch !== 'function') {
              setHydratingPersisted(false)
              return undefined
            }
            let alive = true
            fetch('/naiwa-pet/persisted-state', { cache: 'no-store', credentials: 'same-origin' })
              .then((response) => (response.ok ? response.json() : null))
              .then((data) => {
                if (!alive) return
                if (data && data.persisted === true) {
                  if (data.settings && typeof data.settings === 'object') {
                    updateSettings(data.settings)
                  }
                  if (data.lineBook && typeof data.lineBook === 'object' && !hasStoredRecord(LINEBOOK_KEY)) {
                    updateLineBook(data.lineBook)
                  }
                }
              })
              .catch(() => {})
              .finally(() => { if (alive) setHydratingPersisted(false) })
            return () => { alive = false }
          }, [hydratingPersisted, updateSettings, updateLineBook])
          const lineSelectorRef = useRef(null)
          if (!lineSelectorRef.current) lineSelectorRef.current = core.createLineSelector()
          const nextIdleLine = useCallback(
            () => lineSelectorRef.current.idle(lineBookRef.current),
            [],
          )
          const nextPhaseLine = useCallback(
            (targetPhase, targetProjection, previousLine) => (
              lineSelectorRef.current.phase(targetPhase, targetProjection, lineBookRef.current, previousLine)
            ),
            [],
          )
          const [pageHidden, setPageHidden] = useState(
            () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
          )
          const [windowFocused, setWindowFocused] = useState(
            () => typeof document === 'undefined' || typeof document.hasFocus !== 'function' || document.hasFocus(),
          )
          // Keep the last known-good DSH content rect. On Windows a minimized
          // BrowserWindow reports screenX/screenY=-32000 physical, which the
          // old snapshot forwarded to the helper and parked it off-screen.
          const lastWindowRectRef = useRef(null)
          useEffect(() => {
            const onVisibility = () => {
              setPageHidden(document.visibilityState === 'hidden')
              if (typeof document.hasFocus === 'function') setWindowFocused(document.hasFocus())
            }
            const onFocus = () => setWindowFocused(true)
            const onBlur = () => setWindowFocused(false)
            document.addEventListener('visibilitychange', onVisibility)
            window.addEventListener('focus', onFocus)
            window.addEventListener('blur', onBlur)
            return () => {
              document.removeEventListener('visibilitychange', onVisibility)
              window.removeEventListener('focus', onFocus)
              window.removeEventListener('blur', onBlur)
            }
          }, [])
          const [viewportTick, bumpViewport] = useState(0)
          useEffect(() => {
            const onResize = () => bumpViewport((value) => value + 1)
            window.addEventListener('resize', onResize)
            return () => window.removeEventListener('resize', onResize)
          }, [])
          const [desktopStatus, setDesktopStatus] = useState({ desired: 'web', running: false, ready: false, available: true, error: null })
          const lastDesktopSyncRef = useRef('')
          const shell = core.shellById(settings.shell) || core.SHELLS[0]
          const effectiveTheme = core.resolveTheme(shell, hostScheme)

          // Main-view Session and its host-computed `naiwaPet` projection.
          const [sessions, setSessions] = useState(() => ctx.sessions.list.getSnapshot())
          useEffect(() => ctx.sessions.list.subscribe(() => setSessions(ctx.sessions.list.getSnapshot())), [])
          const mainId = useMemo(() => {
            if (!sessions || !sessions.byId) return undefined
            const byId = sessions.byId
            const ids = Array.isArray(sessions.ids) ? sessions.ids : Object.keys(byId)
            for (const id of ids) {
              const row = byId[id]
              if (row && row.retainedBy && (row.retainedBy.mainView || 0) > 0) return id
            }
            return undefined
          }, [sessions])
          const binding = mainId ? ctx.sessions.binding(mainId) : undefined
          const [projection, setProjection] = useState(undefined)
          useEffect(() => {
            if (!binding) {
              setProjection(undefined)
              return undefined
            }
            let face
            try {
              face = binding.session.projections.faceOf(PROJECTION_KEY)
            } catch (error) {
              setProjection(undefined)
              return undefined
            }
            if (!face || typeof face.subscribe !== 'function') {
              setProjection(undefined)
              return undefined
            }
            setProjection(face.getSnapshot())
            return face.subscribe(() => setProjection(face.getSnapshot()))
          }, [binding])

          const status = mainId ? statusMap.get(mainId) : undefined

          // Terminal states fade back to idle after a short hold.
          const [terminalExpired, setTerminalExpired] = useState(false)
          useEffect(() => {
            setTerminalExpired(false)
            if (!projection || (projection.phase !== 'success' && projection.phase !== 'error')) return undefined
            const remaining = core.SUCCESS_HOLD_MS - (Date.now() - (Number(projection.updatedAt) || 0))
            if (remaining <= 0) {
              setTerminalExpired(true)
              return undefined
            }
            const timer = setTimeout(() => setTerminalExpired(true), remaining)
            return () => clearTimeout(timer)
          }, [projection && projection.phase, projection && projection.updatedAt])

          let rawPhase = projection && projection.phase ? projection.phase : undefined
          if ((rawPhase === 'success' || rawPhase === 'error') && terminalExpired) rawPhase = 'idle'
          const pendingInteraction = Boolean(status && status.pendingInteraction)
          const askingTool = Boolean(
            projection
            && Array.isArray(projection.tools)
            && projection.tools.some((tool) => tool.name === 'ask_user_question'),
          )
          if (pendingInteraction || (rawPhase === 'working' && askingTool)) rawPhase = 'waiting'
          if (!rawPhase) {
            if (status && status.running) rawPhase = 'thinking'
            else if (status && status.completionUnread) rawPhase = status.completionFailed ? 'error' : 'success'
            else rawPhase = 'idle'
          } else if (status && status.running && (rawPhase === 'idle' || rawPhase === 'success' || rawPhase === 'error')) {
            rawPhase = 'thinking'
          }
          if (!mainId) rawPhase = 'idle'

          // A Session that is known not to be running (for example a log that
          // ended after turn/start because the process died) can leave the
          // durable projection at thinking/working forever. Give a short
          // grace period for the matching event burst, then show idle again.
          // Waiters with a real pending interaction are left alone.
          const staleCandidate = Boolean(
            status
            && status.running === false
            && (rawPhase === 'thinking'
              || rawPhase === 'working'
              || (rawPhase === 'waiting' && !pendingInteraction)),
          )
          const rawPhaseKey = core.phaseKeyFor(rawPhase, projection)
          const [staleIdle, setStaleIdle] = useState(false)
          useEffect(() => {
            setStaleIdle(false)
            if (!staleCandidate) return undefined
            const timer = setTimeout(() => setStaleIdle(true), 2500)
            return () => clearTimeout(timer)
          }, [status && status.running, rawPhase, rawPhaseKey])
          const phase = staleIdle && staleCandidate ? 'idle' : rawPhase
          const phaseKey = core.phaseKeyFor(phase, projection)
          const projectionRef = useRef(projection)
          projectionRef.current = projection

          // Dialogue line and idle sleeping.
          const [line, setLine] = useState(() => nextIdleLine())
          const [sleeping, setSleeping] = useState(false)
          const [lineTimerNonce, setLineTimerNonce] = useState(0)
          const [voiceTimerNonce, setVoiceTimerNonce] = useState(0)
          // Absolute deadlines survive ownership hand-offs between the page
          // timers and the desktop helper timers. Null means "schedule a fresh
          // full interval on the next eligible tick" (new idle state, manual
          // reset, or the corresponding interval/voice setting changed).
          // The same power edge invalidates both deadlines, even if React
          // batches sleep and resume into one render.
          const [power, setPower] = useState({ paused: false, changedAt: 0 })
          const powerRef = useRef(power)
          powerRef.current = power
          const lineDueAtRef = useRef(null)
          const voiceDueAtRef = useRef(null)
          const lastLineDwellRef = useRef(settings.lineDwellSeconds)
          const lastVoiceDwellRef = useRef(settings.voiceDwellSeconds)
          const helperOwnsIdle = core.isDesktopDisplay(settings.displayMode) && desktopStatus.running
          const sleepingRef = useRef(sleeping)
          sleepingRef.current = sleeping
          const idleSinceRef = useRef(Date.now())
          const wake = useCallback(() => {
            idleSinceRef.current = Date.now()
            setSleeping(false)
          }, [])

          useEffect(() => {
            if (power.paused) return undefined
            if (phase !== 'idle' || settings.hidden) {
              idleSinceRef.current = Date.now()
              setSleeping(false)
              return undefined
            }
            idleSinceRef.current = Date.now()
            const timer = setInterval(() => {
              if (powerRef.current === power && Date.now() - idleSinceRef.current >= core.SLEEP_AFTER_MS) setSleeping(true)
            }, 15000)
            return () => clearInterval(timer)
          }, [phase, settings.hidden, power])

          // Explicitly unmuting a sleeping pet should resume its voice timer.
          // Observe the transition here for both the page and desktop controls.
          const audible = settings.voice && settings.volume > 0
          const wasAudible = useRef(audible)
          useEffect(() => {
            if (audible && !wasAudible.current && !settings.hidden) wake()
            wasAudible.current = audible
          }, [audible, settings.hidden, wake])

          const previousSleepingRef = useRef(sleeping)
          useEffect(() => {
            if (previousSleepingRef.current === sleeping) return
            previousSleepingRef.current = sleeping
            if (sleeping) setLine((previous) => lineSelectorRef.current.sleep(lineBookRef.current, previous))
            else if (phase === 'idle') setLine(() => nextIdleLine())
          }, [sleeping, phase, nextIdleLine])

          const previousPhaseRef = useRef(phase)
          useEffect(() => {
            const previous = previousPhaseRef.current
            previousPhaseRef.current = phase
            if (phase === 'idle') {
              if (previous !== 'idle' && !sleepingRef.current) setLine(() => nextIdleLine())
              return
            }
            setLine((previousLine) => nextPhaseLine(phase, projection, previousLine))
          }, [phase, phaseKey, nextIdleLine, nextPhaseLine])

          // Menu / panel state.
          const [menuOpen, setMenuOpen] = useState(false)
          const [panelOpen, setPanelOpen] = useState(false)
          const [greetingEditing, setGreetingEditing] = useState(false)
          const [greetingDraft, setGreetingDraft] = useState('')
          const lastMenuDragEndRef = useRef(0)
          const previousDisplayModeRef = useRef(settings.displayMode)
          useEffect(() => { if (!menuOpen) setGreetingEditing(false) }, [menuOpen])
          useEffect(() => {
            const previous = previousDisplayModeRef.current
            previousDisplayModeRef.current = settings.displayMode
            // Switching back to inside-DSH-only must not leave the shared
            // floating menu/panel open. The helper window closes itself when
            // it made the switch; this handles the DSH settings section and
            // any other source relaying the new mode to the Client.
            if (previous !== 'web' && settings.displayMode === 'web') {
              setMenuOpen(false)
              setPanelOpen(false)
              setGreetingEditing(false)
            }
          }, [settings.displayMode])
          const lineEditorRef = useRef(null)
          useEffect(() => () => {
            if (lineEditorRef.current) {
              try { lineEditorRef.current.close() } catch (error) { /* ignore */ }
              lineEditorRef.current = null
            }
          }, [])
          const [live2dStatus, setLive2dStatus] = useState('static')
          const live2dControllerRef = useRef(null)
          const voicePlayer = useMemo(() => core.createVoicePlayer(BASE, settings.volume), [])
          useEffect(() => () => voicePlayer.stop(), [voicePlayer])
          // In inside-DSH-only (`web`) mode, switching to any non-DSH window
          // or hiding/minimizing DSH must silence automatic and state-cue audio.
          const webOnlyVoiceSuppressed = power.paused || (!core.isDesktopDisplay(settings.displayMode) && (pageHidden || !windowFocused))
          const webOnlyVoiceSuppressedRef = useRef(webOnlyVoiceSuppressed)
          webOnlyVoiceSuppressedRef.current = webOnlyVoiceSuppressed
          useEffect(() => {
            if (webOnlyVoiceSuppressed || helperOwnsIdle) voicePlayer.stop()
          }, [webOnlyVoiceSuppressed, helperOwnsIdle, voicePlayer])
          // Keep phase history current while the model window owns audio.
          useEffect(() => {
            const oldResult = (phase === 'success' || phase === 'error') && projection
              && Date.now() - Number(projection.updatedAt || 0) >= core.SUCCESS_HOLD_MS
            voicePlayer.sync(settings, phase, sleeping, mainId, !helperOwnsIdle && !oldResult && !webOnlyVoiceSuppressed)
          }, [voicePlayer, settings.voice, settings.volume, settings.hidden, phase, sleeping, mainId, webOnlyVoiceSuppressed, helperOwnsIdle])

          // When the user turned the bubble off, direct feedback from a menu
          // action (send result, disabled voice, fallback notice, head pat)
          // would otherwise be invisible. Pulse the bubble briefly for those
          // direct responses; normal state changes still respect the switch.
          const [bubblePulse, setBubblePulse] = useState(false)
          const bubblePulseTimer = useRef(null)
          const pulseBubble = useCallback(() => {
            setBubblePulse(true)
            if (bubblePulseTimer.current) clearTimeout(bubblePulseTimer.current)
            bubblePulseTimer.current = setTimeout(() => {
              bubblePulseTimer.current = null
              setBubblePulse(false)
            }, 4500)
          }, [])
          useEffect(() => () => {
            if (bubblePulseTimer.current) clearTimeout(bubblePulseTimer.current)
          }, [])

          const toggleMenu = useCallback(() => {
            wake()
            setMenuOpen((open) => !open)
            setPanelOpen(false)
          }, [wake])
          const resetTimers = useCallback(() => {
            lineDueAtRef.current = null
            voiceDueAtRef.current = null
            setLineTimerNonce((nonce) => nonce + 1)
            setVoiceTimerNonce((nonce) => nonce + 1)
          }, [])
          const showNextLine = useCallback((playVoice = true) => {
            wake()
            resetTimers()
            setLine((previousLine) => phase === 'idle'
              ? nextIdleLine()
              : nextPhaseLine(phase, projection, previousLine))
            if (settings.voice && playVoice) voicePlayer.play('tap')
            // The enlarged Live2D canvas is pointer-transparent, so OML2D's
            // own canvas hit events no longer fire. Keep the familiar little
            // reaction by playing the Tap group from the click path directly.
            if (live2dStatus === 'ready' && live2dControllerRef.current) {
              live2dControllerRef.current.playGroup('Tap')
            }
          }, [nextIdleLine, nextPhaseLine, phase, projection, resetTimers, settings.voice, voicePlayer, wake, live2dStatus])
          // Helper-driven sentence rotation: change only the sentence, never
          // the independent voice timer and never auto-play audio.
          const advanceLineAutomatically = useCallback(() => {
            setLine((previousLine) => phase === 'idle'
              ? nextIdleLine()
              : nextPhaseLine(phase, projection, previousLine))
            // While the helper owns the timer it still reports every automatic
            // line change through this command. Keep the Client-side hand-off
            // deadline in sync without touching the independent voice timer.
            if (phase === 'idle' && !sleepingRef.current) {
              lineDueAtRef.current = Date.now() + core.idleDelay(settings.lineDwellSeconds)
            }
          }, [nextIdleLine, nextPhaseLine, phase, projection, settings.lineDwellSeconds])
          const togglePanel = useCallback(() => {
            if (settings.hidden) {
              // The skin button doubles as a summon affordance while hidden:
              // summon the pet and open the panel in one step instead of
              // showing an expanded state with nothing on screen.
              updateSettings({ hidden: false })
              setMenuOpen(false)
              setPanelOpen(true)
              wake()
              return
            }
            setPanelOpen((open) => !open)
            setMenuOpen(false)
            wake()
          }, [settings.hidden, updateSettings, wake])
          const openSkinPanel = useCallback(() => {
            setMenuOpen(false)
            setPanelOpen(true)
            wake()
          }, [wake])
          const openLineEditor = useCallback(() => {
            setPanelOpen(false)
            wake()
            const editor = window.NaiwaLineEditor
            if (!editor || typeof editor.open !== 'function') {
              setLine(t('editor.unavailable'))
              pulseBubble()
              return
            }
            if (lineEditorRef.current) {
              try { lineEditorRef.current.close() } catch (error) { /* ignore */ }
              lineEditorRef.current = null
            }
            lineEditorRef.current = editor.open({
              book: lineBookRef.current,
              locale: localeRef.current,
              settings: {
                statusNote: settings.statusNote,
                statusNoteColor: settings.statusNoteColor,
              },
              hostTheme: effectiveTheme,
              onSettingsChange: (patch) => updateSettings(patch),
              onChange: (nextBook) => { updateLineBook(nextBook) },
              onClose: () => { lineEditorRef.current = null },
            })
          }, [effectiveTheme, pulseBubble, settings.statusNote, settings.statusNoteColor, t, updateLineBook, updateSettings, wake])

          useEffect(() => {
            const onKeyDown = (event) => {
              if (event.key !== 'Escape') return
              if (panelOpen) {
                setPanelOpen(false)
                return
              }
              if (menuOpen) setMenuOpen(false)
            }
            window.addEventListener('keydown', onKeyDown)
            return () => window.removeEventListener('keydown', onKeyDown)
          }, [panelOpen, menuOpen])

          const hidePet = useCallback(() => {
            updateSettings({ hidden: true })
            setMenuOpen(false)
            setPanelOpen(false)
            voicePlayer.stop()
            if (bubblePulseTimer.current) {
              clearTimeout(bubblePulseTimer.current)
              bubblePulseTimer.current = null
            }
            setBubblePulse(false)
          }, [updateSettings, voicePlayer])
          const showPet = useCallback(() => {
            updateSettings({ hidden: false })
            wake()
          }, [updateSettings, wake])

          useEffect(() => {
            // Menus, the skin panel, inline greeting editing and the statement
            // editor are non-blocking surfaces: opening one must not pause or
            // restart idle rotation. Only real visual/state gates apply.
            if (power.paused || webOnlyVoiceSuppressed) {
              lineDueAtRef.current = null
              return undefined
            }
            const dwellChanged = lastLineDwellRef.current !== settings.lineDwellSeconds
            lastLineDwellRef.current = settings.lineDwellSeconds
            if (dwellChanged) lineDueAtRef.current = null
            if (!core.phaseAllowsAutoRotation(phase) || sleeping || settings.hidden) {
              lineDueAtRef.current = null
              return undefined
            }
            // When the desktop helper is running it owns idle rotation on the
            // displayed layer(s), following dsh-pet's "desktop first" voice
            // surface rule. The hidden Client renderer can be throttled. Its
            // deadline is still mirrored here (including auto actions relayed
            // to it) so switching back to the page resumes the remaining time.
            if (helperOwnsIdle) {
              if (!Number.isFinite(lineDueAtRef.current)) {
                lineDueAtRef.current = Date.now() + core.idleDelay(settings.lineDwellSeconds)
              }
              return undefined
            }
            if (!Number.isFinite(lineDueAtRef.current)) {
              lineDueAtRef.current = Date.now() + core.idleDelay(settings.lineDwellSeconds)
            }
            let timer = null
            const schedule = () => {
              const remaining = Math.max(0, lineDueAtRef.current - Date.now())
              timer = setTimeout(() => {
                timer = null
                if (powerRef.current !== power) return
                lineDueAtRef.current = Date.now() + core.idleDelay(settings.lineDwellSeconds)
                setLine((previousLine) => phase === 'idle'
                  ? nextIdleLine()
                  : nextPhaseLine(phase, projectionRef.current, previousLine))
                schedule()
              }, remaining)
            }
            schedule()
            return () => { if (timer !== null) clearTimeout(timer) }
          }, [power, webOnlyVoiceSuppressed, phase, sleeping, settings.hidden, settings.lineDwellSeconds, nextIdleLine, nextPhaseLine, settings.displayMode, desktopStatus.running, lineTimerNonce])

          // Independent voice interval. It pauses in the same states as the
          // sentence timer (and never for menu/panel/dialog visibility);
          // clicking the model/voice hotspot bumps both nonces (resetTimers),
          // so both intervals restart from that click.
          useEffect(() => {
            if (power.paused || webOnlyVoiceSuppressed) {
              voiceDueAtRef.current = null
              return undefined
            }
            const dwellChanged = lastVoiceDwellRef.current !== settings.voiceDwellSeconds
            lastVoiceDwellRef.current = settings.voiceDwellSeconds
            if (dwellChanged) voiceDueAtRef.current = null
            if (!core.phaseAllowsAutoRotation(phase) || sleeping || settings.hidden || !settings.voice) {
              voiceDueAtRef.current = null
              return undefined
            }
            if (helperOwnsIdle) {
              if (!Number.isFinite(voiceDueAtRef.current)) {
                voiceDueAtRef.current = Date.now() + core.voiceDelay(settings.voiceDwellSeconds)
              }
              return undefined
            }
            if (!Number.isFinite(voiceDueAtRef.current)) {
              voiceDueAtRef.current = Date.now() + core.voiceDelay(settings.voiceDwellSeconds)
            }
            let timer = null
            const schedule = () => {
              const remaining = Math.max(0, voiceDueAtRef.current - Date.now())
              timer = setTimeout(() => {
                timer = null
                if (powerRef.current !== power) return
                voiceDueAtRef.current = Date.now() + core.voiceDelay(settings.voiceDwellSeconds)
                if (!webOnlyVoiceSuppressedRef.current) voicePlayer.play(phase, true)
                schedule()
              }, remaining)
            }
            schedule()
            return () => { if (timer !== null) clearTimeout(timer) }
          }, [power, webOnlyVoiceSuppressed, phase, sleeping, settings.hidden, settings.voice, settings.voiceDwellSeconds, voicePlayer, settings.displayMode, desktopStatus.running, voiceTimerNonce])

          // Dock toggles.
          const toggleBubble = () => {
            const next = !settings.balloon
            updateSettings({ balloon: next })
            if (!next) {
              setMenuOpen(false)
              if (bubblePulseTimer.current) {
                clearTimeout(bubblePulseTimer.current)
                bubblePulseTimer.current = null
              }
              setBubblePulse(false)
            }
          }
          const toggleVoice = () => {
            const next = !settings.voice
            updateSettings({ voice: next })
            if (!next) voicePlayer.stop()
            // The shared sync effect plays one greeting on enable, including
            // when the switch lives in the native menu.
          }
          const toggleRolling = () => {
            const next = !settings.rolling
            if (next) wake()
            updateSettings({ rolling: next })
          }

          const handleVoiceHotspot = useCallback((event) => {
            event.stopPropagation()
            wake()
            resetTimers()
            if (!settings.voice) {
              setLine(t('voice.disabled'))
              pulseBubble()
              return
            }
            voicePlayer.play()
            if (phase === 'idle') setLine(() => nextIdleLine())
          }, [settings.voice, phase, pulseBubble, resetTimers, t, voicePlayer, wake, nextIdleLine])

          const handleMomo = useCallback((playVoice = true) => {
            wake()
            setMenuOpen(false)
            setLine(() => nextIdleLine())
            resetTimers()
            pulseBubble()
            if (settings.voice && playVoice) voicePlayer.play('pat')
            const controller = live2dControllerRef.current
            if (live2dStatus === 'ready' && controller) controller.playGroup('Tap')
          }, [live2dStatus, pulseBubble, resetTimers, settings.voice, voicePlayer, wake, nextIdleLine])

          const selectShell = useCallback((id) => {
            updateSettings({ shell: id })
            wake()
          }, [updateSettings, wake])

          // Send a preset prompt into the current main-view Session through the
          // Session object's public prompt API (the same path as the composer).
          const sendPreset = useCallback(async (text) => {
            setMenuOpen(false)
            const id = mainId
            const target = id ? ctx.sessions.binding(id) : undefined
            if (!target) {
              setLine(t('send.noSession'))
              pulseBubble()
              return
            }
            setLine(t('send.sending', { text }))
            pulseBubble()
            let submission = null
            try {
              submission = target.session.beginSubmission({ mode: 'queue', text, attachments: [] })
            } catch (error) {
              submission = null
            }
            try {
              const result = await target.session.prompt(
                [{ type: 'text', text }],
                'queue',
                undefined,
                submission ? submission.requestId : undefined,
              )
              if (result && result.ok) {
                setLine(t('send.sent', { text }))
                pulseBubble()
              } else {
                if (submission) submission.abandon()
                const reason = result && result.error && result.error.message ? result.error.message : 'Unknown error'
                setLine(t('send.failed', { error: reason }))
                pulseBubble()
              }
            } catch (error) {
              if (submission) submission.abandon()
              setLine(t('send.failed', { error: error && error.message ? error.message : String(error) }))
              pulseBubble()
            }
          }, [mainId, pulseBubble, t])

          // ------------------------------------------------------- drag ----

          const [pos, setPos] = useState(() => settings.position)
          const posRef = useRef(pos)
          posRef.current = pos
          const anchorKey = settings.position
            ? `${settings.position.right},${settings.position.bottom}`
            : ''
          const robotRef = useRef(null)
          const bodyRef = useRef(null)
          const bubbleRef = useRef(null)
          const menuRef = useRef(null)
          const dockRef = useRef(null)
          const dragCleanupRef = useRef(null)
          const bubbleDragCleanupRef = useRef(null)
          const dockDragCleanupRef = useRef(null)
          const [overlayDrag, setOverlayDrag] = useState(null)
          const [dockDrag, setDockDrag] = useState(null)
          useEffect(() => () => {
            if (dragCleanupRef.current) dragCleanupRef.current()
            if (bubbleDragCleanupRef.current) bubbleDragCleanupRef.current()
            if (dockDragCleanupRef.current) dockDragCleanupRef.current()
          }, [])

          useEffect(() => {
            // Wheel/anchor changes can also arrive from the tray helper via
            // desktop commands. Keep the transient drag state in sync without
            // clamping or rewriting saved positions on window resize.
            if (!settings.position) {
              if (posRef.current) { posRef.current = null; setPos(null) }
              return
            }
            if (posRef.current
              && posRef.current.right === settings.position.right
              && posRef.current.bottom === settings.position.bottom) return
            const next = { right: settings.position.right, bottom: settings.position.bottom }
            posRef.current = next
            setPos(next)
          }, [anchorKey])

          const startDrag = useCallback((event) => {
            const target = event.target
            if (target && typeof target.closest === 'function'
              && target.closest('button, a, input, select, textarea, label, [data-no-drag], #robot_balloon, #naiwa-menu-bubble')) return
            if (event.pointerType === 'mouse' && event.button !== 0) return
            const robot = robotRef.current
            if (!robot) return
            wake()
            if (dragCleanupRef.current) dragCleanupRef.current()
            try { event.currentTarget.setPointerCapture(event.pointerId) } catch (error) { /* synthetic pointer */ }
            const rect = robot.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const overflow = measureOverflow(robot)
            const rollController = live2dControllerRef.current
            if (rollController && typeof rollController.setRollPaused === 'function') rollController.setRollPaused(true)
            const pointerId = event.pointerId
            const drag = {
              // Use screen coordinates: clientX changes when the window is
              // moved/resized and caused feedback oscillation in the helper.
              // Screen coordinates match dsh-pet's pointer handling.
              startX: event.screenX,
              startY: event.screenY,
              originX: rect.left,
              originY: rect.top,
              width: rect.width,
              height: rect.height,
              moved: false,
            }
            const onMove = (moveEvent) => {
              if (moveEvent.pointerId !== pointerId) return
              const dx = moveEvent.screenX - drag.startX
              const dy = moveEvent.screenY - drag.startY
              if (!drag.moved && dx === 0 && dy === 0) return
              drag.moved = true
              const next = clampToViewport(drag.originX + dx, drag.originY + dy, drag.width, drag.height, overflow)
              // Save as bottom-right margins. Fixed margins survive DSH's
              // startup resize, maximize/fullscreen and restore unchanged.
              const anchor = {
                right: Math.round(window.innerWidth - next.x - drag.width),
                bottom: Math.round(window.innerHeight - next.y - drag.height),
              }
              posRef.current = anchor
              setPos(anchor)
            }
            const cleanup = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', onEnd)
              window.removeEventListener('pointercancel', onEnd)
              window.removeEventListener('blur', onBlur)
              if (rollController && typeof rollController.setRollPaused === 'function') rollController.setRollPaused(false)
              if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null
            }
            const onEnd = (endEvent) => {
              if (endEvent && endEvent.pointerId !== undefined && endEvent.pointerId !== pointerId) return
              cleanup()
              if (endEvent && endEvent.type === 'pointercancel') return
              if (drag.moved) {
                if (posRef.current) {
                  const rollOffset = rollController && typeof rollController.getRollOffset === 'function'
                    ? rollController.getRollOffset()
                    : 0
                  if (Math.abs(rollOffset) >= 0.5) {
                    const adjusted = {
                      right: Math.round(posRef.current.right - rollOffset),
                      bottom: posRef.current.bottom,
                    }
                    posRef.current = adjusted
                    setPos(adjusted)
                    if (rollController && typeof rollController.resetRollOffset === 'function') rollController.resetRollOffset()
                  }
                  updateSettings({ position: posRef.current })
                }
              } else {
                showNextLine()
              }
            }
            const onBlur = () => cleanup()
            dragCleanupRef.current = cleanup
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', onEnd)
            window.addEventListener('pointercancel', onEnd)
            window.addEventListener('blur', onBlur)
          }, [showNextLine, updateSettings, wake])

          const startBubbleDrag = useCallback((event) => {
            const target = event.target
            if (target && typeof target.closest === 'function'
              && target.closest('button, a, input, select, textarea, label, [data-no-drag]')) return
            if (event.pointerType === 'mouse' && event.button !== 0) return
            const isMenu = event.currentTarget === menuRef.current
            const bubble = isMenu ? menuRef.current : bubbleRef.current
            if (!bubble) return
            event.preventDefault()
            event.stopPropagation()
            wake()
            if (bubbleDragCleanupRef.current) bubbleDragCleanupRef.current()
            try { event.currentTarget.setPointerCapture(event.pointerId) } catch (error) { /* synthetic pointer */ }
            const kind = isMenu ? 'menu' : 'bubble'
            const stored = kind === 'menu' ? settings.menuOffset : settings.bubbleOffset
            const rect = bubble.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const pointerId = event.pointerId
            const drag = {
              startX: event.screenX,
              startY: event.screenY,
              baseX: rect.left - stored.x,
              baseY: rect.top - stored.y,
              width: rect.width,
              height: rect.height,
              offset: stored,
              moved: false,
              downTarget: event.target,
            }
            const onMove = (moveEvent) => {
              if (moveEvent.pointerId !== pointerId) return
              const dx = moveEvent.screenX - drag.startX
              const dy = moveEvent.screenY - drag.startY
              if (!drag.moved && dx === 0 && dy === 0) return
              drag.moved = true
              const next = core.clampModelCenter(drag.baseX + stored.x + dx, drag.baseY + stored.y + dy, drag.width, drag.height, window.innerWidth || 0, window.innerHeight || 0)
              const left = next.x
              const top = next.y
              drag.offset = { x: Math.round(left - drag.baseX), y: Math.round(top - drag.baseY) }
              setOverlayDrag({ kind, offset: drag.offset })
            }
            const cleanup = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', onEnd)
              window.removeEventListener('pointercancel', onEnd)
              window.removeEventListener('blur', onBlur)
              if (bubbleDragCleanupRef.current === cleanup) bubbleDragCleanupRef.current = null
            }
            const onEnd = (endEvent) => {
              if (endEvent && endEvent.pointerId !== undefined && endEvent.pointerId !== pointerId) return
              cleanup()
              setOverlayDrag(null)
              if (drag.moved) {
                if (kind === 'menu') {
                  lastMenuDragEndRef.current = Date.now()
                  updateSettings({ menuOffset: drag.offset })
                }
                else updateSettings({ bubbleOffset: drag.offset })
              } else if (kind === 'menu' && drag.downTarget && typeof drag.downTarget.closest === 'function') {
                const greetingHit = drag.downTarget.closest('.naiwa-menu-intro')
                if (greetingHit && !drag.downTarget.closest('.naiwa-menu-intro-editor')) {
                  setGreetingDraft(settings.menuGreeting)
                  setGreetingEditing(true)
                }
              }
            }
            const onBlur = () => {
              cleanup()
              setOverlayDrag(null)
            }
            bubbleDragCleanupRef.current = cleanup
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', onEnd)
            window.addEventListener('pointercancel', onEnd)
            window.addEventListener('blur', onBlur)
          }, [settings.bubbleOffset, settings.menuOffset, settings.menuGreeting, updateSettings, wake])

          const startDockDrag = useCallback((event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return
            const dockEl = dockRef.current
            if (!dockEl) return
            const dockTarget = event.target
            if (dockTarget && typeof dockTarget.closest === 'function'
              && dockTarget.closest('button, a, input, select, textarea, label, [data-no-drag]')) return
            event.preventDefault()
            event.stopPropagation()
            if (dockDragCleanupRef.current) dockDragCleanupRef.current()
            try { event.currentTarget.setPointerCapture(event.pointerId) } catch (error) { /* synthetic pointer */ }
            const rect = dockEl.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const pointerId = event.pointerId
            const startOffset = settings.dockOffset || { x: 0, y: 0 }
            const drag = {
              startX: event.screenX,
              startY: event.screenY,
              offset: startOffset,
              moved: false,
            }
            const onMove = (moveEvent) => {
              if (moveEvent.pointerId !== pointerId) return
              const dx = moveEvent.screenX - drag.startX
              const dy = moveEvent.screenY - drag.startY
              if (!drag.moved && dx === 0 && dy === 0) return
              drag.moved = true
              const next = core.clampModelCenter(rect.left + dx, rect.top + dy, rect.width, rect.height, window.innerWidth || 0, window.innerHeight || 0)
              const screenInfo = window.screen || {}
              if (typeof screenInfo.availHeight === 'number' && screenInfo.availHeight > 0) {
                const screenBottom = (typeof screenInfo.availTop === 'number' ? screenInfo.availTop : 0) + screenInfo.availHeight
                const dockBottomLimit = Math.min(window.innerHeight || 0, screenBottom - (window.screenY || 0))
                if (next.y + rect.height > dockBottomLimit) next.y = dockBottomLimit - rect.height
              }
              const left = next.x
              const top = next.y
              drag.offset = {
                x: Math.round(startOffset.x + (left - rect.left)),
                y: Math.round(startOffset.y + (top - rect.top)),
              }
              setDockDrag(drag.offset)
            }
            const cleanup = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', onEnd)
              window.removeEventListener('pointercancel', onEnd)
              window.removeEventListener('blur', onBlur)
              if (dockDragCleanupRef.current === cleanup) dockDragCleanupRef.current = null
            }
            const onEnd = (endEvent) => {
              if (endEvent && endEvent.pointerId !== undefined && endEvent.pointerId !== pointerId) return
              cleanup()
              setDockDrag(null)
              if (drag.moved) updateSettings({ dockOffset: drag.offset })
            }
            const onBlur = () => {
              cleanup()
              setDockDrag(null)
            }
            dockDragCleanupRef.current = cleanup
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', onEnd)
            window.addEventListener('pointercancel', onEnd)
            window.addEventListener('blur', onBlur)
          }, [settings.dockOffset, updateSettings])

          const resetPosition = () => {
            posRef.current = null
            setPos(null)
            setDockDrag(null)
            updateSettings({ position: null, dockOffset: { x: 0, y: 0 } })
            wake()
          }

          const robotStyle = pos
            ? { right: `${pos.right}px`, bottom: `${pos.bottom}px`, left: 'auto', top: 'auto' }
            : undefined
          const currentBubbleOffset = overlayDrag && overlayDrag.kind === 'bubble'
            ? overlayDrag.offset
            : (settings.bubbleOffset || { x: 0, y: 0 })
          const currentMenuOffset = overlayDrag && overlayDrag.kind === 'menu'
            ? overlayDrag.offset
            : (settings.menuOffset || { x: 0, y: 0 })
          const floatStyle = (anchor, offset) => {
            const style = {}
            if (anchor) {
              style.position = 'fixed'
              style.right = `${anchor.right}px`
              style.bottom = `${anchor.bottom}px`
              style.left = 'auto'
              style.top = 'auto'
              style.margin = 0
            }
            if (offset.x !== 0 || offset.y !== 0) style.transform = `translate(${offset.x}px, ${offset.y}px)`
            return Object.keys(style).length ? style : undefined
          }
          const bubbleStyleValue = floatStyle(settings.bubbleAnchor, currentBubbleOffset)
          const menuStyleValue = floatStyle(settings.menuAnchor || settings.bubbleAnchor, currentMenuOffset)
          const currentDockOffset = dockDrag || settings.dockOffset || { x: 0, y: 0 }
          const dockStyle = currentDockOffset.x !== 0 || currentDockOffset.y !== 0
            ? { transform: `translate(${currentDockOffset.x}px, ${currentDockOffset.y}px)` }
            : undefined

          // ---------------------------------------------------- Live2D ----

          useEffect(() => {
            if (live2dControllerRef.current) {
              live2dControllerRef.current.destroy()
              live2dControllerRef.current = null
            }
            if (shell.engine !== 'live2d' || settings.hidden) {
              setLive2dStatus('static')
              return undefined
            }
            let active = true
            let notified = false
            setLive2dStatus('loading')
            const controller = core.createLive2DController({
              assetBase: BASE,
              hostId: core.LIVE2D_HOST_ID,
              onHit: () => { wake() },
              onRollOffset: (offsetX) => {
                if (bodyRef.current) {
                  bodyRef.current.style.setProperty('--naiwa-roll-x', offsetX ? `${offsetX.toFixed(2)}px` : '0px')
                }
              },
              onFallback: () => {
                if (!active) return
                setLive2dStatus('fallback')
                if (!notified) {
                  notified = true
                  const isZh = String(localeRef.current || '').toLowerCase().indexOf('zh') === 0
                  setLine(isZh ? core.FALLBACK_NOTICES.zh : core.FALLBACK_NOTICES.en)
                  pulseBubble()
                }
              },
            })
            live2dControllerRef.current = controller
            controller.load({ shellId: shell.id, theme: effectiveTheme }).then((ok) => {
              if (!active) return
              if (ok) {
                setLive2dStatus('ready')
              } else {
                setLive2dStatus('fallback')
                try { controller.destroy() } catch (error) { /* ignore */ }
                if (live2dControllerRef.current === controller) live2dControllerRef.current = null
              }
            }, () => {
              if (!active) return
              setLive2dStatus('fallback')
            })
            return () => {
              active = false
              controller.destroy()
              if (live2dControllerRef.current === controller) live2dControllerRef.current = null
            }
          }, [shell.id, shell.engine, effectiveTheme, pulseBubble, settings.hidden, wake])

          const live2dActive = live2dStatus === 'ready' && shell.engine === 'live2d'
          useEffect(() => {
            // Read-only diagnostic hook for the private QA pass. The returned
            // snapshot is recomputed on every call, so pointer movement can be
            // inspected without re-rendering the pet.
            if (typeof window !== 'undefined') {
              window.__naiwaPetClientDebug = () => ({
                phase,
                sleeping,
                live2dStatus,
                shellId: shell.id,
                stage: live2dControllerRef.current && live2dControllerRef.current.debugState
                  ? live2dControllerRef.current.debugState
                  : null,
              })
            }
            const controller = live2dControllerRef.current
            if (!live2dActive || !controller) return undefined
            controller.playMotion(phase, sleeping && phase === 'idle')
            if (phase === 'thinking' || phase === 'working' || phase === 'waiting') {
              const timer = setInterval(() => controller.playMotion(phase, false), 12000)
              return () => clearInterval(timer)
            }
            return undefined
          }, [live2dActive, phase, sleeping, shell.id, effectiveTheme])

          useEffect(() => {
            const controller = live2dControllerRef.current
            if (!live2dActive || !controller) {
              if (bodyRef.current) bodyRef.current.style.setProperty('--naiwa-roll-x', '0px')
              return undefined
            }
            if (typeof controller.setRollBounds === 'function' && typeof core.computeRollBounds === 'function') {
              const rect = robotRef.current ? robotRef.current.getBoundingClientRect() : null
              const bounds = core.computeRollBounds(rect, window.innerWidth, settings.scale, settings.rollDistance)
              controller.setRollBounds(bounds.minX, bounds.maxX)
            }
            if (typeof controller.setRolling === 'function') {
              controller.setRolling(settings.rolling === true)
            }
            return undefined
          }, [live2dActive, settings.rolling, settings.rollDistance, settings.scale, anchorKey, viewportTick])

          // Pointer tracking: page-layer stage follows the cursor in the DSH
          // window. The desktop helper receives global screen coordinates over
          // its own bridge and feeds the same controller API.
          useEffect(() => {
            if (!live2dActive) return undefined
            const onPointerMove = (event) => {
              const controller = live2dControllerRef.current
              if (!controller || typeof controller.setPointer !== 'function') return
              const width = Math.max(1, window.innerWidth || 1)
              const height = Math.max(1, window.innerHeight || 1)
              controller.setPointer((event.clientX / width - 0.5) * 2, (0.5 - event.clientY / height) * 2)
            }
            const onPointerLeave = () => {
              const controller = live2dControllerRef.current
              if (controller && typeof controller.clearPointer === 'function') controller.clearPointer()
            }
            window.addEventListener('pointermove', onPointerMove, { passive: true })
            document.addEventListener('mouseleave', onPointerLeave)
            window.addEventListener('blur', onPointerLeave)
            return () => {
              window.removeEventListener('pointermove', onPointerMove)
              document.removeEventListener('mouseleave', onPointerLeave)
              window.removeEventListener('blur', onPointerLeave)
            }
          }, [live2dActive])

          // ------------------------------------------------- tray bridge ----

          const applyDesktopCommand = useCallback((command) => {
            if (!command || typeof command !== 'object') return
            if (command.kind === 'system') {
              if (!Number.isSafeInteger(command.changedAt) || command.changedAt <= powerRef.current.changedAt) return
              const next = { paused: command.paused === true, changedAt: command.changedAt }
              powerRef.current = next
              setPower(next)
              voicePlayer.stop()
              resetTimers()
              if (!next.paused) wake()
              return
            }
            if (command.kind === 'settings' && command.settings && typeof command.settings === 'object') {
              updateSettings(command.settings)
              return
            }
            if (command.kind === 'lineBook') {
              updateLineBook(command.lineBook)
              return
            }
            if (command.kind === 'ui' && command.ui && typeof command.ui === 'object') {
              setMenuOpen(Boolean(command.ui.menuOpen))
              setPanelOpen(Boolean(command.ui.panelOpen))
              setBubblePulse(Boolean(command.ui.bubblePulse))
              return
            }
            if (command.kind === 'action' && command.action === 'helperReady') {
              setDesktopStatus((previous) => previous.ready
                ? previous
                : Object.assign({}, previous, { ready: true }))
              return
            }
            if (command.kind !== 'action') return
            if (powerRef.current.paused || (Number.isFinite(command.receivedAt) && command.receivedAt < powerRef.current.changedAt)) return
            // Reconnecting SSE can replay an old gesture. Never make the
            // pet vocalize a backlog of clicks or overdue desktop ticks.
            if (['nextLine', 'momo', 'voiceAuto'].includes(command.action)
              && Number.isFinite(command.receivedAt) && Date.now() - command.receivedAt > 2000) return
            // A delayed tick from just before sleep must not overwrite the sleep line or deadline.
            if (sleepingRef.current && (command.action === 'nextLineAuto' || command.action === 'voiceAuto')) return
            if (command.action === 'nextLine') showNextLine(!command.voiceHandled)
            else if (command.action === 'nextLineAuto') advanceLineAutomatically()
            else if (command.action === 'voiceAuto') {
              // The desktop model has already played this tick.
              if (helperOwnsIdle && settings.voice) {
                voiceDueAtRef.current = (command.receivedAt || Date.now()) + core.voiceDelay(settings.voiceDwellSeconds)
              }
            }
            else if (command.action === 'momo') handleMomo(!command.voiceHandled)
            else if (command.action === 'preset' && typeof command.text === 'string') void sendPreset(command.text)
            else if (command.action === 'wake') wake()
          }, [resetTimers, voicePlayer, updateSettings, updateLineBook, showNextLine, advanceLineAutomatically, handleMomo, sendPreset, wake, settings.voice, settings.voiceDwellSeconds, helperOwnsIdle])
          const applyDesktopCommandRef = useRef(null)
          applyDesktopCommandRef.current = applyDesktopCommand
          useEffect(() => {
            // The helper is resident in every display mode and can open its
            // persistent menu/dialog windows from web mode too, so commands
            // must keep arriving here while displayMode is `web`.
            if (typeof EventSource === 'undefined') return undefined
            // Server-Sent Events wake the hidden renderer immediately and
            // aren't subject to Chromium's background timer throttling.
            const source = new EventSource('/naiwa-pet/desktop-events')
            const onMessage = (event) => {
              try {
                const command = JSON.parse(event.data)
                if (applyDesktopCommandRef.current) applyDesktopCommandRef.current(command)
              } catch (error) { /* ignore malformed event */ }
            }
            source.addEventListener('message', onMessage)
            return () => {
              source.removeEventListener('message', onMessage)
              source.close()
            }
          }, [])

          // ------------------------------------------------------ render ----

          const engineKey = shell.engine !== 'live2d'
            ? 'static'
            : live2dStatus === 'ready'
              ? 'live2d'
              : live2dStatus === 'loading'
                ? 'loading'
                : live2dStatus === 'fallback'
                  ? 'fallback'
                  : 'static'
          const engineText = t(`engine.${engineKey}`)
          const bubbleVisible = settings.balloon || bubblePulse
          // Bubble/menu offsets are pixel offsets from the anchored model. If
          // an old or very narrow viewport left them outside the window, pull
          // the visible one back inside (without touching the model anchor).
          useEffect(() => {
            if (!bubbleVisible || overlayDrag) return
            const bubble = bubbleRef.current
            if (!bubble) return
            const rect = bubble.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const shift = centerClampDelta(rect, window.innerWidth || 0, window.innerHeight || 0)
            const dx = shift.dx
            const dy = shift.dy
            if (dx === 0 && dy === 0) return
            const stored = settings.bubbleOffset || { x: 0, y: 0 }
            updateSettings({ bubbleOffset: { x: Math.round(stored.x + dx), y: Math.round(stored.y + dy) } })
          // Deliberately depend on the offset numbers, not the whole
          // settings object: dragging the bubble-size slider changes
          // settings.bubbleScale on every input event. Re-running this
          // clamp for those unrelated updates nudged offsets during the
          // drag and made the bubble jump. Bubble scale changes are layout
          // only; clamp runs on drag end / viewport resize / real offsets.
          }, [bubbleVisible, overlayDrag, settings.bubbleOffset.x, settings.bubbleOffset.y, viewportTick, updateSettings])
          // One-time migration: turn the legacy model-relative bubble position
          // into its own viewport anchor (base position without the drag
          // transform). After this the bubble and the model move independently.
          useEffect(() => {
            if (!bubbleVisible || overlayDrag || settings.bubbleAnchor) return
            const bubble = bubbleRef.current
            if (!bubble) return
            const rect = bubble.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const offset = settings.bubbleOffset || { x: 0, y: 0 }
            updateSettings({
              bubbleAnchor: {
                right: Math.round(window.innerWidth - (rect.right - offset.x)),
                bottom: Math.round(window.innerHeight - (rect.bottom - offset.y)),
              },
            })
          }, [bubbleVisible, overlayDrag, settings.bubbleAnchor, settings.bubbleOffset, viewportTick, updateSettings])
          // Independent menu: clamp its center to the viewport and give it its
          // own anchor the first time it opens (legacy menuOffset was relative
          // to the bubble anchor). If it would cover the bubble, move it just
          // above the bubble instead; the bubble itself stays untouched.
          useEffect(() => {
            if (!menuOpen || overlayDrag) return
            const menuEl = menuRef.current
            if (!menuEl) return
            const rect = menuEl.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const shift = centerClampDelta(rect, window.innerWidth || 0, window.innerHeight || 0)
            const dx = shift.dx
            const dy = shift.dy
            if (dx === 0 && dy === 0) return
            const stored = settings.menuOffset || { x: 0, y: 0 }
            updateSettings({ menuOffset: { x: Math.round(stored.x + dx), y: Math.round(stored.y + dy) } })
          }, [menuOpen, overlayDrag, settings.menuOffset.x, settings.menuOffset.y, viewportTick, updateSettings])
          useEffect(() => {
            if (!menuOpen || overlayDrag || settings.menuAnchor) return
            const menuEl = menuRef.current
            if (!menuEl) return
            const rect = menuEl.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            let bottom = Math.round(window.innerHeight - rect.bottom)
            const bubbleEl = bubbleRef.current
            if (bubbleEl) {
              const bubbleRect = bubbleEl.getBoundingClientRect()
              const overlap = rect.left < bubbleRect.right && rect.right > bubbleRect.left
                && rect.top < bubbleRect.bottom && rect.bottom > bubbleRect.top
              if (overlap) bottom = Math.round(window.innerHeight - bubbleRect.top + 10)
            }
            updateSettings({
              menuAnchor: { right: Math.round(window.innerWidth - rect.right), bottom },
              menuOffset: { x: 0, y: 0 },
            })
          }, [menuOpen, overlayDrag, settings.menuAnchor, viewportTick, updateSettings])
          // Same accessibility guarantee for the movable bottom control bar:
          // if a resize would strand it outside the viewport, pull its offset
          // back; while dragging, the pointer clamp already does this.
          useEffect(() => {
            if (dockDrag) return
            const dockEl = dockRef.current
            if (!dockEl) return
            const rect = dockEl.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const shift = centerClampDelta(rect, window.innerWidth || 0, window.innerHeight || 0)
            const dx = shift.dx
            const dy = shift.dy
            if (dx === 0 && dy === 0) return
            const stored = settings.dockOffset || { x: 0, y: 0 }
            updateSettings({ dockOffset: { x: Math.round(stored.x + dx), y: Math.round(stored.y + dy) } })
          }, [dockDrag, settings.dockOffset, viewportTick, updateSettings])
          const sleepingNow = sleeping && phase === 'idle'
          const stateKey = sleepingNow ? 'sleeping' : phase
          const stateText = t(`state.${stateKey}`)
          const badgePhase = sleepingNow ? 'sleeping' : phase
          const badgeVisible = !settings.hidden && (sleepingNow || phase !== 'idle')
          const toolText = projection ? core.toolLabel(projection) : ''
          const badgeLabel = badgePhase === 'working' && toolText
            ? `${t('state.working')} · ${toolText}`
            : stateText

          const statusChips = []
          if (settings.showStatus) {
            statusChips.push(t('status.state', { state: stateText }))
            if (projection) {
              if (toolText) statusChips.push(t('status.tool', { tool: toolText }))
              if (phase !== 'idle') {
                let duration = null
                if (Number.isFinite(projection.durationMs)) duration = projection.durationMs
                else if (projection.turnStartedAt != null && projection.endedAt != null) {
                  duration = Math.max(0, projection.endedAt - projection.turnStartedAt)
                }
                if (duration != null) statusChips.push(t('status.duration', { duration: core.formatDuration(duration) }))
                const total = core.tokenTotal(projection.tokens)
                if (total > 0) statusChips.push(t('status.tokens', { tokens: core.formatTokens(total) }))
              }
            }
          }

          let measuredWindowRect = null
          const rectX = Math.round(window.screenX)
          const rectY = Math.round(window.screenY)
          const rectWidth = Math.round(window.innerWidth)
          const rectHeight = Math.round(window.innerHeight)
          // Windows parks minimized windows at -32000 physical (scaled into
          // CSS pixels). Never publish that sentinel as a desktop position.
          // Do not gate on document.visibilityState here: a topmost transparent
          // helper can make Chromium mark the covered page hidden even though
          // the DSH window is still visible and being moved/resized.
          if ([rectX, rectY, rectWidth, rectHeight].every(Number.isFinite)
            && rectX > -10000 && rectY > -10000 && rectWidth >= 1 && rectHeight >= 1) {
            measuredWindowRect = { x: rectX, y: rectY, width: rectWidth, height: rectHeight }
          }
          if (measuredWindowRect) lastWindowRectRef.current = measuredWindowRect

          // A local token lets the model skip cues on session changes without sending session IDs.
          const voiceSession = useMemo(() => Math.random().toString(36).slice(2), [mainId])
          const desktopSnapshot = {
            // Include the edge in the sync key even if visible state is unchanged.
            systemChangedAt: power.changedAt,
            displayMode: settings.displayMode,
            pageHidden,
            hidden: settings.hidden,
            shellId: shell.id,
            theme: effectiveTheme,
            hostTheme: effectiveTheme,
            scale: settings.scale,
            bubbleScale: settings.bubbleScale,
            balloon: settings.balloon || bubblePulse,
            showStatus: settings.showStatus,
            phase,
            voiceSession,
            voiceResultAt: phase === 'success' || phase === 'error' ? projection?.updatedAt : undefined,
            sleeping: sleepingNow,
            line,
            ui: { menuOpen, panelOpen, bubblePulse },
            statusChips,
            idleLines: core.linePool('idle', lineBook),
            locale: activeLocale,
            // Full state for the tray helper. With these fields the helper can
            // render the same menu/panels/editor and send changes back instead
            // of being a read-only, reduced copy of the pet.
            // Do not whitelist fields by hand here: every setting must travel
            // through Host. A missing voiceDwellSeconds/menuGreeting made Host
            // normalize them back to their defaults on the next snapshot
            // (including the snapshot produced by clicking the model).
            settings: core.normalizeSettings(settings),
            lineBook,
            windowRect: lastWindowRectRef.current,
          }
          const desktopPayload = JSON.stringify(desktopSnapshot)
          useEffect(() => {
            if (hydratingPersisted) return undefined
            if (desktopPayload === lastDesktopSyncRef.current) return undefined
            const timer = setTimeout(() => {
              lastDesktopSyncRef.current = desktopPayload
              // Timer deadlines are refs (not React state), so read them when
              // the debounce fires. A timer effect may have initialized a new
              // deadline after the render that produced desktopSnapshot.
              const payload = JSON.stringify({
                ...desktopSnapshot,
                lineDueAt: Number.isFinite(lineDueAtRef.current) ? lineDueAtRef.current : null,
                voiceDueAt: Number.isFinite(voiceDueAtRef.current) ? voiceDueAtRef.current : null,
              })
              fetch('/naiwa-pet/desktop-sync', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json', 'x-naiwa-pet-desktop': '1' },
                body: payload,
                cache: 'no-store',
              }).then((response) => {
                if (!response.ok) throw new Error('HTTP ' + response.status)
                return response.json()
              }).then((result) => {
                const desktop = result && result.desktop ? result.desktop : {}
                const next = {
                  desired: settings.displayMode,
                  running: Boolean(desktop.running),
                  ready: Boolean(desktop.ready),
                  available: desktop.available !== false,
                  error: typeof desktop.error === 'string' && desktop.error ? desktop.error : null,
                }
                setDesktopStatus((previous) => (
                  previous.desired === next.desired
                  && previous.running === next.running
                  && previous.ready === next.ready
                  && previous.available === next.available
                  && previous.error === next.error
                    ? previous
                    : next
                ))
              }).catch((error) => {
                const message = error && error.message ? error.message : String(error)
                setDesktopStatus((previous) => (
                  previous.error === message && previous.running === false && previous.ready === false
                    ? previous
                    : { desired: settings.displayMode, running: false, ready: false, available: false, error: message }
                ))
              })
            }, 160)
            return () => clearTimeout(timer)
          }, [desktopPayload, settings.displayMode, hydratingPersisted])

          let menuItems = null
          let menuBody = null
          if (menuOpen) {
            const entries = [
              { symbol: '◇', label: t('menu.momo'), onClick: handleMomo },
              { separator: true },
              { symbol: '◇', label: t('menu.summary'), onClick: () => { void sendPreset(PROMPTS.summary) } },
              { symbol: '◆', label: t('menu.failure'), onClick: () => { void sendPreset(PROMPTS.failure) } },
              { symbol: '◇', label: t('menu.next'), onClick: () => { void sendPreset(PROMPTS.next) } },
              { separator: true },
              {
                symbol: '◆',
                label: t('menu.status', { state: settings.showStatus ? t('status.on') : t('status.off') }),
                onClick: () => updateSettings({ showStatus: !settings.showStatus }),
              },
              { symbol: '◆', label: t('menu.back'), onClick: () => setMenuOpen(false) },
            ]
            menuItems = entries.map((entry, index) => {
              if (entry.separator) return h('li', { key: `sep-${index}` }, h('hr', { className: 'board' }))
              return h('li', { key: `${entry.label}-${index}` },
                h('span', { className: 'naiwa-symbol' }, entry.symbol),
                h('a', {
                  href: '#',
                  className: 'nav',
                  autoFocus: index === 0,
                  onClick: (event) => {
                    event.preventDefault()
                    entry.onClick()
                  },
                }, entry.label),
              )
            })
            const desktopHint = core.isDesktopDisplay(settings.displayMode)
              ? (desktopStatus.error
                ? t('menu.desktopUnavailable', { error: desktopStatus.error })
                : desktopStatus.desired === settings.displayMode && desktopStatus.running
                  ? t('menu.desktopReady')
                  : t('menu.desktopStarting'))
              : t('menu.desktopHint')
            const menuSlider = (labelKey, value, min, max, step, onChange, formatValue) => h('label', {
              className: 'naiwa-menu-control',
              'data-no-drag': '1',
            },
            h('span', { className: 'naiwa-menu-control-label' }, t(labelKey)),
            h('input', {
              className: 'naiwa-menu-range',
              type: 'range',
              min,
              max,
              step,
              value,
              'aria-label': t(labelKey),
              onChange: (event) => onChange(Number(event.target.value)),
            }),
            h('span', { className: 'naiwa-menu-value' }, formatValue ? formatValue(value) : value + '%'))
            const displayModeButton = (mode, labelKey) => h('button', {
              type: 'button',
              className: 'naiwa-menu-mode' + (settings.displayMode === mode ? ' is-active' : ''),
              'aria-pressed': settings.displayMode === mode,
              onClick: () => updateSettings({ displayMode: mode }),
            }, t(labelKey))
            const section = (label) => h('div', { className: 'naiwa-menu-section-title' }, label)
            const menuRollingSwitch = () => h('div', {
              className: 'naiwa-menu-switch-row',
              'data-no-drag': '1',
            },
            h('span', { className: 'naiwa-menu-control-label' }, t('menu.rolling')),
            h('button', {
              type: 'button',
              className: 'naiwa-menu-switch',
              role: 'switch',
              'aria-checked': settings.rolling,
              'aria-label': t('menu.rolling'),
              title: settings.rolling ? t('menu.rollingOn') : t('menu.rollingOff'),
              onClick: toggleRolling,
            }))
            const menuVoiceSwitch = () => h('div', {
              className: 'naiwa-menu-switch-row',
              'data-no-drag': '1',
            },
            h('span', { className: 'naiwa-menu-control-label' }, t('menu.voiceEnabled')),
            h('button', {
              type: 'button',
              className: 'naiwa-menu-switch',
              role: 'switch',
              'aria-checked': settings.voice,
              'aria-label': t('menu.voiceEnabled'),
              title: settings.voice ? t('menu.voiceEnabledOn') : t('menu.voiceEnabledOff'),
              onClick: toggleVoice,
            }))
            const menuControls = h('div', { className: 'naiwa-menu-controls', 'data-no-drag': '1' },
              section('外观'),
              menuSlider('menu.scale', Math.round(settings.scale * 100), Math.round(core.SCALE_MIN * 100), Math.round(core.SCALE_MAX * 100), 5, (value) => updateSettings({ scale: core.normalizeScale(value / 100) })),
              menuSlider('menu.bubbleScale', Math.round(settings.bubbleScale * 100), Math.round(core.SCALE_MIN * 100), Math.round(core.SCALE_MAX * 100), 5, (value) => updateSettings({ bubbleScale: core.normalizeScale(value / 100) })),
              menuRollingSwitch(),
              menuSlider('menu.rollDistance', settings.rollDistance, core.ROLL_DISTANCE_MIN, core.ROLL_DISTANCE_MAX, 10, (value) => updateSettings({ rollDistance: core.normalizeRollDistance(value) }), (value) => t('menu.rollDistanceValue', { value })),
              h('div', { className: 'naiwa-menu-button-row' },
                h('button', { type: 'button', className: 'naiwa-menu-action-button', onClick: openLineEditor }, t('menu.lines'))),
              section('播放与显示'),
              menuVoiceSwitch(),
              menuSlider('menu.volume', settings.volume, 0, 100, 5, (value) => updateSettings({ volume: value })),
              menuSlider('menu.lineDwell', settings.lineDwellSeconds, core.LINE_DWELL_MIN, core.LINE_DWELL_MAX, 1, (value) => updateSettings({ lineDwellSeconds: value }), (value) => t('menu.lineDwellValue', { value })),
              menuSlider('menu.voiceDwell', settings.voiceDwellSeconds, core.LINE_DWELL_MIN, core.LINE_DWELL_MAX, 1, (value) => updateSettings({ voiceDwellSeconds: value }), (value) => t('menu.lineDwellValue', { value })),
              h('div', { className: 'naiwa-menu-modes' },
                h('span', { className: 'naiwa-menu-control-label' }, t('menu.displayMode')),
                displayModeButton('web', 'menu.modeWeb'),
                displayModeButton('both', 'menu.modeBoth')),
              h('p', { className: 'naiwa-menu-hint' }, desktopHint))
            menuBody = h(React.Fragment, null,
              greetingEditing
                ? h('div', { className: 'naiwa-menu-intro naiwa-menu-intro-editor' },
                  h('input', {
                    type: 'text', className: 'naiwa-menu-greeting-input', value: greetingDraft,
                    maxLength: core.MENU_GREETING_MAX, placeholder: t('menu.greetingPlaceholder'),
                    'aria-label': t('menu.greetingPlaceholder'), autoFocus: true,
                    onChange: (event) => setGreetingDraft(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        updateSettings({ menuGreeting: greetingDraft })
                        setGreetingEditing(false)
                      } else if (event.key === 'Escape') {
                        event.preventDefault()
                        setGreetingEditing(false)
                      }
                    },
                  }),
                  h('button', {
                    type: 'button', className: 'naiwa-menu-greeting-button',
                    onClick: () => { updateSettings({ menuGreeting: greetingDraft }); setGreetingEditing(false) },
                  }, t('menu.greetingSave')),
                  h('button', {
                    type: 'button', className: 'naiwa-menu-greeting-button',
                    onClick: () => setGreetingEditing(false),
                  }, t('menu.greetingCancel')))
                : h('p', {
                  className: 'naiwa-menu-intro', title: t('menu.greetingEditTitle'),
                  onClick: () => {
                    if (Date.now() - lastMenuDragEndRef.current < 250) return
                    setGreetingDraft(settings.menuGreeting)
                    setGreetingEditing(true)
                  },
                },
                h('span', { className: 'naiwa-menu-dragmark', 'aria-hidden': true }, '⋮⋮ '), settings.menuGreeting),
              menuControls,
              section('快捷操作'),
              h('ul', { className: 'naiwa-menu' }, menuItems),
            )
          }

          // The speech bubble is always rendered from the current line; menuOpen
          // no longer replaces it. The menu has its own element/anchor/ref.
          const speechBody = h(React.Fragment, null,
            h('div', { className: 'naiwa-speech' }, line),
            settings.showStatus && statusChips.length > 0
              ? h('div', { className: 'naiwa-bubble-meta' },
                statusChips.map((chip, index) => h('span', { className: 'naiwa-status-chip', key: `${chip}-${index}` }, chip)),
                settings.statusNote
                  ? h('span', {
                    className: 'naiwa-status-note',
                    style: settings.statusNoteColor ? { color: settings.statusNoteColor } : undefined,
                    key: 'custom-status-note',
                  }, settings.statusNote)
                  : null)
              : null,
          )

          // Only hide the page's visual model after the helper's model window
          // has really painted its first frame (helperReady). Switching mode
          // must not make the model disappear/reappear or jump.
          const helperOwnsDesktop = core.isDesktopDisplay(settings.displayMode) && desktopStatus.ready
          const helperOwnsMenu = desktopStatus.running
            && (desktopStatus.ready || !core.isDesktopDisplay(settings.displayMode))
          const robotNode = h('div', {
            id: 'robot',
            ref: robotRef,
            className: [sleepingNow ? 'naiwa-sleeping' : '', settings.hidden || helperOwnsDesktop ? 'naiwa-pet-hidden' : ''].filter(Boolean).join(' ') || undefined,
            style: robotStyle,
            role: 'group',
            'aria-label': t('aria.pet'),
            'aria-hidden': settings.hidden || undefined,
            'data-state': phase,
            'data-engine': live2dActive ? 'live2d' : 'static',
            'data-rolling': settings.rolling ? 'true' : 'false',
            onPointerDown: startDrag,
          },
          h('div', {
            id: 'naiwa_shell',
            'data-shell': String(shell.id),
            'data-balloon': settings.balloon ? '1' : '0',
          },
          h('div', { className: shell.ui, id: 'naiwa-ui' },
            bubbleVisible && !helperOwnsDesktop
              ? h('div', {
                id: 'robot_balloon',
                ref: bubbleRef,
                className: 'naiwa_balloon_pink',
                style: bubbleStyleValue,
                onPointerDown: startBubbleDrag,
              },
                h('div', { className: 'inner' },
                  h('div', {
                    id: 'robot_speech',
                    className: 'speech',
                    'aria-live': phase === 'idle' ? 'off' : 'polite',
                    'aria-atomic': 'true',
                  }, speechBody),
                ))
              : null,
            menuOpen && !helperOwnsMenu
              ? h('div', {
                id: 'naiwa-menu-bubble',
                ref: menuRef,
                className: 'naiwa_balloon_pink naiwa-menu-bubble',
                style: menuStyleValue,
                onPointerDown: startBubbleDrag,
              },
                h('div', { className: 'inner' },
                  h('button', {
                    type: 'button',
                    className: 'naiwa-menu-close',
                    title: '关闭菜单',
                    'aria-label': '关闭菜单',
                    onPointerDown: (event) => event.stopPropagation(),
                    onClick: () => { setMenuOpen(false) },
                  }, '×'),
                  h('div', { id: 'naiwa-menu-content', className: 'speech' }, menuBody)))
              : null,
            h('div', {
              ref: bodyRef,
              className: `naiwa_body shell_${shell.id}${live2dActive ? ' naiwa-live2d-active' : ''}`,
            },
            shell.engine === 'live2d'
              ? h('div', { id: core.LIVE2D_HOST_ID, className: 'naiwa-live2d-host' })
              : null,
            h('div', { className: 'naiwa-body-hit', 'aria-hidden': 'true' }),
          ))),
          badgeVisible && !helperOwnsDesktop
            ? h('div', { className: 'naiwa-badge', 'data-phase': badgePhase, title: badgeLabel }, badgeLabel)
            : null,
          )

          const dockNode = h('div', {
            ref: dockRef,
            className: 'naiwa-dock',
            role: 'toolbar',
            'aria-label': t('aria.dock'),
            style: dockStyle,
            onPointerDown: startDockDrag,
          },
          h('div', { className: 'content' },
            h('span', {
              className: 'naiwa-dock-grip',
              role: 'img',
              'aria-label': t('aria.dockHandle'),
            }),
            h('ul', null,
              h('li', null,
                h('button', {
                  type: 'button',
                  className: panelOpen ? 'is-open' : undefined,
                  title: t('dock.customizeTitle'),
                  'aria-label': t('dock.customizeTitle'),
                  'aria-expanded': panelOpen,
                  onClick: togglePanel,
                }, iconImg('ico_customize.svg'), h('span', null, t('dock.customize')))),
              h('li', null,
                h('button', {
                  type: 'button',
                  disabled: settings.hidden,
                  className: menuOpen ? 'is-open' : undefined,
                  title: t('dock.menuTitle'),
                  'aria-label': t('dock.menuTitle'),
                  'aria-haspopup': 'menu',
                  'aria-expanded': menuOpen,
                  onClick: toggleMenu,
                }, menuGlyph(), h('span', null, t('dock.menu')))),
              h('li', null,
                h('button', {
                  type: 'button',
                  className: settings.balloon ? undefined : 'is-off',
                  title: settings.balloon ? t('dock.bubbleHide') : t('dock.bubbleShow'),
                  'aria-label': t('dock.bubble'),
                  'aria-pressed': settings.balloon,
                  onClick: toggleBubble,
                }, bubbleGlyph(), h('span', null, t('dock.bubble')))),
              h('li', null,
                h('button', {
                  type: 'button',
                  className: settings.voice ? undefined : 'is-off',
                  title: settings.voice ? t('dock.voiceOff') : t('dock.voiceOn'),
                  'aria-label': t('dock.voice'),
                  'aria-pressed': settings.voice,
                  onClick: toggleVoice,
                }, voiceGlyph(), h('span', null, t('dock.voice')))),
              h('li', null,
                h('button', {
                  type: 'button',
                  disabled: settings.hidden,
                  className: settings.rolling ? undefined : 'is-off',
                  title: settings.rolling ? t('dock.rollOff') : t('dock.rollOn'),
                  'aria-label': t('dock.roll'),
                  'aria-pressed': settings.rolling,
                  onClick: toggleRolling,
                }, rollGlyph(), h('span', null, t('dock.roll')))),
              h('li', null,
                h('button', {
                  type: 'button',
                  title: settings.hidden ? t('dock.summonTitle') : t('dock.hideTitle'),
                  'aria-label': settings.hidden ? t('dock.summonTitle') : t('dock.hideTitle'),
                  onClick: settings.hidden ? showPet : hidePet,
                }, iconImg(settings.hidden ? 'ico_robot_open.svg' : 'ico_robot_close.svg'),
                h('span', null, settings.hidden ? t('dock.summon') : t('dock.hide')))),
            )),
          )

          let panelNode = null
           if (panelOpen) {
            panelNode = h('div', {
              className: 'naiwa-panel',
              role: 'dialog',
              'aria-label': t('panel.title'),
              style: dockStyle,
              onPointerDown: startDockDrag,
            },
            h('div', { className: 'naiwa-panel-header' },
              h('span', null, t('panel.title')),
              h('button', {
                type: 'button',
                className: 'naiwa-panel-close',
                onClick: () => setPanelOpen(false),
                'aria-label': t('panel.close'),
                autoFocus: true,
                title: t('panel.close'),
              }, '×')),
            h('p', { className: 'naiwa-panel-hint' }, t('panel.hint')),
            h('div', { className: 'naiwa-skin-grid' },
              core.SHELLS.map((item) => h('button', {
                key: item.id,
                type: 'button',
                className: `naiwa-skin${item.id === shell.id ? ' is-selected' : ''}`,
                'aria-pressed': item.id === shell.id,
                title: core.shellLabel(item, activeLocale),
                onClick: () => selectShell(item.id),
              },
              item.engine === 'live2d'
                ? h('span', { className: 'naiwa-skin-tag' },
                  t('skin.realtimeTag'))
                : null,
              h('img', {
                src: `${BASE}${item.thumb}`,
                alt: '',
                loading: 'lazy',
                draggable: false,
              }),
              h('span', { className: 'naiwa-skin-name' }, core.shellLabel(item, activeLocale).split(' · ').pop()),
              ))),
            h('div', { className: 'naiwa-panel-footer' },
              h('label', { className: 'naiwa-toggle' },
                h('input', {
                  type: 'checkbox',
                  checked: settings.showStatus,
                  onChange: (event) => updateSettings({ showStatus: event.target.checked }),
                }),
                h('span', null, t('panel.showStatus'))),
              h('button', {
                type: 'button',
                className: 'naiwa-link-button',
                onClick: resetPosition,
              }, t('panel.resetPosition')),
              h('span', { className: 'naiwa-panel-engine' }, t('panel.engine', { engine: engineText }))),
            )
          }

          // Display position semantics follow dsh-pet's `display` setting.
          // Our desktop helper is a pixel-identical topmost mirror, so while it
          // is running it is the single visible surface for both/desktopOnly;
          // keeping the page layer underneath would leave two independent
          // copies of transient UI (an open menu, a drag preview) on screen.
          // When the helper is unavailable, both/desktopOnly fall back to the
          // page layer so the mode can always be changed or recovered.
          const scopeClass = 'naiwa-scope'
          const scopeStyle = { '--naiwa-model-scale': String(settings.scale), '--naiwa-bubble-scale': String(settings.bubbleScale) }
          return h('div', {
            className: scopeClass,
            'data-theme': effectiveTheme,
             // The dock + skin panel keep a fixed dark chrome, independent of
             // the selected model's theme. The
            // bubble/menu/editor roots still use data-theme/effectiveTheme.
            'data-host-theme': 'dark',
            'data-shell': String(shell.id),
            'data-display-mode': settings.displayMode,
            style: scopeStyle,
          },
          robotNode,
          // In both+helper mode the helper dock/panel BrowserWindows own
          // these layers. Leaving a page copy visible made dragging the main
          // dock show a ghost at its old position (and panel duplicated too).
          helperOwnsDesktop ? null : dockNode,
          helperOwnsDesktop ? null : panelNode,
          )
        }

        function PetWithStatus(props) {
          const statusMap = props.useSessionStatus((snapshot) => snapshot)
          return h(PetInner, Object.assign({}, props, { statusMap }))
        }

        function PetApp(props) {
          if (typeof props.useSessionStatus === 'function') return h(PetWithStatus, props)
          return h(PetInner, Object.assign({}, props, { statusMap: EMPTY_STATUS_MAP }))
        }

        function PetOverlay(props) {
          const [ready, setReady] = useState(
            () => Boolean(window.NaiwaPetCore && (typeof document === 'undefined' || !document.head)),
          )
          useEffect(() => {
            let alive = true
            const lease = acquireSharedAssets()
            lease.promise.then(() => {
              if (alive) setReady(true)
            }, (error) => {
              if (alive) console.error('[naiwa-pet] failed to load pet assets', error)
            })
            return () => {
              alive = false
              lease.release()
            }
          }, [])
          if (!ready) return null
          return h(PetApp, props)
        }

        function readStoredDisplayMode() {
          try {
            const raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY)
            if (!raw) return 'web'
            const parsed = JSON.parse(raw)
            const core = window.NaiwaPetCore
            if (core && typeof core.normalizeSettings === 'function') return core.normalizeSettings(parsed).displayMode
            if (parsed && (parsed.displayMode === 'desktop' || parsed.displayMode === 'both')) return 'both'
            if (parsed && parsed.displayMode === 'desktopOnly') return 'desktopOnly'
            if (parsed && parsed.displayMode === 'none') return 'none'
            return 'web'
          } catch (error) {
            return 'web'
          }
        }

        /**
         * Small DSH settings section (settings.section slot, same slot dsh-pet
         * uses for its pet configuration). It is always reachable even when
         * display position is `none` or desktop-only, so the mode can never
         * strand the user without a way to switch back.
         */
        function PetSettingsSection() {
          const t = ctx.locale.bind(LOCALE_NS)
          const [, setLocaleTick] = useState(0)
          const [displayMode, setDisplayMode] = useState(readStoredDisplayMode)
          useEffect(() => ctx.locale.subscribe(() => setLocaleTick((value) => value + 1)), [])
          useEffect(() => {
            if (typeof window.addEventListener !== 'function') return undefined
            const onChanged = (event) => {
              const next = event && event.detail ? event.detail.displayMode : undefined
              if (typeof next === 'string') setDisplayMode(next)
            }
            window.addEventListener(DISPLAY_MODE_CHANGED_EVENT, onChanged)
            setDisplayMode(readStoredDisplayMode())
            return () => window.removeEventListener(DISPLAY_MODE_CHANGED_EVENT, onChanged)
          }, [])
          const chooseDisplayMode = (value) => {
            const core = window.NaiwaPetCore
            if (!core) return
            let previous
            try { previous = core.loadSettings(STORAGE_KEY) } catch (error) { previous = core.normalizeSettings({}) }
            const next = core.normalizeSettings(Object.assign({}, previous, { displayMode: value }))
            core.saveSettings(STORAGE_KEY, next)
            setDisplayMode(next.displayMode)
            // If PetInner is mounted it applies the request to its live React
            // state and resyncs Host; localStorage is the fallback otherwise.
            if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
              window.dispatchEvent(new window.CustomEvent(DISPLAY_MODE_REQUEST_EVENT, {
                detail: { displayMode: next.displayMode },
              }))
            }
          }
          const modeEntries = [
            ['web', 'menu.modeWeb'],
            ['both', 'menu.modeBoth'],
          ]
          return h('section', {
            'data-naiwa-pet-settings': 'display-position',
            style: { maxWidth: '720px' },
          },
          h('h2', {
            style: { margin: '0 0 10px', fontSize: '16px', fontWeight: 600 },
          }, t('settings.title')),
          h('div', {
            role: 'radiogroup',
            'aria-label': t('settings.displayPosition'),
            style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' },
          },
          h('span', {
            style: { marginRight: '4px', fontSize: '13px', fontWeight: 600 },
          }, t('settings.displayPosition')),
          modeEntries.map(([value, labelKey]) => h('button', {
            key: value,
            type: 'button',
            role: 'radio',
            'aria-checked': displayMode === value,
            'data-display-mode': value,
            onClick: () => chooseDisplayMode(value),
            style: {
              appearance: 'none',
              border: '1px solid currentColor',
              borderRadius: '999px',
              padding: '4px 12px',
              background: displayMode === value ? 'rgba(196,148,43,0.24)' : 'transparent',
              color: 'inherit',
              font: 'inherit',
              fontSize: '13px',
              cursor: 'pointer',
              opacity: displayMode === value ? 1 : 0.78,
            },
          }, t(labelKey)))),
          h('p', {
            style: { margin: '10px 0 0', fontSize: '12px', lineHeight: 1.6, opacity: 0.7 },
          }, t('settings.hint')))
        }

        ctx.effect(() => ctx.locale.register(LOCALE_NS, MESSAGES), 'naiwa-pet: locale')
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'naiwa-pet',
          order: 50,
        }, PetOverlay))
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'naiwa-pet-display-position',
          order: 45,
          label: () => ctx.locale.bind(LOCALE_NS)('settings.nav'),
          inject: () => ({ t: ctx.locale.bind(LOCALE_NS) }),
        }, PetSettingsSection))
      },
    }
  },
})
