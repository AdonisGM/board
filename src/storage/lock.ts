import { canEncrypt, decrypt, decryptWith, LockedError, newSeal, readHeader, sameSeal, type Seal } from '../format/crypt'
import { askPassword } from '../edit/dialogs'
import { documentStore, setSeal } from '../model/document'
import { registerCommand } from '../ui/commands'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'
import { save } from './save'

// Locking a board with a password (File › Password…) and opening one that is
// locked. The password is never kept: the open board holds the key drawn from it.

export type Unlocked = { plain: Uint8Array; seal: Seal }

const MIN_LENGTH = 8

// Why an encrypted file cannot be opened here whatever the password, or null.
export function lockProblem(bytes: Uint8Array): string | null {
  if (!canEncrypt()) return t.lock.insecure
  try {
    readHeader(bytes)
    return null
  } catch (e) {
    return e instanceof LockedError && e.reason === 'newer' ? t.lock.newer : t.lock.damaged
  }
}

// The open board's key opens a file saved with it without asking: the same file read again from disk, say.
export async function unlockWithOpenKey(bytes: Uint8Array): Promise<Unlocked | null> {
  const seal = documentStore.get().doc?.seal
  if (!sameSeal(bytes, seal)) return null
  try {
    return { plain: await decryptWith(bytes, seal.key), seal }
  } catch {
    return null
  }
}

// Asks for the password until it opens the file, or the dialog is closed.
export async function askToUnlock(
  bytes: Uint8Array,
  words: { title: string; note: string },
  other?: { label: string; run: () => void },
): Promise<Unlocked | null> {
  let unlocked: Unlocked | null = null
  const password = await askPassword({
    ...words,
    submit: t.lock.unlock,
    other,
    async check(password) {
      try {
        unlocked = await decrypt(bytes, password)
        return null
      } catch (e) {
        return e instanceof LockedError && e.reason !== 'wrong-password' ? lockProblem(bytes) : t.lock.wrong
      }
    },
  })
  return password === null ? null : unlocked
}

const offerSave = (message: string) => toast(message, { label: t.save.save, run: () => void save() })

// Sets a password on the open board, or changes or removes the one it has. Resolves to whether it has one now.
export async function editPassword(): Promise<boolean> {
  const doc = documentStore.get().doc
  if (!doc || doc.readOnly) return !!doc?.seal
  if (!canEncrypt()) {
    toast(t.lock.insecure)
    return false
  }
  const had = !!doc.seal
  let seal: Seal | undefined
  let remove = false
  const password = await askPassword({
    title: had ? t.lock.changeTitle : t.lock.setTitle,
    note: had ? t.lock.changeNote : t.lock.setNote,
    submit: had ? t.lock.change : t.lock.set,
    repeat: { minLength: MIN_LENGTH },
    other: had ? { label: t.lock.remove, run: () => (remove = true) } : undefined,
    async check(password) {
      seal = await newSeal(password)
      return null
    },
  })
  // The board may have been closed or replaced while the dialog was open.
  if (documentStore.get().doc !== doc) return false
  if (remove) {
    setSeal(doc, undefined)
    offerSave(t.lock.removed)
  } else if (password !== null && seal) {
    setSeal(doc, seal)
    offerSave(had ? t.lock.changed : t.lock.setDone)
  }
  return !!doc.seal
}

export function registerPasswordCommand(): void {
  registerCommand('password', () => void editPassword())
}
