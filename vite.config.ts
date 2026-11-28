import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { SKILL_NAME, skillZip } from './tools/skill.ts'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
const root = new URL('.', import.meta.url).pathname

function commit(): string {
  try {
    const hash = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    const dirty = execSync('git status --porcelain', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    return dirty ? `${hash}-dirty` : hash
  } catch {
    return 'unknown'
  }
}

// The Claude skill ships with the app as a zip, built from skill/ so it never goes stale.
function claudeSkill(): Plugin {
  const fileName = `${SKILL_NAME}.zip`
  return {
    name: 'board-claude-skill',
    configureServer(server) {
      server.middlewares.use(`/${fileName}`, (_req, res) => {
        res.setHeader('Content-Type', 'application/zip')
        res.end(Buffer.from(skillZip(root)))
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: skillZip(root) })
    },
  }
}

export default defineConfig({
  // Relative base so the build works from any subdirectory.
  base: './',
  plugins: [claudeSkill()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit()),
    __APP_BUILT_AT__: JSON.stringify(new Date().toISOString()),
    __SKILL_FILE__: JSON.stringify(`${SKILL_NAME}.zip`),
  },
})
