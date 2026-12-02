import { estimateBoardFileSize } from '../format/codec'
import { HEADER_SIZE, TAG_SIZE } from '../format/crypt'
import { currentRevision, documentStore, setSize, type OpenDocument } from '../model/document'
import { editor } from '../model/editor'

// The size shown beside the title is the file's size. After edits it is worked
// out again — what saving now would write — once things have been quiet a moment.

const QUIET = 2500

export function installSizeEstimate(): void {
  let timer = 0
  let doc: OpenDocument | null = null
  let measured = -1

  const measure = () => {
    const current = documentStore.get().doc
    const at = currentRevision()
    if (!current || current !== doc || at === measured) return
    measured = at
    setSize(current, estimateBoardFileSize(current.board, current.files) + (current.seal ? HEADER_SIZE + TAG_SIZE : 0))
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
    timer = window.setTimeout(measure, QUIET)
  }
  documentStore.subscribe(schedule)
  editor.subscribe(schedule)
}
