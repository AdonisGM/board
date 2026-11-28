// Kept apart from validate.ts so the renderer can check links without pulling in the schema.
export const ID_PATTERN = '^[A-Za-z0-9_-]{1,64}$'

const ID = new RegExp(ID_PATTERN)
const SAFE_HREF = [/^https?:\/\//i, /^mailto:/i]

export type HrefKind = 'external' | 'internal' | 'unsafe'

export function hrefKind(href: string): HrefKind {
  if (href.startsWith('#')) return ID.test(href.slice(1)) ? 'internal' : 'unsafe'
  return SAFE_HREF.some((re) => re.test(href)) ? 'external' : 'unsafe'
}
