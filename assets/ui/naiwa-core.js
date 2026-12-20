/**
 * Naiwa mascot pet — shared browser core (private local trial).
 *
 * Loaded as a classic script by both the DSH Client plugin (`client.js`) and
 * the standalone `preview.html`. It owns the local art, original dialogue
 * tables, persisted settings, the local chirp player and the
 * Canvas realtime rig controller. Per the second-round feedback the
 * experimental Cubism and static selectable modes were removed; every
 * visible skin is the realtime binding rig and the static picture is only
 * the automatic fallback.
 *
 * This file has no dependency on React, Cordis, or DSH. It exposes
 * `globalThis.NaiwaPetCore`.
 */
(function initNaiwaPetCore(global) {
  'use strict'

  var STORAGE_KEY_PLUGIN = 'naiwa-pet:v1'
  var STORAGE_KEY_PREVIEW = 'naiwa-pet:preview:v1'
  var SUCCESS_HOLD_MS = 12000
  var SLEEP_AFTER_MS = 180000
  var DEFAULT_VOLUME = 20
  var VOICE_VOLUME = DEFAULT_VOLUME / 100
  var VOICE_GAP_MS = 180
  var LIVE2D_LOAD_TIMEOUT_MS = 15000
  var LIVE2D_HOST_ID = 'naiwa-live2d-host'
  var OML2D_PATCH_VERSION = 2
  var DEFAULT_SCALE = 1
  var SCALE_MIN = 0.6
  var SCALE_MAX = 1.6
  var LINEBOOK_SUFFIX = ':lines'
  var LINE_CATEGORY_KEYS = ['idle', 'thinking', 'working', 'workingGeneric', 'waiting', 'success', 'error', 'sleeping']
  var MAX_LINE_LENGTH = 500
  var MAX_CUSTOM_LINES = 300
  var MAX_CUSTOM_PACKS = 40
  var MAX_CUSTOM_PACK_LINES = 300
  var BUILTIN_LINE_PACKS = [
    { id: 'naiwa-native', name: '奶蛋日常包', nameEn: 'Naidan daily pack' },
    { id: 'dsh-state', name: '工作现场包', nameEn: 'DSH scenes' },
  ]

  var PHASES = ['idle', 'thinking', 'working', 'waiting', 'success', 'error']

  var FULL_MOTIONS = [
    'Idle', 'Think', 'Tap', 'Notify', 'Tap@Body', 'Flick@Body', 'Foot',
    'Question', 'Squint', 'Shock', 'Sad', 'Sleeping', 'Smile',
  ]

  var MOTION_MAP_FULL = {
    idle: ['Idle'],
    thinking: ['Think', 'Question'],
    working: ['Notify', 'Tap'],
    waiting: ['Question', 'Idle'],
    success: ['Smile', 'Tap@Body'],
    error: ['Shock', 'Sad'],
  }

  /**
   * Local trial skins. Only the realtime Canvas rig remains selectable.
   * Light and warm-night differ by theme; the static picture is reserved for
   * automatic fallback, never offered as a competing engine.
   */
  function buildShells() {
    return [
      {
        id: 1,
        engine: 'live2d',
        kind: 'realtime',
        ui: 'naiwa-ui-stage',
        file: 'art/static-idle.png',
        thumb: 'art/thumb-realtime.png',
        fallback: { light: 'art/static-idle.png', dark: 'art/static-idle.png' },
        motions: FULL_MOTIONS,
        theme: 'auto',
        labelZh: '奶蛋 · 实时绑定',
        labelEn: 'Naidan · Live rig',
      },
      {
        id: 4,
        engine: 'live2d',
        kind: 'realtime',
        ui: 'naiwa-ui-stage',
        file: 'art/static-idle.png',
        thumb: 'art/thumb-night.png',
        fallback: { light: 'art/static-idle.png', dark: 'art/static-idle.png' },
        motions: FULL_MOTIONS,
        theme: 'dark',
        labelZh: '奶蛋 · 暖夜灯',
        labelEn: 'Naidan · Warm night',
      },
    ]
  }

  var SHELLS = buildShells()
  var SHELL_BY_ID = {}
  SHELLS.forEach(function (shell) { SHELL_BY_ID[shell.id] = shell })

  var LINE_DWELL_MIN = 5
  var LINE_DWELL_MAX = 120
  var LINE_DWELL_DEFAULT = 25
  var VOICE_DWELL_DEFAULT = 25
  var ROLL_DISTANCE_MIN = 40
  var ROLL_DISTANCE_MAX = 480
  var ROLL_DISTANCE_DEFAULT = 160
  var MENU_GREETING_DEFAULT = '嗨，今天想一起做点什么？'
  var MENU_GREETING_MAX = 60

  var DEFAULT_SETTINGS = {
    position: null,
    // Independent bubble anchor (margins from the viewport bottom-right).
    // `null` means legacy settings: the Client measures the current bubble
    // position once and migrates it to an anchor so the bubble no longer
    // follows the model when `position` changes.
    bubbleAnchor: null,
    menuAnchor: null,
    statusNote: '',
    statusNoteColor: null,
    lineDwellSeconds: LINE_DWELL_DEFAULT,
    voiceDwellSeconds: VOICE_DWELL_DEFAULT,
    menuGreeting: MENU_GREETING_DEFAULT,
    shell: 1,
    balloon: true,
    voice: false,
    voicePack: 'lark',
    volume: DEFAULT_VOLUME,
    showStatus: true,
    hidden: false,
    scale: DEFAULT_SCALE,
    bubbleScale: 1,
    rolling: false,
    rollDistance: ROLL_DISTANCE_DEFAULT,
    displayMode: 'web',
    bubbleOffset: { x: 0, y: 0 },
    menuOffset: { x: 0, y: 0 },
    dockOffset: { x: 0, y: 0 },
  }

  /**
   * Two display positions only:
   * `web`  = inside DSH only (no helper; the dock is the in-DSH control bar)
   * `both` = inside DSH + outside desktop helper (the dock stays in DSH too)
   * The old helper-only `desktopOnly` and all-hidden `none` modes are migrated
   * on read so the user can never lose the in-DSH dock.
   */
  var DISPLAY_MODES = ['web', 'both']

  function normalizeDisplayMode(value) {
    if (value === 'web' || value === 'dsh') return 'web'
    if (value === 'both' || value === 'desktop' || value === 'desktopOnly') return 'both'
    if (value === 'none') return 'web'
    return DEFAULT_SETTINGS.displayMode
  }

  function isWebDisplay(value) {
    var mode = normalizeDisplayMode(value)
    return mode === 'web' || mode === 'both'
  }

  function isDesktopDisplay(value) {
    var mode = normalizeDisplayMode(value)
    return mode === 'both'
  }

  /** Fresh original daily lines for this local trial pet. */
  var SITE_IDLE_QUOTES = [
    "你忙你的，我在这儿慢慢晃。",
    "光标飘到哪儿，我的小眼睛就看到哪儿。",
    "今天的桌面也软乎乎地开工吧。",
    "别一口气盯屏幕太久，眨眨眼，像我一样。",
    "如果卡住了，就把问题拆成一口一口的小块。",
    "呼——伸个懒腰，再继续。",
    "嗯？你是在看我，还是在看后面的字？",
    "我想到了一个好主意，可是要先想一想它是什么。",
    "刚刚是不是眨眼了？我也有好好眨眼哦。",
    "先把眼前这一步做好，下一步就会自己靠近。",
    "你认真做事的侧脸，看起来很有干劲。",
    "我想喝一口温温的牛奶，然后继续陪你。",
    "今天也有好多新东西可以慢慢弄明白。",
    "别急，深呼吸；奶蛋也陪你慢慢来。",
    "有些问题不是不会，只是还需要多转一个弯。",
    "我刚才是不是发呆了？唔，我只是在慢慢想。",
    "太阳没有忘记升起，我也没有忘记陪你。",
    "你刚刚做得不错，我悄悄看见了。",
    "要是脑子绷得太紧，就学我一样慢慢眨眨眼。",
    "桌面上安安静静，只有你、我，还有这些想法。",
    "今天的光标有点活泼，我差点没跟上。",
    "想说的话可以告诉我，我会认认真真记住。",
    "水杯在左边还是右边？喝一口再回来吧。",
    "小口呼吸，小小前进，也是前进。",
    "我安静待着，其实是在等你把故事讲完。",
    "如果太累了，就允许自己休息一小会儿。",
    "嗯嗯，这句我听见了，下一句也会好好听。",
    "我把一团乱线放在脑子里滚呀滚，快滚成毛线球了。",
    "刚才的小失误没关系，它只是路过。",
    "我在这里呢——软乎乎、慢悠悠、很可靠。",
  ]

  var ORIGINAL_IDLE_QUOTES = [
    "今天的奶蛋，也是圆滚滚的奶蛋。",
    "肚皮晃了一下，是有好消息要来了吗？",
    "给认真生活的你，盖一个小小的“很好”印章。",
    "先保存，再继续；小小一步也算进度。",
    "我发现，慢慢说出来的话会变得比较好听。",
    "伸个懒腰，骨头会轻轻“咔”一下，别吓到我。",
    "你敲键盘的声音像下雨，我在旁边听得出神。",
    "把窗户打开一点点，让新的想法飞进来。",
    "这朵小云是我刚才想出来的，送给你。",
    "不想动的时候也没关系，我陪你坐一会儿。",
    "下次记得早点睡——我打着哈欠提醒你。",
    "别把难过咽下去，可以放进句子里，让我接着。",
    "今天的待办像小山，我们一座一座爬。",
    "你看，刚才那种认真劲儿，又回来了。",
    "我数到三，一起回到眼前这一件事：一、二、三。",
    "不着急，奶蛋的时间是软软的，会等你。",
    "想表扬你的时候，我的眼睛会亮一圈。",
    "这件事做到这里，已经比刚才更清楚一点了。",
    "收藏一个小小的今天，留给以后的自己。",
    "今天的天空是什么颜色？我猜是有云的颜色。",
    "感觉有点困的话，先把肩膀放下来吧。",
    "如果这是你的第一百次尝试，我就陪你第一百次。",
    "我这会儿正在做“什么也不做”的练习，看起来还算成功。",
    "世界可以很吵，我们先听清彼此的一句话。",
    "发呆不是走神，是我在认真想你的问题。",
    "有些答案要来的时候，会先敲三下门。",
    "把刚才的好心情留在桌面上，别让它跑掉。",
    "谢谢你偶尔回头看我一眼，我会更有精神。",
    "慢慢来，圆圆地来，稳稳地来。",
    "咦，我刚才想说什么来着——算了，先陪着你。",
  ]

  var OFFICIAL_IDLE_QUOTES = []

  var IDLE_QUOTES = SITE_IDLE_QUOTES.concat(ORIGINAL_IDLE_QUOTES)
  OFFICIAL_IDLE_QUOTES.forEach(function (text) {
    if (IDLE_QUOTES.indexOf(text) === -1) IDLE_QUOTES.push(text)
  })

  var STATE_LINES = {
    thinking: [
      "嗯……让奶蛋把这件事想圆一点。",
      "正在转小脑袋，先别催我呀。",
      "我歪着脑袋琢磨一下，马上就有思路。",
      "这一步有点绕，我先把它理顺。",
      "思考中……如果眼睛往上飘，那是在找灵感。",
      "等我想明白，就把结论轻轻递给你。",
      "先安静一小会儿，我把线索排排队。",
      "有个念头快冒出来了，再等我一下。",
    ],
    working: [
      "「{tool}」正在忙，我在旁边乖乖看着。",
      "「{tool}」跑起来了，稍等一会儿。",
      "正在用「{tool}」做事，别着急呀。",
      "「{tool}」在出力，奶蛋给它加油。",
      "工具「{tool}」还没收工，我再盯一会儿。",
      "正在调用「{tool}」，做完我就告诉你。",
    ],
    workingGeneric: [
      "手头的工作正在做，奶蛋先安静守着。",
      "进度条正在走，我陪你等一会儿。",
      "手上的活还没完，咱们慢慢来。",
      "正在处理中，喝一口水再回来吧。",
    ],
    waiting: [
      "这里需要你点一下或回答一下，我等你。",
      "轮到你做决定啦，奶蛋把位置让出来。",
      "等你确认哦，我就在这儿。",
      "有个小问题在等你回复。",
      "这一步要你拍板，慢慢想，不着急。",
      "你看一眼这个确认吧，我在这儿等你。",
    ],
    success: [
      "做好啦！一共花了 {duration}，用了 {tokens} 个 token。",
      "顺顺利利完成！耗时 {duration}，与你有过这一小段合作真好。",
      "收工！这次走了 {duration}，Tokens {tokens}。",
      "咔嗒，完成啦。耗时 {duration}，辛苦了。",
      "成功了！{duration}，{tokens} 个 token，记住了。",
      "任务完成，奶蛋开心地晃了一下。",
    ],
    error: [
      "哎呀，出了点状况：{error}",
      "这次没走通……{error}",
      "出错了：{error}。先别急，我们看看哪里绊了一下。",
      "唔，遇到错误了——{error}",
      "任务中断了。{error}，需要再检查一下。",
    ],
  }

  var SLEEP_LINES = [
    "Zzz……奶蛋在梦里滚了一圈。",
    "呼……呼……草莓味的梦。",
    "眼皮合上了，有事轻轻戳我。",
    "先眯一小会儿，醒来再陪你。",
    "Zzz……小蛋壳轻轻起伏。",
  ]

  var FALLBACK_NOTICES = {
    zh: '动态模型暂时没准备好，先用静态奶蛋陪你。',
    en: 'The animated model is not ready; showing the quiet static Naidan still.',
  }

  function assetUrl(base, path) {
    var prefix = base || ''
    if (prefix && prefix.charAt(prefix.length - 1) !== '/') prefix += '/'
    return prefix + String(path || '').replace(/^\/+/, '')
  }

  function shellById(id) {
    return SHELL_BY_ID[Number(id)] || null
  }

  function shellLabel(shell, locale) {
    if (!shell) return ''
    return String(locale || '').toLowerCase().indexOf('zh') === 0 ? shell.labelZh : shell.labelEn
  }

  function resolveTheme(shell, hostScheme) {
    if (shell && shell.theme === 'light') return 'light'
    if (shell && shell.theme === 'dark') return 'dark'
    return hostScheme === 'dark' ? 'dark' : 'light'
  }

  function resolveFallback(shell, theme) {
    if (!shell) return null
    if (typeof shell.fallback === 'string') return shell.fallback
    return theme === 'dark' ? shell.fallback.dark : shell.fallback.light
  }

  function motionMap(shell) {
    if (!shell || shell.engine !== 'live2d') return null
    return MOTION_MAP_FULL
  }

  function motionCandidates(shellId, phase, sleeping) {
    var shell = shellById(shellId)
    if (!shell || shell.engine !== 'live2d') return []
    var map = motionMap(shell)
    var requested = phase === 'idle' && sleeping ? ['Sleeping', 'Idle'] : (map[phase] || map.idle)
    return requested.filter(function (group) { return shell.motions.indexOf(group) !== -1 })
  }

  function normalizePosition(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    // Position is stored as margins from the bottom-right corner of the
    // viewport (same idea as dsh-pet's corner + marginX/marginY). This keeps
    // the pet pinned to the bottom-right while DSH animates its startup
    // window size, maximizes, enters fullscreen, or is restored. Legacy
    // absolute {x,y} values are intentionally rejected and fall back to the
    // CSS bottom-right default; those coordinates were tied to one window
    // size and caused jumps on resize.
    var right = Number(value.right)
    var bottom = Number(value.bottom)
    if (!Number.isFinite(right) || !Number.isFinite(bottom)) return null
    var limit = 100000
    return {
      right: Math.round(Math.max(-limit, Math.min(limit, right))),
      bottom: Math.round(Math.max(-limit, Math.min(limit, bottom))),
    }
  }

  function normalizeVolume(value) {
    var n = Number(value)
    if (!Number.isFinite(n)) return DEFAULT_VOLUME
    return Math.max(0, Math.min(100, Math.round(n)))
  }

  function normalizeLineDwell(value) {
    var n = Number(value)
    if (!Number.isFinite(n)) return LINE_DWELL_DEFAULT
    return Math.max(LINE_DWELL_MIN, Math.min(LINE_DWELL_MAX, Math.round(n)))
  }

  function normalizeColorSetting(value) {
    if (typeof value !== 'string') return null
    var text = value.trim()
    if (/^#[0-9a-fA-F]{6}$/.test(text)) return text.toLowerCase()
    if (/^#[0-9a-fA-F]{3}$/.test(text)) {
      return ('#' + text[1] + text[1] + text[2] + text[2] + text[3] + text[3]).toLowerCase()
    }
    return null
  }

  function normalizeStatusNote(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 80)
  }

  function normalizeMenuGreeting(value) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, MENU_GREETING_MAX)
    return text || MENU_GREETING_DEFAULT
  }

  function colorInk(value) {
    var hex = normalizeColorSetting(value)
    if (!hex) return null
    var red = parseInt(hex.slice(1, 3), 16) / 255
    var green = parseInt(hex.slice(3, 5), 16) / 255
    var blue = parseInt(hex.slice(5, 7), 16) / 255
    function channel(v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
    var luminance = 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
    return luminance > 0.42 ? '#2b1c25' : '#f4f8ff'
  }

  function normalizeNativeHiddenLines(value) {
    if (!Array.isArray(value)) return []
    var allowed = {}
    // Keep the historical `nativeHiddenLines` field name for saved-book
    // compatibility, but it now covers every built-in line from both the
    // Naiwa native pack and the DSH scene pack. Their category:index keys
    // are unique across the two packs (idle ranges are disjoint).
    BUILTIN_LINE_PACKS.forEach(function (pack) {
      builtinPackageEntries(pack.id).forEach(function (entry) { allowed[entry.category + ':' + entry.index] = true })
    })
    var out = []
    value.forEach(function (key) {
      if (typeof key !== 'string' || !allowed[key] || out.indexOf(key) !== -1 || out.length >= 2000) return
      out.push(key)
    })
    return out
  }

  /** Allow any edge to clip the model, but keep the model center on screen. */
  function clampModelCenter(x, y, width, height, viewportWidth, viewportHeight) {
    var vw = Math.max(0, Number(viewportWidth) || 0)
    var vh = Math.max(0, Number(viewportHeight) || 0)
    var centerX = Math.min(Math.max(x + width / 2, 0), vw)
    var centerY = Math.min(Math.max(y + height / 2, 0), vh)
    return {
      x: Math.round(centerX - width / 2),
      y: Math.round(centerY - height / 2),
    }
  }

  function normalizeScale(value) {
    var n = Number(value)
    if (!Number.isFinite(n)) return DEFAULT_SCALE
    var clamped = Math.max(SCALE_MIN, Math.min(SCALE_MAX, n))
    return Math.round(clamped * 20) / 20
  }

  function normalizeRollDistance(value) {
    var n = Number(value)
    if (!Number.isFinite(n)) return ROLL_DISTANCE_DEFAULT
    var clamped = Math.max(ROLL_DISTANCE_MIN, Math.min(ROLL_DISTANCE_MAX, n))
    return Math.round(clamped / 10) * 10
  }

  function normalizeOffset(value) {
    if (!value || typeof value !== 'object') return { x: 0, y: 0 }
    var x = Number(value.x)
    var y = Number(value.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0 }
    return {
      x: Math.round(Math.max(-4000, Math.min(4000, x))),
      y: Math.round(Math.max(-4000, Math.min(4000, y))),
    }
  }

  function builtinLinePool(category) {
    if (category === 'idle') return IDLE_QUOTES
    if (category === 'sleeping') return SLEEP_LINES
    return STATE_LINES[category] || []
  }

  function normalizeLineText(value) {
    return String(value == null ? '' : value)
      .replace(/\r\n?/g, '\n')
      .trim()
      .slice(0, MAX_LINE_LENGTH)
  }

  /**
   * Built-in source membership for the two default packages. Idle indices
   * follow IDLE_QUOTES = SITE + ORIGINAL + official dedupe, so the existing
   * `category:index` override keys stay valid after splitting into packages.
   */
  function builtinPackageEntries(packId) {
    var list = []
    function add(category, index, text) {
      list.push({ category: category, index: index, text: text })
    }
    if (packId === 'naiwa-native') {
      for (var site = 0; site < SITE_IDLE_QUOTES.length; site += 1) add('idle', site, IDLE_QUOTES[site])
      var officialStart = SITE_IDLE_QUOTES.length + ORIGINAL_IDLE_QUOTES.length
      for (var official = officialStart; official < IDLE_QUOTES.length; official += 1) add('idle', official, IDLE_QUOTES[official])
      return list
    }
    if (packId === 'dsh-state') {
      var originalStart = SITE_IDLE_QUOTES.length
      var originalEnd = originalStart + ORIGINAL_IDLE_QUOTES.length
      for (var original = originalStart; original < originalEnd; original += 1) add('idle', original, IDLE_QUOTES[original])
      LINE_CATEGORY_KEYS.forEach(function (category) {
        if (category === 'idle') return
        var pool = builtinLinePool(category)
        for (var index = 0; index < pool.length; index += 1) add(category, index, pool[index])
      })
    }
    return list
  }

  function allLinePackIds(book) {
    var normalized = normalizeLineBook(book)
    var ids = ['naiwa-native', 'dsh-state']
    normalized.customPacks.forEach(function (pack) { ids.push(pack.id) })
    return ids
  }

  /** Full editable line entries for all packs, with overrides already applied. */
  function linePackEntries(book) {
    var normalized = normalizeLineBook(book)
    var entries = []
    BUILTIN_LINE_PACKS.forEach(function (pack) {
      builtinPackageEntries(pack.id).forEach(function (line) {
        var key = line.category + ':' + line.index
        var edited = Object.prototype.hasOwnProperty.call(normalized.overrides, key)
        entries.push({
          packId: pack.id,
          packName: pack.name,
          builtin: true,
          category: line.category,
          index: line.index,
          text: edited ? normalized.overrides[key] : line.text,
          edited: edited,
          disabled: normalized.nativeHiddenLines.indexOf(key) !== -1,
          visibilityKey: 'builtin:' + pack.id + ':' + line.category + ':' + line.index,
        })
      })
    })
    normalized.customPacks.forEach(function (pack) {
      pack.lines.forEach(function (line, index) {
        entries.push({
          packId: pack.id,
          packName: pack.name,
          builtin: false,
          category: line.category,
          index: index,
          text: line.text,
          edited: false,
          disabled: line.hidden === true,
          visibilityKey: 'custom:' + pack.id + ':' + index,
        })
      })
    })
    return entries
  }

  /**
   * Hide/unhide one editable line while keeping it in the library. Built-in
   * visibility uses the legacy category:index array; custom packs store a
   * `hidden: true` flag directly on the line, so editing text/category or
   * deleting a preceding line keeps the hidden state attached to that line.
   */
  function setLineEntryVisible(book, visibilityKey, visible) {
    var normalized = normalizeLineBook(book)
    var entries = linePackEntries(normalized)
    var target = null
    for (var index = 0; index < entries.length; index += 1) {
      if (entries[index].visibilityKey === visibilityKey) { target = entries[index]; break }
    }
    if (!target) return normalized
    var next = JSON.parse(JSON.stringify(normalized))
    var show = visible === true
    if (target.builtin) {
      var hiddenKey = target.category + ':' + target.index
      next.nativeHiddenLines = next.nativeHiddenLines.filter(function (key) { return key !== hiddenKey })
      if (!show) next.nativeHiddenLines.push(hiddenKey)
    } else {
      var pack = null
      for (var p = 0; p < next.customPacks.length; p += 1) {
        if (next.customPacks[p].id === target.packId) { pack = next.customPacks[p]; break }
      }
      var line = pack && pack.lines[target.index]
      if (!line) return normalized
      if (show) delete line.hidden
      else line.hidden = true
    }
    return normalizeLineBook(next)
  }

  function emptyLineBook() {
    return {
      overrides: {},
      customPacks: [],
      activePacks: ['naiwa-native', 'dsh-state'],
      nativeHiddenLines: [],
    }
  }

  function normalizeLineBook(input) {
    var out = emptyLineBook()
    if (!input || typeof input !== 'object' || Array.isArray(input)) return out
    var rawOverrides = input.overrides && typeof input.overrides === 'object' && !Array.isArray(input.overrides)
      ? input.overrides
      : {}
    LINE_CATEGORY_KEYS.forEach(function (category) {
      var pool = builtinLinePool(category)
      for (var index = 0; index < pool.length; index += 1) {
        var key = category + ':' + index
        if (!Object.prototype.hasOwnProperty.call(rawOverrides, key)) continue
        var text = normalizeLineText(rawOverrides[key])
        if (text) out.overrides[key] = text
      }
    })
    // Statement packs. `customPacks` holds user-created named packs and their
    // category-tagged lines; built-in packs (NAIWA native / DSH state) are
    // derived from the source arrays and are never persisted.
    var usedIds = { 'naiwa-native': true, 'dsh-state': true }
    var rawPacks = Array.isArray(input.customPacks) ? input.customPacks : []
    rawPacks.forEach(function (raw) {
      if (!raw || typeof raw !== 'object' || out.customPacks.length >= MAX_CUSTOM_PACKS) return
      var name = normalizeLineText(raw.name).slice(0, 80) || ('语句包 ' + (out.customPacks.length + 1))
      var id = String(raw.id == null ? '' : raw.id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
      if (!id || usedIds[id]) {
        var seq = out.customPacks.length + 1
        id = 'pack-' + seq
        while (usedIds[id]) { seq += 1; id = 'pack-' + seq }
      }
      usedIds[id] = true
      var lines = []
      var rawLines = Array.isArray(raw.lines) ? raw.lines : []
      for (var index = 0; index < rawLines.length && lines.length < MAX_CUSTOM_PACK_LINES; index += 1) {
        var rawLine = rawLines[index]
        var text = normalizeLineText(rawLine && typeof rawLine === 'object' ? rawLine.text : rawLine)
        if (!text) continue
        var category = rawLine && typeof rawLine === 'object' && LINE_CATEGORY_KEYS.indexOf(rawLine.category) !== -1
          ? rawLine.category
          : 'idle'
        var normalizedLine = { text: text, category: category }
        if (rawLine && typeof rawLine === 'object' && rawLine.hidden === true) normalizedLine.hidden = true
        lines.push(normalizedLine)
      }
      out.customPacks.push({ id: id, name: name, lines: lines })
    })
    // Migrate the 1.0-1.10 `custom` map into a normal user pack. It stays
    // editable/deletable like any other custom pack after the first normalize.
    var rawLegacy = input.custom && typeof input.custom === 'object' && !Array.isArray(input.custom)
      ? input.custom
      : {}
    var legacyLines = []
    LINE_CATEGORY_KEYS.forEach(function (category) {
      var values = rawLegacy[category]
      if (!Array.isArray(values)) return
      for (var index = 0; index < values.length && legacyLines.length < MAX_CUSTOM_PACK_LINES; index += 1) {
        var text = normalizeLineText(values[index])
        if (text) legacyLines.push({ text: text, category: category })
      }
    })
    if (legacyLines.length > 0) {
      var legacy = null
      for (var p = 0; p < out.customPacks.length; p += 1) {
        if (out.customPacks[p].id === 'legacy-custom') { legacy = out.customPacks[p]; break }
      }
      if (!legacy && out.customPacks.length < MAX_CUSTOM_PACKS) {
        legacy = { id: 'legacy-custom', name: '旧自定义语句', lines: [] }
        out.customPacks.push(legacy)
      }
      if (legacy) {
        legacyLines.forEach(function (line) {
          if (legacy.lines.length < MAX_CUSTOM_PACK_LINES) legacy.lines.push(line)
        })
      }
    }
    var allIds = ['naiwa-native', 'dsh-state']
    out.customPacks.forEach(function (pack) { allIds.push(pack.id) })
    if (Array.isArray(input.activePacks)) {
      var active = []
      input.activePacks.forEach(function (value) {
        if (typeof value === 'string' && allIds.indexOf(value) !== -1 && active.indexOf(value) === -1) active.push(value)
      })
      out.activePacks = active.length > 0 ? active : allIds.slice()
    } else {
      // Old books had no package selection: all sources participate.
      out.activePacks = allIds.slice()
    }
    out.nativeHiddenLines = normalizeNativeHiddenLines(input.nativeHiddenLines)
    return out
  }

  function normalizeSettings(input) {
    var source = input && typeof input === 'object' ? input : {}
    var shell = shellById(source.shell) ? Number(source.shell) : DEFAULT_SETTINGS.shell
    return {
      position: normalizePosition(source.position),
      bubbleAnchor: normalizePosition(source.bubbleAnchor),
      menuAnchor: normalizePosition(source.menuAnchor),
    statusNote: normalizeStatusNote(source.statusNote),
      statusNoteColor: normalizeColorSetting(source.statusNoteColor),
      lineDwellSeconds: normalizeLineDwell(source.lineDwellSeconds),
      voiceDwellSeconds: normalizeLineDwell(source.voiceDwellSeconds),
      menuGreeting: normalizeMenuGreeting(source.menuGreeting),
      shell: shell,
      balloon: typeof source.balloon === 'boolean' ? source.balloon : DEFAULT_SETTINGS.balloon,
      voice: typeof source.voice === 'boolean' ? source.voice : DEFAULT_SETTINGS.voice,
      voicePack: 'lark',
      volume: normalizeVolume(source.volume),
      showStatus: typeof source.showStatus === 'boolean' ? source.showStatus : DEFAULT_SETTINGS.showStatus,
      hidden: typeof source.hidden === 'boolean' ? source.hidden : DEFAULT_SETTINGS.hidden,
      scale: normalizeScale(source.scale),
      bubbleScale: normalizeScale(source.bubbleScale),
      rolling: typeof source.rolling === 'boolean' ? source.rolling : DEFAULT_SETTINGS.rolling,
      rollDistance: normalizeRollDistance(source.rollDistance),
      displayMode: normalizeDisplayMode(source.displayMode),
      bubbleOffset: normalizeOffset(source.bubbleOffset),
      menuOffset: normalizeOffset(source.menuOffset),
      dockOffset: normalizeOffset(source.dockOffset),
    }
  }

  function readStorage(key) {
    try {
      if (global.localStorage) return global.localStorage.getItem(key)
    } catch (error) { /* storage may be denied */ }
    return null
  }

  function writeStorage(key, value) {
    try {
      if (global.localStorage) global.localStorage.setItem(key, value)
    } catch (error) { /* ignore quota/denied storage */ }
  }

  function loadSettings(storageKey) {
    var raw = readStorage(storageKey || STORAGE_KEY_PLUGIN)
    if (!raw) return normalizeSettings(DEFAULT_SETTINGS)
    try { return normalizeSettings(JSON.parse(raw)) } catch (error) { return normalizeSettings(DEFAULT_SETTINGS) }
  }

  function saveSettings(storageKey, settings) {
    writeStorage(storageKey || STORAGE_KEY_PLUGIN, JSON.stringify(normalizeSettings(settings)))
  }

  function loadLineBook(storageKey) {
    var raw = readStorage(storageKey || (STORAGE_KEY_PLUGIN + LINEBOOK_SUFFIX))
    if (!raw) return emptyLineBook()
    try { return normalizeLineBook(JSON.parse(raw)) } catch (error) { return emptyLineBook() }
  }

  function saveLineBook(storageKey, book) {
    writeStorage(storageKey || (STORAGE_KEY_PLUGIN + LINEBOOK_SUFFIX), JSON.stringify(normalizeLineBook(book)))
  }

  function tokenTotal(tokens) {
    if (!tokens) return 0
    var total = Number(tokens.total) || 0
    if (total > 0) return total
    return (Number(tokens.input) || 0) + (Number(tokens.output) || 0)
  }

  function formatTokens(count) {
    var n = Number(count) || 0
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M'
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
    return String(Math.max(0, Math.round(n)))
  }

  function formatDuration(ms) {
    var value = Math.max(0, Number(ms) || 0)
    if (value < 1000) return Math.round(value) + 'ms'
    var seconds = value / 1000
    if (seconds < 60) return (seconds < 10 ? seconds.toFixed(1).replace(/\.0$/, '') : Math.round(seconds)) + 's'
    var totalSeconds = Math.round(seconds)
    var minutes = Math.floor(totalSeconds / 60)
    var rest = totalSeconds % 60
    return minutes + 'm ' + (rest < 10 ? '0' : '') + rest + 's'
  }

  function truncate(text, max) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim()
    if (s.length <= max) return s
    return s.slice(0, Math.max(0, max - 1)) + '…'
  }

  function pickRandom(list, avoid) {
    if (!list || list.length === 0) return ''
    if (list.length > 1 && avoid !== undefined) {
      var filtered = list.filter(function (item) { return item !== avoid })
      if (filtered.length > 0) list = filtered
    }
    return list[Math.floor(Math.random() * list.length)]
  }

  /**
   * Recency-weighted line picker. Every unique non-empty line in the current
   * pool starts with weight 1. After a pick its weight resets to 1 while every
   * other line gains 1, so lines that have not appeared recently become more
   * likely on every draw instead of sharing a flat random chance forever.
   * A weighted draw without replacement covers the whole pool once per round,
   * so the higher weights can never starve a line indefinitely. The weighted
   * order also carries over to the next round: lines drawn earlier (and thus
   * unseen longest at the round boundary) start with more weight than the
   * lines drawn most recently. The last shown line is excluded if possible.
   *
   * Pool changes are reconciled in place: weights of surviving lines are
   * retained, removed lines are forgotten, and newly added lines enter at the
   * current maximum weight (fresh, never-penalised candidates). That lets a
   * newly created custom pack join the same scheme without resetting the
   * history of existing lines.
   */
  function createLinePicker(random) {
    var weights = new Map()
    var drawn = new Set()
    var last = ''
    var rng = typeof random === 'function' ? random : Math.random
    return function next(pool, avoid) {
      var source = Array.isArray(pool) ? pool : []
      var list = []
      var seen = new Set()
      source.forEach(function (line) {
        if (typeof line === 'string' && line.trim() !== '' && !seen.has(line)) {
          seen.add(line)
          list.push(line)
        }
      })
      if (list.length === 0) {
        weights.clear()
        drawn.clear()
        last = ''
        return ''
      }
      Array.from(weights.keys()).forEach(function (line) {
        if (!seen.has(line)) weights.delete(line)
      })
      Array.from(drawn).forEach(function (line) {
        if (!seen.has(line)) drawn.delete(line)
      })
      var maxWeight = 0
      weights.forEach(function (weight) { if (weight > maxWeight) maxWeight = weight })
      if (maxWeight <= 0) maxWeight = 1
      list.forEach(function (line) {
        if (!weights.has(line)) weights.set(line, maxWeight)
      })
      if (list.every(function (line) { return drawn.has(line) })) drawn.clear()
      var candidates = list.filter(function (line) { return !drawn.has(line) })
      if (candidates.length > 1) {
        candidates = candidates.filter(function (line) { return line !== last && line !== avoid })
        if (candidates.length === 0) {
          candidates = list.filter(function (line) { return !drawn.has(line) && line !== last })
        }
      }
      if (candidates.length === 0) candidates = list.filter(function (line) { return !drawn.has(line) })
      if (candidates.length === 0) candidates = list
      var total = 0
      candidates.forEach(function (line) { total += weights.get(line) })
      var roll = rng() * total
      var chosen = candidates[candidates.length - 1]
      for (var index = 0; index < candidates.length; index += 1) {
        roll -= weights.get(candidates[index])
        if (roll < 0) {
          chosen = candidates[index]
          break
        }
      }
      list.forEach(function (line) {
        weights.set(line, line === chosen ? 1 : weights.get(line) + 1)
      })
      drawn.add(chosen)
      last = chosen
      return chosen
    }
  }

  function linePool(category, book) {
    var key = LINE_CATEGORY_KEYS.indexOf(category) === -1 ? 'idle' : category
    var normalized = normalizeLineBook(book)
    var entries = linePackEntries(normalized)
    return entries.filter(function (entry) {
      return !entry.disabled && entry.category === key && normalized.activePacks.indexOf(entry.packId) !== -1
    }).map(function (entry) { return entry.text })
  }

  function selectedPackLines(book) {
    var normalized = normalizeLineBook(book)
    return linePackEntries(normalized).filter(function (entry) {
      return !entry.disabled && normalized.activePacks.indexOf(entry.packId) !== -1
    }).map(function (entry) { return entry.text })
  }

  function randomIdleLine(avoid, book) {
    var pool = linePool('idle', book)
    if (pool.length === 0) pool = selectedPackLines(book)
    return pickRandom(pool, avoid)
  }

  function idleDelay(seconds) {
    // One configurable dwell per idle line (the old random 18-34 s window was
    // not controllable). Callers pass settings.lineDwellSeconds.
    if (seconds === undefined) return normalizeLineDwell(LINE_DWELL_DEFAULT) * 1000
    return normalizeLineDwell(seconds) * 1000
  }

  function voiceDelay(seconds) {
    if (seconds === undefined) return normalizeLineDwell(VOICE_DWELL_DEFAULT) * 1000
    return normalizeLineDwell(seconds) * 1000
  }

  function sleepLine(avoid, book) {
    return pickRandom(linePool('sleeping', book), avoid)
  }

  function toolLabel(projection) {
    var tools = projection && Array.isArray(projection.tools) ? projection.tools : []
    if (tools.length === 0) return ''
    var names = tools.map(function (tool) { return String(tool.name || 'tool') })
    var label = names.slice(0, 2).join(' / ')
    if (names.length > 2) label += ' +' + (names.length - 2)
    return label
  }

  function linePhaseParams(projection) {
    return {
      tool: toolLabel(projection) || '工具',
      duration: projection && Number.isFinite(projection.durationMs) ? formatDuration(projection.durationMs) : '一小会儿',
      tokens: projection && projection.tokens ? formatTokens(tokenTotal(projection.tokens)) : '0',
      error: projection && projection.error && projection.error.message
        ? truncate(projection.error.message, 120)
        : '未知错误',
    }
  }

  function linePhaseContext(phase, projection, book) {
    var category
    if (phase === 'working' && toolLabel(projection) === '') category = 'workingGeneric'
    else if (LINE_CATEGORY_KEYS.indexOf(phase) !== -1) category = phase
    else category = 'idle'
    var pool = linePool(category, book)
    var key = category
    if (pool.length === 0 && category !== 'idle') {
      pool = linePool('idle', book)
      key = 'idle'
    }
    if (pool.length === 0) {
      pool = selectedPackLines(book)
      key = 'selected'
    }
    return { key: key, pool: pool, params: linePhaseParams(projection) }
  }

  function renderLineTemplate(template, params) {
    return template.replace(/\{(\w+)\}/g, function (match, key) {
      return key in params ? params[key] : match
    })
  }

  // The model may spend a long time reasoning without any tool output. That
  // phase must keep the same idle/voice cadence (using its thinking line pool)
  // instead of pausing both countdowns. Other lifecycle/terminal states keep
  // their previous pause semantics.
  function phaseAllowsAutoRotation(phase) {
    return phase === 'idle' || phase === 'thinking'
  }

  function lineForPhase(phase, projection, book, avoid) {
    if (phase === 'idle') return randomIdleLine(avoid, book)
    var context = linePhaseContext(phase, projection, book)
    // `avoid` is the already-rendered line shown in the bubble. Compare the
    // substituted candidates against it, not the raw `{tool}` templates:
    // otherwise every template differs from the rendered previous line and a
    // click can pick the same visible sentence again (e.g. during working).
    var rendered = context.pool.map(function (template) { return renderLineTemplate(template, context.params) })
    return pickRandom(rendered, avoid)
  }

  /**
   * Stateful state-aware selector used by the live UI. Idle, every lifecycle
   * category and sleep each keep their own recency weights, so cycling state
   * phrases also favors lines that have not appeared recently. Templates with
   * {tool}/{duration}/... placeholders are weighted by template, then rendered
   * with the current projection; changing tool/timing values therefore does
   * not reset the category's history.
   */
  function createLineSelector(random) {
    var pickers = Object.create(null)
    function pickerFor(key) {
      if (!pickers[key]) pickers[key] = createLinePicker(random)
      return pickers[key]
    }
    function idle(book, avoid) {
      return pickerFor('idle')(linePool('idle', book), avoid)
    }
    return {
      idle: idle,
      phase: function (phase, projection, book, avoid) {
        if (phase === 'idle') return idle(book, avoid)
        var context = linePhaseContext(phase, projection, book)
        var picker = pickerFor(context.key)
        var template = picker(context.pool, avoid)
        var rendered = renderLineTemplate(template, context.params)
        if (rendered === avoid && context.pool.length > 1) {
          rendered = renderLineTemplate(picker(context.pool, avoid), context.params)
        }
        return rendered
      },
      sleep: function (book, avoid) {
        return pickerFor('sleeping')(linePool('sleeping', book), avoid)
      },
    }
  }

  function phaseKeyFor(phase, projection) {
    if (phase === 'idle') return 'idle'
    var tools = toolLabel(projection)
    var error = projection && projection.error ? projection.error.message : ''
    var ended = projection && projection.endedAt ? projection.endedAt : ''
    return [phase, tools, error, ended].join('|')
  }

  var webglSupport = null

  function canUseWebGL() {
    if (webglSupport !== null) return webglSupport
    if (typeof document === 'undefined') return false
    try {
      var canvas = document.createElement('canvas')
      var context = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
      webglSupport = Boolean(context)
      var loseContext = context && context.getExtension && context.getExtension('WEBGL_lose_context')
      if (loseContext) loseContext.loseContext()
    } catch (error) {
      webglSupport = false
    }
    return webglSupport
  }

  function viewportStage() {
    // Deliberately independent of viewport width. DSH animates its window
    // from a small restore size to the final size on startup; a responsive
    // stage used to change the model size mid-animation and diverge between
    // the in-page pet and the tray helper (which has a different window size).
    // Use one fixed stage so size and relative layout never change with
    // fullscreen/window/minimized transitions. The stage is anchored to the
    // body's right/bottom edge (not oversized past the viewport). Models are
    // offset inside it so even the widest classic model (201.6 x 367.6) has
    // padding on every side at 100% and when scaled up.
    return { width: 280, height: 450, scale: 1, x: 72, y: 72 }
  }

  // Numeric IDs refer only to the bundled recordings. A command never supplies
  // a filename or URL. Keep these in the same order as VOICE_IDS.
  var VOICE_FILES = [
    '01_tap', '02_hello', '03_pat', '04_question', '05_giggle', '06_surprise',
    '07_think', '08_success', '09_sad', '10_idle', '11_yawn', '12_sleep',
    '13_nuzzle', '14_cuddle', '15_chuckle', '16_goodnight',
  ]
  var VOICE_MIN = 1
  var VOICE_MAX = VOICE_FILES.length
  var VOICE_POOLS = {
    hello: [2], tap: [1, 5, 6, 13], pat: [3, 14, 15],
    idle: [10, 1, 2, 13], thinking: [7, 4],
    waiting: [4], success: [8], error: [9], sleeping: [11, 12, 16],
  }

  function createVoicePlayer(assetBase, initialVolume) {
    var volumePercent = normalizeVolume(initialVolume == null ? DEFAULT_VOLUME : initialVolume)
    var current = null
    var lastId = null
    var lastStart = -Infinity
    var state = null

    function stop() {
      var old = current
      current = null
      lastStart = -Infinity
      if (!old) return
      old.onerror = old.onended = null
      old.pause()
      old.removeAttribute('src')
      old.load()
    }

    function setVolume(value) {
      volumePercent = normalizeVolume(value)
      if (!volumePercent) stop()
      else if (current) current.volume = volumePercent / 100
      return volumePercent
    }

    function start(id, allowFallback) {
      var audio = new global.Audio()
      current = audio
      lastId = id
      lastStart = Date.now()
      audio.volume = volumePercent / 100
      audio.onended = function () {
        if (current === audio) current = null
        audio.onended = audio.onerror = null
      }
      function failed(error) {
        // An old load or play() may reject after stop() or a new gesture.
        if (current !== audio) return
        stop()
        var name = error && error.name
        if (name === 'NotAllowedError' || name === 'AbortError') return
        if (allowFallback && volumePercent) start(id === 1 ? 2 : 1, false)
      }
      audio.onerror = failed
      try {
        audio.src = assetUrl(assetBase, 'chirps/lark/' + VOICE_FILES[id - 1] + '.wav')
        var playing = audio.play()
        if (playing && typeof playing.catch === 'function') playing.catch(failed)
      } catch (err) { failed(err) }
      return id
    }

    function play(cue, automatic) {
      if (!volumePercent || (state && (!state.enabled || state.hidden)) || typeof global.Audio !== 'function') return null
      if (cue === undefined) cue = 'hello'
      var pool = Object.prototype.hasOwnProperty.call(VOICE_POOLS, cue) ? VOICE_POOLS[cue] : null
      var id = pool ? pickRandom(pool, lastId) : cue
      if (!Number.isInteger(id) || id < VOICE_MIN || id > VOICE_MAX) return null
      var age = Date.now() - lastStart
      // A click can replace a long call. Bursts never queue and a timer never
      // interrupts a gesture. Allow a stalled request to recover next time.
      if (age >= 0 && (age < VOICE_GAP_MS || (automatic && current && age < 2500))) return null
      stop()
      return start(id, true)
    }

    // One player in the Client handles both DSH display modes. Standalone
    // preview has its own player. Renderer snapshots never replay a cue.
    function sync(settings, phase, sleeping, session, announce) {
      var before = state
      state = {
        enabled: settings.voice, hidden: settings.hidden, session: session,
        phase: sleeping && phase === 'idle' ? 'sleeping' : phase,
      }
      setVolume(settings.volume)
      if (!state.enabled || state.hidden) { stop(); return }
      if (!before || announce === false) return
      if (!before.enabled) { play('hello'); return }
      if (before.hidden || before.session !== session || before.phase === state.phase) return
      if (state.phase === 'sleeping') {
        stop()
        play('sleeping')
      } else if (state.phase === 'waiting' || state.phase === 'success' || state.phase === 'error') {
        play(state.phase)
      }
    }

    return {
      play: play, stop: stop, sync: sync,
      setVolume: setVolume,
      getVolume: function () { return volumePercent },
      configured: true,
    }
  }

  // ------------------------------------------------ Naidan realtime rig ----
  // This is a Canvas 2D implementation of source-art/naidan_rig_spec.json.
  // Geometry is expressed in that spec's 560x554 reference coordinate system
  // and mapped uniformly into the plugin's 800x1040 stage (scale 1.27).
  var RIG_WIDTH = 800
  var RIG_HEIGHT = 1040
  var RIG_SPEC_SCALE = 1.27
  var RIG_FLOOR = 736.58
  var RIG_SPEC_TX = 400 - 279 * RIG_SPEC_SCALE
  var RIG_SPEC_TY = RIG_FLOOR - 505 * RIG_SPEC_SCALE
  var NAIDAN_GEOMETRY = {
    anchor: { x: 279, y: 505 },
    body: { x: 279, y: 280.5, w: 386, h: 449 },
    eyeLeft: { x: 216.5, y: 141, irisW: 41, irisH: 44, pupilX: 214.5, pupilY: 142.5, pupilW: 21, pupilH: 23 },
    eyeRight: { x: 340.5, y: 140.5, irisW: 41, irisH: 43, pupilX: 342.5, pupilY: 142.5, pupilW: 21, pupilH: 23 },
    socketW: 56, socketH: 56, lidW: 48, lidH: 30, smileW: 48, smileH: 18,
    mouthClosed: { x: 281, y: 170.5, w: 86, h: 31 },
    mouthOpen: { x: 281, y: 172.5, w: 86, h: 42 },
    eyeShiftX: 10, eyeShiftY: 8, irisFollow: 0.60, pupilFollow: 1.00,
    faceShiftX: 38, faceShiftY: 28, eyeNear: 1.0, eyeFar: 0.82, mouthDepth: 1.25,
    farForeshorten: 0.22, nearForeshorten: 0.04,
    rootTranslateX: 2.2, rootTranslateY: 1.6, rootBreathY: 4.0,
    rootRotateBody: 0.9, rootRotateAngle: 0.35, rootBreathScaleX: 0.025, rootBreathScaleY: 0.020,
  }
  var RIG_PIECE_NAMES = [
    'body', 'socket_l', 'socket_r', 'iris_l', 'iris_r', 'pupil_l', 'pupil_r',
    'lid_l', 'lid_r', 'eye_arc_l', 'eye_arc_r', 'mouth_open', 'mouth_closed',
  ]
  var NAIDAN_PARAM_IDS = [
    'ParamAngleX', 'ParamAngleY', 'ParamAngleZ',
    'ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBodyAngleZ', 'ParamBreath',
    'ParamEyeBallX', 'ParamEyeBallY', 'ParamEyeLOpen', 'ParamEyeROpen',
    'ParamEyeLSmile', 'ParamEyeRSmile', 'ParamMouthOpenY', 'ParamMouthForm',
  ]
  var NAIDAN_PARAM_LIMITS = {
    ParamAngleX: [-30, 30], ParamAngleY: [-30, 30], ParamAngleZ: [-15, 15],
    ParamBodyAngleX: [-10, 10], ParamBodyAngleY: [-10, 10], ParamBodyAngleZ: [-10, 10],
    ParamBreath: [0, 1], ParamEyeBallX: [-1, 1], ParamEyeBallY: [-1, 1],
    ParamEyeLOpen: [0, 1], ParamEyeROpen: [0, 1], ParamEyeLSmile: [0, 1], ParamEyeRSmile: [0, 1],
    ParamMouthOpenY: [0, 1], ParamMouthForm: [-1, 1],
  }
  var NAIDAN_BODY_MESH = { cols: 9, rows: 11 }
  var NAIDAN_BODY_PROFILE = [
    { v: 0.02, widthRatio: 0.250 }, { v: 0.10, widthRatio: 0.531 },
    { v: 0.20, widthRatio: 0.717 }, { v: 0.30, widthRatio: 0.845 },
    { v: 0.40, widthRatio: 0.930 }, { v: 0.50, widthRatio: 0.984 },
    { v: 0.60, widthRatio: 1.000 }, { v: 0.70, widthRatio: 0.981 },
    { v: 0.80, widthRatio: 0.903 }, { v: 0.90, widthRatio: 0.733 },
    { v: 0.98, widthRatio: 0.415 },
  ]
  var RIG_MOUTH_FORM = {
    thinking: 0.30, work: 0.55, question: 0.25, success: 1.0, laugh: 1.0, smile: 0.9,
    shock: 0.05, surprise: 0.25, squint: 0.20, sad: -0.45, error: -0.45, sleep: 0.45, idle: 0.45,
  }
  var RIG_GROUP_MODES = {
    Tap: 'smile', 'Tap@Body': 'laugh', 'Flick@Body': 'surprise',
    Foot: 'shock', Question: 'question', Squint: 'squint', Shock: 'shock',
    Sad: 'sad', Smile: 'smile', Sleeping: 'sleep', Notify: 'work', Idle: 'idle',
  }

  function clampUnit(value) {
    var n = Number(value)
    if (!Number.isFinite(n)) return 0
    return Math.max(-1, Math.min(1, n))
  }

  function clampRange(value, min, max) {
    var n = Number(value)
    if (!Number.isFinite(n)) return min
    return Math.max(min, Math.min(max, n))
  }

  function clampNaidanParam(id, value) {
    var range = NAIDAN_PARAM_LIMITS[id] || [-Infinity, Infinity]
    return clampRange(value, range[0], range[1])
  }

  function smoothstep(edge0, edge1, value) {
    var t = clampRange((value - edge0) / (edge1 - edge0), 0, 1)
    return t * t * (3 - 2 * t)
  }

  function naidanBodyWidthAt(v) {
    var profile = NAIDAN_BODY_PROFILE
    if (v <= profile[0].v) return profile[0].widthRatio
    for (var i = 1; i < profile.length; i += 1) {
      if (v <= profile[i].v) {
        var a = profile[i - 1]
        var b = profile[i]
        return a.widthRatio + (b.widthRatio - a.widthRatio) * (v - a.v) / (b.v - a.v)
      }
    }
    return profile[profile.length - 1].widthRatio
  }

  var NAIDAN_EGG_LOOP = (function buildNaidanEggLoop() {
    var pts = [{ nx: 0, ny: -0.5 }]
    for (var i = 0; i < NAIDAN_BODY_PROFILE.length; i += 1) {
      var s = NAIDAN_BODY_PROFILE[i]
      pts.push({ nx: s.widthRatio * 0.5, ny: s.v - 0.5 })
    }
    pts.push({ nx: 0, ny: 0.5 })
    for (var j = NAIDAN_BODY_PROFILE.length - 1; j >= 0; j -= 1) {
      var s2 = NAIDAN_BODY_PROFILE[j]
      pts.push({ nx: -s2.widthRatio * 0.5, ny: s2.v - 0.5 })
    }
    return pts
  })()

  var NAIDAN_EGG_BEZIERS = (function buildNaidanEggBeziers() {
    var pts = NAIDAN_EGG_LOOP
    var n = pts.length
    var tangents = []
    for (var i = 0; i < n; i += 1) {
      var prev = pts[(i - 1 + n) % n]
      var curr = pts[i]
      var next = pts[(i + 1) % n]
      var dx1 = curr.nx - prev.nx
      var dy1 = curr.ny - prev.ny
      var dx2 = next.nx - curr.nx
      var dy2 = next.ny - curr.ny
      var d1 = Math.hypot(dx1, dy1) || 1e-4
      var d2 = Math.hypot(dx2, dy2) || 1e-4
      // Chord-weighted smooth tangent: guarantees zero overshoot at poles and C1 continuity.
      var tx = (dx1 / d1 + dx2 / d2) * 0.5
      var ty = (dy1 / d1 + dy2 / d2) * 0.5
      var tlen = Math.hypot(tx, ty) || 1
      tangents.push({ x: tx / tlen, y: ty / tlen })
    }
    var segs = []
    for (var k = 0; k < n; k += 1) {
      var p0 = pts[k]
      var p1 = pts[(k + 1) % n]
      var t0 = tangents[k]
      var t1 = tangents[(k + 1) % n]
      var chord = Math.hypot(p1.nx - p0.nx, p1.ny - p0.ny)
      var handle = chord * 0.34
      segs.push({
        x0: p0.nx, y0: p0.ny,
        cx1: p0.nx + t0.x * handle, cy1: p0.ny + t0.y * handle,
        cx2: p1.nx - t1.x * handle, cy2: p1.ny - t1.y * handle,
        x1: p1.nx, y1: p1.ny,
      })
    }
    return segs
  })()

  function traceNaidanEggPath(ctx, cx, cy, w, h) {
    var segs = NAIDAN_EGG_BEZIERS
    ctx.beginPath()
    ctx.moveTo(cx + segs[0].x0 * w, cy + segs[0].y0 * h)
    for (var i = 0; i < segs.length; i += 1) {
      var s = segs[i]
      ctx.bezierCurveTo(
        cx + s.cx1 * w, cy + s.cy1 * h,
        cx + s.cx2 * w, cy + s.cy2 * h,
        cx + s.x1 * w, cy + s.y1 * h,
      )
    }
    ctx.closePath()
  }

  var NAIDAN_ROLL_CONTOUR = (function buildNaidanRollContour() {
    var w = NAIDAN_GEOMETRY.body.w
    var h = NAIDAN_GEOMETRY.body.h
    var segs = NAIDAN_EGG_BEZIERS
    var pts = []
    var subSteps = 8
    for (var i = 0; i < segs.length; i += 1) {
      var s = segs[i]
      for (var k = 0; k < subSteps; k += 1) {
        var t = k / subSteps
        var mt = 1 - t
        var nx = mt * mt * mt * s.x0 + 3 * mt * mt * t * s.cx1 + 3 * mt * t * t * s.cx2 + t * t * t * s.x1
        var ny = mt * mt * mt * s.y0 + 3 * mt * mt * t * s.cy1 + 3 * mt * t * t * s.cy2 + t * t * t * s.y1
        pts.push({ x: nx * w, y: ny * h })
      }
    }
    return pts
  })()

  function naidanRollContact(angleRad) {
    var theta = Number(angleRad) || 0
    var s = Math.sin(theta)
    var c = Math.cos(theta)
    var maxY = -Infinity
    for (var i = 0; i < NAIDAN_ROLL_CONTOUR.length; i += 1) {
      var pt = NAIDAN_ROLL_CONTOUR[i]
      var ry = pt.x * s + pt.y * c
      if (ry > maxY) maxY = ry
    }
    var sumX = 0
    var weightSum = 0
    for (var j = 0; j < NAIDAN_ROLL_CONTOUR.length; j += 1) {
      var p2 = NAIDAN_ROLL_CONTOUR[j]
      var y2 = p2.x * s + p2.y * c
      var gap = maxY - y2
      if (gap <= 10) {
        var w = Math.exp(-gap / 2.2)
        var x2 = p2.x * c - p2.y * s
        sumX += x2 * w
        weightSum += w
      }
    }
    return {
      supportY: maxY,
      contactDx: weightSum > 0 ? sumX / weightSum : 0,
      shadowScaleX: 1 + 0.24 * Math.abs(s),
    }
  }

  /**
   * Compact horizontal rolling corridor relative to `#robot`'s home position.
   * Respects the user's `rollDistance` setting (scaled with `scale`) while
   * clamping cleanly inside the viewport margins.
   */
  function computeRollBounds(robotRect, viewportWidth, scale, rollDistance) {
    var s = normalizeScale(scale)
    var vw = Math.max(0, Number(viewportWidth) || 0)
    var baseDistance = rollDistance == null ? ROLL_DISTANCE_DEFAULT : normalizeRollDistance(rollDistance)
    var desiredSpan = Math.round(baseDistance * s)
    if (!robotRect || !Number.isFinite(robotRect.right) || vw <= 0) {
      return { minX: -Math.round(desiredSpan * 0.65), maxX: Math.round(desiredSpan * 0.35) }
    }
    // `.naiwa_body` scales from `right bottom`; unscaled egg center is 150 px
    // left of `#robot`'s right edge and sideways egg half-width is ~107 px.
    var eggCenterX = robotRect.right - 150 * s
    var eggSideRadius = 107 * s
    var margin = 12
    var availRight = Math.max(0, Math.floor((vw - margin) - (eggCenterX + eggSideRadius)))
    var availLeft = Math.max(0, Math.floor((eggCenterX - eggSideRadius) - margin))
    var halfSpan = Math.round(desiredSpan * 0.5)
    var rightRoom = Math.min(availRight, halfSpan)
    var leftRoom = Math.min(availLeft, Math.max(halfSpan, desiredSpan - rightRoom))
    // If left hit the edge, let right absorb remaining span up to availRight.
    if (leftRoom + rightRoom < desiredSpan) {
      rightRoom = Math.min(availRight, desiredSpan - leftRoom)
    }
    return {
      minX: -Math.max(0, Math.round(leftRoom)),
      maxX: Math.max(0, Math.round(rightRoom)),
    }
  }

  function normalizeAngleSigned(rad) {
    var twoPi = Math.PI * 2
    var a = ((rad % twoPi) + twoPi) % twoPi
    return a > Math.PI ? a - twoPi : a
  }

  function defaultNaidanParams() {
    return {
      ParamAngleX: 0, ParamAngleY: 0, ParamAngleZ: 0,
      ParamBodyAngleX: 0, ParamBodyAngleY: 0, ParamBodyAngleZ: 0,
      ParamBreath: 0, ParamEyeBallX: 0, ParamEyeBallY: 0,
      ParamEyeLOpen: 1, ParamEyeROpen: 1, ParamEyeLSmile: 0, ParamEyeRSmile: 0,
      ParamMouthOpenY: 0, ParamMouthForm: 0,
    }
  }

  function copyNaidanParams(source) {
    var out = {}
    for (var i = 0; i < NAIDAN_PARAM_IDS.length; i += 1) out[NAIDAN_PARAM_IDS[i]] = source[NAIDAN_PARAM_IDS[i]]
    return out
  }

  function loadNaidanImage(url) {
    return new Promise(function (resolve, reject) {
      var image = new Image()
      image.decoding = 'async'
      image.onload = function () { resolve(image) }
      image.onerror = function () { reject(new Error('Cannot load Naidan part: ' + url)) }
      image.src = url
    })
  }

  function createNaidanRig(host, assetBase, onFallback, options) {
    var rigOptions = options || {}
    var onRollOffset = typeof rigOptions.onRollOffset === 'function' ? rigOptions.onRollOffset : null
    var doc = global.document
    var canvas = doc.createElement('canvas')
    canvas.width = RIG_WIDTH
    canvas.height = RIG_HEIGHT
    canvas.className = 'naiwa-rig-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.display = 'block'
    var context
    try { context = canvas.getContext('2d') } catch (error) { context = null }
    if (!context) {
      if (typeof onFallback === 'function') onFallback('no-canvas')
      return Promise.resolve(false)
    }
    try { host.replaceChildren(canvas) } catch (error) { host.innerHTML = ''; host.appendChild(canvas) }

    var images = Object.create(null)
    var destroyed = false
    var elapsed = 0
    var lastTick = null
    var rafId = 0
    var timerId = 0
    var lastPaint = 0
    var phase = 'idle'
    var sleepingNow = false
    var groupMode = ''
    var groupUntil = 0
    var pointer = { x: 0, y: 0, active: false, releaseAt: 0 }
    var look = { x: 0, y: 0 }
    var blink = { nextAt: 1.9, start: -1 }
    var darkTheme = false
    var warmGlow = false
    var prefersReducedMotion = false
    var current = defaultNaidanParams()
    var rendered = current
    var bodyLayerCanvas = null
    var bodyLayerCtx = null
    try {
      var off = doc.createElement('canvas')
      off.width = RIG_WIDTH
      off.height = RIG_HEIGHT
      var offCtx = off.getContext && off.getContext('2d')
      if (offCtx && typeof offCtx.bezierCurveTo === 'function' && typeof offCtx.createLinearGradient === 'function' && typeof offCtx.fillRect === 'function') {
        bodyLayerCanvas = off
        bodyLayerCtx = offCtx
      }
    } catch (error) { /* optional offscreen relighting layer */ }
    var activeRollFrame = null
    var roll = {
      enabled: false,
      paused: false,
      minX: -101,
      maxX: 55,
      phase: 'idle',
      dir: -1,
      offsetX: 0,
      angle: 0,
      sweepStartX: 0,
      sweepEndX: 0,
      sweepStartAngle: 0,
      sweepEndAngle: 0,
      sweepTime: 0,
      sweepDuration: 2.7,
      pauseTime: 0,
      pauseDuration: 0.65,
      wobbleAmp: 0,
      lastReportedX: null,
    }

    function emitRollOffset(force) {
      if (!onRollOffset) return
      var value = Math.abs(roll.offsetX) < 0.05 ? 0 : roll.offsetX
      if (!force && roll.lastReportedX !== null && Math.abs(value - roll.lastReportedX) < 0.05) return
      roll.lastReportedX = value
      try { onRollOffset(value) } catch (error) { /* ignore host callback error */ }
    }

    function rollDurationFor(mode, travelPx) {
      var base = 2.7
      if (mode === 'success' || mode === 'laugh' || mode === 'smile') base = 2.2
      else if (mode === 'thinking' || mode === 'question' || mode === 'sad' || mode === 'error') base = 3.2
      var span = Math.max(40, Number(travelPx) || ROLL_DISTANCE_DEFAULT)
      var scaled = base * clampRange(0.70 + span / 520, 0.78, 1.85)
      if (prefersReducedMotion) scaled *= 1.65
      return scaled
    }

    function beginRollLeg(dir, mode) {
      var targetX = dir > 0 ? roll.maxX : roll.minX
      var startAngle = normalizeAngleSigned(roll.angle)
      var travel = Math.abs(targetX - roll.offsetX)
      // Longer user-chosen distances add a second full 360-degree turn so
      // rotation stays naturally paced and always lands upright at 0 mod 2pi.
      var turns = travel >= 310 ? 2 : 1
      roll.dir = dir
      roll.phase = 'rolling'
      roll.sweepStartX = roll.offsetX
      roll.sweepEndX = targetX
      roll.sweepStartAngle = startAngle
      roll.sweepEndAngle = dir * Math.PI * 2 * turns
      roll.sweepTime = 0
      roll.sweepDuration = rollDurationFor(mode, travel)
    }

    function stepRolling(deltaSeconds, mode, motionScale) {
      if (roll.paused) return
      var dt = Math.max(0, Number(deltaSeconds) || 0)
      var wantActive = roll.enabled && !sleepingNow
      if (wantActive) {
        if (roll.phase === 'idle' || roll.phase === 'returning') {
          var mid = (roll.minX + roll.maxX) / 2
          var initialDir = roll.offsetX > mid ? -1 : (roll.offsetX < mid ? 1 : (Math.abs(roll.minX) >= Math.abs(roll.maxX) ? -1 : 1))
          beginRollLeg(initialDir, mode)
        }
        if (roll.phase === 'rolling') {
          roll.sweepTime += dt
          var u = clampRange(roll.sweepTime / Math.max(0.1, roll.sweepDuration), 0, 1)
          var s = 0.5 - 0.5 * Math.cos(Math.PI * u)
          var baseTheta = roll.sweepStartAngle + (roll.sweepEndAngle - roll.sweepStartAngle) * s
          // Subtle egg-inertia modulation: gently crests over tall ends and
          // tumbles with lively plump momentum across the horizontal sides.
          roll.angle = baseTheta - 0.11 * Math.sin(2 * baseTheta)
          var spanAngle = roll.sweepEndAngle - roll.sweepStartAngle
          var progress = Math.abs(spanAngle) > 1e-4
            ? clampRange((roll.angle - roll.sweepStartAngle) / spanAngle, 0, 1)
            : s
          roll.offsetX = roll.sweepStartX + (roll.sweepEndX - roll.sweepStartX) * progress
          if (u >= 1) {
            roll.angle = 0
            roll.offsetX = roll.sweepEndX
            roll.phase = 'turnPause'
            roll.pauseTime = 0
            roll.wobbleAmp = roll.dir * 0.14 * motionScale
            // Rest slightly longer at the home-closest end so Naidan lingers
            // near its resting corner rather than the workspace side.
            var closerToHome = Math.abs(roll.sweepEndX) <= Math.abs(roll.dir > 0 ? roll.minX : roll.maxX)
            roll.pauseDuration = closerToHome ? 0.95 : 0.55
          }
        } else if (roll.phase === 'turnPause') {
          roll.pauseTime += dt
          var wobble = roll.wobbleAmp * Math.exp(-5.5 * roll.pauseTime) * Math.sin(13 * roll.pauseTime)
          roll.angle = wobble
          roll.offsetX = clampRange(roll.sweepEndX + wobble * 18, roll.minX, roll.maxX)
          if (roll.pauseTime >= roll.pauseDuration) {
            var nextDir = roll.offsetX <= (roll.minX + roll.maxX) / 2 ? 1 : -1
            beginRollLeg(nextDir, mode)
          }
        }
      } else if (roll.phase !== 'idle') {
        if (roll.phase !== 'returning') {
          roll.phase = 'returning'
          roll.sweepStartX = roll.offsetX
          roll.sweepEndX = 0
          roll.sweepStartAngle = normalizeAngleSigned(roll.angle)
          roll.sweepEndAngle = 0
          roll.sweepTime = 0
          roll.sweepDuration = clampRange(
            0.45 + Math.abs(roll.offsetX) / 180 + Math.abs(roll.sweepStartAngle) / 6,
            0.45,
            1.35,
          )
        }
        roll.sweepTime += dt
        var ru = clampRange(roll.sweepTime / Math.max(0.1, roll.sweepDuration), 0, 1)
        var rs = 1 - Math.pow(1 - ru, 3)
        roll.offsetX = roll.sweepStartX * (1 - rs)
        roll.angle = roll.sweepStartAngle * (1 - rs)
        if (ru >= 1) {
          roll.offsetX = 0
          roll.angle = 0
          roll.phase = 'idle'
        }
      }
      emitRollOffset(false)
    }
    try {
      prefersReducedMotion = Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches)
    } catch (error) { /* optional */ }
    var now = function () {
      if (global.performance && typeof global.performance.now === 'function') return global.performance.now()
      return Date.now()
    }
    var requestFrame = typeof global.requestAnimationFrame === 'function'
      ? function (callback) { return global.requestAnimationFrame(callback) }
      : function (callback) { return global.setTimeout(function () { callback(now()) }, 16) }
    var cancelFrame = typeof global.cancelAnimationFrame === 'function'
      ? function (id) { global.cancelAnimationFrame(id) }
      : function (id) { global.clearTimeout(id) }

    function image(name) {
      return images[String(name || '').replace(/\.png$/, '')] || null
    }

    function drawSized(name, cx, cy, w, h, scaleY) {
      var img = image(name)
      if (!img) return
      var hh = h * (scaleY == null ? 1 : scaleY)
      context.drawImage(img, cx - w / 2, cy - hh / 2, w, hh)
    }

    // recommended_mesh rows (11) follow silhouette_and_color_profile: a subtle
    // breath bulge and spherical pitch use the sampled width profile instead
    // of stretching the whole egg as a plain rectangle. When rolling, switch
    // to a smooth vector-clipped single-draw body + world-space studio
    // relighting so there are no rotated strip notches or upside-down shadows.
    function drawRollingBodyLayer(img, rf) {
      var g = NAIDAN_GEOMETRY
      var bctx = bodyLayerCtx
      bctx.save()
      bctx.setTransform(1, 0, 0, 1, 0, 0)
      bctx.globalCompositeOperation = 'source-over'
      bctx.globalAlpha = 1
      bctx.clearRect(0, 0, RIG_WIDTH, RIG_HEIGHT)
      bctx.imageSmoothingEnabled = true
      if ('imageSmoothingQuality' in bctx) bctx.imageSmoothingQuality = 'high'

      // Draw body clipped to an inset C1 Bezier egg silhouette (trims the
      // raw flood-fill rim & dark bottom cutout edge from body.png).
      bctx.save()
      bctx.translate(RIG_SPEC_TX, RIG_SPEC_TY)
      bctx.scale(RIG_SPEC_SCALE, RIG_SPEC_SCALE)
      bctx.translate(g.body.x, g.body.y + rf.rollLiftY)
      bctx.rotate(rf.angle)
      bctx.translate(-g.body.x, -g.body.y)
      bctx.translate(g.anchor.x + rf.rootTx, g.anchor.y + rf.rootTy)
      bctx.rotate(rf.rootRot)
      bctx.scale(rf.rootSx, rf.rootSy)
      bctx.translate(-g.anchor.x, -g.anchor.y)
      traceNaidanEggPath(bctx, g.body.x, g.body.y, g.body.w * 0.99, g.body.h * 0.99)
      bctx.clip()
      bctx.drawImage(img, g.body.x - g.body.w / 2, g.body.y - g.body.h / 2, g.body.w, g.body.h)
      bctx.restore()

      // Smooth world-space studio relighting: seamlessly blends out the
      // rotated baked shadow/highlight and keeps creamy upper-left key light
      // and warm floor-facing 3D volume stable in world space at all angles.
      var relightMix = smoothstep(0.0, 0.35, Math.abs(Math.sin(rf.angle * 0.5)))
      if (relightMix > 0.002) {
        var absSin = Math.abs(Math.sin(rf.angle))
        var absCos = Math.abs(Math.cos(rf.angle))
        var worldCx = 400 + rf.rootTx * RIG_SPEC_SCALE * Math.cos(rf.angle)
        var worldCy = RIG_FLOOR - rf.supportY * RIG_SPEC_SCALE
        var rx = (g.body.w * 0.5 * absCos + g.body.h * 0.5 * absSin) * RIG_SPEC_SCALE
        var ry = rf.supportY * RIG_SPEC_SCALE
        var rMax = Math.max(rx, ry)
        var rMin = Math.min(rx, ry)

        bctx.globalCompositeOperation = 'source-atop'

        // 1. Neutralize rotated baked lighting while retaining subtle texture.
        bctx.globalAlpha = relightMix * 0.86
        var baseGrad = bctx.createRadialGradient(
          worldCx - rx * 0.10, worldCy - ry * 0.14, rMin * 0.08,
          worldCx, worldCy, rMax * 1.15,
        )
        baseGrad.addColorStop(0, '#f7d87a')
        baseGrad.addColorStop(0.62, '#f2c85c')
        baseGrad.addColorStop(1, '#e7b446')
        bctx.fillStyle = baseGrad
        bctx.fillRect(0, 0, RIG_WIDTH, RIG_HEIGHT)

        // 2. Soft upper-left studio key highlight (always world-space top-left).
        bctx.globalAlpha = relightMix
        var keyGrad = bctx.createRadialGradient(
          worldCx - rx * 0.30, worldCy - ry * 0.36, rMin * 0.04,
          worldCx - rx * 0.22, worldCy - ry * 0.28, rMax * 1.12,
        )
        keyGrad.addColorStop(0, 'rgba(255, 250, 224, 0.62)')
        keyGrad.addColorStop(0.42, 'rgba(255, 241, 186, 0.24)')
        keyGrad.addColorStop(0.76, 'rgba(255, 232, 160, 0.04)')
        keyGrad.addColorStop(1, 'rgba(255, 232, 160, 0)')
        bctx.fillStyle = keyGrad
        bctx.fillRect(0, 0, RIG_WIDTH, RIG_HEIGHT)

        // 3. Soft floor-facing 3D form shadow & contact grounding.
        var shadeGrad = bctx.createLinearGradient(
          worldCx - rx * 0.20, worldCy - ry * 0.95,
          worldCx + rx * 0.16, RIG_FLOOR + 12,
        )
        shadeGrad.addColorStop(0, 'rgba(255, 246, 208, 0.05)')
        shadeGrad.addColorStop(0.50, 'rgba(195, 130, 32, 0)')
        shadeGrad.addColorStop(0.75, 'rgba(180, 112, 22, 0.17)')
        shadeGrad.addColorStop(0.91, 'rgba(150, 86, 15, 0.36)')
        shadeGrad.addColorStop(1, 'rgba(128, 70, 12, 0.46)')
        bctx.fillStyle = shadeGrad
        bctx.fillRect(0, 0, RIG_WIDTH, RIG_HEIGHT)

        // 4. Subtle volumetric rim falloff so the rounded silhouette feels silky 3D.
        var rimGrad = bctx.createRadialGradient(
          worldCx - rx * 0.16, worldCy - ry * 0.18, rMin * 0.54,
          worldCx, worldCy, rMax * 1.16,
        )
        rimGrad.addColorStop(0, 'rgba(165, 102, 22, 0)')
        rimGrad.addColorStop(0.68, 'rgba(165, 102, 22, 0.05)')
        rimGrad.addColorStop(0.89, 'rgba(148, 86, 16, 0.19)')
        rimGrad.addColorStop(1, 'rgba(130, 72, 12, 0.30)')
        bctx.fillStyle = rimGrad
        bctx.fillRect(0, 0, RIG_WIDTH, RIG_HEIGHT)

        if (warmGlow) {
          bctx.globalAlpha = relightMix * 0.16
          var nightRim = bctx.createRadialGradient(
            worldCx, worldCy - ry * 0.45, rMin * 0.1,
            worldCx, worldCy, rMax * 1.1,
          )
          nightRim.addColorStop(0, 'rgba(255, 232, 152, 0.8)')
          nightRim.addColorStop(1, 'rgba(255, 210, 105, 0)')
          bctx.fillStyle = nightRim
          bctx.fillRect(0, 0, RIG_WIDTH, RIG_HEIGHT)
        }
      }
      bctx.restore()
    }

    function drawBodyMesh(p, sinBreath, motionScale) {
      var img = image('body')
      if (!img) return
      var g = NAIDAN_GEOMETRY
      if (activeRollFrame) {
        if (bodyLayerCanvas && bodyLayerCtx && typeof context.setTransform === 'function') {
          drawRollingBodyLayer(img, activeRollFrame)
          context.save()
          context.setTransform(1, 0, 0, 1, 0, 0)
          context.drawImage(bodyLayerCanvas, 0, 0)
          context.restore()
          return
        }
        // Fallback for minimal test contexts without offscreen gradients/setTransform.
        context.drawImage(img, g.body.x - g.body.w / 2, g.body.y - g.body.h / 2, g.body.w, g.body.h)
        return
      }
      var top = g.body.y - g.body.h / 2
      var rows = NAIDAN_BODY_MESH.rows
      var pitch = p.ParamAngleY / 30
      for (var row = 0; row < rows; row += 1) {
        var v0 = row / rows
        var v1 = (row + 1) / rows
        var vm = (v0 + v1) / 2
        var wr = naidanBodyWidthAt(vm)
        var widthFactor = 1 + sinBreath * (wr - 0.65) * 0.04 * motionScale
          + pitch * (0.5 - vm) * 0.012 * motionScale
        var dx = pitch * (0.5 - vm) * 5.0 * motionScale
        var w = g.body.w * widthFactor
        var h = g.body.h * (v1 - v0)
        context.drawImage(img, 0, img.height * v0, img.width, img.height * (v1 - v0),
          g.body.x - w / 2 + dx, top + g.body.h * v0 - 0.25, w, h + 0.5)
      }
    }

    // Seven columns correspond to mouth_spec's contour profile samples. A
    // positive ParamMouthForm raises the mouth corners (smile curve), a
    // negative value lowers them. This adds the one template parameter that
    // the earlier 14-parameter rig_spec did not define.
    function drawMouthForm(name, cx, cy, w, h, form, scaleY) {
      var img = image(name)
      if (!img) return
      var cols = activeRollFrame ? 14 : 7
      var overlapSrc = activeRollFrame ? 0.25 : 0.5
      var overlapDst = activeRollFrame ? 0.35 : 0.6
      var bow = -clampRange(form, -1, 1) * 4.2
      for (var col = 0; col < cols; col += 1) {
        var u0 = col / cols - 0.5
        var u1 = (col + 1) / cols - 0.5
        var um = (u0 + u1) / 2
        var dy = bow * Math.pow(Math.abs(um) / 0.5, 1.7)
        context.drawImage(img, img.width * col / cols, 0, img.width / cols + overlapSrc, img.height,
          cx + w * u0, cy - h * scaleY / 2 + dy, w / cols + overlapDst, h * scaleY)
      }
    }

    function sparkle(cx, cy, radius, alpha) {
      context.save()
      context.globalAlpha = alpha
      context.fillStyle = '#ffd768'
      context.beginPath()
      for (var i = 0; i < 8; i += 1) {
        var r = i % 2 === 0 ? radius : radius * 0.28
        var a = -Math.PI / 2 + i * Math.PI / 4
        var x = cx + Math.cos(a) * r
        var y = cy + Math.sin(a) * r
        if (i === 0) context.moveTo(x, y); else context.lineTo(x, y)
      }
      context.closePath()
      context.fill()
      context.restore()
    }

    function drawMoodMarks(mode, seconds) {
      if (mode === 'success' || mode === 'laugh' || mode === 'smile') {
        var pulse = 0.55 + 0.45 * Math.sin(seconds * 5)
        sparkle(600, 150, 19 * (0.7 + 0.3 * pulse), 0.72 * pulse + 0.2)
        sparkle(626, 216, 11, 0.65)
        sparkle(204, 178, 12, 0.55)
      } else if (mode === 'sleep') {
        context.save()
        context.fillStyle = 'rgba(255, 246, 196, 0.76)'
        context.font = '700 30px system-ui, sans-serif'
        for (var i = 0; i < 3; i += 1) {
          var rise = ((seconds * 18 + i * 24) % 68)
          context.globalAlpha = Math.max(0.08, 0.82 - rise / 90)
          context.fillText(i === 0 ? 'z' : 'Z', 566 + i * 24, 160 - rise)
        }
        context.restore()
      } else if (mode === 'question' || mode === 'thinking') {
        context.save()
        context.globalAlpha = 0.55 + 0.22 * Math.sin(seconds * 2.6)
        context.fillStyle = '#ffe07a'
        context.font = '800 42px system-ui, sans-serif'
        context.fillText('?', 580, 150 + Math.sin(seconds * 1.8) * 5)
        context.restore()
      }
    }

    function visualFor(mode) {
      switch (mode) {
        case 'thinking':
          return { gazeX: -0.46, gazeY: 0.46, angleX: -0.16, angleY: 0.10, angleZ: -0.22,
            breathSpeed: 1.45, bounce: 2.0, bounceSpeed: 1.05, sway: 0.075, swaySpeed: 0.9,
            tilt: 0.05, blink: true, eyeOpen: 1, eyeSmile: 0, mouthOpen: 0 }
        case 'work':
          return { gazeX: 0, gazeY: 0.10, angleX: 0, angleY: 0.04, angleZ: 0,
            breathSpeed: 1.75, bounce: 4.5, bounceSpeed: 2.0, sway: 0.055, swaySpeed: 1.15,
            tilt: 0.035, blink: true, eyeOpen: 1, eyeSmile: 0, mouthOpen: 0.65 }
        case 'question':
          return { gazeX: 0.04, gazeY: 0.45, angleX: 0.08, angleY: 0.10, angleZ: 0.20,
            breathSpeed: 1.35, bounce: 2.8, bounceSpeed: 1.5, sway: 0.095, swaySpeed: 0.95,
            tilt: 0.045, blink: true, eyeOpen: 1, eyeSmile: 0, mouthOpen: 0 }
        // Happy states stay wide-eyed. Maxing EyeSmile to 1 collapsed the
        // iris/pupil to a 0.1 slit and showed only a thin eye_smile_arc;
        // a small residual keeps the eyes at 87.4% of full height while
        // leaving the smile arc barely visible on top.
        case 'success':
        case 'laugh':
          return { gazeX: 0, gazeY: 0.08, angleX: 0, angleY: 0.04, angleZ: 0,
            breathSpeed: 2.2, bounce: 8.0, bounceSpeed: 4.2, sway: 0.055, swaySpeed: 1.8,
            tilt: 0.04, blink: false, eyeOpen: 1, eyeSmile: 0.14, mouthOpen: 1 }
        case 'smile':
          return { gazeX: 0, gazeY: 0.10, angleX: 0, angleY: 0.02, angleZ: 0,
            breathSpeed: 1.8, bounce: 4.5, bounceSpeed: 2.7, sway: 0.05, swaySpeed: 1.2,
            tilt: 0.03, blink: false, eyeOpen: 1, eyeSmile: 0.14, mouthOpen: 0.85 }
        case 'shock':
          return { gazeX: 0, gazeY: 0.15, angleX: 0, angleY: 0.05, angleZ: -0.07,
            breathSpeed: 2.0, bounce: 4, bounceSpeed: 3.0, sway: 0.03, swaySpeed: 1.2,
            tilt: 0.02, blink: false, eyeOpen: 1, eyeSmile: 0, mouthOpen: 1 }
        case 'surprise':
          return { gazeX: 0.18, gazeY: 0.42, angleX: 0.10, angleY: 0.08, angleZ: 0.06,
            breathSpeed: 2.3, bounce: 3.2, bounceSpeed: 2.6, sway: 0.035, swaySpeed: 1.2,
            tilt: 0.03, blink: false, eyeOpen: 1, eyeSmile: 0, mouthOpen: 1 }
        case 'squint':
          return { gazeX: 0.35, gazeY: 0.05, angleX: 0.04, angleY: 0.02, angleZ: 0.03,
            breathSpeed: 1.3, bounce: 1.5, bounceSpeed: 0.9, sway: 0.04, swaySpeed: 0.8,
            tilt: 0.02, blink: false, eyeOpen: 0.35, eyeSmile: 0, mouthOpen: 0 }
        case 'sad':
        case 'error':
          return { gazeX: 0, gazeY: -0.46, angleX: 0, angleY: -0.16, angleZ: 0,
            breathSpeed: 1.05, bounce: 0.8, bounceSpeed: 0.6, sway: 0.035, swaySpeed: 0.6,
            tilt: 0.02, blink: true, eyeOpen: 0.35, eyeSmile: 0, mouthOpen: 0 }
        case 'sleep':
          return { gazeX: 0, gazeY: -0.2, angleX: 0, angleY: -0.05, angleZ: 0,
            breathSpeed: 0.55, bounce: 0.5, bounceSpeed: 0.5, sway: 0.085, swaySpeed: 0.4,
            tilt: 0.018, blink: false, eyeOpen: 0, eyeSmile: 0, mouthOpen: 0 }
        default:
          return { gazeX: 0, gazeY: 0, angleX: 0, angleY: 0, angleZ: 0,
            breathSpeed: 1.25, bounce: 2.2, bounceSpeed: 1.0, sway: 0.055, swaySpeed: 0.75,
            tilt: 0.035, blink: true, eyeOpen: 1, eyeSmile: 0, mouthOpen: 0 }
      }
    }

    function modeForNow() {
      var wall = now()
      if (groupMode && wall < groupUntil) return groupMode
      if (groupMode) { groupMode = ''; groupUntil = 0 }
      if (sleepingNow) return 'sleep'
      if (phase === 'thinking') return 'thinking'
      if (phase === 'working') return 'work'
      if (phase === 'waiting') return 'question'
      if (phase === 'success') return 'success'
      if (phase === 'error') return 'sad'
      return 'idle'
    }

    function draw(seconds, deltaSeconds) {
      var mode = modeForNow()
      var visual = visualFor(mode)
      var motionScale = prefersReducedMotion ? 0.35 : 1
      stepRolling(deltaSeconds, mode, motionScale)
      var rollingNow = Math.abs(roll.angle) > 0.0005 || roll.phase === 'rolling'
      // Animate a blink on top of the expression. Never force the filtered
      // open parameter to zero for one frame or reset it during a drag.
      if (visual.blink && seconds >= blink.nextAt) {
        blink.start = seconds
        blink.nextAt = seconds + 2.6 + Math.random() * 2.8
      }
      var blinkTime = seconds - blink.start
      var blinkAmount = smoothstep(0, 0.064, blinkTime) * (1 - smoothstep(0.086, 0.195, blinkTime))

      var ignorePointer = mode === 'sleep' || (visual.eyeSmile || 0) > 0.5
      // Brief leave/enter pairs occur when the pointer crosses native UI
      // surfaces. Hold the last sample for a few frames before easing home.
      var tracking = !ignorePointer && (pointer.active || now() < pointer.releaseAt)
      var targetLookX = tracking ? pointer.x : visual.gazeX
      var targetLookY = tracking ? pointer.y : visual.gazeY
      if (rollingNow) {
        if (tracking) {
          // Rotate world pointer into the egg's local frame so gaze keeps
          // following the cursor accurately even sideways or upside-down.
          var rc = Math.cos(roll.angle)
          var rs = Math.sin(roll.angle)
          var worldX = pointer.x
          var worldY = pointer.y
          targetLookX = clampUnit(worldX * rc - worldY * rs)
          targetLookY = clampUnit(worldX * rs + worldY * rc)
        } else if (roll.phase === 'rolling') {
          targetLookX = clampUnit(roll.dir * 0.36)
          targetLookY = 0.12
        }
      }
      var lookK = 1 - Math.exp(-Math.max(0, deltaSeconds) * (ignorePointer ? 3.5 : 11))
      look.x += (targetLookX - look.x) * lookK
      look.y += (targetLookY - look.y) * lookK

      var breathWave = 0.5 + 0.5 * Math.sin(seconds * visual.breathSpeed)
      var swayWave = Math.sin(seconds * visual.swaySpeed)
      var bounceWave = Math.sin(seconds * visual.bounceSpeed)
      var bounce = bounceWave * bounceWave * visual.bounce * motionScale
      var target = defaultNaidanParams()
      target.ParamAngleX = clampNaidanParam('ParamAngleX', look.x * 30 + visual.angleX * 30)
      target.ParamAngleY = clampNaidanParam('ParamAngleY', look.y * 30 + visual.angleY * 30)
      target.ParamAngleZ = clampNaidanParam('ParamAngleZ', visual.angleZ * 30 + look.x * 2.1 + swayWave * visual.tilt * 30 * motionScale)
      target.ParamBodyAngleX = clampNaidanParam('ParamBodyAngleX', look.x * 1.4 + Math.sin(seconds * visual.swaySpeed * 0.62 + 0.7) * 0.45 * motionScale)
      target.ParamBodyAngleY = clampNaidanParam('ParamBodyAngleY', bounce + (breathWave - 0.5) * 0.35 * motionScale)
      target.ParamBodyAngleZ = clampNaidanParam('ParamBodyAngleZ', swayWave * visual.sway * 15 * motionScale + look.x * 1.0)
      target.ParamBreath = clampNaidanParam('ParamBreath', breathWave)
      target.ParamEyeBallX = clampNaidanParam('ParamEyeBallX', look.x)
      target.ParamEyeBallY = clampNaidanParam('ParamEyeBallY', look.y)
      target.ParamEyeLOpen = visual.eyeOpen == null ? 1 : visual.eyeOpen
      target.ParamEyeROpen = target.ParamEyeLOpen
      target.ParamEyeLSmile = visual.eyeSmile || 0
      target.ParamEyeRSmile = target.ParamEyeLSmile
      target.ParamMouthOpenY = visual.mouthOpen || 0
      target.ParamMouthForm = RIG_MOUTH_FORM[mode] == null ? RIG_MOUTH_FORM.idle : RIG_MOUTH_FORM[mode]
      if (roll.phase === 'rolling') {
        // Playful little grin & joyful "whee" mouth peek while tumbling over upside-down.
        var upsideDown = clampRange((-Math.cos(roll.angle) - 0.25) / 0.75, 0, 1)
        target.ParamMouthOpenY = Math.max(target.ParamMouthOpenY, upsideDown * 0.42)
        target.ParamMouthForm = Math.max(target.ParamMouthForm, 0.75)
      }
      var ease = 1 - Math.exp(-Math.max(0, deltaSeconds) * (mode === 'sleep' ? 3.5 : 11))
      for (var idIndex = 0; idIndex < NAIDAN_PARAM_IDS.length; idIndex += 1) {
        var id = NAIDAN_PARAM_IDS[idIndex]
        current[id] += (target[id] - current[id]) * ease
      }
      var p = current
      if (blinkAmount > 0) {
        p = copyNaidanParams(current)
        p.ParamEyeLOpen *= 1 - blinkAmount
        p.ParamEyeROpen *= 1 - blinkAmount
      }
      rendered = p

      context.clearRect(0, 0, RIG_WIDTH, RIG_HEIGHT)
      context.imageSmoothingEnabled = true
      if ('imageSmoothingQuality' in context) context.imageSmoothingQuality = 'high'
      var g = NAIDAN_GEOMETRY
      var hasRollAngle = Math.abs(roll.angle) > 0.0005
      var rollContact = hasRollAngle ? naidanRollContact(roll.angle) : null
      var rollLiftY = rollContact ? (g.anchor.y - g.body.y) - rollContact.supportY : 0
      var haloCy = 470 + rollLiftY * RIG_SPEC_SCALE * 0.7
      if (warmGlow) {
        var halo = context.createRadialGradient(400, haloCy, 30, 400, haloCy, 380)
        halo.addColorStop(0, 'rgba(255, 208, 98, 0.16)')
        halo.addColorStop(0.55, 'rgba(255, 183, 68, 0.07)')
        halo.addColorStop(1, 'rgba(255, 183, 68, 0)')
        context.fillStyle = halo
        context.beginPath()
        context.ellipse(400, haloCy + 20, 340, 420, 0, 0, Math.PI * 2)
        context.fill()
      }
      var shadowX = 400 + (p.ParamBodyAngleX * 2.2 + (rollContact ? rollContact.contactDx : 0)) * RIG_SPEC_SCALE
      var shadowScaleX = rollContact ? rollContact.shadowScaleX : 1
      context.save()
      context.translate(shadowX, RIG_FLOOR + 7)
      context.scale(shadowScaleX, 0.20)
      var shadow = context.createRadialGradient(0, 0, 8, 0, 0, 178)
      shadow.addColorStop(0, hasRollAngle ? 'rgba(80, 52, 16, 0.17)' : 'rgba(80, 55, 18, 0.23)')
      shadow.addColorStop(0.58, hasRollAngle ? 'rgba(80, 52, 16, 0.08)' : 'rgba(80, 55, 18, 0.10)')
      shadow.addColorStop(1, 'rgba(80, 55, 18, 0)')
      context.fillStyle = shadow
      context.beginPath()
      context.arc(0, 0, 178, 0, Math.PI * 2)
      context.fill()
      if (hasRollAngle) {
        // Soft grounded contact core directly beneath the rolling egg's belly.
        var contactShadow = context.createRadialGradient(0, -10, 4, 0, -10, 108)
        contactShadow.addColorStop(0, 'rgba(72, 44, 12, 0.22)')
        contactShadow.addColorStop(0.55, 'rgba(72, 44, 12, 0.08)')
        contactShadow.addColorStop(1, 'rgba(72, 44, 12, 0)')
        context.fillStyle = contactShadow
        context.beginPath()
        context.arc(0, -10, 108, 0, Math.PI * 2)
        context.fill()
      }
      context.restore()

      var sinBreath = Math.sin(p.ParamBreath * Math.PI)
      var rootTx = p.ParamBodyAngleX * g.rootTranslateX
      var rootTy = -p.ParamBodyAngleY * g.rootTranslateY + sinBreath * -g.rootBreathY
      var rootRot = (p.ParamBodyAngleZ * g.rootRotateBody + p.ParamAngleZ * g.rootRotateAngle) * Math.PI / 180
      var rootSx = 1 + sinBreath * g.rootBreathScaleX
      var rootSy = 1 - sinBreath * g.rootBreathScaleY

      activeRollFrame = hasRollAngle ? {
        angle: roll.angle,
        rollLiftY: rollLiftY,
        supportY: rollContact.supportY,
        rootTx: rootTx,
        rootTy: rootTy,
        rootRot: rootRot,
        rootSx: rootSx,
        rootSy: rootSy,
      } : null

      context.save()
      context.translate(RIG_SPEC_TX, RIG_SPEC_TY)
      context.scale(RIG_SPEC_SCALE, RIG_SPEC_SCALE)
      if (hasRollAngle) {
        context.translate(g.body.x, g.body.y + rollLiftY)
        context.rotate(roll.angle)
        context.translate(-g.body.x, -g.body.y)
      }
      context.translate(g.anchor.x + rootTx, g.anchor.y + rootTy)
      context.rotate(rootRot)
      context.scale(rootSx, rootSy)
      context.translate(-g.anchor.x, -g.anchor.y)

      drawBodyMesh(p, sinBreath, motionScale)

      var angleNormX = p.ParamAngleX / 30
      var angleNormY = p.ParamAngleY / 30
      for (var side = 0; side < 2; side += 1) {
        var isLeft = side === 0
        var eye = isLeft ? g.eyeLeft : g.eyeRight
        var suffix = isLeft ? '_l' : '_r'
        // At the midline both eyes have the neutral depth. Blend only the
        // receding eye towards the far keyframe, so even an elevated gaze
        // crosses x=0 without a jump in either socket's vertical position.
        var turnAway = isLeft ? -angleNormX : angleNormX
        var far = turnAway > 0
        var depth = g.eyeNear + (g.eyeFar - g.eyeNear) * smoothstep(0, 1, turnAway)
        var eyeDx = angleNormX * g.faceShiftX * depth
        var eyeDy = -angleNormY * g.faceShiftY * depth
        var cx = eye.x + eyeDx
        var cy = eye.y + eyeDy
        var foreshorten = 1 - Math.abs(angleNormX) * (far ? g.farForeshorten : g.nearForeshorten)
        var open = clampRange(isLeft ? p.ParamEyeLOpen : p.ParamEyeROpen, 0, 1)
        var smile = clampRange(isLeft ? p.ParamEyeLSmile : p.ParamEyeRSmile, 0, 1)
        var eyeScaleY = Math.max(0.05, open) * (1 - smile * 0.9)

        context.save()
        context.translate(cx, cy)
        context.scale(foreshorten, 1)
        drawSized('socket' + suffix, 0, 0, g.socketW, g.socketH)
        context.save()
        context.beginPath()
        context.ellipse(0, 0, g.socketW / 2, g.socketH / 2, 0, 0, Math.PI * 2)
        context.clip()
        var irisX = p.ParamEyeBallX * g.eyeShiftX * g.irisFollow
        var irisY = -p.ParamEyeBallY * g.eyeShiftY * g.irisFollow
        drawSized('iris' + suffix, irisX, irisY, eye.irisW, eye.irisH, eyeScaleY)
        var pupilLocalX = (eye.pupilX - eye.x) + p.ParamEyeBallX * g.eyeShiftX * g.pupilFollow
        var pupilLocalY = (eye.pupilY - eye.y) - p.ParamEyeBallY * g.eyeShiftY * g.pupilFollow
        drawSized('pupil' + suffix, pupilLocalX, pupilLocalY, eye.pupilW, eye.pupilH, eyeScaleY)
        context.restore()

        var lidAlpha = clampRange(1 - open, 0, 1) * (1 - smile)
        if (lidAlpha > 0.005) {
          context.save()
          context.globalAlpha = lidAlpha
          drawSized('lid' + suffix, 0, 0, g.lidW, g.lidH)
          context.restore()
        }
        var smileAlpha = clampRange(smile, 0, 1)
        if (smileAlpha > 0.005) {
          context.save()
          context.globalAlpha = smileAlpha
          drawSized('eye_arc' + suffix, 0, 0, g.smileW, g.smileH)
          context.restore()
        }
        context.restore()
      }

      var mouthOpenY = clampRange(p.ParamMouthOpenY, 0, 1)
      var mouthSwap = smoothstep(0.15, 0.45, mouthOpenY)
      var mouthDx = angleNormX * g.faceShiftX * g.mouthDepth
      var mouthDy = -angleNormY * g.faceShiftY * g.mouthDepth
      var closedAlpha = clampRange(1 - mouthSwap, 0, 1)
      if (closedAlpha > 0.005) {
        context.save()
        context.globalAlpha = closedAlpha
        drawMouthForm('mouth_closed', g.mouthClosed.x + mouthDx, g.mouthClosed.y + mouthDy, g.mouthClosed.w, g.mouthClosed.h, p.ParamMouthForm, 1)
        context.restore()
      }
      if (mouthSwap > 0.005) {
        context.save()
        context.globalAlpha = mouthSwap
        drawMouthForm('mouth_open', g.mouthOpen.x + mouthDx, g.mouthOpen.y + mouthDy, g.mouthOpen.w, g.mouthOpen.h, p.ParamMouthForm, 0.65 + mouthOpenY * 0.55)
        context.restore()
      }
      context.restore()

      drawMoodMarks(mode, seconds)
    }

    function frame(ts) {
      if (destroyed) return
      // A suspended or busy renderer should not advance the face by an
      // entire backlog of frames on resume. Keep all motion on one clock.
      if (lastTick === null) lastTick = ts
      ts = Math.max(ts, lastTick)
      var delta = Math.min(1 / 30, (ts - lastTick) / 1000)
      lastTick = ts
      elapsed += delta
      try { draw(elapsed, delta) } catch (error) {
        if (typeof onFallback === 'function') onFallback('draw')
        destroy()
        return
      }
      lastPaint = ts
      rafId = requestFrame(frame)
    }

    function destroy() {
      if (destroyed) return
      destroyed = true
      cancelFrame(rafId)
      global.clearInterval(timerId)
      roll.offsetX = 0
      emitRollOffset(true)
      bodyLayerCanvas = null
      bodyLayerCtx = null
      try { if (canvas.parentNode) canvas.parentNode.removeChild(canvas) } catch (error) { /* ignore */ }
      host = null
    }

    return new Promise(function (resolve) {
      var pending = RIG_PIECE_NAMES.map(function (name) {
        return loadNaidanImage(assetUrl(assetBase, 'art/' + name + '.png')).then(function (img) {
          images[name] = img
        })
      })
      Promise.all(pending).then(function () {
        if (destroyed) { resolve(false); return }
        draw(0, 0.016)
        lastPaint = now()
        rafId = requestFrame(frame)
        timerId = global.setInterval(function () {
          if (destroyed) return
          if (doc.visibilityState === 'visible' && now() - lastPaint > 120) {
            // Replace the stalled request. Calling frame directly without
            // cancelling the pending callback creates a second RAF chain.
            cancelFrame(rafId)
            frame(now())
          }
        }, 100)
        resolve({
          playMotion: function (nextPhase, isSleeping) {
            phase = typeof nextPhase === 'string' ? nextPhase : 'idle'
            sleepingNow = Boolean(isSleeping)
            groupMode = ''; groupUntil = 0
          },
          playGroup: function (group) {
            var next = RIG_GROUP_MODES[group]
            if (!next) return
            groupMode = next
            groupUntil = now() + (next === 'work' || next === 'question' ? 2600 : 1500)
          },
          setPointer: function (x, y) { pointer.x = clampUnit(x); pointer.y = clampUnit(y); pointer.active = true },
          clearPointer: function () {
            if (pointer.active) pointer.releaseAt = now() + 65
            pointer.active = false
          },
          setTheme: function (theme) { darkTheme = theme === 'dark' },
          // The warm light halo belongs to the #4 暖夜灯 shell only. Dark host
          // UI or the auto shell (#1) must not draw it.
          setWarmGlow: function (on) { warmGlow = on === true },
          setRolling: function (on) {
            roll.enabled = on === true
          },
          setRollPaused: function (paused) {
            roll.paused = paused === true
          },
          setRollBounds: function (minX, maxX) {
            var lo = Number(minX)
            var hi = Number(maxX)
            if (!Number.isFinite(lo) || !Number.isFinite(hi)) return
            if (lo > hi) { var t = lo; lo = hi; hi = t }
            roll.minX = lo
            roll.maxX = hi
            if (roll.phase === 'rolling') {
              roll.sweepEndX = clampRange(roll.sweepEndX, lo, hi)
            } else if (roll.phase === 'turnPause') {
              roll.sweepEndX = clampRange(roll.sweepEndX, lo, hi)
              roll.offsetX = clampRange(roll.offsetX, lo, hi)
            }
          },
          resetRollOffset: function () {
            roll.offsetX = 0
            roll.sweepStartX = 0
            roll.sweepEndX = 0
            if (roll.phase !== 'idle') {
              roll.phase = roll.enabled && !sleepingNow ? 'turnPause' : 'idle'
              roll.pauseTime = 0
              roll.pauseDuration = 0.25
              roll.wobbleAmp = 0
              if (!roll.enabled || sleepingNow) roll.angle = 0
            }
            emitRollOffset(true)
          },
          getRollOffset: function () { return roll.offsetX },
          destroy: destroy,
          snapshot: function () {
            return { mode: modeForNow(), lookX: look.x, lookY: look.y, phase: phase, sleeping: sleepingNow,
              pointerActive: pointer.active, canvasWidth: RIG_WIDTH, canvasHeight: RIG_HEIGHT,
              theme: darkTheme ? 'dark' : 'light', warmGlow: warmGlow,
              rolling: roll.enabled, rollPhase: roll.phase, rollAngle: roll.angle, rollOffsetX: roll.offsetX,
              params: copyNaidanParams(rendered) }
          },
        })
      }, function () { resolve(false) })
    })
  }

  /**
   * Dynamic stage controller for the Naiwa client and preview. It keeps the
   * original call contract used by both hosts:
   *   load({shellId,theme}) -> Promise<boolean>; playMotion(phase, sleeping);
   *   playGroup(name); destroy(); ready/loading getters.
   * It adds setPointer/clearPointer for pointer tracking.
   */
  function createLive2DController(options) {
    var settings = options || {}
    var assetBase = settings.assetBase || ''
    var hostId = settings.hostId || LIVE2D_HOST_ID
    var onFallback = typeof settings.onFallback === 'function' ? settings.onFallback : function () {}
    var onRollOffset = typeof settings.onRollOffset === 'function' ? settings.onRollOffset : null
    var desiredRolling = false
    var desiredRollPaused = false
    var desiredRollBounds = null
    var generation = 0
    var disposed = false
    var loading = false
    var ready = false
    var rig = null
    var shell = null
    var timeoutTimer = null

    function invalidate() {
      generation += 1
      if (timeoutTimer !== null) { global.clearTimeout(timeoutTimer); timeoutTimer = null }
      if (rig) { try { rig.destroy() } catch (error) { /* ignore */ } }
      rig = null
      loading = false
      ready = false
    }

    function load(request) {
      if (disposed) return Promise.resolve(false)
      var selectedShell = shellById(request && request.shellId)
      invalidate()
      if (!selectedShell || selectedShell.engine !== 'live2d') return Promise.resolve(false)
      shell = selectedShell
      loading = true
      var activeGen = generation
      if (typeof document === 'undefined') { loading = false; onFallback('no-document'); return Promise.resolve(false) }
      var host = document.getElementById(hostId)
      if (!host) { loading = false; onFallback('no-host'); return Promise.resolve(false) }
      return new Promise(function (resolve) {
        var settled = false
        function finish(value) {
          if (settled) return
          settled = true
          if (timeoutTimer !== null) { global.clearTimeout(timeoutTimer); timeoutTimer = null }
          if (activeGen !== generation) { resolve(false); return }
          loading = false
          if (!value) ready = false
          resolve(value)
        }
        timeoutTimer = global.setTimeout(function () {
          if (activeGen !== generation) return
          if (rig) { try { rig.destroy() } catch (error) { /* ignore */ } }
          rig = null
          onFallback('timeout')
          finish(false)
        }, LIVE2D_LOAD_TIMEOUT_MS)
        var pending = createNaidanRig(host, assetBase, function (reason) {
          if (activeGen === generation && !settled) onFallback(reason)
        }, { onRollOffset: onRollOffset })
        pending.then(function (stage) {
          if (activeGen !== generation || disposed) {
            if (stage && typeof stage.destroy === 'function') stage.destroy()
            finish(false)
            return
          }
          if (!stage) { onFallback('engine'); finish(false); return }
          rig = stage
          stage.setTheme(request.theme === 'dark' ? 'dark' : 'light')
          stage.setWarmGlow(selectedShell.id === 4)
          if (desiredRollBounds) stage.setRollBounds(desiredRollBounds.minX, desiredRollBounds.maxX)
          stage.setRolling(desiredRolling)
          stage.setRollPaused(desiredRollPaused)
          ready = true
          finish(true)
        }, function () { onFallback('engine'); finish(false) })
      })
    }

    return {
      load: load,
      playMotion: function (phase, sleeping) { if (rig) rig.playMotion(phase, sleeping); return phase },
      playGroup: function (group) { if (rig) rig.playGroup(group); return group },
      setPointer: function (x, y) { if (rig) rig.setPointer(x, y) },
      clearPointer: function () { if (rig) rig.clearPointer() },
      setRolling: function (on) { desiredRolling = on === true; if (rig) rig.setRolling(desiredRolling) },
      setRollPaused: function (paused) { desiredRollPaused = paused === true; if (rig) rig.setRollPaused(desiredRollPaused) },
      setRollBounds: function (minX, maxX) {
        desiredRollBounds = { minX: minX, maxX: maxX }
        if (rig) rig.setRollBounds(minX, maxX)
      },
      resetRollOffset: function () { if (rig) rig.resetRollOffset() },
      getRollOffset: function () { return rig && typeof rig.getRollOffset === 'function' ? rig.getRollOffset() : 0 },
      reset: function () { invalidate(); shell = null },
      destroy: function () { if (disposed) return; disposed = true; invalidate(); shell = null },
      get ready() { return ready },
      get loading() { return loading },
      get kind() { return shell ? shell.kind : null },
      get debugState() { return rig && typeof rig.snapshot === 'function' ? rig.snapshot() : null },
    }
  }


  global.NaiwaPetCore = {
    STORAGE_KEY_PLUGIN: STORAGE_KEY_PLUGIN,
    STORAGE_KEY_PREVIEW: STORAGE_KEY_PREVIEW,
    SUCCESS_HOLD_MS: SUCCESS_HOLD_MS,
    SLEEP_AFTER_MS: SLEEP_AFTER_MS,
    VOICE_MIN: VOICE_MIN,
    VOICE_MAX: VOICE_MAX,
    VOICE_VOLUME: VOICE_VOLUME,
    DEFAULT_VOLUME: DEFAULT_VOLUME,
    DEFAULT_SCALE: DEFAULT_SCALE,
    SCALE_MIN: SCALE_MIN,
    SCALE_MAX: SCALE_MAX,
    LINEBOOK_SUFFIX: LINEBOOK_SUFFIX,
    LINE_CATEGORY_KEYS: LINE_CATEGORY_KEYS,
    MAX_LINE_LENGTH: MAX_LINE_LENGTH,
    MAX_CUSTOM_LINES: MAX_CUSTOM_LINES,
    MAX_CUSTOM_PACKS: MAX_CUSTOM_PACKS,
    MAX_CUSTOM_PACK_LINES: MAX_CUSTOM_PACK_LINES,
    BUILTIN_LINE_PACKS: BUILTIN_LINE_PACKS,
    VOICE_IDS: (function () {
      var ids = []
      for (var id = VOICE_MIN; id <= VOICE_MAX; id += 1) ids.push(id)
      return ids
    })(),
    LIVE2D_HOST_ID: LIVE2D_HOST_ID,
    PHASES: PHASES,
    SHELLS: SHELLS,
    IDLE_QUOTES: IDLE_QUOTES,
    SITE_IDLE_QUOTES: SITE_IDLE_QUOTES,
    ORIGINAL_IDLE_QUOTES: ORIGINAL_IDLE_QUOTES,
    OFFICIAL_IDLE_QUOTES: OFFICIAL_IDLE_QUOTES,
    STATE_LINES: STATE_LINES,
    SLEEP_LINES: SLEEP_LINES,
    FALLBACK_NOTICES: FALLBACK_NOTICES,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    DISPLAY_MODES: DISPLAY_MODES,
    normalizeDisplayMode: normalizeDisplayMode,
    isWebDisplay: isWebDisplay,
    isDesktopDisplay: isDesktopDisplay,
    assetUrl: assetUrl,
    shellById: shellById,
    shellLabel: shellLabel,
    resolveTheme: resolveTheme,
    resolveFallback: resolveFallback,
    motionCandidates: motionCandidates,
    normalizeSettings: normalizeSettings,
    normalizeLineDwell: normalizeLineDwell,
    normalizeColorSetting: normalizeColorSetting,
    normalizeStatusNote: normalizeStatusNote,
    normalizeMenuGreeting: normalizeMenuGreeting,
    colorInk: colorInk,
    clampModelCenter: clampModelCenter,
    LINE_DWELL_MIN: LINE_DWELL_MIN,
    LINE_DWELL_MAX: LINE_DWELL_MAX,
    LINE_DWELL_DEFAULT: LINE_DWELL_DEFAULT,
    VOICE_DWELL_DEFAULT: VOICE_DWELL_DEFAULT,
    ROLL_DISTANCE_MIN: ROLL_DISTANCE_MIN,
    ROLL_DISTANCE_MAX: ROLL_DISTANCE_MAX,
    ROLL_DISTANCE_DEFAULT: ROLL_DISTANCE_DEFAULT,
    MENU_GREETING_DEFAULT: MENU_GREETING_DEFAULT,
    MENU_GREETING_MAX: MENU_GREETING_MAX,
    normalizeVolume: normalizeVolume,
    normalizeScale: normalizeScale,
    normalizeRollDistance: normalizeRollDistance,
    normalizeOffset: normalizeOffset,
    normalizeLineBook: normalizeLineBook,
    emptyLineBook: emptyLineBook,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    loadLineBook: loadLineBook,
    saveLineBook: saveLineBook,
    linePool: linePool,
    linePackEntries: linePackEntries,
    setLineEntryVisible: setLineEntryVisible,
    allLinePackIds: allLinePackIds,
    selectedPackLines: selectedPackLines,
    createLinePicker: createLinePicker,
    createLineSelector: createLineSelector,
    tokenTotal: tokenTotal,
    formatTokens: formatTokens,
    formatDuration: formatDuration,
    truncate: truncate,
    pickRandom: pickRandom,
    randomIdleLine: randomIdleLine,
    idleDelay: idleDelay,
    voiceDelay: voiceDelay,
    phaseAllowsAutoRotation: phaseAllowsAutoRotation,
    sleepLine: sleepLine,
    toolLabel: toolLabel,
    lineForPhase: lineForPhase,
    phaseKeyFor: phaseKeyFor,
    canUseWebGL: canUseWebGL,
    viewportStage: viewportStage,
    createVoicePlayer: createVoicePlayer,
    createLive2DController: createLive2DController,
    RIG_PIECE_NAMES: RIG_PIECE_NAMES,
    NAIDAN_PARAM_IDS: NAIDAN_PARAM_IDS,
    NAIDAN_PARAM_LIMITS: NAIDAN_PARAM_LIMITS,
    NAIDAN_GEOMETRY: NAIDAN_GEOMETRY,
    NAIDAN_BODY_MESH: NAIDAN_BODY_MESH,
    NAIDAN_BODY_PROFILE: NAIDAN_BODY_PROFILE,
    RIG_MOUTH_FORM: RIG_MOUTH_FORM,
    naidanRollContact: naidanRollContact,
    computeRollBounds: computeRollBounds,
  }
})(typeof globalThis !== 'undefined' ? globalThis : this)
