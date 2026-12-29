// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { MosuEditor } from '@mosu/editor'
import { createMemoryHost } from '@mosu/plugin-api/testing'
import { DocumentController } from '../src/renderer/document.js'

it('刷新标签状态不拼接万行全文，等长替换和保存仍按实际内容判断', async () => {
  const host = createMemoryHost()
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  const editor = new MosuEditor({ parent })
  const controller = new DocumentController(host, editor, () => undefined)
  const original = '正文 abc 😀\n\n'.repeat(5000)
  host.seed('/notes.md', original)
  try {
    await controller.openPath('/notes.md')
    const check = (dirty: boolean) => {
      const flatten = vi.spyOn(editor.view.state.doc, 'toString')
      const iterate = vi.spyOn(editor.view.state.doc, 'iter')
      try {
        expect(controller.state().dirty).toBe(dirty)
        iterate.mockClear()
        expect(controller.isDirty()).toBe(dirty)
        expect(flatten).not.toHaveBeenCalled()
        expect(iterate).not.toHaveBeenCalled()
      } finally {
        iterate.mockRestore()
        flatten.mockRestore()
      }
    }
    check(false)
    const end = editor.view.state.doc.length
    editor.view.dispatch({ changes: { from: end - 1, to: end, insert: '字' } })
    check(true)
    await controller.save()
    check(false)
    editor.view.dispatch({ changes: { from: end - 1, to: end, insert: '\n' } })
    check(true)
    await controller.save()
    check(false)
    editor.view.dispatch({ changes: { from: end, insert: '末行' } })
    check(true)
    await controller.save()
    check(false)
    expect((await host.fs.read('/notes.md')).text).toBe(original + '末行')
    editor.setDoc(original)
    check(true)
  } finally {
    editor.destroy()
    parent.remove()
  }
})
