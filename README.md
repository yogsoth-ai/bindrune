# Bindrune

Bindrune manages a shared library of skills for coding agents. Install skills from GitHub once, group them into local packages, and choose which packages each project and agent can use.

## Installation

Use Node.js 20 or newer, npm, and Git with sparse checkout support.

### GitHub Packages

Use a writable npm prefix. Sign in to [GitHub Packages](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry) with read access to the package, then install the CLI.

```sh
npm install --global @yogsoth-ai/bindrune --registry=https://npm.pkg.github.com
bindrune --version
```

You can also download the npm tarball from [GitHub Releases](https://github.com/yogsoth-ai/bindrune/releases) and install it with `npm install --global ./yogsoth-ai-bindrune-2.0.0.tgz`.

**Back up your library before upgrading or uninstalling the npm package.** Bindrune stores `skills/` and `SKILLS.json` alongside the installed CLI. For a global npm installation, the package directory is `@yogsoth-ai/bindrune` under the path printed by `npm root --global`. npm can replace that directory during an upgrade.

### From a checkout

```sh
git clone https://github.com/yogsoth-ai/bindrune.git
cd bindrune
npm link
bindrune --help
```

Keep the checkout in place. The linked command runs from this directory. You can also run `node bin/bindrune.js --help` directly from the checkout.

## Quick start

Install skills from any working directory. Bindrune stores them in `skills/<package>/<skill>/` inside the Bindrune installation directory and records their GitHub URLs in `SKILLS.json`. Both are local to your installation and excluded from Git and the npm package.

```sh
bindrune list anthropics/skills
bindrune install anthropics/skills --to anthropics-skills --skills pdf docx xlsx
bindrune install obra/superpowers
bindrune list
bindrune list anthropics-skills
```

Then run these commands from the root of the project that will use the skills.

```sh
bindrune agents
bindrune enable anthropics-skills superpowers --agents claude codex
bindrune status
```

## Manage a project

Project commands operate on the current directory. Each project can enable a different set of packages from the same library.

| Command | Behavior |
| --- | --- |
| `bindrune agents` | List detected agents and their project directories. |
| `bindrune enable pkg1 pkg2` | Link every skill in the selected packages into each target agent's skills directory. |
| `bindrune status` | Show the number of linked skills per agent and package. A count of `2/3` means two of three skills are enabled. |
| `bindrune sync` | Report changes to enabled skills and repair broken links when there is a unique match. |
| `bindrune disable pkg1 pkg2` | Remove matching links and keep the library files. |
| `bindrune disable --all` | Remove all links matching this library's package layout, including broken links left by deleted packages. |

### Select agents

Append `--agents` and one or more names to `enable`, `disable`, `status`, or `sync` to override automatic detection.

```sh
bindrune sync --agents codex
bindrune disable anthropics-skills --agents claude
bindrune disable --all --agents claude codex
```

Without `--agents`, Bindrune selects existing agent directories in the current directory, including empty directories. It skips symlinked agent roots, files, and nested projects. With explicit targets, `enable` creates missing directories.

Supported names are `claude`, `codex`, `gemini`, `agents`, `opencode`, `pi`, `dsh`, `github`, `cursor`, `windsurf`, `kiro`, `trae`, `codebuddy`, `continue`, and `lingma`. Each name maps to `.<agent>/skills/`. The `agents` target uses the shared `.agents/skills/` directory. The `github` target uses `.github/skills/` for GitHub Copilot. A `.github/` directory created for CI also triggers detection.

### How links work

For example, `.codex/skills/pdf` can point to `skills/anthropics-skills/pdf` in the library. Bindrune links the entire skill directory, including scripts and supporting files. It uses directory symlinks on Linux and macOS and directory junctions on Windows.

**Editing a file through a link changes the shared copy for every project.** Bindrune leaves existing files, local directories, and links to other sources in place. If two enabled packages contain the same skill name, the first link stays in place.

### Sync changes and migrate copies

Bindrune records a baseline when it creates a link. For older links, the first sync establishes that baseline. Later runs report changes to `SKILL.md` and supporting files. Each project and agent has a separate history under `~/.bindrune/sync-v1/`.

`bindrune sync` works locally. If you install more skills into a package after enabling it, run `bindrune enable <package>` again to link the additions.

By default, sync compares standalone copies with library skills and leaves the copies in place. To migrate them for one agent, run the following command.

```sh
bindrune sync --adopt-copies --agents codex
```

**Adoption matches by directory name, including locally edited copies.** When exactly one library skill matches, Bindrune moves the original directory into a `.bindrune-backup-*` directory under the agent root, prints the backup path, and creates a link. It skips ambiguous matches.

## Manage the local library

| Command | Behavior |
| --- | --- |
| `bindrune list` | List local packages, the total package count, and the number of skills in each package. |
| `bindrune list pkg` | List installed skills in one local package. |
| `bindrune list org/pkg` | List available skills on GitHub. Also accepts a GitHub directory URL. |
| `bindrune install org/pkg` | Install all available skills into `skills/pkg/`. |
| `bindrune install org/pkg --to local` | Merge skills into `skills/local/`. A trailing slash is optional. Package names cannot contain whitespace or nested paths. |
| `bindrune install org/pkg --skills a b` | Install only `a` and `b`. Use `--to` before or after the selection. |
| `bindrune update` | Compare complete skill directories and download changed skills. |
| `bindrune delete pkg1 pkg2` | Delete whole packages and their source records. |

You can also pass an HTTPS GitHub repository URL. The aliases `--skill` and `-s` work like `--skills`. Use `--all` or `--skill '*'` to select everything. Use `bindrune install org/pkg --list` to preview the catalog. Installation copies files without prompting and accepts `--copy` and `-y`.

### Combine multiple sources

Use the same `--to` name across installs to build a package from several repositories or plugins.

```sh
bindrune install anthropics/skills --to toolkit --skills pdf docx
bindrune install obra/superpowers --to toolkit --skills brainstorming
bindrune install https://github.com/cursor/plugins/tree/main/pstack --to toolkit --skills why
bindrune list toolkit
```

All four skills sit directly under `skills/toolkit/`.

```text
skills/toolkit/
  brainstorming/SKILL.md
  docx/SKILL.md
  pdf/SKILL.md
  why/SKILL.md
```

Run `bindrune enable toolkit` to enable them together. Each skill keeps its own source for updates. Running `bindrune delete toolkit` removes the whole package.

### Install from a GitHub subdirectory

For repositories that contain several plugins, pass the GitHub URL of the plugin directory. Bindrune treats that directory as the package root. These commands look only under `pstack/skills/` on the `main` branch of `cursor/plugins`.

```sh
bindrune list https://github.com/cursor/plugins/tree/main/pstack
bindrune install https://github.com/cursor/plugins/tree/main/pstack
```

The last directory name becomes the default package name, so this example installs into `skills/pstack/`. You can override it and select individual skills.

```sh
bindrune install https://github.com/cursor/plugins/tree/main/pstack --to cursor-pstack --skills architect why
```

GitHub directory URLs can specify a branch, a tag, or a full commit SHA. A commit SHA pins the source to that revision.

### Selection and download progress

Bindrune searches recursively under the source's `skills/` directory for folders containing `SKILL.md`. It flattens category directories and preserves the contents of each skill. If two sources have the same skill name, use separate local package names to avoid a conflict.

Before downloading, Bindrune checks the source URLs in `SKILLS.json` and the local `SKILL.md` files. It skips installed skills and preserves local edits. If all explicitly selected skills are present, the command completes offline and leaves the manifest untouched.

An entire-package install checks GitHub for new skills. Reinstalling also restores missing skill directories or missing `SKILL.md` files. An unknown selection cancels the install.

Installed skills appear first in the order requested. Bindrune downloads up to four skills at a time and prints each completion as it happens. In this example, `pdf` is already installed.

```text
Checking anthropics/skills on GitHub...
Installing to skills/anthropics-skills/ — 3 skills:
- pdf from https://github.com/anthropics/skills/tree/main/skills/pdf — already installed.
- xlsx from https://github.com/anthropics/skills/tree/main/skills/xlsx — download complete.
- docx from https://github.com/anthropics/skills/tree/main/skills/docx — download complete.
Download and installation complete.
```

When there are new skills, the final message appears after the package and manifest are saved. A failed download leaves the previous package and manifest intact.

## Update installed skills

Run `bindrune update` from any directory. Bindrune groups installed skills by repository, revision, and source directory. It checks only skills with a recorded source and a local `SKILL.md`. If you installed only `pdf` and `docx`, those are the only two it checks. Use `bindrune install` to add more.

Bindrune compares the local Git tree hash for each skill with the upstream tree hash. The comparison covers paths, file contents, executable permissions, and symlink targets. Timestamps and unrelated repository commits do not trigger downloads. If a skill moves upstream without changing content, Bindrune updates its URL and leaves the local files in place.

**Local edits also count as differences.** Bindrune verifies the download, backs up the old directory, and replaces the entire skill with the upstream version. The printed backup path is under `.bindrune-backup-*` in the Bindrune installation directory, organized by package and skill. Project links immediately point to the new files. Run `bindrune sync` in a project to see what changed.

If an upstream skill disappears, Bindrune warns you and keeps the local copy. If a download or verification fails, or if a local file changes during the download, Bindrune rolls back that source's replacements, continues with the other sources, and exits with a nonzero status.

## Delete local packages

Use the exact local names shown by `bindrune list`, including any names chosen with `--to`. Separate multiple names with spaces.

```sh
bindrune list
bindrune delete anthropics-skills superpowers
```

**Deletion removes the entire package directory, including local edits.** Bindrune validates every package name before removing anything. An unknown name cancels the batch. Duplicate names count once. Skill-level deletion is unsupported.

Run `bindrune disable <package>` in each project before deleting a package. Deletion affects only the library. If you have already deleted a package, `bindrune disable --all` can remove the dangling links along with other Bindrune links in that project.

## Source records

The local `SKILLS.json` maps each local package name to an array of GitHub skill directory URLs. The `toolkit` example above produces this entry.

```json
{
  "toolkit": [
    "https://github.com/obra/superpowers/tree/main/skills/brainstorming",
    "https://github.com/anthropics/skills/tree/main/skills/docx",
    "https://github.com/anthropics/skills/tree/main/skills/pdf",
    "https://github.com/cursor/plugins/tree/main/pstack/skills/why"
  ]
}
```

Each URL preserves the original repository, branch or revision, subdirectory, and category path. When you omit a revision, Bindrune uses the default branch at install time. It merges and deduplicates entries by skill directory name and sorts them by name. It also reads older manifests that wrap the URL array in a `skills` field.

## License

Bindrune uses the [MITNC-1.0 license](LICENSE). Each skill retains its upstream license.
