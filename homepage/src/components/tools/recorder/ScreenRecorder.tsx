'use client'

import { Icon } from '@/components/tools/Icon'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { downloadBlob, fileStamp, formatBytes, formatDuration, randomId } from '@/lib/tools/files'
import { fixWebmDuration } from '@/lib/tools/webm-duration'
import { Checkbox, Field, Notice, Select, ToolButton, ToolPanel } from '../ui'

/**
 * Screen recorder: the Screen Capture API (getDisplayMedia) picks a screen,
 * window or tab, MediaRecorder encodes it, and the recordings stay in memory
 * until downloaded. Microphone and tab/system audio are mixed into one track
 * with Web Audio, since MediaRecorder only records one audio track.
 */

interface FormatOption {
  id: string
  label: string
  ext: 'mp4' | 'webm'
  /** MIME types to try, best first; the first one the browser supports wins. */
  candidates: string[]
}

const FORMATS: FormatOption[] = [
  {
    id: 'mp4',
    label: 'MP4 (H.264)',
    ext: 'mp4',
    candidates: [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4;codecs=avc1.64002A,mp4a.40.2',
      'video/mp4;codecs=avc1,opus',
      'video/mp4',
    ],
  },
  { id: 'vp9', label: 'WebM (VP9)', ext: 'webm', candidates: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9'] },
  {
    id: 'vp8',
    label: 'WebM (VP8)',
    ext: 'webm',
    candidates: ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'],
  },
]

const QUALITY_BITRATES = { standard: 2_500_000, high: 8_000_000, max: 16_000_000 } as const
type Quality = keyof typeof QUALITY_BITRATES

const RESOLUTIONS = { source: null, '2160': [3840, 2160], '1080': [1920, 1080], '720': [1280, 720] } as const
type Resolution = keyof typeof RESOLUTIONS

type Surface = 'any' | 'monitor' | 'window' | 'browser'

interface Settings {
  format: string
  quality: Quality
  fps: 15 | 30 | 60
  resolution: Resolution
  surface: Surface
  systemAudio: boolean
  microphone: boolean
  countdown: 0 | 3 | 5
}

const DEFAULT_SETTINGS: Settings = {
  format: 'mp4',
  quality: 'high',
  fps: 30,
  resolution: 'source',
  surface: 'any',
  systemAudio: true,
  microphone: false,
  countdown: 3,
}

const SETTINGS_KEY = 'tools.recorder.settings'

interface Recording {
  id: string
  url: string
  blob: Blob
  name: string
  durationMs: number
  width?: number
  height?: number
  formatLabel: string
  createdAt: Date
}

type Phase = 'idle' | 'starting' | 'countdown' | 'recording' | 'paused'

interface Session {
  display: MediaStream
  microphone: MediaStream | null
  audioContext: AudioContext | null
  recorder: MediaRecorder | null
  chunks: Blob[]
  format: FormatOption
  mimeType: string
  /** Size of the captured video, read while the track is live. */
  width?: number
  height?: number
  /** Recorded time before the current run (pauses split runs). */
  elapsedBefore: number
  runStartedAt: number
  countdownTimer?: ReturnType<typeof setInterval>
  stopped: boolean
}

const supportedMime = (format: FormatOption) =>
  typeof MediaRecorder !== 'undefined' ? format.candidates.find((type) => MediaRecorder.isTypeSupported(type)) : undefined

export const ScreenRecorder = () => {
  const t = useTranslation()
  const [supported, setSupported] = useState<boolean | null>(null)
  // Every format until feature detection has run (and in the pre-rendered HTML); then the ones this browser can record.
  const [formats, setFormats] = useState<FormatOption[]>(FORMATS)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [phase, setPhase] = useState<Phase>('idle')
  const [countdown, setCountdown] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [bytes, setBytes] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [recordings, setRecordings] = useState<Recording[]>([])
  const [captureInfo, setCaptureInfo] = useState<string | null>(null)

  const session = useRef<Session | null>(null)
  const preview = useRef<HTMLVideoElement>(null)
  // For the unmount cleanup, which must free the latest list.
  const recordingsRef = useRef(recordings)
  useEffect(() => {
    recordingsRef.current = recordings
  }, [recordings])

  // Feature detection and saved settings, after mount (the HTML is pre-rendered).
  useEffect(() => {
    const ok =
      typeof window !== 'undefined' &&
      !!navigator.mediaDevices?.getDisplayMedia &&
      typeof MediaRecorder !== 'undefined'
    const available = ok ? FORMATS.filter((format) => supportedMime(format)) : []
    setSupported(ok && available.length > 0)
    setFormats(available)
    let saved: Partial<Settings> = {}
    try {
      saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
    } catch {}
    setSettings((current) => {
      const next = { ...current, ...saved }
      if (!available.some((format) => format.id === next.format)) next.format = available[0]?.id ?? current.format
      return next
    })
  }, [])

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((current) => {
      const next = { ...current, [key]: value }
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  }

  const releaseStreams = (s: Session) => {
    s.display.getTracks().forEach((track) => track.stop())
    s.microphone?.getTracks().forEach((track) => track.stop())
    s.audioContext?.close().catch(() => {})
    if (s.countdownTimer) clearInterval(s.countdownTimer)
    if (preview.current) preview.current.srcObject = null
  }

  const currentElapsed = (s: Session) =>
    s.elapsedBefore + (s.recorder?.state === 'recording' ? performance.now() - s.runStartedAt : 0)

  const finish = useCallback(
    async (s: Session) => {
      const durationMs = currentElapsed(s)
      releaseStreams(s)
      session.current = null
      setPhase('idle')
      setCaptureInfo(null)
      if (!s.chunks.length) return
      let blob = new Blob(s.chunks, { type: s.mimeType.split(';')[0] })
      if (s.format.ext === 'webm') blob = await fixWebmDuration(blob, durationMs)
      const createdAt = new Date()
      setRecordings((list) => [
        {
          id: randomId(),
          url: URL.createObjectURL(blob),
          blob,
          name: `screen-recording-${fileStamp(createdAt)}.${s.format.ext}`,
          durationMs,
          width: s.width,
          height: s.height,
          formatLabel: s.format.label,
          createdAt,
        },
        ...list,
      ])
    },
     
    [],
  )

  const stop = useCallback(() => {
    const s = session.current
    if (!s || s.stopped) return
    s.stopped = true
    if (s.recorder && s.recorder.state !== 'inactive') {
      // Freeze the timer now; onstop arrives after the last chunk.
      s.elapsedBefore = currentElapsed(s)
      s.runStartedAt = performance.now()
      s.recorder.onstop = () => finish({ ...s, recorder: null })
      s.recorder.stop()
    } else {
      // Stopped during the countdown: nothing was recorded.
      releaseStreams(s)
      session.current = null
      setPhase('idle')
      setCaptureInfo(null)
    }
     
  }, [finish])

  const beginRecording = (s: Session, stream: MediaStream) => {
    const recorder = new MediaRecorder(stream, {
      mimeType: s.mimeType,
      videoBitsPerSecond: QUALITY_BITRATES[settings.quality],
      audioBitsPerSecond: 160_000,
    })
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        s.chunks.push(event.data)
        setBytes((total) => total + event.data.size)
      }
    }
    recorder.onerror = () => {
      setError(t('tools.recorder.errorRecorder'))
      stop()
    }
    s.recorder = recorder
    s.runStartedAt = performance.now()
    recorder.start(1000)
    setPhase('recording')
  }

  const start = async () => {
    setError(null)
    setWarning(null)
    setBytes(0)
    setElapsed(0)
    const format = formats.find((f) => f.id === settings.format) ?? formats[0]
    const mimeType = format && supportedMime(format)
    if (!format || !mimeType) return
    setPhase('starting')

    const size = RESOLUTIONS[settings.resolution]
    let display: MediaStream
    try {
      display = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: settings.fps, max: settings.fps },
          ...(size ? { width: { ideal: size[0] }, height: { ideal: size[1] } } : {}),
          ...(settings.surface !== 'any' ? { displaySurface: settings.surface } : {}),
        },
        audio: settings.systemAudio,
        // Chromium-only hints; other browsers ignore them.
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
        systemAudio: settings.systemAudio ? 'include' : 'exclude',
      } as DisplayMediaStreamOptions)
    } catch (err) {
      setPhase('idle')
      // Closing the picker is a NotAllowedError too; say nothing then.
      if (!(err instanceof DOMException && err.name === 'NotAllowedError')) {
        setError(t('tools.recorder.errorStart', { message: err instanceof Error ? err.message : String(err) }))
      }
      return
    }

    let microphone: MediaStream | null = null
    if (settings.microphone) {
      try {
        microphone = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        })
      } catch {
        setWarning(t('tools.recorder.warningMic'))
      }
    }

    const audioTracks = [...display.getAudioTracks(), ...(microphone?.getAudioTracks() ?? [])]
    if (settings.systemAudio && display.getAudioTracks().length === 0) setWarning(t('tools.recorder.warningNoSystemAudio'))

    let audioContext: AudioContext | null = null
    let audioTrack: MediaStreamTrack | undefined = audioTracks[0]
    if (audioTracks.length > 1) {
      audioContext = new AudioContext()
      const destination = audioContext.createMediaStreamDestination()
      for (const track of audioTracks) audioContext.createMediaStreamSource(new MediaStream([track])).connect(destination)
      audioTrack = destination.stream.getAudioTracks()[0]
    }
    const stream = new MediaStream([...display.getVideoTracks(), ...(audioTrack ? [audioTrack] : [])])

    const s: Session = {
      display,
      microphone,
      audioContext,
      recorder: null,
      chunks: [],
      format,
      mimeType,
      elapsedBefore: 0,
      runStartedAt: 0,
      stopped: false,
    }
    session.current = s

    const video = display.getVideoTracks()[0]
    // The browser's own "Stop sharing" button ends the track.
    video.addEventListener('ended', stop)
    const info = video.getSettings()
    s.width = info.width
    s.height = info.height
    if (info.width && info.height) setCaptureInfo(`${info.width} × ${info.height} · ${Math.round(info.frameRate ?? settings.fps)} fps`)
    if (preview.current) {
      preview.current.srcObject = display
      preview.current.play().catch(() => {})
    }

    if (settings.countdown > 0) {
      setPhase('countdown')
      setCountdown(settings.countdown)
      let left = settings.countdown
      s.countdownTimer = setInterval(() => {
        left--
        setCountdown(left)
        if (left <= 0) {
          clearInterval(s.countdownTimer)
          s.countdownTimer = undefined
          if (session.current === s && !s.stopped) beginRecording(s, stream)
        }
      }, 1000)
    } else {
      beginRecording(s, stream)
    }
  }

  const togglePause = () => {
    const s = session.current
    if (!s?.recorder) return
    if (s.recorder.state === 'recording') {
      s.elapsedBefore = currentElapsed(s)
      s.recorder.pause()
      setPhase('paused')
    } else if (s.recorder.state === 'paused') {
      s.runStartedAt = performance.now()
      s.recorder.resume()
      setPhase('recording')
    }
  }

  // Tick the timer while recording.
  useEffect(() => {
    if (phase !== 'recording' && phase !== 'paused') return
    const timer = setInterval(() => {
      if (session.current) setElapsed(currentElapsed(session.current))
    }, 250)
    return () => clearInterval(timer)
     
  }, [phase])

  // Stop capturing and free the recordings when leaving the page.
  useEffect(
    () => () => {
      const s = session.current
      if (s) {
        s.stopped = true
        if (s.recorder && s.recorder.state !== 'inactive') {
          s.recorder.onstop = null
          s.recorder.stop()
        }
        releaseStreams(s)
      }
      recordingsRef.current.forEach((recording) => URL.revokeObjectURL(recording.url))
    },
     
    [],
  )

  const remove = (id: string) => {
    setRecordings((list) => {
      const target = list.find((recording) => recording.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return list.filter((recording) => recording.id !== id)
    })
  }

  const busy = phase !== 'idle'

  if (supported === false) {
    return <Notice tone="warning">{t('tools.recorder.unsupported')}</Notice>
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <ToolPanel className="p-0 sm:p-0 overflow-hidden">
          <div className="relative flex aspect-video items-center justify-center bg-zinc-950">
            <video
              ref={preview}
              muted
              playsInline
              className={clsxm('h-full w-full object-contain', !busy && 'hidden')}
              aria-label={t('tools.recorder.previewLabel')}
            />
            {!busy && (
              <div className="flex flex-col items-center gap-3 px-6 text-center text-zinc-400">
                <Icon icon="mingcute:computer-camera-line" className="text-5xl text-zinc-600" aria-hidden />
                <p className="max-w-sm text-sm">{t('tools.recorder.idleHint')}</p>
              </div>
            )}
            {phase === 'countdown' && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                <span className="text-7xl font-bold text-white tabular-nums" aria-live="assertive">
                  {countdown}
                </span>
              </div>
            )}
            {(phase === 'recording' || phase === 'paused') && (
              <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-sm font-medium text-white">
                <span
                  className={clsxm(
                    'size-2.5 rounded-full',
                    phase === 'recording' ? 'animate-pulse bg-red-500' : 'bg-amber-400',
                  )}
                />
                <span className="tabular-nums">{formatDuration(elapsed)}</span>
                <span className="text-white/60">·</span>
                <span className="tabular-nums text-white/80">{formatBytes(bytes)}</span>
              </div>
            )}
            {captureInfo && busy && (
              <div className="absolute right-3 top-3 rounded-full bg-black/70 px-3 py-1 text-xs text-white/80">
                {captureInfo}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-200 p-3 dark:border-zinc-800">
            {!busy && (
              <ToolButton variant="danger" icon="mingcute:round-fill" onClick={start} disabled={supported === null}>
                {t('tools.recorder.start')}
              </ToolButton>
            )}
            {phase === 'starting' && (
              <ToolButton variant="secondary" icon="mingcute:loading-line" disabled>
                {t('tools.recorder.waiting')}
              </ToolButton>
            )}
            {(phase === 'recording' || phase === 'paused') && (
              <ToolButton
                variant="secondary"
                icon={phase === 'paused' ? 'mingcute:play-line' : 'mingcute:pause-line'}
                onClick={togglePause}
              >
                {phase === 'paused' ? t('tools.recorder.resume') : t('tools.recorder.pause')}
              </ToolButton>
            )}
            {(phase === 'countdown' || phase === 'recording' || phase === 'paused') && (
              <ToolButton variant="primary" icon="mingcute:stop-line" onClick={stop}>
                {phase === 'countdown' ? t('tools.recorder.cancel') : t('tools.recorder.stop')}
              </ToolButton>
            )}
            <p className="ml-auto text-xs text-gray-500 dark:text-gray-400">{t('tools.recorder.memoryNote')}</p>
          </div>
        </ToolPanel>

        {error && <Notice tone="error">{error}</Notice>}
        {warning && <Notice tone="warning">{warning}</Notice>}

        <ToolPanel title={t('tools.recorder.recordings')} icon="mingcute:film-line">
          {recordings.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('tools.recorder.noRecordings')}</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {recordings.map((recording) => (
                <li
                  key={recording.id}
                  className="grid gap-3 rounded-xl border border-gray-200 p-3 sm:grid-cols-[14rem_minmax(0,1fr)] dark:border-zinc-800"
                >
                  <video src={recording.url} controls playsInline className="aspect-video w-full rounded-lg bg-black" />
                  <div className="flex min-w-0 flex-col gap-2">
                    <p className="truncate font-mono text-sm text-gray-900 dark:text-gray-100" title={recording.name}>
                      {recording.name}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {[
                        formatDuration(recording.durationMs),
                        formatBytes(recording.blob.size),
                        recording.width && recording.height ? `${recording.width} × ${recording.height}` : null,
                        recording.formatLabel,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-2">
                      <ToolButton
                        size="sm"
                        variant="primary"
                        icon="mingcute:download-2-line"
                        onClick={() => downloadBlob(recording.blob, recording.name)}
                      >
                        {t('tools.download')}
                      </ToolButton>
                      <ToolButton size="sm" variant="ghost" icon="mingcute:delete-2-line" onClick={() => remove(recording.id)}>
                        {t('tools.delete')}
                      </ToolButton>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </ToolPanel>
      </div>

      <ToolPanel title={t('tools.settings')} icon="mingcute:settings-3-line" className="self-start">
        <fieldset disabled={busy} className="flex flex-col gap-4 disabled:opacity-60">
          <Field label={t('tools.recorder.format')} htmlFor="rec-format">
            <Select id="rec-format" value={settings.format} onChange={(e) => update('format', e.target.value)}>
              {formats.map((format) => (
                <option key={format.id} value={format.id}>
                  {format.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('tools.recorder.quality')} htmlFor="rec-quality">
            <Select id="rec-quality" value={settings.quality} onChange={(e) => update('quality', e.target.value as Quality)}>
              {(Object.keys(QUALITY_BITRATES) as Quality[]).map((quality) => (
                <option key={quality} value={quality}>
                  {t(`tools.recorder.quality_${quality}`)} ({QUALITY_BITRATES[quality] / 1_000_000} Mbps)
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('tools.recorder.resolution')} htmlFor="rec-resolution">
              <Select
                id="rec-resolution"
                value={settings.resolution}
                onChange={(e) => update('resolution', e.target.value as Resolution)}
              >
                <option value="source">{t('tools.recorder.resolutionSource')}</option>
                <option value="2160">4K</option>
                <option value="1080">1080p</option>
                <option value="720">720p</option>
              </Select>
            </Field>
            <Field label={t('tools.recorder.frameRate')} htmlFor="rec-fps">
              <Select
                id="rec-fps"
                value={settings.fps}
                onChange={(e) => update('fps', Number(e.target.value) as Settings['fps'])}
              >
                {[15, 30, 60].map((fps) => (
                  <option key={fps} value={fps}>
                    {fps} fps
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t('tools.recorder.surface')} htmlFor="rec-surface">
            <Select id="rec-surface" value={settings.surface} onChange={(e) => update('surface', e.target.value as Surface)}>
              <option value="any">{t('tools.recorder.surfaceAny')}</option>
              <option value="monitor">{t('tools.recorder.surfaceMonitor')}</option>
              <option value="window">{t('tools.recorder.surfaceWindow')}</option>
              <option value="browser">{t('tools.recorder.surfaceBrowser')}</option>
            </Select>
          </Field>
          <Field label={t('tools.recorder.countdown')} htmlFor="rec-countdown">
            <Select
              id="rec-countdown"
              value={settings.countdown}
              onChange={(e) => update('countdown', Number(e.target.value) as Settings['countdown'])}
            >
              <option value={0}>{t('tools.recorder.countdownNone')}</option>
              <option value={3}>{t('tools.recorder.countdownSeconds', { seconds: 3 })}</option>
              <option value={5}>{t('tools.recorder.countdownSeconds', { seconds: 5 })}</option>
            </Select>
          </Field>
          <div className="flex flex-col gap-3 border-t border-gray-200 pt-4 dark:border-zinc-800">
            <Checkbox
              checked={settings.systemAudio}
              onChange={(value) => update('systemAudio', value)}
              label={t('tools.recorder.systemAudio')}
              description={t('tools.recorder.systemAudioHint')}
            />
            <Checkbox
              checked={settings.microphone}
              onChange={(value) => update('microphone', value)}
              label={t('tools.recorder.microphone')}
            />
          </div>
        </fieldset>
      </ToolPanel>
    </div>
  )
}
