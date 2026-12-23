import { createHash } from 'node:crypto'
import { closeSync, openSync, readdirSync, readlinkSync, readSync } from 'node:fs'
import { join } from 'node:path'

// Reuse each library digest across agents for the duration of one command.
export function contentReader() {
  const cache = new Map()
  const buffer = Buffer.allocUnsafe(64 * 1024)

  function fileHash(path) {
    const file = createHash('sha256')
    const fd = openSync(path, 'r')
    try {
      let size
      while ((size = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
        file.update(buffer.subarray(0, size))
      }
    } finally {
      closeSync(fd)
    }
    return file.digest('hex')
  }

  function treeHash(path) {
    const tree = createHash('sha256')
    const entries = readdirSync(path, { withFileTypes: true })
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const entry of entries) {
      if (entry.name === '.git') continue
      const child = join(path, entry.name)
      // Record nested link targets without walking outside the skill or following cycles.
      let record
      if (entry.isSymbolicLink()) record = ['link', entry.name, readlinkSync(child)]
      else if (entry.isDirectory()) record = ['dir', entry.name, treeHash(child)]
      else if (entry.isFile()) record = ['file', entry.name, fileHash(child)]
      else throw Error(`Unsupported skill entry: ${child}`)
      tree.update(JSON.stringify(record))
    }
    return tree.digest('hex')
  }

  return path => {
    if (!cache.has(path)) cache.set(path, treeHash(path))
    return cache.get(path)
  }
}
