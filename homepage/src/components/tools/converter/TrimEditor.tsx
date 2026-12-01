'use client'

import { Icon } from '@/components/tools/Icon'
import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { ToolButton } from '../ui'
import { drawFilmstrip, type FilmstripSource } from './filmstrip'
import { formatDuration, isTrimmed, type Trim, type VideoProbe } from './video'

type Part = 'start' | 'end' | 'playhead'

const round = (seconds: number) => Math.round(seconds * 100) / 100
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/**
 * How far a drag moves the handle for each pixel the pointer moves, by how
 * far the pointer has strayed above or below the strip: like iOS scrubbing,
 * slide away from it for finer control.
 */
const SPEEDS = [
  { beyond: 0, speed: 1 },
  { beyond: 48, speed: 1 / 2, label: 'scrubHalf' },
  { beyond: 96, speed: 1 / 4, label: 'scrubQuarter' },
  { beyond: 144, speed: 1 / 8, label: 'scrubFine' },
] as const

const speedAt = (clientY: number, rect: DOMRect) => {
  const beyond = Math.max(rect.top - clientY, clientY - rect.bottom, 0)
  return SPEEDS.findLast((entry) => beyond >= entry.beyond) ?? SPEEDS[0]
}

const Filmstrip = memo(function Filmstrip({ file, src, decodable, duration, aspect }: FilmstripSource) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(([entry]) => {
      clearTimeout(timer)
      timer = setTimeout(() => setWidth(Math.round(entry.contentRect.width)), 150)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const element = canvas.current
    if (!element || !width) return
    const controller = new AbortController()
    drawFilmstrip(element, { file, src, decodable, duration, aspect }, controller.signal).catch(() => {})
    return () => controller.abort()
  }, [width, file, src, decodable, duration, aspect])

  return <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
})

/** For videos this browser can't play: the times typed in seconds. */
const TypedTrim = ({ trim, disabled, onChange }: { trim: Trim; disabled?: boolean; onChange: (trim: Trim) => void }) => {
  const t = useTranslation()
  const input =
    'w-24 rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm tabular-nums dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100'
  return (
    <>
      <p className="text-xs text-gray-600 dark:text-gray-400">{t('tools.converter.cannotPreview')}</p>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-xs text-gray-600 dark:text-gray-400">
        <label className="flex flex-col gap-1">
          {t('tools.converter.trimStart')}
          <input
            type="number"
            min={0}
            step={0.1}
            value={trim.start}
            disabled={disabled}
            onChange={(event) => {
              const start = Math.max(0, round(Number(event.target.value) || 0))
              onChange({ start, end: trim.end !== null && trim.end <= start ? null : trim.end })
            }}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('tools.converter.trimEnd')}
          <input
            type="number"
            min={0}
            step={0.1}
            value={trim.end ?? ''}
            disabled={disabled}
            onChange={(event) => {
              const end = event.target.value === '' ? null : round(Number(event.target.value))
              onChange(end === null || end > trim.start ? { ...trim, end } : { start: 0, end })
            }}
            className={input}
          />
        </label>
      </div>
    </>
  )
}

/**
 * Pick the part of a video to keep, as in the iOS Photos trimmer: drag the
 * handles at either end of a strip of frames (the preview follows the
 * handle), and play or scrub what is in between.
 */
export const TrimEditor = ({
  file,
  src,
  probe,
  trim,
  disabled,
  onChange,
}: {
  file: File
  src: string
  /** What's in the file: undefined while reading, null when it can't be read here. */
  probe: VideoProbe | null | undefined
  trim: Trim
  disabled?: boolean
  onChange: (trim: Trim) => void
}) => {
  const t = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const track = useRef<HTMLDivElement>(null)
  /** From the <video> element: its metadata, or 'error' when it can't play the file. */
  const [media, setMedia] = useState<{ duration: number; aspect: number } | 'error' | null>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  /** The trim while a handle is dragged; it is passed on when the handle is let go. */
  const [draft, setDraft] = useState<Trim | null>(null)
  const [drag, setDrag] = useState<{ part: Part; speed: (typeof SPEEDS)[number] } | null>(null)
  const dragging = useRef<{ part: Part; x: number; value: number; resume: boolean } | null>(null)
  const pendingSeek = useRef<number | null>(null)
  const range = useRef({ start: 0, end: Infinity })

  const mediaDuration = media && media !== 'error' && Number.isFinite(media.duration) && media.duration > 0 ? media.duration : null
  const duration = probe?.duration || mediaDuration
  const current = draft ?? trim
  const start = duration ? Math.min(current.start, duration) : current.start
  const end = duration ? Math.min(current.end ?? duration, duration) : Infinity
  const minLength = duration ? Math.min(0.1, duration / 2) : 0.1
  const trimmed = isTrimmed(current)
  const active = !!duration && !disabled

  useEffect(() => {
    range.current = { start, end }
  }, [start, end])

  // While playing, move the playhead every frame and stop at the end of the trim.
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      const element = video.current
      if (!element) return
      if (element.currentTime >= range.current.end && !element.ended) {
        element.pause()
        element.currentTime = range.current.end
      }
      setTime(element.currentTime)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  /** Show `value` in the preview; seeks made while one is running wait for it, so a drag doesn't pile them up. */
  const seek = (value: number) => {
    setTime(value)
    const element = video.current
    if (!element) return
    if (element.seeking) pendingSeek.current = value
    else element.currentTime = value
  }
  const onSeeked = () => {
    const element = video.current
    if (!element || pendingSeek.current === null) return
    element.currentTime = pendingSeek.current
    pendingSeek.current = null
  }

  const togglePlay = () => {
    const element = video.current
    if (!element || !duration) return
    if (!element.paused) return element.pause()
    // Play from the start of the trim when the playhead is outside it or at its end.
    if (element.currentTime < start - 0.01 || element.currentTime >= end - 0.05) element.currentTime = start
    element.play().catch(() => {})
  }

  if (!duration) {
    // Known for good only once both the probe and the player have had their say.
    const unplayable = probe !== undefined && media !== null
    return (
      <div className="mt-2 flex flex-col gap-2 rounded-xl bg-gray-50 p-2.5 dark:bg-zinc-800/60">
        {unplayable ? (
          <TypedTrim trim={trim} disabled={disabled} onChange={onChange} />
        ) : (
          <>
            <video
              src={src}
              muted
              playsInline
              preload="metadata"
              onLoadedMetadata={(event) =>
                setMedia({ duration: event.currentTarget.duration, aspect: event.currentTarget.videoWidth / event.currentTarget.videoHeight })
              }
              onError={() => setMedia('error')}
              className="max-h-64 w-full rounded-lg bg-black"
            />
            <div className="h-12 animate-pulse rounded-lg bg-gray-200 dark:bg-zinc-700" />
          </>
        )}
      </div>
    )
  }

  const percent = (value: number) => (value / duration) * 100
  const limits = (part: Part): [number, number] =>
    part === 'start' ? [0, end - minLength] : part === 'end' ? [start + minLength, duration] : [start, end]
  const trimWith = (part: 'start' | 'end', value: number): Trim =>
    part === 'start'
      ? { start: round(value), end: current.end }
      : { start: current.start, end: value >= duration - 0.005 ? null : round(value) }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!active || !track.current || (event.pointerType === 'mouse' && event.button !== 0)) return
    // A handle, or else the playhead: pressing anywhere on the strip moves it there.
    const part = (((event.target as HTMLElement).closest('[data-part]') as HTMLElement | null)?.dataset.part ?? 'playhead') as Part
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    // Like a native slider, take the focus (which preventDefault stops), so arrow keys go on from here.
    event.currentTarget.querySelector<HTMLElement>(`[data-part=${part}]`)?.focus({ preventScroll: true })
    const element = video.current
    const resume = part === 'playhead' && !!element && !element.paused
    element?.pause()
    const rect = track.current.getBoundingClientRect()
    const value =
      part === 'start' ? start : part === 'end' ? end : clamp(((event.clientX - rect.left) / rect.width) * duration, start, end)
    dragging.current = { part, x: event.clientX, value, resume }
    setDrag({ part, speed: SPEEDS[0] })
    seek(value)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = dragging.current
    if (!state || !track.current) return
    const rect = track.current.getBoundingClientRect()
    const speed = speedAt(event.clientY, rect)
    const [min, max] = limits(state.part)
    state.value = clamp(state.value + ((event.clientX - state.x) / rect.width) * duration * speed.speed, min, max)
    state.x = event.clientX
    if (state.part !== 'playhead') setDraft(trimWith(state.part, state.value))
    seek(state.value)
    if (speed !== drag?.speed) setDrag({ part: state.part, speed })
  }

  const finishDrag = () => {
    const state = dragging.current
    if (!state) return
    dragging.current = null
    setDrag(null)
    if (state.part !== 'playhead') {
      onChange(trimWith(state.part, state.value))
      setDraft(null)
    } else if (state.resume) {
      video.current?.play().catch(() => {})
    }
  }

  const onKeyDown = (part: Part) => (event: KeyboardEvent<HTMLDivElement>) => {
    if (!active) return
    const value = part === 'start' ? start : part === 'end' ? end : time
    const step = event.shiftKey ? 1 : 0.1
    const [min, max] = limits(part)
    const next = (
      {
        ArrowLeft: value - step,
        ArrowDown: value - step,
        ArrowRight: value + step,
        ArrowUp: value + step,
        PageDown: value - 10,
        PageUp: value + 10,
        Home: min,
        End: max,
      } as Record<string, number>
    )[event.key]
    if (next === undefined) return
    event.preventDefault()
    video.current?.pause()
    const clamped = clamp(round(next), min, max)
    if (part !== 'playhead') onChange(trimWith(part, clamped))
    seek(clamped)
  }

  const valueOf = (part: Part) => (part === 'start' ? start : part === 'end' ? end : clamp(time, start, end))
  const sliderProps = (part: Part, label: string) => ({
    'data-part': part,
    role: 'slider',
    tabIndex: active ? 0 : -1,
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': round(duration),
    'aria-valuenow': round(valueOf(part)),
    'aria-valuetext': formatDuration(valueOf(part)),
    'aria-disabled': !active || undefined,
    onKeyDown: onKeyDown(part),
  })
  const frameColor = trimmed ? 'bg-accent text-white dark:text-zinc-900' : 'bg-gray-400 text-white dark:bg-zinc-500 dark:text-zinc-900'
  const dim = 'pointer-events-none absolute inset-y-0 bg-gray-50/75 dark:bg-zinc-900/75'
  const aspect = probe ? probe.width / probe.height : media && media !== 'error' ? media.aspect : 16 / 9

  return (
    <div className="mt-2 flex flex-col gap-2.5 rounded-xl bg-gray-50 p-2.5 dark:bg-zinc-800/60">
      <div className="relative">
        <video
          ref={video}
          src={src}
          playsInline
          preload="metadata"
          onClick={togglePlay}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onSeeked={onSeeked}
          onLoadedMetadata={(event) => {
            setMedia({ duration: event.currentTarget.duration, aspect: event.currentTarget.videoWidth / event.currentTarget.videoHeight })
            // Reopened on a trimmed video: show where the trim starts.
            if (start > 0) seek(start)
          }}
          onError={() => setMedia('error')}
          className="max-h-64 w-full cursor-pointer rounded-lg bg-black"
        />
        {!playing && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
            <span className="flex size-12 items-center justify-center rounded-full bg-black/45 text-2xl text-white backdrop-blur-sm">
              <Icon icon="mingcute:play-fill" />
            </span>
          </span>
        )}
      </div>

      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? t('tools.converter.pause') : t('tools.converter.play')}
          className="flex w-11 shrink-0 items-center justify-center rounded-lg bg-white text-lg text-gray-800 shadow-sm ring-1 ring-gray-200 transition hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent dark:bg-zinc-700 dark:text-gray-100 dark:ring-zinc-600 dark:hover:bg-zinc-600"
        >
          <Icon icon={playing ? 'mingcute:pause-fill' : 'mingcute:play-fill'} aria-hidden />
        </button>
        <div
          className={clsxm('relative h-12 flex-1 touch-none select-none px-4', active ? 'cursor-pointer' : 'opacity-60')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={finishDrag}
        >
          <div ref={track} className="relative h-full">
            <div className="absolute inset-0 overflow-hidden bg-gray-200 dark:bg-zinc-700">
              <Filmstrip file={file} src={src} decodable={!!probe?.decodable} duration={duration} aspect={aspect} />
            </div>
            <div className={clsxm(dim, 'left-0')} style={{ width: `${percent(start)}%` }} />
            <div className={clsxm(dim, 'right-0')} style={{ left: `${percent(end)}%` }} />
            <div
              className={clsxm(
                'pointer-events-none absolute inset-y-0 border-y-[3px]',
                trimmed ? 'border-accent' : 'border-gray-400 dark:border-zinc-500',
              )}
              style={{ left: `${percent(start)}%`, right: `${100 - percent(end)}%` }}
            />
            <div
              {...sliderProps('playhead', t('tools.converter.playhead'))}
              className={clsxm(
                'absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.3),0_1px_3px_rgb(0_0_0/0.4)] transition-opacity',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                drag && drag.part !== 'playhead' && 'opacity-0',
              )}
              style={{ left: `${percent(valueOf('playhead'))}%` }}
            />
            {(['start', 'end'] as const).map((part) => (
              <div
                key={part}
                {...sliderProps(part, t(part === 'start' ? 'tools.converter.trimStartHandle' : 'tools.converter.trimEndHandle'))}
                className={clsxm(
                  'absolute inset-y-0 flex w-4 cursor-ew-resize items-center justify-center transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  // A wider target than it looks, mostly outwards.
                  'before:absolute before:-inset-y-1.5',
                  part === 'start' ? '-translate-x-full rounded-l-md before:-left-2 before:right-0' : 'rounded-r-md before:-right-2 before:left-0',
                  frameColor,
                )}
                style={{ left: `${percent(part === 'start' ? start : end)}%` }}
              >
                <Icon icon={part === 'start' ? 'mingcute:left-line' : 'mingcute:right-line'} className="text-sm" aria-hidden />
              </div>
            ))}
            {drag && (
              <div
                className="pointer-events-none absolute bottom-full mb-2 flex flex-col items-center whitespace-nowrap rounded-md bg-zinc-900/85 px-2 py-0.5 text-white shadow"
                // Centred on the handle, sliding to stay inside the strip near its ends.
                style={{ left: `${percent(valueOf(drag.part))}%`, transform: `translateX(-${percent(valueOf(drag.part))}%)` }}
              >
                <span className="text-xs tabular-nums">{formatDuration(valueOf(drag.part))}</span>
                {'label' in drag.speed && <span className="text-[10px] text-white/75">{t(`tools.converter.${drag.speed.label}`)}</span>}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-xs tabular-nums text-gray-600 dark:text-gray-300">
          {t('tools.converter.keeping', {
            start: formatDuration(start),
            end: formatDuration(end),
            length: formatDuration(end - start),
          })}
        </p>
        <ToolButton
          size="sm"
          variant="ghost"
          icon="mingcute:refresh-anticlockwise-1-line"
          disabled={disabled || !isTrimmed(trim)}
          onClick={() => onChange({ start: 0, end: null })}
        >
          {t('tools.converter.wholeVideo')}
        </ToolButton>
      </div>
      <p className="-mt-1.5 text-xs text-gray-500 dark:text-gray-400">{t('tools.converter.trimHint')}</p>
      {media === 'error' && <p className="text-xs text-amber-700 dark:text-amber-300">{t('tools.converter.noPreview')}</p>}
    </div>
  )
}
