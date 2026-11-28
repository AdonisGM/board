import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { SKILL_COPIES, SKILL_DIR } from './skill.ts'

const root = new URL('..', import.meta.url).pathname
for (const [target, source] of Object.entries(SKILL_COPIES)) {
  copyFileSync(join(root, source), join(root, SKILL_DIR, target))
  console.log(`${source} → ${SKILL_DIR}/${target}`)
}
