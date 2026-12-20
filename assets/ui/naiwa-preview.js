/* Standalone preview controller. Uses the same naiwa-core.js and scoped CSS as the DSH Client plugin. */
(function initNaiwaPetPreview() {
  'use strict'

  var core = window.NaiwaPetCore
  if (!core) {
    document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif;">naiwa-core.js 未能加载，请确认 assets/ui/naiwa-core.js 存在。</p>'
    return
  }

  var remoteBridge = window.naiwaPetDesktop && window.naiwaPetDesktop.isDesktopHelper
    ? window.naiwaPetDesktop
    : null
  var REMOTE = Boolean(remoteBridge)
  // Each desktop helper BrowserWindow has its own layer role. Non-helper
  // preview and direct preview.html have no role and render everything.
  var remoteLayer = REMOTE ? (new URLSearchParams(window.location.search).get('layer') || '') : ''
  if (REMOTE && remoteLayer) document.documentElement.setAttribute('data-naiwa-layer', remoteLayer)
  var ASSET_BASE = 'assets/'
  var STORAGE_KEY = core.STORAGE_KEY_PREVIEW
  var PROMPTS = { summary: '总结当前进度', failure: '检查报错', next: '继续下一步' }
  var STATE_LABELS = {
    idle: '待机',
    thinking: '思考中',
    working: '工作中',
    waiting: '等待确认',
    success: '完成',
    error: '异常',
    sleeping: '休息中',
  }
  var CYCLE_STATES = ['idle', 'thinking', 'working', 'waiting', 'success', 'error']
  var MAX_LOG_ENTRIES = 40

  var $ = function (id) { return document.getElementById(id) }
  function make(tag, attrs, children) {
    var node = document.createElement(tag)
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key]
        if (value === undefined || value === null) return
        if (key === 'className') node.className = value
        else if (key === 'text') node.textContent = value
        else if (key === 'onClick') node.addEventListener('click', value)
        else if (key === 'onChange') node.addEventListener('change', value)
        else if (key === 'onInput') node.addEventListener('input', value)
        else if (key === 'checked' || key === 'hidden' || key === 'disabled' || key === 'draggable') node[key] = Boolean(value)
        else if (key === 'dataset') Object.assign(node.dataset, value)
        else if (key === 'style') Object.assign(node.style, value)
        else if (value === false) return
        else node.setAttribute(key, value === true ? '' : String(value))
      })
    }
    if (Array.isArray(children)) {
      children.forEach(function (child) {
        if (child === undefined || child === null) return
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child)
      })
    } else if (children !== undefined && children !== null) {
      node.appendChild(typeof children === 'string' ? document.createTextNode(children) : children)
    }
    return node
  }

  var scope = $('naiwa-preview-scope')
  var robot = $('robot')
  var shellEl = $('naiwa_shell')
  var uiEl = $('naiwa-ui')
  var bodyEl = $('naiwa-body')
  var balloon = $('robot_balloon')
  var speech = $('robot_speech')
  var menuBubble = $('naiwa-menu-bubble')
  var menuContent = $('naiwa-menu-content')
  var menuClose = $('naiwa-menu-close')
  var voiceBtn = $('naiwa_voice')
  var badge = $('naiwa-badge')
  var panel = $('naiwa-panel')
  var dockEl = document.querySelector('.naiwa-dock')
  var dockGrip = $('naiwa-dock-grip')

  var dock = {
    panel: $('naiwa-dock-panel'),
    menu: $('naiwa-dock-menu'),
    bubble: $('naiwa-dock-bubble'),
    voice: $('naiwa-dock-voice'),
    roll: $('naiwa-dock-roll'),
    robot: $('naiwa-dock-robot'),
    robotIcon: $('naiwa-dock-robot-icon'),
    robotLabel: $('naiwa-dock-robot-label'),
  }

  var debug = {
    skinSelect: $('naiwa-preview-skin'),
    skinReadout: $('naiwa-preview-skin-readout'),
    openPanel: $('naiwa-preview-open-panel'),
    balloon: $('naiwa-preview-balloon'),
    voice: $('naiwa-preview-voice'),
    rolling: $('naiwa-preview-rolling'),
    status: $('naiwa-preview-status'),
    hidden: $('naiwa-preview-hidden'),
    forceStatic: $('naiwa-preview-force-static'),
    autoCycle: $('naiwa-preview-auto-cycle'),
    sleep: $('naiwa-preview-sleep'),
    momo: $('naiwa-preview-momo'),
    randomLine: $('naiwa-preview-random-line'),
    resetPos: $('naiwa-preview-reset-pos'),
    resetSettings: $('naiwa-preview-reset-settings'),
    volume: $('naiwa-preview-volume'),
    scale: $('naiwa-preview-scale'),
    volumeValue: $('naiwa-preview-volume-value'),
    scaleValue: $('naiwa-preview-scale-value'),
    bubbleScale: $('naiwa-preview-bubble-scale'),
    bubbleScaleValue: $('naiwa-preview-bubble-scale-value'),
    rollDistance: $('naiwa-preview-roll-distance'),
    rollDistanceValue: $('naiwa-preview-roll-distance-value'),
    lookReadout: $('naiwa-preview-look-readout'),
    lines: $('naiwa-preview-lines'),
    resetDrag: $('naiwa-preview-reset-drag'),
    stateReadout: $('naiwa-preview-state-readout'),
    effectiveTheme: $('naiwa-preview-effective-theme'),
    engine: $('naiwa-preview-engine'),
    live2dState: $('naiwa-preview-live2d-state'),
    log: $('naiwa-preview-log'),
  }

  var stateButtons = Array.prototype.slice.call(document.querySelectorAll('[data-preview-state]'))
  var themeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-preview-theme]'))

  var settings = REMOTE ? core.normalizeSettings(core.DEFAULT_SETTINGS) : core.loadSettings(STORAGE_KEY)
  var LINEBOOK_KEY = STORAGE_KEY + core.LINEBOOK_SUFFIX
  var lineBook = REMOTE ? core.emptyLineBook() : core.loadLineBook(LINEBOOK_KEY)
  var lineSelector = core.createLineSelector()
  var previewState = 'idle'
  var themeMode = 'light'
  var systemTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  var forceStatic = false
  var autoCycle = false
  var autoCycleTimer = null
  var sleeping = false
  var menuOpen = false
  var panelOpen = false
  var currentLine = nextIdleLine()
  var live2dStatus = 'static'
  var live2d = null
  var live2dToken = 0
  var lastRollOffsetX = 0
  var idleRotationTimer = null
  var localVoiceTimer = null
  var idleSince = Date.now()
  var bubblePulse = false
  var bubblePulseTimer = null
  var dragCleanup = null
  var bubbleDragCleanup = null
  var dockDragCleanup = null
  var lineEditorHandle = null
  var overlayDrag = null
  var dockDrag = null
  var voice = core.createVoicePlayer(ASSET_BASE, settings.volume)
  window.addEventListener('pagehide', voice.stop)
  var remoteSnapshot = null
  var remoteHostTheme = 'light'
  var remoteSuspendUntil = 0
  var remoteSeenText = ''
  var remotePollTimer = null
  var remoteWindowKey = ''
  var remoteViewport = null
  var helperWindowBounds = null
  var helperFitRaf = null
  var helperFitTimer = null
  var remoteVisible = false
  var remoteInteractive = false
  var helperPointerDown = false
  var helperSuppressed = false
  var systemPaused = false
  var systemChangedAt = 0
  var fullscreenActive = false
  var remoteIdleTimer = null
  var remoteVoiceTimer = null
  var remoteLineDueAt = null
  var remoteVoiceDueAt = null
  var remoteAwaitTimers = true
  var pendingAutoAdvance = false
  var remoteInitialized = false
  var remoteReadySent = false
  var lastDragSyncAt = 0
  var remoteUiSig = ''
  var applyingRemoteUi = false
  var dialogIntent = { lineEditor: false }
  var menuGreetingEditing = false
  var menuGreetingDraft = ''
  var lastMenuDragEndAt = 0
  // Last semantic DOM content rendered for these native overlays. Snapshot
  // updates (especially a new idle line) call renderAll frequently; keep the
  // actual nodes while their input state is unchanged so focus, caret, scroll
  // position and an in-progress range drag are not destroyed mid-interaction.
  var menuRenderSignature = ''
  var panelRenderSignature = ''

  function nextIdleLine() {
    return lineSelector.idle(lineBook)
  }

  function nextPhaseLine(state) {
    return lineSelector.phase(state, mockProjectionFor(state), lineBook, currentLine)
  }

  function sendRemoteCommand(command) {
    if (!REMOTE || !remoteBridge) return
    try {
      fetch('/naiwa-pet/desktop-command', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-naiwa-pet-desktop': '1' },
        body: JSON.stringify(command),
        cache: 'no-store',
      }).catch(function () { /* Host may be shutting down */ })
    } catch (error) { /* ignore network failure */ }
  }

  function remoteAction(action, extra) {
    if (!REMOTE) return
    var command = { kind: 'action', action: action }
    // Gestures originate in one window (model or menu). The Client still
    // changes the line and animation, even if it receives the event late.
    if ((action === 'nextLine' || action === 'momo') && core.isDesktopDisplay(settings.displayMode)) {
      command.voiceHandled = true
      if (!helperSuppressed && settings.voice && !settings.hidden) {
        voice.play(action === 'momo' ? 'pat' : 'tap')
      }
    }
    if (extra) Object.keys(extra).forEach(function (key) { command[key] = extra[key] })
    sendRemoteCommand(command)
  }

  function suspendRemoteSnapshots() {
    if (REMOTE) remoteSuspendUntil = Date.now() + 1400
  }

  function persistLineBook() {
    if (REMOTE) {
      suspendRemoteSnapshots()
      sendRemoteCommand({ kind: 'lineBook', lineBook: core.normalizeLineBook(lineBook) })
      return
    }
    core.saveLineBook(LINEBOOK_KEY, lineBook)
  }

  function applyLineEditorSettings(patch) {
    settings = core.normalizeSettings(Object.assign({}, settings, patch))
    persist()
    renderAll()
  }

  function openLineEditor() {
    if (REMOTE) {
      dialogIntent.lineEditor = true
      wake()
      renderAll()
      return
    }
    panelOpen = false
    wake()
    var editor = window.NaiwaLineEditor
    if (!editor || typeof editor.open !== 'function') {
      currentLine = '语句编辑器暂时不可用，请刷新页面后再试。'
      pulseBubble()
      renderAll()
      return
    }
    if (lineEditorHandle) {
      try { lineEditorHandle.close() } catch (error) { /* ignore */ }
      lineEditorHandle = null
    }
    lineEditorHandle = editor.open({
      book: lineBook,
      locale: 'zh',
      settings: settings,
      hostTheme: currentEffectiveTheme(),
      onSettingsChange: applyLineEditorSettings,
      onChange: function (nextBook) {
        lineBook = core.normalizeLineBook(nextBook)
        persistLineBook()
      },
      onClose: function () {
        lineEditorHandle = null
        log('关闭语句编辑器')
        renderAll()
      },
      onMove: function () {
        if (REMOTE) scheduleRemoteWindowFit()
      },
    })
    log('打开语句编辑器')
    renderAll()
  }

  function launchLineEditorWindow() {
    var editor = window.NaiwaLineEditor
    if (!editor || typeof editor.open !== 'function' || lineEditorHandle) return
    lineEditorHandle = editor.open({
      book: lineBook,
      locale: 'zh',
      settings: settings,
      hostTheme: currentEffectiveTheme(),
      onSettingsChange: applyLineEditorSettings,
      onChange: function (nextBook) {
        lineBook = core.normalizeLineBook(nextBook)
        persistLineBook()
      },
      onClose: function () {
        lineEditorHandle = null
        dialogIntent.lineEditor = false
        renderAll()
      },
      onMove: function () {
        scheduleRemoteWindowFit()
      },
    })
  }

  function applyRemoteDialogIntent() {
    if (!REMOTE) return
    if (remoteLayer === 'lineEditor') {
      if (dialogIntent.lineEditor && !lineEditorHandle) launchLineEditorWindow()
      else if (!dialogIntent.lineEditor && lineEditorHandle) {
        var closingLine = lineEditorHandle
        lineEditorHandle = null
        try { closingLine.close() } catch (error) { /* ignore */ }
      }
    }
  }

  function persist() {
    if (REMOTE) {
      suspendRemoteSnapshots()
      var normalized = core.normalizeSettings(settings)
      sendRemoteCommand({ kind: 'settings', settings: normalized })
      // Relay discrete UI changes to the other helper windows right away.
      // Skip while dragging (throttled live sync already runs separately).
      if (!remoteBusyForSnapshot() && typeof remoteBridge.sendSettings === 'function') {
        try { remoteBridge.sendSettings(normalized) } catch (error) { /* host closed */ }
      }
      return
    }
    core.saveSettings(STORAGE_KEY, settings)
  }

  // In `both` mode the DSH page also renders the speech bubble, menu and dock
  // behind the helper windows. While a helper window is being dragged, send
  // its new offset to the Client at ~30 Hz so that layer moves in lockstep
  // instead of leaving a stale ghost copy at the old position until drop.
  function syncDragToClient() {
    if (!REMOTE) return
    var now = Date.now()
    if (now - lastDragSyncAt < 16) return
    lastDragSyncAt = now
    persist()
  }

  function pulseBubble() {
    bubblePulse = true
    if (bubblePulseTimer !== null) clearTimeout(bubblePulseTimer)
    bubblePulseTimer = setTimeout(function () {
      bubblePulseTimer = null
      bubblePulse = false
      renderAll()
    }, 4500)
  }

  function clearBubblePulse() {
    if (bubblePulseTimer !== null) {
      clearTimeout(bubblePulseTimer)
      bubblePulseTimer = null
    }
    bubblePulse = false
  }

  function log(message) {
    if (!debug.log) return
    var now = new Date()
    var time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
      + ':' + String(now.getSeconds()).padStart(2, '0')
    var item = document.createElement('li')
    item.textContent = time + ' ' + message
    debug.log.appendChild(item)
    while (debug.log.children.length > MAX_LOG_ENTRIES) debug.log.removeChild(debug.log.firstElementChild)
    debug.log.scrollTop = debug.log.scrollHeight
  }

  function hostTheme() {
    if (REMOTE && remoteSnapshot) return remoteHostTheme
    return themeMode === 'auto' ? systemTheme : themeMode
  }

  function currentShell() {
    return core.shellById(settings.shell) || core.SHELLS[0]
  }

  function currentEffectiveTheme() {
    return core.resolveTheme(currentShell(), hostTheme())
  }

  function mockProjectionFor(state) {
    var now = Date.now()
    var emptyTokens = { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 }
    var activeTokens = { input: 12400, output: 2300, total: 14700, cacheRead: 3200, cacheWrite: 0 }
    var base = {
      phase: 'idle',
      tools: [],
      turn: 1,
      step: 1,
      turnStartedAt: now - 12000,
      endedAt: null,
      durationMs: null,
      tokens: emptyTokens,
      error: null,
      updatedAt: now,
      seq: 1,
    }
    if (state === 'thinking') {
      return Object.assign({}, base, { phase: 'thinking', tokens: activeTokens })
    }
    if (state === 'working') {
      return Object.assign({}, base, {
        phase: 'working',
        tools: [{ id: 'demo-tool', name: 'pwsh' }],
        tokens: activeTokens,
      })
    }
    if (state === 'waiting') {
      return Object.assign({}, base, {
        phase: 'working',
        tools: [{ id: 'demo-ask', name: 'ask_user_question' }],
        tokens: activeTokens,
      })
    }
    if (state === 'success') {
      return Object.assign({}, base, {
        phase: 'success',
        endedAt: now,
        durationMs: 12400,
        tokens: activeTokens,
      })
    }
    if (state === 'error') {
      return Object.assign({}, base, {
        phase: 'error',
        endedAt: now,
        durationMs: 9800,
        tokens: { input: 8000, output: 1200, total: 9200, cacheRead: 0, cacheWrite: 0 },
        error: { code: 'DEMO_ERROR', message: '命令执行失败 (exit 1)' },
      })
    }
    return base
  }

  function toolTextFor(state) {
    if (state !== 'working' && state !== 'waiting') return ''
    return core.toolLabel(mockProjectionFor(state))
  }

  function statusChips() {
    if (!settings.showStatus) return []
    if (REMOTE) {
      return remoteSnapshot && Array.isArray(remoteSnapshot.statusChips)
        ? remoteSnapshot.statusChips.slice()
        : []
    }
    var stateKey = sleeping && previewState === 'idle' ? 'sleeping' : previewState
    var chips = ['状态：' + STATE_LABELS[stateKey]]
    if (previewState !== 'idle') {
      var projection = mockProjectionFor(previewState)
      var toolText = core.toolLabel(projection)
      if (toolText) chips.push('工具：' + toolText)
      if (projection.durationMs != null) chips.push('耗时 ' + core.formatDuration(projection.durationMs))
      var total = core.tokenTotal(projection.tokens)
      if (total > 0) chips.push('Tokens ' + core.formatTokens(total))
    }
    return chips
  }

  function badgeText() {
    if (sleeping && previewState === 'idle') return STATE_LABELS.sleeping
    if (previewState === 'working') {
      var tool = toolTextFor(previewState)
      return STATE_LABELS.working + (tool ? ' · ' + tool : '')
    }
    return STATE_LABELS[previewState]
  }

  // ------------------------------------------------------------- speech ----

  function makeRangeControl(label, value, min, max, step, onSet, formatValue) {
    var format = formatValue || function (v) { return v + '%' }
    var valueEl = make('span', { className: 'naiwa-menu-value', text: format(value) })
    var input = make('input', {
      className: 'naiwa-menu-range',
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
      'aria-label': label,
      onInput: function (event) {
        var next = Number(event.target.value)
        onSet(next)
        valueEl.textContent = format(next)
        // The current menu DOM already reflects this local slider change.
        // Record it so the next peer/snapshot render does not replace the
        // slider while the pointer is still dragging it.
        if (menuOpen) menuRenderSignature = menuRenderSignatureNow()
      },
    })
    return make('label', { className: 'naiwa-menu-control', 'data-no-drag': '1' }, [
      make('span', { className: 'naiwa-menu-control-label', text: label }),
      input,
      valueEl,
    ])
  }

  function applyScale() {
    scope.style.setProperty('--naiwa-model-scale', String(settings.scale))
    scope.style.setProperty('--naiwa-bubble-scale', String(settings.bubbleScale))
    if (debug.scale) debug.scale.value = String(Math.round(settings.scale * 100))
    if (debug.scaleValue) debug.scaleValue.textContent = Math.round(settings.scale * 100) + '%'
    if (debug.bubbleScale) debug.bubbleScale.value = String(Math.round(settings.bubbleScale * 100))
    if (debug.bubbleScaleValue) debug.bubbleScaleValue.textContent = Math.round(settings.bubbleScale * 100) + '%'
    if (debug.lookReadout) debug.lookReadout.textContent = Math.round(settings.scale * 100) + '%'
  }

  function setPreviewDisplayMode(mode) {
    var previousMode = settings.displayMode
    settings.displayMode = core.normalizeDisplayMode(mode)
    closeOverlaysForDisplayMode(previousMode, settings.displayMode)
    persist()
    var labels = { web: '仅 DSH 内部显示', both: 'DSH 内外均显示' }
    log('显示位置：' + labels[settings.displayMode] + '（预览仅保存选择）')
    renderAll()
  }

  function closeOverlaysForDisplayMode(previousMode, nextMode) {
    // Choosing "inside DSH only" is a way back to the page-owned surface.
    // If this click came from the floating helper menu while another app was
    // active, leaving menuOpen=true would keep the always-on-top menu window
    // on the desktop even though model/bubble/dock modes are now `web`.
    // Dismiss the transient menu/panel immediately; an already-open statement
    // editor remains independent as before.
    if (previousMode !== 'web' && nextMode === 'web') {
      menuOpen = false
      panelOpen = false
      menuGreetingEditing = false
      return true
    }
    return false
  }

  function beginMenuGreetingEdit() {
    if (menuGreetingEditing) return
    menuGreetingDraft = settings.menuGreeting
    menuGreetingEditing = true
    renderAll()
    setTimeout(function () {
      var input = menuContent && menuContent.querySelector('.naiwa-menu-greeting-input')
      if (input) { input.focus(); input.select() }
    }, 0)
  }

  function finishMenuGreetingEdit(save) {
    if (save) {
      settings.menuGreeting = core.normalizeMenuGreeting(menuGreetingDraft)
      persist()
    }
    menuGreetingEditing = false
    renderAll()
  }

  function setVoiceVolume(value) {
    var wasMuted = settings.volume === 0
    settings.volume = core.normalizeVolume(value)
    voice.setVolume(settings.volume)
    if (!REMOTE && wasMuted && settings.volume > 0 && settings.voice) wake()
    persist()
  }

  function toggleVoice() {
    settings.voice = !settings.voice
    if (!settings.voice) voice.stop()
    else if (!REMOTE) {
      if (settings.volume > 0) wake()
      resetLocalVoiceTimer()
    }
    persist()
    log(settings.voice ? '打开语音' : '关闭语音')
    renderAll()
  }

  function toggleRolling() {
    settings.rolling = !settings.rolling
    if (settings.rolling) wake()
    persist()
    log(settings.rolling ? '开启滚动模式' : '关闭滚动模式')
    syncRolling()
    scheduleRemoteWindowFit()
    renderAll()
  }

  function currentRollBounds() {
    if (typeof core.computeRollBounds !== 'function') return { minX: -101, maxX: 55 }
    var rect = robot ? robot.getBoundingClientRect() : null
    var localRect = rect && rect.width > 0
      ? { left: rect.left - remoteOffsetX(), right: rect.right - remoteOffsetX(), width: rect.width }
      : null
    return core.computeRollBounds(localRect, viewportWidth(), settings.scale, settings.rollDistance)
  }

  function syncRolling() {
    if (robot) robot.dataset.rolling = settings.rolling ? 'true' : 'false'
    if (!live2d || live2dStatus !== 'ready') {
      lastRollOffsetX = 0
      if (bodyEl) bodyEl.style.setProperty('--naiwa-roll-x', '0px')
      return
    }
    var bounds = currentRollBounds()
    if (typeof live2d.setRollBounds === 'function') live2d.setRollBounds(bounds.minX, bounds.maxX)
    if (typeof live2d.setRolling === 'function') live2d.setRolling(settings.rolling === true)
  }

  function makeRollingSwitch() {
    return make('div', { className: 'naiwa-menu-switch-row', 'data-no-drag': '1' }, [
      make('span', { className: 'naiwa-menu-control-label', text: '滚动模式' }),
      make('button', {
        type: 'button',
        className: 'naiwa-menu-switch',
        role: 'switch',
        'aria-checked': settings.rolling ? 'true' : 'false',
        'aria-label': '滚动模式',
        title: settings.rolling ? '滚动模式已开启，点击停止' : '滚动模式已关闭，点击开启',
        onClick: toggleRolling,
      }),
    ])
  }

  function makeVoiceSwitch() {
    return make('div', { className: 'naiwa-menu-switch-row', 'data-no-drag': '1' }, [
      make('span', { className: 'naiwa-menu-control-label', text: '启用语音' }),
      make('button', {
        type: 'button',
        className: 'naiwa-menu-switch',
        role: 'switch',
        'aria-checked': settings.voice ? 'true' : 'false',
        'aria-label': '启用语音',
        title: settings.voice ? '语音已开启，点击关闭' : '语音已关闭，点击启用',
        onClick: toggleVoice,
      }),
    ])
  }

  function menuRenderSignatureNow() {
    return JSON.stringify([
      menuGreetingEditing ? 1 : 0,
      settings.hidden,
      settings.menuGreeting,
      settings.volume,
      settings.voice,
      settings.scale,
      settings.bubbleScale,
      settings.lineDwellSeconds,
      settings.voiceDwellSeconds,
      settings.showStatus,
      settings.displayMode,
      settings.rolling,
      settings.rollDistance,
    ])
  }

  function renderSpeech() {
    if (!speech) return
    var children = [make('div', { className: 'naiwa-speech', text: currentLine })]
    if (settings.showStatus) {
      var chips = statusChips()
      if (chips.length > 0) {
        var meta = make('div', { className: 'naiwa-bubble-meta' }, chips.map(function (chip) {
          return make('span', { className: 'naiwa-status-chip', text: chip })
        }))
        if (settings.statusNote) {
          meta.appendChild(make('span', {
            className: 'naiwa-status-note',
            text: settings.statusNote,
            style: settings.statusNoteColor ? { color: settings.statusNoteColor } : undefined,
          }))
        }
        children.push(meta)
      }
    }
    speech.replaceChildren.apply(speech, children)

    if (!menuContent) return
    if (!menuOpen) {
      menuGreetingEditing = false
      menuRenderSignature = ''
      menuContent.replaceChildren()
      return
    }
    // While the greeting editor has focus, keep its DOM (and caret) intact
    // across otherwise-harmless renderAll callbacks.
    if (menuGreetingEditing && menuContent.querySelector('.naiwa-menu-intro-editor')) return
    var nextMenuSignature = menuRenderSignatureNow()
    if (nextMenuSignature === menuRenderSignature) return
    menuRenderSignature = nextMenuSignature
    menuContent.replaceChildren()

    function section(title) {
      return make('div', { className: 'naiwa-menu-section-title', text: title })
    }
    var menuChildren = []
    if (menuGreetingEditing) {
      var greetingInput = make('input', {
        type: 'text', className: 'naiwa-menu-greeting-input', maxLength: core.MENU_GREETING_MAX,
        placeholder: '输入菜单顶部的文字',
        'aria-label': '菜单顶部文字',
      })
      greetingInput.value = menuGreetingDraft
      greetingInput.addEventListener('input', function () { menuGreetingDraft = greetingInput.value })
      greetingInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); finishMenuGreetingEdit(true) }
        else if (event.key === 'Escape') { event.preventDefault(); finishMenuGreetingEdit(false) }
      })
      var greetingSave = make('button', { type: 'button', className: 'naiwa-menu-greeting-button', text: '保存', onClick: function () { finishMenuGreetingEdit(true) } })
      var greetingCancel = make('button', { type: 'button', className: 'naiwa-menu-greeting-button', text: '取消', onClick: function () { finishMenuGreetingEdit(false) } })
      menuChildren.push(make('div', { className: 'naiwa-menu-intro naiwa-menu-intro-editor' }, [greetingInput, greetingSave, greetingCancel]))
    } else {
      menuChildren.push(make('p', {
        className: 'naiwa-menu-intro', title: '点击修改菜单顶部的这句话',
        onClick: function () {
          if (Date.now() - lastMenuDragEndAt < 250) return
          beginMenuGreetingEdit()
        },
      }, [
        make('span', { className: 'naiwa-menu-dragmark', 'aria-hidden': 'true', text: '⋮⋮ ' }),
        settings.menuGreeting,
      ]))
    }
    var controls = make('div', { className: 'naiwa-menu-controls', 'data-no-drag': '1' })
    controls.appendChild(section('外观'))
    controls.appendChild(makeRangeControl('模型大小', Math.round(settings.scale * 100), Math.round(core.SCALE_MIN * 100), Math.round(core.SCALE_MAX * 100), 5, function (value) {
      settings.scale = core.normalizeScale(value / 100)
      persist()
      applyScale()
      if (debug.scale) debug.scale.value = String(Math.round(settings.scale * 100))
      if (debug.scaleValue) debug.scaleValue.textContent = Math.round(settings.scale * 100) + '%'
    }))
    controls.appendChild(makeRangeControl('对话框大小', Math.round(settings.bubbleScale * 100), Math.round(core.SCALE_MIN * 100), Math.round(core.SCALE_MAX * 100), 5, function (value) {
      settings.bubbleScale = core.normalizeScale(value / 100)
      persist()
      applyScale()
    }))
    controls.appendChild(makeRollingSwitch())
    controls.appendChild(makeRangeControl('滚动距离', settings.rollDistance, core.ROLL_DISTANCE_MIN, core.ROLL_DISTANCE_MAX, 10, function (value) {
      settings.rollDistance = core.normalizeRollDistance(value)
      persist()
      syncRolling()
      scheduleRemoteWindowFit()
      if (debug.rollDistance) debug.rollDistance.value = String(settings.rollDistance)
      if (debug.rollDistanceValue) debug.rollDistanceValue.textContent = settings.rollDistance + ' px'
    }, function (value) { return value + ' px' }))
    controls.appendChild(make('div', { className: 'naiwa-menu-button-row' }, [
      make('button', { type: 'button', className: 'naiwa-menu-action-button', text: '创建自己的语句', onClick: openLineEditor }),
    ]))
    controls.appendChild(section('播放与显示'))
    controls.appendChild(makeVoiceSwitch())
    controls.appendChild(makeRangeControl('语音音量', settings.volume, 0, 100, 5, function (value) {
      setVoiceVolume(value)
      if (debug.volume) debug.volume.value = String(settings.volume)
      if (debug.volumeValue) debug.volumeValue.textContent = settings.volume + '%'
    }))
    controls.appendChild(makeRangeControl('语句间隔', settings.lineDwellSeconds, core.LINE_DWELL_MIN, core.LINE_DWELL_MAX, 1, function (value) {
      settings.lineDwellSeconds = core.normalizeLineDwell(value)
      persist()
      if (REMOTE) armIdleTimers()
      else resetLocalLineTimer()
    }, function (value) { return value + ' 秒' }))
    controls.appendChild(makeRangeControl('语音间隔', settings.voiceDwellSeconds, core.LINE_DWELL_MIN, core.LINE_DWELL_MAX, 1, function (value) {
      settings.voiceDwellSeconds = core.normalizeLineDwell(value)
      persist()
      if (REMOTE) armIdleTimers()
      else resetLocalVoiceTimer()
    }, function (value) { return value + ' 秒' }))
    controls.appendChild(make('div', { className: 'naiwa-menu-modes' }, [
      make('span', { className: 'naiwa-menu-control-label', text: '显示位置' }),
    ].concat([
      ['web', '仅 DSH 内部显示'],
      ['both', 'DSH 内外均显示'],
    ].map(function (entry) {
      return make('button', {
        type: 'button',
        className: 'naiwa-menu-mode' + (settings.displayMode === entry[0] ? ' is-active' : ''),
        'aria-pressed': settings.displayMode === entry[0] ? 'true' : 'false',
        text: entry[1],
        onClick: function () { setPreviewDisplayMode(entry[0]) },
      })
    }))))
    controls.appendChild(make('p', { className: 'naiwa-menu-hint', text: '仅 DSH 内部显示时主菜单始终可用；DSH 内外均显示时额外启用桌面助手窗口。' }))
    menuChildren.push(controls)
    menuChildren.push(section('快捷操作'))
    var list = make('ul', { className: 'naiwa-menu' })
    var entries = [
      { symbol: '◇', label: '摸摸头', action: momo },
      { separator: true },
      { symbol: '◇', label: '总结当前进度', action: function () { sendPreset(PROMPTS.summary) } },
      { symbol: '◆', label: '检查报错', action: function () { sendPreset(PROMPTS.failure) } },
      { symbol: '◇', label: '继续下一步', action: function () { sendPreset(PROMPTS.next) } },
      { separator: true },
      {
        symbol: '◆',
        label: '状态信息：' + (settings.showStatus ? '显示' : '隐藏'),
        action: function () {
          settings.showStatus = !settings.showStatus
          persist()
          renderAll()
        },
      },
      { symbol: '◆', label: '返回', action: closeMenu },
    ]
    entries.forEach(function (entry) {
      if (entry.separator) {
        list.appendChild(make('li', null, make('hr', { className: 'board' })))
        return
      }
      list.appendChild(make('li', null, [
        make('span', { className: 'naiwa-symbol', text: entry.symbol }),
        make('a', {
          href: '#',
          className: 'nav',
          onClick: function (event) {
            event.preventDefault()
            entry.action()
          },
        }, entry.label),
      ]))
    })
    menuChildren.push(list)
    menuContent.replaceChildren.apply(menuContent, menuChildren)
  }

  function renderBadge() {
    if (!badge) return
    var visible = !settings.hidden && (previewState !== 'idle' || (sleeping && previewState === 'idle'))
    badge.hidden = !visible
    if (!visible) return
    var phase = sleeping && previewState === 'idle' ? 'sleeping' : previewState
    var label = badgeText()
    badge.dataset.phase = phase
    badge.title = label
    badge.textContent = label
  }

  // ------------------------------------------------------------- panel -----

  function renderPanel() {
    if (!panel) return
    var show = panelOpen
    panel.hidden = !show
    if (!show) {
      panel.replaceChildren()
      panelRenderSignature = ''
      return
    }
    var shell = currentShell()
    var engineKey = engineKeyNow()
    var nextPanelSignature = JSON.stringify([shell.id, engineKey, settings.showStatus])
    // A new idle line must not rebuild the skin picker (or its open checkbox)
    // while the user is looking at it. Only re-render when its content differs.
    if (nextPanelSignature === panelRenderSignature) return
    panelRenderSignature = nextPanelSignature
    // renderAll() rebuilds the skin list after a model is picked. Keep the
    // picker's current scroll position instead of jumping back to the top.
    var previousGrid = panel.querySelector('.naiwa-skin-grid')
    var previousScrollTop = previousGrid ? previousGrid.scrollTop : 0
    var previousScrollLeft = previousGrid ? previousGrid.scrollLeft : 0
    var grid = make('div', { className: 'naiwa-skin-grid' })
    core.SHELLS.forEach(function (item) {
      grid.appendChild(make('button', {
        type: 'button',
        className: 'naiwa-skin' + (item.id === shell.id ? ' is-selected' : ''),
        'aria-pressed': item.id === shell.id ? 'true' : 'false',
        title: core.shellLabel(item, 'zh'),
        onClick: function () { selectShell(item.id) },
      }, [
        item.engine === 'live2d' ? make('span', { className: 'naiwa-skin-tag', text: '实时绑定' }) : null,
        make('img', { src: ASSET_BASE + item.thumb, alt: '', draggable: false }),
        make('span', { className: 'naiwa-skin-name', text: core.shellLabel(item, 'zh').split(' · ').pop() }),
      ]))
    })
    var footer = make('div', { className: 'naiwa-panel-footer' }, [
      make('label', { className: 'naiwa-toggle' }, [
        make('input', {
          type: 'checkbox',
          checked: settings.showStatus,
          onChange: function (event) {
            settings.showStatus = event.target.checked
            persist()
            renderAll()
          },
        }),
        make('span', { text: '气泡内显示状态信息' }),
      ]),
      make('button', {
        type: 'button',
        className: 'naiwa-link-button',
        text: '重置位置',
        onClick: resetPosition,
      }),
      make('span', { className: 'naiwa-panel-engine', text: '当前舞台：' + engineLabel(engineKey) }),
    ])
    panel.replaceChildren(
      make('div', { className: 'naiwa-panel-header' }, [
        make('span', { text: '外观与主题' }),
        make('button', {
          type: 'button',
          className: 'naiwa-panel-close',
          text: '×',
          title: '关闭',
          'aria-label': '关闭',
          onClick: function () { panelOpen = false; renderAll() },
        }),
      ]),
      make('p', { className: 'naiwa-panel-hint', text: '选择亮色或暖夜灯实时绑定皮肤。舞台加载失败时会自动回退为静态立绘。' }),
      grid,
      footer,
    )
    var nextGrid = panel.querySelector('.naiwa-skin-grid')
    if (nextGrid) {
      if (previousScrollTop > 0) nextGrid.scrollTop = previousScrollTop
      if (previousScrollLeft > 0) nextGrid.scrollLeft = previousScrollLeft
    }
  }

  // ----------------------------------------------------------- readouts ----

  function engineKeyNow() {
    var shell = currentShell()
    if (shell.engine !== 'live2d') return 'static'
    if (live2dStatus === 'ready') return 'live2d'
    if (live2dStatus === 'loading') return 'loading'
    if (live2dStatus === 'fallback') return 'fallback'
    return 'static'
  }

  function engineLabel(key) {
    return { live2d: '动态舞台', static: '静态奶蛋', loading: '动态舞台加载中…', fallback: '静态奶蛋回退' }[key] || key
  }

  function syncControls() {
    if (debug.skinSelect) debug.skinSelect.value = String(settings.shell)
    if (debug.skinReadout) {
      var shell = currentShell()
      debug.skinReadout.textContent = '#' + shell.id + ' · ' + core.shellLabel(shell, 'zh')
    }
    if (debug.balloon) debug.balloon.checked = settings.balloon
    if (debug.voice) debug.voice.checked = settings.voice
    if (debug.rolling) debug.rolling.checked = settings.rolling
    if (debug.volume) debug.volume.value = String(settings.volume)
    if (debug.volumeValue) debug.volumeValue.textContent = settings.volume + '%'
    if (debug.rollDistance) debug.rollDistance.value = String(settings.rollDistance)
    if (debug.rollDistanceValue) debug.rollDistanceValue.textContent = settings.rollDistance + ' px'
    if (debug.status) debug.status.checked = settings.showStatus
    if (debug.hidden) debug.hidden.checked = settings.hidden
    if (debug.forceStatic) debug.forceStatic.checked = forceStatic
    if (debug.autoCycle) debug.autoCycle.checked = autoCycle
    if (debug.sleep) debug.sleep.checked = sleeping
    if (debug.stateReadout) debug.stateReadout.textContent = previewState
    if (debug.engine) debug.engine.textContent = engineKeyNow()
    if (debug.live2dState) debug.live2dState.textContent = live2dStatus
    if (debug.effectiveTheme) debug.effectiveTheme.textContent = 'effective: ' + currentEffectiveTheme()
    applyScale()

    stateButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', button.getAttribute('data-preview-state') === previewState ? 'true' : 'false')
    })
    themeButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', button.getAttribute('data-preview-theme') === themeMode ? 'true' : 'false')
    })

    if (dock.panel) {
      dock.panel.classList.toggle('is-open', panelOpen)
      dock.panel.setAttribute('aria-expanded', panelOpen ? 'true' : 'false')
    }
    if (dock.menu) {
      dock.menu.disabled = settings.hidden
      dock.menu.classList.toggle('is-open', menuOpen)
      dock.menu.setAttribute('aria-expanded', menuOpen ? 'true' : 'false')
    }
    if (dock.bubble) {
      dock.bubble.classList.toggle('is-off', !settings.balloon)
      dock.bubble.setAttribute('aria-pressed', settings.balloon ? 'true' : 'false')
      var bubbleTitle = settings.balloon ? '隐藏气泡' : '显示气泡'
      dock.bubble.title = bubbleTitle
      dock.bubble.setAttribute('aria-label', bubbleTitle)
    }
    if (dock.voice) {
      dock.voice.classList.toggle('is-off', !settings.voice)
      dock.voice.setAttribute('aria-pressed', settings.voice ? 'true' : 'false')
      var voiceTitle = settings.voice ? '关闭语音' : '开启语音'
      dock.voice.title = voiceTitle
      dock.voice.setAttribute('aria-label', voiceTitle)
    }
    if (dock.roll) {
      dock.roll.disabled = settings.hidden
      dock.roll.classList.toggle('is-off', !settings.rolling)
      dock.roll.setAttribute('aria-pressed', settings.rolling ? 'true' : 'false')
      var rollTitle = settings.rolling ? '关闭滚动模式' : '开启滚动模式'
      dock.roll.title = rollTitle
      dock.roll.setAttribute('aria-label', rollTitle)
    }
    syncRolling()
    if (dock.robot) {
      var label = settings.hidden ? '召唤' : '隐藏'
      var title = settings.hidden ? '召唤奶蛋' : '隐藏奶蛋'
      dock.robot.title = title
      dock.robot.setAttribute('aria-label', title)
      if (dock.robotLabel) dock.robotLabel.textContent = label
      if (dock.robotIcon) dock.robotIcon.src = ASSET_BASE + 'ui/icons/' + (settings.hidden ? 'ico_robot_open.svg' : 'ico_robot_close.svg')
    }
  }

  function applyPosition() {
    if (settings.position) {
      robot.style.right = settings.position.right + 'px'
      robot.style.bottom = settings.position.bottom + 'px'
      robot.style.left = 'auto'
      robot.style.top = 'auto'
    } else {
      robot.style.left = ''
      robot.style.top = ''
      robot.style.right = ''
      robot.style.bottom = ''
    }
    syncRolling()
    scheduleRemoteWindowFit()
  }

  function applyFloatAnchor(el, anchor) {
    if (!el) return
    if (anchor && typeof anchor === 'object') {
      el.style.position = 'fixed'
      el.style.right = anchor.right + 'px'
      el.style.bottom = anchor.bottom + 'px'
      el.style.left = 'auto'
      el.style.top = 'auto'
      el.style.margin = '0'
    } else {
      el.style.position = ''
      el.style.right = ''
      el.style.bottom = ''
      el.style.left = ''
      el.style.top = ''
      el.style.margin = ''
    }
  }

  function applyBubbleAnchor() {
    applyFloatAnchor(balloon, settings.bubbleAnchor)
    applyFloatAnchor(menuBubble, settings.menuAnchor || settings.bubbleAnchor)
  }

  function applyBubbleOffset() {
    var offset = settings.bubbleOffset || { x: 0, y: 0 }
    if (overlayDrag && overlayDrag.kind === 'bubble') offset = overlayDrag.offset
    balloon.style.transform = offset.x || offset.y
      ? 'translate(' + offset.x + 'px, ' + offset.y + 'px)'
      : ''
    scheduleRemoteWindowFit()
  }

  function applyMenuOffset() {
    if (!menuBubble) return
    var offset = settings.menuOffset || { x: 0, y: 0 }
    if (overlayDrag && overlayDrag.kind === 'menu') offset = overlayDrag.offset
    menuBubble.style.transform = offset.x || offset.y
      ? 'translate(' + offset.x + 'px, ' + offset.y + 'px)'
      : ''
    scheduleRemoteWindowFit()
  }

  function ensureMenuAnchor() {
    if (!menuOpen || settings.menuAnchor || !menuBubble || menuBubble.hidden) return
    var rect = menuBubble.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    var localLeft = rect.left - remoteOffsetX()
    var localTop = rect.top - remoteOffsetY()
    var balloonRect = balloon.getBoundingClientRect()
    var overlap = balloonRect.width > 0 && rect.left < balloonRect.right && rect.right > balloonRect.left
      && rect.top < balloonRect.bottom && rect.bottom > balloonRect.top
    var bottom = overlap
      ? viewportHeight() - (balloonRect.top - remoteOffsetY()) + 10
      : viewportHeight() - (localTop + rect.height)
    settings.menuAnchor = {
      right: Math.round(viewportWidth() - localLeft - rect.width),
      bottom: Math.round(bottom),
    }
    settings.menuOffset = { x: 0, y: 0 }
    applyBubbleAnchor()
    applyMenuOffset()
    persist()
  }

  function applyDockOffset() {
    var offset = dockDrag || settings.dockOffset || { x: 0, y: 0 }
    var transform = offset.x || offset.y
      ? 'translate(' + offset.x + 'px, ' + offset.y + 'px)'
      : ''
    if (dockEl) dockEl.style.transform = transform
    if (panel) panel.style.transform = transform
    scheduleRemoteWindowFit()
  }

  function clampDockOffsetToViewport() {
    if (dockDrag || !dockEl) return
    var rect = dockEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    var next = core.clampModelCenter(rect.left, rect.top, rect.width, rect.height, viewportWidth(), viewportHeight())
    var dx = next.x - rect.left
    var dy = next.y - rect.top
    if (dx === 0 && dy === 0) return
    var stored = settings.dockOffset || { x: 0, y: 0 }
    settings.dockOffset = { x: Math.round(stored.x + dx), y: Math.round(stored.y + dy) }
    applyDockOffset()
    persist()
  }

  function clampOverlayOffsetToViewport() {
    if (overlayDrag || balloon.hidden) return
    var rect = balloon.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    var next = core.clampModelCenter(rect.left, rect.top, rect.width, rect.height, viewportWidth(), viewportHeight())
    var dx = next.x - rect.left
    var dy = next.y - rect.top
    if (dx === 0 && dy === 0) return
    var key = menuOpen ? 'menuOffset' : 'bubbleOffset'
    var stored = settings[key] || { x: 0, y: 0 }
    settings[key] = { x: Math.round(stored.x + dx), y: Math.round(stored.y + dy) }
    applyBubbleOffset()
    persist()
  }

  function updateThemeAttributes() {
    var effective = currentEffectiveTheme()
    document.body.classList.toggle('naiwa-preview-dark', effective === 'dark')
    // Bubbles/menus/editors use data-theme and follow the model. The dock and
    // its skin panel intentionally use the fixed dark chrome palette.
    // for every model, so their `data-host-theme` selector stays dark.
    scope.dataset.hostTheme = 'dark'
    scope.dataset.theme = effective
    return scope.dataset.theme
  }

  function helperIdleAllowed() {
    return !helperSuppressed && core.isDesktopDisplay(settings.displayMode)
      && core.phaseAllowsAutoRotation(previewState) && !settings.hidden && !sleeping
  }

  function clearRemoteLineTimer() {
    if (remoteIdleTimer !== null) { clearTimeout(remoteIdleTimer); remoteIdleTimer = null }
    remoteLineDueAt = null
  }

  function clearRemoteVoiceTimer() {
    if (remoteVoiceTimer !== null) { clearTimeout(remoteVoiceTimer); remoteVoiceTimer = null }
    remoteVoiceDueAt = null
  }

  // scope omitted = both timers (manual clicks / visibility changes);
  // 'line' or 'voice' resets only that independent interval.
  function resetRemoteTimers(scope) {
    if (!REMOTE) return
    if (scope !== 'voice') clearRemoteLineTimer()
    if (scope !== 'line') clearRemoteVoiceTimer()
    armIdleTimers()
  }

  function resetLocalLineTimer() {
    if (REMOTE) return
    if (idleRotationTimer !== null) { clearTimeout(idleRotationTimer); idleRotationTimer = null }
    armIdleTimers()
  }

  function isLocalVoiceSuppressed() {
    if (REMOTE || core.isDesktopDisplay(settings.displayMode)) return false
    if (document.visibilityState === 'hidden') return true
    if (typeof document.hasFocus === 'function' && !document.hasFocus()) return true
    return false
  }

  function resetLocalVoiceTimer() {
    if (REMOTE) return
    if (localVoiceTimer !== null) { clearTimeout(localVoiceTimer); localVoiceTimer = null }
    armIdleTimers()
  }

  function resetLocalTimers() {
    if (REMOTE) return
    if (idleRotationTimer !== null) { clearTimeout(idleRotationTimer); idleRotationTimer = null }
    if (localVoiceTimer !== null) { clearTimeout(localVoiceTimer); localVoiceTimer = null }
    armIdleTimers()
  }

  function armIdleTimers() {
    if (REMOTE) {
      // The model window is the single helper-side idle driver and only
      // while the desktop layers own the visual model. In web mode the DSH
      // Client's own timer owns rotation; the resident helper must stay idle.
      var idleAllowed = remoteLayer === 'model' && helperIdleAllowed()
      if (!idleAllowed) {
        clearRemoteLineTimer()
        clearRemoteVoiceTimer()
        pendingAutoAdvance = false
        return
      }
      // A settings relay can enter `both` a few milliseconds before the
      // authoritative snapshot arrives. Wait for its absolute deadlines
      // instead of starting a fresh full interval and delaying rotation.
      if (remoteAwaitTimers) return
      var now = Date.now()
      if (remoteLineDueAt === null || !Number.isFinite(remoteLineDueAt)) {
        remoteLineDueAt = now + core.idleDelay(settings.lineDwellSeconds)
      }
      if (remoteIdleTimer === null) {
        remoteIdleTimer = setTimeout(function () {
          remoteIdleTimer = null
          if (helperIdleAllowed()) {
            remoteLineDueAt = Date.now() + core.idleDelay(settings.lineDwellSeconds)
            // The hidden DSH Client deliberately stops its own idle timer while
            // the helper is active, so the helper asks it to advance the line.
            // This auto path must not reset the independent voice interval.
            // Keep this flag until the matching line snapshot or a manual
            // helper action: a fixed short timeout misclassifies delayed
            // snapshots as manual line changes and resets the voice timer.
            pendingAutoAdvance = true
            remoteAction('nextLineAuto')
            armIdleTimers()
          } else {
            remoteLineDueAt = null
          }
        }, Math.max(0, remoteLineDueAt - now))
      }
      if (!settings.voice) {
        if (remoteVoiceTimer !== null) { clearTimeout(remoteVoiceTimer); remoteVoiceTimer = null }
        remoteVoiceDueAt = null
      } else {
        if (remoteVoiceDueAt === null || !Number.isFinite(remoteVoiceDueAt)) {
          remoteVoiceDueAt = now + core.voiceDelay(settings.voiceDwellSeconds)
        }
        if (remoteVoiceTimer === null) {
          remoteVoiceTimer = setTimeout(function () {
            remoteVoiceTimer = null
            if (helperIdleAllowed() && settings.voice) {
              remoteVoiceDueAt = Date.now() + core.voiceDelay(settings.voiceDwellSeconds)
              // Play here even when DSH is minimized. The event only mirrors timing.
              voice.play(previewState, true)
              remoteAction('voiceAuto')
              armIdleTimers()
            } else {
              remoteVoiceDueAt = null
            }
          }, Math.max(0, remoteVoiceDueAt - now))
        }
      }
      return
    }
    // Standalone preview mirrors the Client's independent timers. Do not
    // clear/reschedule just because renderAll ran for a UI overlay: only the
    // real playback gates pause them, and manual actions call
    // resetLocalTimers() explicitly.
    if (!core.phaseAllowsAutoRotation(previewState) || settings.hidden || sleeping) {
      if (idleRotationTimer !== null) { clearTimeout(idleRotationTimer); idleRotationTimer = null }
      if (localVoiceTimer !== null) { clearTimeout(localVoiceTimer); localVoiceTimer = null }
      return
    }
    if (idleRotationTimer === null) {
      idleRotationTimer = setTimeout(function () {
        idleRotationTimer = null
        if (core.phaseAllowsAutoRotation(previewState) && !sleeping && !settings.hidden) {
          currentLine = previewState === 'idle' ? nextIdleLine() : nextPhaseLine(previewState)
          renderAll()
        }
      }, core.idleDelay(settings.lineDwellSeconds))
    }
    if (!settings.voice) {
      if (localVoiceTimer !== null) { clearTimeout(localVoiceTimer); localVoiceTimer = null }
    } else if (localVoiceTimer === null) {
      localVoiceTimer = setTimeout(function () {
        localVoiceTimer = null
        if (core.phaseAllowsAutoRotation(previewState) && !sleeping && !settings.hidden && settings.voice) {
          if (!isLocalVoiceSuppressed()) voice.play(previewState, true)
          armIdleTimers()
        }
      }, core.voiceDelay(settings.voiceDwellSeconds))
    }
  }

  function renderAll() {
    if (REMOTE) {
      applyRemoteDialogIntent()
      // Only the model announces transitions. Track muted states too,
      // so restoring a window cannot replay a completed task.
      var active = core.isDesktopDisplay(settings.displayMode) && !helperSuppressed
      if (remoteLayer === 'model' && remoteSnapshot) {
        var oldResult = (previewState === 'success' || previewState === 'error')
          && Date.now() - Number(remoteSnapshot.voiceResultAt || 0) >= core.SUCCESS_HOLD_MS
        voice.sync(settings, previewState, sleeping, remoteSnapshot.voiceSession, active && !oldResult)
      } else voice.setVolume(settings.volume)
      if (!active || !settings.voice || settings.hidden) voice.stop()
    } else voice.sync(settings, previewState, sleeping, undefined, !isLocalVoiceSuppressed())
    updateThemeAttributes()
    applyPosition()
    applyDockOffset()
    robot.hidden = false
    robot.classList.toggle('naiwa-pet-hidden', settings.hidden)
    var shell = currentShell()
    uiEl.className = shell.ui
    shellEl.dataset.shell = String(shell.id)
    scope.dataset.shell = String(shell.id)
    bodyEl.className = 'naiwa_body shell_' + shell.id + (live2dStatus === 'ready' ? ' naiwa-live2d-active' : '')
    robot.dataset.state = previewState
    robot.dataset.engine = live2dStatus === 'ready' ? 'live2d' : 'static'
    robot.classList.toggle('naiwa-sleeping', sleeping && previewState === 'idle')
    balloon.hidden = !(settings.balloon || bubblePulse)
    if (menuBubble) menuBubble.hidden = !menuOpen
    if (menuClose) menuClose.hidden = !menuOpen
    applyBubbleAnchor()
    applyBubbleOffset()
    applyMenuOffset()
    ensureMenuAnchor()
    renderSpeech()
    renderBadge()
    renderPanel()
    syncControls()
    armIdleTimers()
    // Remote helper: the DSH Client owns clamping against the identical DSH
    // viewport. The helper window may still have its old 600×660 placeholder
    // size while the first snapshot is being applied, so never clamp offsets
    // against that transient size.
    if (!REMOTE) {
      clampDockOffsetToViewport()
      clampOverlayOffsetToViewport()
    }
    if (REMOTE) {
      syncRemoteVisibility()
      maybeSendRemoteReady()
      syncRemoteUiState()
    }
  }

  // ------------------------------------------------------------ Live2D -----

  function updateEngineDom() {
    var shell = currentShell()
    robot.dataset.engine = live2dStatus === 'ready' ? 'live2d' : 'static'
    bodyEl.className = 'naiwa_body shell_' + shell.id + (live2dStatus === 'ready' ? ' naiwa-live2d-active' : '')
    if (debug.engine) debug.engine.textContent = engineKeyNow()
    if (debug.live2dState) debug.live2dState.textContent = live2dStatus
  }

  function syncMotion() {
    if (live2dStatus !== 'ready' || !live2d) return
    live2d.playMotion(previewState, sleeping && previewState === 'idle')
  }

  function fallbackToStatic(reason) {
    live2dStatus = currentShell().engine === 'live2d' ? 'fallback' : 'static'
    currentLine = core.FALLBACK_NOTICES.zh
    pulseBubble()
    log('动态舞台不可用（' + reason + '），已自动降级为静态立绘')
    updateEngineDom()
    renderAll()
  }

  function refreshLive2D() {
    var token = ++live2dToken
    if (live2d) {
      try { live2d.destroy() } catch (error) { /* ignore */ }
      live2d = null
    }
    var shell = currentShell()
    live2dStatus = 'static'
    // In helper mode only the model window needs to decode and paint the
    // character. The bubble/menu/dock/editor windows stay light.
    if (REMOTE && remoteLayer !== 'model') {
      updateEngineDom()
      return
    }
    if (shell.engine !== 'live2d' || settings.hidden) {
      updateEngineDom()
      return
    }
    if (forceStatic) {
      fallbackToStatic('预览面板强制静态')
      return
    }
    if (window.location.protocol === 'file:') {
      fallbackToStatic('file:// 无法加载动态模型')
      return
    }
    live2dStatus = 'loading'
    updateEngineDom()
    var controller = core.createLive2DController({
      assetBase: ASSET_BASE,
      hostId: core.LIVE2D_HOST_ID,
      onHit: function (area) {
        if (token !== live2dToken) return
        wake()
        log('HitArea：' + area)
      },
      onRollOffset: function (offsetX) {
        if (token !== live2dToken) return
        lastRollOffsetX = offsetX || 0
        if (bodyEl) {
          bodyEl.style.setProperty('--naiwa-roll-x', offsetX ? offsetX.toFixed(2) + 'px' : '0px')
        }
      },
      onFallback: function (reason) {
        if (token !== live2dToken) return
        currentLine = core.FALLBACK_NOTICES.zh
        log('动态舞台加载失败：' + reason)
      },
    })
    live2d = controller
    controller.load({ shellId: shell.id, theme: currentEffectiveTheme() }).then(function (ok) {
      if (token !== live2dToken) return
      if (ok) {
        live2dStatus = 'ready'
        log('动态舞台已就绪：shell_' + shell.id + '（' + currentEffectiveTheme() + '）')
        updateEngineDom()
        renderAll()
        syncMotion()
        syncRolling()
      } else {
        live2dStatus = 'fallback'
        currentLine = core.FALLBACK_NOTICES.zh
        pulseBubble()
        try { controller.destroy() } catch (error) { /* ignore */ }
        if (live2d === controller) live2d = null
        log('动态舞台降级为静态立绘：shell_' + shell.id)
        updateEngineDom()
        renderAll()
      }
    }, function () {
      if (token !== live2dToken) return
      live2dStatus = 'fallback'
      pulseBubble()
      updateEngineDom()
      renderAll()
    })
  }

  function feedLocalPointer(event) {
    if (REMOTE || !live2d || live2dStatus !== 'ready') return
    var width = Math.max(1, window.innerWidth || 1)
    var height = Math.max(1, window.innerHeight || 1)
    live2d.setPointer((event.clientX / width - 0.5) * 2, (0.5 - event.clientY / height) * 2)
  }

  // ------------------------------------------------------------ actions ----

  function enterSleep(auto) {
    if (sleeping) return
    if (previewState !== 'idle') {
      if (!auto) log('只有待机状态才能进入睡眠')
      syncControls()
      return
    }
    sleeping = true
    currentLine = lineSelector.sleep(lineBook, currentLine)
    log(auto ? '进入睡眠（长时间待机）' : '强制进入睡眠')
    renderAll()
    syncMotion()
  }

  function wake() {
    idleSince = Date.now()
    if (REMOTE) {
      // The real sleeping/line state lives in the DSH Client; never invent a
      // new local line here. Asking the Client to wake updates the snapshot.
      if (sleeping) {
        sleeping = false
        remoteAction('wake')
        renderAll()
        syncMotion()
      } else if (menuOpen || panelOpen) {
        armIdleTimers()
      }
      return
    }
    if (sleeping) {
      sleeping = false
      currentLine = previewState === 'idle'
        ? nextIdleLine()
        : nextPhaseLine(previewState)
      log('醒来')
      renderAll()
      syncMotion()
    } else if (menuOpen || panelOpen) {
      armIdleTimers()
    }
  }

  function closeMenu() {
    menuOpen = false
    idleSince = Date.now()
    renderAll()
  }

  function toggleMenu() {
    idleSince = Date.now()
    var opening = !menuOpen
    menuOpen = opening
    if (opening) panelOpen = false
    if (sleeping) {
      sleeping = false
      if (REMOTE) remoteAction('wake')
    }
    renderAll()
    syncMotion()
  }

  function showNextLine() {
    wake()
    if (REMOTE) {
      // A click starts a fresh display / voice interval immediately; the
      // next line snapshot alone must not inherit the remaining time of the
      // previously shown sentence.
      pendingAutoAdvance = false
      resetRemoteTimers()
      renderAll()
      remoteAction('nextLine')
      return
    }
    if (previewState === 'idle') currentLine = nextIdleLine()
    else currentLine = nextPhaseLine(previewState)
    if (settings.voice) voice.play('tap')
    if (live2dStatus === 'ready' && live2d) live2d.playGroup('Tap')
    resetLocalTimers()
    log('点击桌宠：换下一句')
    renderAll()
  }

  function openSkinPanel() {
    idleSince = Date.now()
    menuOpen = false
    if (settings.hidden) {
      settings.hidden = false
      persist()
      refreshLive2D()
    }
    panelOpen = true
    wake()
    renderAll()
    log('打开皮肤面板')
  }

  function togglePanel() {
    idleSince = Date.now()
    if (settings.hidden) {
      settings.hidden = false
      persist()
      menuOpen = false
      panelOpen = true
      wake()
      refreshLive2D()
      renderAll()
      return
    }
    panelOpen = !panelOpen
    menuOpen = false
    wake()
    renderAll()
  }

  function hidePet() {
    settings.hidden = true
    menuOpen = false
    panelOpen = false
    persist()
    voice.stop()
    clearBubblePulse()
    log('隐藏奶蛋')
    refreshLive2D()
    renderAll()
  }

  function showPet() {
    settings.hidden = false
    persist()
    wake()
    log('召唤奶蛋')
    refreshLive2D()
    renderAll()
  }

  function momo() {
    menuOpen = false
    if (REMOTE) {
      // Momo is still a manual both-timer reset (via its snapshot). It must
      // not inherit a stale auto-advance acknowledgement while a snapshot is
      // delayed.
      pendingAutoAdvance = false
      remoteAction('momo')
      return
    }
    if (sleeping) sleeping = false
    currentLine = nextIdleLine()
    pulseBubble()
    if (settings.voice) voice.play('pat')
    if (live2dStatus === 'ready' && live2d) live2d.playGroup('Tap')
    wake()
    resetLocalTimers()
    log('摸摸头')
    renderAll()
  }

  function handleVoiceHotspot(event) {
    event.stopPropagation()
    wake()
    if (REMOTE) {
      pendingAutoAdvance = false
      resetRemoteTimers()
      remoteAction('nextLine')
      return
    }
    resetLocalTimers()
    if (!settings.voice) {
      currentLine = '语音已关闭，先在控制栏打开吧～'
      pulseBubble()
      renderAll()
      return
    }
    voice.play()
    if (previewState === 'idle') currentLine = nextIdleLine()
    log('点击语音热区')
    renderAll()
  }

  function sendPreset(text) {
    menuOpen = false
    if (REMOTE) {
      pendingAutoAdvance = false
      remoteAction('preset', { text: text })
      log('已请求 DSH 发送指令：' + text)
      renderAll()
      return
    }
    currentLine = '已发送指令：' + text + '（预览模式模拟，不连接 DSH 会话）'
    pulseBubble()
    log('模拟发送指令：' + text)
    renderAll()
  }

  function selectShell(id) {
    if (!core.shellById(id)) return
    var beforeTheme = currentEffectiveTheme()
    settings.shell = Number(id)
    idleSince = Date.now()
    persist()
    wake()
    var afterTheme = updateThemeAttributes()
    log('切换皮肤：shell_' + id + '（' + beforeTheme + ' → ' + afterTheme + '）')
    refreshLive2D()
    renderAll()
  }

  function setPreviewState(state) {
    if (!STATE_LABELS[state]) return
    previewState = state
    idleSince = Date.now()
    if (sleeping) sleeping = false
    menuOpen = false
    currentLine = state === 'idle'
      ? nextIdleLine()
      : nextPhaseLine(state)
    log('模拟状态：' + state)
    renderAll()
    syncMotion()
  }

  function applyThemeMode(mode) {
    if (mode !== 'light' && mode !== 'dark' && mode !== 'auto') return
    var before = currentEffectiveTheme()
    themeMode = mode
    var after = updateThemeAttributes()
    log('主题切换：' + mode + '（effective ' + before + ' → ' + after + '）')
    if (before !== after) refreshLive2D()
    renderAll()
  }

  function setForceStatic(value) {
    forceStatic = Boolean(value)
    log('强制静态降级：' + (forceStatic ? '开' : '关'))
    refreshLive2D()
    renderAll()
  }

  function resetPosition() {
    settings.position = null
    settings.dockOffset = { x: 0, y: 0 }
    dockDrag = null
    persist()
    applyPosition()
    applyDockOffset()
    log('重置位置')
    renderAll()
  }

  function resetSettings() {
    settings = core.normalizeSettings(core.DEFAULT_SETTINGS)
    previewState = 'idle'
    themeMode = 'light'
    forceStatic = false
    autoCycle = false
    sleeping = false
    menuOpen = false
    panelOpen = false
    if (autoCycleTimer !== null) { clearInterval(autoCycleTimer); autoCycleTimer = null }
    clearBubblePulse()
    currentLine = nextIdleLine()
    voice.setVolume(settings.volume)
    resetLocalTimers()
    persist()
    log('重置全部预览设置')
    refreshLive2D()
    renderAll()
    syncMotion()
  }

  function setAutoCycle(enabled) {
    autoCycle = Boolean(enabled)
    if (autoCycleTimer !== null) { clearInterval(autoCycleTimer); autoCycleTimer = null }
    if (autoCycle) {
      var index = CYCLE_STATES.indexOf(previewState)
      autoCycleTimer = setInterval(function () {
        index = (index + 1) % CYCLE_STATES.length
        setPreviewState(CYCLE_STATES[index])
      }, 3200)
      log('自动演示状态：开')
    } else {
      log('自动演示状态：关')
    }
    syncControls()
  }

  // ------------------------------------------------------------- drag ------

  function measureOverflow() {
    var rect = robot.getBoundingClientRect()
    var overflow = { left: 0, top: 0, right: 0, bottom: 0 }
    var bubble = robot.querySelector('#robot_balloon')
    if (bubble && !bubble.hidden) {
      var bubbleRect = bubble.getBoundingClientRect()
      if (bubbleRect.width > 0 && bubbleRect.height > 0) {
        overflow.left = Math.max(0, rect.left - bubbleRect.left)
        overflow.top = Math.max(0, rect.top - bubbleRect.top)
        overflow.right = Math.max(0, bubbleRect.right - rect.right)
        overflow.bottom = Math.max(0, bubbleRect.bottom - rect.bottom)
      }
    }
    for (var i = 0; i < 2; i += 1) {
      var part = robot.querySelector(i === 0 ? '.naiwa_body' : '#oml-stage')
      if (!part) continue
      var partRect = part.getBoundingClientRect()
      if (partRect.width <= 0 || partRect.height <= 0) continue
      overflow.left = Math.max(overflow.left, rect.left - partRect.left)
      overflow.top = Math.max(overflow.top, rect.top - partRect.top)
      overflow.right = Math.max(overflow.right, partRect.right - rect.right)
      overflow.bottom = Math.max(overflow.bottom, partRect.bottom - rect.bottom)
    }
    return overflow
  }

  function clampPosition(x, y, width, height, overflow) {
    // Allow partial bleeding at all four viewport edges; only the model
    // center is constrained to stay on screen. Overflow from a far-away
    // bubble or the Live2D stage must not block the drag direction.
    return core.clampModelCenter(x, y, width, height, viewportWidth(), viewportHeight())
  }

  function startDockDrag(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!dockEl) return
    var dockTarget = event.target
    if (dockTarget && typeof dockTarget.closest === 'function'
      && dockTarget.closest('button, a, input, select, textarea, label, [data-no-drag]')) return
    event.preventDefault()
    event.stopPropagation()
    if (dockDragCleanup) dockDragCleanup()
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch (error) { /* synthetic pointer */ }
    var rect = dockEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    var localLeft = rect.left - remoteOffsetX()
    var localTop = rect.top - remoteOffsetY()
    var stored = settings.dockOffset || { x: 0, y: 0 }
    var pointerId = event.pointerId
    var drag = {
      startX: event.screenX,
      startY: event.screenY,
      offset: stored,
      moved: false,
    }
    function onMove(moveEvent) {
      if (moveEvent.pointerId !== pointerId) return
      var dx = moveEvent.screenX - drag.startX
      var dy = moveEvent.screenY - drag.startY
      if (!drag.moved && dx === 0 && dy === 0) return
      drag.moved = true
      var next = core.clampModelCenter(localLeft + dx, localTop + dy, rect.width, rect.height, viewportWidth(), viewportHeight())
      // The dock's bottom edge may reach the top of the Windows taskbar, but
      // must not slide underneath it. screen.avail* reports the work area.
      var screenInfo = window.screen || {}
      if (typeof screenInfo.availHeight === 'number' && screenInfo.availHeight > 0) {
        var screenBottom = (typeof screenInfo.availTop === 'number' ? screenInfo.availTop : 0) + screenInfo.availHeight
        var dockBottomLimit = Math.min(viewportHeight(), screenBottom - (REMOTE && remoteViewport ? remoteViewport.y : 0))
        if (next.y + rect.height > dockBottomLimit) next.y = dockBottomLimit - rect.height
      }
      var left = next.x
      var top = next.y
      drag.offset = {
        x: Math.round(stored.x + (left - localLeft)),
        y: Math.round(stored.y + (top - localTop)),
      }
      dockDrag = drag.offset
      settings.dockOffset = drag.offset
      applyDockOffset()
      syncDragToClient()
    }
    function cleanup() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      window.removeEventListener('blur', onBlur)
      dockDragCleanup = null
    }
    function onEnd(endEvent) {
      if (endEvent && endEvent.pointerId !== undefined && endEvent.pointerId !== pointerId) return
      cleanup()
      dockDrag = null
      if (drag.moved) {
        settings.dockOffset = drag.offset
        persist()
        log('控制栏位置已保存')
      }
      applyDockOffset()
      renderAll()
    }
    function onBlur() {
      cleanup()
      dockDrag = null
      applyDockOffset()
    }
    dockDragCleanup = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    window.addEventListener('blur', onBlur)
  }

  function startOverlayDrag(kind, el, event) {
    var target = event.target
    if (target && typeof target.closest === 'function'
      && target.closest('button, a, input, select, textarea, label, [data-no-drag]')) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!el) return
    event.preventDefault()
    event.stopPropagation()
    wake()
    if (bubbleDragCleanup) bubbleDragCleanup()
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch (error) { /* synthetic pointer */ }
    var stored = kind === 'menu' ? settings.menuOffset : settings.bubbleOffset
    var rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    var localLeft = rect.left - remoteOffsetX()
    var localTop = rect.top - remoteOffsetY()
    var pointerId = event.pointerId
    var drag = {
      startX: event.screenX,
      startY: event.screenY,
      baseX: localLeft - stored.x,
      baseY: localTop - stored.y,
      width: rect.width,
      height: rect.height,
      offset: stored,
      moved: false,
      downTarget: event.target,
    }
    function onMove(moveEvent) {
      if (moveEvent.pointerId !== pointerId) return
      var dx = moveEvent.screenX - drag.startX
      var dy = moveEvent.screenY - drag.startY
      if (!drag.moved && dx === 0 && dy === 0) return
      drag.moved = true
      var next = core.clampModelCenter(drag.baseX + stored.x + dx, drag.baseY + stored.y + dy, drag.width, drag.height, viewportWidth(), viewportHeight())
      drag.offset = { x: Math.round(next.x - drag.baseX), y: Math.round(next.y - drag.baseY) }
      overlayDrag = { kind: kind, offset: drag.offset }
      if (kind === 'menu') settings.menuOffset = drag.offset
      else settings.bubbleOffset = drag.offset
      if (kind === 'menu') applyMenuOffset()
      else applyBubbleOffset()
      syncDragToClient()
    }
    function cleanup() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      window.removeEventListener('blur', onBlur)
      bubbleDragCleanup = null
    }
    function onEnd(endEvent) {
      if (endEvent && endEvent.pointerId !== undefined && endEvent.pointerId !== pointerId) return
      cleanup()
      overlayDrag = null
      // Pointer capture retargets pointerup/click to the menu bubble, so a
      // normal onClick on the greeting paragraph never fires. Treat a
      // non-moving press on the greeting as its click instead.
      if (!drag.moved && kind === 'menu' && drag.downTarget && typeof drag.downTarget.closest === 'function') {
        var greetingHit = drag.downTarget.closest('.naiwa-menu-intro')
        if (greetingHit && !drag.downTarget.closest('.naiwa-menu-intro-editor')) beginMenuGreetingEdit()
      }
      if (drag.moved) {
        if (kind === 'menu') lastMenuDragEndAt = Date.now()
        if (kind === 'menu') settings.menuOffset = drag.offset
        else settings.bubbleOffset = drag.offset
        persist()
        log(kind === 'menu' ? 'menu position saved' : 'bubble position saved')
        applyBubbleOffset()
        applyMenuOffset()
        renderAll()
      }
    }
    function onBlur() {
      cleanup()
      overlayDrag = null
      applyBubbleOffset()
      applyMenuOffset()
    }
    bubbleDragCleanup = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    window.addEventListener('blur', onBlur)
  }

  function startBubbleDrag(event) { startOverlayDrag('bubble', balloon, event) }
  function startMenuDrag(event) { startOverlayDrag('menu', menuBubble, event) }

  function startDrag(event) {
    var target = event.target
    if (target && typeof target.closest === 'function'
      && target.closest('button, a, input, select, textarea, label, [data-no-drag], #robot_balloon, #naiwa-menu-bubble')) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    wake()
    if (dragCleanup) dragCleanup()
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch (error) { /* synthetic pointer */ }
    var rect = robot.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    var overflow = measureOverflow()
    var rollController = live2d
    if (rollController && typeof rollController.setRollPaused === 'function') rollController.setRollPaused(true)
    var localLeft = rect.left - remoteOffsetX()
    var localTop = rect.top - remoteOffsetY()
    var pointerId = event.pointerId
    var drag = {
      startX: event.screenX,
      startY: event.screenY,
      originX: localLeft,
      originY: localTop,
      width: rect.width,
      height: rect.height,
      moved: false,
    }
    function onMove(moveEvent) {
      if (moveEvent.pointerId !== pointerId) return
      var dx = moveEvent.screenX - drag.startX
      var dy = moveEvent.screenY - drag.startY
      if (!drag.moved && dx === 0 && dy === 0) return
      drag.moved = true
      var next = clampPosition(drag.originX + dx, drag.originY + dy, drag.width, drag.height, overflow)
      settings.position = {
        right: Math.round(viewportWidth() - next.x - drag.width),
        bottom: Math.round(viewportHeight() - next.y - drag.height),
      }
      applyPosition()
      syncDragToClient()
    }
    function cleanup() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      window.removeEventListener('blur', onBlur)
      if (rollController && typeof rollController.setRollPaused === 'function') rollController.setRollPaused(false)
      dragCleanup = null
    }
    function onEnd(endEvent) {
      if (endEvent && endEvent.pointerId !== undefined && endEvent.pointerId !== pointerId) return
      cleanup()
      if (endEvent && endEvent.type === 'pointercancel') return
      if (drag.moved) {
        if (settings.position) {
          var rollOffset = rollController && typeof rollController.getRollOffset === 'function'
            ? rollController.getRollOffset()
            : 0
          if (Math.abs(rollOffset) >= 0.5) {
            settings.position = {
              right: Math.round(settings.position.right - rollOffset),
              bottom: settings.position.bottom,
            }
            if (rollController && typeof rollController.resetRollOffset === 'function') rollController.resetRollOffset()
            applyPosition()
          }
          persist()
          log('位置已保存：距右 ' + settings.position.right + 'px，距下 ' + settings.position.bottom + 'px')
        }
        renderAll()
      } else {
        showNextLine()
      }
    }
    function onBlur() {
      cleanup()
    }
    dragCleanup = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    window.addEventListener('blur', onBlur)
  }

  // ----------------------------------------------------- remote helper -----

  function remoteSetInteractive(next) {
    if (!REMOTE || remoteInteractive === next) return
    remoteInteractive = next
    try { remoteBridge.setInteractive(next) } catch (error) { /* host closed */ }
  }

  function remoteApplyBounds(rect) {
    try {
      if (typeof remoteBridge.setBoundsSync === 'function') {
        var applied = remoteBridge.setBoundsSync(rect)
        if (applied && [applied.x, applied.y, applied.width, applied.height].every(Number.isFinite)) return applied
      } else {
        remoteBridge.setBounds(rect)
      }
    } catch (error) { /* host closed */ }
    return rect
  }

  function remoteShouldShow() {
    if (!remoteViewport) return false
    var desktopVisible = core.isDesktopDisplay(settings.displayMode)
    if (remoteLayer === 'model') return desktopVisible && !settings.hidden
    if (remoteLayer === 'bubble') return desktopVisible && Boolean(settings.balloon || bubblePulse)
    // Menu and editor windows survive a display-mode switch. The helper
    // process is resident in every mode; only model/bubble/dock become page
    // layers in `web` mode. The same menu BrowserWindow therefore stays
    // open when switching web <-> both instead of being destroyed/reloaded.
    if (remoteLayer === 'menu') return menuOpen === true
    if (remoteLayer === 'lineEditor') return dialogIntent.lineEditor === true
    return desktopVisible
  }

  function syncRemoteVisibility() {
    if (!REMOTE) return
    var show = remoteShouldShow()
    if (show === remoteVisible) return
    remoteVisible = show
    remoteInteractive = false
    helperPointerDown = false
    try { remoteBridge.setVisible(show) } catch (error) { /* host closed */ }
    // Position the newly shown role window before the next paint.
    if (show) syncRemoteWindowFit()
  }

  // The Client keeps its page model visible until the desktop model window has
  // actually loaded its shell (Live2D ready/fallback or static) and painted.
  // Only then report helperReady, so web <-> both never blinks or jumps.
  function maybeSendRemoteReady() {
    if (!REMOTE || remoteLayer !== 'model' || remoteReadySent || !remoteVisible) return
    var shell = currentShell()
    if (shell.engine === 'live2d' && live2dStatus !== 'ready' && live2dStatus !== 'fallback') return
    remoteReadySent = true
    setTimeout(function () {
      if (REMOTE && remoteVisible) sendRemoteCommand({ kind: 'action', action: 'helperReady' })
    }, 120)
  }

  function syncRemoteUiState() {
    if (!REMOTE || !remoteBridge || applyingRemoteUi || !remoteSnapshot) return
    var next = remoteUiPayload()
    var sig = JSON.stringify(next)
    if (sig === remoteUiSig) return
    remoteUiSig = sig
    // Fast relay between the three helper windows, plus the same state to the
    // DSH Client (which owns the always-visible in-DSH copy) so both surfaces
    // show the same menu/panel state and never overlay two different dialogs.
    if (typeof remoteBridge.sendUi === 'function') {
      try { remoteBridge.sendUi(next) } catch (error) { /* host closed */ }
    }
    suspendRemoteSnapshots()
    sendRemoteCommand({ kind: 'ui', ui: next })
  }

  function receiveRemoteUiState(patch) {
    if (!REMOTE || !patch || typeof patch !== 'object') return
    applyingRemoteUi = true
    try {
      menuOpen = Boolean(patch.menuOpen)
      panelOpen = Boolean(patch.panelOpen)
      bubblePulse = Boolean(patch.bubblePulse)
      if (patch.dialogs && typeof patch.dialogs === 'object') {
        dialogIntent.lineEditor = patch.dialogs.lineEditor === true
      }
      remoteUiSig = JSON.stringify(remoteUiPayload())
      // A peer window must not accept an older in-flight snapshot after this
      // immediate UI relay, otherwise rapid menu toggles can make it put the
      // old open/closed state back and visibly flash twice.
      suspendRemoteSnapshots()
      renderAll()
    } finally {
      applyingRemoteUi = false
    }
  }

  function receiveRemoteSettings(nextSettings) {
    if (!REMOTE || !nextSettings || typeof nextSettings !== 'object') return
    var previous = settings
    var previousTheme = currentEffectiveTheme()
    // A relayed settings object should be complete, but treating absent
    // fields as unchanged keeps an older peer from resetting newer fields
    // such as voiceDwellSeconds/menuGreeting to their defaults.
    settings = core.normalizeSettings(Object.assign({}, previous, nextSettings))
    // A mode relayed from another window (or from the DSH settings section)
    // must dismiss the menu in this helper window too, not just in the sender.
    closeOverlaysForDisplayMode(previous.displayMode, settings.displayMode)
    suspendRemoteSnapshots()
    var shellOrThemeChanged = previous.shell !== settings.shell
      || previous.hidden !== settings.hidden
      || previousTheme !== currentEffectiveTheme()
    if (shellOrThemeChanged && remoteInitialized) {
      // Settings now arrive before the Host snapshot. This path must perform
      // the same model reload the snapshot handler used to do, otherwise a
      // skin picked in the dock changes `settings.shell` first and the later
      // snapshot sees no shell diff → classic 2D would stay on its static GIF.
      refreshLive2D()
    }
    // Display-mode changes are hand-offs, not timing changes: keep existing
    // due times. On entering `both` wait for the authoritative Client
    // snapshot (it carries lineDueAt/voiceDueAt) before arming this helper.
    if (previous.displayMode !== settings.displayMode) {
      remoteAwaitTimers = remoteLayer === 'model' && helperIdleAllowed()
    }
    var resetLine = previous.lineDwellSeconds !== settings.lineDwellSeconds
      || previous.hidden !== settings.hidden
    var resetVoice = previous.voiceDwellSeconds !== settings.voiceDwellSeconds
      || previous.voice !== settings.voice
      || previous.hidden !== settings.hidden
    if (resetLine || resetVoice) {
      resetRemoteTimers(resetLine && resetVoice ? undefined : resetLine ? 'line' : 'voice')
    }
    if (previous.rolling !== settings.rolling || previous.rollDistance !== settings.rollDistance) {
      syncRolling()
      scheduleRemoteWindowFit()
    }
    renderAll()
  }

  function remoteUiPayload() {
    return {
      menuOpen: Boolean(menuOpen),
      panelOpen: Boolean(panelOpen),
      bubblePulse: Boolean(bubblePulse),
      dialogs: {
        lineEditor: dialogIntent.lineEditor === true,
      },
    }
  }

  function viewportWidth() {
    return REMOTE && remoteViewport ? remoteViewport.width : window.innerWidth
  }

  function viewportHeight() {
    return REMOTE && remoteViewport ? remoteViewport.height : window.innerHeight
  }

  function remoteOffsetX() {
    return REMOTE && remoteViewport && helperWindowBounds
      ? remoteViewport.x - helperWindowBounds.x
      : 0
  }

  function remoteOffsetY() {
    return REMOTE && remoteViewport && helperWindowBounds
      ? remoteViewport.y - helperWindowBounds.y
      : 0
  }

  // The helper window is deliberately only as large as the visible UI (like
  // dsh-pet's small per-pet BrowserWindow). The document is a virtual DSH-
  // sized viewport translated inside that window so every existing
  // right/bottom anchored layout remains pixel-identical.
  function applyVirtualViewport() {
    if (!REMOTE || !remoteViewport || !helperWindowBounds) return
    var dx = remoteOffsetX()
    var dy = remoteOffsetY()
    var rootStyle = document.documentElement.style
    rootStyle.setProperty('--naiwa-virtual-width', remoteViewport.width + 'px')
    rootStyle.setProperty('--naiwa-virtual-height', remoteViewport.height + 'px')
    var bodyStyle = document.body.style
    bodyStyle.width = remoteViewport.width + 'px'
    bodyStyle.height = remoteViewport.height + 'px'
    bodyStyle.minHeight = '0'
    bodyStyle.position = 'fixed'
    bodyStyle.left = '0'
    bodyStyle.top = '0'
    bodyStyle.margin = '0'
    bodyStyle.transform = dx || dy ? 'translate(' + dx + 'px, ' + dy + 'px)' : 'none'
  }

  function scheduleRemoteWindowFit() {
    if (!REMOTE || !remoteViewport || helperFitRaf !== null) return
    helperFitRaf = window.requestAnimationFrame(function () {
      helperFitRaf = null
      syncRemoteWindowFit()
    })
  }

  function syncRemoteWindowFit() {
    if (!REMOTE || !remoteViewport || !helperWindowBounds) return
    var minX = Infinity
    var minY = Infinity
    var maxX = -Infinity
    var maxY = -Infinity
    function addRect(el) {
      if (!el) return
      var rect = el.getBoundingClientRect()
      if (!rect || rect.width <= 0 || rect.height <= 0) return
      var sx = helperWindowBounds.x + rect.left
      var sy = helperWindowBounds.y + rect.top
      if (sx < minX) minX = sx
      if (sy < minY) minY = sy
      if (sx + rect.width > maxX) maxX = sx + rect.width
      if (sy + rect.height > maxY) maxY = sy + rect.height
    }
    var lineEditor = document.querySelector('.naiwa-line-editor')
    var margin = lineEditor ? 48 : 28
    // Each role owns exactly one window. Its bounds are measured from ONLY
    // that role's DOM layer: no union across model / bubble / dock. Moving or
    // hiding one role therefore cannot move or re-transform the other two
    // (the source of the previous frame offset / jitter).
    if (remoteLayer === 'bubble') {
      addRect(balloon)
    } else if (remoteLayer === 'menu') {
      addRect(menuBubble)
    } else if (remoteLayer === 'lineEditor') {
      addRect(document.querySelector('.naiwa-line-editor:not(.naiwa-style-editor)'))
      margin = 48
    } else if (remoteLayer === 'dock') {
      addRect(dockEl)
      if (panel && !panel.hidden) addRect(panel)
    } else if (remoteLayer === 'model') {
      if (!settings.hidden) {
        addRect(robot)
        addRect(document.getElementById('naiwa-body'))
        addRect(document.getElementById('oml-stage'))
        addRect(badge)
        if (settings.rolling || Math.abs(lastRollOffsetX) > 0.5) {
          // Pre-reserve the compact rolling corridor so the transparent model
          // window never clips the rolling egg and never calls setBoundsSync per frame.
          var robotRect = robot ? robot.getBoundingClientRect() : null
          if (robotRect && robotRect.width > 0) {
            var rb = currentRollBounds()
            var baseLeft = helperWindowBounds.x + robotRect.left
            var baseRight = helperWindowBounds.x + robotRect.right
            if (baseLeft + rb.minX < minX) minX = baseLeft + rb.minX
            if (baseRight + rb.maxX > maxX) maxX = baseRight + rb.maxX
          }
        }
      }
    } else if (lineEditor) {
      addRect(lineEditor)
    } else {
      addRect(robot)
      addRect(document.getElementById('naiwa-body'))
      addRect(document.getElementById('oml-stage'))
      addRect(balloon)
      addRect(badge)
      addRect(dockEl)
      if (panel && !panel.hidden) addRect(panel)
    }
    if (minX === Infinity) return
    var next = {
      x: Math.floor(minX - margin),
      y: Math.floor(minY - margin),
      width: Math.ceil(maxX + margin) - Math.floor(minX - margin),
      height: Math.ceil(maxY + margin) - Math.floor(minY - margin),
    }
    var cur = helperWindowBounds
    if (cur.x === next.x && cur.y === next.y && cur.width === next.width && cur.height === next.height) return
    // The synchronous IPC acknowledgement guarantees Windows applied the move
    // before this virtual-viewport transform changes. Otherwise (e.g. quickly
    // toggling the bubble, which changes the union bounds) the pet paints one
    // frame at an offset and looks like it flickered / moved with the bubble.
    helperWindowBounds = remoteApplyBounds(next)
    applyVirtualViewport()
  }

  function applyRemoteSnapshot(snap) {
    if (!REMOTE || !snap || typeof snap !== 'object') return
    var beforeTheme = currentEffectiveTheme()
    remoteSnapshot = snap
    remoteHostTheme = snap.hostTheme === 'dark' ? 'dark' : 'light'
    var rect = snap.windowRect
    var viewportChanged = false
    if (rect) {
      var rectKey = [rect.x, rect.y, rect.width, rect.height].join(',')
      if (rectKey !== remoteWindowKey) {
        remoteWindowKey = rectKey
        remoteViewport = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        // Use the DSH viewport as the *logical* measurement frame for this
        // layout pass. We deliberately do NOT resize the real window to the
        // whole viewport first: that would occlude DSH for a frame and can
        // trigger the Wallpaper Engine pause. After renderAll() each role
        // measures only its own component and jumps straight to that bounds
        // via one synchronous setBounds below.
        helperWindowBounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        applyVirtualViewport()
        viewportChanged = true
      }
    }
    if (snap.ui && typeof snap.ui === 'object') {
      var incomingUiChanged = menuOpen !== (snap.ui.menuOpen === true)
        || panelOpen !== (snap.ui.panelOpen === true)
        || bubblePulse !== (snap.ui.bubblePulse === true)
      if (incomingUiChanged) {
        applyingRemoteUi = true
        menuOpen = snap.ui.menuOpen === true
        panelOpen = snap.ui.panelOpen === true
        bubblePulse = snap.ui.bubblePulse === true
        applyingRemoteUi = false
      }
      remoteUiSig = JSON.stringify(remoteUiPayload())
    }
    var beforeShell = settings.shell
    var beforeHidden = settings.hidden
    var beforeDisplayMode = settings.displayMode
    var beforeLineDwell = settings.lineDwellSeconds
    var beforeVoiceDwell = settings.voiceDwellSeconds
    var beforeVoice = settings.voice
    var beforePhase = previewState
    var beforeSleeping = sleeping
    var wasHelperIdleOwner = remoteLayer === 'model' && helperIdleAllowed()
    if (snap.settings && typeof snap.settings === 'object') {
      settings = core.normalizeSettings(snap.settings)
    } else {
      // Defensive fallback for an older Host snapshot shape.
      settings.shell = snap.shellId || settings.shell
      settings.scale = snap.scale || settings.scale
      settings.bubbleScale = snap.bubbleScale || settings.bubbleScale
    }
    // A later return to `both` must report helperReady again after the model
    // helper window becomes visible, because Host resets ready on web mode.
    if (!core.isDesktopDisplay(settings.displayMode)) remoteReadySent = false
    if (snap.lineBook) lineBook = core.normalizeLineBook(snap.lineBook)
    // The authoritative Client snapshot is the fallback for a missed settings
    // relay: switching back to `web` still closes the floating menu/panel.
    closeOverlaysForDisplayMode(beforeDisplayMode, settings.displayMode)
    var lineBeforeSnapshot = currentLine
    if (typeof snap.line === 'string') currentLine = snap.line
    var nextPreviewState = snap.phase === 'sleeping' ? 'idle' : (STATE_LABELS[snap.phase] ? snap.phase : 'idle')
    // Every line/voice change (manual click, menu action, auto nextLine) must
    // restart the dwell interval so a freshly shown sentence never inherits
    // the nearly-expired timer of the previous one.
    if (currentLine !== lineBeforeSnapshot) {
      var autoAdvance = pendingAutoAdvance
      // A lifecycle transition (e.g. idle ↔ thinking) also changes the shown
      // sentence, but it is not a manual click: keep independent deadlines so
      // entering/leaving “thinking” does not restart either countdown.
      var phaseAdvance = beforePhase !== nextPreviewState
      if (remoteIdleTimer !== null) {
        clearTimeout(remoteIdleTimer)
        remoteIdleTimer = null
      }
      // Auto sentence rotation leaves both independent deadlines alone.
      // Any other line change (click, momo, voice hotspot) is a manual
      // interaction and restarts both intervals from the snapshot arrival.
      if (!autoAdvance && !phaseAdvance) {
        clearRemoteVoiceTimer()
        remoteLineDueAt = null
      }
      pendingAutoAdvance = false
    }
    previewState = nextPreviewState
    sleeping = Boolean(snap.sleeping)
    var helperIdleOwnerNow = remoteLayer === 'model' && helperIdleAllowed()
    var snapshotLineDueAt = Number(snap.lineDueAt)
    var snapshotVoiceDueAt = Number(snap.voiceDueAt)
    if (!Number.isFinite(snapshotLineDueAt) || snapshotLineDueAt <= 0) snapshotLineDueAt = null
    if (!Number.isFinite(snapshotVoiceDueAt) || snapshotVoiceDueAt <= 0) snapshotVoiceDueAt = null
    var adoptedTimerDeadlines = false
    if (helperIdleOwnerNow && (!wasHelperIdleOwner || remoteAwaitTimers)) {
      // Hand-off from the DSH Client (or becoming eligible after idle/sleep):
      // use the Client's absolute deadlines so the remaining time is kept.
      // A delayed pre-lock snapshot must never cause an immediate tick.
      if (systemChangedAt) {
        var snapSystemAt = Number(snap.systemChangedAt) || 0
        if (snapSystemAt < systemChangedAt) {
          snapshotLineDueAt = null
          snapshotVoiceDueAt = null
        } else {
          if (snapshotLineDueAt !== null && snapshotLineDueAt < systemChangedAt + core.idleDelay(settings.lineDwellSeconds)) snapshotLineDueAt = null
          if (snapshotVoiceDueAt !== null && snapshotVoiceDueAt < systemChangedAt + core.voiceDelay(settings.voiceDwellSeconds)) snapshotVoiceDueAt = null
        }
      }
      remoteLineDueAt = snapshotLineDueAt
      remoteVoiceDueAt = snapshotVoiceDueAt
      remoteAwaitTimers = false
      adoptedTimerDeadlines = true
    } else if (!helperIdleOwnerNow) {
      remoteAwaitTimers = false
    }
    var lineDwellChanged = remoteInitialized && beforeLineDwell !== settings.lineDwellSeconds
    var voiceTimingChanged = remoteInitialized && (
      beforeVoiceDwell !== settings.voiceDwellSeconds
      || beforeVoice !== settings.voice
    )
    var afterTheme = currentEffectiveTheme()
    var needReload = !remoteInitialized || beforeShell !== settings.shell || beforeHidden !== settings.hidden || beforeTheme !== afterTheme
    remoteInitialized = true
    if (needReload) refreshLive2D()
    // Even if an immediate peer settings relay was missed, a changed interval
    // in the authoritative snapshot must replace only that interval's pending
    // timeout. A hand-off deadline from this same snapshot is already current.
    if (!adoptedTimerDeadlines) {
      if (lineDwellChanged) clearRemoteLineTimer()
      if (voiceTimingChanged) clearRemoteVoiceTimer()
    }
    renderAll()
    if (!needReload && (beforePhase !== previewState || beforeSleeping !== sleeping)) syncMotion()
    if (viewportChanged) syncRemoteWindowFit()
    else scheduleRemoteWindowFit()
    // Visibility is role-specific (model hidden / bubble toggle / dock
    // always) and is applied inside renderAll via syncRemoteVisibility().
  }

  function remoteBusyForSnapshot() {
    return dragCleanup !== null || bubbleDragCleanup !== null || helperPointerDown
  }

  function pollRemoteSnapshot() {
    remotePollTimer = null
    fetch('/naiwa-pet/desktop-snapshot', { cache: 'no-store' }).then(function (response) {
      if (!response.ok) return null
      return response.text()
    }).then(function (text) {
      if (text !== null && text !== remoteSeenText) {
        var snap
        try { snap = JSON.parse(text) } catch (error) { return }
        if (Date.now() >= remoteSuspendUntil && !remoteBusyForSnapshot()) {
          remoteSeenText = text
          applyRemoteSnapshot(snap)
        }
      }
    }).catch(function () {
      /* Host may be restarting; retry on the next tick. */
    }).then(function () {
      if (REMOTE && remotePollTimer === null) remotePollTimer = setTimeout(pollRemoteSnapshot, 350)
    })
  }

  function bindRemoteBridge() {
    if (!REMOTE) return
    if (typeof remoteBridge.onUi === 'function') remoteBridge.onUi(receiveRemoteUiState)
    if (typeof remoteBridge.onSettings === 'function') remoteBridge.onSettings(receiveRemoteSettings)
    if (typeof remoteBridge.onPointer === 'function') {
      remoteBridge.onPointer(function (point) {
        if (!live2d || live2dStatus !== 'ready' || !point) return
        if (point.leave === true) { if (typeof live2d.clearPointer === 'function') live2d.clearPointer(); return }
        var x = Number(point.x)
        var y = Number(point.y)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        live2d.setPointer(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)))
      })
    }
    if (typeof remoteBridge.onSystemState === 'function') {
      remoteBridge.onSystemState(function (state) {
        if (!state || typeof state !== 'object' || !Number.isFinite(state.changedAt) || state.changedAt < systemChangedAt) return
        fullscreenActive = state.fullscreen === true
        systemPaused = state.paused === true
        helperSuppressed = systemPaused || fullscreenActive
        if (state.changedAt > systemChangedAt) {
          systemChangedAt = state.changedAt
          clearRemoteLineTimer()
          clearRemoteVoiceTimer()
          pendingAutoAdvance = false
          remoteAwaitTimers = !remoteInitialized
          if (systemPaused) {
            remoteInteractive = false
            helperPointerDown = false
          }
          voice.stop()
        }
        if (remoteInitialized) renderAll()
      })
    }
    if (typeof remoteBridge.onExternalFullscreen === 'function') {
      remoteBridge.onExternalFullscreen(function (active) {
        fullscreenActive = active === true
        helperSuppressed = systemPaused || fullscreenActive
        if (remoteInitialized) renderAll()
      })
    }
    document.addEventListener('pointerdown', function (event) {
      var target = event.target
      if (target && typeof target.closest === 'function' && target.closest('.naiwa-scope')) {
        helperPointerDown = true
        if (typeof remoteBridge.activateWindow === 'function') {
          try { remoteBridge.activateWindow() } catch (error) { /* host closed */ }
        }
        remoteSetInteractive(true)
      }
    }, true)
    var releasePointer = function () { helperPointerDown = false }
    window.addEventListener('pointerup', releasePointer, true)
    window.addEventListener('pointercancel', releasePointer, true)
    window.addEventListener('blur', function () { helperPointerDown = false; remoteSetInteractive(false) })
    document.addEventListener('mousemove', function (event) {
      if (remoteBusyForSnapshot()) return
      // With `setIgnoreMouseEvents(true, {forward:true})` the forwarded
      // event target is not a reliable hit-test result. Query the point
      // explicitly so the hand/arrow boundary is the real visible element
      // boundary and does not flicker near edges.
      var atPoint = document.elementFromPoint(event.clientX, event.clientY)
      remoteSetInteractive(Boolean(atPoint && typeof atPoint.closest === 'function' && atPoint.closest('.naiwa-scope')))
    })
    document.addEventListener('mouseleave', function () {
      if (!remoteBusyForSnapshot()) remoteSetInteractive(false)
    })
  }

  // ----------------------------------------------------------- bindings -----

  function initSkinSelect() {
    if (!debug.skinSelect) return
    debug.skinSelect.replaceChildren()
    core.SHELLS.forEach(function (shell) {
      var option = document.createElement('option')
      option.value = String(shell.id)
      option.textContent = '#' + shell.id + ' · ' + core.shellLabel(shell, 'zh')
      debug.skinSelect.appendChild(option)
    })
    debug.skinSelect.value = String(settings.shell)
  }

  function bindEvents() {
    stateButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        setPreviewState(button.getAttribute('data-preview-state'))
      })
    })
    themeButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        applyThemeMode(button.getAttribute('data-preview-theme'))
      })
    })

    if (debug.skinSelect) {
      debug.skinSelect.addEventListener('change', function () {
        selectShell(Number(debug.skinSelect.value))
      })
    }
    if (debug.openPanel) debug.openPanel.addEventListener('click', function () { openSkinPanel() })
    if (debug.balloon) {
      debug.balloon.addEventListener('change', function () {
        settings.balloon = debug.balloon.checked
        if (!settings.balloon) {
          menuOpen = false
          clearBubblePulse()
        }
        persist()
        log(settings.balloon ? '打开气泡' : '关闭气泡')
        renderAll()
      })
    }
    if (debug.voice) {
      debug.voice.addEventListener('change', function () {
        if (debug.voice.checked !== settings.voice) toggleVoice()
      })
    }
    if (debug.rolling) {
      debug.rolling.addEventListener('change', function () {
        if (debug.rolling.checked !== settings.rolling) toggleRolling()
      })
    }
    if (debug.status) {
      debug.status.addEventListener('change', function () {
        settings.showStatus = debug.status.checked
        persist()
        log(settings.showStatus ? '打开气泡内状态信息' : '关闭气泡内状态信息')
        renderAll()
      })
    }
    if (debug.hidden) {
      debug.hidden.addEventListener('change', function () {
        if (debug.hidden.checked) hidePet()
        else showPet()
      })
    }
    if (debug.forceStatic) {
      debug.forceStatic.addEventListener('change', function () {
        setForceStatic(debug.forceStatic.checked)
      })
    }
    if (debug.autoCycle) {
      debug.autoCycle.addEventListener('change', function () {
        setAutoCycle(debug.autoCycle.checked)
      })
    }
    if (debug.sleep) {
      debug.sleep.addEventListener('change', function () {
        if (debug.sleep.checked) enterSleep(false)
        else wake()
        syncControls()
      })
    }
    if (debug.momo) debug.momo.addEventListener('click', function () { momo() })
    if (debug.randomLine) {
      debug.randomLine.addEventListener('click', function () {
        wake()
        currentLine = nextIdleLine()
        resetLocalLineTimer()
        log('随机台词')
        renderAll()
      })
    }
    if (debug.resetPos) debug.resetPos.addEventListener('click', function () { resetPosition() })
    if (debug.resetSettings) debug.resetSettings.addEventListener('click', function () { resetSettings() })
    if (debug.volume) {
      debug.volume.addEventListener('input', function () {
        setVoiceVolume(debug.volume.value)
        if (menuOpen) renderAll()
        else syncControls()
      })
    }
    if (debug.scale) {
      debug.scale.addEventListener('input', function () {
        settings.scale = core.normalizeScale(Number(debug.scale.value) / 100)
        persist()
        applyScale()
        if (menuOpen) renderAll()
      })
    }
    if (debug.bubbleScale) {
      debug.bubbleScale.addEventListener('input', function () {
        settings.bubbleScale = core.normalizeScale(Number(debug.bubbleScale.value) / 100)
        persist()
        applyScale()
        if (menuOpen) renderAll()
      })
    }
    if (debug.rollDistance) {
      debug.rollDistance.addEventListener('input', function () {
        settings.rollDistance = core.normalizeRollDistance(Number(debug.rollDistance.value))
        persist()
        syncRolling()
        scheduleRemoteWindowFit()
        if (debug.rollDistanceValue) debug.rollDistanceValue.textContent = settings.rollDistance + ' px'
        if (menuOpen) renderAll()
      })
    }
    if (debug.lines) debug.lines.addEventListener('click', function () { openLineEditor() })
    if (debug.resetDrag) {
      debug.resetDrag.addEventListener('click', function () {
        settings.bubbleOffset = { x: 0, y: 0 }
        settings.menuOffset = { x: 0, y: 0 }
        settings.dockOffset = { x: 0, y: 0 }
        overlayDrag = null
        dockDrag = null
        persist()
        log('重置气泡/菜单/控制栏位置')
        renderAll()
      })
    }

    if (dock.panel) {
      dock.panel.addEventListener('click', function () { togglePanel() })
    }
    if (dock.menu) {
      dock.menu.addEventListener('click', function () {
        if (settings.hidden) return
        toggleMenu()
      })
    }
    if (dock.bubble) {
      dock.bubble.addEventListener('click', function () {
        settings.balloon = !settings.balloon
        if (!settings.balloon) {
          menuOpen = false
          clearBubblePulse()
        }
        persist()
        log(settings.balloon ? '打开气泡' : '关闭气泡')
        renderAll()
      })
    }
    if (dock.voice) {
      dock.voice.addEventListener('click', toggleVoice)
    }
    if (dock.roll) {
      dock.roll.addEventListener('click', toggleRolling)
    }
    if (dock.robot) {
      dock.robot.addEventListener('click', function () {
        if (settings.hidden) showPet()
        else hidePet()
      })
    }

    // The whole model window is draggable — including the hovering status
    // badge. Specific bubble/menu drag handlers stop their own events.
    robot.addEventListener('pointerdown', startDrag)
    balloon.addEventListener('pointerdown', startBubbleDrag)
    if (menuBubble) menuBubble.addEventListener('pointerdown', startMenuDrag)
    if (menuClose) {
      menuClose.addEventListener('click', function (event) {
        event.preventDefault()
        event.stopPropagation()
        closeMenu()
        log('关闭菜单')
      })
    }
    if (dockEl) dockEl.addEventListener('pointerdown', startDockDrag)
    if (panel) panel.addEventListener('pointerdown', startDockDrag)
    if (voiceBtn) voiceBtn.addEventListener('click', handleVoiceHotspot)
    window.addEventListener('pointermove', feedLocalPointer, { passive: true })
    document.addEventListener('mouseleave', function () {
      if (!REMOTE && live2d && live2dStatus === 'ready' && typeof live2d.clearPointer === 'function') live2d.clearPointer()
    })
    if (!REMOTE) {
      var stopLocalVoiceIfBackground = function () {
        if (isLocalVoiceSuppressed()) voice.stop()
      }
      document.addEventListener('visibilitychange', stopLocalVoiceIfBackground)
      window.addEventListener('blur', stopLocalVoiceIfBackground)
    }
    window.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return
      if (panelOpen) {
        panelOpen = false
        renderAll()
      } else if (menuOpen) {
        closeMenu()
      }
    })
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)')
      var onChange = function () {
        var before = currentEffectiveTheme()
        systemTheme = mq.matches ? 'dark' : 'light'
        if (themeMode === 'auto') {
          var after = updateThemeAttributes()
          if (before !== after) refreshLive2D()
          renderAll()
        }
      }
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange)
      else if (typeof mq.addListener === 'function') mq.addListener(onChange)
    }
    window.addEventListener('resize', function () {
      if (REMOTE) return
      clampDockOffsetToViewport()
      clampOverlayOffsetToViewport()
    })
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) armIdleTimers()
    })
  }

  initSkinSelect()
  bindEvents()
  updateThemeAttributes()
  // Read-only diagnostic hook used by the private QA harness and users who
  // want to inspect the current stage without opening DevTools on the pet.
  window.__naiwaPreviewDebug = function () {
    return {
      phase: previewState,
      sleeping: sleeping,
      shellId: settings.shell,
      engine: live2dStatus,
      stage: live2d && live2d.debugState ? live2d.debugState : null,
    }
  }
  if (REMOTE) {
    bindRemoteBridge()
    renderAll()
    pollRemoteSnapshot()
  } else {
    refreshLive2D()
    renderAll()
    log('预览已加载：资产全部来自本地 assets/')

    // Sleep after a long idle period. User interactions reset idleSince through
    // wake()/state changes; idle-line rotation deliberately does not.
    setInterval(function () {
      if (previewState !== 'idle' || settings.hidden || sleeping) return
      if (Date.now() - idleSince >= core.SLEEP_AFTER_MS) enterSleep(true)
    }, 15000)
  }
})()
