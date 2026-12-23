import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../bin/bindrune.js', import.meta.url))
const linkType = process.platform === 'win32' ? 'junction' : 'dir'

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'bindrune-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const library = join(root, 'skill library')
  const project = join(root, 'project')
  mkdirSync(project)
  for (const entry of ['tools/plan', 'tools/build', 'solo/solo']) {
    const skill = join(library, entry)
    mkdirSync(skill, { recursive: true })
    writeFileSync(join(skill, 'SKILL.md'), entry)
  }
  function run(args, expected = 0) {
    const result = spawnSync(process.execPath, [cli, ...args.split(' ')], {
      cwd: project, encoding: 'utf8',
      env: { ...process.env, HOME: root, USERPROFILE: root, BINDRUNE_SKILLS: library },
    })
    assert.equal(result.status, expected, result.stderr + result.stdout)
    return result.stdout + result.stderr
  }
  return { library, project, run }
}

test('list finds complete packages and status starts empty', t => {
  const { run, project } = setup(t)
  assert.match(run('list'), /solo\s+1[\s\S]+tools\s+2/)
  assert.match(run('status'), /No packages/)
  assert.ok(!existsSync(join(project, '.claude')))
})

test('multiple packages and agents, selective disable and repeat runs', t => {
  const { run, project, library } = setup(t)
  const args = 'enable tools solo --agents claude codex'
  run(args)
  run(args)
  const link = join(project, '.claude/skills/plan')
  assert.equal(realpathSync(link), realpathSync(join(library, 'tools/plan')))
  assert.match(run('status'), /claude\s+tools\s+2\/2/)
  run('disable tools --agents claude')
  run('disable tools --agents claude')
  assert.ok(!existsSync(link))
  assert.ok(existsSync(join(project, '.claude/skills/solo/SKILL.md')))
  assert.ok(existsSync(join(project, '.codex/skills/build/SKILL.md')))
  assert.equal(readFileSync(join(library, 'tools/plan/SKILL.md'), 'utf8'), 'tools/plan')
  assert.doesNotMatch(run('status'), /claude\s+tools/)
})

test('keeps unrelated directories and links, reports partial installs', t => {
  const { run, project, library } = setup(t)
  const base = join(project, '.gemini/skills')
  mkdirSync(join(base, 'plan'), { recursive: true })
  symlinkSync(join(library, 'tools/plan'), join(base, 'solo'), linkType)
  assert.match(run('enable tools solo --agents gemini'), /skip/i)
  assert.match(run('status'), /gemini\s+tools\s+1\/2/)
  run('disable tools solo --agents gemini')
  assert.ok(existsSync(join(base, 'plan')))
  assert.ok(existsSync(join(base, 'solo')))
})

test('status follows manual changes, and enable repairs missing links', t => {
  const { run, project } = setup(t)
  run('enable tools --agents gemini')
  const link = join(project, '.gemini/skills/build')
  unlinkSync(link)
  assert.match(run('status'), /gemini\s+tools\s+1\/2/)
  run('enable tools --agents gemini')
  assert.ok(existsSync(join(link, 'SKILL.md')))
})

test('invalid input cannot partially apply a batch', t => {
  const { run, project } = setup(t)
  for (const args of ['enable tools bad --agents claude', 'enable tools --agents claude bogus',
    'enable tools', 'disable --agents claude', 'enable ../tools --agents codex',
    'enable tools --agents constructor', 'enable tools --agents', 'sync tools', 'sync --agents', 'sync --agents unknown']) {
    run(args, 1)
  }
  assert.ok(!existsSync(join(project, '.claude')))
})

test('refuses a linked parent before writing to any agent', t => {
  const { run, project, library } = setup(t)
  symlinkSync(library, join(project, '.codex'), linkType)
  run('enable solo --agents claude codex', 1)
  assert.ok(!existsSync(join(library, 'skills')))
  assert.ok(!existsSync(join(project, '.claude/skills/solo')))
})

test('automatic mode uses existing project directories, including empty ones', t => {
  const { run, project } = setup(t)
  for (const dir of ['.pi', '.opencode', '.dsh', '.agents', '.github', '.unrelated', 'sub/.claude']) {
    mkdirSync(join(project, dir), { recursive: true })
  }
  writeFileSync(join(project, '.cursor'), 'not a directory')
  run('enable tools solo')
  for (const dir of ['.pi', '.opencode', '.dsh', '.agents', '.github']) {
    assert.ok(existsSync(join(project, dir, 'skills/plan/SKILL.md')))
    assert.ok(existsSync(join(project, dir, 'skills/solo/SKILL.md')))
  }
  assert.match(run('status'), /opencode\s+tools\s+2\/2/)
  assert.ok(!existsSync(join(project, '.unrelated/skills')))
  assert.ok(!existsSync(join(project, 'sub/.claude/skills')))
  assert.ok(!existsSync(join(project, '.gemini')))
  run('disable tools')
  assert.doesNotMatch(run('status'), /tools/)
  assert.ok(existsSync(join(project, '.pi/skills/solo/SKILL.md')))
})

test('explicit targets override detection and still allow new agent directories', t => {
  const { run, project } = setup(t)
  mkdirSync(join(project, '.codex'))
  mkdirSync(join(project, '.gemini'))
  run('enable solo --agents claude')
  assert.ok(!existsSync(join(project, '.codex/skills')))
  assert.ok(!existsSync(join(project, '.gemini/skills')))
  run('enable solo')
  run('disable solo --agents claude')
  assert.ok(existsSync(join(project, '.codex/skills/solo/SKILL.md')))
  assert.ok(existsSync(join(project, '.gemini/skills/solo/SKILL.md')))
  assert.ok(!existsSync(join(project, '.claude/skills/solo')))
  run('enable tools --agents', 1)
  assert.doesNotMatch(run('status'), /tools/)
})

test('no matches give an actionable error and linked agent roots are skipped', t => {
  const { run, project, library } = setup(t)
  symlinkSync(library, join(project, '.claude'), linkType)
  assert.match(run('enable solo', 1), /--agents/)
  assert.ok(!existsSync(join(library, 'skills')))
  mkdirSync(join(project, '.windsurf'))
  run('enable solo')
  assert.match(run('status'), /windsurf\s+solo\s+1\/1/)
  assert.ok(!existsSync(join(library, 'skills')))
})

test('disable --all clears partial packages across detected agents and is repeatable', t => {
  const { run, project, library } = setup(t)
  run('enable tools solo --agents claude codex agents')
  unlinkSync(join(project, '.claude/skills/build'))
  run('disable --all')
  for (const agent of ['claude', 'codex', 'agents']) {
    for (const skill of ['plan', 'build', 'solo']) {
      assert.ok(!existsSync(join(project, '.' + agent, 'skills', skill)))
    }
  }
  assert.equal(readFileSync(join(library, 'tools/plan/SKILL.md'), 'utf8'), 'tools/plan')
  run('disable --all')
  assert.match(run('status'), /No packages/)
})

test('disable --all limits removal to the requested agents', t => {
  const { run, project } = setup(t)
  run('enable tools solo --agents claude codex pi')
  run('disable --all --agents claude pi gemini')
  assert.doesNotMatch(run('status'), /claude|\bpi\b/)
  assert.match(run('status'), /codex\s+tools\s+2\/2/)
  assert.ok(!existsSync(join(project, '.gemini')))
})

test('disable --all preserves local content, foreign links and other projects', t => {
  const { run, project, library } = setup(t)
  const dir = join(project, '.pi/skills')
  const sibling = join(project, 'nested/.pi/skills')
  mkdirSync(join(dir, 'plan'), { recursive: true })
  mkdirSync(sibling, { recursive: true })
  writeFileSync(join(dir, 'plan/SKILL.md'), 'handwritten')
  writeFileSync(join(dir, 'notes'), 'keep')
  symlinkSync(join(library, 'tools/plan'), join(dir, 'alias'), linkType)
  symlinkSync(join(dir, 'plan'), join(dir, 'build'), linkType)
  symlinkSync(join(library, 'solo/solo'), join(sibling, 'solo'), linkType)
  run('enable solo')
  run('disable --all')
  assert.ok(!existsSync(join(dir, 'solo')))
  assert.equal(readFileSync(join(dir, 'notes'), 'utf8'), 'keep')
  assert.equal(readFileSync(join(dir, 'plan/SKILL.md'), 'utf8'), 'handwritten')
  for (const path of [join(dir, 'alias'), join(dir, 'build'), join(sibling, 'solo')]) {
    assert.ok(lstatSync(path).isSymbolicLink())
  }
})

test('disable --all removes dangling package links even after the source disappears', t => {
  const { run, project, library } = setup(t)
  run('enable solo --agents pi')
  const link = join(project, '.pi/skills/solo')
  rmSync(join(library, 'solo'), { recursive: true })
  assert.ok(lstatSync(link).isSymbolicLink())
  run('disable --all')
  assert.equal(lstatSync(link, { throwIfNoEntry: false }), undefined)
})

test('invalid --all combinations fail before unlinking anything', t => {
  const { run } = setup(t)
  run('disable --all')
  run('enable tools --agents pi')
  for (const args of ['enable --all', 'disable tools --all', 'disable --all solo',
    'disable --all --all', 'disable --all --agents', 'disable --all --agents pi bogus',
    'disable --all --agents pi --all']) {
    run(args, 1)
  }
  assert.match(run('status'), /pi\s+tools\s+2\/2/)
})

test('disable --all checks every skills parent before removing links', t => {
  const { run, project, library } = setup(t)
  run('enable tools --agents claude')
  mkdirSync(join(project, '.pi'))
  symlinkSync(library, join(project, '.pi/skills'), linkType)
  run('disable --all', 1)
  assert.ok(existsSync(join(project, '.claude/skills/plan/SKILL.md')))
})

test('sync uses the live library for existing skills only, including supporting files', t => {
  const { run, project, library } = setup(t)
  mkdirSync(join(project, '.claude/skills'), { recursive: true })
  run('enable tools solo --agents gemini codex')
  const untouched = join(project, '.codex/skills/solo')
  const before = lstatSync(untouched).ino
  writeFileSync(join(library, 'tools/plan/SKILL.md'), 'new plan')
  writeFileSync(join(library, 'tools/build/guide.md'), 'new guide')
  mkdirSync(join(library, 'tools/extra'))
  writeFileSync(join(library, 'tools/extra/SKILL.md'), 'extra')
  const output = run('sync')
  for (const agent of ['gemini', 'codex']) {
    const base = join(project, '.' + agent, 'skills')
    assert.match(output, new RegExp(agent + '.*1 current, 2 updated'))
    assert.equal(readFileSync(join(base, 'plan/SKILL.md'), 'utf8'), 'new plan')
    assert.equal(readFileSync(join(base, 'build/guide.md'), 'utf8'), 'new guide')
    assert.ok(!existsSync(join(base, 'extra')))
  }
  assert.equal(lstatSync(untouched).ino, before)
  assert.ok(!existsSync(join(project, '.claude/skills/plan')))
})

test('sync baselines pre-existing links and reports edits once per selected agent', t => {
  const { run, project, library } = setup(t)
  const source = join(library, 'ekko/ekko')
  mkdirSync(source, { recursive: true })
  writeFileSync(join(source, 'SKILL.md'), 'before')
  for (const agent of ['claude', 'codex', 'gemini']) {
    const dir = join(project, '.' + agent, 'skills')
    mkdirSync(dir, { recursive: true })
    // Match enable's canonical target even when macOS aliases /var to /private/var.
    symlinkSync(realpathSync(source), join(dir, 'ekko'), linkType)
  }
  const initial = run('sync')
  assert.equal(initial.match(/1 baselined/g)?.length, 3, initial)
  writeFileSync(join(project, '.codex/skills/ekko/SKILL.md'), 'edited')
  run('enable ekko --agents codex')
  const one = run('sync --agents codex')
  assert.match(one, /Updated: .*codex.*ekko/)
  assert.match(one, /0 current, 1 updated/)
  const rest = run('sync')
  assert.match(rest, /codex.*1 current, 0 updated/)
  assert.match(rest, /Updated: .*claude.*ekko/)
  assert.match(rest, /Updated: .*gemini.*ekko/)
  const final = run('sync')
  assert.equal(final.match(/1 current, 0 updated/g)?.length, 3, final)
})

test('sync detects nested additions and removals without following link cycles', t => {
  const { run, library } = setup(t)
  const root = join(library, 'solo/solo')
  mkdirSync(join(root, 'refs'))
  symlinkSync(root, join(root, 'refs/loop'), linkType)
  run('enable solo --agents pi')
  const note = join(root, 'refs/guide.md')
  writeFileSync(note, 'guide')
  assert.match(run('sync'), /1 updated/)
  writeFileSync(note, 'guide')
  assert.match(run('sync'), /1 current, 0 updated/)
  unlinkSync(note)
  assert.match(run('sync'), /1 updated/)
})

test('sync repairs a uniquely relocated library skill only in selected agents', t => {
  const { run, project, library } = setup(t)
  run('enable tools --agents pi gemini')
  renameSync(join(library, 'tools'), join(library, 'renamed'))
  unlinkSync(join(project, '.pi/skills/build'))
  assert.match(run('sync --agents pi'), /1 repaired/)
  assert.equal(realpathSync(join(project, '.pi/skills/plan')), realpathSync(join(library, 'renamed/plan')))
  assert.ok(!existsSync(join(project, '.pi/skills/build')))
  assert.ok(!existsSync(join(project, '.gemini/skills/plan')))
  assert.match(run('sync'), /gemini.*2 repaired/)
  assert.match(run('sync'), /gemini.*2 current, 0 updated, 0 baselined, 0 repaired/)
})

test('sync skips ambiguous and missing sources, manual files and external links', t => {
  const { run, project, library } = setup(t)
  run('enable tools --agents codex')
  const base = join(project, '.codex/skills')
  renameSync(join(library, 'tools'), join(library, 'second'))
  mkdirSync(join(library, 'solo/plan'))
  writeFileSync(join(library, 'solo/plan/SKILL.md'), 'other')
  unlinkSync(join(library, 'second/build/SKILL.md'))
  const foreign = join(project, 'foreign')
  mkdirSync(foreign)
  symlinkSync(foreign, join(base, 'solo'), linkType)
  writeFileSync(join(base, 'file'), 'private')
  const output = run('sync')
  assert.match(output, /ambiguous/i)
  assert.match(output, /missing/i)
  assert.equal(realpathSync(join(base, 'solo')), realpathSync(foreign))
  assert.ok(!existsSync(join(base, 'plan')))
  assert.ok(lstatSync(join(base, 'build')).isSymbolicLink())
  assert.equal(readFileSync(join(base, 'file'), 'utf8'), 'private')
})

test('sync compares local copies by relative path and bytes without overwriting edits', t => {
  const { run, project, library } = setup(t)
  const copy = join(project, '.codex/skills/solo')
  for (const dir of [copy, join(library, 'solo/solo')]) {
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), 'solo/solo')
    writeFileSync(join(dir, 'assets/icon'), Buffer.from([0, 255]))
  }
  assert.match(run('sync'), /matches library/)
  const icon = join(copy, 'assets/icon')
  writeFileSync(icon, Buffer.from([0, 254]))
  assert.match(run('sync'), /differs from library/)
  assert.deepEqual(readFileSync(icon), Buffer.from([0, 254]))
  writeFileSync(icon, Buffer.from([0, 255]))
  renameSync(icon, join(copy, 'assets/logo'))
  assert.match(run('sync'), /differs from library/)
})

test('sync requires opt-in to replace a standalone copy and preserves the original', t => {
  const { run, project, library } = setup(t)
  const dir = join(project, '.gemini/skills/solo')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), 'old')
  writeFileSync(join(dir, 'notes.md'), 'local edits')
  assert.match(run('sync'), /--adopt-copies/)
  assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), 'old')
  const output = run('sync --adopt-copies --agents gemini')
  const backup = output.match(/Backup: (.+)/)[1].trim()
  assert.equal(readFileSync(join(backup, 'SKILL.md'), 'utf8'), 'old')
  assert.equal(readFileSync(join(backup, 'notes.md'), 'utf8'), 'local edits')
  assert.equal(realpathSync(dir), realpathSync(join(library, 'solo/solo')))
  assert.doesNotMatch(run('sync --adopt-copies'), /Backup:/)
})

test('sync is safe with no agents and preflights every skills parent', t => {
  const { run, project, library } = setup(t)
  assert.match(run('sync'), /Nothing to sync/)
  run('sync --agents gemini')
  assert.ok(!existsSync(join(project, '.gemini')))
  run('enable solo --agents claude')
  renameSync(join(library, 'solo'), join(library, 'other'))
  mkdirSync(join(project, '.pi'))
  symlinkSync(library, join(project, '.pi/skills'), linkType)
  run('sync', 1)
  assert.ok(!existsSync(join(project, '.claude/skills/solo')))
})
