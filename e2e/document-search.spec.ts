import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import {
  clickMenu,
  docText,
  expect,
  openSettings,
  pasteText,
  stubOpenDialog,
  test,
} from './fixtures.js'

const text = 'Mosu mosu Mosul\n\n中文 中文'
async function openFind(page: Page) {
  await pasteText(page, text)
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.press('ControlOrMeta+f')
  const panel = page.locator('.cm-search')
  await expect(panel).toBeVisible()
  return panel
}

test('查找计数跟随选项和键盘导航，Esc 还原编辑焦点', async ({ page }) => {
  const panel = await openFind(page)
  const input = panel.locator('[main-field]')
  await expect(input).toBeFocused()
  expect(await input.getAttribute('placeholder')).toBe('查找')
  await input.fill('Mosu')
  const count = panel.getByRole('status')
  await expect(count).toHaveText('3 处匹配')
  await input.press('Enter')
  await expect(count).toHaveText('1 / 3')
  await input.press('Shift+Enter')
  await expect(count).toHaveText('3 / 3')
  await panel.getByRole('button', { name: '全词匹配' }).click()
  await expect(count).toHaveText('2 处匹配')
  await panel.getByRole('button', { name: '区分大小写' }).click()
  await expect(count).toHaveText('1 处匹配')
  await panel.getByRole('button', { name: '选中全部匹配' }).click()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect(await docText(page)).toBe(text)
})

test('折叠替换、错误正则、中文替换与一次撤销', async ({ page }) => {
  const panel = await openFind(page)
  const input = panel.locator('[main-field]')
  expect(await panel.locator('input[name=replace]').isVisible()).toBe(false)
  await panel.getByRole('button', { name: '展开替换' }).click()
  const replacement = panel.getByRole('textbox', { name: '替换为' })
  await replacement.fill('汉字')
  const all = panel.getByRole('button', { name: '全部替换' })
  await panel.getByRole('button', { name: '正则表达式' }).click()
  await input.fill('[')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(panel.getByRole('status')).toHaveText('正则表达式写法有误')
  await expect(all).toBeDisabled()
  await input.fill('不存在')
  await expect(panel.getByRole('status')).toHaveText('没有匹配')
  await expect(all).toBeDisabled()
  await input.fill('中.')
  await input.press('Enter')
  await replacement.press('Enter')
  await expect(panel.getByRole('status')).toHaveText('1 / 1')
  await all.click()
  await expect(panel.getByRole('status')).toHaveText('没有匹配')
  await page.keyboard.press('Escape')
  expect(await docText(page)).toBe(text.replaceAll('中文', '汉字'))
  await page.keyboard.press('ControlOrMeta+z')
  expect(await docText(page)).toBe(text.replace('中文', '汉字'))
})

test('打开的面板跟随中英日切换并保留查询和替换内容', async ({ page, app }) => {
  const panel = await openFind(page)
  const find = panel.locator('[main-field]')
  await find.fill('中文')
  const expand = panel.locator('[data-action=expand]')
  expect(await expand.count()).toBe(1)
  await expand.click()
  const replacement = panel.locator('input[name=replace]')
  await replacement.fill('新词')
  await panel.getByRole('button', { name: '区分大小写' }).click()
  await openSettings(app)
  const languages = page
    .locator('.mosu-settings__row select')
    .filter({ has: page.locator('option[value="ja"]') })
  for (const [lang, placeholder, replace, all, matchCase] of [
    ['en', 'Find', 'Replace with', 'Replace all', 'Match case'],
    ['ja', '検索', '置換後の文字列', 'すべて置換', '大文字と小文字を区別'],
    ['zh-CN', '查找', '替换为', '全部替换', '区分大小写'],
  ] as const) {
    await languages.focus()
    await languages.selectOption(lang)
    await expect(find).toHaveAttribute('aria-label', placeholder)
    await expect(replacement).toHaveAttribute('placeholder', replace)
    await expect(panel.getByRole('button', { name: all })).toBeVisible()
    await expect(panel.getByRole('button', { name: matchCase })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(find).toHaveValue('中文')
    await expect(replacement).toHaveValue('新词')
    await expect(languages).toBeFocused()
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('.mosu-settings')).toBeHidden()
  await expect(replacement).toBeVisible()
})

test('双侧栏下查找和替换控件均在编辑区内', async ({ app, page, userDataDir }) => {
  const dir = path.join(userDataDir, 'empty')
  await mkdir(dir)
  await stubOpenDialog(app, [dir])
  await clickMenu(app, ['文件', '打开文件夹…'])
  await clickMenu(app, ['视图', '大纲'])
  await expect(page.locator('.mosu-files')).toBeVisible()
  await expect(page.locator('.mosu-outline')).toBeVisible()
  const panel = await openFind(page)
  const win = await app.browserWindow(page)
  await win.evaluate((w) => w.setContentSize(520, 670))
  await win.dispose()
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(520)
  const expand = panel.locator('[data-action=expand]')
  expect(await expand.count()).toBe(1)
  await expand.click()
  await panel.locator('[main-field]').fill('中文')
  await expect(panel.getByRole('status')).toHaveText('2 处匹配')
  const layout = await panel.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const items = [...el.querySelectorAll('input, button, [role=status]')].map((item) =>
      item.getBoundingClientRect(),
    )
    return {
      width: box.width,
      overflow: el.scrollWidth - el.clientWidth,
      visible: items.every(
        (item) => item.width > 0 && item.left >= box.left - 1 && item.right <= box.right + 1,
      ),
    }
  })
  expect(layout.width).toBeLessThan(300)
  expect(layout.visible).toBe(true)
  expect(layout.overflow).toBe(0)
  await expect(panel.locator('input[name=replace]')).toHaveCSS('border-top-width', '1px', {
    timeout: 1000,
  })
})

test('拼音组合中的 Enter 不跳转，结束后才导航', async ({ page }) => {
  const panel = await openFind(page)
  const field = panel.locator('[main-field]')
  await field.fill('中文')
  expect(await panel.getByRole('status').count()).toBe(1)
  await expect(panel.getByRole('status')).toHaveText('2 处匹配')
  await field.dispatchEvent('keydown', {
    key: 'Enter',
    keyCode: 13,
    isComposing: true,
    bubbles: true,
  })
  await expect(panel.getByRole('status')).toHaveText('2 处匹配')
  await field.press('Enter')
  await expect(panel.getByRole('status')).toHaveText('1 / 2')
})

test('窄窗三语查找保留输入空间，替换操作只占一行', async ({ app, page, userDataDir }) => {
  const dir = path.join(userDataDir, 'notes')
  await mkdir(dir)
  await stubOpenDialog(app, [dir])
  await clickMenu(app, ['文件', '打开文件夹…'])
  await clickMenu(app, ['视图', '大纲'])
  const win = await app.browserWindow(page)
  await win.evaluate((w) => w.setContentSize(520, 440))
  await win.dispose()
  await pasteText(page, '晨光 '.repeat(1002))
  await page.keyboard.press('ControlOrMeta+f')
  const panel = page.locator('.cm-search')
  await panel.locator('[main-field]').fill('晨光')
  await panel.locator('[data-action=expand]').click()
  await panel.locator('input[name=replace]').fill('朝阳')
  await openSettings(app)
  for (const lang of ['en', 'ja', 'zh-CN']) {
    await page.locator('select[name=language]').selectOption(lang)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(panel.getByRole('status')).toContainText('1000+')
    const size = await panel.evaluate((el) => {
      const input = el.querySelector('[main-field]')!.getBoundingClientRect()
      const replace = el.querySelector('[name=replace]')!.getBoundingClientRect()
      const all = el.querySelector('[data-action=replaceAll]')!.getBoundingClientRect()
      return {
        height: el.clientHeight,
        width: input.width,
        row: Math.abs(replace.top - all.top),
        overflow: el.scrollWidth - el.clientWidth,
      }
    })
    expect.soft(size.width).toBeGreaterThanOrEqual(105)
    expect.soft(size.height).toBeLessThanOrEqual(120)
    expect.soft(size.row).toBeLessThan(3)
    expect.soft(size.overflow).toBe(0)
  }
  await page.keyboard.press('Escape')
  await panel.locator('[data-action=replaceAll]').click()
  await expect(panel.getByRole('status')).toHaveText('没有匹配')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+f')
  await panel.locator('[main-field]').fill('晨光')
  await expect(panel.getByRole('status')).toContainText('1000+')
})
