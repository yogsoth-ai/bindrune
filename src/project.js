// Copyright (c) 2026 Bindrune contributors. See LICENSE.
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, renameSync,
  symlinkSync, unlinkSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { library as root, localPackages } from './library.js'
import { contentReader } from './content.js'
import { snapshots } from './snapshots.js'

export const targets = [
  'claude', 'codex', 'gemini', 'agents', 'opencode', 'pi', 'dsh', 'github',
  'cursor', 'windsurf', 'kiro', 'trae', 'codebuddy', 'continue', 'lingma',
]

function detectTargets() {
  return targets.filter(agent =>
    lstatSync(resolve('.' + agent), { throwIfNoEntry: false })?.isDirectory())
}

export const projectCommands = ['agents', 'enable', 'disable', 'status', 'sync']

export function runProjectCommand(command, args) {
  if (command === 'agents') {
    if (args.length) throw Error('Usage: bindrune agents')
    const rows = detectTargets().map(agent => `${agent}  .${agent}/`)
    return console.log(rows.length ? ['AGENT  DIRECTORY', ...rows].join('\n') : 'No agent directories found.')
  }

  const split = args.indexOf('--agents')
  const selection = split < 0 ? args : args.slice(0, split)
  const agents = split < 0 ? detectTargets() : [...new Set(args.slice(split + 1))]
  if (split >= 0 && !agents.length) throw Error('--agents requires at least one agent name.')
  for (const agent of agents) {
    if (!targets.includes(agent)) throw Error(`Unknown agent: ${agent}. Supported agents: ${targets.join(', ')}`)
  }

  if (command === 'status') {
    if (selection.length) throw Error('Usage: bindrune status [--agents agent ...]')
    return status(agents)
  }
  if (command === 'sync') {
    const adopt = selection.length === 1 && selection[0] === '--adopt-copies'
    if (selection.length && !adopt) throw Error('Usage: bindrune sync [--adopt-copies] [--agents agent ...]')
    if (!agents.length) return console.log('No agent directories found. Nothing to sync.')
    return sync(agents, adopt)
  }
  if (selection.includes('--all')) {
    if (command !== 'disable' || selection.length !== 1) {
      throw Error('Usage: bindrune disable --all [--agents agent ...]')
    }
    if (!agents.length) return console.log('No agent directories found. Nothing to disable.')
    return disableAll(agents)
  }
  if (!selection.length) throw Error(`Usage: bindrune ${command} pkg [pkg ...] [--agents agent ...]`)
  if (!agents.length) throw Error('No agent directories found here. Specify --agents to select targets.')
  const packages = catalog()
  const skills = [...new Set(selection)].flatMap(name => {
    if (!packages.has(name)) throw Error(`Unknown local package: ${name}. Run bindrune list to see installed packages.`)
    return packages.get(name)
  })
  change(command, agents, skills)
}

function catalog() {
  const packages = new Map()
  for (const [pkg, names] of localPackages()) {
    packages.set(pkg, names.map(skill => ({ skill, source: join(root, pkg, skill) })))
  }
  return packages
}

// Validate both parents before modifying any agent in a batch.
function destination(agent) {
  const parent = resolve('.' + agent)
  const path = join(parent, 'skills')
  for (const dir of [parent, path]) {
    const entry = lstatSync(dir, { throwIfNoEntry: false })
    if (entry && !entry.isDirectory()) throw Error(`Expected a real directory: ${dir}`)
  }
  return path
}

function linkTarget(link) {
  return resolve(dirname(link), readlinkSync(link))
}

function libraryTarget(source, name) {
  return relative(root, dirname(dirname(source))) === '' && basename(source) === name
}

function createLink(source, link) {
  symlinkSync(source, link, process.platform === 'win32' ? 'junction' : 'dir')
}

function inspect(link, source) {
  const entry = lstatSync(link, { throwIfNoEntry: false })
  if (!entry) return 'missing'
  return entry.isSymbolicLink() && relative(source, linkTarget(link)) === '' ? 'linked' : 'occupied'
}

function status(agents) {
  const library = catalog()
  const rows = []
  for (const agent of agents) {
    const path = destination(agent)
    if (!lstatSync(path, { throwIfNoEntry: false })) continue
    const entries = new Set(readdirSync(path))
    for (const [name, skills] of library) {
      const count = skills.filter(({ skill, source }) =>
        entries.has(skill) && inspect(join(path, skill), source) === 'linked').length
      if (count) rows.push(`${agent}  ${name}  ${count}/${skills.length}`)
    }
  }
  console.log(rows.length ? ['AGENT  PACKAGE  LINKED', ...rows].join('\n') : 'No packages enabled.')
}

// Read project links directly so removed packages can still be disabled.
function disableAll(agents) {
  for (const path of agents.map(destination)) {
    let removed = 0
    if (lstatSync(path, { throwIfNoEntry: false })) {
      for (const name of readdirSync(path)) {
        const link = join(path, name)
        if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) continue
        const source = linkTarget(link)
        // Only <library>/<package>/<skill> linked under its own name.
        if (!libraryTarget(source, name)) continue
        unlinkSync(link)
        removed++
      }
    }
    console.log(`${relative(process.cwd(), path)}: ${removed} link(s) removed`)
  }
}

function change(command, agents, skills) {
  const enable = command === 'enable'
  const digest = contentReader()
  for (const path of agents.map(destination)) {
    if (enable) mkdirSync(path, { recursive: true })
    const history = enable && snapshots(path)
    let changed = 0
    for (const { skill, source } of skills) {
      const link = join(path, skill)
      const state = inspect(link, source)
      if (state === 'occupied') {
        console.warn(`Skipping existing entry: ${link}`)
        continue
      }
      if (enable && state === 'missing') {
        history.record(source, digest(source))
        createLink(source, link)
        changed++
      } else if (!enable && state === 'linked') {
        unlinkSync(link)
        changed++
      }
    }
    if (enable) history.save()
    console.log(`${relative(process.cwd(), path)}: ${changed} link(s) ${enable ? 'created' : 'removed'}`)
  }
}

function adoptCopy(path, source) {
  // Keep the original on the same filesystem, outside the client's skill scan.
  const backup = join(mkdtempSync(join(dirname(dirname(path)), '.bindrune-backup-')), basename(path))
  renameSync(path, backup)
  try {
    createLink(source, path)
  } catch (error) {
    renameSync(backup, path)
    throw error
  }
  console.log(`Backup: ${backup}`)
}

function repairLink(path, source) {
  const previous = readlinkSync(path)
  unlinkSync(path)
  try {
    createLink(source, path)
  } catch (error) {
    createLink(previous, path)
    throw error
  }
}

function sync(agents, adopt) {
  const digest = contentReader()
  const paths = agents.map(destination)
  const library = catalog()
  if (!library.size) throw Error(`No packages found in ${root}`)
  const sources = new Map()
  for (const skills of library.values()) {
    for (const { skill, source } of skills) {
      if (!sources.has(skill)) sources.set(skill, [])
      sources.get(skill).push(source)
    }
  }

  for (const path of paths) {
    if (!lstatSync(path, { throwIfNoEntry: false })) continue
    let current = 0
    let updated = 0
    let baseline = 0
    const history = snapshots(path)
    let repaired = 0
    let adopted = 0
    let skipped = 0
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const name = entry.name
      const link = join(path, name)
      const matches = sources.get(name) ?? []
      if (entry.isSymbolicLink()) {
        const target = linkTarget(link)
        if (!libraryTarget(target, name)) continue
        const source = matches.find(source => relative(source, target) === '')
        if (source) {
          const hash = digest(source)
          const previous = history.record(source, hash)
          if (previous === undefined) baseline++
          else if (previous === hash) current++
          else {
            updated++
            console.log(`Updated: ${relative(process.cwd(), link)}`)
          }
          continue
        }
      } else if (!entry.isDirectory() || !matches.length ||
                 !lstatSync(join(link, 'SKILL.md'), { throwIfNoEntry: false })?.isFile()) {
        continue
      }

      if (matches.length !== 1) {
        console.warn(`Skipping ${link}: ${matches.length ? 'ambiguous' : 'missing'} library skill`)
        skipped++
      } else if (entry.isSymbolicLink()) {
        history.record(matches[0], digest(matches[0]))
        repairLink(link, matches[0])
        repaired++
      } else if (adopt) {
        history.record(matches[0], digest(matches[0]))
        adoptCopy(link, matches[0])
        adopted++
      } else {
        const comparison = digest(link) === digest(matches[0]) ? 'matches library' : 'differs from library'
        console.warn(`Skipping local directory ${link} (${comparison}). Use --adopt-copies to back it up and link it.`)
        skipped++
      }
    }
    history.save()
    console.log(`${relative(process.cwd(), path)}: ${current} current, ${updated} updated, ${baseline} baselined, ${repaired} repaired, ${adopted} adopted, ${skipped} skipped`)
  }
}
