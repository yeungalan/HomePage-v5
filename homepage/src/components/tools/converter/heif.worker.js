/**
 * Decodes HEIC / HEIF photos with libheif (libde265 for the HEVC inside),
 * compiled to WebAssembly by libheif-js, off the main thread, one file at a
 * time. In: `{ bytes }` (the file, transferred). Out: `{ width, height, pixels }`
 * (RGBA, transferred) or `{ error }`. The primary image is decoded, with the
 * rotation and mirroring the file asks for applied.
 *
 * Plain JavaScript, served as it is: scripts/copy-vendor.mjs copies it to
 * public/vendor/libheif/ next to libheif's bundle, which it imports. (Built
 * by Next's production bundler, a `new Worker(new URL(...))` came out as the
 * untranspiled source file; see heif.ts.)
 */

import createLibheif from './libheif-bundle.mjs'

/** One decoder for every file: each decode frees the previous file's context. */
let decoder = null

self.onmessage = async ({ data: { bytes } }) => {
  let images = []
  try {
    decoder ??= new (createLibheif().HeifDecoder)()
    images = decoder.decode(bytes)
    const image = images.find((entry) => entry.is_primary()) ?? images[0]
    if (!image) throw new Error('No image in this file')
    const width = image.get_width()
    const height = image.get_height()
    const pixels = new Uint8ClampedArray(width * height * 4)
    const decoded = await new Promise((resolve) => image.display({ data: pixels, width, height }, resolve))
    if (!decoded) throw new Error('Could not decode the image')
    self.postMessage({ width, height, pixels }, { transfer: [pixels.buffer] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) })
  } finally {
    for (const image of images) image.free()
  }
}
