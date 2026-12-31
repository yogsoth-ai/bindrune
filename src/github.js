import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

async function git(cwd, args, input) {
  const task = execute('git', ['--literal-pathspecs', ...args], {
    cwd, encoding: 'utf8', timeout: 180_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
  task.child.stdin.end(input)
  try {
    return (await task).stdout
  } catch (error) {
    if (error.code === 'ENOENT') throw Error('Git is required. Install Git and try again.')
    if (error.killed) throw Error('Git timed out.')
    const stderr = error.stderr?.trim() || ''
    if (/authentication failed|could not read username|not found|does not appear to be a git repository|\b40[134]\b/i.test(stderr)) {
      throw Error('Repository not found or access denied. Check the GitHub name and permissions.')
    }
    const detail = stderr.split('\n').find(line => line.startsWith('fatal:'))
    throw Error(detail || stderr || 'Git failed')
  }
}

async function catalog(dir, url, ref, root) {
  // The tree contains paths and modes. Listing it does not fetch the file contents.
  const base = posix.join(root, 'skills')
  const tree = await git(dir, ['ls-tree', '-r', '-t', '-z', 'HEAD', '--', base + '/'])
  const trees = new Map()
  const skills = new Map()
  for (const entry of tree.split('\0')) {
    if (entry.startsWith('040000 tree ')) {
      const tab = entry.indexOf('\t')
      trees.set(entry.slice(tab + 1), entry.slice('040000 tree '.length, tab))
      continue
    }
    if (!entry.startsWith('100') || !entry.endsWith('/SKILL.md')) continue
    const path = posix.dirname(entry.slice(entry.indexOf('\t') + 1))
    if (path === base || path.slice(base.length + 1).split('/').some(part => part.startsWith('.'))) continue
    const name = posix.basename(path)
    if (skills.has(name)) throw Error(`Duplicate skill name "${name}" in ${skills.get(name).path} and ${path}`)
    const location = [...ref.split('/'), ...path.split('/')].map(encodeURIComponent).join('/')
    skills.set(name, { path, url: `${url}/tree/${location}`, tree: trees.get(path) })
  }
  if (!skills.size) throw Error(`No skills found. Expected ${base}/<name>/SKILL.md in the repository.`)
  return skills
}

async function fetchTree(dir, url, parts) {
  await git(dir, ['init', '--quiet'])
  await git(dir, ['config', 'core.autocrlf', 'false'])
  await git(dir, ['remote', 'add', 'origin', url + '.git'])
  let ref = parts[0]
  if (parts.length > 1 && !/^[a-f\d]{40}$/i.test(ref)) {
    // GitHub branch and tag names may themselves contain slashes.
    const refs = await git(dir, ['ls-remote', '--refs', '--heads', '--tags', 'origin'])
    const names = new Set(refs.trim().split('\n').map(line => line.split(/\trefs\/(?:heads|tags)\//)[1]))
    let length = parts.length
    while (length && !names.has(parts.slice(0, length).join('/'))) length--
    if (!length) throw Error(`Unknown branch or tag in tree/${parts.join('/')}.`)
    ref = parts.slice(0, length).join('/')
  }
  await git(dir, ['fetch', '--quiet', '--depth=1', '--filter=blob:none', '--no-tags', '--', 'origin', ref])
  await git(dir, ['update-ref', '--no-deref', 'HEAD', 'FETCH_HEAD^{commit}'])
  return { ref, root: parts.slice(ref.split('/').length).join('/') }
}

export async function withRepository(source, visit) {
  const url = 'https://github.com/' + source.repo
  const dir = mkdtempSync(join(tmpdir(), 'bindrune-git-'))
  try {
    let skills
    try {
      if (source.tree.length) {
        const { ref, root } = await fetchTree(dir, url, source.tree)
        skills = await catalog(dir, url, ref, root)
      } else {
        await git(dir, ['clone', '--quiet', '--no-checkout', '--depth=1', '--no-tags', '-c', 'core.autocrlf=false',
          '--filter=blob:none', '--', url + '.git', '.'])
        const branch = (await git(dir, ['symbolic-ref', '--short', 'HEAD'])).trim()
        skills = await catalog(dir, url, branch, '')
      }
    } catch (error) {
      throw Error(`Cannot read ${source.label}. ${error.message}`)
    }
    return await visit({ ...source, dir, skills })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function fetchSkill(dir, path) {
  // Use one Git transfer for all of this skill's blobs, including supporting files.
  const tree = await git(dir, ['ls-tree', '-r', '--format=%(objecttype) %(objectname)', 'HEAD', '--', path])
  const ids = tree.split('\n').filter(row => row.startsWith('blob ')).map(row => row.slice(5))
  await git(dir, ['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '--quiet', '--no-tags',
    '--no-write-fetch-head', '--no-recurse-submodules', '--no-auto-maintenance',
    '--filter=blob:none', '--stdin', 'origin'], [...new Set(ids)].join('\n') + '\n')
}

export async function download({ dir, skills, label }, names, onComplete) {
  const missing = names.filter(name => !skills.has(name))
  if (missing.length) throw Error(`Unknown skills in ${label}: ${missing.join(', ')}. Run bindrune list ${label}.`)
  const patterns = names.map(name => {
    const { path } = skills.get(name)
    if (/[\r\n]/.test(path)) throw Error('Invalid newline in a skill directory.')
    return '/' + path.replace(/[\\*?\[\]]/g, '\\$&') + '/'
  })
  // Each transfer reports its own completion. Wait for all in-flight Git processes
  // before removing the temporary checkout, including when one request fails.
  const parallel = 4
  for (let i = 0; i < names.length; i += parallel) {
    const results = await Promise.allSettled(names.slice(i, i + parallel).map(async name => {
      const { path, url } = skills.get(name)
      try {
        await fetchSkill(dir, path)
      } catch (error) {
        throw Error(`Could not download ${name} from ${url}. ${error.message}`)
      }
      onComplete(name, url)
    }))
    const failure = results.find(result => result.status === 'rejected')
    if (failure) throw failure.reason
  }
  await git(dir, ['sparse-checkout', 'set', '--no-cone', '--stdin'], patterns.join('\n') + '\n')
  await git(dir, ['checkout', '--quiet', '--detach', 'HEAD'])
  return new Map(names.map(name => [name, join(dir, skills.get(name).path)]))
}
