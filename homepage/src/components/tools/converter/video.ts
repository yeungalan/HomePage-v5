/**
 * The video side of the converter, with two engines:
 *
 * - WebCodecs, the browser's own (usually hardware) decoders and encoders,
 *   driven by Mediabunny, which also reads and writes the containers. Used for
 *   MP4, WebM, MOV, MKV and M4A: fast, and streams that need no change (a MOV
 *   to MP4 remux, say) are copied as they are. Browsers without an AAC
 *   encoder get Mediabunny's WebAssembly one.
 * - ffmpeg.wasm for animated GIF and WebP and MP3, and as the fallback for
 *   inputs WebCodecs can't decode (AVI, WMV, FLV, ProRes in most browsers…).
 *   Slower: software, single-threaded.
 */

import type { VideoCodec } from 'mediabunny'

export type VideoFormat = 'mp4' | 'webm' | 'mov' | 'mkv' | 'gif' | 'webp' | 'mp3' | 'm4a'
export type VideoKind = 'video' | 'animation' | 'audio'
export type VideoCodecChoice = 'auto' | VideoCodec
export type VideoQuality = 'original' | 'high' | 'medium' | 'low'

export interface VideoOutputSpec {
  label: string
  ext: string
  mime: string
  kind: VideoKind
  /** Video codecs the container holds, most compatible first. */
  codecs: VideoCodec[]
}

export const VIDEO_OUTPUTS: Record<VideoFormat, VideoOutputSpec> = {
  mp4: { label: 'MP4', ext: 'mp4', mime: 'video/mp4', kind: 'video', codecs: ['avc', 'hevc', 'av1', 'vp9'] },
  webm: { label: 'WebM', ext: 'webm', mime: 'video/webm', kind: 'video', codecs: ['vp9', 'av1', 'vp8'] },
  mov: { label: 'MOV', ext: 'mov', mime: 'video/quicktime', kind: 'video', codecs: ['avc', 'hevc'] },
  mkv: { label: 'MKV', ext: 'mkv', mime: 'video/x-matroska', kind: 'video', codecs: ['avc', 'hevc', 'vp9', 'av1', 'vp8'] },
  gif: { label: 'GIF', ext: 'gif', mime: 'image/gif', kind: 'animation', codecs: [] },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', kind: 'animation', codecs: [] },
  mp3: { label: 'MP3', ext: 'mp3', mime: 'audio/mpeg', kind: 'audio', codecs: [] },
  m4a: { label: 'M4A (AAC)', ext: 'm4a', mime: 'audio/mp4', kind: 'audio', codecs: [] },
}

export const VIDEO_FORMAT_GROUPS: { kind: VideoKind; formats: VideoFormat[] }[] = [
  { kind: 'video', formats: ['mp4', 'webm', 'mov', 'mkv'] },
  { kind: 'animation', formats: ['gif', 'webp'] },
  { kind: 'audio', formats: ['mp3', 'm4a'] },
]

export const CODEC_LABELS: Record<VideoCodec, string> = {
  avc: 'H.264',
  hevc: 'HEVC (H.265)',
  vp9: 'VP9',
  av1: 'AV1',
  vp8: 'VP8',
  prores: 'ProRes',
}

/**
 * Codecs ffmpeg.wasm can encode when WebCodecs can't. Its single-threaded
 * build has no AV1 encoder, and libx265 hangs without threads, so HEVC is
 * only offered where the browser encodes it.
 */
const FFMPEG_ENCODERS: Partial<Record<VideoCodec, string>> = {
  avc: 'libx264',
  vp9: 'libvpx-vp9',
  vp8: 'libvpx',
}

export const canFFmpegEncode = (codec: VideoCodec) => codec in FFMPEG_ENCODERS

/**
 * Formats whose audio is always AAC. MP4 and MOV can hold Opus or PCM too,
 * but QuickTime, iOS, video editors and many TVs play those silent.
 */
const AAC_FORMATS = new Set<VideoFormat>(['mp4', 'mov', 'm4a'])

/** Short-side sizes offered ("1080p"), and frame rates. 0 keeps the original. */
export const RESOLUTIONS = [0, 2160, 1440, 1080, 720, 480, 360]
export const ANIMATION_RESOLUTIONS = [0, 720, 480, 360, 240]
export const FRAME_RATES = [0, 60, 30, 25, 24, 15]
export const ANIMATION_FRAME_RATES = [30, 24, 15, 12, 10]

/** Files treated as video even when the browser reports no video MIME type. */
export const VIDEO_EXTENSIONS = new Set([
  'mp4', 'm4v', 'mov', 'qt', 'webm', 'mkv', 'avi', 'wmv', 'flv', '3gp', '3g2', 'ts', 'mts', 'm2ts', 'mpg', 'mpeg', 'ogv', 'mxf',
])
export const VIDEO_ACCEPT = `video/*,${[...VIDEO_EXTENSIONS].map((ext) => `.${ext}`).join(',')}`

export const isVideoFile = (file: File, ext: string) =>
  file.type.startsWith('video/') || (VIDEO_EXTENSIONS.has(ext) && !file.type.startsWith('image/'))

export interface VideoSettings {
  format: VideoFormat
  codec: VideoCodecChoice
  quality: VideoQuality
  /** Maximum short side in pixels (1080 = 1080p); 0 keeps it. Never upscales. */
  resolution: number
  /** Maximum frame rate; 0 keeps it. */
  fps: number
  keepAudio: boolean
  /** The same two for GIF and animated WebP, which want much smaller values. */
  animationResolution: number
  animationFps: number
}

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  format: 'mp4',
  codec: 'auto',
  quality: 'original',
  resolution: 0,
  fps: 0,
  keepAudio: true,
  animationResolution: 480,
  animationFps: 15,
}

/** A part of the video to keep, in seconds; `end` null = to the end. */
export interface Trim {
  start: number
  end: number | null
}

export const isTrimmed = (trim?: Trim) => !!trim && (trim.start > 0 || trim.end !== null)

/** The settings (and trim) that change a video's output, as a string to compare runs with. */
export const videoSettingsKey = (settings: VideoSettings, trim?: Trim): string => {
  const kind = VIDEO_OUTPUTS[settings.format].kind
  return JSON.stringify([
    settings.format,
    settings.quality,
    kind === 'video' ? [settings.codec, settings.resolution, settings.fps, settings.keepAudio] : null,
    kind === 'animation' ? [settings.animationResolution, settings.animationFps] : null,
    isTrimmed(trim) ? [trim!.start, trim!.end] : null,
  ])
}

export const videoOutputName = (inputName: string, format: VideoFormat): string => {
  const dot = inputName.lastIndexOf('.')
  const base = dot > 0 ? inputName.slice(0, dot) : inputName || 'video'
  const inputExt = dot > 0 ? inputName.slice(dot + 1).toLowerCase() : ''
  const ext = VIDEO_OUTPUTS[format].ext
  return inputExt === ext ? `${base}-converted.${ext}` : `${base}.${ext}`
}

export const formatDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '–'
  // Counted in tenths, so 2.3 doesn't come out as 2.2999… and show as 2.2.
  const totalTenths = Math.floor(seconds * 10 + 1e-6)
  const whole = Math.floor(totalTenths / 10)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  const tenths = seconds < 60 ? `.${totalTenths % 10}` : ''
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}${tenths}`
}

// ---------------------------------------------------------------------------
// Probing

export interface VideoProbe {
  /** Seconds, if known. */
  duration: number | null
  /** Display size (after rotation and pixel aspect ratio). */
  width: number
  height: number
  videoCodec: VideoCodec | null
  audioCodec: string | null
  fps: number | null
  hasAudio: boolean
  /** WebCodecs can decode the video track. */
  decodable: boolean
}

const loadMediabunny = () => import('mediabunny')

let aacEncoder: Promise<boolean> | null = null

/**
 * Whether AAC can be encoded here: by the browser, or else (Firefox, Chrome
 * on Linux) by FFmpeg's AAC encoder compiled to WebAssembly, which Mediabunny
 * then uses. That is loaded the first time it's needed (about 300 kB gzipped).
 * The browser is asked directly, not through Mediabunny's canEncodeAudio,
 * which would remember its "no" after the encoder is registered.
 */
const ensureAacEncoder = () =>
  (aacEncoder ??= (async () => {
    try {
      const config = { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 }
      if ((await AudioEncoder.isConfigSupported(config)).supported) return true
    } catch {
      // No AudioEncoder, or it rejects the config: use the extension.
    }
    try {
      const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
      registerAacEncoder()
      return true
    } catch {
      aacEncoder = null // Try again next time (a dropped connection, say).
      return false
    }
  })())

/** What's in the file, read by Mediabunny; null when it can't read the container (AVI…). */
export const probeVideo = async (file: File): Promise<VideoProbe | null> => {
  const mb = await loadMediabunny()
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  try {
    if (!(await input.canRead())) return null
    const video = await input.getPrimaryVideoTrack()
    if (!video) return null
    const audio = await input.getPrimaryAudioTrack()
    const [width, height, videoCodec, decodable] = await Promise.all([
      video.getDisplayWidth(),
      video.getDisplayHeight(),
      video.getCodec(),
      typeof VideoDecoder === 'undefined' ? false : video.canDecode().catch(() => false),
    ])
    let duration = await input.getDurationFromMetadata().catch(() => null)
    if (!duration) duration = await input.computeDuration().catch(() => null)
    const stats = await video.computePacketStats(120).catch(() => null)
    const fps = stats && Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > 0 ? stats.averagePacketRate : null
    return {
      duration: duration || null,
      width,
      height,
      videoCodec,
      audioCodec: audio ? await audio.getCodec() : null,
      fps,
      hasAudio: !!audio,
      decodable,
    }
  } catch {
    return null
  } finally {
    input.dispose()
  }
}

/** Video codecs this browser's WebCodecs can encode (checked at 1080p). */
export const encodableVideoCodecs = async (): Promise<Set<VideoCodec>> => {
  if (typeof VideoEncoder === 'undefined') return new Set()
  const mb = await loadMediabunny()
  return new Set(await mb.getEncodableVideoCodecs(['avc', 'hevc', 'vp9', 'av1', 'vp8'], { width: 1920, height: 1080 }))
}

/** The output size for a short-side limit, in even numbers (needed by 4:2:0 codecs); null keeps the size. */
export const targetSize = (width: number, height: number, shortSide: number): [number, number] | null => {
  const short = Math.min(width, height)
  if (!shortSide || !short || shortSide >= short) return null
  const k = shortSide / short
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)
  return [even(width * k), even(height * k)]
}

// ---------------------------------------------------------------------------
// WebCodecs (Mediabunny)

export class VideoConvertError extends Error {
  constructor(
    readonly code: 'noVideo' | 'av1' | 'noEncoder',
    message: string = code,
  ) {
    super(message)
  }
}

export type WebCodecsResult =
  | { ok: true; blob: Blob }
  /** This engine can't do it; try ffmpeg. */
  | { ok: false; reason: string }

export interface JobOptions {
  onProgress: (fraction: number) => void
  signal: AbortSignal
}

/**
 * Convert with WebCodecs. Resolves `{ ok: false }` when the browser can't
 * decode or encode what's needed, so the caller can fall back to ffmpeg.
 */
export const convertWithWebCodecs = async (
  file: File,
  settings: VideoSettings,
  probe: VideoProbe,
  trim: Trim | undefined,
  { onProgress, signal }: JobOptions,
): Promise<WebCodecsResult> => {
  const spec = VIDEO_OUTPUTS[settings.format]
  if (spec.kind === 'animation' || settings.format === 'mp3') return { ok: false, reason: 'format' }
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') return { ok: false, reason: 'webcodecs' }
  if (spec.kind === 'video' && !probe.decodable) return { ok: false, reason: 'undecodable' }

  const mb = await loadMediabunny()
  const transcode = settings.quality !== 'original'
  const quality = new mb.Quality(settings.quality === 'original' ? 'high' : settings.quality)

  let videoOptions: import('mediabunny').ConversionVideoOptions = { discard: true }
  if (spec.kind === 'video') {
    const size = targetSize(probe.width, probe.height, settings.resolution)
    const frameRate = settings.fps && (!probe.fps || settings.fps < probe.fps - 0.5) ? settings.fps : undefined
    let codec: VideoCodec | null
    if (settings.codec !== 'auto') {
      codec = settings.codec
    } else if (probe.videoCodec && spec.codecs.includes(probe.videoCodec) && !transcode && !size && !frameRate) {
      // Nothing about the picture changes: copy it in its own codec.
      codec = probe.videoCodec
    } else {
      codec = await mb.getFirstEncodableVideoCodec(spec.codecs, {
        width: size?.[0] ?? probe.width,
        height: size?.[1] ?? probe.height,
        quality,
      })
    }
    if (!codec) return { ok: false, reason: 'no encodable codec' }
    // Passing a quality makes Mediabunny re-encode, so "original" passes none.
    videoOptions = {
      codec,
      ...(transcode ? { quality } : {}),
      ...(size ? { width: size[0], height: size[1], fit: 'fill' as const } : {}),
      ...(frameRate ? { frameRate } : {}),
    }
  }

  const keepAudio = spec.kind === 'audio' || settings.keepAudio
  const aac = AAC_FORMATS.has(settings.format)
  const audioOptions: import('mediabunny').ConversionAudioOptions = keepAudio
    ? { ...(transcode ? { quality } : {}), ...(aac ? { codec: 'aac' as const } : {}) }
    : { discard: true }
  if (spec.kind === 'audio' && !probe.hasAudio) return { ok: false, reason: 'no audio' }
  // AAC is copied when the audio already is; anything else needs an AAC
  // encoder, else ffmpeg, which has one, does the job.
  if (aac && keepAudio && probe.hasAudio && (transcode || probe.audioCodec !== 'aac') && !(await ensureAacEncoder())) {
    return { ok: false, reason: 'no aac encoder' }
  }

  const format =
    settings.format === 'webm'
      ? new mb.WebMOutputFormat()
      : settings.format === 'mkv'
        ? new mb.MkvOutputFormat()
        : settings.format === 'mov'
          ? new mb.MovOutputFormat({ fastStart: 'in-memory' })
          : new mb.Mp4OutputFormat({ fastStart: 'in-memory' })

  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  try {
    const output = new mb.Output({ format, target: new mb.BufferTarget() })
    const trimmed = isTrimmed(trim)
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: videoOptions,
      audio: audioOptions,
      ...(trimmed ? { trim: { start: trim!.start, ...(trim!.end !== null ? { end: trim!.end } : {}) } } : {}),
      copy: {
        // Lets AAC audio (whose encoder delay starts it a few ms early) be
        // copied instead of re-encoded; audio and video stay in sync.
        shiftTolerance: 0.1,
        // A trim should cut where asked, not at the nearest key frame.
        ...(trimmed ? { boundaryTolerance: 0.05 } : {}),
      },
    })
    const dropped = (type: 'video' | 'audio') =>
      conversion.discardedTracks.find((entry) => entry.track.type === type && entry.reason !== 'discarded_by_user')
    const videoDropped = spec.kind === 'video' ? dropped('video') : undefined
    if (!conversion.isValid || videoDropped) {
      return { ok: false, reason: videoDropped?.reason ?? conversion.discardedTracks.map((entry) => entry.reason).join(', ') }
    }
    // No encoder here for the audio this container needs (AAC for MOV on some
    // systems): ffmpeg has one, so let it do the job rather than lose the sound.
    if (keepAudio && probe.hasAudio && dropped('audio')) return { ok: false, reason: 'audio not encodable' }

    conversion.onProgress = (fraction) => onProgress(fraction)
    const onAbort = () => void conversion.cancel()
    signal.addEventListener('abort', onAbort)
    try {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      await conversion.execute()
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
    const buffer = (output.target as InstanceType<typeof mb.BufferTarget>).buffer
    if (!buffer?.byteLength) return { ok: false, reason: 'empty output' }
    return { ok: true, blob: new Blob([buffer], { type: spec.mime }) }
  } finally {
    input.dispose()
  }
}

// ---------------------------------------------------------------------------
// ffmpeg.wasm

const CRF: Record<string, Record<VideoQuality, number>> = {
  libx264: { original: 20, high: 20, medium: 24, low: 28 },
  'libvpx-vp9': { original: 32, high: 32, medium: 36, low: 41 },
  libvpx: { original: 8, high: 8, medium: 16, low: 28 },
}
const AUDIO_BITRATE: Record<VideoQuality, string> = { original: '192k', high: '192k', medium: '160k', low: '128k' }

/** Scale so the short side is at most `shortSide`, keeping the aspect ratio, in even sizes. */
const shortSideScale = (shortSide: number, flags = '') =>
  `scale=w='if(gte(iw,ih),-2,trunc(min(${shortSide},iw)/2)*2)':h='if(gte(iw,ih),trunc(min(${shortSide},ih)/2)*2,-2)'${flags}`

/** The ffmpeg arguments for a video job; `input` is the source path, `output` the result's. */
export const buildVideoArgs = (
  input: string,
  output: string,
  settings: VideoSettings,
  probe: VideoProbe | null,
  trim?: Trim,
): string[] => {
  const spec = VIDEO_OUTPUTS[settings.format]
  const { quality } = settings
  const args = ['-hide_banner', '-y', '-nostdin']
  if (trim && trim.start > 0) args.push('-ss', trim.start.toFixed(3))
  args.push('-i', input)
  if (trim && trim.end !== null) args.push('-t', Math.max(0.05, trim.end - trim.start).toFixed(3))

  if (spec.kind === 'audio') {
    args.push('-vn', '-map', '0:a:0')
    if (settings.format === 'mp3') {
      args.push('-c:a', 'libmp3lame', '-q:a', { original: '0', high: '2', medium: '4', low: '6' }[quality])
    } else {
      args.push('-c:a', 'aac', '-b:a', { original: '256k', high: '256k', medium: '192k', low: '128k' }[quality])
    }
    args.push(output)
    return args
  }

  if (spec.kind === 'animation') {
    // Never more frames per second than the source has.
    const fps = probe?.fps ? Math.min(settings.animationFps, Math.round(probe.fps * 100) / 100) : settings.animationFps
    const filters = [`fps=${fps}`]
    if (settings.animationResolution) filters.push(shortSideScale(settings.animationResolution, ':flags=lanczos'))
    args.push('-an', '-map', '0:v:0')
    if (settings.format === 'gif') {
      args.push(
        '-filter_complex',
        `[0:v:0]${filters.join(',')},split[a][b];[a]palettegen=stats_mode=diff[p];` +
          '[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
      )
    } else {
      args.push('-vf', filters.join(','), '-c:v', 'libwebp_anim', '-compression_level', '4')
      args.push('-quality', { original: '85', high: '85', medium: '75', low: '60' }[quality])
    }
    args.push('-loop', '0', output)
    return args
  }

  const codec: VideoCodec = settings.codec === 'auto' ? (settings.format === 'webm' ? 'vp9' : 'avc') : settings.codec
  const encoder = FFMPEG_ENCODERS[codec]
  if (!encoder) throw new VideoConvertError('av1')
  args.push('-map', '0:v:0')
  if (settings.keepAudio) args.push('-map', '0:a:0?')
  if (settings.resolution) args.push('-vf', shortSideScale(settings.resolution))
  if (settings.fps) args.push('-fpsmax', String(settings.fps))
  args.push('-c:v', encoder, '-crf', String(CRF[encoder][quality]))
  if (encoder === 'libx264') args.push('-preset', 'veryfast', '-pix_fmt', 'yuv420p')
  if (encoder.startsWith('libvpx')) args.push('-b:v', encoder === 'libvpx' ? '8M' : '0', '-deadline', 'realtime', '-cpu-used', '8')
  if (encoder === 'libvpx-vp9') args.push('-row-mt', '1')
  if (settings.keepAudio) {
    args.push(...(settings.format === 'webm' ? ['-c:a', 'libopus'] : ['-c:a', 'aac']), '-b:a', AUDIO_BITRATE[quality])
  }
  if (settings.format === 'mp4' || settings.format === 'mov') args.push('-movflags', '+faststart')
  args.push(output)
  return args
}

/** How long the output runs, for ffmpeg's progress (which reports output time). */
export const expectedDuration = (probe: VideoProbe | null, trim?: Trim): number | null => {
  const end = trim?.end ?? probe?.duration ?? null
  if (end === null) return null
  return Math.max(0.05, end - (trim?.start ?? 0))
}
