// Saving an exported file: the system save dialog where there is one, a download elsewhere.
// The dialog is asked for first, while the click that started the export still counts.

type SaveWindow = Window & { showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle> }

export type ExportTarget = { write(blob: Blob): Promise<void>; name: string } | null

export async function chooseTarget(name: string, description: string, mime: string, ext: string): Promise<ExportTarget | 'cancel'> {
  const picker = (window as SaveWindow).showSaveFilePicker
  if (!picker) {
    return {
      name,
      async write(blob) {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 30_000)
      },
    }
  }
  try {
    const handle = await picker({ suggestedName: name, types: [{ description, accept: { [mime]: [ext] } }] })
    return {
      name: handle.name,
      async write(blob) {
        const out = await handle.createWritable()
        await out.write(blob)
        await out.close()
      },
    }
  } catch (e) {
    return (e as DOMException).name === 'AbortError' ? 'cancel' : null
  }
}
