// A repository can publish several independent packages, each with its own skills/.
export function githubSource(input) {
  const link = /^https:\/\/github\.com\/([^?#]+)(?:[?#].*)?$/i.exec(input)
  const [owner, project, kind, ...tail] = (link?.[1] ?? input).replace(/\/$/, '').split('/')
  const name = project?.replace(/\.git$/, '')
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(owner) || !name || !/^[a-z0-9_][a-z0-9_.-]*$/i.test(name) ||
      (kind !== undefined && (!link || kind !== 'tree' || !tail.length))) {
    throw Error('Expected org/pkg or a GitHub URL such as https://github.com/org/pkg/tree/main/path.')
  }
  const tree = tail.map(value => {
    const part = decodeURIComponent(value)
    if (!part || part === '.' || part === '..' || /[\/\\\x00-\x1f\x7f]/.test(part)) {
      throw Error('Invalid path in GitHub tree URL.')
    }
    return part
  })
  return sourceFor(`${owner}/${name}`, tree)
}

function sourceFor(repo, tree) {
  const suffix = tree.length ? '/tree/' + tree.map(encodeURIComponent).join('/') : ''
  const url = 'https://github.com/' + repo + suffix
  return {
    repo, url, tree, key: repo.toLowerCase() + suffix,
    label: suffix ? url : repo,
    defaultName: tree.length > 1 ? tree.at(-1) : repo.split('/')[1],
  }
}

// Strip the skills/ collection and its internal categories, retaining the
// exact Git ref and any plugin directory that came before it.
export function recordedSkill(url) {
  const { repo, tree } = githubSource(url)
  const index = tree.lastIndexOf('skills', tree.length - 2)
  if (index < 1 || index === tree.length - 1) throw Error('Expected a GitHub skill directory URL.')
  return { name: tree.at(-1), url, source: sourceFor(repo, tree.slice(0, index)) }
}
