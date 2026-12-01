/**
 * pdf.js, used only to draw page thumbnails. It is loaded at runtime from
 * /vendor/pdfjs (copied from pdfjs-dist by scripts/copy-vendor.mjs) rather than
 * bundled, together with its worker and the CMaps, standard fonts and image
 * decoders it fetches for some PDFs. The merging itself is done by pdf-lib
 * (merge.ts); pdf.js never changes the files.
 */

import type * as PdfJs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'

const BASE = '/vendor/pdfjs/'

let library: Promise<typeof PdfJs> | null = null

const loadLibrary = () => {
  if (!library) {
    library = (async () => {
      const url = new URL(`${BASE}pdf.min.mjs`, window.location.href).href
      const lib: typeof PdfJs = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)
      lib.GlobalWorkerOptions.workerSrc = new URL(`${BASE}pdf.worker.min.mjs`, window.location.href).href
      return lib
    })()
    library.catch(() => {
      library = null
    })
  }
  return library
}

/** Open a PDF for previews. pdf.js gets its own copy of the bytes. */
export const openPreview = async (bytes: Uint8Array): Promise<PDFDocumentProxy> => {
  const lib = await loadLibrary()
  return lib.getDocument({
    data: bytes.slice(),
    cMapUrl: `${BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${BASE}standard_fonts/`,
    wasmUrl: `${BASE}wasm/`,
    iccUrl: `${BASE}iccs/`,
  }).promise
}

/** Render a page so its longer side is `size` CSS pixels; returns an image blob. */
export const renderThumbnail = async (doc: PDFDocumentProxy, pageNumber: number, size: number): Promise<Blob> => {
  const page = await doc.getPage(pageNumber)
  try {
    const base = page.getViewport({ scale: 1 })
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const scale = (size * dpr) / Math.max(base.width, base.height)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    await page.render({ canvas, viewport, background: '#ffffff' }).promise
    // JPEG keeps hundreds of page previews light on memory.
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error('Could not draw the page')
    return blob
  } finally {
    page.cleanup()
  }
}
