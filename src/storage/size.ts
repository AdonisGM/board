import { encodeBoardFile } from '../format/codec'
import { currentRevision, documentStore, setSize, type OpenDocument } from '../model/document'
import { editor } from '../model/editor'

// The size shown beside the title is the file's size. After edits it is worked
// out again — what saving now would write — once things have been quiet a moment.

const QUIET = 2500

export function installSizeEstimate(): void {
  let timer = 0
  let doc: OpenDocument | null = null
  let measured = -1

  const measure = async () => {
    const current = documentStore.get().doc
    const at = currentRevision()
    if (!current || current !== doc || at === measured) return
    const { bytes } = await encodeBoardFile(current.board, current.files)
    // Edits made while encoding will be measured on the next quiet moment.
    if (documentStore.get().doc !== current || currentRevision() !== at) return
    measured = at
    setSize(current, bytes.length)
  }

  const schedule = () => {
    const current = documentStore.get().doc
    if (current !== doc) {
      // A board just opened shows its file's real size until it is changed.
      doc = current
      measured = currentRevision()
      return
    }
    if (!current || currentRevision() === measured) return
    clearTimeout(timer)
    timer = window.setTimeout(() => void measure(), QUIET)
  }
  documentStore.subscribe(schedule)
  editor.subscribe(schedule)
}
