// Copies the browser-side files of the WebAssembly tools under /projects/tools
// from node_modules into public/vendor, where the pages load them at runtime:
//
//   public/vendor/libraw-wasm/   worker.js, libraw.js, libraw.wasm   (RAW editor)
//   public/vendor/ffmpeg/        the @ffmpeg/ffmpeg worker modules   (image converter)
//
// Both libraries start a Web Worker that finds its other files next to its own
// URL, so they are served as plain static files instead of going through the
// bundler. public/vendor is generated (and git-ignored); `npm run dev` and
// `npm run build` run this first.
//
// The ffmpeg core itself (about 32 MB) is not copied: the converter fetches it
// from jsDelivr when it is first used (see src/components/tools/converter).

import { copyFile, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const VENDOR = join(ROOT, 'public', 'vendor')

const BUNDLES = [
  {
    from: 'node_modules/libraw-wasm/dist',
    to: 'libraw-wasm',
    files: ['worker.js', 'libraw.js', 'libraw.wasm'],
  },
  {
    from: 'node_modules/@ffmpeg/ffmpeg/dist/esm',
    to: 'ffmpeg',
    // worker.js and the modules it imports.
    files: (names) => names.filter((name) => name.endsWith('.js')),
  },
]

await rm(VENDOR, { recursive: true, force: true })

for (const bundle of BUNDLES) {
  const source = join(ROOT, bundle.from)
  const target = join(VENDOR, bundle.to)
  const files = Array.isArray(bundle.files) ? bundle.files : bundle.files(await readdir(source))
  await mkdir(target, { recursive: true })
  await Promise.all(files.map((name) => copyFile(join(source, name), join(target, name))))
  console.log(`vendor: ${bundle.from} -> public/vendor/${bundle.to} (${files.length} files)`)
}
