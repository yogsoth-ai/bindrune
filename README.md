# Bindrune

Enable skill packages for the AI agents configured in a project. Each skill stays in your local library. Bindrune links its entire directory into the project so edits and supporting files stay available.

## Install

Use Node.js 20 or newer and npm.

```sh
git clone https://github.com/yogsoth-ai/bindrune.git
cd bindrune
npm link
```

Keep this checkout in place. The global `bindrune` command runs the CLI from here. It has no runtime dependencies.

## Add packages

Create `skills/` in the checkout. This directory is ignored by Git and excluded from distribution. Put each skill inside a package, including single-skill packages.

```text
skills/
  superpowers/
    brainstorming/SKILL.md
    writing-plans/SKILL.md
  xqc/
    xqc/SKILL.md
```

To use an existing library, set `BINDRUNE_SKILLS` to the absolute path of the directory **containing the packages**. In Windows CMD, for example, use `set "BINDRUNE_SKILLS=D:\my-library\skills"`. Keep the same path when disabling links.

## Use it in a project

Open a terminal in the project root. The current working directory determines where Bindrune writes links.

```sh
bindrune list
bindrune enable superpowers xqc
bindrune enable xqc --agents claude codex
bindrune status
bindrune sync
bindrune disable xqc --agents claude
```

| Command | Behavior |
| --- | --- |
| `list` | Show available packages and their skill counts. |
| `enable` | Create missing directories and link every skill in each named package. |
| `disable` | Remove only links at the expected names pointing to the selected library skills. |
| `disable --all` | Remove all matching skill links for the current project or selected agents. |
| `sync` | Report content changes in enabled skills, compare local copies and repair links to relocated skills. |
| `status` | Count matching links for each active package and target. A count like `1/2` indicates a partial installation. |

### Sync existing skills

```sh
bindrune sync
bindrune sync --agents gemini codex
```

Run this from the project root after updating your local library. Edits through any project link immediately change the shared files. Sync reports what changed since each agent last saw that skill. For example, editing an enabled `ekko` skill and running `bindrune sync --agents codex` might print

```text
Updated: .codex/skills/ekko
.codex/skills: 334 current, 1 updated, 0 baselined, 0 repaired, 0 adopted, 0 skipped
```

New links get a baseline when you enable them. The first sync of older links counts them as `baselined` because their earlier contents are unknown. On later runs, `updated` identifies changed skills and `current` counts unchanged ones. Syncing only Codex leaves other agents' histories intact.

Bindrune stores hashes under `~/.bindrune/sync-v1/` per project and agent. Deleting this history resets the baseline. SHA-256 covers the relative names and bytes of files throughout each skill, including supporting files. It ignores timestamps and `.git` entries and records nested link targets without following them.

If a link points to a missing skill in this library, Bindrune can repair it when exactly one package now contains that directory name. Missing or ambiguous matches are reported and left in place.

For example, if Gemini and Codex have `plan` and `build` enabled, both see edits to those skills. A newly added `review` skill stays disabled, and a Claude project without those links stays unchanged. Sync reads the local library only. Restart or reload your agent if it caches skills.

Sync skips external links. For standalone copies with a unique library match, it reports whether the contents match and leaves the copy in place. To migrate older copies, run `bindrune sync --adopt-copies --agents gemini`. This option matches **by directory name**. A directory with a regular `SKILL.md` and one matching library skill moves to a printed backup path beside the agent's `skills/` directory. A new link takes its place. This can include custom skills with matching names. Keep backups out of Git.

### Disable all packages

Run these commands from the project root. Use the first to clear all detected targets, or the second to clear only two.

```sh
bindrune disable --all
bindrune disable --all --agents codex gemini
```

`--all` replaces the package list. Bindrune removes a link only when its name matches the skill directory under `<library>/<package>/<skill>`. This includes stale links to deleted packages and manually created links that match the same layout. Regular files, local directories, links to other libraries, and source skills stay in place. Running the command again is safe.

Use the same library path you used to enable the packages. Removing a link from `.agents/skills/` affects every client that reads that shared directory.

### Select agents

Both `enable` and `disable` accept multiple packages. Without `--agents`, Bindrune checks only the current directory for the real directories in the table below. For example, if the project contains `.pi/` and `.gemini/`, `bindrune enable xqc` creates `.pi/skills/xqc` and `.gemini/skills/xqc`. Empty directories count. Files, linked agent directories and nested projects are skipped.

Use `--agents` to select targets explicitly. This overrides detection and allows `enable` to create new agent directories. If detection finds no targets, the command exits with an error and suggests `--agents`. The presence of a directory alone counts, so a project with `.github/` for CI also matches the GitHub Copilot target.

| Target | Project directory |
| --- | --- |
| `claude` | `.claude/skills/` |
| `codex` | `.codex/skills/` |
| `gemini` | `.gemini/skills/` |
| `agents` | `.agents/skills/` |
| `opencode` | `.opencode/skills/` |
| `pi` | `.pi/skills/` |
| `dsh` | `.dsh/skills/` |
| `github` (GitHub Copilot) | `.github/skills/` |
| `cursor` | `.cursor/skills/` |
| `windsurf` | `.windsurf/skills/` |
| `kiro` | `.kiro/skills/` |
| `trae` | `.trae/skills/` |
| `codebuddy` | `.codebuddy/skills/` |
| `continue` | `.continue/skills/` |
| `lingma` | `.lingma/skills/` |

Choose `--agents agents` for clients that discover project skills through the shared `.agents/skills` path, including Codex. Other clients can pick up those skills too. The `codex` target writes only to `.codex/skills`. Status reports filesystem links. Client discovery and global skills are separate.

Bindrune uses directory junctions on Windows and symbolic links on macOS and Linux. For example, enabling `superpowers` for Claude links `.claude/skills/brainstorming` directly to `skills/superpowers/brainstorming`.

Existing files, directories and links to other locations are skipped with a warning. To switch packages with the same skill name, disable the first before enabling the second. Leave the agent directory and its `skills` parent as real directories.

The CLI reads the current library and links on every run. Disable packages before moving the library. Keep machine-specific links out of your project's Git history, for example with local rules in `.git/info/exclude`.

## Development

Run `npm ci` and `npm test`. The tests use temporary projects and fixture libraries.

## License

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE). Each skill in your own library retains its original license.
