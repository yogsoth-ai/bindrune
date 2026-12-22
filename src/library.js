import { lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync,
  statSync, symlinkSync, unlinkSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

export const targets = [
  'claude', 'codex', 'gemini', 'agents', 'opencode', 'pi', 'dsh', 'github',
  'cursor', 'windsurf', 'kiro', 'trae', 'codebuddy', 'continue', 'lingma',
]

export function detectTargets() {
  return targets.filter(agent =>
    lstatSync(resolve('.' + agent), { throwIfNoEntry: false })?.isDirectory())
}

function folders(path) {
  return readdirSync(path, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
    .map(entry => entry.name)
    .sort()
}

export function catalog(root) {
  const library = new Map()
  if (!statSync(root, { throwIfNoEntry: false })) {
    if (process.env.BINDRUNE_SKILLS) throw Error(`Missing library: ${root}`)
    return library
  }
  const base = realpathSync(root)
  for (const name of folders(base)) {
    const folder = join(base, name)
    const skills = folders(folder)
      .map(skill => ({ skill, source: join(folder, skill) }))
      .filter(({ source }) => statSync(join(source, 'SKILL.md'), { throwIfNoEntry: false })?.isFile())
    if (skills.length) library.set(name, skills)
  }
  return library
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

function inspect(link, source) {
  const entry = lstatSync(link, { throwIfNoEntry: false })
  if (!entry) return 'missing'
  return entry.isSymbolicLink() && relative(source, linkTarget(link)) === '' ? 'linked' : 'occupied'
}

export function status(library) {
  const rows = []
  for (const agent of detectTargets()) {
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
export function disableAll(root, agents) {
  const base = statSync(root, { throwIfNoEntry: false }) ? realpathSync(root) : resolve(root)
  for (const path of agents.map(destination)) {
    let removed = 0
    if (lstatSync(path, { throwIfNoEntry: false })) {
      for (const name of readdirSync(path)) {
        const link = join(path, name)
        if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) continue
        const source = linkTarget(link)
        // Only <library>/<package>/<skill> linked under its own name.
        if (relative(base, dirname(dirname(source))) !== '' ||
            basename(source) !== name) continue
        unlinkSync(link)
        removed++
      }
    }
    console.log(`${relative(process.cwd(), path)}: ${removed} link(s) removed`)
  }
}

export function change(command, agents, skills) {
  const enable = command === 'enable'
  for (const path of agents.map(destination)) {
    if (enable) mkdirSync(path, { recursive: true })
    let changed = 0
    for (const { skill, source } of skills) {
      const link = join(path, skill)
      const state = inspect(link, source)
      if (state === 'occupied') {
        console.warn(`Skipping existing entry: ${link}`)
        continue
      }
      if (enable && state === 'missing') {
        symlinkSync(source, link, process.platform === 'win32' ? 'junction' : 'dir')
        changed++
      } else if (!enable && state === 'linked') {
        unlinkSync(link)
        changed++
      }
    }
    console.log(`${relative(process.cwd(), path)}: ${changed} link(s) ${enable ? 'created' : 'removed'}`)
  }
}
