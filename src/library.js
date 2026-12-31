import { randomUUID } from 'node:crypto'
import { cpSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync,
  writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gitTreeHash } from './content.js'
import { githubSource, recordedSkill } from './source.js'

const root = fileURLToPath(new URL('../', import.meta.url))
export const library = join(root, 'skills')
const manifest = join(root, 'SKILLS.json')
const stat = path => lstatSync(path, { throwIfNoEntry: false })

function directories(path) {
  if (!stat(path)?.isDirectory()) return []
  return readdirSync(path, { withFileTypes: true })
    .filter(item => item.isDirectory() && !item.name.startsWith('.'))
    .map(item => item.name)
    .sort()
}

function installedSkills(path) {
  return directories(path).filter(name => stat(join(path, name, 'SKILL.md'))?.isFile())
}

export function localPackages() {
  const packages = new Map()
  for (const pkg of directories(library)) {
    const names = installedSkills(join(library, pkg))
    if (names.length) packages.set(pkg, names)
  }
  return packages
}

function sources() {
  if (!stat(manifest)) return {}
  try {
    if (!stat(manifest).isFile()) throw Error('expected a regular file')
    const data = JSON.parse(readFileSync(manifest, 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('expected a package map')
    // Accept the previous { repo, url, skills } format and flatten it on write.
    for (const [pkg, entry] of Object.entries(data)) {
      if (Array.isArray(entry?.skills)) data[pkg] = entry.skills
    }
    return data
  } catch (error) {
    throw Error(`Cannot read SKILLS.json: ${error.message}`)
  }
}

function recordedSkills(urls) {
  const recorded = new Map()
  try {
    if (!Array.isArray(urls)) throw Error()
    for (const url of urls) {
      const skill = recordedSkill(url)
      if (recorded.has(skill.name) && recorded.get(skill.name).url !== url) throw Error()
      recorded.set(skill.name, skill)
    }
  } catch {
    throw Error('Invalid skill URL list in SKILLS.json.')
  }
  return recorded
}

function packageState(pkg) {
  const registry = sources()
  const previous = Object.hasOwn(registry, pkg) ? registry[pkg] : undefined
  const legacy = previous?.repo && previous.skills === undefined && !Array.isArray(previous)
  if (stat(library) && !stat(library).isDirectory()) throw Error('Expected a directory at skills/.')
  const dest = join(library, pkg)
  const existing = stat(dest)
  if (existing && (!previous || !existing.isDirectory())) {
    throw Error(`Cannot replace unmanaged path skills/${pkg}.`)
  }
  const recorded = recordedSkills(legacy ? [] : previous ?? [])
  const local = installedSkills(dest)
  const installed = new Map(local.filter(name => recorded.has(name)).map(name => [name, recorded.get(name)]))
  return { registry, previous, dest, existing, installed, local }
}

export function installedSources(pkg) {
  return packageState(pkg).installed
}

export function installedUrl(installed, source, name) {
  const entry = installed.get(name)
  if (!entry) return
  const sameRoot = !source.tree.length && entry.source.tree.length === 1 &&
    source.repo.toLowerCase() === entry.source.repo.toLowerCase()
  if (!sameRoot && entry.source.key !== source.key) {
    throw Error(`Skill "${name}" is already installed from ${entry.url}. Choose another --to.`)
  }
  return entry.url
}

// Library changes share a lock. Keep moved directories until the manifest commits.
function changeLibrary(change) {
  const stage = join(root, '.bindrune-install')
  const record = join(stage, 'SKILLS.json')
  try {
    mkdirSync(stage)
  } catch (error) {
    if (error.code === 'EEXIST') throw Error(`Library change in progress or interrupted. Check ${stage}.`)
    throw error
  }
  const moves = []
  function move(from, to) {
    renameSync(from, to)
    moves.push([from, to])
  }
  function save(registry) {
    writeFileSync(record, JSON.stringify(registry, null, 2) + '\n')
  }
  let cleanup = true
  try {
    const result = change({ stage, move, save })
    if (stat(record)) renameSync(record, manifest)
    return result
  } catch (error) {
    // Keep the backup if rollback itself fails.
    cleanup = false
    for (const [from, to] of moves.reverse()) renameSync(to, from)
    cleanup = true
    throw error
  } finally {
    if (cleanup) rmSync(stage, { recursive: true, force: true })
  }
}

export function deletePackages(names) {
  return changeLibrary(({ stage, move, save }) => {
    const packages = localPackages()
    const missing = names.filter(name => !packages.has(name))
    if (missing.length) {
      throw Error(`Unknown local package: ${missing.join(', ')}. Check the exact names with bindrune list.`)
    }

    const registry = sources()
    const removed = join(stage, 'removed')
    mkdirSync(removed)
    if (names.some(name => Object.hasOwn(registry, name))) {
      for (const name of names) delete registry[name]
      save(registry)
    }
    for (const name of names) move(join(library, name), join(removed, name))
    return names.map(name => [name, packages.get(name).length])
  })
}

export function install(source, files, pkg) {
  const { skills } = source
  changeLibrary(({ stage, move, save }) => {
    const next = join(stage, 'next')
    const backup = join(stage, 'previous')
    // Another install may have finished during the download. Check again under the lock.
    const { registry, previous, dest, existing, installed, local } = packageState(pkg)
    const additions = [...files.keys()].filter(name => !installedUrl(installed, source, name))
    if (!additions.length) return

    mkdirSync(next)
    const urls = new Map([...installed].map(([name, entry]) => [name, entry.url]))
    // Backfill package records created before SKILLS.json stored per-skill URLs.
    if (previous?.repo && githubSource(previous.url || previous.repo).key === source.key) {
      for (const name of local) if (skills.has(name)) urls.set(name, skills.get(name).url)
    }
    for (const name of additions) {
      cpSync(files.get(name), join(next, name), { recursive: true, verbatimSymlinks: true })
      urls.set(name, skills.get(name).url)
    }
    save({ ...registry, [pkg]: [...urls.keys()].sort().map(name => urls.get(name)) })

    mkdirSync(library, { recursive: true })
    if (!existing) {
      move(next, dest)
    } else {
      mkdirSync(backup)
      for (const name of additions) {
        const target = join(dest, name)
        if (stat(target)) move(target, join(backup, name))
        move(join(next, name), target)
      }
    }
  })
}

export function trackedSkills() {
  const registry = sources()
  const items = []
  for (const [pkg, names] of localPackages()) {
    if (!Object.hasOwn(registry, pkg) || !registry[pkg] || registry[pkg].repo) continue
    const records = recordedSkills(registry[pkg])
    for (const name of names) {
      if (records.has(name)) items.push({ ...records.get(name), pkg, path: join(library, pkg, name) })
    }
  }
  return items
}

// Commit one repository at a time. A failed download or verification leaves all
// its local packages intact, including any edits made while the fetch was running.
export function applyUpdates(changes, files) {
  return changeLibrary(({ stage, save, move }) => {
    const registry = sources()
    const old = join(stage, 'old')
    const next = join(stage, 'next')
    if (files.size) mkdirSync(old, { mode: 0o700 })
    let movedSource = false
    for (const { pkg, name, upstream, replace } of changes) {
      if (!replace) continue
      const prepared = join(next, pkg, name)
      mkdirSync(join(next, pkg), { recursive: true })
      mkdirSync(join(old, pkg), { recursive: true })
      cpSync(files.get(name), prepared, { recursive: true, verbatimSymlinks: true })
      if (gitTreeHash(prepared, upstream.tree) !== upstream.tree) {
        throw Error(`Downloaded content does not match the Git tree for ${pkg}/${name}.`)
      }
    }
    for (const { pkg, name, path, url, before, upstream, replace } of changes) {
      const entry = registry[pkg]
      const index = Array.isArray(entry) ? entry.indexOf(url) : -1
      if (index < 0 || !stat(library)?.isDirectory() ||
          !stat(join(library, pkg))?.isDirectory() || !stat(path)?.isDirectory() ||
          gitTreeHash(path, upstream.tree) !== before) {
        throw Error(`Local skill or source changed during update: ${pkg}/${name}. Run bindrune update again.`)
      }
      if (replace) {
        move(path, join(old, pkg, name))
        move(join(next, pkg, name), path)
      }
      if (url !== upstream.url) {
        entry[index] = upstream.url
        movedSource = true
      }
    }
    if (movedSource) save(registry)
    if (!files.size) return
    const backup = join(root, '.bindrune-backup-' + randomUUID())
    move(old, backup)
    return backup
  })
}
