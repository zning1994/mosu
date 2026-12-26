// Run after pnpm docs:build with a Playwright Chromium installation.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./dist/', import.meta.url))
const browser = await chromium.launch({ executablePath: process.argv[2] })
const failures = []

try {
  for (const lang of ['ja', 'zh', 'en']) {
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (error) => failures.push(error.message))
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      const name = decodeURIComponent(url.pathname)
      const file = path.resolve(root, '.' + name + (name.endsWith('/') ? 'index.html' : ''))
      if (url.origin !== 'https://mosu.test' || !file.startsWith(root)) {
        failures.push(url.href)
        return route.abort()
      }
      return route.fulfill({ path: file })
    })
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme })
      await page.goto('https://mosu.test/' + (lang === 'zh' ? '' : lang + '/'))
      const gallery = page.locator('.gallery')
      const preview = gallery.locator('.preview:visible img')
      const hero = 'hero-' + colorScheme
      await gallery.locator('img[src="/shots/' + lang + '/' + hero + '.png"]').waitFor()
      await page.evaluate(() => document.fonts.ready)
      for (const width of [768, 320, 390, 1024, 1440, 1920]) {
        const context = [lang, colorScheme, width].join(' ')
        await page.setViewportSize({ width, height: 900 })
        const checkWidth = async () => {
          const actual = await page.evaluate(() => document.documentElement.scrollWidth)
          assert.equal(actual, width, context + ' page width = ' + actual)
        }
        await checkWidth()
        await gallery.locator('input:checked').focus()
        for (const name of ['find', 'blocks-light', hero]) {
          await page.keyboard.press('ArrowRight')
          assert.equal(
            await preview.getAttribute('src'),
            '/shots/' + lang + '/' + name + '.png',
            context,
          )
          await page.waitForFunction(() => {
            const img = document.querySelector('.gallery input:checked + label + a img')
            return img?.complete && img.naturalWidth > 0
          })
          await checkWidth()
        }
        const summaries = page.locator('#install summary')
        assert.equal(await summaries.count(), 4)
        for (const summary of await summaries.all()) {
          await summary.click()
          await checkWidth()
          await summary.click()
        }
      }
      process.stdout.write(`${lang} ${colorScheme} passed\n`)
    }
    await page.close()
  }
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
}
