// Copies the browser-side files of the small tools under /projects/tools from
// node_modules into public/vendor, where the pages load them at runtime:
//
//   public/vendor/libraw-wasm/   worker.js, libraw.js, libraw.wasm   (RAW editor)
//   public/vendor/ffmpeg/        the @ffmpeg/ffmpeg worker modules   (image converter)
//   public/vendor/libheif/       libheif-js's WebAssembly bundle and the
//                                worker that runs it, heif.worker.js
//                                from src/components/tools/converter
//                                (image converter, HEIC)
//   public/vendor/pdfjs/         pdf.js, its worker, CMaps, standard fonts and
//                                image decoders                      (PDF tool)
//
// Each library starts a Web Worker that finds its other files next to its own
// URL (or, for pdf.js, at URLs it is given), so they are served as plain static
// files instead of going through the bundler. public/vendor is generated (and
// git-ignored); `npm run dev` and `npm run build` run this first.
//
// The ffmpeg core itself (about 32 MB) is not copied: the converter fetches it
// from jsDelivr when it is first used (see src/components/tools/converter).

import { copyFile, cp, mkdir, readdir, rm } from 'node:fs/promises'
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
  {
    from: 'node_modules/libheif-js/libheif-wasm',
    to: 'libheif',
    files: ['libheif-bundle.mjs'],
  },
  {
    from: 'src/components/tools/converter',
    to: 'libheif',
    files: ['heif.worker.js'],
  },
  {
    // The legacy build includes polyfills, so the PDF tool works in browsers a
    // few versions back too.
    from: 'node_modules/pdfjs-dist/legacy/build',
    to: 'pdfjs',
    files: ['pdf.min.mjs', 'pdf.worker.min.mjs'],
  },
  {
    from: 'node_modules/pdfjs-dist',
    to: 'pdfjs',
    directories: ['cmaps', 'standard_fonts', 'wasm', 'iccs'],
  },
]

await rm(VENDOR, { recursive: true, force: true })

for (const bundle of BUNDLES) {
  const source = join(ROOT, bundle.from)
  const target = join(VENDOR, bundle.to)
  await mkdir(target, { recursive: true })
  if (bundle.directories) {
    await Promise.all(bundle.directories.map((name) => cp(join(source, name), join(target, name), { recursive: true })))
    console.log(`vendor: ${bundle.from}/{${bundle.directories.join(',')}} -> public/vendor/${bundle.to}`)
    continue
  }
  const files = Array.isArray(bundle.files) ? bundle.files : bundle.files(await readdir(source))
  await Promise.all(files.map((name) => copyFile(join(source, name), join(target, name))))
  console.log(`vendor: ${bundle.from} -> public/vendor/${bundle.to} (${files.length} files)`)
}
