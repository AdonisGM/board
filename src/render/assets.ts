import { documentStore, type OpenDocument } from '../model/document'

// Assets inside a zip become blob URLs, created on first use and revoked when another board opens.
const urls = new Map<string, string>()
let owner: OpenDocument | null = null

documentStore.subscribe(() => {
  const { doc } = documentStore.get()
  if (doc === owner) return
  for (const url of urls.values()) if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  urls.clear()
  owner = doc
})

export function assetUrl(id: string): string | null {
  const { doc } = documentStore.get()
  const asset = doc?.board.assets[id]
  if (!doc || !asset) return null
  const cached = urls.get(id)
  if (cached) return cached
  let url: string | null = null
  if (asset.data !== undefined) url = `data:${asset.mime};base64,${asset.data}`
  else if (asset.path !== undefined && doc.files[asset.path]) {
    url = URL.createObjectURL(new Blob([doc.files[asset.path] as BlobPart], { type: asset.mime }))
  }
  if (url) urls.set(id, url)
  return url
}
