import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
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

// Offline: a service worker that keeps every file of the build, so the app
// opens without a network once it has been visited. It is written after the
// build, from what is in dist/, and named after a hash of all of it, so each
// release replaces the last one's files.
function offline(): Plugin {
  let outDir = 'dist'
  return {
    name: 'board-offline',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const files: string[] = []
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name)
          if (statSync(path).isDirectory()) walk(path)
          else if (name !== 'sw.js' && name !== '.DS_Store') files.push(relative(outDir, path).split('\\').join('/'))
        }
      }
      walk(outDir)
      files.sort()
      const hash = createHash('sha256')
      for (const file of files) hash.update(file).update(readFileSync(join(outDir, file)))
      const source = readFileSync(join(root, 'src/storage/sw.js'), 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')]))
      writeFileSync(join(outDir, 'sw.js'), source)
    },
  }
}

export default defineConfig({
  // Relative base so the build works from any subdirectory.
  base: './',
  // The browser tests run their own dev server beside yours; it keeps its own cache.
  cacheDir: process.env.BOARD_E2E ? 'node_modules/.vite-e2e' : undefined,
  plugins: [claudeSkill(), offline()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit()),
    __APP_BUILT_AT__: JSON.stringify(new Date().toISOString()),
    __SKILL_FILE__: JSON.stringify(`${SKILL_NAME}.zip`),
  },
})
