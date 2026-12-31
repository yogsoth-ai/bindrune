#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { download, withRepository } from '../src/github.js'
import { githubSource } from '../src/source.js'
import { deletePackages, install, installedSources, installedUrl, localPackages } from '../src/library.js'
import { projectCommands, runProjectCommand, targets } from '../src/project.js'
import { update } from '../src/update.js'

const usage = `Usage
  bindrune install org/pkg [--to package] [--skills name ...]
  bindrune install https://github.com/org/pkg/tree/branch/folder [--to package] [--skills name ...]
  bindrune update          Check complete skill directories and download changes from GitHub
  bindrune delete pkg [pkg ...]    Delete entire local packages by their names from bindrune list
  bindrune list org/pkg    List skills on GitHub, also accepts a repository or folder URL
  bindrune list pkg        List installed skills in one local package
  bindrune list            Count local packages and their skills

Current project
  bindrune agents
  bindrune enable pkg [pkg ...] [--agents agent ...]
  bindrune disable pkg [pkg ...] [--agents agent ...]
  bindrune disable --all [--agents agent ...]
  bindrune status [--agents agent ...]
  bindrune sync [--adopt-copies] [--agents agent ...]

Omit --agents to detect existing agent directories in the current directory.
Supported agents include ${targets.join(', ')}.
Enable links skills into the project. Disable removes matching links only.
Sync checks local changes. --adopt-copies backs up matching copies and links them.

By default, install copies all skills into skills/pkg/ next to the CLI.
--to sets one local package name without spaces. --skills accepts one or more names.
Install from different repositories with the same --to to combine their skills.
Already installed skills are skipped, preserving local edits.

  bindrune install anthropics/skills --to anthropics-skills --skills pdf docx xlsx
  bindrune install https://github.com/cursor/plugins/tree/main/pstack
  bindrune enable anthropics-skills --agents codex claude`

function validPackageName(name) {
  return Boolean(name) && /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(name)
}

function installOptions(args) {
  const skills = []
  let name
  let list = false
  let all = false
  while (args.length) {
    const flag = args.shift()
    if (flag === '--name') throw Error('The --name option was renamed to --to.')
    if (flag === '--to') {
      if (name !== undefined) throw Error('Specify --to only once.')
      name = args.shift()?.replace(/\/$/, '')
      if (!validPackageName(name)) {
        throw Error('--to requires one local package name without spaces, e.g. --to anthropics-skills')
      }
    } else if (['--skills', '--skill', '-s'].includes(flag)) {
      if (!args[0] || args[0].startsWith('-')) throw Error('--skills requires at least one skill name.')
      while (args.length && !args[0].startsWith('-')) skills.push(args.shift())
    } else if (flag === '--list' || flag === '-l') {
      list = true
    } else if (flag === '--all') {
      all = true
    } else if (['--yes', '-y', '--copy'].includes(flag)) {
      // Like skills add with --copy -y, bindrune always copies without prompting.
      continue
    } else {
      throw Error(`Unexpected argument "${flag}".\n${usage}`)
    }
  }
  if (all && skills.length) throw Error('Choose either --all or --skills.')
  return { name, list, skills: skills.includes('*') ? [] : [...new Set(skills)] }
}

function showSkills(label, names) {
  console.log(label, '—', names.length, names.length === 1 ? 'skill' : 'skills')
  for (const name of names) console.log(name)
}

function listRemote(source) {
  return withRepository(source, ({ skills }) => showSkills(source.label, [...skills.keys()].sort()))
}

function showExisting(pkg, names, installed, source) {
  console.log(`Installing to skills/${pkg}/ — ${names.length} ${names.length === 1 ? 'skill' : 'skills'}:`)
  const pending = []
  for (const name of names) {
    const url = installedUrl(installed, source, name)
    if (url) {
      console.log(`- ${name} from ${url} — already installed.`)
    } else {
      pending.push(name)
    }
  }
  return pending
}

async function installFromGitHub(source, pkg, selection) {
  if (!validPackageName(pkg)) throw Error('Use --to to choose a local package name without spaces.')
  const installed = installedSources(pkg)
  const checkRemote = !selection.length || selection.some(name => !installed.has(name))
  if (checkRemote) console.error(`Checking ${source.label} on GitHub...`)
  const pending = selection.length ? showExisting(pkg, selection, installed, source) : null
  if (checkRemote) {
    await withRepository(source, async remote => {
      const names = pending ?? showExisting(pkg, [...remote.skills.keys()], installed, source)
      if (!names.length) return
      const files = await download(remote, names, (skill, url) => {
        console.log(`- ${skill} from ${url} — download complete.`)
      })
      install(remote, files, pkg)
    })
  }
  console.log('Download and installation complete.')
}

function main(argv) {
  const [command, target, ...args] = argv
  if (!command || argv.includes('--help') || argv.includes('-h')) {
    return console.log(usage)
  }
  if (command === '--version' || command === '-v') {
    return console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
  }
  if (projectCommands.includes(command)) return runProjectCommand(command, argv.slice(1))
  if (command === 'add') throw Error('This command was renamed. Use bindrune install instead.')
  if (command === 'update') {
    if (argv.length !== 1) throw Error('Usage: bindrune update')
    return update()
  }
  if (command === 'install') {
    if (!target) throw Error(usage)
    const { name, list, skills } = installOptions(args)
    const source = githubSource(target)
    if (list) return listRemote(source)
    return installFromGitHub(source, name ?? source.defaultName, skills)
  }
  if (command === 'delete') {
    const names = [...new Set([target, ...args])]
    if (!names.every(validPackageName)) {
      throw Error('Usage: bindrune delete pkg [pkg ...]. Use whole package names from bindrune list.')
    }
    for (const [pkg, count] of deletePackages(names)) {
      console.log(`Deleted skills/${pkg}/ — ${count} ${count === 1 ? 'skill' : 'skills'}.`)
    }
    return
  }
  if (command !== 'list' || args.length) throw Error(usage)
  if (target?.includes('/')) {
    return listRemote(githubSource(target))
  }
  const packages = localPackages()
  if (target) {
    if (!packages.has(target)) throw Error(`Unknown local package: ${target}`)
    return showSkills(target, packages.get(target))
  }
  console.log(packages.size, packages.size === 1 ? 'package' : 'packages')
  for (const [name, skills] of packages) console.log(name, skills.length)
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  console.error('bindrune:', error.message)
  process.exitCode = 1
}
