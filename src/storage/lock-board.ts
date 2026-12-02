import { decrypt } from '../format/crypt'
import { askPassword } from '../edit/dialogs'
import { closeDocument, documentStore } from '../model/document'
import { t } from '../ui/i18n'
import { contentsOf, dropDraft, keepDraft, openDraft, shelveDraft, writeLockedDraft, type Draft } from './drafts'
import { editPassword, lockProblem, type Unlocked } from './lock'

// Locking an open board for a while (File › Lock Board, or the lock beside its
// title): the board is written to this tab's draft, encrypted with its
// password, then closed, so nothing of it is left on the page. A lock screen
// covers the app until the password brings it back as it was, unsaved changes,
// page and view included. Undo starts afresh. A reload meanwhile asks for the
// password as for any locked draft.

// `clear` lets go of what refers to the board (the selection, a tool in use) before it closes.
export async function lockBoard(clear: () => void): Promise<void> {
  const doc = documentStore.get().doc
  if (!doc) return
  // A board without a password gets one first.
  if (!doc.seal && !(await editPassword())) return
  if (documentStore.get().doc !== doc || !doc.seal) return
  // Text still being typed goes into the board first.
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  const draft = await writeLockedDraft().catch(() => null)
  if (!draft || documentStore.get().doc !== doc) return
  keepDraft(true)
  clear()
  closeDocument()
  await lockScreen(draft)
}

async function lockScreen(draft: Draft): Promise<void> {
  let unlocked: Unlocked | null = null
  let closing = false
  await askPassword({
    title: t.lock.lockedTitle(draft.name),
    note: t.lock.lockedNote,
    submit: t.lock.unlockBoard,
    fixed: true,
    other: { label: t.lock.closeLocked, run: () => (closing = true) },
    async check(password) {
      try {
        unlocked = await decrypt(draft.locked!, password)
        return null
      } catch {
        return lockProblem(draft.locked!) ?? t.lock.wrong
      }
    },
  })
  keepDraft(false)
  if (closing) {
    // A saved board loses nothing; unsaved changes wait, encrypted, for the next time Board starts.
    await (draft.saved ? dropDraft() : shelveDraft(draft))
    return
  }
  const contents = unlocked && (await contentsOf(unlocked))
  // Something else may have been opened meanwhile (a file handed to the app, say); the draft then waits.
  if (!contents || documentStore.get().doc) {
    await shelveDraft(draft)
    return
  }
  openDraft(draft, contents, false)
}
