// Copyright (c) 2026 Bindrune contributors. See LICENSE.
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Keep per-agent history out of project checkouts and shared skill directories.
export function snapshots(path) {
  const dir = join(homedir(), '.bindrune', 'sync-v1')
  const key = createHash('sha256').update(realpathSync(path)).digest('hex')
  const file = join(dir, key + '.json')
  let previous = new Map()
  try {
    previous = new Map(JSON.parse(readFileSync(file, 'utf8')))
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) {
      console.warn(`Ignoring invalid sync history: ${file}`)
    } else if (error.code !== 'ENOENT') throw error
  }
  const next = new Map(previous)
  return {
    record(source, digest) {
      const id = createHash('sha256').update(source).digest('hex')
      next.set(id, digest)
      return previous.get(id)
    },
    save() {
      const data = JSON.stringify([...next])
      if (data === JSON.stringify([...previous])) return
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const temp = join(dir, randomUUID() + '.tmp')
      writeFileSync(temp, data, { flag: 'wx', mode: 0o600 })
      try {
        renameSync(temp, file)
      } catch (error) {
        unlinkSync(temp)
        throw error
      }
    },
  }
}
