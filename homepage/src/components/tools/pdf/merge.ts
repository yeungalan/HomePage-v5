/**
 * Building the output PDF with pdf-lib (pure JavaScript). Pages are copied as
 * they are, so text, vector graphics, fonts and images stay untouched; only
 * the order, the rotation and which pages are kept change.
 */

import type { PDFDocument, PDFPage } from 'pdf-lib'

const loadLib = () => import('pdf-lib')

export class EncryptedPdfError extends Error {}

export interface PdfInfo {
  pageCount: number
}

/** Check that pdf-lib can copy pages out of this file. */
export const inspectPdf = async (bytes: Uint8Array): Promise<PdfInfo> => {
  const { PDFDocument } = await loadLib()
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  // Pages of an encrypted file would be copied still encrypted, and unreadable.
  if (doc.isEncrypted) throw new EncryptedPdfError('encrypted')
  return { pageCount: doc.getPageCount() }
}

export interface SourcePdf {
  id: string
  bytes: Uint8Array
}

export interface OutputPage {
  sourceId: string
  /** Zero-based page index in the source file. */
  index: number
  /** Extra clockwise rotation in degrees (a multiple of 90). */
  rotation: number
}

/**
 * A new PDF with `pages` in order. Each source is copied from in one batch, so
 * resources its pages share (fonts, images) are stored once.
 */
export const buildPdf = async (sources: SourcePdf[], pages: OutputPage[], title?: string): Promise<Uint8Array> => {
  const { PDFDocument, degrees } = await loadLib()
  const out = await PDFDocument.create()

  const copied = new Map<string, Map<number, PDFPage>>()
  for (const source of sources) {
    const indices = [...new Set(pages.filter((page) => page.sourceId === source.id).map((page) => page.index))]
    if (!indices.length) continue
    const doc: PDFDocument = await PDFDocument.load(source.bytes, { updateMetadata: false })
    const result = await out.copyPages(doc, indices)
    copied.set(source.id, new Map(indices.map((index, i) => [index, result[i]])))
  }

  for (const page of pages) {
    const copy = copied.get(page.sourceId)?.get(page.index)
    if (!copy) continue
    if (page.rotation % 360) copy.setRotation(degrees((copy.getRotation().angle + page.rotation + 360) % 360))
    out.addPage(copy)
  }

  if (title) out.setTitle(title)
  out.setProducer('alanyeung.co PDF tool (pdf-lib)')
  out.setCreationDate(new Date())
  out.setModificationDate(new Date())
  return out.save()
}
