// Long jobs (exports) run in slices and pause between them, so the page keeps
// painting and answering input, and a progress bar can move.

type Scheduler = { yield?: () => Promise<void> }

export function pause(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: Scheduler }).scheduler
  if (scheduler?.yield) return scheduler.yield()
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => resolve()
    channel.port2.postMessage(0)
  })
}

// Calls `pause` once a slice has run for about a frame's worth of time.
export function slicer(signal?: AbortSignal, budget = 12): () => Promise<void> {
  let start = performance.now()
  return async () => {
    if (performance.now() - start < budget) return
    signal?.throwIfAborted()
    await pause()
    signal?.throwIfAborted()
    start = performance.now()
  }
}

// A job's progress, 0 to 1, mapped into part of a larger job's.
export type Progress = (fraction: number) => void
export const part = (progress: Progress | undefined, from: number, to: number): Progress => (f) => progress?.(from + (to - from) * Math.min(1, Math.max(0, f)))
