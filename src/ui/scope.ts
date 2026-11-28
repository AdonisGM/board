// What the panels set up while they are built (store subscriptions, listeners on
// the page) is collected here, so the panels can be taken down and built again,
// as they are when the language changes, without leaving any of it behind.

type Cleanup = () => void

let collecting: Cleanup[] | null = null

// Keeps an unsubscribe (or any undo) to run when the panels are taken down.
export function own(cleanup: Cleanup): void {
  collecting?.push(cleanup)
}

// addEventListener that is undone with the panels.
export function listen<E extends Event>(target: EventTarget, type: string, fn: (e: E) => void, options?: boolean | AddEventListenerOptions): void {
  target.addEventListener(type, fn as EventListener, options)
  own(() => target.removeEventListener(type, fn as EventListener, options))
}

// Runs `build`, collecting what it sets up; the result takes all of it down again.
export function scoped(build: () => void): Cleanup {
  const outer = collecting
  const list: Cleanup[] = []
  collecting = list
  try {
    build()
  } finally {
    collecting = outer
  }
  return () => {
    for (const cleanup of list.splice(0)) cleanup()
  }
}
