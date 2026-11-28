import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url))
export const readText = (path: string) => readFileSync(root(path), 'utf8')
export const showcase = () => JSON.parse(readText('examples/showcase.board')) as Record<string, any>
