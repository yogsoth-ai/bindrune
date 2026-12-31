import { gitTreeHash } from './content.js'
import { download, withRepository } from './github.js'
import { applyUpdates, trackedSkills } from './library.js'

export async function update() {
  const groups = new Map()
  for (const item of trackedSkills()) {
    const key = item.source.key
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  if (!groups.size) return console.log('No installed skills to update.')

  let updated = 0
  let current = 0
  let skipped = 0
  let failed = 0
  for (const items of groups.values()) {
    const source = items[0].source
    console.log(`Checking ${source.label} on GitHub...`)
    try {
      await withRepository(source, async remote => {
        const changes = []
        for (const item of items) {
          const label = `${item.pkg}/${item.name}`
          const upstream = remote.skills.get(item.name)
          if (!upstream) {
            console.warn(`- ${label} — missing upstream. Kept the local copy.`)
            skipped++
            continue
          }
          const before = gitTreeHash(item.path, upstream.tree)
          const replace = before !== upstream.tree
          if (!replace) {
            console.log(`- ${label} — up to date.`)
            current++
            if (item.url === upstream.url) continue
          }
          changes.push({ ...item, before, upstream, replace })
        }
        if (!changes.length) return
        const replacements = changes.filter(item => item.replace)
        const names = [...new Set(replacements.map(item => item.name))]
        const files = names.length ? await download(remote, names, (name, url) => {
          console.log(`- ${name} from ${url} — download complete.`)
        }) : new Map()
        const backup = applyUpdates(changes, files)
        for (const { pkg, name } of replacements) console.log(`- ${pkg}/${name} — updated.`)
        if (backup) console.log(`Backup: ${backup}`)
        updated += replacements.length
      })
    } catch (error) {
      console.error(`Failed to update ${source.label}. ${error.message}`)
      failed++
    }
  }

  const summary = `${updated} updated, ${current} up to date, ${skipped} skipped.`
  if (failed) throw Error(`Could not update ${failed} ${failed === 1 ? 'source' : 'sources'}. ${summary}`)
  console.log(`Update complete. ${summary}`)
}
