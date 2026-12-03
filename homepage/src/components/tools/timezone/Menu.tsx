'use client'

import { Icon } from '@/components/Icon'
import type { ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { clsxm } from '@/lib/helper'

export interface MenuItem {
  label: string
  icon: string
  onSelect: () => void
  /** A setting that is on or off (shown with a tick). */
  checked?: boolean
  disabled?: boolean
}

/**
 * A button that opens a short menu below it, in the style of the site's
 * language picker. Closes on a choice, a click elsewhere or Escape; the arrow
 * keys move between the items.
 */
export const Menu = ({
  label,
  icon,
  items,
  align = 'right',
  className,
  buttonClassName,
  children,
}: {
  label: string
  icon?: string
  items: MenuItem[]
  align?: 'left' | 'right'
  className?: string
  buttonClassName?: string
  children?: ReactNode
}) => {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    menuRef.current?.querySelector<HTMLButtonElement>('[role^=menuitem]:not(:disabled)')?.focus()
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const moveFocus = (step: number) => {
    const entries = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^=menuitem]:not(:disabled)') ?? [])
    if (!entries.length) return
    const index = entries.indexOf(document.activeElement as HTMLButtonElement)
    entries[(index + step + entries.length) % entries.length].focus()
  }

  return (
    <div ref={containerRef} className={clsxm('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={clsxm(
          'inline-flex select-none items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-800 transition hover:bg-gray-50',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100 dark:hover:bg-zinc-700',
          buttonClassName,
        )}
      >
        {icon && <Icon icon={icon} className="text-base" aria-hidden />}
        {children ?? label}
        <Icon icon="mingcute:down-line" className={clsxm('text-sm transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setOpen(false)
              buttonRef.current?.focus()
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              moveFocus(event.key === 'ArrowDown' ? 1 : -1)
            } else if (event.key === 'Tab') {
              setOpen(false)
            }
          }}
          className={clsxm(
            'absolute top-full z-30 mt-1.5 min-w-[13rem] rounded-xl border border-zinc-200/80 bg-white/95 p-1 shadow-lg backdrop-blur-md dark:border-zinc-700/80 dark:bg-zinc-900/95',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked}
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                buttonRef.current?.focus()
                item.onSelect()
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-zinc-700 transition-colors hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-45 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800"
            >
              <Icon icon={item.icon} className="shrink-0 text-base opacity-80" aria-hidden />
              <span className="flex-1">{item.label}</span>
              {item.checked && <Icon icon="mingcute:check-line" className="shrink-0 text-base text-accent" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
