#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { catalog, change, detectTargets, disableAll, status, sync, targets } from '../src/library.js'

const usage = `Bindrune — project skill packages

  bindrune list
  bindrune status
  bindrune sync [--adopt-copies] [--agents <agent...>]
  bindrune enable <package...> [--agents <agent...>]
  bindrune disable <package...> [--agents <agent...>]
  bindrune disable --all [--agents <agent...>]

Sync reports changed files by skill and repairs relocated links. The first sync
records a baseline for older links. --adopt-copies backs up matching local
skills and replaces them with links to the library.
Use disable --all to remove all links to this library in the selected agents.
Omit --agents to use existing agent directories in the current project.
Agents: ${targets.join(', ')}. Use agents for the shared .agents directory.
Run inside the target project. BINDRUNE_SKILLS overrides the skill library.`

function main([command, ...args]) {
  if (!command || command === '--help' || command === '-h') return console.log(usage)
  if (command === '--version' || command === '-v') {
    const manifest = new URL('../package.json', import.meta.url)
    return console.log(JSON.parse(readFileSync(manifest, 'utf8')).version)
  }

  const root = process.env.BINDRUNE_SKILLS
    ? resolve(process.env.BINDRUNE_SKILLS)
    : fileURLToPath(new URL('../skills', import.meta.url))
  if (command === 'list' || command === 'status') {
    if (args.length) throw Error(`${command} takes no arguments`)
    const library = catalog(root)
    if (command === 'status') return status(library)
    if (!library.size) return console.log(`No packages found in ${root}`)
    console.log('PACKAGE  SKILLS')
    for (const [name, skills] of library) console.log(name, skills.length)
    return
  }

  if (!['enable', 'disable', 'sync'].includes(command)) throw Error(`Unknown command: ${command}`)
  const split = args.indexOf('--agents')
  const agents = split === -1 ? detectTargets() : [...new Set(args.slice(split + 1))]
  for (const agent of agents) {
    if (!targets.includes(agent)) throw Error(`Unknown agent: ${agent}`)
  }
  const selection = split === -1 ? args : args.slice(0, split)
  if (command === 'sync') {
    const adopt = selection.length === 1 && selection[0] === '--adopt-copies'
    if ((selection.length && !adopt) || (split !== -1 && !agents.length)) {
      throw Error('Usage: bindrune sync [--adopt-copies] [--agents <agent...>]')
    }
    if (!agents.length) return console.log('No agent directories found. Nothing to sync.')
    return sync(root, agents, adopt)
  }
  const all = selection.includes('--all')
  if (all && (command !== 'disable' || selection.length !== 1)) {
    throw Error('Usage: bindrune disable --all [--agents <agent...>]')
  }
  if (!selection.length || split === args.length - 1) {
    const what = command === 'disable' ? '(<package...> | --all)' : '<package...>'
    throw Error(`Usage: bindrune ${command} ${what} [--agents <agent...>]`)
  }
  const packages = [...new Set(selection)]
  if (!agents.length) {
    if (all) return console.log('No agent directories found. Nothing to disable.')
    throw Error('No agent directories found here. Specify --agents to create one.')
  }
  if (all) return disableAll(root, agents)
  const library = catalog(root)
  for (const name of packages) {
    if (!library.has(name)) throw Error(`Unknown package: ${name} (library: ${root})`)
  }
  change(command, agents, packages.flatMap(name => library.get(name)))
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error('bindrune:', error.message)
  process.exitCode = 1
}
