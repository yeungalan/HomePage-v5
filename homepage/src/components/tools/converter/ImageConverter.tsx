'use client'

import { Icon } from '@iconify/react'
import type { FFmpeg } from '@ffmpeg/ffmpeg'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { downloadBlob, extensionOf, fileStamp, formatBytes, randomId } from '@/lib/tools/files'
import { createZip } from '@/lib/tools/zip'
import { Checkbox, DropZone, Field, Notice, ProgressBar, Select, ToolButton, ToolPanel } from '../ui'
import { loadFFmpeg, type LoadProgress } from './ffmpeg'
import {
  BROWSER_DECODED_INPUTS,
  DEFAULT_CONVERT_SETTINGS,
  INPUT_ACCEPT,
  OUTPUTS,
  OUTPUT_ORDER,
  buildArgs,
  outputName,
  settingsKey,
  type ConvertSettings,
  type OutputFormat,
} from './formats'

/**
 * Image converter: drop images in, pick a format, and ffmpeg.wasm converts
 * them one by one in a worker. Nothing leaves the browser.
 */

type Status = 'queued' | 'converting' | 'done' | 'error'

interface Item {
  id: string
  file: File
  ext: string
  /** Object URL of the source, for the thumbnail. */
  sourceUrl: string
  status: Status
  output?: { blob: Blob; url: string; name: string; key: string; format: OutputFormat }
  error?: string
  /** The settings it failed with, so it is retried only after they change. */
  errorKey?: string
}

const SETTINGS_KEY = 'tools.converter.settings'

/** The browser's own decoder, for inputs ffmpeg can't read (HEIC on Safari, AVIF, SVG). */
const decodeWithBrowser = async (file: File): Promise<Uint8Array | null> => {
  try {
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  } catch {
    return null
  }
}

/** The last ffmpeg log line that explains a failure. */
const explain = (logs: string[]): string => {
  const useful = logs.filter((line) => line.trim() && !/^\s*(built with|configuration:|lib\w+\s+\d)/.test(line))
  return useful.slice(-2).join(' · ').slice(0, 300) || 'ffmpeg error'
}

export const ImageConverter = () => {
  const t = useTranslation()
  const [settings, setSettings] = useState<ConvertSettings>(DEFAULT_CONVERT_SETTINGS)
  const [items, setItems] = useState<Item[]>([])
  const [running, setRunning] = useState(false)
  const [loading, setLoading] = useState<LoadProgress | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [zipping, setZipping] = useState(false)

  // The conversion loop reads the latest list and settings between awaits.
  const itemsRef = useRef(items)
  const settingsRef = useRef(settings)
  useEffect(() => {
    itemsRef.current = items
    settingsRef.current = settings
  }, [items, settings])
  const ffmpegRef = useRef<FFmpeg | null>(null)
  const unmounted = useRef(false)

  const needsWork = (item: Item, key: string) => {
    if (item.status === 'queued') return true
    if (item.status === 'done') return item.output?.key !== key
    if (item.status === 'error') return item.errorKey !== key
    return false
  }

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
      if (saved && typeof saved === 'object') setSettings((current) => ({ ...current, ...saved }))
    } catch {}
  }, [])

  const update = <K extends keyof ConvertSettings>(key: K, value: ConvertSettings[K]) => {
    setSettings((current) => {
      const next = { ...current, [key]: value }
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  }

  const patch = (id: string, changes: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...changes } : item)))

  const addFiles = useCallback((files: File[]) => {
    const images = files.filter((file) => file.size > 0)
    if (!images.length) return
    setItems((list) => [
      ...list,
      ...images.map((file) => ({
        id: randomId(),
        file,
        ext: extensionOf(file.name) || file.type.split('/')[1] || 'png',
        sourceUrl: URL.createObjectURL(file),
        status: 'queued' as const,
      })),
    ])
  }, [])

  // Paste images from the clipboard anywhere on the page.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
      if (!files.length) return
      event.preventDefault()
      addFiles(
        files.map((file) =>
          file.name && file.name !== 'image.png'
            ? file
            : new File([file], `pasted-${fileStamp()}.${file.type.split('/')[1] || 'png'}`, { type: file.type }),
        ),
      )
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [addFiles])

  // Free everything when leaving the page.
  useEffect(() => {
    unmounted.current = false
    return () => {
      unmounted.current = true
      ffmpegRef.current?.terminate()
      itemsRef.current.forEach((item) => {
        URL.revokeObjectURL(item.sourceUrl)
        if (item.output) URL.revokeObjectURL(item.output.url)
      })
    }
  }, [])

  const ensureFFmpeg = async () => {
    if (ffmpegRef.current) return ffmpegRef.current
    setLoadError(null)
    setLoading({ loaded: 0, total: 0 })
    try {
      const ffmpeg = await loadFFmpeg((progress) => !unmounted.current && setLoading(progress))
      ffmpegRef.current = ffmpeg
      return ffmpeg
    } finally {
      if (!unmounted.current) setLoading(null)
    }
  }

  const convertOne = async (ffmpeg: FFmpeg, item: Item, current: ConvertSettings) => {
    const key = settingsKey(current)
    let data: Uint8Array = new Uint8Array(await item.file.arrayBuffer())
    let ext = item.ext
    const browserDecoded = BROWSER_DECODED_INPUTS.has(ext)
    if (browserDecoded) {
      const decoded = await decodeWithBrowser(item.file)
      if (!decoded) throw new Error(t('tools.converter.errorUnsupportedInput', { ext: ext.toUpperCase() }))
      data = decoded
      ext = 'png'
    }

    const run = async (bytes: Uint8Array, inputExt: string) => {
      const input = `in-${item.id}.${inputExt}`
      const output = `out-${item.id}.${OUTPUTS[current.format].ext}`
      const logs: string[] = []
      const onLog = ({ message }: { message: string }) => logs.push(message)
      ffmpeg.on('log', onLog)
      try {
        await ffmpeg.writeFile(input, bytes)
        const code = await ffmpeg.exec(buildArgs(input, output, inputExt, current))
        if (code !== 0) throw new Error(explain(logs))
        const result = await ffmpeg.readFile(output)
        if (typeof result === 'string' || result.length === 0) throw new Error(explain(logs))
        return result
      } finally {
        ffmpeg.off('log', onLog)
        await ffmpeg.deleteFile(input).catch(() => {})
        await ffmpeg.deleteFile(output).catch(() => {})
      }
    }

    let result: Uint8Array
    try {
      result = await run(data, ext)
    } catch (err) {
      // ffmpeg couldn't read it; the browser may (e.g. an odd JPEG variant).
      const decoded = browserDecoded ? null : await decodeWithBrowser(item.file)
      if (!decoded) throw err
      result = await run(decoded, 'png')
    }

    const spec = OUTPUTS[current.format]
    const blob = new Blob([result as BlobPart], { type: spec.mime })
    return { blob, url: URL.createObjectURL(blob), name: outputName(item.file.name, current.format), key, format: current.format }
  }

  const convertAll = async () => {
    if (running) return
    setRunning(true)
    try {
      let ffmpeg: FFmpeg
      try {
        ffmpeg = await ensureFFmpeg()
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : String(err))
        return
      }
      // Keep going until nothing is left to do, so files dropped meanwhile are
      // included. `handled` guards against a render that hasn't landed yet.
      const handled = new Map<string, string>()
      for (;;) {
        if (unmounted.current) return
        const current = settingsRef.current
        const key = settingsKey(current)
        const next = itemsRef.current.find((item) => handled.get(item.id) !== key && needsWork(item, key))
        if (!next) break
        handled.set(next.id, key)
        patch(next.id, { status: 'converting', error: undefined })
        try {
          const output = await convertOne(ffmpeg, next, current)
          if (next.output) URL.revokeObjectURL(next.output.url)
          if (unmounted.current) return URL.revokeObjectURL(output.url)
          patch(next.id, { status: 'done', output })
        } catch (err) {
          patch(next.id, { status: 'error', errorKey: key, error: err instanceof Error ? err.message : String(err) })
        }
        // Let React commit (and the ref catch up) before picking the next item.
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      if (!unmounted.current) setRunning(false)
    }
  }

  const remove = (id: string) => {
    setItems((list) => {
      const target = list.find((item) => item.id === id)
      if (target) {
        URL.revokeObjectURL(target.sourceUrl)
        if (target.output) URL.revokeObjectURL(target.output.url)
      }
      return list.filter((item) => item.id !== id)
    })
  }

  const clear = () => {
    items.forEach((item) => {
      URL.revokeObjectURL(item.sourceUrl)
      if (item.output) URL.revokeObjectURL(item.output.url)
    })
    setItems([])
  }

  const key = settingsKey(settings)
  const pending = items.filter((item) => needsWork(item, key)).length
  const finished = items.filter((item) => item.status === 'done' && item.output)
  const spec = OUTPUTS[settings.format]

  const downloadAll = async () => {
    if (finished.length === 1) return downloadBlob(finished[0].output!.blob, finished[0].output!.name)
    setZipping(true)
    try {
      const zip = await createZip(finished.map((item) => ({ name: item.output!.name, data: item.output!.blob })))
      downloadBlob(zip, `converted-images-${fileStamp()}.zip`)
    } finally {
      setZipping(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <DropZone
          onFiles={addFiles}
          accept={INPUT_ACCEPT}
          multiple
          label={t('tools.converter.dropLabel')}
          className={items.length ? 'py-6' : 'min-h-64 py-12'}
        >
          <Icon icon="mingcute:pic-2-line" className="text-4xl text-gray-400 dark:text-zinc-500" aria-hidden />
          <p className="font-medium text-gray-800 dark:text-gray-200">{t('tools.converter.dropTitle')}</p>
          <p className="text-sm">{t('tools.converter.dropHint')}</p>
        </DropZone>

        {loading && (
          <ToolPanel>
            <p className="mb-2 text-sm text-gray-700 dark:text-gray-300">
              {t('tools.converter.loadingCore')}
              {loading.total > 0 && (
                <span className="ml-2 tabular-nums text-gray-500">
                  {formatBytes(loading.loaded)} / {formatBytes(loading.total)}
                </span>
              )}
            </p>
            <ProgressBar value={loading.total ? loading.loaded / loading.total : null} label={t('tools.converter.loadingCore')} />
          </ToolPanel>
        )}
        {loadError && <Notice tone="error">{t('tools.converter.errorLoad', { message: loadError })}</Notice>}

        {items.length > 0 && (
          <ToolPanel
            title={t('tools.converter.queue', { count: items.length })}
            icon="mingcute:list-check-line"
            actions={
              <ToolButton size="sm" variant="ghost" icon="mingcute:delete-2-line" onClick={clear} disabled={running}>
                {t('tools.converter.clear')}
              </ToolButton>
            }
          >
            <ul className="flex flex-col divide-y divide-gray-100 dark:divide-zinc-800">
              {items.map((item) => {
                const stale = item.status === 'done' && item.output?.key !== key
                const change = item.output ? item.output.blob.size / item.file.size - 1 : 0
                const thumb = item.output && OUTPUTS[item.output.format].previewable ? item.output.url : item.sourceUrl
                return (
                  <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#e5e7eb_0%_25%,#fff_0%_50%)] bg-[length:12px_12px] dark:bg-[repeating-conic-gradient(#27272a_0%_25%,#18181b_0%_50%)]">
                      <Icon icon="mingcute:pic-line" className="absolute text-xl text-gray-400" aria-hidden />
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={thumb}
                        alt=""
                        className="relative h-full w-full object-contain"
                        // Hidden when the browser can't show the format (TIFF, TGA…);
                        // shown again once a previewable output replaces it.
                        onError={(event) => (event.currentTarget.style.visibility = 'hidden')}
                        onLoad={(event) => (event.currentTarget.style.visibility = 'visible')}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100" title={item.file.name}>
                        {item.output && !stale ? item.output.name : item.file.name}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-gray-400">
                        <span className="tabular-nums">{formatBytes(item.file.size)}</span>
                        {item.output && (
                          <>
                            <Icon icon="mingcute:arrow-right-line" aria-hidden />
                            <span className="tabular-nums">{formatBytes(item.output.blob.size)}</span>
                            <span
                              className={clsxm(
                                'tabular-nums',
                                change <= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400',
                              )}
                            >
                              {change > 0 ? '+' : '−'}
                              {Math.abs(Math.round(change * 100))}%
                            </span>
                          </>
                        )}
                        {item.status === 'converting' && (
                          <span className="inline-flex items-center gap-1 text-accent">
                            <Icon icon="mingcute:loading-line" className="animate-spin" aria-hidden />
                            {t('tools.converter.converting')}
                          </span>
                        )}
                        {item.status === 'queued' && <span>{t('tools.converter.queued')}</span>}
                        {stale && <span className="text-amber-600 dark:text-amber-400">{t('tools.converter.stale')}</span>}
                      </p>
                      {item.status === 'error' && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-red-600 dark:text-red-400">
                          {t('tools.converter.failed', { message: item.error ?? '' })}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.output && (
                        <ToolButton
                          size="sm"
                          variant="secondary"
                          icon="mingcute:download-2-line"
                          onClick={() => downloadBlob(item.output!.blob, item.output!.name)}
                          aria-label={t('tools.converter.downloadFile', { name: item.output.name })}
                        >
                          <span className="hidden sm:inline">{t('tools.download')}</span>
                        </ToolButton>
                      )}
                      <ToolButton
                        size="sm"
                        variant="ghost"
                        icon="mingcute:close-line"
                        onClick={() => remove(item.id)}
                        disabled={item.status === 'converting'}
                        aria-label={t('tools.converter.removeFile', { name: item.file.name })}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </ToolPanel>
        )}
      </div>

      <div className="flex flex-col gap-4 self-start lg:sticky lg:top-24">
        <ToolPanel title={t('tools.settings')} icon="mingcute:settings-3-line">
          <div className="flex flex-col gap-4">
            <Field label={t('tools.converter.outputFormat')} htmlFor="conv-format">
              <Select
                id="conv-format"
                value={settings.format}
                onChange={(event) => update('format', event.target.value as OutputFormat)}
              >
                {OUTPUT_ORDER.map((format) => (
                  <option key={format} value={format}>
                    {OUTPUTS[format].label} (.{OUTPUTS[format].ext})
                  </option>
                ))}
              </Select>
            </Field>

            {settings.format === 'webp' && (
              <Checkbox
                checked={settings.lossless}
                onChange={(value) => update('lossless', value)}
                label={t('tools.converter.lossless')}
              />
            )}

            {spec.lossy && !(settings.format === 'webp' && settings.lossless) && (
              <Field label={`${t('tools.converter.quality')}: ${settings.quality}`} htmlFor="conv-quality">
                <input
                  id="conv-quality"
                  type="range"
                  min={1}
                  max={100}
                  value={settings.quality}
                  onChange={(event) => update('quality', Number(event.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </Field>
            )}

            {!spec.alpha && (
              <Field label={t('tools.converter.background')} htmlFor="conv-bg" hint={t('tools.converter.backgroundHint')}>
                <div className="flex items-center gap-2">
                  <input
                    id="conv-bg"
                    type="color"
                    value={settings.background}
                    onChange={(event) => update('background', event.target.value)}
                    className="h-9 w-12 cursor-pointer rounded-md border border-gray-300 bg-transparent dark:border-zinc-700"
                  />
                  <span className="font-mono text-xs text-gray-500">{settings.background}</span>
                </div>
              </Field>
            )}

            <Field
              label={t('tools.converter.resize')}
              hint={settings.format === 'ico' ? t('tools.converter.icoHint') : t('tools.converter.resizeHint')}
            >
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder={t('tools.converter.width')}
                  aria-label={t('tools.converter.maxWidth')}
                  value={settings.maxWidth || ''}
                  onChange={(event) => update('maxWidth', Math.max(0, Math.floor(Number(event.target.value) || 0)))}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100"
                />
                <span className="text-gray-400">×</span>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder={t('tools.converter.height')}
                  aria-label={t('tools.converter.maxHeight')}
                  value={settings.maxHeight || ''}
                  onChange={(event) => update('maxHeight', Math.max(0, Math.floor(Number(event.target.value) || 0)))}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100"
                />
              </div>
            </Field>

            {(settings.format === 'gif' || settings.format === 'webp') && (
              <Checkbox
                checked={settings.keepAnimation}
                onChange={(value) => update('keepAnimation', value)}
                label={t('tools.converter.keepAnimation')}
              />
            )}
          </div>
        </ToolPanel>

        <ToolButton
          variant="primary"
          icon={running ? 'mingcute:loading-line' : 'mingcute:transfer-3-line'}
          onClick={convertAll}
          disabled={running || pending === 0}
          className="py-2.5"
        >
          {running ? t('tools.converter.working') : t('tools.converter.convert', { count: pending })}
        </ToolButton>
        <ToolButton
          variant="secondary"
          icon={finished.length > 1 ? 'mingcute:file-zip-line' : 'mingcute:download-2-line'}
          onClick={downloadAll}
          disabled={finished.length === 0 || zipping}
        >
          {finished.length > 1 ? t('tools.converter.downloadZip', { count: finished.length }) : t('tools.download')}
        </ToolButton>
        <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.converter.coreNote')}</p>
      </div>
    </div>
  )
}
