export const APP = {
  name: 'Board',
  version: __APP_VERSION__,
  commit: __APP_COMMIT__,
  builtAt: __APP_BUILT_AT__,
  mode: import.meta.env.MODE,
}

// A proper name, not UI text, so it stays out of the locale tables.
export const AUTHOR = {
  name: 'Nguyễn Mạnh Tùng',
  links: [
    { kind: 'website', label: 'nmtung.dev', url: 'https://www.nmtung.dev' },
    { kind: 'blog', label: 'blog.nmtung.dev', url: 'https://blog.nmtung.dev' },
    { kind: 'github', label: 'github.com/AdonisGM', url: 'https://github.com/AdonisGM' },
    { kind: 'github', label: 'github.com/FPT-NMTung', url: 'https://github.com/FPT-NMTung' },
    { kind: 'linkedin', label: 'linkedin.com/in/nmtungofficial', url: 'https://www.linkedin.com/in/nmtungofficial/' },
  ],
} as const

export type AuthorLinkKind = (typeof AUTHOR.links)[number]['kind']
