import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  searchPanelOpen,
  selectMatches,
  setSearchQuery,
} from '@codemirror/search'
import { StateEffect, StateField } from '@codemirror/state'
import { runScopeHandlers, type EditorView, type Panel } from '@codemirror/view'

// Match CodeMirror's selectMatches limit. Count one extra hit to detect truncation.
const limit = 1000

// Changing EditorState.phrases recreates the view plugins, including the panel.
// Keep expansion local to this editor and reset it when search closes.
const toggleReplace = StateEffect.define<boolean>()
export const replaceExpanded = StateField.define<boolean>({
  create: () => false,
  update(open, tr) {
    for (const effect of tr.effects) if (effect.is(toggleReplace)) return effect.value
    return open && searchPanelOpen(tr.state) && !tr.state.readOnly
  },
})

function group(className: string, ...children: HTMLElement[]) {
  const el = document.createElement('div')
  el.className = className
  el.append(...children)
  return el
}

function field(name: string) {
  const input = document.createElement('input')
  input.name = name
  input.autocomplete = 'off'
  input.spellcheck = false
  return input
}

function button(action: string, onClick: () => void, path?: string) {
  const el = document.createElement('button')
  el.type = 'button'
  el.dataset.action = action
  el.onclick = onClick
  if (path) {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    svg.setAttribute('aria-hidden', 'true')
    const line = document.createElementNS(ns, 'path')
    line.setAttribute('d', path)
    svg.append(line)
    el.append(svg)
  }
  return el
}

export function createSearchPanel(view: EditorView): Panel {
  let query = getSearchQuery(view.state)
  const search = field('search')
  search.setAttribute('main-field', 'true')
  const replacement = field('replace')
  const status = document.createElement('span')
  status.setAttribute('role', 'status')
  const compact = document.createElement('span')
  compact.className = 'mosu-find-count'
  compact.setAttribute('aria-hidden', 'true')
  const expand = button(
    'expand',
    () => {
      const open = !view.state.field(replaceExpanded)
      view.dispatch({ effects: toggleReplace.of(open) })
      const target = open ? replacement : search
      target.focus()
    },
    'M6 3l5 5-5 5',
  )
  const options = [
    ['caseSensitive', 'Match case', 'Aa'],
    ['wholeWord', 'Whole word', 'ab'],
    ['regexp', 'Regular expression', '.*'],
  ] as const
  const toggles = options.map(([key, , symbol]) => {
    const el = button(key, () => commit({ [key]: !query[key] }))
    el.textContent = symbol
    return el
  })
  const prev = button('prev', () => findPrevious(view), 'M3 10l5-5 5 5')
  const next = button('next', () => findNext(view), 'M3 6l5 5 5-5')
  const select = button('select', () => {
    if (selectMatches(view)) view.focus()
  })
  const close = button('close', () => closeSearchPanel(view), 'M3 3l10 10M13 3L3 13')
  const replace = button('replace', () => {
    replacement.focus()
    replaceNext(view)
  })
  const all = button('replaceAll', () => {
    replacement.focus()
    replaceAll(view)
  })
  const actions = group('mosu-find-actions', replace, all)
  const tools = group('mosu-find-tools', ...toggles, prev, next, select)
  const layout = group(
    'mosu-find-layout',
    expand,
    group('mosu-find-field', search, status, compact),
    tools,
    close,
    group('mosu-find-replace', replacement, actions),
  )
  const dom = group('cm-search mosu-find', layout)
  let matches: { from: number; to: number }[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  function commit(option: Partial<Pick<SearchQuery, (typeof options)[number][0]>> = {}) {
    const updated = new SearchQuery({
      ...query,
      search: search.value,
      replace: replacement.value,
      ...option,
    })
    if (!updated.eq(query)) view.dispatch({ effects: setSearchQuery.of(updated) })
  }

  function label(el: HTMLElement, key: string, text = false) {
    const value = view.state.phrase(key)
    el.setAttribute('aria-label', value)
    if (el instanceof HTMLInputElement) el.placeholder = value
    else if (text) el.textContent = value
    else el.title = value
  }

  function render() {
    if (search.value !== query.search) search.value = query.search
    if (replacement.value !== query.replace) replacement.value = query.replace
    expand.hidden = view.state.readOnly
    replacement.hidden = actions.hidden = !view.state.field(replaceExpanded) || expand.hidden
    expand.setAttribute('aria-expanded', String(!replacement.hidden))
    label(expand, replacement.hidden ? 'Show replace' : 'Hide replace')
    label(search, 'Find')
    label(replacement, 'Replace with')
    label(prev, 'Previous match')
    label(next, 'Next match')
    label(select, 'Select all matches')
    select.textContent = view.state.phrase('All')
    label(close, 'Close search')
    label(replace, 'Replace', true)
    label(all, 'Replace all', true)
    toggles.forEach((el, i) => {
      const [key, name] = options[i]!
      label(el, name)
      el.setAttribute('aria-pressed', String(query[key]))
    })
    showCount()
  }

  function showCount() {
    const { from, to } = view.state.selection.main
    const n = matches.length
    const index = matches.findIndex((m) => m.from === from && m.to === to)
    const invalid = !!query.search && !query.valid
    const total = n > limit ? limit + '+' : String(n)
    let message = ''
    if (invalid) message = view.state.phrase('Invalid regular expression')
    else if (query.valid && timer === undefined) {
      if (!n) message = view.state.phrase('No matches')
      else if (index >= 0) message = index + 1 + ' / ' + total
      else message = view.state.phrase(n === 1 ? '$ match' : '$ matches', total)
    }
    if (status.textContent !== message) status.textContent = message
    // Preserve the localized live region when only the number fits beside the query.
    const short = n > 0 && index < 0 ? total : ''
    if (compact.textContent !== short) compact.textContent = short
    search.setAttribute('aria-invalid', String(invalid))
    prev.disabled = next.disabled = replace.disabled = all.disabled = n === 0
    select.disabled = !n || n > limit
  }

  function count() {
    timer = undefined
    if (query.valid) {
      const cursor = query.getCursor(view.state)
      while (matches.length <= limit) {
        const hit = cursor.next()
        if (hit.done) break
        const { from, to } = hit.value
        matches.push({ from, to })
      }
    }
    showCount()
  }

  function recount() {
    clearTimeout(timer)
    matches = []
    if (query.valid && view.state.doc.length > 50000) timer = setTimeout(count, 100)
    else count()
  }

  search.oninput = replacement.oninput = () => commit()
  dom.onkeydown = (event) => {
    if (event.isComposing || event.keyCode === 229) return
    if (runScopeHandlers(view, event, 'search-panel')) event.preventDefault()
    else if (
      event.key === 'Enter' &&
      (event.target === search || event.target === replacement)
    ) {
      event.preventDefault()
      if (!query.valid) return
      if (event.target === replacement) replaceNext(view)
      else if (event.shiftKey) findPrevious(view)
      else findNext(view)
    }
  }
  recount()
  render()
  return {
    dom,
    top: true,
    mount() {
      search.focus()
      search.select()
    },
    update({ state, startState, docChanged, selectionSet }) {
      const old = query
      query = getSearchQuery(state)
      if (
        docChanged ||
        old.search !== query.search ||
        old.caseSensitive !== query.caseSensitive ||
        old.regexp !== query.regexp ||
        old.wholeWord !== query.wholeWord
      )
        recount()
      if (
        old !== query ||
        startState.readOnly !== state.readOnly ||
        startState.field(replaceExpanded) !== state.field(replaceExpanded)
      )
        render()
      else if (selectionSet || docChanged) showCount()
    },
    destroy() {
      clearTimeout(timer)
    },
  }
}
