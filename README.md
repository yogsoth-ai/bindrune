# Bindrune

Enable a collection of skills for one project and any combination of Claude Code, Codex, and Gemini CLI. Each skill stays in your local library. Bindrune links its entire directory into the project so edits and supporting files stay available.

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
bindrune enable superpowers xqc --agents claude codex
bindrune status
bindrune disable xqc --agents claude
```

| Command | Behavior |
| --- | --- |
| `list` | Show available packages and their skill counts. |
| `enable` | Create missing directories and link every skill in each named package. |
| `disable` | Remove only links at the expected names pointing to the selected library skills. |
| `status` | Count matching links for each active package and target. A count like `1/2` indicates a partial installation. |

Both operations accept multiple packages followed by `--agents` and one or more targets.

| Target | Project directory |
| --- | --- |
| `claude` | `.claude/skills/` |
| `codex` | `.codex/skills/` |
| `gemini` | `.gemini/skills/` |
| `agents` | `.agents/skills/` |

Choose `--agents agents` for clients that discover project skills through the shared `.agents/skills` path, including Codex. Other clients can pick up those skills too. The `codex` target writes only to `.codex/skills`. Status reports filesystem links. Client discovery and global skills are separate.

Bindrune uses directory junctions on Windows and symbolic links on macOS and Linux. For example, enabling `superpowers` for Claude links `.claude/skills/brainstorming` directly to `skills/superpowers/brainstorming`.

Existing files, directories and links to other locations are skipped with a warning. To switch packages with the same skill name, disable the first before enabling the second. Leave the agent directory and its `skills` parent as real directories.

The CLI reads the current library and links on every run. Disable packages before moving or removing their sources. Keep machine-specific links out of your project's Git history, for example with local rules in `.git/info/exclude`.

## Development

Run `npm ci` and `npm test`. The tests use temporary projects and fixture libraries.

## License

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE). Each skill in your own library retains its original license.
