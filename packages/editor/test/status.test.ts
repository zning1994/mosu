// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { MosuEditor } from '@mosu/editor'

it('长文只移动光标时不重新展开全文，同长度编辑仍更新中英混排统计', () => {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  const editor = new MosuEditor({ parent, doc: '甲乙 abc 😀\n'.repeat(10000) })
  try {
    expect(editor.status().stats).toMatchObject({ words: 40000, characters: 90000 })
    editor.view.dispatch({ selection: { anchor: 11 } })
    const flatten = vi.spyOn(editor.view.state.doc, 'toString')
    expect(editor.status().stats).toMatchObject({
      line: 2,
      column: 2,
      words: 40000,
      characters: 90000,
    })
    expect(flatten).not.toHaveBeenCalled()
    flatten.mockRestore()
    editor.view.dispatch({ changes: { from: 0, to: 2, insert: 'AB' } })
    expect(editor.status().stats).toMatchObject({ words: 39999, characters: 90000 })
    editor.setDoc('春天')
    expect(editor.status().stats).toMatchObject({ words: 2, characters: 2 })
  } finally {
    editor.destroy()
    parent.remove()
    vi.restoreAllMocks()
  }
})
