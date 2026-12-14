/** The parts of a Google document that hold text, as the Google Docs API sends them. */
interface Block {
  paragraph?: { elements?: { textRun?: { content?: string } }[] }
  table?: { tableRows?: { tableCells?: { content?: Block[] }[] }[] }
}
export interface DocTab {
  tabProperties?: { tabId?: string; title?: string }
  documentTab?: { body?: { content?: Block[] } }
  childTabs?: DocTab[]
}
export interface TabText {
  id: string
  title: string
  text: string
}

function textOf(blocks: Block[]): string {
  return blocks.map((b) => {
    if (b.paragraph) return (b.paragraph.elements ?? []).map((e) => e.textRun?.content ?? '').join('').replaceAll('\v', '\n')
    return (b.table?.tableRows ?? []).map((row) => {
      const cells = (row.tableCells ?? []).map((c) => textOf(c.content ?? []).trim())
      // A row of a list stays one line; columns with lyrics come below each other
      return cells.join(cells.some((c) => c.includes('\n')) ? '\n' : '\t') + '\n'
    }).join('')
  }).join('')
}

/** Every tab with text in it, in the order of the document; tabs inside tabs follow the one they are in. */
export function tabTexts(tabs: DocTab[]): TabText[] {
  return tabs.flatMap((t) => {
    const text = textOf(t.documentTab?.body?.content ?? [])
    const own = text.trim() ? [{ id: t.tabProperties?.tabId ?? '', title: t.tabProperties?.title?.trim() || 'Tab', text }] : []
    return [...own, ...tabTexts(t.childTabs ?? [])]
  })
}
