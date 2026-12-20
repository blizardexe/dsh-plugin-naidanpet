import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

function installStorage(initial) {
  const store = new Map(Object.entries(initial))
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)) },
    },
  })
  return () => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  }
}

/** A tiny one-pass React hook runtime sufficient to exercise the first render. */
function createMiniReact() {
  let hooks = null
  let cursor = 0
  const hostNodes = []

  const React = {
    Fragment: Symbol('naiwa.fragment'),
    createElement(type, props, ...children) {
      return {
        type,
        props: {
          ...(props || {}),
          children: children.length === 0 ? undefined : (children.length === 1 ? children[0] : children),
        },
      }
    },
    useState(initial) {
      const index = cursor++
      const value = hooks[index] !== undefined
        ? hooks[index]
        : (typeof initial === 'function' ? initial() : initial)
      return [value, () => {}]
    },
    useEffect() { cursor += 1 },
    useRef(initial) {
      const index = cursor++
      if (hooks[index] === undefined) hooks[index] = { current: initial }
      return hooks[index]
    },
    useCallback(fn) { cursor += 1; return fn },
    useMemo(fn) { cursor += 1; return fn() },
  }

  function render(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(render)
    const { type, props } = node
    if (typeof type === 'function') {
      hooks = []
      cursor = 0
      const output = type(props)
      hooks = null
      return render(output)
    }
    if (typeof type === 'symbol') return render(props.children)
    const children = render(props.children)
    const host = { tag: type, props, children }
    hostNodes.push(host)
    return host
  }

  return { React, render, hostNodes }
}

function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children)
}

function walk(node, visit) {
  if (node === null || node === undefined) return
  if (Array.isArray(node)) { node.forEach(child => walk(child, visit)); return }
  if (typeof node !== 'object') return
  if (node.tag) visit(node)
  walk(node.children, visit)
}

test('client factory registers the overlay and renders a complete pet tree', () => {
  const restoreStorage = installStorage({})
  try {
    // Load the shared core first, as the browser would.
    const coreSource = fs.readFileSync(path.join(root, 'assets/ui/naiwa-core.js'), 'utf8')
    vm.runInThisContext(coreSource, { filename: 'naiwa-core.js' })
    assert.ok(globalThis.NaiwaPetCore)

    globalThis.window = globalThis
    let registration = null
    globalThis.__ModuleLoader__ = {
      load(value) { registration = value },
    }
    const clientSource = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
    vm.runInThisContext(clientSource, { filename: 'client.js' })
    assert.ok(registration)
    assert.equal(registration.id, 'dsh-plugin-naiwapet')
    assert.match(clientSource, /lastWindowRectRef/, 'minimized-window sentinel guard is present')
    assert.match(clientSource, /rectX > -10000 && rectY > -10000/)
    assert.match(clientSource, /helperOwnsDesktop/, 'both/desktopOnly hide the page layer once the helper owns the surface')
    assert.match(clientSource, /settings:\s*core\.normalizeSettings\(settings\)/, 'desktop snapshot carries every normalized settings field (including voiceDwellSeconds/menuGreeting)')
    assert.doesNotMatch(clientSource, /phase !== 'idle' \|\| sleeping \|\| menuOpen \|\| panelOpen/, 'opening menus or panels must not pause/restart the timer effects')
    assert.doesNotMatch(clientSource, /const showNextLine = useCallback\(\(playVoice = true\) => \{[\s\S]{0,240}setMenuOpen\(false\)/, 'a model click keeps the menu open while timers continue')
    assert.match(clientSource, /previousDisplayModeRef = useRef\(settings\.displayMode\)/, 'display-mode transitions are observed')
    assert.match(clientSource, /if \(previous !== 'web' && settings\.displayMode === 'web'\) \{\s*setMenuOpen\(false\)\s*setPanelOpen\(false\)/, 'returning to inside-DSH-only closes shared floating menu/panel state')

    const mini = createMiniReact()
    const messages = {}
    let localeNamespace = null
    let capturedComponent = null
    let capturedOptions = null
    let settingsSectionComponent = null
    let settingsSectionOptions = null
    const injectedKeys = []
    let themeScheme = 'light'
    const noop = () => {}

    const plugin = registration.factory((name) => {
      assert.equal(name, 'react')
      return mini.React
    })
    assert.deepEqual(plugin.inject, ['slots', 'sessions', 'theme', 'locale'])

    const ctx = {
      effect(callback) { callback(); return noop },
      locale: {
        register(namespace, dicts) {
          localeNamespace = namespace
          messages.zh = dicts.zh
          messages.en = dicts.en
          return noop
        },
        bind(namespace) {
          assert.equal(namespace, localeNamespace)
          return (key, params) => {
            const template = messages.zh[key] ?? key
            return params
              ? template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
              : template
          }
        },
        getLocale() { return { active: 'zh', locales: [], revision: 1 } },
        subscribe() { return noop },
      },
      theme: {
        getTheme() {
          return {
            preference: themeScheme,
            active: { id: themeScheme, colorScheme: themeScheme, tokens: {} },
            themes: [],
            revision: 1,
          }
        },
      },
      on() { return noop },
      sessions: {
        list: {
          getSnapshot() { return { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} } },
          subscribe() { return noop },
        },
        binding() { return undefined },
      },
      slots: {
        inject(key, callback) {
          injectedKeys.push(key)
          callback()
          return noop
        },
        register(options, component) {
          if (options.name === 'shell.overlay') {
            capturedOptions = options
            capturedComponent = component
          } else if (options.name === 'settings.section') {
            settingsSectionOptions = options
            settingsSectionComponent = component
          }
          return noop
        },
      },
    }

    plugin.apply(ctx)
    assert.equal(typeof capturedComponent, 'function')
    assert.deepEqual(injectedKeys, ['shell.overlay', 'settings.section'])
    assert.deepEqual(capturedOptions, { name: 'shell.overlay', id: 'naiwa-pet', order: 50 })
    assert.equal(typeof settingsSectionComponent, 'function')
    assert.equal(settingsSectionOptions.name, 'settings.section')
    assert.equal(settingsSectionOptions.id, 'naiwa-pet-display-position')
    assert.equal(localeNamespace, 'naiwaPet')
    assert.ok(messages.zh['menu.summary'])
    assert.ok(messages.en['menu.summary'])
    for (const key of ['menu.voiceEnabled', 'menu.voiceEnabledOn', 'menu.voiceEnabledOff', 'menu.volume', 'menu.scale', 'menu.bubbleScale', 'menu.displayMode', 'menu.lines', 'menu.modeWeb', 'menu.modeDesktopOnly', 'menu.modeBoth', 'menu.modeNone', 'settings.hint']) {
      assert.ok(messages.zh[key], `zh message ${key}`)
      assert.ok(messages.en[key], `en message ${key}`)
    }

    const props = {
      useSessionStatus: () => new Map(),
    }
    const tree = mini.render({ type: capturedComponent, props })
    assert.equal(tree.props.className, 'naiwa-scope')
    assert.equal(tree.props['data-theme'], 'light')
    // Dock/skin-panel chrome is pinned to its own dark palette.
    assert.equal(tree.props['data-host-theme'], 'dark')
    assert.equal(tree.props['data-shell'], '1')
    let robot = null
    let scope = null
    let balloon = null
    let body = null
    let dock = null
    const labels = []
    walk(tree, (host) => {
      if (host.props.id === 'robot') robot = host
      if (host.props.id === 'naiwa-ui') scope = host
      if (host.props.id === 'robot_balloon') balloon = host
      if (host.props.className && String(host.props.className).includes('naiwa_body')) body = host
      if (host.props.className === 'naiwa-dock') dock = host
      if (host.tag === 'span') labels.push(textOf(host))
    })
    assert.ok(robot)
    assert.ok(scope)
    assert.ok(balloon)
    assert.ok(body)
    assert.ok(dock)
    assert.equal(robot.props['data-state'], 'idle')
    assert.equal(robot.props['data-engine'], 'static')
    assert.match(body.props.className, /naiwa_body shell_1/)
    assert.equal(scope.props.className, 'naiwa-ui-stage')
    assert.ok(labels.includes('皮肤'))
    assert.ok(labels.includes('菜单'))
    assert.ok(labels.includes('气泡'))
    assert.ok(labels.includes('语音'))
    assert.ok(balloon.children)
    assert.ok(labels.includes('隐藏'))

    // The DSH settings.section slot gets only the two safe display positions.
    const settingsTree = mini.render({ type: settingsSectionComponent, props: {} })
    const modeButtons = []
    walk(settingsTree, (host) => {
      if (host.props && host.props['data-display-mode']) modeButtons.push(host.props['data-display-mode'])
    })
    assert.deepEqual(modeButtons, ['web', 'both'])
    assert.ok(textOf(settingsTree).includes('显示位置'))
  } finally {
    restoreStorage()
  }
})
