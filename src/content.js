// Copyright (c) 2026 Bindrune contributors. See LICENSE.
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync, readdirSync, readlinkSync, readSync } from 'node:fs'
import { join } from 'node:path'

const buffer = Buffer.allocUnsafe(64 * 1024)

function fileHash(path, hash) {
  const fd = openSync(path, 'r')
  try {
    let size
    while ((size = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, size))
    }
  } finally {
    closeSync(fd)
  }
  return hash.digest()
}

// Compute the same tree ID as Git without creating an index in the user's library.
export function gitTreeHash(directory, upstreamId) {
  const algorithm = upstreamId.length === 64 ? 'sha256' : 'sha1'
  const object = (kind, size) => createHash(algorithm).update(`${kind} ${size}\0`)

  function tree(path) {
    const entries = readdirSync(path, { withFileTypes: true })
      .filter(entry => entry.name !== '.git')
      .map(entry => ({
        name: entry.name,
        // Git sorts directory names as if followed by a slash.
        key: Buffer.from(entry.name + (entry.isDirectory() ? '/' : '')),
      }))
      .sort((a, b) => a.key.compare(b.key))
    const parts = []
    for (const { name } of entries) {
      const child = join(path, name)
      const info = lstatSync(child)
      let mode, id
      if (info.isDirectory()) {
        mode = '40000'
        id = tree(child)
      } else if (info.isSymbolicLink()) {
        mode = '120000'
        const target = readlinkSync(child, { encoding: 'buffer' })
        id = object('blob', target.length).update(target).digest()
      } else if (info.isFile()) {
        mode = info.mode & 0o100 ? '100755' : '100644'
        id = fileHash(child, object('blob', info.size))
      } else throw Error(`Unsupported skill entry: ${child}`)
      parts.push(Buffer.from(`${mode} ${name}\0`), id)
    }
    const bytes = Buffer.concat(parts)
    return object('tree', bytes.length).update(bytes).digest()
  }
  return tree(directory).toString('hex')
}

// Reuse each library digest across agents for the duration of one command.
export function contentReader() {
  const cache = new Map()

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
      else if (entry.isFile()) record = ['file', entry.name, fileHash(child, createHash('sha256')).toString('hex')]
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
