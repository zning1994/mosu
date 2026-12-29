/**
 * 大纲面板。
 *
 * 同样是裸 DOM（理由见 palette.ts）。它是**只读的导航视图** ——
 * 点一下跳过去，不提供拖拽重排。拖拽重排要移动整段文本、要处理层级合法性，
 * 属于结构化编辑，跟表格网格编辑器是一类东西，不在这一档的范围内。
 *
 * 大纲从语法树现算（架构 01 §7：能推导的东西不进 store）。重算做了防抖，
 * 且**只在标题集合真的变了才重绘 DOM** —— 不然每敲一个字整棵列表都要重建，
 * 用户点到一半的高亮会闪。
 *
 * ## 长文导航（issue #41）
 *
 * 几十个标题之后，「能列出来」就不够用了。补的四件事：
 *
 * - **过滤**：输入关键词只留下匹配的标题（连同它们的祖先，见 `visibleSet`）；
 * - **折叠**：单个标题的三角、全部展开 / 全部折叠、按层级折叠到第 N 层；
 * - **可调宽度**：拖左边界，宽度记进偏好；
 * - **跳转后把当前节滚进视野**，不然长文里高亮的那一条常常在列表外面。
 *
 * **这四件事一个字都不碰文档，也不碰光标。** 折叠只影响哪些 `<li>` 被画出来，
 * 过滤只影响同一件事，拖宽度只动 CSS 变量。这是 #41 的验收条件之一，
 * 也是这个面板「只读」定位的延续。
 *
 * ## 折叠状态怎么记
 *
 * 按**指纹**记（`level:text` 加同名出现的序号），不按下标也不按文档偏移：
 *
 * - 下标会因为上面插入一个标题就整体错位；
 * - 文档偏移每敲一个字都在变。
 *
 * 指纹的代价是「改了标题文字，那一条的折叠状态丢失」—— 可以接受，
 * 而且诚实：标题都改了，它还是不是原来那一节本来就说不准。
 */
import type { OutlineItem } from '@mosu/markdown'
import { t } from './i18n.js'

const REBUILD_DEBOUNCE_MS = 150

export interface OutlineOptions {
  /** 现算大纲。 */
  items: () => OutlineItem[]
  /** 光标当前偏移，用来高亮「正在写哪一节」。 */
  cursor: () => number
  /** 跳到某个位置并把焦点还给编辑器。 */
  jumpTo: (pos: number) => void
  /** 面板宽度（像素），用户拖过就记住。 */
  width: () => number
  setWidth: (px: number) => void
  /** 显示章节编号。 */
  numbering: () => boolean
  setNumbering: (on: boolean) => void
}

/** 一条标题在列表里的完整状态。 */
interface Row {
  item: OutlineItem
  /** 折叠状态的键，见文件头。 */
  key: string
  /** 上一级标题在 `rows` 里的下标；顶层是 -1。 */
  parent: number
  /** 章节编号，如 `1.2.3`。 */
  number: string
  hasChildren: boolean
}

export class OutlinePanel {
  private readonly root: HTMLElement
  private readonly title: HTMLElement
  private readonly filterInput: HTMLInputElement
  private readonly expandAll: HTMLButtonElement
  private readonly collapseAll: HTMLButtonElement
  private readonly numberToggle: HTMLButtonElement
  private readonly levelBar: HTMLElement
  private readonly list: HTMLElement
  private readonly handle: HTMLElement
  private timer: ReturnType<typeof setTimeout> | null = null
  /**
   * 上一次渲染时的标题指纹。
   *
   * 初值必须是 `null` 而不是空串：**没有任何标题**的文档指纹也是空串，
   * 用空串做初值的话「首次打开一篇无标题文档」会被当成「没变化」，
   * 于是那句「这篇文档还没有标题」永远渲染不出来，面板一片空白。
   */
  private lastSignature: string | null = null
  private items: OutlineItem[] = []
  private rows: Row[] = []
  private readonly collapsed = new Set<string>()
  private filter = ''

  constructor(
    host: HTMLElement,
    private readonly options: OutlineOptions,
  ) {
    this.root = document.createElement('aside')
    this.root.className = 'mosu-outline'
    this.root.hidden = true

    this.title = document.createElement('h2')
    this.title.className = 'mosu-outline__title'

    const tools = document.createElement('div')
    tools.className = 'mosu-outline__tools'

    this.expandAll = this.makeTool('⌄', () => {
      this.collapsed.clear()
      this.renderList()
    })
    this.collapseAll = this.makeTool('›', () => {
      for (const row of this.rows) if (row.hasChildren) this.collapsed.add(row.key)
      this.renderList()
    })
    this.numberToggle = this.makeTool('1.', () => {
      const next = !this.options.numbering()
      this.options.setNumbering(next)
      this.numberToggle.setAttribute('aria-pressed', String(next))
      this.numberToggle.classList.toggle('is-on', next)
      this.renderList()
    })
    tools.append(this.expandAll, this.collapseAll, this.numberToggle)

    this.levelBar = document.createElement('div')
    this.levelBar.className = 'mosu-outline__levels'

    this.filterInput = document.createElement('input')
    this.filterInput.type = 'search'
    this.filterInput.className = 'mosu-outline__filter'
    this.filterInput.addEventListener('input', () => {
      this.filter = this.filterInput.value.trim().toLowerCase()
      this.renderList()
    })

    this.list = document.createElement('ul')
    this.list.className = 'mosu-outline__list'
    this.root.addEventListener('keydown', (event) => this.navigate(event))

    // 拖左边界调宽度。放在面板**里面**而不是插一个兄弟元素：
    // 兄弟元素要参与 flex 布局，一不小心就把编辑区挤歪
    this.handle = document.createElement('div')
    this.handle.className = 'mosu-outline__handle'
    this.handle.setAttribute('role', 'separator')
    this.handle.setAttribute('aria-orientation', 'vertical')
    this.handle.addEventListener('pointerdown', (event) => this.beginResize(event))

    const header = document.createElement('div')
    header.className = 'mosu-outline__header'
    header.append(this.title, tools)
    this.root.append(this.handle, header, this.levelBar, this.filterInput, this.list)
    host.append(this.root)

    this.applyWidth(this.options.width())
    this.retranslate()
  }

  private makeTool(label: string, run: () => void): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mosu-outline__tool'
    button.textContent = label
    button.addEventListener('click', run)
    return button
  }

  private navigate(event: KeyboardEvent): void {
    if (
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return
    const target = event.target
    const inFilter = target === this.filterInput
    if (
      !inFilter &&
      !(target instanceof HTMLButtonElement && target.matches('.mosu-outline__link'))
    )
      return
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    // Ancestors provide context only. Arrow keys follow actual matches.
    const down = event.key === 'ArrowDown'
    const links = Array.from(
      this.list.querySelectorAll<HTMLButtonElement>('.mosu-outline__link'),
    )
    if (!down) links.reverse()
    const index = links.findIndex((link) => link === target)
    const next = links.find((link, i) => i > index && !link.hasAttribute('data-context'))
    if (!next && inFilter) return
    event.preventDefault()
    if (next) next.focus()
    else if (!down) this.filterInput.focus()
  }

  /**
   * 换语言后补上那些只写过一次的文案。
   *
   * 列表项不用管：`lastSignature` 会在下一次 schedule 时重画它们……
   * **并不会** —— 指纹没变就不重画，那正是它的用途。所以这里显式清掉指纹，
   * 强制下一次重画。漏掉这一句的表现是「切了语言，『还没有标题』那句还是旧语言」。
   */
  retranslate(): void {
    this.root.setAttribute('aria-label', t('panel.outline.title'))
    this.title.textContent = t('panel.outline.label')
    this.filterInput.placeholder = t('panel.outline.filter')
    this.filterInput.setAttribute('aria-label', t('panel.outline.filter'))
    this.handle.setAttribute('aria-label', t('panel.outline.resize'))
    this.label(this.expandAll, 'panel.outline.expandAll')
    this.label(this.collapseAll, 'panel.outline.collapseAll')
    this.label(this.numberToggle, 'panel.outline.numbering')
    this.numberToggle.setAttribute('aria-pressed', String(this.options.numbering()))
    this.numberToggle.classList.toggle('is-on', this.options.numbering())
    this.lastSignature = null
    this.schedule()
  }

  private label(button: HTMLButtonElement, key: Parameters<typeof t>[0]): void {
    button.title = t(key)
    button.setAttribute('aria-label', t(key))
  }

  get isOpen(): boolean {
    return !this.root.hidden
  }

  toggle(): void {
    this.root.hidden = !this.root.hidden
    document.body.classList.toggle('has-outline', this.isOpen)
    if (this.isOpen) this.rebuild()
  }

  /** 文档或选区变化时调用。自己做防抖，调用方不用操心频率。 */
  schedule(): void {
    if (!this.isOpen) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.rebuild()
    }, REBUILD_DEBOUNCE_MS)
  }

  // —— 宽度 ——

  private applyWidth(px: number): void {
    this.root.style.width = `${px}px`
  }

  /**
   * 拖动调宽。
   *
   * 用 pointer capture 而不是往 document 上挂 mousemove：拖到窗口外面再松手时，
   * 后者收不到 mouseup，于是面板会「粘」在鼠标上直到下一次点击。
   *
   * 宽度只在**松手时**写进偏好，不是每一帧都写 —— 拖一次会产生几百个中间值，
   * 每个都往磁盘写一遍既没意义又吵。
   */
  private beginResize(event: PointerEvent): void {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = this.root.getBoundingClientRect().width
    this.handle.setPointerCapture(event.pointerId)

    // 面板在右侧，所以往左拖是变宽 —— 符号别写反了
    const move = (moveEvent: PointerEvent): void => {
      this.applyWidth(startWidth + (startX - moveEvent.clientX))
    }
    const end = (): void => {
      this.handle.removeEventListener('pointermove', move)
      this.handle.removeEventListener('pointerup', end)
      this.handle.removeEventListener('pointercancel', end)
      // 交给偏好去夹范围（见 preferences.ts 的 OUTLINE_WIDTH_*），
      // 然后把夹过的值画回来 —— 不画回来的话拖过头时界面和存下来的值对不上
      this.options.setWidth(Math.round(this.root.getBoundingClientRect().width))
      this.applyWidth(this.options.width())
    }
    this.handle.addEventListener('pointermove', move)
    this.handle.addEventListener('pointerup', end)
    this.handle.addEventListener('pointercancel', end)
  }

  // —— 数据 ——

  private rebuild(): void {
    this.items = this.options.items()

    // 标题集合没变就只更新高亮 —— 每敲一个字重建整棵列表的话，
    // 鼠标悬停、滚动位置、点击中的高亮全都会闪
    const signature = this.items.map((i) => `${i.level}:${i.text}`).join(' ')
    if (signature !== this.lastSignature) {
      this.lastSignature = signature
      this.rows = buildRows(this.items)
      this.pruneCollapsed()
      this.renderLevels()
      this.renderList()
    }
    this.syncActive()
  }

  /**
   * 标题变了之后，把已经不存在的折叠键清掉。
   *
   * 不清的话它会一直攒着 —— 而且更糟的是，用户把一个标题改名再改回来时，
   * 一个早就忘了的折叠状态会突然复活。
   */
  private pruneCollapsed(): void {
    const alive = new Set(this.rows.map((row) => row.key))
    for (const key of [...this.collapsed]) if (!alive.has(key)) this.collapsed.delete(key)
  }

  /** 折叠到第 N 层：第 N 层**以下**的全收起来。 */
  private collapseToLevel(level: number): void {
    this.collapsed.clear()
    for (const row of this.rows) {
      if (row.hasChildren && row.item.level >= level) this.collapsed.add(row.key)
    }
    this.renderList()
  }

  private renderLevels(): void {
    // 只列文档里真有的层级。列 1–6 的话，一篇只有 H2/H3 的文档会有四个
    // 点了没反应的按钮
    const levels = [...new Set(this.rows.map((row) => row.item.level))].sort((a, b) => a - b)
    this.levelBar.replaceChildren(
      ...levels.map((level) => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'mosu-outline__level'
        button.textContent = `H${level}`
        button.title = t('panel.outline.collapseTo', { level })
        button.setAttribute('aria-label', t('panel.outline.collapseTo', { level }))
        button.addEventListener('click', () => this.collapseToLevel(level))
        return button
      }),
    )
    this.levelBar.hidden = levels.length < 2
  }

  /**
   * 哪些行要画出来。
   *
   * 两条独立的规则叠加：
   *
   * 1. **折叠**：任一祖先被折叠，这一行就不画；
   * 2. **过滤**：命中的行要画，**它的祖先也要画** —— 不画祖先的话，
   *    匹配到的深层标题会以一堆没有上下文的孤条出现，用户不知道它属于哪一节。
   *
   * 过滤生效时**忽略折叠**：用户正在找东西，此刻还让折叠挡着结果毫无道理。
   */
  private visibleSet(): Set<number> {
    const visible = new Set<number>()

    if (this.filter) {
      for (let i = 0; i < this.rows.length; i++) {
        const row = this.rows[i] as Row
        if (!row.item.text.toLowerCase().includes(this.filter)) continue
        visible.add(i)
        for (let up = row.parent; up >= 0; up = (this.rows[up] as Row).parent) visible.add(up)
      }
      return visible
    }

    for (let i = 0; i < this.rows.length; i++) {
      const row = this.rows[i] as Row
      let hidden = false
      for (let up = row.parent; up >= 0; up = (this.rows[up] as Row).parent) {
        if (this.collapsed.has((this.rows[up] as Row).key)) {
          hidden = true
          break
        }
      }
      if (!hidden) visible.add(i)
    }
    return visible
  }

  private renderList(): void {
    if (this.rows.length === 0) {
      const empty = document.createElement('li')
      empty.className = 'mosu-outline__empty'
      empty.textContent = t('panel.outline.empty')
      this.list.replaceChildren(empty)
      return
    }

    const visible = this.visibleSet()
    if (visible.size === 0) {
      const empty = document.createElement('li')
      empty.className = 'mosu-outline__empty'
      empty.textContent = t('panel.outline.noMatch')
      this.list.replaceChildren(empty)
      return
    }

    const nodes: HTMLElement[] = []
    for (let index = 0; index < this.rows.length; index++) {
      if (!visible.has(index)) continue
      nodes.push(this.renderRow(this.rows[index] as Row, index))
    }
    this.list.replaceChildren(...nodes)
    this.syncActive()
  }

  private renderRow(row: Row, index: number): HTMLElement {
    const li = document.createElement('li')
    li.className = `mosu-outline__item mosu-outline__item--h${row.item.level}`
    li.dataset['index'] = String(index)
    li.style.setProperty('--depth', String(row.item.level - 1))

    // 折叠三角只给有下级的行。没有下级还画一个点不动的三角，
    // 是在告诉用户「这里有东西」然后让他扑空
    const twisty = document.createElement('button')
    twisty.type = 'button'
    twisty.className = 'mosu-outline__twisty'
    if (row.hasChildren) {
      const isCollapsed = !this.filter && this.collapsed.has(row.key)
      twisty.disabled = !!this.filter
      twisty.textContent = isCollapsed ? '▸' : '▾'
      twisty.title = t(isCollapsed ? 'panel.outline.expand' : 'panel.outline.collapse')
      twisty.setAttribute('aria-label', twisty.title)
      twisty.setAttribute('aria-expanded', String(!isCollapsed))
      twisty.addEventListener('click', (event) => {
        event.stopPropagation()
        if (isCollapsed) this.collapsed.delete(row.key)
        else this.collapsed.add(row.key)
        this.renderList()
        this.list
          .querySelector<HTMLButtonElement>(`[data-index="${index}"] .mosu-outline__twisty`)
          ?.focus()
      })
    } else {
      twisty.textContent = ''
      twisty.disabled = true
      twisty.tabIndex = -1
      twisty.setAttribute('aria-hidden', 'true')
    }
    li.append(twisty)

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mosu-outline__link'
    // 空标题（`##` 后面什么都没写）显示成占位符，
    // 否则列表里会出现一个点不到的零宽条目
    const text = row.item.text || t('panel.outline.untitled')
    if (this.filter && !row.item.text.toLowerCase().includes(this.filter)) {
      button.dataset['context'] = ''
    }
    if (this.options.numbering()) {
      const number = document.createElement('span')
      number.className = 'mosu-outline__number'
      number.textContent = row.number + ' '
      button.append(number)
    }
    button.append(text)
    // 截断时 tooltip 是唯一能看全的地方。带上编号，跟看到的那一行一致
    button.title = button.textContent ?? text
    button.addEventListener('click', () => {
      // A text edit can move every heading without changing the rendered list.
      // Flush the pending read if the click beats the debounce.
      if (this.timer) {
        clearTimeout(this.timer)
        this.timer = null
        this.rebuild()
      }
      const current =
        this.rows[index]?.key === row.key
          ? index
          : this.rows.findIndex((r) => r.key === row.key)
      const item = this.items[current]
      if (item) this.options.jumpTo(item.from)
    })

    li.append(button)
    return li
  }

  /**
   * 高亮光标所在的那一节 —— 也就是最后一个起点在光标之前的标题。
   *
   * 并把它**滚进视野**（issue #41）。几十个标题的长文里，高亮的那一条经常
   * 在列表可视区之外，于是「大纲跟着我走」这件事用户根本看不见。
   * `block: 'nearest'` 是刻意的：已经在视野里就不动，避免每敲一行都跳一下。
   */
  private syncActive(): void {
    const cursor = this.options.cursor()
    let active = -1
    for (let i = 0; i < this.items.length; i++) {
      if ((this.items[i] as OutlineItem).from <= cursor) active = i
      else break
    }

    for (const li of this.list.querySelectorAll<HTMLElement>('.mosu-outline__item')) {
      const on = Number(li.dataset['index']) === active
      li.classList.toggle('is-active', on)
      const link = li.querySelector('.mosu-outline__link')
      if (on) link?.setAttribute('aria-current', 'location')
      else link?.removeAttribute('aria-current')
      if (on && !this.root.contains(document.activeElement))
        li.scrollIntoView({ block: 'nearest' })
    }
  }
}

/**
 * 把扁平的标题列表接成树的形状（只记父指针与编号，不真的建树）。
 *
 * **不假设层级连续。** 真实文档里 `# 一级` 后面直接跟 `### 三级` 很常见，
 * 而且完全合法。按「往回找第一个层级更小的」认父，这种跳级自然就对了；
 * 用 `level - 1` 去查表则会认不到父，整条链断掉。
 */
function buildRows(items: readonly OutlineItem[]): Row[] {
  const rows: Row[] = []
  /** 同名标题的出现次数 —— 折叠键要靠它区分「说明」和另一个「说明」。 */
  const seen = new Map<string, number>()
  /** 各层级当前的计数，用来算 `1.2.3`。 */
  const counters: number[] = []

  for (let i = 0; i < items.length; i++) {
    const item = items[i] as OutlineItem

    let parent = -1
    for (let up = rows.length - 1; up >= 0; up--) {
      if ((rows[up] as Row).item.level < item.level) {
        parent = up
        break
      }
    }

    // 编号：本层加一，更深的层全部清零
    counters.length = item.level
    for (let d = 0; d < item.level; d++) counters[d] ??= 0
    counters[item.level - 1] = (counters[item.level - 1] ?? 0) + 1
    const number = counters.map((n) => n ?? 0).join('.')

    const base = `${item.level}:${item.text}`
    const nth = seen.get(base) ?? 0
    seen.set(base, nth + 1)

    rows.push({ item, key: `${base}#${nth}`, parent, number, hasChildren: false })
  }

  for (const row of rows) {
    if (row.parent >= 0) (rows[row.parent] as Row).hasChildren = true
  }
  return rows
}
