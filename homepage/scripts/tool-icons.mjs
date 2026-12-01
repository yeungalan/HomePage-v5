// Writes src/components/tools/icons.json: the MingCute icons the small tools
// under /projects/tools use, picked out of @iconify-json/mingcute (1.5 MB).
//
// src/components/tools/Icon.tsx registers this subset before anything renders,
// so the icons are part of the pre-rendered HTML instead of appearing once the
// full collection has loaded in the browser. The script finds every
// `mingcute:<name>` string under src/components/tools, src/data/tools.ts and
// src/app/projects, so icon names have to be written out in full there (not
// built from pieces). An icon that is missing from the subset still shows, but
// only after the page has loaded.
//
// The output is committed; `npm run dev` and `npm run build` regenerate it.

import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCES = ['src/components/tools', 'src/data/tools.ts', 'src/app/projects']
const OUTPUT = 'src/components/tools/icons.json'

const listFiles = async (path) => {
  const full = join(ROOT, path)
  if (/\.(ts|tsx)$/.test(path)) return [full]
  const entries = await readdir(full, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
}

const names = new Set()
for (const source of SOURCES) {
  for (const file of await listFiles(source)) {
    for (const [, name] of (await readFile(file, 'utf8')).matchAll(/mingcute:([a-z0-9-]+)/g)) names.add(name)
  }
}

const collection = JSON.parse(await readFile(join(ROOT, 'node_modules/@iconify-json/mingcute/icons.json'), 'utf8'))
const icons = {}
const aliases = {}
const add = (name) => {
  if (collection.icons[name]) {
    icons[name] = collection.icons[name]
  } else if (collection.aliases?.[name]) {
    aliases[name] = collection.aliases[name]
    add(collection.aliases[name].parent)
  } else {
    throw new Error(`mingcute:${name} is not a MingCute icon`)
  }
}
;[...names].sort().forEach(add)

const subset = { prefix: collection.prefix, width: collection.width, height: collection.height, icons }
if (Object.keys(aliases).length) subset.aliases = aliases
await writeFile(join(ROOT, OUTPUT), `${JSON.stringify(subset, null, 2)}\n`)
console.log(`${OUTPUT}: ${Object.keys(icons).length} icons`)
