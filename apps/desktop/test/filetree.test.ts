// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { FileTreePanel, type FileTreeOptions } from '../src/renderer/filetree.js'

function panel(
  list: FileTreeOptions['list'],
  titles: FileTreeOptions['titles'] = async () => ({}),
) {
  const host = document.createElement('div')
  const tree = new FileTreePanel(host, {
    list,
    titles,
    open: vi.fn(),
    openInNewTab: vi.fn(),
    contextMenu: vi.fn(),
    createFile: vi.fn(),
    createDirectory: vi.fn(),
    rename: vi.fn(),
    trash: vi.fn(),
    confirm: vi.fn(),
    reportError: vi.fn(),
    onPathGone: vi.fn(),
    onPathMoved: vi.fn(),
    onFolderChange: vi.fn(),
  })
  return { host, tree }
}

const file = (name: string) => ({ name, path: '/notes/' + name, kind: 'file' as const })

it('打开另一文件夹后，迟到的目录结果不能覆盖新树', async () => {
  let finish!: () => void
  const old = new Promise<void>((resolve) => {
    finish = resolve
  })
  const { host, tree } = panel(async (dir) => {
    if (dir === '/old') await old
    return [{ ...file('日记.md'), path: dir + '/日记.md' }]
  })
  const pending = tree.openFolder('/old')
  await tree.openFolder('/notes')
  finish()
  await pending
  expect(host.querySelector('[data-path]')?.getAttribute('data-path')).toBe('/notes/日记.md')
})

it('标题返回前已输入过滤词，匹配的文件会自动出现', async () => {
  let finish!: () => void
  const ready = new Promise<void>((resolve) => {
    finish = resolve
  })
  const titles = vi.fn(async () => {
    await ready
    return { '/notes/a.md': '旅行笔记', '/notes/b.md': null }
  })
  const { host, tree } = panel(async () => [file('a.md'), file('b.md')], titles)
  const opening = tree.openFolder('/notes')
  const filter = host.querySelector('input')!
  filter.value = '旅行'
  filter.dispatchEvent(new Event('input'))
  await opening
  await vi.waitFor(() => expect(titles).toHaveBeenCalled())
  finish()
  await vi.waitFor(() => expect(host.querySelectorAll('[data-path]')).toHaveLength(1))
  expect(host.querySelector('.mosu-files__name')?.textContent).toBe('旅行笔记')
  expect(filter.value).toBe('旅行')
})
