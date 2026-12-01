'use client'

import { Icon } from '@/components/tools/Icon'
import type { Metadata as RawMetadata } from 'libraw-wasm'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCrossOriginIsolation } from '@/hooks/use-cross-origin-isolation'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { baseName, downloadBlob, extensionOf, formatBytes } from '@/lib/tools/files'
import { DropZone, Notice, Select, Segmented, ToolButton } from '../ui'
import { autoWhiteBalance, buildCurveLut, estimateAsShot, whiteBalanceGains } from './color'
import { DevelopSlider, Section } from './controls'
import { CropOverlay } from './CropOverlay'
import { CurveEditor } from './CurveEditor'
import {
  BASIC_SLIDERS,
  FULL_CROP,
  HSL_BANDS,
  HSL_SWATCHES,
  WB_PRESETS,
  clamp,
  createDefaultSettings,
  isEdited,
  isLinearCurve,
  kelvinToSlider,
  sliderToKelvin,
  withLook,
  type BasicKey,
  type DevelopSettings,
  type Look,
  type WhiteBalanceMode,
} from './develop'
import { Histogram, computeHistogram, type HistogramData } from './Histogram'
import { LibRawClient, as16Bit } from './libraw'
import { PresetStorageError, createPreset, loadPresets, savePresets, type StoredPreset } from './presets'
import { RawRenderer, WebGLUnavailableError, type DevelopUniforms, type ViewMapping } from './renderer'
import { applyXmp, parseXmp, toLook, writeXmp, type ParsedLook, type ParsedXmp } from './xmp'
import { cachedAdobeTable, encodedAdobeTable, loadAdobeTable } from './adobeTables'

/**
 * RAW viewer and editor: LibRaw (WebAssembly) decodes the file to 16-bit
 * linear RGB, a WebGL 2 shader develops it live, and the result exports as
 * JPEG/PNG/WebP plus an Adobe-compatible XMP sidecar. XMP files can be
 * imported as presets, which stay in this browser's localStorage.
 */

const RAW_EXTENSIONS = [
  '3fr', 'ari', 'arw', 'bay', 'cr2', 'cr3', 'crw', 'dcr', 'dcs', 'dng', 'erf', 'fff', 'iiq', 'k25', 'kdc',
  'mef', 'mos', 'mrw', 'nef', 'nrw', 'orf', 'ori', 'pef', 'raf', 'raw', 'rw2', 'rwl', 'sr2', 'srf', 'srw', 'x3f',
]
const ACCEPT = [...RAW_EXTENSIONS, 'xmp'].map((ext) => `.${ext}`).join(',')

interface ImageInfo {
  width: number
  height: number
  flip: number
  asShot: { temperature: number; tint: number }
  asShotEstimated: boolean
  auto: { temperature: number; tint: number }
  /** Stops that bring the brightest 1 % to white, like LibRaw's auto-brightness. */
  baseline: number
  halfSize: boolean
}

type Status =
  | { kind: 'empty' }
  | { kind: 'loading'; step: 'reading' | 'decoding' | 'uploading' }
  | { kind: 'ready' }
  | { kind: 'error'; message: string }

/** 'fit', or image pixels per canvas (device) pixel: 1 = 100 %. */
type Zoom = 'fit' | number
const MAX_ZOOM = 16
type ExportFormat = 'jpeg' | 'png' | 'webp'

const EXPORT_MIME: Record<ExportFormat, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const EXPORT_EXT: Record<ExportFormat, string> = { jpeg: 'jpg', png: 'png', webp: 'webp' }
const EXPORT_SIZES = ['full', '4096', '2048', '1080'] as const

const ASPECTS: Record<string, number | null> = {
  free: null,
  original: 0,
  '1:1': 1,
  '3:2': 3 / 2,
  '2:3': 2 / 3,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '4:5': 4 / 5,
  '5:4': 5 / 4,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
}

/** Exposure and white-balance statistics from a sample of the decoded pixels. */
const analyze = (data: Uint16Array, width: number, height: number) => {
  const pixels = width * height
  const step = Math.max(1, Math.floor(pixels / 500_000))
  const histograms = [new Uint32Array(4096), new Uint32Array(4096), new Uint32Array(4096)]
  const sum = [0, 0, 0]
  let counted = 0
  let samples = 0
  for (let p = 0; p < pixels; p += step) {
    const i = p * 3
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    histograms[0][r >> 4]++
    histograms[1][g >> 4]++
    histograms[2][b >> 4]++
    samples++
    const peak = Math.max(r, g, b)
    if (peak < 60000 && peak > 300) {
      sum[0] += r
      sum[1] += g
      sum[2] += b
      counted++
    }
  }
  // The level below which 99 % of each channel lies; the brightest channel wins.
  let white = 0
  const limit = samples * 0.01
  for (const histogram of histograms) {
    let total = 0
    let bin = 4095
    for (; bin > 0; bin--) {
      total += histogram[bin]
      if (total > limit) break
    }
    white = Math.max(white, (bin + 1) * 16)
  }
  const average: [number, number, number] = counted
    ? [sum[0] / counted, sum[1] / counted, sum[2] / counted]
    : [1, 1, 1]
  return { baseline: clamp(Math.log2(65535 / Math.max(white, 64)), 0, 8), average }
}

/**
 * Where a crop of cropW × cropH image pixels lands on the canvas at `scale`,
 * centred on `center` (fractions of the crop) as far as its edges allow.
 */
const layoutView = (
  cropW: number,
  cropH: number,
  canvasW: number,
  canvasH: number,
  scale: number,
  center: [number, number],
) => {
  const shownW = cropW * scale
  const shownH = cropH * scale
  const cx = shownW <= canvasW ? 0.5 : clamp(center[0], canvasW / 2 / shownW, 1 - canvasW / 2 / shownW)
  const cy = shownH <= canvasH ? 0.5 : clamp(center[1], canvasH / 2 / shownH, 1 - canvasH / 2 / shownH)
  const mapping: ViewMapping = {
    origin: [cx - canvasW / 2 / shownW, cy - canvasH / 2 / shownH],
    scale: [1 / shownW, 1 / shownH],
  }
  return { center: [cx, cy] as [number, number], mapping, shownW, shownH }
}

interface LibraryProfile {
  id: string
  look: ParsedLook
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** True when a look's colour can't be rendered yet: a table's data is missing. */
const lookIsMissing = (look: ParsedLook) =>
  look.tables.some((table) => !table.encoded) || (!look.tables.length && !Object.keys(look.params).length)

/**
 * Fill in a look's missing tables from the profiles in the library: by table
 * fingerprint, else the same profile by UUID, else by name. (Camera Raw
 * sidecars only reference the profile; the tables are in its own XMP.)
 */
const resolveLook = (look: ParsedLook, library: LibraryProfile[]): ParsedLook => {
  if (!lookIsMissing(look)) return look
  const byHash = new Map<string, string>()
  for (const profile of library) {
    for (const table of profile.look.tables) if (table.encoded) byHash.set(table.hash, table.encoded)
  }
  const tables = look.tables.map((table) => (table.encoded ? table : { ...table, encoded: byHash.get(table.hash) }))
  if (tables.length && tables.every((table) => table.encoded)) return { ...look, tables }
  const match =
    library.find((profile) => look.uuid && profile.look.uuid === look.uuid) ??
    library.find((profile) => sameName(profile.look.name, look.name))
  if (!match) return { ...look, tables }
  return {
    ...look,
    tables: match.look.tables,
    params: Object.keys(look.params).length ? look.params : match.look.params,
  }
}

/** Does this library profile stand for the look? */
const isSameLook = (profile: ParsedLook, look: Look) =>
  (!!look.uuid && profile.uuid === look.uuid) ||
  (!!look.tables[0] && profile.tables[0]?.hash === look.tables[0].hash) ||
  sameName(profile.name, look.name)

const formatShutter = (seconds: number) =>
  seconds <= 0 ? '' : seconds >= 0.5 ? `${Number(seconds.toFixed(1))}s` : `1/${Math.round(1 / seconds)}s`

export const RawEditor = () => {
  const t = useTranslation()
  const isolationReady = useCrossOriginIsolation()

  const [status, setStatus] = useState<Status>({ kind: 'empty' })
  const [fileName, setFileName] = useState<string>('')
  const [meta, setMeta] = useState<RawMetadata | null>(null)
  const [info, setInfo] = useState<ImageInfo | null>(null)
  const [thumbUrl, setThumbUrl] = useState<string | null>(null)
  const [settings, setSettings] = useState<DevelopSettings>(() => createDefaultSettings())
  const [defaults, setDefaults] = useState<DevelopSettings>(() => createDefaultSettings())
  const [zoom, setZoom] = useState<Zoom>('fit')
  const [center, setCenter] = useState<[number, number]>([0.5, 0.5])
  const [before, setBefore] = useState(false)
  const [clipWarning, setClipWarning] = useState(0)
  const [histogram, setHistogram] = useState<HistogramData | null>(null)
  const [cropMode, setCropMode] = useState(false)
  const [aspectKey, setAspectKey] = useState('free')
  const [hslTab, setHslTab] = useState<'hue' | 'sat' | 'lum'>('hue')
  const [presets, setPresets] = useState<StoredPreset[]>([])
  const [presetName, setPresetName] = useState('')
  const [message, setMessage] = useState<{ tone: 'info' | 'warning' | 'error'; text: string } | null>(null)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('jpeg')
  const [exportQuality, setExportQuality] = useState(92)
  const [exportSize, setExportSize] = useState<(typeof EXPORT_SIZES)[number]>('full')
  const [exporting, setExporting] = useState(false)
  const [halfSize, setHalfSize] = useState(false)
  const [viewport, setViewport] = useState({ width: 0, height: 0, dpr: 1 })
  const [lastFile, setLastFile] = useState<File | null>(null)
  const [panning, setPanning] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<RawRenderer | null>(null)
  const librawRef = useRef<LibRawClient | null>(null)
  const xmpInput = useRef<HTMLInputElement>(null)
  const openInput = useRef<HTMLInputElement>(null)
  const panRef = useRef<{ x: number; y: number; center: [number, number] } | null>(null)
  const loadToken = useRef(0)
  /** The open image, for callbacks that outlive a render (XMP applied after loading). */
  const infoRef = useRef<ImageInfo | null>(null)

  const ready = status.kind === 'ready' && !!info

  useEffect(() => setPresets(loadPresets()), [])

  /** Imported profile/look XMPs (such as Adobe Vivid), usable as the photo's profile. */
  const libraryProfiles = useMemo<LibraryProfile[]>(
    () =>
      presets.flatMap((preset) => {
        try {
          const parsed = parseXmp(preset.xmp)
          return parsed.isProfile && parsed.look ? [{ id: preset.id, look: parsed.look }] : []
        } catch {
          return []
        }
      }),
    [presets],
  )
  const profileIds = useMemo(() => new Set(libraryProfiles.map((profile) => profile.id)), [libraryProfiles])
  /** Fingerprints of the tables decoded so far. */
  const [loadedTables, setLoadedTables] = useState<Set<string>>(() => new Set())

  // Free the worker, the GPU and the preview when leaving.
  useEffect(
    () => () => {
      librawRef.current?.dispose()
      rendererRef.current?.dispose()
    },
    [],
  )
  useEffect(() => () => void (thumbUrl && URL.revokeObjectURL(thumbUrl)), [thumbUrl])

  // Track the viewer's size.
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      const rect = element.getBoundingClientRect()
      setViewport({ width: Math.round(rect.width), height: Math.round(rect.height), dpr: window.devicePixelRatio || 1 })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Warn before leaving with edits (in-site links load a new page here, see useCrossOriginIsolation).
  const edited = ready && isEdited(settings, defaults)
  useEffect(() => {
    if (!edited) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [edited])

  const getRenderer = () => {
    if (!rendererRef.current && canvasRef.current) rendererRef.current = new RawRenderer(canvasRef.current)
    return rendererRef.current
  }

  // ---------------------------------------------------------------------------
  // Uniforms and view

  const uniformsFor = useCallback(
    (s: DevelopSettings, options: { before?: boolean; fullFrame?: boolean; clip?: number } = {}): DevelopUniforms | null => {
      if (!info) return null
      const d = options.before ? { ...defaults, crop: s.crop } : withLook(s)
      const crop = options.fullFrame ? FULL_CROP : d.crop
      return {
        wbGain: whiteBalanceGains(info.asShot, { temperature: d.temperature, tint: d.tint }),
        exposure: 2 ** (info.baseline + d.exposure),
        contrast: d.contrast / 100,
        highlights: d.highlights / 100,
        shadows: d.shadows / 100,
        whites: d.whites / 100,
        blacks: d.blacks / 100,
        clarity: d.clarity / 100,
        dehaze: d.dehaze / 100,
        vibrance: d.vibrance / 100,
        saturation: d.saturation / 100,
        hue: d.hue.map((v) => v / 100),
        sat: d.sat.map((v) => v / 100),
        lum: d.lum.map((v) => v / 100),
        curveOn:
          !options.before &&
          (Object.values(d.curve).some((points) => !isLinearCurve(points)) ||
            Object.values(d.parametric).some((v) => v !== 0) ||
            Object.values(d.look?.params.curve ?? {}).some((points) => !isLinearCurve(points))),
        vignette: [d.vignette.amount / 100, d.vignette.midpoint / 100, d.vignette.feather / 100, d.vignette.roundness / 100],
        crop,
        clipWarning: options.clip ?? 0,
        profileAmount: options.before || !d.look ? 0 : d.look.amount / 100,
      }
    },
    [info, defaults],
  )

  /** Output mapping for the canvas and where the image lands, in CSS pixels. */
  const view = useMemo(() => {
    if (!info || !viewport.width || !viewport.height) return null
    const crop = cropMode ? FULL_CROP : settings.crop
    const cropW = (crop.right - crop.left) * info.width
    const cropH = (crop.bottom - crop.top) * info.height
    const canvasW = Math.round(viewport.width * viewport.dpr)
    const canvasH = Math.round(viewport.height * viewport.dpr)
    const fit = Math.min(canvasW / cropW, canvasH / cropH)
    const scale = zoom === 'fit' || cropMode ? fit : zoom
    const { mapping, shownW, shownH } = layoutView(cropW, cropH, canvasW, canvasH, scale, center)
    const rect = {
      left: (-mapping.origin[0] * shownW) / viewport.dpr,
      top: (-mapping.origin[1] * shownH) / viewport.dpr,
      width: shownW / viewport.dpr,
      height: shownH / viewport.dpr,
    }
    return { mapping, rect, canvasW, canvasH, cropW, cropH, scale, fit, zoomable: shownW > canvasW + 0.5 || shownH > canvasH + 0.5 }
  }, [info, viewport, cropMode, settings.crop, zoom, center])

  // Zooming and panning work from refs, so several wheel or pinch events
  // between two renders build on each other instead of on a stale view.
  const zoomRef = useRef<Zoom>('fit')
  const centerRef = useRef<[number, number]>([0.5, 0.5])
  const viewRef = useRef(view)
  const interactiveRef = useRef(false)
  useEffect(() => {
    viewRef.current = view
    interactiveRef.current = ready && !cropMode
  }, [view, ready, cropMode])

  const applyView = (next: Zoom, nextCenter: [number, number]) => {
    zoomRef.current = next
    centerRef.current = nextCenter
    setZoom(next)
    setCenter(nextCenter)
  }
  const currentScale = () => {
    const v = viewRef.current
    return !v ? 1 : zoomRef.current === 'fit' ? v.fit : zoomRef.current
  }
  /** The crop point (fractions) under canvas pixel (x, y). */
  const pointAt = (x: number, y: number): [number, number] | null => {
    const v = viewRef.current
    if (!v) return null
    const { mapping } = layoutView(v.cropW, v.cropH, v.canvasW, v.canvasH, currentScale(), centerRef.current)
    return [mapping.origin[0] + x * mapping.scale[0], mapping.origin[1] + y * mapping.scale[1]]
  }
  /** Zoom to `scale` with crop point `point` under canvas pixel (x, y); zooming out to the fitted size snaps to fit. */
  const zoomTo = (scale: number, point: [number, number], x: number, y: number) => {
    const v = viewRef.current
    if (!v) return
    if (scale <= v.fit * 1.001) return applyView('fit', [0.5, 0.5])
    const s = Math.min(scale, Math.max(MAX_ZOOM, v.fit))
    const wanted: [number, number] = [point[0] - (x - v.canvasW / 2) / (v.cropW * s), point[1] - (y - v.canvasH / 2) / (v.cropH * s)]
    applyView(s, layoutView(v.cropW, v.cropH, v.canvasW, v.canvasH, s, wanted).center)
  }
  /** Zoom keeping what's under canvas pixel (x, y) where it is. */
  const zoomAt = (scale: number, x: number, y: number) => {
    const point = pointAt(x, y)
    if (point) zoomTo(scale, point, x, y)
  }
  const zoomCentered = (scale: number | 'fit') => {
    const v = viewRef.current
    if (!v) return
    if (scale === 'fit') return applyView('fit', [0.5, 0.5])
    zoomAt(scale, v.canvasW / 2, v.canvasH / 2)
  }

  // The wheel (and a trackpad pinch, which arrives as a wheel with Ctrl)
  // zooms at the pointer; Safari's trackpad pinch comes as gesture events.
  // Listened to directly, since React's wheel listener is passive.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const toCanvas = (clientX: number, clientY: number): [number, number] => {
      const rect = element.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      return [(clientX - rect.left) * dpr, (clientY - rect.top) * dpr]
    }
    const onWheel = (event: WheelEvent) => {
      if (!interactiveRef.current || !viewRef.current) return
      event.preventDefault()
      const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
      const delta = clamp(event.deltaY * lines, -240, 240)
      const [x, y] = toCanvas(event.clientX, event.clientY)
      zoomAt(currentScale() * Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0025)), x, y)
    }
    type Gesture = Event & { clientX: number; clientY: number; scale: number }
    let gesture: { scale: number; point: [number, number] } | null = null
    const onGestureStart = (event: Event) => {
      if (!interactiveRef.current) return
      event.preventDefault()
      // A touch pinch is handled through pointer events.
      if (pointers.current.size) return
      const { clientX, clientY } = event as Gesture
      const point = pointAt(...toCanvas(clientX, clientY))
      gesture = point ? { scale: currentScale(), point } : null
    }
    const onGestureChange = (event: Event) => {
      if (!interactiveRef.current) return
      event.preventDefault()
      if (!gesture || pointers.current.size) return
      const { clientX, clientY, scale } = event as Gesture
      zoomTo(gesture.scale * scale, gesture.point, ...toCanvas(clientX, clientY))
    }
    const onGestureEnd = () => {
      gesture = null
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    element.addEventListener('gesturestart', onGestureStart)
    element.addEventListener('gesturechange', onGestureChange)
    element.addEventListener('gestureend', onGestureEnd)
    return () => {
      element.removeEventListener('wheel', onWheel)
      element.removeEventListener('gesturestart', onGestureStart)
      element.removeEventListener('gesturechange', onGestureChange)
      element.removeEventListener('gestureend', onGestureEnd)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // The profile's tables follow settings.look (decoded and cached by fingerprint).
  const [tablesVersion, setTablesVersion] = useState(0)
  const lookKey = settings.look?.tables.map((table) => table.hash).join(',') ?? ''
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    const hashes = lookKey ? lookKey.split(',') : []
    Promise.all(hashes.map((hash) => cachedAdobeTable(hash) ?? Promise.reject(new Error('missing table'))))
      .then((tables) => {
        const renderer = rendererRef.current
        if (cancelled || !renderer) return
        renderer.setLookTable(tables.find((table) => table.kind === 'look') ?? null)
        renderer.setRgbTable(tables.find((table) => table.kind === 'rgb') ?? null)
        setTablesVersion((version) => version + 1)
      })
      .catch(() => {
        rendererRef.current?.setLookTable(null)
        rendererRef.current?.setRgbTable(null)
      })
    return () => {
      cancelled = true
    }
  }, [ready, lookKey, loadedTables])

  // Curve texture follows the curve settings.
  useEffect(() => {
    if (!ready) return
    rendererRef.current?.setCurve(buildCurveLut(settings))
  }, [ready, settings.curve, settings.parametric, settings.look]) // eslint-disable-line react-hooks/exhaustive-deps

  // Draw on the next frame whenever anything visible changes.
  const frame = useRef(0)
  useEffect(() => {
    if (!ready || !view) return
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const renderer = rendererRef.current
      const canvas = canvasRef.current
      const uniforms = uniformsFor(settings, { before, fullFrame: cropMode, clip: clipWarning })
      if (!renderer || !canvas || !uniforms) return
      if (canvas.width !== view.canvasW || canvas.height !== view.canvasH) {
        canvas.width = view.canvasW
        canvas.height = view.canvasH
      }
      if (cropMode) uniforms.crop = { ...FULL_CROP }
      renderer.render(view.mapping, uniforms)
    })
    return () => cancelAnimationFrame(frame.current)
  }, [ready, view, settings, before, clipWarning, cropMode, uniformsFor, tablesVersion])

  // Histogram of the developed crop, shortly after edits settle.
  useEffect(() => {
    if (!ready || !info) return
    const timer = setTimeout(() => {
      const renderer = rendererRef.current
      const uniforms = uniformsFor(settings, { before })
      if (!renderer || !uniforms) return
      const [cw, ch] = renderer.cropSize(uniforms.crop)
      const k = Math.min(1, 360 / Math.max(cw, ch))
      try {
        setHistogram(computeHistogram(renderer.renderPixels(Math.max(1, Math.round(cw * k)), Math.max(1, Math.round(ch * k)), uniforms)))
      } catch {
        // A lost context shows its own message.
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [ready, info, settings, before, uniformsFor, tablesVersion])

  // ---------------------------------------------------------------------------
  // Opening files

  const importXmpFiles = async (files: File[], applyToImage: boolean) => {
    const added: StoredPreset[] = []
    const problems: string[] = []
    let lastParsed: ParsedXmp | null = null
    for (const file of files) {
      try {
        const text = await file.text()
        const parsed = parseXmp(text)
        lastParsed = parsed
        added.push(createPreset(parsed.name ?? baseName(file.name), text, 'import'))
      } catch (error) {
        problems.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (added.length) {
      const next = [...added, ...loadPresets()]
      try {
        savePresets(next)
        setPresets(next)
      } catch (error) {
        if (error instanceof PresetStorageError) problems.push(t('tools.raw.storageFull'))
        setPresets(next)
      }
    }
    return { added, problems, lastParsed: applyToImage && added.length === 1 ? lastParsed : null }
  }

  /** Decode and cache a look's tables (those whose data is known). */
  const loadLookTables = async (look: ParsedLook) => {
    const known = look.tables.filter((table) => table.encoded)
    await Promise.all(known.map((table) => loadAdobeTable(table.hash, table.encoded!)))
    if (known.length) setLoadedTables((set) => new Set([...set, ...known.map((table) => table.hash)]))
  }

  const applyParsed = async (parsed: ParsedXmp, label: string) => {
    const image = infoRef.current
    if (!image) return
    // A look's tables come from the file or, for a sidecar that only names its
    // profile, from that profile's XMP in the library; they are decoded before
    // the look is applied.
    let tableProblem: string | null = null
    let missingProfile: string | null = null
    if (parsed.look) {
      const look = resolveLook(parsed.look, libraryProfiles)
      try {
        await loadLookTables(look)
        if (lookIsMissing(look)) missingProfile = look.name
        parsed = { ...parsed, look }
      } catch (error) {
        tableProblem = error instanceof Error ? error.message : String(error)
        parsed = { ...parsed, look: undefined, applied: parsed.applied - 1 }
      }
    }
    setSettings((current) => applyXmp(current, parsed, { asShot: image.asShot, auto: image.auto, flip: image.flip }))
    setMessage({
      tone: parsed.ignored.length || tableProblem || missingProfile ? 'warning' : 'info',
      text:
        (parsed.isProfile && parsed.look
          ? t('tools.raw.profileApplied', { name: parsed.look.name })
          : t('tools.raw.applied', { name: label, count: parsed.applied }) +
            (parsed.look && !missingProfile ? ` ${t('tools.raw.lookApplied', { name: parsed.look.name })}` : '')) +
        (missingProfile ? ` ${t('tools.raw.lookMissing', { name: missingProfile })}` : '') +
        (tableProblem ? ` ${t('tools.raw.lookFailed', { message: tableProblem })}` : '') +
        (parsed.ignored.length ? ` ${t('tools.raw.ignored', { list: parsed.ignored.slice(0, 8).join(', ') })}` : ''),
    })
  }

  /** Use a library profile for the photo, keeping its own settings. */
  const chooseProfile = async (id: string) => {
    if (id === 'default') return set('look', null)
    const profile = libraryProfiles.find((entry) => entry.id === id)
    if (!profile) return
    try {
      await loadLookTables(profile.look)
      set('look', toLook(profile.look))
    } catch (error) {
      setMessage({ tone: 'error', text: t('tools.raw.lookFailed', { message: error instanceof Error ? error.message : String(error) }) })
    }
  }

  // A look whose profile wasn't in the library yet picks it up once it is imported.
  useEffect(() => {
    const look = settings.look
    if (!ready || !look) return
    const parsed: ParsedLook = {
      ...look,
      amount: look.amount / 100,
      tables: look.tables.map((table) => ({ ...table, encoded: encodedAdobeTable(table.hash) })),
    }
    if (!lookIsMissing(parsed)) return
    const resolved = resolveLook(parsed, libraryProfiles)
    if (lookIsMissing(resolved)) return
    let cancelled = false
    loadLookTables(resolved)
      .then(() => {
        if (cancelled) return
        setSettings((current) => (current.look === look ? { ...current, look: { ...toLook(resolved), amount: look.amount } } : current))
        setMessage({ tone: 'info', text: t('tools.raw.lookResolved', { name: resolved.name }) })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, settings.look, libraryProfiles])

  const lookMissing =
    !!settings.look &&
    (settings.look.tables.some((table) => !loadedTables.has(table.hash)) ||
      (!settings.look.tables.length && !Object.keys(settings.look.params).length))
  const currentProfileId = settings.look
    ? (libraryProfiles.find((profile) => isSameLook(profile.look, settings.look!))?.id ?? 'current')
    : 'default'

  const openRaw = async (file: File, sidecar?: File, decodeHalf = halfSize) => {
    const token = ++loadToken.current
    setMessage(null)
    setCropMode(false)
    setBefore(false)
    applyView('fit', [0.5, 0.5])
    setHistogram(null)
    setStatus({ kind: 'loading', step: 'reading' })
    setFileName(file.name)
    setLastFile(file)
    setThumbUrl(null)
    const stale = () => token !== loadToken.current

    try {
      const renderer = getRenderer()
      if (!renderer) throw new Error('No canvas')
      librawRef.current?.dispose()
      const client = new LibRawClient()
      librawRef.current = client

      const decode = async (half: boolean) => {
        setStatus({ kind: 'loading', step: 'decoding' })
        await client.open(new Uint8Array(await file.arrayBuffer()), {
          outputBps: 16,
          gamm: [1, 1],
          noAutoBright: true,
          useCameraWb: true,
          outputColor: 1,
          userQual: 3,
          halfSize: half,
        })
        const metadata = await client.metadata(true)
        if (!half) {
          try {
            const thumb = await client.thumbnailData()
            if (thumb?.format === 'jpeg' && thumb.data.length && !stale()) {
              setThumbUrl(URL.createObjectURL(new Blob([thumb.data as BlobPart], { type: 'image/jpeg' })))
            }
          } catch {
            // No embedded preview; fine.
          }
        }
        const image = await client.imageData()
        if (!image) throw new Error(t('tools.raw.errorDecode'))
        return { metadata, image }
      }

      let half = decodeHalf
      let { metadata, image } = await decode(half)
      if (stale()) return
      // Too big for this GPU's textures: decode again at half size.
      if (!half && Math.max(image.width, image.height) > renderer.maxTextureSize) {
        half = true
        ;({ metadata, image } = await decode(true))
        if (stale()) return
      }

      setStatus({ kind: 'loading', step: 'uploading' })
      const data = as16Bit(image)
      const stats = analyze(data, image.width, image.height)
      renderer.setImage(data, image.width, image.height)

      const estimated = estimateAsShot(metadata?.color_data)
      const asShot = estimated ?? { temperature: 5500, tint: 0 }
      const nextInfo: ImageInfo = {
        width: image.width,
        height: image.height,
        flip: metadata?.flip ?? 0,
        asShot,
        asShotEstimated: !!estimated,
        auto: autoWhiteBalance(asShot, stats.average),
        baseline: stats.baseline,
        halfSize: half,
      }
      const base = createDefaultSettings(asShot)
      infoRef.current = nextInfo
      setInfo(nextInfo)
      setMeta(metadata ?? null)
      setDefaults(base)
      setSettings(base)
      renderer.setCurve(buildCurveLut(base))
      setStatus({ kind: 'ready' })

      if (sidecar) {
        const { lastParsed, problems } = await importXmpFiles([sidecar], true)
        if (lastParsed) await applyParsed(lastParsed, sidecar.name)
        if (problems.length) setMessage({ tone: 'error', text: problems.join(' ') })
      }
    } catch (error) {
      if (stale()) return
      const text =
        error instanceof WebGLUnavailableError
          ? t('tools.raw.errorWebgl')
          : t('tools.raw.errorOpen', { message: error instanceof Error ? error.message : String(error) })
      setStatus({ kind: 'error', message: text })
    }
  }

  const onFiles = async (files: File[]) => {
    const raws = files.filter((file) => RAW_EXTENSIONS.includes(extensionOf(file.name)))
    const xmps = files.filter((file) => extensionOf(file.name) === 'xmp')
    if (raws.length) {
      const raw = raws[0]
      // A sidecar with the same base name comes along for the ride.
      const sidecar = xmps.find((xmp) => baseName(xmp.name).toLowerCase() === baseName(raw.name).toLowerCase()) ?? (xmps.length === 1 ? xmps[0] : undefined)
      await openRaw(raw, sidecar)
      const rest = xmps.filter((xmp) => xmp !== sidecar)
      if (rest.length) await importXmpFiles(rest, false)
      return
    }
    if (xmps.length) {
      const { added, problems, lastParsed } = await importXmpFiles(xmps, ready)
      if (lastParsed) await applyParsed(lastParsed, added[0].name)
      else if (added.length) setMessage({ tone: 'info', text: t('tools.raw.imported', { count: added.length }) })
      if (problems.length) setMessage({ tone: 'error', text: problems.join(' ') })
      return
    }
    setMessage({ tone: 'error', text: t('tools.raw.errorType') })
  }

  // Lost GPU context (driver reset, too many tabs): offer to reload the file.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onLost = (event: Event) => {
      event.preventDefault()
      rendererRef.current = null
      setStatus({ kind: 'error', message: t('tools.raw.errorContextLost') })
    }
    canvas.addEventListener('webglcontextlost', onLost)
    return () => canvas.removeEventListener('webglcontextlost', onLost)
  }, [t])

  // ---------------------------------------------------------------------------
  // Editing helpers

  const set = <K extends keyof DevelopSettings>(key: K, value: DevelopSettings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }))

  const setBasic = (key: BasicKey, value: number) =>
    setSettings((current) => ({
      ...current,
      [key]: value,
      ...(key === 'temperature' || key === 'tint' ? { whiteBalance: 'custom' as const } : {}),
    }))

  const setWhiteBalance = (mode: WhiteBalanceMode) => {
    if (!info) return
    const values =
      mode === 'asShot' ? info.asShot : mode === 'auto' ? info.auto : (WB_PRESETS[mode] ?? { temperature: settings.temperature, tint: settings.tint })
    setSettings((current) => ({ ...current, whiteBalance: mode, ...values }))
  }

  const setCrop = (crop: DevelopSettings['crop']) => set('crop', crop)

  const aspectValue = (() => {
    const value = ASPECTS[aspectKey]
    if (value === 0 && info) return info.width / info.height
    return value ?? null
  })()

  /** Fit a crop of the chosen aspect ratio inside the current one, centred. */
  const applyAspect = (key: string) => {
    setAspectKey(key)
    if (!info) return
    const ratio = ASPECTS[key] === 0 ? info.width / info.height : ASPECTS[key]
    if (!ratio) return
    const c = settings.crop
    const cx = (c.left + c.right) / 2
    const cy = (c.top + c.bottom) / 2
    let w = (c.right - c.left) * info.width
    let h = (c.bottom - c.top) * info.height
    if (w / h > ratio) w = h * ratio
    else h = w / ratio
    const nw = w / info.width / 2
    const nh = h / info.height / 2
    const left = clamp(cx - nw, 0, 1 - 2 * nw)
    const top = clamp(cy - nh, 0, 1 - 2 * nh)
    setCrop({ ...c, left, top, right: left + 2 * nw, bottom: top + 2 * nh })
  }

  // ---------------------------------------------------------------------------
  // Presets

  const persist = (next: StoredPreset[]) => {
    setPresets(next)
    try {
      savePresets(next)
    } catch {
      setMessage({ tone: 'error', text: t('tools.raw.storageFull') })
    }
  }

  const applyPreset = (preset: StoredPreset) => {
    try {
      applyParsed(parseXmp(preset.xmp), preset.name)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    }
  }

  const saveCurrentAsPreset = () => {
    const name = presetName.trim() || t('tools.raw.untitledPreset')
    persist([createPreset(name, writeXmp(settings, { preset: true, name }), 'saved'), ...presets])
    setPresetName('')
    setMessage({ tone: 'info', text: t('tools.raw.presetSaved', { name }) })
  }

  // ---------------------------------------------------------------------------
  // Export

  const exportImage = async () => {
    const renderer = rendererRef.current
    const uniforms = uniformsFor(settings)
    if (!renderer || !uniforms || !info) return
    setExporting(true)
    setMessage(null)
    // Let the button show its busy state before the GPU work blocks.
    await new Promise((resolve) => setTimeout(resolve, 30))
    try {
      const [cw, ch] = renderer.cropSize(uniforms.crop)
      const limit = exportSize === 'full' ? Infinity : Number(exportSize)
      const k = Math.min(1, limit / Math.max(cw, ch))
      const width = Math.max(1, Math.round(cw * k))
      const height = Math.max(1, Math.round(ch * k))
      const pixels = renderer.renderPixels(width, height, uniforms)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), width, height), 0, 0)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, EXPORT_MIME[exportFormat], exportFormat === 'png' ? undefined : exportQuality / 100),
      )
      if (!blob) throw new Error(t('tools.raw.errorEncode'))
      // Browsers that can't encode the format fall back to PNG.
      const ext = blob.type === EXPORT_MIME[exportFormat] ? EXPORT_EXT[exportFormat] : 'png'
      downloadBlob(blob, `${baseName(fileName)}.${ext}`)
      setMessage({
        tone: ext === EXPORT_EXT[exportFormat] ? 'info' : 'warning',
        text:
          t('tools.raw.exported', { size: formatBytes(blob.size), width, height }) +
          (ext !== EXPORT_EXT[exportFormat] ? ` ${t('tools.raw.exportFallback')}` : ''),
      })
    } catch (error) {
      setMessage({ tone: 'error', text: t('tools.raw.errorExport', { message: error instanceof Error ? error.message : String(error) }) })
    } finally {
      setExporting(false)
    }
  }

  const exportXmp = () => {
    if (!info) return
    const xmp = writeXmp(settings, { rawFileName: fileName, flip: info.flip })
    downloadBlob(new Blob([xmp], { type: 'application/rdf+xml' }), `${baseName(fileName)}.xmp`)
  }

  // ---------------------------------------------------------------------------
  // Viewer interaction

  /** Canvas pixels for a point on the screen. */
  const canvasPoint = (clientX: number, clientY: number): [number, number] => {
    const rect = containerRef.current!.getBoundingClientRect()
    return [(clientX - rect.left) * viewport.dpr, (clientY - rect.top) * viewport.dpr]
  }
  const pinchRef = useRef<{ distance: number; scale: number; point: [number, number] } | null>(null)
  const startPan = (x: number, y: number) => {
    if (!viewRef.current?.zoomable) return
    panRef.current = { x, y, center: centerRef.current }
    setPanning(true)
  }

  // One pointer drags the image around (when it's bigger than the viewer);
  // two pinch to zoom, keeping the spot between the fingers under them.
  const onViewerPointerDown = (event: React.PointerEvent) => {
    if (!ready || cropMode || (event.pointerType === 'mouse' && event.button !== 0)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    try {
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    } catch {
      // The pointer may already be gone.
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const point = pointAt(...canvasPoint((a.x + b.x) / 2, (a.y + b.y) / 2))
      if (point) pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: currentScale(), point }
      panRef.current = null
    } else if (pointers.current.size === 1) {
      startPan(event.clientX, event.clientY)
    }
  }
  const onViewerPointerMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const pinch = pinchRef.current
    if (pinch && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      zoomTo(pinch.scale * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance), pinch.point, ...canvasPoint((a.x + b.x) / 2, (a.y + b.y) / 2))
      return
    }
    const pan = panRef.current
    const v = viewRef.current
    if (!pan || !v) return
    const scale = currentScale()
    const dpr = viewport.dpr
    const wanted: [number, number] = [
      pan.center[0] - ((event.clientX - pan.x) * dpr) / (v.cropW * scale),
      pan.center[1] - ((event.clientY - pan.y) * dpr) / (v.cropH * scale),
    ]
    applyView(zoomRef.current, layoutView(v.cropW, v.cropH, v.canvasW, v.canvasH, scale, wanted).center)
  }
  const onViewerPointerUp = (event: React.PointerEvent) => {
    pointers.current.delete(event.pointerId)
    pinchRef.current = null
    panRef.current = null
    setPanning(false)
    // Lifting one finger of a pinch carries on as a drag with the other.
    const [rest] = [...pointers.current.values()]
    if (rest) startPan(rest.x, rest.y)
  }
  const onViewerDoubleClick = (event: React.MouseEvent) => {
    if (!view || cropMode || !ready) return
    if (zoomRef.current !== 'fit') return zoomCentered('fit')
    zoomAt(Math.max(1, view.fit * 2), ...canvasPoint(event.clientX, event.clientY))
  }

  // ---------------------------------------------------------------------------
  // Rendering

  const slider = (key: BasicKey, label: string) => {
    const spec = BASIC_SLIDERS[key]
    return (
      <DevelopSlider
        key={key}
        label={label}
        value={settings[key] as number}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        digits={spec.digits}
        track={spec.track}
        defaultValue={defaults[key] as number}
        onChange={(value) => setBasic(key, value)}
        {...(key === 'temperature' ? { toPosition: kelvinToSlider, fromPosition: sliderToKelvin, suffix: ' K' } : {})}
      />
    )
  }

  const metaLine = meta
    ? [
        meta.iso_speed ? `ISO ${Math.round(meta.iso_speed)}` : null,
        formatShutter(meta.shutter),
        meta.aperture ? `f/${Number(meta.aperture.toFixed(1))}` : null,
        meta.focal_len ? `${Math.round(meta.focal_len)} mm` : null,
      ]
        .filter(Boolean)
        .join('  ·  ')
    : ''

  const loadingLabel =
    status.kind === 'loading'
      ? t(`tools.raw.step_${status.step}`)
      : ''

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-3">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <ToolButton size="sm" icon="mingcute:folder-open-line" onClick={() => openInput.current?.click()} disabled={!isolationReady}>
            {t('tools.raw.open')}
          </ToolButton>
          <input
            ref={openInput}
            type="file"
            accept={ACCEPT}
            multiple
            className="hidden"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              event.target.value = ''
              if (files.length) onFiles(files)
            }}
          />
          {ready && (
            <>
              <span className="min-w-0 max-w-[16rem] truncate font-mono text-xs text-gray-600 dark:text-gray-400" title={fileName}>
                {fileName}
              </span>
              <span className="hidden text-xs text-gray-500 sm:inline">
                {info.width} × {info.height}
                {info.halfSize ? ` (${t('tools.raw.halfSizeShort')})` : ''}
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-0.5" role="group" aria-label={t('tools.raw.zoom')}>
                  <ToolButton size="sm" variant={zoom === 'fit' ? 'primary' : 'secondary'} onClick={() => zoomCentered('fit')} aria-pressed={zoom === 'fit'}>
                    {t('tools.raw.fit')}
                  </ToolButton>
                  <ToolButton
                    size="sm"
                    variant="ghost"
                    icon="mingcute:zoom-out-line"
                    onClick={() => zoomCentered(currentScale() / 1.5)}
                    disabled={zoom === 'fit'}
                    aria-label={t('tools.raw.zoomOut')}
                    title={t('tools.raw.zoomOut')}
                  />
                  <button
                    type="button"
                    onClick={() => zoomCentered(1)}
                    title={t('tools.raw.actualPixels')}
                    className="w-12 rounded-md py-1 text-center text-xs tabular-nums text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-800"
                  >
                    {view ? `${Math.round(view.scale * 100)}%` : '–'}
                  </button>
                  <ToolButton
                    size="sm"
                    variant="ghost"
                    icon="mingcute:zoom-in-line"
                    onClick={() => zoomCentered(currentScale() * 1.5)}
                    disabled={!!view && view.scale >= Math.max(MAX_ZOOM, view.fit) - 1e-6}
                    aria-label={t('tools.raw.zoomIn')}
                    title={t('tools.raw.zoomIn')}
                  />
                </div>
                <ToolButton
                  size="sm"
                  variant={before ? 'primary' : 'secondary'}
                  icon={before ? 'mingcute:eye-close-line' : 'mingcute:eye-line'}
                  aria-pressed={before}
                  onClick={() => setBefore((value) => !value)}
                  title={t('tools.raw.beforeHint')}
                >
                  {t('tools.raw.before')}
                </ToolButton>
                <ToolButton
                  size="sm"
                  variant="ghost"
                  icon="mingcute:refresh-anticlockwise-1-line"
                  onClick={() => setSettings(defaults)}
                  disabled={!edited}
                >
                  {t('tools.raw.resetAll')}
                </ToolButton>
              </div>
            </>
          )}
        </div>

        {/* Viewer */}
        <div
          ref={containerRef}
          className={clsxm(
            'relative h-[62vh] min-h-[22rem] overflow-hidden rounded-2xl bg-neutral-200 xl:h-[calc(100vh-23rem)] xl:min-h-[30rem] dark:bg-neutral-900',
            view?.zoomable && !cropMode && (panning ? 'cursor-grabbing' : 'cursor-grab'),
          )}
          onPointerDown={onViewerPointerDown}
          onPointerMove={onViewerPointerMove}
          onPointerUp={onViewerPointerUp}
          onPointerCancel={onViewerPointerUp}
          onDoubleClick={onViewerDoubleClick}
          // Our pinch and drag instead of the browser's page zoom and scroll
          // (vertical page scrolling still works while the image fits).
          style={ready && !cropMode ? { touchAction: zoom === 'fit' ? 'pan-y' : 'none' } : undefined}
          onDragOver={(event) => {
            if (ready && Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
          }}
          onDrop={(event) => {
            if (!ready) return
            event.preventDefault()
            const files = Array.from(event.dataTransfer.files)
            if (files.length) onFiles(files)
          }}
        >
          <canvas
            ref={canvasRef}
            className={clsxm('absolute inset-0 h-full w-full', !ready && 'invisible')}
            aria-label={t('tools.raw.canvasLabel')}
            role="img"
          />

          {ready && cropMode && view && (
            <CropOverlay
              rect={view.rect}
              crop={settings.crop}
              aspect={aspectValue}
              imageAspect={info.width / info.height}
              onChange={setCrop}
            />
          )}

          {ready && before && (
            <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/70 px-2.5 py-1 text-xs font-medium text-white">
              {t('tools.raw.beforeBadge')}
            </span>
          )}

          {status.kind === 'loading' && (
            <div className="absolute inset-0 flex items-center justify-center">
              {thumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbUrl} alt="" className="absolute inset-0 h-full w-full object-contain opacity-60 blur-[2px]" />
              )}
              <div className="relative flex items-center gap-2 rounded-full bg-black/75 px-4 py-2 text-sm text-white">
                <Icon icon="mingcute:loading-line" className="animate-spin" aria-hidden />
                {loadingLabel}
              </div>
            </div>
          )}

          {(status.kind === 'empty' || status.kind === 'error') && (
            <div className="absolute inset-0 flex flex-col gap-3 p-4">
              {status.kind === 'error' && (
                <Notice tone="error">
                  {status.message}
                  {lastFile && (
                    <button
                      type="button"
                      className="ml-2 underline"
                      onClick={() => openRaw(lastFile, undefined, true)}
                    >
                      {t('tools.raw.retryHalf')}
                    </button>
                  )}
                </Notice>
              )}
              <DropZone
                onFiles={onFiles}
                accept={ACCEPT}
                multiple
                disabled={!isolationReady}
                label={t('tools.raw.dropLabel')}
                className="flex-1"
              >
                <Icon icon="mingcute:exposure-line" className="text-5xl text-gray-400 dark:text-zinc-500" aria-hidden />
                <p className="font-medium text-gray-800 dark:text-gray-200">{t('tools.raw.dropTitle')}</p>
                <p className="max-w-md text-sm">{t('tools.raw.dropHint')}</p>
                <p className="max-w-md text-xs text-gray-500">{RAW_EXTENSIONS.map((ext) => ext.toUpperCase()).join(' · ')}</p>
              </DropZone>
            </div>
          )}
        </div>

        {message && (
          <Notice tone={message.tone}>
            <span className="flex items-start justify-between gap-2">
              <span>{message.text}</span>
              <button type="button" aria-label={t('tools.dismiss')} onClick={() => setMessage(null)} className="opacity-60 hover:opacity-100">
                <Icon icon="mingcute:close-line" aria-hidden />
              </button>
            </span>
          </Notice>
        )}

        {ready && meta && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {[`${meta.camera_make} ${meta.camera_model}`.trim(), meta.lens?.Lens, metaLine].filter(Boolean).join('  ·  ')}
          </p>
        )}
        {ready && <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.raw.zoomHint')}</p>}
        <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
          <input
            type="checkbox"
            className="accent-[var(--color-accent)]"
            checked={halfSize}
            onChange={(event) => setHalfSize(event.target.checked)}
          />
          {t('tools.raw.halfSize')}
        </label>
      </div>

      {/* Panels */}
      <aside className="flex flex-col gap-3 self-start xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto xl:pr-1">
        <Histogram
          data={ready ? histogram : null}
          clipWarning={clipWarning}
          onToggleClip={(bit) => setClipWarning((value) => value ^ bit)}
        />

        <fieldset disabled={!ready} className="flex flex-col gap-3 disabled:opacity-50">
          <Section title={t('tools.raw.basic')} icon="mingcute:sun-line">
            <div className="flex flex-col gap-2 rounded-xl bg-gray-50 p-2.5 dark:bg-zinc-800/60">
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-xs text-gray-700 dark:text-gray-300">{t('tools.raw.profile')}</span>
                <Select
                  value={currentProfileId}
                  onChange={(event) => chooseProfile(event.target.value)}
                  className="max-w-60 min-w-0 flex-1 py-1 text-xs"
                  title={settings.look?.name}
                  aria-label={t('tools.raw.profile')}
                >
                  <option value="default">{t('tools.raw.profileDefault')}</option>
                  {currentProfileId === 'current' && settings.look && (
                    <option value="current">
                      {settings.look.name}
                      {lookMissing ? ` (${t('tools.raw.profileMissingShort')})` : ''}
                    </option>
                  )}
                  {libraryProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.look.name}
                    </option>
                  ))}
                </Select>
              </div>
              {settings.look && lookMissing && (
                <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-300">
                  {t('tools.raw.profileMissing', { name: settings.look.name })}
                </p>
              )}
              {settings.look ? (
                <DevelopSlider
                  label={t('tools.raw.profileAmount')}
                  value={settings.look.amount}
                  min={0}
                  max={200}
                  step={1}
                  defaultValue={100}
                  onChange={(amount) => settings.look && set('look', { ...settings.look, amount })}
                />
              ) : (
                <p className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">{t('tools.raw.profileHint')}</p>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-gray-700 dark:text-gray-300">{t('tools.raw.whiteBalance')}</span>
              <Select
                value={settings.whiteBalance}
                onChange={(event) => setWhiteBalance(event.target.value as WhiteBalanceMode)}
                className="w-40 py-1 text-xs"
                aria-label={t('tools.raw.whiteBalance')}
              >
                {(['asShot', 'auto', 'daylight', 'cloudy', 'shade', 'tungsten', 'fluorescent', 'flash', 'custom'] as WhiteBalanceMode[]).map(
                  (mode) => (
                    <option key={mode} value={mode}>
                      {t(`tools.raw.wb_${mode}`)}
                    </option>
                  ),
                )}
              </Select>
            </div>
            {slider('temperature', t('tools.raw.temperature'))}
            {slider('tint', t('tools.raw.tint'))}
            {info && !info.asShotEstimated && <p className="text-[11px] text-gray-500">{t('tools.raw.asShotUnknown')}</p>}
            <div className="my-1 border-t border-gray-100 dark:border-zinc-800" />
            {slider('exposure', t('tools.raw.exposure'))}
            {slider('contrast', t('tools.raw.contrast'))}
            {slider('highlights', t('tools.raw.highlights'))}
            {slider('shadows', t('tools.raw.shadows'))}
            {slider('whites', t('tools.raw.whites'))}
            {slider('blacks', t('tools.raw.blacks'))}
            <div className="my-1 border-t border-gray-100 dark:border-zinc-800" />
            {slider('clarity', t('tools.raw.clarity'))}
            {slider('dehaze', t('tools.raw.dehaze'))}
            {slider('vibrance', t('tools.raw.vibrance'))}
            {slider('saturation', t('tools.raw.saturation'))}
          </Section>

          <Section title={t('tools.raw.toneCurve')} icon="mingcute:chart-line-line" defaultOpen={false}>
            <CurveEditor curve={settings.curve} onChange={(curve) => set('curve', curve)} />
            <p className="mt-1 text-xs font-medium text-gray-600 dark:text-gray-400">{t('tools.raw.parametric')}</p>
            {(['highlights', 'lights', 'darks', 'shadows'] as const).map((key) => (
              <DevelopSlider
                key={key}
                label={t(`tools.raw.parametric_${key}`)}
                value={settings.parametric[key]}
                min={-100}
                max={100}
                step={1}
                defaultValue={0}
                onChange={(value) => set('parametric', { ...settings.parametric, [key]: value })}
              />
            ))}
          </Section>

          <Section title={t('tools.raw.colorMixer')} icon="mingcute:palette-line" defaultOpen={false}>
            <Segmented
              size="sm"
              label={t('tools.raw.colorMixer')}
              value={hslTab}
              onChange={setHslTab}
              options={[
                { value: 'hue', label: t('tools.raw.hue') },
                { value: 'sat', label: t('tools.raw.saturation') },
                { value: 'lum', label: t('tools.raw.luminance') },
              ]}
            />
            {HSL_BANDS.map((band, i) => (
              <DevelopSlider
                key={`${hslTab}-${band}`}
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: HSL_SWATCHES[i] }} />
                    {t(`tools.raw.band_${band}`)}
                  </span>
                }
                value={settings[hslTab][i]}
                min={-100}
                max={100}
                step={1}
                defaultValue={0}
                track={
                  hslTab === 'hue'
                    ? `linear-gradient(90deg, ${HSL_SWATCHES[(i + 7) % 8]}, ${HSL_SWATCHES[i]}, ${HSL_SWATCHES[(i + 1) % 8]})`
                    : hslTab === 'sat'
                      ? `linear-gradient(90deg, #9ca3af, ${HSL_SWATCHES[i]})`
                      : `linear-gradient(90deg, #111, ${HSL_SWATCHES[i]}, #fff)`
                }
                onChange={(value) => set(hslTab, settings[hslTab].map((v, j) => (j === i ? value : v)))}
              />
            ))}
          </Section>

          <Section title={t('tools.raw.effects')} icon="mingcute:magic-2-line" defaultOpen={false}>
            {(['amount', 'midpoint', 'feather', 'roundness'] as const).map((key) => (
              <DevelopSlider
                key={key}
                label={t(`tools.raw.vignette_${key}`)}
                value={settings.vignette[key]}
                min={key === 'midpoint' || key === 'feather' ? 0 : -100}
                max={100}
                step={1}
                defaultValue={defaults.vignette[key]}
                onChange={(value) => set('vignette', { ...settings.vignette, [key]: value })}
              />
            ))}
          </Section>

          <Section title={t('tools.raw.crop')} icon="mingcute:scissors-line" defaultOpen={false}>
            <div className="flex items-center gap-2">
              <ToolButton
                size="sm"
                variant={cropMode ? 'primary' : 'secondary'}
                icon={cropMode ? 'mingcute:check-line' : 'mingcute:scissors-line'}
                onClick={() => setCropMode((value) => !value)}
                className="flex-1"
              >
                {cropMode ? t('tools.raw.cropDone') : t('tools.raw.cropEdit')}
              </ToolButton>
              <ToolButton size="sm" variant="ghost" onClick={() => setCrop({ ...FULL_CROP })}>
                {t('tools.raw.reset')}
              </ToolButton>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-gray-700 dark:text-gray-300">{t('tools.raw.aspect')}</span>
              <Select
                value={aspectKey}
                onChange={(event) => applyAspect(event.target.value)}
                className="w-40 py-1 text-xs"
                aria-label={t('tools.raw.aspect')}
              >
                {Object.keys(ASPECTS).map((key) => (
                  <option key={key} value={key}>
                    {key === 'free' ? t('tools.raw.aspectFree') : key === 'original' ? t('tools.raw.aspectOriginal') : key}
                  </option>
                ))}
              </Select>
            </div>
            <DevelopSlider
              label={t('tools.raw.angle')}
              value={settings.crop.angle}
              min={-45}
              max={45}
              step={0.1}
              digits={1}
              defaultValue={0}
              suffix="°"
              onChange={(angle) => setCrop({ ...settings.crop, angle })}
            />
          </Section>
        </fieldset>

        <Section title={t('tools.raw.presets')} icon="mingcute:bookmarks-line">
          <p className="text-xs text-gray-600 dark:text-gray-400">{t('tools.raw.presetsHint')}</p>
          <div className="flex gap-2">
            <ToolButton size="sm" icon="mingcute:file-import-line" onClick={() => xmpInput.current?.click()} className="flex-1">
              {t('tools.raw.importXmp')}
            </ToolButton>
            <input
              ref={xmpInput}
              type="file"
              accept=".xmp,application/rdf+xml"
              multiple
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                if (files.length) onFiles(files)
              }}
            />
          </div>
          {ready && (
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                saveCurrentAsPreset()
              }}
            >
              <input
                value={presetName}
                onChange={(event) => setPresetName(event.target.value)}
                placeholder={t('tools.raw.presetNamePlaceholder')}
                aria-label={t('tools.raw.presetNamePlaceholder')}
                className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100"
              />
              <ToolButton size="sm" type="submit" icon="mingcute:save-2-line">
                {t('tools.raw.saveLook')}
              </ToolButton>
            </form>
          )}
          {presets.length === 0 ? (
            <p className="text-xs text-gray-500">{t('tools.raw.noPresets')}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {presets.map((preset) => (
                <li key={preset.id} className="group flex items-center gap-1 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => applyPreset(preset)}
                    className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm disabled:cursor-not-allowed disabled:opacity-60"
                    title={ready ? t('tools.raw.applyPreset') : t('tools.raw.openFirst')}
                  >
                    <Icon
                      icon={
                        profileIds.has(preset.id)
                          ? 'mingcute:palette-line'
                          : preset.source === 'import'
                            ? 'mingcute:file-import-line'
                            : 'mingcute:bookmark-line'
                      }
                      className="shrink-0 text-gray-400"
                      aria-hidden
                    />
                    <span className="truncate text-gray-800 dark:text-gray-200">{preset.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t('tools.raw.exportPreset', { name: preset.name })}
                    title={t('tools.raw.exportPreset', { name: preset.name })}
                    onClick={() => downloadBlob(new Blob([preset.xmp], { type: 'application/rdf+xml' }), `${preset.name.replace(/[\\/:*?"<>|]+/g, '_')}.xmp`)}
                    className="rounded p-1 text-gray-400 hover:text-gray-900 dark:hover:text-gray-100"
                  >
                    <Icon icon="mingcute:download-2-line" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={t('tools.raw.deletePreset', { name: preset.name })}
                    title={t('tools.raw.deletePreset', { name: preset.name })}
                    onClick={() => persist(presets.filter((entry) => entry.id !== preset.id))}
                    className="rounded p-1 text-gray-400 hover:text-red-600"
                  >
                    <Icon icon="mingcute:delete-2-line" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('tools.raw.export')} icon="mingcute:file-export-line">
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={exportFormat}
              onChange={(event) => setExportFormat(event.target.value as ExportFormat)}
              aria-label={t('tools.raw.exportFormat')}
              className="py-1.5 text-xs"
            >
              <option value="jpeg">JPEG</option>
              <option value="png">PNG</option>
              <option value="webp">WebP</option>
            </Select>
            <Select
              value={exportSize}
              onChange={(event) => setExportSize(event.target.value as (typeof EXPORT_SIZES)[number])}
              aria-label={t('tools.raw.exportSize')}
              className="py-1.5 text-xs"
            >
              {EXPORT_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size === 'full' ? t('tools.raw.sizeFull') : t('tools.raw.sizeLongEdge', { size })}
                </option>
              ))}
            </Select>
          </div>
          {exportFormat !== 'png' && (
            <DevelopSlider
              label={t('tools.raw.quality')}
              value={exportQuality}
              min={10}
              max={100}
              step={1}
              defaultValue={92}
              onChange={setExportQuality}
            />
          )}
          <ToolButton
            variant="primary"
            icon={exporting ? 'mingcute:loading-line' : 'mingcute:download-2-line'}
            onClick={exportImage}
            disabled={!ready || exporting || cropMode}
          >
            {exporting ? t('tools.raw.exporting') : t('tools.raw.exportImage')}
          </ToolButton>
          <ToolButton icon="mingcute:file-export-line" onClick={exportXmp} disabled={!ready}>
            {t('tools.raw.exportXmp')}
          </ToolButton>
          <p className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">{t('tools.raw.exportHint')}</p>
        </Section>
      </aside>
    </div>
  )
}
