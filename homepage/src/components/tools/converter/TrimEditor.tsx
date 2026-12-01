'use client'

import { useRef } from 'react'
import { useTranslation } from '@/i18n'
import { ToolButton } from '../ui'
import { formatDuration, type Trim } from './video'

const INPUT_CLASS =
  'w-24 rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm tabular-nums dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100'

const round = (seconds: number) => Math.round(seconds * 10) / 10

/**
 * Pick the part of a video to keep: play it, then set the start and end to
 * the playhead, or type them in seconds.
 */
export const TrimEditor = ({
  src,
  duration,
  trim,
  disabled,
  onChange,
}: {
  src: string
  duration: number | null
  trim: Trim
  disabled?: boolean
  onChange: (trim: Trim) => void
}) => {
  const t = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const max = duration ?? Infinity

  const setStart = (value: number) => {
    const start = Math.max(0, Math.min(round(value), max - 0.1))
    onChange({ start, end: trim.end !== null && trim.end <= start ? null : trim.end })
  }
  const setEnd = (value: number | null) => {
    if (value === null || value >= max) return onChange({ ...trim, end: null })
    const end = round(value)
    onChange(end > trim.start ? { ...trim, end } : { start: 0, end })
  }
  const playhead = () => video.current?.currentTime ?? 0

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-xl bg-gray-50 p-2.5 dark:bg-zinc-800/60">
      <video ref={video} src={src} controls playsInline preload="metadata" className="max-h-64 w-full rounded-lg bg-black" />
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-xs text-gray-600 dark:text-gray-400">
        <label className="flex flex-col gap-1">
          {t('tools.converter.trimStart')}
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              step={0.1}
              value={trim.start}
              disabled={disabled}
              onChange={(event) => setStart(Number(event.target.value) || 0)}
              className={INPUT_CLASS}
            />
            <ToolButton size="sm" variant="ghost" icon="mingcute:map-pin-line" disabled={disabled} onClick={() => setStart(playhead())}>
              {t('tools.converter.setToPlayhead')}
            </ToolButton>
          </span>
        </label>
        <label className="flex flex-col gap-1">
          {t('tools.converter.trimEnd')}
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              step={0.1}
              value={trim.end ?? ''}
              placeholder={duration ? String(round(duration)) : ''}
              disabled={disabled}
              onChange={(event) => setEnd(event.target.value === '' ? null : Number(event.target.value))}
              className={INPUT_CLASS}
            />
            <ToolButton size="sm" variant="ghost" icon="mingcute:map-pin-line" disabled={disabled} onClick={() => setEnd(playhead())}>
              {t('tools.converter.setToPlayhead')}
            </ToolButton>
          </span>
        </label>
        <ToolButton
          size="sm"
          variant="ghost"
          icon="mingcute:refresh-anticlockwise-1-line"
          disabled={disabled || (trim.start === 0 && trim.end === null)}
          onClick={() => onChange({ start: 0, end: null })}
        >
          {t('tools.converter.wholeVideo')}
        </ToolButton>
      </div>
      <p className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
        {t('tools.converter.keeping', {
          start: formatDuration(trim.start),
          end: formatDuration(trim.end ?? duration ?? NaN),
          length: formatDuration((trim.end ?? duration ?? NaN) - trim.start),
        })}
      </p>
    </div>
  )
}
