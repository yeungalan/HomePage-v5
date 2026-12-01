// Writes src/components/icons.json: just the icons the site uses (MingCute,
// Material Design, Mage and CBI), picked out of the @iconify-json/* packages
// (MingCute alone is 1.5 MB, Material Design 3 MB).
//
// src/components/Icon.tsx registers this subset before anything renders, so
// icons are part of the pre-rendered HTML, and the browser downloads no icon
// set and asks no icon API. The script finds every `<prefix>:<name>` string
// for those sets under src/ and in the posts (public/posts_md), so icon
// names have to be written out in full (not built from pieces): an icon left
// out of the subset doesn't show.
//
// The output is committed; `npm run dev` and `npm run build` regenerate it.

import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCES = [
  { dir: 'src', ext: /\.(ts|tsx)$/ },
  { dir: 'public/posts_md', ext: /\.md$/ },
]
const PREFIXES = ['mingcute', 'mdi', 'mage', 'cbi']
const OUTPUT = 'src/components/icons.json'

const names = Object.fromEntries(PREFIXES.map((prefix) => [prefix, new Set()]))
const pattern = new RegExp(`\\b(${PREFIXES.join('|')}):([a-z0-9]+(?:-[a-z0-9]+)*)`, 'g')
for (const { dir, ext } of SOURCES) {
  const entries = await readdir(join(ROOT, dir), { recursive: true, withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile() || !ext.test(entry.name)) continue
    const text = await readFile(join(entry.parentPath, entry.name), 'utf8')
    for (const [, prefix, name] of text.matchAll(pattern)) names[prefix].add(name)
  }
}

const subsets = []
for (const prefix of PREFIXES) {
  const collection = JSON.parse(await readFile(join(ROOT, `node_modules/@iconify-json/${prefix}/icons.json`), 'utf8'))
  const icons = {}
  const aliases = {}
  const add = (name) => {
    if (collection.icons[name]) {
      icons[name] = collection.icons[name]
    } else if (collection.aliases?.[name]) {
      aliases[name] = collection.aliases[name]
      add(collection.aliases[name].parent)
    } else {
      // Not an icon (e.g. "mdi:" in a URL or prose); skip it.
      return
    }
  }
  ;[...names[prefix]].sort().forEach(add)
  const subset = { prefix, width: collection.width ?? 24, height: collection.height ?? 24, icons }
  if (Object.keys(aliases).length) subset.aliases = aliases
  subsets.push(subset)
  console.log(`${OUTPUT}: ${Object.keys(icons).length} ${prefix} icons`)
}

await writeFile(join(ROOT, OUTPUT), `${JSON.stringify(subsets, null, 2)}\n`)
