'use client'

import { Icon } from '@/components/tools/Icon'
import type { FFmpeg, FFFSType } from '@ffmpeg/ffmpeg'
import type { VideoCodec } from 'mediabunny'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { downloadBlob, extensionOf, fileStamp, formatBytes, randomId } from '@/lib/tools/files'
import { createZip } from '@/lib/tools/zip'
import { Checkbox, DropZone, Field, Notice, ProgressBar, Select, ToolButton, ToolPanel } from '../ui'
import { loadFFmpeg, resetFFmpeg, type LoadProgress } from './ffmpeg'
import { heifPreview, heifToPng, isHeif } from './heif'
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
import { TrimEditor } from './TrimEditor'
import {
  ANIMATION_FRAME_RATES,
  ANIMATION_RESOLUTIONS,
  CODEC_LABELS,
  DEFAULT_VIDEO_SETTINGS,
  FRAME_RATES,
  RESOLUTIONS,
  VIDEO_ACCEPT,
  VIDEO_FORMAT_GROUPS,
  VIDEO_OUTPUTS,
  VideoConvertError,
  buildVideoArgs,
  canFFmpegEncode,
  convertWithWebCodecs,
  encodableVideoCodecs,
  expectedDuration,
  formatDuration,
  isTrimmed,
  isVideoFile,
  probeVideo,
  videoOutputName,
  videoSettingsKey,
  type Trim,
  type VideoFormat,
  type VideoProbe,
  type VideoQuality,
  type VideoSettings,
} from './video'

/**
 * Image and video converter. Images go through ffmpeg.wasm; videos through
 * the browser's WebCodecs encoders where it can (see video.ts), else ffmpeg.
 * Files are converted one at a time, and nothing leaves the browser.
 */

type Status = 'queued' | 'converting' | 'done' | 'error'

interface Output {
  blob: Blob
  url: string
  name: string
  key: string
  /** How to show it in the thumbnail. */
  preview: 'image' | 'video' | null
}

interface Item {
  id: string
  file: File
  ext: string
  kind: 'image' | 'video'
  /** Object URL of the source, for the thumbnail. */
  sourceUrl: string
  /** A preview to show instead, for HEIC the browser can't show itself. */
  thumbUrl?: string
  status: Status
  output?: Output
  error?: string
  /** The settings it failed with, so it is retried only after they change. */
  errorKey?: string
  /** Videos: what's in the file (undefined while reading, null if unreadable here). */
  probe?: VideoProbe | null
  trim?: Trim
  /** 0–1 while converting; null when the engine doesn't report it. */
  progress?: number | null
  /** Something worth knowing about the result (the engine used, audio left out). */
  note?: string
}

const SETTINGS_KEY = 'tools.converter.settings'
const VIDEO_SETTINGS_KEY = 'tools.converter.video'
const ACCEPT = `${INPUT_ACCEPT},${VIDEO_ACCEPT}`

/** The browser's own decoder, for inputs ffmpeg can't read (AVIF, SVG, HEIC on Safari). */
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

/**
 * For inputs ffmpeg can't read: the browser's decoder, else, for HEIC and
 * HEIF (which only Safari reads), libheif. PNG bytes, or null when neither
 * applies; libheif's own errors are thrown, since they say more.
 */
const decodeOtherwise = async (file: File, ext: string): Promise<Uint8Array | null> =>
  (await decodeWithBrowser(file)) ?? ((await isHeif(file, ext)) ? heifToPng(file) : null)

/** Revoke an item's object URLs. */
const release = (item: Item) => {
  URL.revokeObjectURL(item.sourceUrl)
  if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl)
  if (item.output) URL.revokeObjectURL(item.output.url)
}

/** The last ffmpeg log line that explains a failure. */
const explain = (logs: string[]): string => {
  const useful = logs.filter((line) => line.trim() && !/^\s*(built with|configuration:|lib\w+\s+\d)/.test(line))
  return useful.slice(-2).join(' · ').slice(0, 300) || 'ffmpeg error'
}

const keyFor = (item: Item, settings: ConvertSettings, video: VideoSettings) =>
  item.kind === 'video' ? `v${videoSettingsKey(video, item.trim)}` : `i${settingsKey(settings)}`

const formatFps = (fps: number) => `${Number(fps.toFixed(2))} fps`

const loadSaved = <T extends object>(key: string, fallback: T): T => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    return saved && typeof saved === 'object' ? { ...fallback, ...saved } : fallback
  } catch {
    return fallback
  }
}

const save = (key: string, value: object) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

export const ImageConverter = () => {
  const t = useTranslation()
  const [settings, setSettings] = useState<ConvertSettings>(DEFAULT_CONVERT_SETTINGS)
  const [video, setVideo] = useState<VideoSettings>(DEFAULT_VIDEO_SETTINGS)
  const [items, setItems] = useState<Item[]>([])
  const [running, setRunning] = useState(false)
  const [loading, setLoading] = useState<LoadProgress | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [zipping, setZipping] = useState(false)
  const [trimOpen, setTrimOpen] = useState<string | null>(null)
  /** Video codecs WebCodecs can encode here; null until checked. */
  const [encodable, setEncodable] = useState<Set<VideoCodec> | null>(null)

  // The conversion loop reads the latest list and settings between awaits.
  const itemsRef = useRef(items)
  const settingsRef = useRef(settings)
  const videoRef = useRef(video)
  useEffect(() => {
    itemsRef.current = items
    settingsRef.current = settings
    videoRef.current = video
  }, [items, settings, video])
  const ffmpegRef = useRef<FFmpeg | null>(null)
  const unmounted = useRef(false)
  const stopRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  /** Last whole percent shown per item, so progress updates don't re-render on every frame. */
  const shownProgress = useRef(new Map<string, number>())

  const needsWork = (item: Item, key: string) => {
    if (item.status === 'queued') return true
    if (item.status === 'done') return item.output?.key !== key
    if (item.status === 'error') return item.errorKey !== key
    return false
  }

  useEffect(() => {
    setSettings(loadSaved(SETTINGS_KEY, DEFAULT_CONVERT_SETTINGS))
    setVideo(loadSaved(VIDEO_SETTINGS_KEY, DEFAULT_VIDEO_SETTINGS))
    encodableVideoCodecs()
      .then(setEncodable)
      .catch(() => setEncodable(new Set()))
  }, [])

  const update = <K extends keyof ConvertSettings>(key: K, value: ConvertSettings[K]) => {
    setSettings((current) => {
      const next = { ...current, [key]: value }
      save(SETTINGS_KEY, next)
      return next
    })
  }

  const updateVideo = <K extends keyof VideoSettings>(key: K, value: VideoSettings[K]) => {
    setVideo((current) => {
      const next = { ...current, [key]: value }
      // A codec the new container can't hold goes back to automatic.
      if (key === 'format' && next.codec !== 'auto' && !VIDEO_OUTPUTS[next.format].codecs.includes(next.codec)) next.codec = 'auto'
      save(VIDEO_SETTINGS_KEY, next)
      return next
    })
  }

  const patch = (id: string, changes: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...changes } : item)))

  const addFiles = useCallback((files: File[]) => {
    const added: Item[] = files
      .filter((file) => file.size > 0)
      .map((file) => {
        const ext = extensionOf(file.name) || file.type.split('/')[1] || 'png'
        const kind = isVideoFile(file, ext) ? 'video' : 'image'
        return {
          id: randomId(),
          file,
          ext,
          kind,
          sourceUrl: URL.createObjectURL(file),
          status: 'queued',
          ...(kind === 'video' ? { trim: { start: 0, end: null } } : {}),
        }
      })
    if (!added.length) return
    setItems((list) => [...list, ...added])
    // Read each video's tracks, one at a time.
    ;(async () => {
      for (const item of added.filter((entry) => entry.kind === 'video')) {
        const probe = await probeVideo(item.file).catch(() => null)
        if (unmounted.current) return
        setItems((list) => list.map((entry) => (entry.id === item.id ? { ...entry, probe } : entry)))
      }
    })()
    // Thumbnails for HEIC photos the browser can't show (all but Safari's).
    ;(async () => {
      for (const item of added.filter((entry) => entry.kind === 'image')) {
        if (!(await isHeif(item.file, item.ext).catch(() => false))) continue
        const thumbUrl = await heifPreview(item.file).catch(() => null)
        if (!thumbUrl) continue
        // Removed meanwhile, or the page left.
        if (unmounted.current || !itemsRef.current.some((entry) => entry.id === item.id)) {
          URL.revokeObjectURL(thumbUrl)
          if (unmounted.current) return
          continue
        }
        setItems((list) => list.map((entry) => (entry.id === item.id ? { ...entry, thumbUrl } : entry)))
      }
    })()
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
      abortRef.current?.abort()
      ffmpegRef.current?.terminate()
      resetFFmpeg()
      itemsRef.current.forEach(release)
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
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (!unmounted.current) setLoadError(message)
      throw new Error(t('tools.converter.errorLoad', { message }))
    } finally {
      if (!unmounted.current) setLoading(null)
    }
  }

  const reportProgress = (id: string, fraction: number | null) => {
    const percent = fraction === null ? -1 : Math.floor(Math.min(1, Math.max(0, fraction)) * 100)
    if (shownProgress.current.get(id) === percent) return
    shownProgress.current.set(id, percent)
    patch(id, { progress: fraction === null ? null : percent / 100 })
  }

  /** Run ffmpeg with logs collected; returns the output file's bytes. */
  const runFFmpeg = async (ffmpeg: FFmpeg, args: string[], output: string, onTime?: (seconds: number) => void) => {
    const logs: string[] = []
    const onLog = ({ message }: { message: string }) => logs.push(message)
    const onProgress = ({ time }: { time: number }) => onTime?.(time / 1e6)
    ffmpeg.on('log', onLog)
    ffmpeg.on('progress', onProgress)
    try {
      const code = await ffmpeg.exec(args)
      if (code !== 0) throw new Error(explain(logs))
      const result = await ffmpeg.readFile(output)
      if (typeof result === 'string' || result.length === 0) throw new Error(explain(logs))
      return result
    } finally {
      ffmpeg.off('log', onLog)
      ffmpeg.off('progress', onProgress)
      await ffmpeg.deleteFile(output).catch(() => {})
    }
  }

  const convertImage = async (item: Item, current: ConvertSettings): Promise<Omit<Output, 'key'>> => {
    const ffmpeg = await ensureFFmpeg()
    let data: Uint8Array = new Uint8Array(await item.file.arrayBuffer())
    let ext = item.ext
    const browserDecoded = BROWSER_DECODED_INPUTS.has(ext)
    if (browserDecoded) {
      const decoded = await decodeOtherwise(item.file, ext)
      if (!decoded) throw new Error(t('tools.converter.errorUnsupportedInput', { ext: ext.toUpperCase() }))
      data = decoded
      ext = 'png'
    }

    const run = async (bytes: Uint8Array, inputExt: string) => {
      const input = `in-${item.id}.${inputExt}`
      const output = `out-${item.id}.${OUTPUTS[current.format].ext}`
      try {
        await ffmpeg.writeFile(input, bytes)
        return await runFFmpeg(ffmpeg, buildArgs(input, output, inputExt, current), output)
      } finally {
        await ffmpeg.deleteFile(input).catch(() => {})
      }
    }

    let result: Uint8Array
    try {
      result = await run(data, ext)
    } catch (err) {
      // ffmpeg couldn't read it; the browser may (an odd JPEG variant), or
      // libheif, for a HEIC photo under another name.
      const decoded = browserDecoded || stopRef.current ? null : await decodeOtherwise(item.file, ext)
      if (!decoded) throw err
      result = await run(decoded, 'png')
    }

    const spec = OUTPUTS[current.format]
    const blob = new Blob([result as BlobPart], { type: spec.mime })
    return {
      blob,
      url: URL.createObjectURL(blob),
      name: outputName(item.file.name, current.format),
      preview: spec.previewable ? 'image' : null,
    }
  }

  const convertVideo = async (item: Item, current: VideoSettings, signal: AbortSignal) => {
    const spec = VIDEO_OUTPUTS[current.format]
    const probe = item.probe === undefined ? await probeVideo(item.file).catch(() => null) : item.probe
    const finish = (blob: Blob, note?: string) => ({
      output: {
        blob,
        url: URL.createObjectURL(blob),
        name: videoOutputName(item.file.name, current.format),
        preview: spec.kind === 'video' ? ('video' as const) : spec.kind === 'animation' ? ('image' as const) : null,
      },
      note,
    })

    // WebCodecs first, where it applies.
    let fallback = spec.kind === 'video' || current.format === 'm4a'
    if (probe) {
      const result = await convertWithWebCodecs(item.file, current, probe, item.trim, {
        onProgress: (fraction) => reportProgress(item.id, fraction),
        signal,
      })
      if (result.ok) return finish(result.blob)
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      if (result.reason === 'format') fallback = false
    }

    // ffmpeg.wasm: GIF, WebP and MP3, and whatever WebCodecs couldn't do.
    if (spec.kind === 'video' && current.codec !== 'auto' && !canFFmpegEncode(current.codec)) {
      throw new VideoConvertError('av1', t('tools.converter.errorNoEncoder', { codec: CODEC_LABELS[current.codec] }))
    }
    reportProgress(item.id, null)
    const ffmpeg = await ensureFFmpeg()
    // Mount the file instead of copying it into ffmpeg's memory: videos are big.
    const dir = `/in-${item.id}`
    const output = `out-${item.id}.${spec.ext}`
    await ffmpeg.createDir(dir)
    await ffmpeg.mount('WORKERFS' as FFFSType, { files: [item.file] }, dir)
    try {
      const duration = expectedDuration(probe, item.trim)
      const bytes = await runFFmpeg(ffmpeg, buildVideoArgs(`${dir}/${item.file.name}`, output, current, probe, item.trim), output, (seconds) => {
        if (duration && seconds > 0) reportProgress(item.id, seconds / duration)
      })
      return finish(new Blob([bytes as BlobPart], { type: spec.mime }), fallback ? t('tools.converter.viaFFmpeg') : undefined)
    } finally {
      await ffmpeg.unmount(dir).catch(() => {})
      await ffmpeg.deleteDir(dir).catch(() => {})
    }
  }

  const convertAll = async () => {
    if (running) return
    stopRef.current = false
    setRunning(true)
    try {
      // Keep going until nothing is left to do, so files dropped meanwhile are
      // included. `handled` guards against a render that hasn't landed yet.
      const handled = new Map<string, string>()
      for (;;) {
        if (unmounted.current || stopRef.current) return
        const current = settingsRef.current
        const currentVideo = videoRef.current
        const next = itemsRef.current.find((item) => {
          const key = keyFor(item, current, currentVideo)
          return handled.get(item.id) !== key && needsWork(item, key)
        })
        if (!next) break
        const key = keyFor(next, current, currentVideo)
        handled.set(next.id, key)
        shownProgress.current.delete(next.id)
        patch(next.id, { status: 'converting', error: undefined, progress: undefined, note: undefined })
        const controller = new AbortController()
        abortRef.current = controller
        try {
          const { output, note } =
            next.kind === 'video'
              ? await convertVideo(next, currentVideo, controller.signal)
              : { output: await convertImage(next, current), note: undefined }
          if (next.output) URL.revokeObjectURL(next.output.url)
          if (unmounted.current) return URL.revokeObjectURL(output.url)
          patch(next.id, { status: 'done', output: { ...output, key }, note, progress: undefined })
        } catch (err) {
          if (unmounted.current) return
          if (stopRef.current) {
            // Stopped: back to how it was before this run.
            patch(next.id, { status: next.output ? 'done' : 'queued', progress: undefined })
            return
          }
          patch(next.id, { status: 'error', errorKey: key, error: err instanceof Error ? err.message : String(err), progress: undefined })
        } finally {
          abortRef.current = null
        }
        // Let React commit (and the ref catch up) before picking the next item.
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      if (!unmounted.current) setRunning(false)
    }
  }

  /** Stop the file being converted (ffmpeg's worker is restarted) and the queue. */
  const stop = () => {
    stopRef.current = true
    abortRef.current?.abort()
    if (ffmpegRef.current && itemsRef.current.some((item) => item.status === 'converting')) {
      ffmpegRef.current.terminate()
      ffmpegRef.current = null
      resetFFmpeg()
    }
  }

  const remove = (id: string) => {
    setItems((list) => {
      const target = list.find((item) => item.id === id)
      if (target) release(target)
      return list.filter((item) => item.id !== id)
    })
  }

  const clear = () => {
    items.forEach(release)
    setItems([])
  }

  const pending = items.filter((item) => needsWork(item, keyFor(item, settings, video))).length
  const finished = items.filter((item) => item.status === 'done' && item.output)
  const spec = OUTPUTS[settings.format]
  const videoSpec = VIDEO_OUTPUTS[video.format]
  const hasImages = items.some((item) => item.kind === 'image')
  const hasVideos = items.some((item) => item.kind === 'video')

  const downloadAll = async () => {
    if (finished.length === 1) return downloadBlob(finished[0].output!.blob, finished[0].output!.name)
    setZipping(true)
    try {
      const zip = await createZip(finished.map((item) => ({ name: item.output!.name, data: item.output!.blob })))
      downloadBlob(zip, `converted-${fileStamp()}.zip`)
    } finally {
      setZipping(false)
    }
  }

  const describeProbe = (probe: VideoProbe) =>
    [
      `${probe.width} × ${probe.height}`,
      probe.duration ? formatDuration(probe.duration) : null,
      probe.videoCodec ? CODEC_LABELS[probe.videoCodec] : null,
      probe.fps ? formatFps(probe.fps) : null,
    ]
      .filter(Boolean)
      .join(' · ')

  // Every codec until the check has run (and in the pre-rendered HTML); then only those that can be encoded here.
  const codecOptions = videoSpec.codecs.filter((codec) => !encodable || canFFmpegEncode(codec) || encodable.has(codec))
  const qualityOptions: VideoQuality[] =
    videoSpec.kind === 'video' || video.format === 'm4a' ? ['original', 'high', 'medium', 'low'] : ['high', 'medium', 'low']
  const qualityValue = qualityOptions.includes(video.quality) ? video.quality : 'high'

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <DropZone
          onFiles={addFiles}
          accept={ACCEPT}
          multiple
          label={t('tools.converter.dropLabel')}
          className={items.length ? 'py-6' : 'min-h-64 py-12'}
        >
          <span className="flex items-center gap-2 text-4xl text-gray-400 dark:text-zinc-500">
            <Icon icon="mingcute:pic-2-line" aria-hidden />
            <Icon icon="mingcute:video-line" aria-hidden />
          </span>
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
                const stale = item.status === 'done' && item.output?.key !== keyFor(item, settings, video)
                const change = item.output ? item.output.blob.size / item.file.size - 1 : 0
                const isVideo = item.kind === 'video'
                const preview = item.output?.preview
                const thumbIsVideo = preview ? preview === 'video' : isVideo
                const thumbSrc = preview ? item.output!.url : (item.thumbUrl ?? item.sourceUrl)
                const converting = item.status === 'converting'
                return (
                  <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3">
                      <div className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#e5e7eb_0%_25%,#fff_0%_50%)] bg-[length:12px_12px] dark:bg-[repeating-conic-gradient(#27272a_0%_25%,#18181b_0%_50%)]">
                        <Icon
                          icon={item.output && !preview && isVideo ? 'mingcute:music-2-line' : isVideo ? 'mingcute:video-line' : 'mingcute:pic-line'}
                          className="absolute text-xl text-gray-400"
                          aria-hidden
                        />
                        {item.output && !preview && isVideo ? null : thumbIsVideo ? (
                          <video
                            key={thumbSrc}
                            src={`${thumbSrc}#t=0.1`}
                            muted
                            playsInline
                            preload="metadata"
                            className="relative h-full w-full bg-black object-contain"
                            onError={(event) => (event.currentTarget.style.visibility = 'hidden')}
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumbSrc}
                            alt=""
                            className="relative h-full w-full object-contain"
                            // Hidden when the browser can't show the format (TIFF, TGA…);
                            // shown again once a previewable output replaces it.
                            onError={(event) => (event.currentTarget.style.visibility = 'hidden')}
                            onLoad={(event) => (event.currentTarget.style.visibility = 'visible')}
                          />
                        )}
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
                          {isVideo && item.probe && <span className="tabular-nums">{describeProbe(item.probe)}</span>}
                          {isVideo && item.probe === undefined && <span>{t('tools.converter.reading')}</span>}
                          {isVideo && isTrimmed(item.trim) && (
                            <span className="inline-flex items-center gap-1 tabular-nums text-accent">
                              <Icon icon="mingcute:scissors-line" aria-hidden />
                              {formatDuration(item.trim!.start)}–{formatDuration(item.trim!.end ?? item.probe?.duration ?? NaN)}
                            </span>
                          )}
                          {converting && (
                            <span className="inline-flex items-center gap-1 text-accent">
                              <Icon icon="mingcute:loading-line" className="animate-spin" aria-hidden />
                              {t('tools.converter.converting')}
                              {typeof item.progress === 'number' && <span className="tabular-nums">{Math.round(item.progress * 100)}%</span>}
                            </span>
                          )}
                          {item.status === 'queued' && <span>{t('tools.converter.queued')}</span>}
                          {stale && <span className="text-amber-600 dark:text-amber-400">{t('tools.converter.stale')}</span>}
                        </p>
                        {converting && isVideo && (
                          <div className="mt-1.5">
                            <ProgressBar value={item.progress ?? null} label={t('tools.converter.converting')} />
                          </div>
                        )}
                        {item.note && item.status === 'done' && (
                          <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">{item.note}</p>
                        )}
                        {item.status === 'error' && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-red-600 dark:text-red-400">
                            {t('tools.converter.failed', { message: item.error ?? '' })}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {isVideo && (
                          <ToolButton
                            size="sm"
                            variant={trimOpen === item.id ? 'secondary' : 'ghost'}
                            icon="mingcute:scissors-line"
                            onClick={() => setTrimOpen((open) => (open === item.id ? null : item.id))}
                            aria-expanded={trimOpen === item.id}
                            aria-label={t('tools.converter.trimFile', { name: item.file.name })}
                            title={t('tools.converter.trim')}
                          >
                            <span className="hidden sm:inline">{t('tools.converter.trim')}</span>
                          </ToolButton>
                        )}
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
                          disabled={converting}
                          aria-label={t('tools.converter.removeFile', { name: item.file.name })}
                        />
                      </div>
                    </div>
                    {isVideo && trimOpen === item.id && (
                      <TrimEditor
                        file={item.file}
                        src={item.sourceUrl}
                        probe={item.probe}
                        trim={item.trim ?? { start: 0, end: null }}
                        disabled={converting}
                        onChange={(trim) => patch(item.id, { trim })}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </ToolPanel>
        )}
      </div>

      <div className="flex flex-col gap-4 self-start lg:sticky lg:top-24">
        {(hasImages || !items.length) && (
          <ToolPanel title={t('tools.converter.imageSettings')} icon="mingcute:pic-2-line">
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
        )}

        {(hasVideos || !items.length) && (
          <ToolPanel title={t('tools.converter.videoSettings')} icon="mingcute:video-line">
            <div className="flex flex-col gap-4">
              <Field label={t('tools.converter.videoFormat')} htmlFor="conv-video-format">
                <Select
                  id="conv-video-format"
                  value={video.format}
                  onChange={(event) => updateVideo('format', event.target.value as VideoFormat)}
                >
                  {VIDEO_FORMAT_GROUPS.map((group) => (
                    <optgroup key={group.kind} label={t(`tools.converter.group_${group.kind}`)}>
                      {group.formats.map((format) => (
                        <option key={format} value={format}>
                          {VIDEO_OUTPUTS[format].label} (.{VIDEO_OUTPUTS[format].ext})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </Field>

              {videoSpec.kind === 'video' && (
                <Field label={t('tools.converter.codec')} htmlFor="conv-codec" hint={t('tools.converter.codecHint')}>
                  <Select
                    id="conv-codec"
                    value={video.codec}
                    onChange={(event) => updateVideo('codec', event.target.value as VideoSettings['codec'])}
                  >
                    <option value="auto">{t('tools.converter.codecAuto')}</option>
                    {codecOptions.map((codec) => (
                      <option key={codec} value={codec}>
                        {CODEC_LABELS[codec]}
                        {encodable && !encodable.has(codec) ? ` (${t('tools.converter.codecSlow')})` : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}

              <Field label={t('tools.converter.quality')} htmlFor="conv-video-quality">
                <Select
                  id="conv-video-quality"
                  value={qualityValue}
                  onChange={(event) => updateVideo('quality', event.target.value as VideoQuality)}
                >
                  {qualityOptions.map((quality) => (
                    <option key={quality} value={quality}>
                      {t(`tools.converter.quality_${quality}`)}
                    </option>
                  ))}
                </Select>
              </Field>

              {videoSpec.kind !== 'audio' && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label={t('tools.converter.resolution')} htmlFor="conv-resolution">
                    <Select
                      id="conv-resolution"
                      value={String(videoSpec.kind === 'video' ? video.resolution : video.animationResolution)}
                      onChange={(event) =>
                        updateVideo(videoSpec.kind === 'video' ? 'resolution' : 'animationResolution', Number(event.target.value))
                      }
                    >
                      {(videoSpec.kind === 'video' ? RESOLUTIONS : ANIMATION_RESOLUTIONS).map((value) => (
                        <option key={value} value={value}>
                          {value ? `${value}p` : t('tools.converter.original')}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('tools.converter.frameRate')} htmlFor="conv-fps">
                    <Select
                      id="conv-fps"
                      value={String(videoSpec.kind === 'video' ? video.fps : video.animationFps)}
                      onChange={(event) => updateVideo(videoSpec.kind === 'video' ? 'fps' : 'animationFps', Number(event.target.value))}
                    >
                      {(videoSpec.kind === 'video' ? FRAME_RATES : ANIMATION_FRAME_RATES).map((value) => (
                        <option key={value} value={value}>
                          {value ? formatFps(value) : t('tools.converter.original')}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              )}
              {videoSpec.kind !== 'audio' && (
                <p className="-mt-2 text-xs text-gray-500 dark:text-gray-400">{t('tools.converter.resolutionHint')}</p>
              )}

              {videoSpec.kind === 'video' && (
                <Checkbox checked={video.keepAudio} onChange={(value) => updateVideo('keepAudio', value)} label={t('tools.converter.keepAudio')} />
              )}
            </div>
          </ToolPanel>
        )}

        {running ? (
          <ToolButton variant="secondary" icon="mingcute:stop-circle-line" onClick={stop} className="py-2.5">
            {t('tools.converter.stop')}
          </ToolButton>
        ) : (
          <ToolButton
            variant="primary"
            icon="mingcute:transfer-3-line"
            onClick={convertAll}
            disabled={pending === 0}
            className="py-2.5"
          >
            {t('tools.converter.convert', { count: pending })}
          </ToolButton>
        )}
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
