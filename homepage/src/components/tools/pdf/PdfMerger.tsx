'use client'

import { Icon } from '@/components/tools/Icon'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { DragEvent, KeyboardEvent, MouseEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { baseName, downloadBlob, formatBytes, randomId } from '@/lib/tools/files'
import { DropZone, Field, Notice, Segmented, ToolButton, ToolPanel } from '../ui'
import { EncryptedPdfError, buildPdf, inspectPdf, type OutputPage } from './merge'
import { openPreview, renderThumbnail } from './pdfjs'
import { useDragSort } from './useDragSort'

/**
 * PDF merge and reorder: drop PDFs in, arrange their pages (drag, move,
 * rotate, delete), and download them as one file. pdf-lib builds the output,
 * pdf.js draws the thumbnails; both are plain JavaScript running in the page.
 */

const FILE_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316']
/** Longer side of a rendered thumbnail, in CSS pixels (sharp at the largest tile size). */
const THUMB_SIZE = 360

type TileSize = 's' | 'm' | 'l'
const GRID_COLUMNS: Record<TileSize, string> = {
  s: 'grid-cols-3 sm:grid-cols-4 xl:grid-cols-6',
  m: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4',
  l: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3',
}
const SIZE_KEY = 'tools.pdf.tileSize'

interface PdfFile {
  id: string
  name: string
  size: number
  color: string
  bytes: Uint8Array
  pageCount: number
  status: 'loading' | 'ready' | 'error'
  error?: string
}

interface Page {
  key: string
  fileId: string
  index: number
  rotation: number
}

const thumbKey = (fileId: string, index: number) => `${fileId}:${index}`

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)

export const PdfMerger = () => {
  const t = useTranslation()
  const [files, setFiles] = useState<PdfFile[]>([])
  const [pages, setPages] = useState<Page[]>([])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [previewFailed, setPreviewFailed] = useState<Record<string, string>>({})
  const [tileSize, setTileSize] = useState<TileSize>('m')
  const [outputName, setOutputName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [building, setBuilding] = useState(false)
  const [message, setMessage] = useState<{ tone: 'info' | 'warning' | 'error'; text: string } | null>(null)

  /** pdf.js documents for thumbnails, by file id. */
  const previews = useRef(new Map<string, PDFDocumentProxy>())
  const grid = useRef<HTMLOListElement>(null)

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIZE_KEY)
      if (saved === 's' || saved === 'm' || saved === 'l') setTileSize(saved)
    } catch {}
  }, [])
  const changeTileSize = (size: TileSize) => {
    setTileSize(size)
    try {
      localStorage.setItem(SIZE_KEY, size)
    } catch {}
  }
  const thumbsRef = useRef(thumbs)
  useEffect(() => {
    thumbsRef.current = thumbs
  }, [thumbs])

  // Free previews and thumbnails when leaving the page.
  useEffect(() => {
    const docs = previews.current
    return () => {
      docs.forEach((doc) => doc.loadingTask.destroy())
      docs.clear()
      Object.values(thumbsRef.current).forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  const fileById = new Map(files.map((file) => [file.id, file]))
  const readyFiles = files.filter((file) => file.status === 'ready')

  // The suggested output name follows the files until it is edited.
  const suggestedName =
    readyFiles.length === 1 ? `${baseName(readyFiles[0].name)}-edited.pdf` : readyFiles.length ? 'merged.pdf' : ''
  const name = nameTouched ? outputName : suggestedName

  // ---------------------------------------------------------------------------
  // Adding and removing files

  const addFiles = async (incoming: File[]) => {
    const pdfs = incoming.filter(isPdf)
    if (pdfs.length < incoming.length) setMessage({ tone: 'warning', text: t('tools.pdf.notPdf') })
    else setMessage(null)
    for (const file of pdfs) {
      const id = randomId()
      const color = FILE_COLORS[(files.length + pdfs.indexOf(file)) % FILE_COLORS.length]
      const bytes = new Uint8Array(await file.arrayBuffer())
      setFiles((list) => [...list, { id, name: file.name, size: file.size, color, bytes, pageCount: 0, status: 'loading' }])
      try {
        const { pageCount } = await inspectPdf(bytes)
        setFiles((list) => list.map((entry) => (entry.id === id ? { ...entry, pageCount, status: 'ready' } : entry)))
        setPages((list) => [
          ...list,
          ...Array.from({ length: pageCount }, (_, index) => ({ key: randomId(), fileId: id, index, rotation: 0 })),
        ])
        renderThumbnails(id, bytes, pageCount)
      } catch (error) {
        const text =
          error instanceof EncryptedPdfError
            ? t('tools.pdf.errorEncrypted')
            : t('tools.pdf.errorRead', { message: error instanceof Error ? error.message : String(error) })
        setFiles((list) => list.map((entry) => (entry.id === id ? { ...entry, status: 'error', error: text } : entry)))
      }
    }
  }

  /** Draw a file's thumbnails one after another, stopping if it is removed. */
  const renderThumbnails = async (fileId: string, bytes: Uint8Array, pageCount: number) => {
    let doc: PDFDocumentProxy
    try {
      doc = await openPreview(bytes)
    } catch (error) {
      // No thumbnails; the pages still merge fine. Say why instead of spinning.
      setPreviewFailed((map) => ({ ...map, [fileId]: error instanceof Error ? error.message : String(error) }))
      return
    }
    previews.current.set(fileId, doc)
    for (let index = 0; index < pageCount; index++) {
      if (previews.current.get(fileId) !== doc) return
      try {
        const blob = await renderThumbnail(doc, index + 1, THUMB_SIZE)
        if (previews.current.get(fileId) !== doc) return
        const url = URL.createObjectURL(blob)
        setThumbs((map) => ({ ...map, [thumbKey(fileId, index)]: url }))
      } catch {
        // Leave this page without a preview (it shows its number instead).
        setThumbs((map) => ({ ...map, [thumbKey(fileId, index)]: '' }))
      }
    }
  }

  const removeFile = (fileId: string) => {
    previews.current.get(fileId)?.loadingTask.destroy()
    previews.current.delete(fileId)
    setFiles((list) => list.filter((file) => file.id !== fileId))
    setPages((list) => list.filter((page) => page.fileId !== fileId))
    setThumbs((map) => {
      const next = { ...map }
      for (const key of Object.keys(next)) {
        if (key.startsWith(`${fileId}:`)) {
          if (next[key]) URL.revokeObjectURL(next[key])
          delete next[key]
        }
      }
      return next
    })
    setPreviewFailed((map) => {
      const next = { ...map }
      delete next[fileId]
      return next
    })
  }

  const clearAll = () => {
    files.forEach((file) => removeFile(file.id))
    setSelected(new Set())
    setMessage(null)
  }

  /** Move a file's pages, as one block, before or after the neighbouring file's. */
  const moveFile = (fileId: string, step: -1 | 1) => {
    const order = files.map((file) => file.id)
    const at = order.indexOf(fileId)
    const to = at + step
    if (to < 0 || to >= order.length) return
    ;[order[at], order[to]] = [order[to], order[at]]
    setFiles((list) => order.map((id) => list.find((file) => file.id === id)!))
    setPages((list) => order.flatMap((id) => list.filter((page) => page.fileId === id)))
  }

  // ---------------------------------------------------------------------------
  // Page operations

  const keysToActOn = (key?: string) => (key && !selected.has(key) ? [key] : [...selected])

  const rotate = (keys: string[], degrees: number) =>
    setPages((list) =>
      list.map((page) => (keys.includes(page.key) ? { ...page, rotation: (page.rotation + degrees + 360) % 360 } : page)),
    )

  const remove = (keys: string[]) => {
    setPages((list) => list.filter((page) => !keys.includes(page.key)))
    setSelected((set) => new Set([...set].filter((key) => !keys.includes(key))))
  }

  /** Move pages (keeping their relative order) so they start at `target` in the current list. */
  const moveTo = (keys: string[], target: number) =>
    setPages((list) => {
      const moving = list.filter((page) => keys.includes(page.key))
      const before = list.slice(0, target).filter((page) => !keys.includes(page.key)).length
      const rest = list.filter((page) => !keys.includes(page.key))
      return [...rest.slice(0, before), ...moving, ...rest.slice(before)]
    })

  const moveBy = (key: string, step: -1 | 1) => {
    const at = pages.findIndex((page) => page.key === key)
    const to = at + step
    if (to < 0 || to >= pages.length) return
    setPages((list) => {
      const next = [...list]
      ;[next[at], next[to]] = [next[to], next[at]]
      return next
    })
  }

  const sortByFile = () =>
    setPages((list) =>
      files.flatMap((file) => list.filter((page) => page.fileId === file.id).sort((a, b) => a.index - b.index)),
    )

  const toggleSelect = (key: string, event: MouseEvent | KeyboardEvent) => {
    if (event.shiftKey && anchor) {
      const a = pages.findIndex((page) => page.key === anchor)
      const b = pages.findIndex((page) => page.key === key)
      if (a !== -1 && b !== -1) {
        const range = pages.slice(Math.min(a, b), Math.max(a, b) + 1).map((page) => page.key)
        setSelected((set) => new Set([...set, ...range]))
        return
      }
    }
    setAnchor(key)
    setSelected((set) => {
      const next = new Set(set)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // ---------------------------------------------------------------------------
  // Dragging pages (pointer events: mouse, touch and pen alike)

  const { drag, onPointerDown, consumeClick } = useDragSort({
    grid,
    // Dragging a selected page moves the whole selection, in page order.
    keysFor: (key) =>
      selected.has(key) ? pages.filter((page) => selected.has(page.key)).map((page) => page.key) : [key],
    onDrop: (keys, index) => moveTo(keys, index),
  })
  const dropIndex = drag?.dropIndex ?? null

  // Files dragged in from the desktop can be dropped anywhere on the grid.
  const onGridDragOver = (event: DragEvent) => {
    if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
  }
  const onGridDrop = (event: DragEvent) => {
    if (!event.dataTransfer.files.length) return
    event.preventDefault()
    addFiles(Array.from(event.dataTransfer.files))
  }

  // ---------------------------------------------------------------------------
  // Output

  const download = async (subset?: Page[]) => {
    const list = subset ?? pages
    if (!list.length) return
    setBuilding(true)
    setMessage(null)
    try {
      const output: OutputPage[] = list.map((page) => ({ sourceId: page.fileId, index: page.index, rotation: page.rotation }))
      const used = new Set(list.map((page) => page.fileId))
      const sources = readyFiles.filter((file) => used.has(file.id)).map((file) => ({ id: file.id, bytes: file.bytes }))
      let fileName = (subset ? `${baseName(name || 'pages.pdf')}-selected.pdf` : name || 'merged.pdf').trim()
      if (!/\.pdf$/i.test(fileName)) fileName += '.pdf'
      const bytes = await buildPdf(sources, output, baseName(fileName))
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
      downloadBlob(blob, fileName)
      setMessage({ tone: 'info', text: t('tools.pdf.saved', { name: fileName, pages: list.length, size: formatBytes(blob.size) }) })
    } catch (error) {
      setMessage({ tone: 'error', text: t('tools.pdf.errorBuild', { message: error instanceof Error ? error.message : String(error) }) })
    } finally {
      setBuilding(false)
    }
  }

  const selectedPages = pages.filter((page) => selected.has(page.key))

  // ---------------------------------------------------------------------------

  const tileButton = (label: string, icon: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      className="flex size-6 items-center justify-center rounded-md bg-white/95 text-gray-700 shadow ring-1 ring-black/5 hover:bg-white hover:text-gray-950 disabled:opacity-30 dark:bg-zinc-800/95 dark:text-gray-200 dark:hover:bg-zinc-700"
    >
      <Icon icon={icon} className="text-sm" aria-hidden />
    </button>
  )

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <DropZone
          onFiles={addFiles}
          accept="application/pdf,.pdf"
          multiple
          label={t('tools.pdf.dropLabel')}
          className={files.length ? 'py-5' : 'min-h-64 py-12'}
        >
          <Icon icon="mingcute:pdf-line" className="text-4xl text-gray-400 dark:text-zinc-500" aria-hidden />
          <p className="font-medium text-gray-800 dark:text-gray-200">
            {files.length ? t('tools.pdf.dropMore') : t('tools.pdf.dropTitle')}
          </p>
          {!files.length && <p className="text-sm">{t('tools.pdf.dropHint')}</p>}
        </DropZone>

        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {Object.keys(previewFailed).length > 0 && (
          <Notice tone="warning">
            {t('tools.pdf.previewFailed', { message: Object.values(previewFailed)[0] })}
          </Notice>
        )}

        {pages.length > 0 && (
          <ToolPanel>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm text-gray-700 dark:text-gray-300">
                {selected.size
                  ? t('tools.pdf.selectedCount', { count: selected.size, total: pages.length })
                  : t('tools.pdf.pageCount', { count: pages.length, files: readyFiles.length })}
              </p>
              {selected.size > 0 ? (
                <>
                  <ToolButton size="sm" variant="ghost" icon="mingcute:anticlockwise-line" onClick={() => rotate([...selected], -90)}>
                    {t('tools.pdf.rotateLeft')}
                  </ToolButton>
                  <ToolButton size="sm" variant="ghost" icon="mingcute:clockwise-line" onClick={() => rotate([...selected], 90)}>
                    {t('tools.pdf.rotateRight')}
                  </ToolButton>
                  <ToolButton size="sm" variant="ghost" icon="mingcute:delete-2-line" onClick={() => remove([...selected])}>
                    {t('tools.delete')}
                  </ToolButton>
                  <ToolButton size="sm" variant="ghost" icon="mingcute:close-line" onClick={() => setSelected(new Set())}>
                    {t('tools.pdf.clearSelection')}
                  </ToolButton>
                </>
              ) : (
                <>
                  <ToolButton
                    size="sm"
                    variant="ghost"
                    icon="mingcute:check-circle-line"
                    onClick={() => setSelected(new Set(pages.map((page) => page.key)))}
                  >
                    {t('tools.pdf.selectAll')}
                  </ToolButton>
                  <ToolButton size="sm" variant="ghost" icon="mingcute:sort-descending-line" onClick={() => setPages((list) => [...list].reverse())}>
                    {t('tools.pdf.reverse')}
                  </ToolButton>
                  <ToolButton size="sm" variant="ghost" icon="mingcute:sort-ascending-line" onClick={sortByFile}>
                    {t('tools.pdf.originalOrder')}
                  </ToolButton>
                </>
              )}
              <Segmented
                size="sm"
                label={t('tools.pdf.previewSize')}
                value={tileSize}
                onChange={changeTileSize}
                options={[
                  { value: 's', label: 'S', title: t('tools.pdf.sizeSmall') },
                  { value: 'm', label: 'M', title: t('tools.pdf.sizeMedium') },
                  { value: 'l', label: 'L', title: t('tools.pdf.sizeLarge') },
                ]}
              />
            </div>

            <ol
              ref={grid}
              role="listbox"
              aria-multiselectable
              className={clsxm('grid gap-4', GRID_COLUMNS[tileSize])}
              aria-label={t('tools.pdf.pagesLabel')}
              onDragOver={onGridDragOver}
              onDrop={onGridDrop}
            >
              {pages.map((page, position) => {
                const file = fileById.get(page.fileId)
                const thumb = thumbs[thumbKey(page.fileId, page.index)]
                const isSelected = selected.has(page.key)
                const isDragged = drag?.keys.includes(page.key)
                const previewBroken = thumb === '' || previewFailed[page.fileId] !== undefined
                const label = t('tools.pdf.pageLabel', { page: page.index + 1, file: file?.name ?? '' })
                return (
                  <li
                    key={page.key}
                    data-sort-key={page.key}
                    role="option"
                    tabIndex={0}
                    aria-label={`${position + 1}. ${label}`}
                    aria-selected={isSelected}
                    data-page={`${file?.name}#${page.index + 1}`}
                    onPointerDown={onPointerDown(page.key)}
                    onClick={(event) => {
                      if (consumeClick()) return
                      toggleSelect(page.key, event)
                    }}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return
                      if (event.key === ' ' || event.key === 'Enter') {
                        event.preventDefault()
                        toggleSelect(page.key, event)
                      } else if (event.altKey && event.key === 'ArrowLeft') {
                        event.preventDefault()
                        moveBy(page.key, -1)
                      } else if (event.altKey && event.key === 'ArrowRight') {
                        event.preventDefault()
                        moveBy(page.key, 1)
                      } else if (event.key === 'Delete' || event.key === 'Backspace') {
                        event.preventDefault()
                        remove(keysToActOn(page.key))
                      } else if (event.key.toLowerCase() === 'r') {
                        rotate(keysToActOn(page.key), event.shiftKey ? -90 : 90)
                      }
                    }}
                    className={clsxm(
                      'group relative flex touch-manipulation select-none flex-col gap-1.5 rounded-xl outline-none [-webkit-touch-callout:none]',
                      'focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900',
                      drag ? 'cursor-grabbing' : 'cursor-grab',
                      isDragged && 'opacity-30',
                    )}
                  >
                    {dropIndex === position && (
                      <span className="absolute -left-2.5 top-0 bottom-7 z-10 w-1.5 rounded-full bg-accent shadow-[0_0_0_3px_rgba(51,166,184,0.25)]" aria-hidden />
                    )}
                    {dropIndex === pages.length && position === pages.length - 1 && (
                      <span className="absolute -right-2.5 top-0 bottom-7 z-10 w-1.5 rounded-full bg-accent shadow-[0_0_0_3px_rgba(51,166,184,0.25)]" aria-hidden />
                    )}
                    <div
                      className={clsxm(
                        'relative aspect-square overflow-hidden rounded-xl border bg-gray-100 transition dark:bg-zinc-800',
                        isSelected
                          ? 'border-accent ring-2 ring-accent'
                          : 'border-gray-200 group-hover:border-gray-300 dark:border-zinc-700 dark:group-hover:border-zinc-600',
                      )}
                    >
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb}
                          alt=""
                          draggable={false}
                          className="pointer-events-none absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] object-contain drop-shadow transition-transform select-none"
                          style={{ transform: `rotate(${page.rotation}deg)` }}
                        />
                      ) : (
                        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-gray-400 dark:text-zinc-500">
                          {previewBroken ? (
                            <Icon icon="mingcute:file-line" className="text-3xl" aria-hidden />
                          ) : (
                            <Icon icon="mingcute:loading-line" className="animate-spin text-xl" aria-hidden />
                          )}
                          <span className="text-sm font-medium tabular-nums">{t('tools.pdf.pageShort', { page: page.index + 1 })}</span>
                        </span>
                      )}
                      <span className="absolute left-2 top-2 flex items-center gap-1">
                        <span className="rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                          {position + 1}
                        </span>
                        {isSelected && (
                          <span className="flex size-5 items-center justify-center rounded-full bg-accent text-white">
                            <Icon icon="mingcute:check-line" className="text-xs" aria-hidden />
                          </span>
                        )}
                      </span>
                      {/* Drag handle: starts a drag at once, also on touch screens. */}
                      <span
                        data-drag-handle
                        title={t('tools.pdf.dragHandle')}
                        className="absolute right-1.5 top-1.5 flex size-7 cursor-grab touch-none items-center justify-center rounded-md bg-white/90 text-gray-500 shadow ring-1 ring-black/5 dark:bg-zinc-800/90 dark:text-gray-300"
                      >
                        <Icon icon="mingcute:dot-grid-line" className="text-sm" aria-hidden />
                      </span>
                      <div className="absolute inset-x-1.5 bottom-1.5 flex justify-center gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                        {tileButton(t('tools.pdf.moveEarlier'), 'mingcute:left-line', () => moveBy(page.key, -1), position === 0)}
                        {tileButton(t('tools.pdf.rotateLeft'), 'mingcute:anticlockwise-line', () => rotate([page.key], -90))}
                        {tileButton(t('tools.pdf.rotateRight'), 'mingcute:clockwise-line', () => rotate([page.key], 90))}
                        {tileButton(t('tools.delete'), 'mingcute:delete-2-line', () => remove([page.key]))}
                        {tileButton(t('tools.pdf.moveLater'), 'mingcute:right-line', () => moveBy(page.key, 1), position === pages.length - 1)}
                      </div>
                    </div>
                    <p className="flex items-center gap-1.5 px-0.5 text-xs text-gray-600 dark:text-gray-400">
                      <span className="shrink-0 font-medium text-gray-800 tabular-nums dark:text-gray-200">
                        {t('tools.pdf.pageShort', { page: page.index + 1 })}
                      </span>
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: file?.color }} aria-hidden />
                      <span className="truncate" title={file?.name}>
                        {file?.name}
                      </span>
                    </p>
                  </li>
                )
              })}
            </ol>
            <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">{t('tools.pdf.gridHint')}</p>
            {drag && (
              // What is being dragged follows the pointer.
              <div
                className="pointer-events-none fixed z-[1000] -translate-x-1/2 -translate-y-1/2"
                style={{ left: drag.x, top: drag.y }}
                aria-hidden
              >
                <div className="relative size-24 rotate-3 rounded-xl border-2 border-accent bg-white p-1.5 shadow-2xl dark:bg-zinc-800">
                  {(() => {
                    const first = pages.find((page) => page.key === drag.keys[0])
                    const src = first && thumbs[thumbKey(first.fileId, first.index)]
                    return src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={src}
                        alt=""
                        className="h-full w-full object-contain"
                        style={{ transform: `rotate(${first.rotation}deg)` }}
                      />
                    ) : (
                      <Icon icon="mingcute:file-line" className="h-full w-full p-4 text-gray-400" />
                    )
                  })()}
                  {drag.keys.length > 1 && (
                    <span className="absolute -right-2.5 -top-2.5 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-white shadow">
                      {drag.keys.length}
                    </span>
                  )}
                </div>
              </div>
            )}
          </ToolPanel>
        )}
      </div>

      <div className="flex flex-col gap-4 self-start lg:sticky lg:top-24">
        <ToolPanel
          title={t('tools.pdf.files')}
          icon="mingcute:file-line"
          actions={
            files.length > 0 && (
              <ToolButton size="sm" variant="ghost" icon="mingcute:delete-2-line" onClick={clearAll}>
                {t('tools.pdf.clearAll')}
              </ToolButton>
            )
          }
        >
          {files.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('tools.pdf.noFiles')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {files.map((file, i) => (
                <li key={file.id} className="flex items-start gap-2 rounded-lg border border-gray-100 p-2 dark:border-zinc-800">
                  <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: file.color }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100" title={file.name}>
                      {file.name}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {file.status === 'loading' && t('tools.pdf.reading')}
                      {file.status === 'ready' &&
                        `${t('tools.pdf.pages', { count: file.pageCount })} · ${formatBytes(file.size)}`}
                    </p>
                    {file.status === 'error' && <p className="text-xs text-red-600 dark:text-red-400">{file.error}</p>}
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      aria-label={t('tools.pdf.moveFileUp', { name: file.name })}
                      title={t('tools.pdf.moveFileUp', { name: file.name })}
                      disabled={i === 0 || file.status !== 'ready'}
                      onClick={() => moveFile(file.id, -1)}
                      className="rounded p-1 text-gray-400 hover:text-gray-900 disabled:opacity-30 dark:hover:text-gray-100"
                    >
                      <Icon icon="mingcute:up-line" aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={t('tools.pdf.moveFileDown', { name: file.name })}
                      title={t('tools.pdf.moveFileDown', { name: file.name })}
                      disabled={i === files.length - 1 || file.status !== 'ready'}
                      onClick={() => moveFile(file.id, 1)}
                      className="rounded p-1 text-gray-400 hover:text-gray-900 disabled:opacity-30 dark:hover:text-gray-100"
                    >
                      <Icon icon="mingcute:down-line" aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={t('tools.pdf.removeFile', { name: file.name })}
                      title={t('tools.pdf.removeFile', { name: file.name })}
                      onClick={() => removeFile(file.id)}
                      className="rounded p-1 text-gray-400 hover:text-red-600"
                    >
                      <Icon icon="mingcute:close-line" aria-hidden />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </ToolPanel>

        <ToolPanel title={t('tools.pdf.output')} icon="mingcute:file-export-line">
          <div className="flex flex-col gap-3">
            <Field label={t('tools.pdf.fileName')} htmlFor="pdf-name">
              <input
                id="pdf-name"
                value={name}
                placeholder="merged.pdf"
                onChange={(event) => {
                  setNameTouched(true)
                  setOutputName(event.target.value)
                }}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100"
              />
            </Field>
            <ToolButton
              variant="primary"
              icon={building ? 'mingcute:loading-line' : 'mingcute:download-2-line'}
              onClick={() => download()}
              disabled={building || pages.length === 0}
              className="py-2.5"
            >
              {building
                ? t('tools.pdf.building')
                : readyFiles.length > 1
                  ? t('tools.pdf.downloadMerged', { count: pages.length })
                  : t('tools.pdf.downloadPdf', { count: pages.length })}
            </ToolButton>
            <ToolButton
              icon="mingcute:file-more-line"
              onClick={() => download(selectedPages)}
              disabled={building || selectedPages.length === 0}
            >
              {t('tools.pdf.downloadSelected', { count: selectedPages.length })}
            </ToolButton>
            <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.pdf.outputHint')}</p>
          </div>
        </ToolPanel>
      </div>
    </div>
  )
}
