'use client'

/**
 * Building blocks shared by the browser tools under /projects/tools: panels,
 * buttons, form fields and a drag-and-drop file zone, in the site's style.
 */

import { Icon } from '@/components/tools/Icon'
import type { ButtonHTMLAttributes, ChangeEvent, DragEvent, ReactNode, SelectHTMLAttributes } from 'react'
import { useId, useRef, useState } from 'react'
import { clsxm } from '@/lib/helper'

export const ToolPanel = ({
  title,
  icon,
  actions,
  className,
  children,
}: {
  title?: ReactNode
  icon?: string
  actions?: ReactNode
  className?: string
  children: ReactNode
}) => (
  <section
    className={clsxm(
      'rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900',
      className,
    )}
  >
    {(title || actions) && (
      <div className="mb-4 flex items-center justify-between gap-3">
        {title && (
          <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-gray-100">
            {icon && <Icon icon={icon} className="text-lg opacity-80" aria-hidden />}
            {title}
          </h2>
        )}
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    )}
    {children}
  </section>
)

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-white shadow-sm hover:brightness-110 active:brightness-95 dark:text-zinc-900',
  secondary:
    'border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100 dark:hover:bg-zinc-700',
  ghost: 'text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-zinc-800',
  danger: 'bg-red-500 text-white shadow-sm hover:bg-red-600 active:bg-red-700',
}

export const ToolButton = ({
  variant = 'secondary',
  size = 'md',
  icon,
  className,
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: 'sm' | 'md'
  icon?: string
}) => (
  <button
    type={type}
    className={clsxm(
      'inline-flex select-none items-center justify-center gap-1.5 rounded-lg font-medium transition',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
      'disabled:pointer-events-none disabled:opacity-45',
      size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
      BUTTON_STYLES[variant],
      className,
    )}
    {...props}
  >
    {icon && <Icon icon={icon} className={size === 'sm' ? 'text-sm' : 'text-base'} aria-hidden />}
    {children}
  </button>
)

export const Field = ({
  label,
  hint,
  htmlFor,
  className,
  children,
}: {
  label: ReactNode
  hint?: ReactNode
  htmlFor?: string
  className?: string
  children: ReactNode
}) => (
  <div className={clsxm('flex flex-col gap-1.5', className)}>
    <label htmlFor={htmlFor} className="text-xs font-medium text-gray-600 dark:text-gray-400">
      {label}
    </label>
    {children}
    {hint && <p className="text-xs text-gray-500 dark:text-gray-500">{hint}</p>}
  </div>
)

export const SELECT_CLASS =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-accent/50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100'

export const Select = ({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={clsxm(SELECT_CLASS, className)} {...props} />
)

export const Checkbox = ({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}) => {
  const id = useId()
  return (
    <label
      htmlFor={id}
      className={clsxm('flex cursor-pointer items-start gap-2.5', disabled && 'cursor-not-allowed opacity-50')}
    >
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
        checked={checked}
        disabled={disabled}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.checked)}
      />
      <span className="flex flex-col">
        <span className="text-sm text-gray-800 dark:text-gray-200">{label}</span>
        {description && <span className="text-xs text-gray-500">{description}</span>}
      </span>
    </label>
  )
}

/** A row of mutually exclusive buttons (a styled radio group). */
export const Segmented = <T extends string>({
  value,
  options,
  onChange,
  label,
  size = 'md',
}: {
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
  label: string
  size?: 'sm' | 'md'
}) => (
  <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-zinc-800">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        role="radio"
        aria-checked={value === option.value}
        title={option.title}
        onClick={() => onChange(option.value)}
        className={clsxm(
          'rounded-md font-medium transition',
          size === 'sm' ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm',
          value === option.value
            ? 'bg-white text-gray-900 shadow-sm dark:bg-zinc-600 dark:text-white'
            : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100',
        )}
      >
        {option.label}
      </button>
    ))}
  </div>
)

export const ProgressBar = ({ value, label }: { value: number | null; label?: string }) => (
  <div
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={value === null ? undefined : Math.round(value * 100)}
    className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-zinc-800"
  >
    <div
      className={clsxm('h-full rounded-full bg-accent transition-[width]', value === null && 'w-1/3 animate-pulse')}
      style={value === null ? undefined : { width: `${Math.min(100, Math.max(0, value * 100))}%` }}
    />
  </div>
)

export const Notice = ({
  tone = 'info',
  children,
  className,
}: {
  tone?: 'info' | 'warning' | 'error'
  children: ReactNode
  className?: string
}) => (
  <div
    role={tone === 'error' ? 'alert' : 'status'}
    className={clsxm(
      'flex items-start gap-2 rounded-xl px-3.5 py-3 text-sm',
      tone === 'info' && 'bg-sky-50 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200',
      tone === 'warning' && 'bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200',
      tone === 'error' && 'bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-200',
      className,
    )}
  >
    <Icon
      icon={tone === 'info' ? 'mingcute:information-line' : 'mingcute:warning-line'}
      className="mt-0.5 shrink-0 text-base"
      aria-hidden
    />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
)

/**
 * A drop target that also opens the file picker on click, Enter or Space.
 * `accept` is passed to the hidden file input; dropped files are not filtered,
 * so `onFiles` should check what it gets.
 */
export const DropZone = ({
  onFiles,
  accept,
  multiple = false,
  disabled,
  className,
  children,
  label,
}: {
  onFiles: (files: File[]) => void
  accept?: string
  multiple?: boolean
  disabled?: boolean
  className?: string
  children: ReactNode
  /** Accessible name of the zone (it acts as a button). */
  label: string
}) => {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files')

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(event) => {
        if (disabled) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          input.current?.click()
        }
      }}
      onDragEnter={(event) => {
        if (disabled || !hasFiles(event)) return
        event.preventDefault()
        depth.current++
        setDragging(true)
      }}
      onDragOver={(event) => {
        if (disabled || !hasFiles(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setDragging(false)
      }}
      onDrop={(event) => {
        if (disabled) return
        event.preventDefault()
        depth.current = 0
        setDragging(false)
        const files = Array.from(event.dataTransfer.files)
        if (files.length) onFiles(multiple ? files : files.slice(0, 1))
      }}
      className={clsxm(
        'relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition',
        'border-gray-300 bg-gray-50/60 text-gray-600 hover:border-accent/70 hover:bg-accent/5',
        'dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-gray-400',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        dragging && 'border-accent bg-accent/10 dark:bg-accent/10',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      {children}
      <input
        ref={input}
        type="file"
        className="hidden"
        accept={accept}
        multiple={multiple}
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </div>
  )
}
