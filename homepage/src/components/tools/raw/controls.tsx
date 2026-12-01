'use client'

import { Icon } from '@/components/tools/Icon'
import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import { clsxm } from '@/lib/helper'
import { clamp } from './develop'

/**
 * A Camera Raw style slider: label and value on one line, the track below.
 * Double-click the label or the track to reset it. `toPosition`/`fromPosition`
 * let the track move non-linearly (the temperature slider moves in mireds).
 */
export const DevelopSlider = ({
  label,
  value,
  min,
  max,
  step,
  digits = 0,
  defaultValue,
  track,
  onChange,
  toPosition,
  fromPosition,
  suffix,
}: {
  label: ReactNode
  value: number
  min: number
  max: number
  step: number
  digits?: number
  defaultValue: number
  track?: string
  onChange: (value: number) => void
  toPosition?: (value: number) => number
  fromPosition?: (position: number) => number
  suffix?: string
}) => {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const mapped = !!(toPosition && fromPosition)
  const position = mapped ? toPosition(value) * 1000 : value
  const text = value > 0 && min < 0 ? `+${value.toFixed(digits)}` : value.toFixed(digits)

  const commit = () => {
    if (draft === null) return
    const parsed = Number.parseFloat(draft.replace(/^\+/, ''))
    if (Number.isFinite(parsed)) onChange(clamp(parsed, min, max))
    setDraft(null)
  }

  return (
    <div className="group flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          onDoubleClick={() => onChange(defaultValue)}
          className="cursor-default select-none text-xs text-gray-700 dark:text-gray-300"
        >
          {label}
        </label>
        <input
          aria-label={typeof label === 'string' ? label : undefined}
          value={draft ?? `${text}${suffix ?? ''}`}
          onFocus={(event) => {
            setDraft(text)
            requestAnimationFrame(() => event.target.select())
          }}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
            if (event.key === 'Escape') {
              setDraft(null)
              ;(event.target as HTMLInputElement).blur()
            }
          }}
          className={clsxm(
            'w-16 rounded bg-transparent px-1 py-0.5 text-right font-mono text-xs tabular-nums text-gray-800 dark:text-gray-200',
            'hover:bg-gray-100 focus:bg-white focus:outline-none focus:ring-1 focus:ring-accent dark:hover:bg-zinc-800 dark:focus:bg-zinc-800',
            value !== defaultValue && 'text-accent dark:text-accent',
          )}
        />
      </div>
      <input
        id={id}
        type="range"
        min={mapped ? 0 : min}
        max={mapped ? 1000 : max}
        step={mapped ? 1 : step}
        value={position}
        onChange={(event) => {
          const raw = Number(event.target.value)
          onChange(mapped ? fromPosition(raw / 1000) : raw)
        }}
        onDoubleClick={() => onChange(defaultValue)}
        className="develop-slider h-4 w-full cursor-pointer appearance-none bg-transparent"
        style={{ ['--track' as string]: track ?? 'linear-gradient(90deg, #9ca3af, #9ca3af)' }}
      />
    </div>
  )
}

/** A collapsible panel section (native details/summary). */
export const Section = ({
  title,
  icon,
  defaultOpen = true,
  actions,
  children,
}: {
  title: ReactNode
  icon?: string
  defaultOpen?: boolean
  actions?: ReactNode
  children: ReactNode
}) => (
  <details
    open={defaultOpen}
    className="group/section rounded-2xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
  >
    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold text-gray-900 select-none dark:text-gray-100 [&::-webkit-details-marker]:hidden">
      {icon && <Icon icon={icon} className="text-base opacity-70" aria-hidden />}
      <span className="flex-1">{title}</span>
      {actions && (
        <span className="flex items-center gap-1" onClick={(event) => event.preventDefault()}>
          {actions}
        </span>
      )}
      <Icon
        icon="mingcute:down-line"
        className="text-base opacity-60 transition group-open/section:rotate-180"
        aria-hidden
      />
    </summary>
    <div className="flex flex-col gap-3 px-4 pb-4">{children}</div>
  </details>
)
