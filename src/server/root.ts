import {existsSync} from 'node:fs'
import path from 'node:path'

/** Nearest folder at or above `from` that holds .git (falls back to `from`). */
export function findRepoRoot(from = process.cwd()) {
  let dir = path.resolve(/*turbopackIgnore: true*/ from)
  for (;;) {
    if (existsSync(path.join(/*turbopackIgnore: true*/ dir, '.git'))) return dir
    const up = path.dirname(dir)
    if (up === dir) return path.resolve(/*turbopackIgnore: true*/ from)
    dir = up
  }
}
