import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { clickMenu, docText, expect, pasteText, stubOpenDialog, test } from './fixtures.js'

const table = [
  '| 项 | 本季度进度与说明 | 数量 |',
  '| --- | :---: | ---: |',
  '| 本月编辑器质量改进 | **测试** | 12 |',
  '| 支持 | 中文 | 1 |',
].join('\n')
const code = 'const label = "' + 'abcdefghij'.repeat(12) + '"'
const markdown = [
  '# 项目笔记',
  '',
  table,
  '',
  '```typescript',
  code,
  'const value = 123',
  '```',
  '',
  '> 引用',
  '> ## 引用标题',
  '> 引用正文',
  '',
  '段落与 **粗体** 及 `代码`。',
  '',
].join('\n')

async function resize(app: ElectronApplication, page: Page, width: number) {
  const window = await app.browserWindow(page)
  await window.evaluate((win, w) => win.setContentSize(w, 720), width)
  await window.dispose()
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
}

async function openFolder(app: ElectronApplication, page: Page, userDataDir: string) {
  const dir = path.join(userDataDir, 'notes')
  await mkdir(dir)
  await writeFile(path.join(dir, '编辑器质量检查和交互回归测试记录.md'), markdown)
  await stubOpenDialog(app, [dir])
  await clickMenu(app, ['文件', '打开文件夹…'])
  await page.locator('.mosu-files__item').first().click()
  await expect(page.locator('.cm-mosu-code-first')).toBeVisible()
}

async function columnDrift(page: Page, count: number) {
  const rows = page.locator('.cm-mosu-tr')
  await expect(rows).toHaveCount(count)
  const bounds = await rows.evaluateAll((els) =>
    els.map((el) =>
      Array.from(el.querySelectorAll('.cm-mosu-td'), (cell) => {
        const rect = cell.getBoundingClientRect()
        return [rect.left, rect.right]
      }).flat(),
    ),
  )
  for (const row of bounds) expect(row).toHaveLength(6)
  return Math.max(...bounds.flatMap((row) => row.map((x, i) => Math.abs(x - bounds[0]![i]!))))
}

test('表头与不等宽正文共用列边界', async ({ page }) => {
  await pasteText(page, markdown)
  expect(await columnDrift(page, 3)).toBeLessThanOrEqual(1)
  expect(await docText(page)).toBe(markdown)
})

test('混用可选竖线和连续空格子时，后续列不左移', async ({ page }) => {
  const text = [
    '| 项 | 本季度进度与说明 | 数量 |',
    '| --- | :---: | ---: |',
    '不同列宽 | a | b',
    '|不同列宽||b|',
    '| 支持 | 中文 | 1 |',
    '',
    'end',
  ].join('\n')
  await pasteText(page, text)
  expect(await columnDrift(page, 4)).toBeLessThanOrEqual(1)
  expect(await docText(page)).toBe(text)
})

test('全选并粘贴替换已有表格后仍共用列宽', async ({ page }) => {
  await pasteText(page, table + '\n\nend')
  await expect(page.locator('.cm-mosu-tr')).toHaveCount(3)
  await page.keyboard.press('ControlOrMeta+a')
  await page.evaluate(
    (text) => {
      const transfer = new DataTransfer()
      transfer.setData('text/plain', text)
      document.querySelector('.cm-content')!.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      )
    },
    table.replace('**测试**', 'a') + '\n\nend',
  )
  await expect(page.locator('.cm-mosu-tr').nth(1)).toContainText('a')
  expect(await columnDrift(page, 3)).toBeLessThanOrEqual(1)
})

test('Tab 选格与中文组合替换时保持列对齐和源码位置', async ({ page }) => {
  await pasteText(page, markdown)
  await page.locator('.cm-mosu-tr').nth(1).locator('.cm-mosu-td').first().click()
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('**测试**')
  expect.soft(await columnDrift(page, 4)).toBeLessThanOrEqual(1)
  const session = await page.context().newCDPSession(page)
  try {
    for (const text of ['zh', 'zhong', 'zhongwen']) {
      await session.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
    }
    await session.send('Input.insertText', { text: '中文' })
  } finally {
    await session.detach()
  }
  await expect(page.locator('.cm-mosu-tr').nth(2).locator('.cm-mosu-td').nth(1)).toContainText(
    '中文',
  )
  expect.soft(await columnDrift(page, 4)).toBeLessThanOrEqual(1)
  expect(await docText(page)).toBe(markdown.replace('**测试**', '中文'))
})

test('窄窗与双侧栏保留正文宽度，代码只在行内滚动', async ({ app, page, userDataDir }) => {
  await openFolder(app, page, userDataDir)
  await resize(app, page, 520)
  const overflow = () =>
    page.locator('.cm-scroller:visible').evaluate((el) => el.scrollWidth - el.clientWidth)
  expect.soft(await overflow()).toBeLessThanOrEqual(1)
  await clickMenu(app, ['视图', '大纲'])
  await expect(page.locator('.mosu-outline')).toBeVisible()
  for (const w of [520, 800, 1100]) {
    await resize(app, page, w)
    for (const panel of ['.mosu-files', '.mosu-outline'])
      await expect(page.locator(panel)).toBeVisible()
    expect
      .soft(await page.locator('.editor-column').evaluate((el) => el.clientWidth))
      .toBeGreaterThanOrEqual(240)
    expect.soft(await overflow()).toBeLessThanOrEqual(1)
    expect(
      await page
        .locator('.cm-mosu-code-first')
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeGreaterThan(0)
  }
})

test('长首行的代码文字不被语言选择器遮挡', async ({ page }) => {
  await pasteText(page, markdown)
  const picker = page.locator('.cm-mosu-code-lang')
  await expect(picker).toBeVisible()
  const overlap = await picker.evaluate((select) => {
    const line = select.closest('.cm-line')!
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    const box = select.getBoundingClientRect()
    const range = document.createRange()
    while (walker.nextNode()) {
      if (
        select.contains(walker.currentNode) ||
        !walker.currentNode.textContent?.includes('abcdefghij')
      )
        continue
      range.selectNodeContents(walker.currentNode)
      const text = range.getBoundingClientRect()
      if (text.right < box.left) throw new Error('Expected a long first line')
      return box.bottom - text.top
    }
    throw new Error('Missing code text')
  })
  expect(overlap).toBeLessThanOrEqual(0)
  await picker.selectOption('Python')
  expect(await docText(page)).toBe(markdown.replace('typescript', 'Python'))
})

test('长文件名下状态栏保持单行且按钮可见', async ({ app, page, userDataDir }) => {
  await openFolder(app, page, userDataDir)
  const bar = page.locator('.status-bar')
  await resize(app, page, 1100)
  const height = await bar.evaluate((el) => el.clientHeight)
  await resize(app, page, 520)
  const sizes = await bar.evaluate((el) => ({
    height: el.clientHeight,
    overflow: el.scrollWidth - el.clientWidth,
    statsOverflow:
      el.querySelector('#status-stats')!.scrollWidth -
      el.querySelector('#status-stats')!.clientWidth,
    buttons: [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().right),
  }))
  expect(sizes.buttons).toHaveLength(3)
  expect(Math.max(...sizes.buttons)).toBeLessThanOrEqual(520)
  expect(sizes.overflow).toBe(0)
  expect(sizes.statsOverflow).toBe(0)
  expect(sizes.height).toBeLessThanOrEqual(height + 1)
})

test('缩窗时长代码选区的焦点仍在行内，中文上屏只替换选区', async ({
  app,
  page,
  userDataDir,
}) => {
  await openFolder(app, page, userDataDir)
  await resize(app, page, 1100)
  const point = await page.locator('.cm-mosu-code-first').evaluate((line) => {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const str = walker.currentNode.textContent!
      if (!str.includes('abcdefghij')) continue
      const range = document.createRange()
      range.setStart(walker.currentNode, str.indexOf('abcdefghij') + 30)
      range.collapse(true)
      const rect = range.getBoundingClientRect()
      return { x: rect.x + 1, y: rect.top + rect.height / 2 }
    }
    throw new Error('Missing long line')
  })
  await page.mouse.click(point.x, point.y)
  await page.keyboard.press('Shift+ArrowRight')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('a')
  // Wait for the selection update to settle before resizing without any keystrokes.
  await expect(page.locator('#status-stats')).toContainText('9:47')
  await resize(app, page, 520)
  const metrics = () =>
    page.evaluate(() => {
      const line = [...document.querySelectorAll('.cm-mosu-code-block')].find((el) =>
        el.textContent?.includes('const label'),
      )!
      const viewport = document.querySelector('.cm-scroller')!
      const caret = document.querySelector('.cm-cursor')!.getBoundingClientRect()
      const selection = getSelection()!
      const focus = document.createRange()
      focus.setStart(selection.focusNode!, selection.focusOffset)
      focus.collapse(true)
      return {
        selected: selection.toString(),
        aligned: Math.abs(focus.getBoundingClientRect().x - caret.x) <= 1,
        left: viewport.scrollLeft,
        code: line.scrollLeft,
        visible:
          caret.x >= line.getBoundingClientRect().x - 1 &&
          caret.x <=
            Math.min(
              line.getBoundingClientRect().right,
              viewport.getBoundingClientRect().right,
            ),
      }
    })
  await expect
    .poll(metrics, { timeout: 2500 })
    .toMatchObject({ left: 0, visible: true, selected: 'a', aligned: true })
  expect((await metrics()).code).toBeGreaterThan(0)
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Input.imeSetComposition', {
      text: 'ni',
      selectionStart: 2,
      selectionEnd: 2,
    })
    await session.send('Input.insertText', { text: '你' })
  } finally {
    await session.detach()
  }
  const pos = markdown.indexOf('abcdefghij') + 30
  expect(await docText(page)).toBe(markdown.slice(0, pos) + '你' + markdown.slice(pos + 1))
})

test('同一引用中的标题与正文左边界一致', async ({ page }) => {
  await pasteText(page, markdown)
  const lines = page.locator('.cm-mosu-quote')
  await expect(lines).toHaveCount(3)
  const starts = await lines.evaluateAll((els) =>
    els.map((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().left
    }),
  )
  expect(Math.max(...starts) - Math.min(...starts)).toBeLessThanOrEqual(1)
})

test('代码块底色不会盖住已选文字的高亮', async ({ app, page }) => {
  await pasteText(page, '代码\n\n```js\nconst value = "a        b"')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect(page.locator('.cm-selectionBackground')).toBeVisible()
  const selection = await page.evaluate(() => {
    const sel = getSelection()!
    const box = sel.getRangeAt(0).getBoundingClientRect()
    return {
      text: sel.toString(),
      // Sample only spaces. Glyphs and the blinking caret are outside this region.
      clip: {
        x: Math.round(box.x + box.width / 2),
        y: Math.round(box.y + box.height / 2),
        width: 4,
        height: 4,
      },
    }
  })
  expect(selection.text).toBe('        ')
  const window = await app.browserWindow(page)
  const capture = () =>
    window.evaluate(
      async (win, rect) => Array.from((await win.webContents.capturePage(rect)).toBitmap()),
      selection.clip,
    )
  const selected = await capture()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.cm-selectionBackground')).toHaveCount(0)
  expect(selected.length).toBeGreaterThan(0)
  expect(await capture()).not.toEqual(selected)
  await window.dispose()
})

test('查找命中单元格内部时，各主题保留列数、列边界和源码', async ({
  app,
  page,
  userDataDir,
}) => {
  await openFolder(app, page, userDataDir)
  await clickMenu(app, ['视图', '大纲'])
  await expect(page.locator('.mosu-outline')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Home')
  const bounds = () =>
    page.locator('.cm-mosu-tr .cm-mosu-td').evaluateAll((cells) =>
      cells.map((cell) => {
        const { left, right } = cell.getBoundingClientRect()
        return [left, right]
      }),
    )
  const find = page.locator('.cm-search [main-field]')
  for (const [id, label] of [
    ['light', '浅色'],
    ['dark', '深色'],
    ['sepia', '护眼（Sepia）'],
    ['high-contrast', '高对比'],
    ['github', 'GitHub'],
    ['auto', '跟随系统'],
  ] as const) {
    await clickMenu(app, ['视图', '主题', label])
    await expect(page.locator('html')).toHaveAttribute('data-mosu-theme', id)
    for (const width of [1100, 800]) {
      await resize(app, page, width)
      expect(await columnDrift(page, 3)).toBeLessThanOrEqual(1)
      await page.keyboard.press('ControlOrMeta+f')
      await find.fill('')
      const before = await bounds()
      await find.fill('质量')
      await expect(page.locator('.cm-searchMatch')).toHaveText('质量')
      // Highlighting can shift glyph boundaries by 1/64 CSS px on Windows and Linux.
      // Keep the array shape exact and allow less than 0.05 px per edge.
      expect(await bounds(), id + ' ' + width).toEqual(
        before.map((cell) => cell.map((x) => expect.closeTo(x, 1))),
      )
      await expect(page.locator('.cm-mosu-td .cm-searchMatch')).toBeVisible()
      await find.press('Enter')
      await expect(page.locator('.cm-searchMatch-selected')).toHaveText('质量')
      expect(await columnDrift(page, 4)).toBeLessThanOrEqual(1)
      await find.press('Escape')
      await expect(page.locator('.cm-searchMatch')).toHaveCount(0)
      await page.keyboard.press('ControlOrMeta+Home')
      expect(await columnDrift(page, 3)).toBeLessThanOrEqual(1)
    }
  }
  expect(await docText(page)).toBe(markdown)
})

test('单元格的填充空白和可选竖线不挤偏左对齐、居中和右对齐文字', async ({ page }) => {
  const text = [
    '| 项目     |  说明         | 金额     |',
    '| :------- | :----------: | -------: |',
    '|   上海   |   本地      | 1,200.00  |',
    '|北京|线上|80.50|',
    '杭州 | 测试         | 10',
    '|  深圳 | **已完成** | 99.99 |',
    '',
    '尾段',
  ].join('\n')
  await pasteText(page, text)
  const rows = page.locator('.cm-mosu-tr:not(.cm-mosu-tr-delim)')
  await expect(rows).toHaveCount(5)
  for (const mode of ['preview', 'edit']) {
    if (mode === 'edit') {
      await rows.nth(1).locator('.cm-mosu-td').first().click()
      await expect(page.locator('.cm-mosu-tr-delim')).toBeVisible()
    }
    const errors = await rows.evaluateAll((lines) =>
      lines.map((line) =>
        Array.from(line.querySelectorAll('.cm-mosu-td'), (cell, col) => {
          // Measure the rendered text, including nested emphasis, not the cell box alone.
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
          const range = document.createRange()
          const content = cell.getBoundingClientRect()
          const style = getComputedStyle(cell)
          const left = content.left + parseFloat(style.paddingLeft)
          const right = content.right - parseFloat(style.paddingRight)
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const match = /[^\s|*]+/.exec(node.textContent ?? '')
            if (!match) continue
            range.setStart(node, match.index)
            range.setEnd(node, match.index + match[0].length)
            const box = range.getBoundingClientRect()
            if (col === 0) return box.left - left
            if (col === 2) return right - box.right
            return (box.left + box.right - left - right) / 2
          }
          throw new Error('Missing cell text')
        }),
      ),
    )
    for (const row of errors) expect(row).toHaveLength(3)
    expect.soft(Math.max(...errors.flat().map(Math.abs)), mode).toBeLessThanOrEqual(1)
  }
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('本地')
  await page.keyboard.insertText('A  B')
  expect(await docText(page)).toBe(text.replace('本地', 'A  B'))
  await page.keyboard.press('ControlOrMeta+z')
  expect(await docText(page)).toBe(text)
})

test('Tab 进入有填充的居中空格时，插入符落在该格中央且可见', async ({ page }) => {
  const text = '| a | 中间文字 | c |\n| --- | :---: | ---: |\n| 1 |    | 3 |\n\nend'
  await pasteText(page, text)
  const row = page.locator('.cm-mosu-tr:not(.cm-mosu-tr-delim)').nth(1)
  const cells = row.locator('.cm-mosu-td')
  await cells.first().click()
  await page.keyboard.press('Tab')
  await expect
    .poll(
      async () => {
        const box = await cells.nth(1).boundingBox()
        const caret = await page.locator('.cm-cursor-primary').boundingBox()
        if (!box || !caret || caret.height < 10) return Infinity
        return Math.abs(caret.x - box.x - box.width / 2)
      },
      { timeout: 1500 },
    )
    .toBeLessThanOrEqual(1)
  await page.keyboard.insertText('字')
  expect(await docText(page)).toBe(text.replace('    |', '  字  |'))
  await page.keyboard.press('ControlOrMeta+z')
  expect(await docText(page)).toBe(text)
})

test('双侧栏的六级编号不能挤掉标题，折叠开关可点击', async ({ app, page, userDataDir }) => {
  await openFolder(app, page, userDataDir)
  await clickMenu(app, ['文件', '新建标签页'])
  const sample = '# 计划\n\n## 周一\n\n### 采访\n\n#### 笔记\n\n##### 取舍\n\n###### 复盘'
  await pasteText(page, sample)
  await clickMenu(app, ['视图', '大纲'])
  await resize(app, page, 520)
  await page.locator('.mosu-outline__tool[aria-label="显示章节编号"]').click()
  const last = page.locator('.mosu-outline__item--h6 .mosu-outline__link')
  await expect(last).toContainText('1.1.1.1.1.1 复盘')
  const overflow = await last.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect.soft(overflow).toBeLessThanOrEqual(1)
  const toggle = page.locator('.mosu-outline__twisty').first()
  const rect = await toggle.boundingBox()
  expect.soft(rect!.width).toBeGreaterThanOrEqual(22)
  expect.soft(rect!.height).toBeGreaterThanOrEqual(24)
  await toggle.click()
  await expect(last).toHaveCount(0)
  expect(await docText(page)).toBe(sample)
})
