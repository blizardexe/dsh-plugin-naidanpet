/**
 * Statement package editor shared by the DSH Client overlay and preview.html.
 * Packages: built-in "NAIWA 原生包", "DSH 包" and user-created named packs.
 * A package can be switched in/out of random selection, searched by name or
 * text, edited line-by-line, cloned into new lines, or deleted (custom only).
 */
(function initNaiwaLineEditor(global) {
  'use strict'

  var LABELS = {
    zh: {
      title: '编辑奶蛋的语句包',
      hint: '修改会立即保存。勾选“参与随机”的语句包会一起被随机抽取；每条语句都可勾选或取消“显示”（内置与自定义语句均支持），隐藏的语句仍保留在库中，但不参与随机抽取。占位符 {tool}、{duration}、{tokens}、{error} 仍照常替换。',
      statusTitle: '气泡状态旁文字',
      statusText: '自定义文字',
      statusColor: '文字颜色',
      statusPlaceholder: '例如：今天也辛苦了～',
      statusReset: '清除自定义',
      close: '关闭',
      categories: {
        idle: '待机 / 点击', thinking: '思考中', working: '工作中 · 带工具', workingGeneric: '工作中 · 无工具',
        waiting: '等待确认', success: '完成', error: '出错', sleeping: '睡眠',
      },
      packNames: { 'naiwa-native': '奶蛋日常包', 'dsh-state': '工作现场包' },
      packHint: '参与随机',
      showLine: '显示',
      showLineTitle: '显示此句（取消勾选后保留在语句库，但不参与随机抽取）',
      nativeReadonly: '只读',
      nativeHint: '奶蛋日常包为只读：不能新增或修改语句，但可以逐句勾选“显示”决定哪些句子参与抽取。',
      packTitle: '语句包',
      newPackPlaceholder: '新语句包的名称…',
      newPack: '＋ 新建语句包',
      deletePack: '删除整个语句包',
      searchPlaceholder: '搜索包名或语句关键词…',
      searchTitle: '搜索结果：{count} 条（跨全部语句包）',
      listTitle: '「{pack}」共 {count} 条',
      addTitle: '新增语句到「{pack}」',
      addHintBuiltin: '内置包不能直接新增；点击下方任意语句的“修改”即可覆盖，或先选择/新建自定义语句包再添加。',
      editBuiltin: '修改内置语句 · {category} #{index}',
      editCustom: '修改自定义语句 · {category} #{index}',
      textareaLabel: '语句内容', placeholder: '写一句想让奶蛋说的话……',
      categoryLabel: '使用场景',
      add: '添加语句', save: '保存修改', cancel: '取消编辑',
      edit: '修改', restore: '恢复原句', remove: '删除',
      builtin: '内置', customized: '已修改', custom: '自定义',
      empty: '没有匹配的语句。可以换个关键词，或新建自己的语句包。',
      emptyInput: '语句不能为空。', tooLong: '语句超过了 {max} 个字符。',
      tooMany: '每个语句包最多 {max} 条语句。',
      packLimit: '最多只能创建 {max} 个语句包。',
      unnamedPack: '请先给新语句包起个名字。',
      duplicatePack: '已存在同名语句包。', packCreated: '已创建语句包「{name}」。',
      packDeleted: '已删除语句包。', chooseCustom: '请先在左侧选择或新建一个自定义语句包，再添加语句。',
      keepOnePack: '至少保留一个参与随机的语句包。',
      saved: '已保存。', restored: '已恢复原句。', removed: '已删除。',
      count: '{count} / {max} 字',
    },
    en: {
      title: 'Edit Naiwa’s statement packages',
      hint: 'Changes save immediately. Checked “in random” packages are sampled together. Every line, built-in or custom, has a “Show” checkbox: hidden lines stay in the library but are excluded from random sampling. Placeholders {tool}, {duration}, {tokens}, {error} still expand.',
      statusTitle: 'Text beside bubble status',
      statusText: 'Custom text',
      statusColor: 'Text colour',
      statusPlaceholder: 'e.g. Nice work today~',
      statusReset: 'Clear custom',
      close: 'Close',
      categories: {
        idle: 'Idle / click', thinking: 'Thinking', working: 'Working · with tool', workingGeneric: 'Working · without tool',
        waiting: 'Waiting', success: 'Completed', error: 'Error', sleeping: 'Sleeping',
      },
      packNames: { 'naiwa-native': 'Naiwa daily pack', 'dsh-state': 'DSH scenes' },
      packHint: 'In random', packTitle: 'Statement packs',
      showLine: 'Show', showLineTitle: 'Show this line (unchecking keeps it in the library but excludes it from random sampling)', nativeReadonly: 'Read-only',
      nativeHint: 'The Naiwa daily pack is read-only: adding or editing lines is disabled, but each line can be toggled visible/hidden for sampling.',
      newPackPlaceholder: 'New pack name…', newPack: '＋ New package',
      deletePack: 'Delete package', searchPlaceholder: 'Search package or line keyword…',
      searchTitle: '{count} matches across all packages',
      listTitle: '“{pack}” · {count} lines',
      addTitle: 'Add a line to “{pack}”',
      addHintBuiltin: 'Built-in packs cannot be appended to. Edit any line below, or choose/create a custom pack first.',
      editBuiltin: 'Edit built-in · {category} #{index}', editCustom: 'Edit custom · {category} #{index}',
      textareaLabel: 'Line text', placeholder: 'Write something for Naiwa to say…',
      categoryLabel: 'Scene', add: 'Add line', save: 'Save changes', cancel: 'Cancel',
      edit: 'Edit', restore: 'Restore', remove: 'Delete',
      builtin: 'Built-in', customized: 'Edited', custom: 'Custom',
      empty: 'No matching lines. Try another keyword or create your own pack.',
      emptyInput: 'The line cannot be empty.', tooLong: 'Line is longer than {max} characters.',
      tooMany: 'Each package can have at most {max} lines.', packLimit: 'At most {max} packages.',
      unnamedPack: 'Enter a name for the new package first.',
      duplicatePack: 'A package with that name already exists.', packCreated: 'Created “{name}”.',
      packDeleted: 'Package deleted.', chooseCustom: 'Choose or create a custom package on the left before adding a line.',
      keepOnePack: 'Keep at least one package in random selection.',
      saved: 'Saved.', restored: 'Original line restored.', removed: 'Deleted.',
      count: '{count} / {max} chars',
    },
  }

  function element(doc, tag, className, text) {
    var node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  /** Let a floating dialog be moved from anywhere on its non-control surface. */
  function makeDraggable(dialog, handle, onMoved) {
    if (!dialog || !handle) return
    var drag = null
    handle.style.cursor = 'default'
    dialog.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (event.target && event.target.closest && event.target.closest('button, input, select, textarea, a, label, [data-no-drag]')) return
      var rect = dialog.getBoundingClientRect()
      // `position: fixed` is relative to a transformed body inside the helper
      // (the virtual DSH viewport), not to the small helper window. Convert
      // the window-local rect by the body's own rect, otherwise the first
      // click on the drag bar teleports the dialog to the top-left corner.
      var bodyRect = global.document.body.getBoundingClientRect()
      drag = {
        pointerId: event.pointerId,
        startX: event.screenX,
        startY: event.screenY,
        left: rect.left - bodyRect.left,
        top: rect.top - bodyRect.top,
      }
      dialog.style.position = 'fixed'
      dialog.style.margin = '0'
      dialog.style.left = drag.left + 'px'
      dialog.style.top = drag.top + 'px'
      dialog.style.right = 'auto'
      dialog.style.bottom = 'auto'
      dialog.style.transform = 'none'
      try { dialog.setPointerCapture(event.pointerId) } catch (error) { /* synthetic pointer */ }
      event.preventDefault()
    })
    dialog.addEventListener('pointermove', function (event) {
      if (!drag || event.pointerId !== drag.pointerId) return
      dialog.style.left = Math.round(drag.left + event.screenX - drag.startX) + 'px'
      dialog.style.top = Math.round(drag.top + event.screenY - drag.startY) + 'px'
      if (typeof onMoved === 'function') onMoved()
    })
    function end(event) {
      if (!drag || (event && event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return
      drag = null
    }
    dialog.addEventListener('pointerup', end)
    dialog.addEventListener('pointercancel', end)
    dialog.addEventListener('lostpointercapture', end)
  }

  function open(options) {
    var doc = global.document
    var core = global.NaiwaPetCore
    var choice = options || {}
    if (!doc || !core) return null
    if (global.__naiwaPetLineEditorHandle) {
      try { global.__naiwaPetLineEditorHandle.close() } catch (error) { /* ignore */ }
    }

    var locale = String(choice.locale || '').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en'
    var L = LABELS[locale]
    var book = core.normalizeLineBook(choice.book)
    var state = {
      packId: 'naiwa-native', target: null, draft: '', notice: '', query: '', addCategory: 'idle', newPackName: '',
      statusNote: core.normalizeStatusNote(choice.settings && choice.settings.statusNote),
      statusNoteColor: core.normalizeColorSetting(choice.settings && choice.settings.statusNoteColor),
    }
    var previousFocus = doc.activeElement

    var root = element(doc, 'div', 'naiwa-scope naiwa-line-editor-scope')
    root.setAttribute('data-theme', choice.hostTheme === 'dark' ? 'dark' : 'light')
    root.setAttribute('data-host-theme', choice.hostTheme === 'dark' ? 'dark' : 'light')
    var backdrop = element(doc, 'div', 'naiwa-line-editor-backdrop')
    var dialog = element(doc, 'section', 'naiwa-line-editor')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-labelledby', 'naiwa-line-editor-title')

    var head = element(doc, 'header', 'naiwa-line-editor-head')
    var title = element(doc, 'h2', null, L.title)
    title.id = 'naiwa-line-editor-title'
    var closeButton = element(doc, 'button', 'naiwa-line-editor-close', '×')
    closeButton.type = 'button'
    closeButton.setAttribute('aria-label', L.close)
    closeButton.title = L.close
    head.append(title, closeButton)
    makeDraggable(dialog, head, choice.onMove)
    var hint = element(doc, 'p', 'naiwa-line-editor-hint', L.hint)

    // Status-note customisation now lives in this editor (the old separate
    // colour dialog was removed). It still patches the same statusNote /
    // statusNoteColor settings, which are independent from the model theme.
    function emitStatusPatch(patch) {
      if (typeof choice.onSettingsChange !== 'function') return
      try { choice.onSettingsChange(patch) } catch (error) { /* caller UI is not part of saving */ }
    }
    var statusSection = element(doc, 'section', 'naiwa-line-editor-status')
    statusSection.appendChild(element(doc, 'h3', 'naiwa-line-editor-status-title', L.statusTitle))
    var statusNoteRow = element(doc, 'div', 'naiwa-style-row')
    var statusNoteLabel = element(doc, 'label', 'naiwa-style-label', L.statusText)
    statusNoteLabel.htmlFor = 'naiwa-line-editor-status-note'
    var statusNoteInput = element(doc, 'input', 'naiwa-style-text')
    statusNoteInput.id = 'naiwa-line-editor-status-note'
    statusNoteInput.type = 'text'
    statusNoteInput.maxLength = 80
    statusNoteInput.placeholder = L.statusPlaceholder
    statusNoteInput.value = state.statusNote
    statusNoteInput.addEventListener('input', function () {
      state.statusNote = statusNoteInput.value
      emitStatusPatch({ statusNote: statusNoteInput.value })
    })
    statusNoteRow.append(statusNoteLabel, statusNoteInput)
    var statusColorRow = element(doc, 'div', 'naiwa-style-row')
    statusColorRow.appendChild(element(doc, 'span', 'naiwa-style-label', L.statusColor))
    var statusSwatches = element(doc, 'div', 'naiwa-style-swatches')
    var statusColorInput = element(doc, 'input', 'naiwa-style-color')
    function setStatusColor(value) {
      state.statusNoteColor = core.normalizeColorSetting(value)
      statusColorInput.value = state.statusNoteColor || '#9a6b19'
      emitStatusPatch({ statusNoteColor: state.statusNoteColor })
    }
    ;['#9a6b19', '#d6a64a', '#7d9b62', '#bf7a45', '#6f8e98', '#fffaf0', '#5c4225'].forEach(function (color) {
      var swatch = element(doc, 'button', 'naiwa-style-swatch')
      swatch.type = 'button'
      swatch.style.background = color
      swatch.title = color
      swatch.setAttribute('aria-label', L.statusColor + ' ' + color)
      swatch.addEventListener('click', function () { setStatusColor(color) })
      statusSwatches.appendChild(swatch)
    })
    statusColorRow.appendChild(statusSwatches)
    statusColorInput.type = 'color'
    statusColorInput.value = state.statusNoteColor || '#9a6b19'
    statusColorInput.setAttribute('aria-label', 'statusNoteColor')
    statusColorInput.addEventListener('input', function () { setStatusColor(statusColorInput.value) })
    statusColorRow.appendChild(statusColorInput)
    var statusReset = element(doc, 'button', 'naiwa-line-editor-status-reset', L.statusReset)
    statusReset.type = 'button'
    statusReset.addEventListener('click', function () {
      state.statusNote = ''
      state.statusNoteColor = null
      statusNoteInput.value = ''
      statusColorInput.value = '#9a6b19'
      emitStatusPatch({ statusNote: '', statusNoteColor: null })
    })
    statusSection.append(statusNoteRow, statusColorRow, statusReset)

    var search = element(doc, 'input', 'naiwa-line-editor-search')
    search.type = 'search'
    search.placeholder = L.searchPlaceholder
    search.setAttribute('aria-label', L.searchPlaceholder)

    var layout = element(doc, 'div', 'naiwa-line-editor-layout')
    var sidebar = element(doc, 'aside', 'naiwa-line-editor-packs')

    var main = element(doc, 'section', 'naiwa-line-editor-main')
    var form = element(doc, 'div', 'naiwa-line-editor-form')
    var formLabel = element(doc, 'label', 'naiwa-line-editor-form-label')
    formLabel.htmlFor = 'naiwa-line-editor-text'
    var categoryRow = element(doc, 'label', 'naiwa-line-editor-category-row')
    categoryRow.append(element(doc, 'span', null, L.categoryLabel))
    var categorySelect = element(doc, 'select', 'naiwa-line-editor-category')
    categorySelect.id = 'naiwa-line-editor-category'
    core.LINE_CATEGORY_KEYS.forEach(function (key) {
      var option = element(doc, 'option', null, L.categories[key] || key)
      option.value = key
      categorySelect.appendChild(option)
    })
    categoryRow.appendChild(categorySelect)
    var textarea = element(doc, 'textarea', 'naiwa-line-editor-text')
    textarea.id = 'naiwa-line-editor-text'
    textarea.rows = 3
    textarea.maxLength = core.MAX_LINE_LENGTH
    textarea.placeholder = L.placeholder
    textarea.setAttribute('aria-label', L.textareaLabel)
    var formActions = element(doc, 'div', 'naiwa-line-editor-form-actions')
    var saveButton = element(doc, 'button', 'naiwa-line-editor-primary')
    saveButton.type = 'button'
    var cancelButton = element(doc, 'button', null)
    cancelButton.type = 'button'
    cancelButton.textContent = L.cancel
    var counter = element(doc, 'span', 'naiwa-line-editor-counter')
    var notice = element(doc, 'p', 'naiwa-line-editor-notice')
    notice.setAttribute('role', 'status')
    notice.setAttribute('aria-live', 'polite')
    formActions.append(saveButton, cancelButton, counter)
    form.append(formLabel, categoryRow, textarea, formActions, notice)
    var listTitle = element(doc, 'h3', 'naiwa-line-editor-list-title')
    var list = element(doc, 'div', 'naiwa-line-editor-list')
    main.append(form, listTitle, list)
    layout.append(sidebar, main)
    dialog.append(head, hint, statusSection, search, layout)
    backdrop.appendChild(dialog)
    root.appendChild(backdrop)
    doc.body.appendChild(root)

    function categoryLabel(key) {
      return L.categories[key] || key
    }

    function packName(packId) {
      for (var b = 0; b < core.BUILTIN_LINE_PACKS.length; b += 1) {
        if (core.BUILTIN_LINE_PACKS[b].id === packId) return locale === 'en' ? core.BUILTIN_LINE_PACKS[b].nameEn : core.BUILTIN_LINE_PACKS[b].name
      }
      var norm = core.normalizeLineBook(book)
      for (var p = 0; p < norm.customPacks.length; p += 1) {
        if (norm.customPacks[p].id === packId) return norm.customPacks[p].name
      }
      return packId
    }

    function commit(nextBook, message) {
      book = core.normalizeLineBook(nextBook)
      state.notice = message ? message.replace(/\{name\}/g, '') : ''
      if (typeof choice.onChange === 'function') {
        try { choice.onChange(book) } catch (error) { /* caller UI is not part of saving */ }
      }
      render()
    }

    function syncForm() {
      if (textarea.value !== state.draft) textarea.value = state.draft
      counter.textContent = L.count.replace('{count}', String(state.draft.length)).replace('{max}', String(core.MAX_LINE_LENGTH))
      categorySelect.value = state.addCategory
      categorySelect.disabled = state.target !== null && state.target.kind === 'builtin'
    }

    function render() {
      var normalized = core.normalizeLineBook(book)
      var entries = core.linePackEntries(normalized)
      var packs = core.BUILTIN_LINE_PACKS.map(function (pack) {
        return { id: pack.id, name: locale === 'en' ? pack.nameEn : pack.name }
      }).concat(normalized.customPacks.map(function (pack) { return { id: pack.id, name: pack.name } }))
      var selected = null
      for (var pi = 0; pi < packs.length; pi += 1) if (packs[pi].id === state.packId) { selected = packs[pi]; break }
      if (!selected) { state.packId = packs[0].id; selected = packs[0] }

      sidebar.replaceChildren()
      sidebar.appendChild(element(doc, 'h3', 'naiwa-line-editor-pack-title', L.packTitle))
      packs.forEach(function (pack) {
        var count = 0
        for (var i = 0; i < entries.length; i += 1) if (entries[i].packId === pack.id) count += 1
        var row = element(doc, 'div', 'naiwa-line-editor-pack' + (pack.id === state.packId ? ' is-selected' : ''))
        var toggle = element(doc, 'input', 'naiwa-line-editor-pack-toggle')
        toggle.type = 'checkbox'
        toggle.checked = normalized.activePacks.indexOf(pack.id) !== -1
        toggle.title = L.packHint
        toggle.setAttribute('aria-label', pack.name + ' · ' + L.packHint)
        toggle.setAttribute('data-editor-pack-toggle', pack.id)
        var select = element(doc, 'button', 'naiwa-line-editor-pack-button', pack.name + ' · ' + count)
        select.type = 'button'
        select.setAttribute('data-editor-pack', pack.id)
        select.title = pack.name
        row.append(toggle, select)
        if (pack.id !== 'naiwa-native' && pack.id !== 'dsh-state') {
          var deleteRow = element(doc, 'button', 'naiwa-line-editor-pack-delete', '×')
          deleteRow.type = 'button'
          deleteRow.title = L.deletePack
          deleteRow.setAttribute('aria-label', L.deletePack + ' · ' + pack.name)
          deleteRow.setAttribute('data-editor-action', 'delete-pack')
          deleteRow.setAttribute('data-editor-pack-id', pack.id)
          row.appendChild(deleteRow)
        }
        sidebar.appendChild(row)
      })
      var newPackWrap = element(doc, 'div', 'naiwa-line-editor-pack-create')
      var newPackInput = element(doc, 'input', 'naiwa-line-editor-new-pack')
      newPackInput.type = 'text'
      newPackInput.placeholder = L.newPackPlaceholder
      newPackInput.setAttribute('aria-label', L.newPackPlaceholder)
      newPackInput.value = state.newPackName
      var newPackButton = element(doc, 'button', null, L.newPack)
      newPackButton.type = 'button'
      newPackButton.setAttribute('data-editor-action', 'create-pack')
      newPackWrap.append(newPackInput, newPackButton)
      sidebar.appendChild(newPackWrap)

      var isCustom = Boolean(selected && selected.id !== 'naiwa-native' && selected.id !== 'dsh-state')
      if (isCustom) {
        var del = element(doc, 'button', 'naiwa-line-editor-delete-pack', L.deletePack)
        del.type = 'button'
        del.setAttribute('data-editor-action', 'delete-pack')
        sidebar.appendChild(del)
      }

      var target = state.target
      if (target === null) {
        formLabel.textContent = isCustom
          ? L.addTitle.replace('{pack}', selected.name)
          : (selected.id === 'naiwa-native' ? L.nativeHint : L.addHintBuiltin)
      } else if (target.kind === 'builtin') {
        formLabel.textContent = L.editBuiltin.replace('{category}', categoryLabel(target.category)).replace('{index}', String(target.index + 1))
      } else {
        formLabel.textContent = L.editCustom.replace('{category}', categoryLabel(target.category || state.addCategory)).replace('{index}', String(target.index + 1))
      }
      saveButton.textContent = target === null ? L.add : L.save
      saveButton.disabled = target === null && !isCustom
      cancelButton.hidden = target === null
      notice.textContent = state.notice
      syncForm()

      var query = state.query.trim().toLowerCase()
      var tokens = query ? query.split(/\s+/).filter(Boolean) : []
      var visible = tokens.length
        ? entries.filter(function (entry) {
          var haystack = (entry.packName + ' ' + entry.text + ' ' + categoryLabel(entry.category)).toLowerCase()
          for (var t = 0; t < tokens.length; t += 1) if (haystack.indexOf(tokens[t]) === -1) return false
          return true
        })
        : entries.filter(function (entry) { return entry.packId === state.packId })
      listTitle.textContent = tokens.length
        ? L.searchTitle.replace('{count}', String(visible.length))
        : L.listTitle.replace('{pack}', selected.name).replace('{count}', String(visible.length))
      list.replaceChildren()
      if (visible.length === 0) {
        list.appendChild(element(doc, 'p', 'naiwa-line-editor-empty', L.empty))
        return
      }

      function addRow(entry) {
        var isNative = entry.builtin && entry.packId === 'naiwa-native'
        var editing = target && ((target.kind === 'builtin' && entry.builtin && target.category === entry.category && target.index === entry.index)
          || (target.kind === 'custom' && !entry.builtin && target.packId === entry.packId && target.index === entry.index))
        var row = element(doc, 'div', 'naiwa-line-editor-row' + (editing ? ' is-editing' : '') + (entry.disabled ? ' is-line-hidden' : ''))
        var rowHead = element(doc, 'div', 'naiwa-line-editor-row-head')
        var typeTag = element(doc, 'span', 'naiwa-line-editor-tag', isNative ? L.nativeReadonly : (entry.builtin ? (entry.edited ? L.customized : L.builtin) : L.custom))
        var catTag = element(doc, 'span', 'naiwa-line-editor-tag', categoryLabel(entry.category))
        var number = element(doc, 'span', 'naiwa-line-editor-number', '#' + (entry.index + 1))
        rowHead.append(typeTag, catTag, number)
        if (tokens.length || entry.packId !== state.packId) {
          rowHead.appendChild(element(doc, 'span', 'naiwa-line-editor-pack-tag', packName(entry.packId)))
        }
        var body = element(doc, 'div', 'naiwa-line-editor-row-text', entry.text)
        var actions = element(doc, 'div', 'naiwa-line-editor-row-actions')
        var showLabel = element(doc, 'label', 'naiwa-line-editor-line-toggle')
        var showBox = element(doc, 'input')
        showBox.type = 'checkbox'
        showBox.checked = !entry.disabled
        showBox.title = L.showLineTitle
        showBox.setAttribute('data-editor-line-visible', entry.visibilityKey)
        showLabel.title = L.showLineTitle
        showLabel.append(showBox, element(doc, 'span', null, L.showLine))
        actions.appendChild(showLabel)
        if (!isNative) {
          var edit = element(doc, 'button', null, L.edit)
          edit.type = 'button'
          edit.setAttribute('data-editor-action', entry.builtin ? 'edit-builtin' : 'edit-custom')
          edit.setAttribute('data-editor-category', entry.category)
          edit.setAttribute('data-editor-index', String(entry.index))
          edit.setAttribute('data-editor-pack-id', entry.packId)
          actions.appendChild(edit)
          if (entry.builtin && entry.edited) {
            var restore = element(doc, 'button', null, L.restore)
            restore.type = 'button'
            restore.setAttribute('data-editor-action', 'restore-builtin')
            restore.setAttribute('data-editor-category', entry.category)
            restore.setAttribute('data-editor-index', String(entry.index))
            actions.appendChild(restore)
          }
          if (!entry.builtin) {
            var remove = element(doc, 'button', null, L.remove)
            remove.type = 'button'
            remove.setAttribute('data-editor-action', 'remove-custom')
            remove.setAttribute('data-editor-pack-id', entry.packId)
            remove.setAttribute('data-editor-index', String(entry.index))
            actions.appendChild(remove)
          }
        }
        row.append(rowHead, body, actions)
        list.appendChild(row)
      }
      visible.forEach(addRow)
    }

    function findEntry(target) {
      var entries = core.linePackEntries(book)
      for (var i = 0; i < entries.length; i += 1) {
        var entry = entries[i]
        if (target.kind === 'builtin' && entry.builtin && entry.category === target.category && entry.index === target.index) return entry
        if (target.kind === 'custom' && !entry.builtin && entry.packId === target.packId && entry.index === target.index) return entry
      }
      return null
    }

    function beginEdit(target) {
      var entry = findEntry(target)
      if (!entry) return
      state.target = target
      state.draft = entry.text
      state.addCategory = entry.category
      state.notice = ''
      render()
      textarea.focus()
      try { textarea.setSelectionRange(textarea.value.length, textarea.value.length) } catch (error) { /* ignore */ }
      dialog.scrollTop = 0
    }

    function clearTarget() {
      state.target = null
      state.draft = ''
      state.notice = ''
      render()
      textarea.focus()
    }

    function saveDraft() {
      var value = String(textarea.value || '').replace(/\r\n?/g, '\n').trim()
      if (!value) { state.notice = L.emptyInput; render(); return }
      if (value.length > core.MAX_LINE_LENGTH) { state.notice = L.tooLong.replace('{max}', String(core.MAX_LINE_LENGTH)); render(); return }
      var next = JSON.parse(JSON.stringify(book))
      var target = state.target
      if (target === null) {
        var pack = null
        for (var i = 0; i < next.customPacks.length; i += 1) if (next.customPacks[i].id === state.packId) { pack = next.customPacks[i]; break }
        if (!pack) { state.notice = L.chooseCustom; render(); return }
        if (pack.lines.length >= core.MAX_CUSTOM_PACK_LINES) { state.notice = L.tooMany.replace('{max}', String(core.MAX_CUSTOM_PACK_LINES)); render(); return }
        pack.lines.push({ text: value, category: state.addCategory || 'idle' })
      } else if (target.kind === 'builtin') {
        next.overrides[target.category + ':' + target.index] = value
      } else {
        var customPack = null
        for (var j = 0; j < next.customPacks.length; j += 1) if (next.customPacks[j].id === target.packId) { customPack = next.customPacks[j]; break }
        if (!customPack || !customPack.lines[target.index]) return
        customPack.lines[target.index].text = value
        customPack.lines[target.index].category = state.addCategory || 'idle'
      }
      state.target = null
      state.draft = ''
      commit(next, L.saved)
    }

    function createPack() {
      var input = sidebar.querySelector('.naiwa-line-editor-new-pack')
      var name = String(input && input.value || state.newPackName || '').trim()
      if (!name) { state.notice = L.unnamedPack; render(); return }
      name = name.slice(0, 60)
      var normalized = core.normalizeLineBook(book)
      for (var i = 0; i < normalized.customPacks.length; i += 1) {
        if (normalized.customPacks[i].name === name) { state.notice = L.duplicatePack; render(); return }
      }
      if (normalized.customPacks.length >= core.MAX_CUSTOM_PACKS) { state.notice = L.packLimit.replace('{max}', String(core.MAX_CUSTOM_PACKS)); render(); return }
      var next = JSON.parse(JSON.stringify(normalized))
      var id
      do { id = 'pack-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1296).toString(36) } while (normalized.activePacks.indexOf(id) !== -1 || normalized.customPacks.some(function (pack) { return pack.id === id }))
      next.customPacks.push({ id: id, name: name, lines: [] })
      next.activePacks.push(id)
      state.packId = id
      state.target = null
      state.draft = ''
      state.newPackName = ''
      state.notice = L.packCreated.replace('{name}', name)
      commit(next, state.notice)
    }

    function onClick(event) {
      var button = event.target && event.target.closest
        ? event.target.closest('button[data-editor-action], button[data-editor-pack]')
        : null
      if (!button || !dialog.contains(button)) return
      var packId = button.getAttribute('data-editor-pack')
      if (packId) {
        state.packId = packId
        state.target = null
        state.draft = ''
        state.notice = ''
        render()
        return
      }
      var action = button.getAttribute('data-editor-action')
      var index = Number(button.getAttribute('data-editor-index'))
      var category = button.getAttribute('data-editor-category') || 'idle'
      if (action === 'create-pack') { createPack(); return }
      if (action === 'delete-pack') {
        var deletingId = button.getAttribute('data-editor-pack-id') || state.packId
        if (deletingId === 'naiwa-native' || deletingId === 'dsh-state') return
        var removedPack = JSON.parse(JSON.stringify(book))
        removedPack.customPacks = removedPack.customPacks.filter(function (pack) { return pack.id !== deletingId })
        removedPack.activePacks = removedPack.activePacks.filter(function (id) { return id !== deletingId })
        if (state.packId === deletingId) state.packId = 'naiwa-native'
        state.target = null
        state.draft = ''
        commit(removedPack, L.packDeleted)
        return
      }
      if (action === 'edit-builtin') { beginEdit({ kind: 'builtin', category: category, index: index }); return }
      if (action === 'edit-custom') { beginEdit({ kind: 'custom', packId: button.getAttribute('data-editor-pack-id'), index: index, category: category }); return }
      if (action === 'restore-builtin') {
        var restored = JSON.parse(JSON.stringify(book))
        delete restored.overrides[category + ':' + index]
        if (state.target && state.target.kind === 'builtin' && state.target.category === category && state.target.index === index) {
          state.target = null
          state.draft = ''
        }
        commit(restored, L.restored)
        return
      }
      if (action === 'remove-custom') {
        var removed = JSON.parse(JSON.stringify(book))
        var owner = null
        for (var p = 0; p < removed.customPacks.length; p += 1) if (removed.customPacks[p].id === button.getAttribute('data-editor-pack-id')) { owner = removed.customPacks[p]; break }
        if (!owner || !owner.lines[index]) return
        owner.lines.splice(index, 1)
        if (state.target && state.target.kind === 'custom' && state.target.packId === owner.id && state.target.index === index) {
          state.target = null
          state.draft = ''
        }
        commit(removed, L.removed)
      }
    }

    function onKeyDown(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    }

    function close() {
      if (!root || !root.parentNode) return
      try { root.remove() } catch (error) { root.parentNode.removeChild(root) }
      doc.removeEventListener('keydown', onKeyDown, true)
      if (global.__naiwaPetLineEditorHandle === handle) global.__naiwaPetLineEditorHandle = null
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus() } catch (error) { /* ignore */ }
      }
      if (typeof choice.onClose === 'function') {
        try { choice.onClose() } catch (error) { /* ignore */ }
      }
    }

    backdrop.addEventListener('click', function (event) { if (event.target === backdrop) close() })
    closeButton.addEventListener('click', close)
    dialog.addEventListener('click', onClick)
    dialog.addEventListener('change', function (event) {
      var checkbox = event.target && event.target.getAttribute
        ? event.target.closest('input[data-editor-pack-toggle]')
        : null
      if (checkbox) {
        var packId = checkbox.getAttribute('data-editor-pack-toggle')
        var next = JSON.parse(JSON.stringify(core.normalizeLineBook(book)))
        next.activePacks = next.activePacks.filter(function (id) { return id !== packId })
        if (checkbox.checked) next.activePacks.push(packId)
        if (next.activePacks.length === 0) {
          state.notice = L.keepOnePack
          render()
          return
        }
        commit(next, '')
        return
      }
      var lineToggle = event.target && event.target.closest
        ? event.target.closest('input[data-editor-line-visible]')
        : null
      if (lineToggle) {
        var visibilityKey = lineToggle.getAttribute('data-editor-line-visible')
        commit(core.setLineEntryVisible(book, visibilityKey, lineToggle.checked), '')
        return
      }
      if (event.target === categorySelect) {
        state.addCategory = categorySelect.value
        if (state.target && state.target.kind === 'custom') state.target.category = categorySelect.value
      }
    })
    search.addEventListener('input', function () {
      state.query = search.value || ''
      render()
    })
    sidebar.addEventListener('input', function (event) {
      var input = event.target && event.target.closest ? event.target.closest('.naiwa-line-editor-new-pack') : null
      if (input) state.newPackName = input.value
    })
    textarea.addEventListener('input', function () {
      state.draft = textarea.value
      state.notice = ''
      counter.textContent = L.count.replace('{count}', String(state.draft.length)).replace('{max}', String(core.MAX_LINE_LENGTH))
    })
    saveButton.addEventListener('click', saveDraft)
    cancelButton.addEventListener('click', clearTarget)
    doc.addEventListener('keydown', onKeyDown, true)
    render()

    var handle = { close: close, destroy: close }
    global.__naiwaPetLineEditorHandle = handle
    textarea.focus()
    return handle
  }

  global.NaiwaLineEditor = { open: open }
})(typeof globalThis !== 'undefined' ? globalThis : this)
