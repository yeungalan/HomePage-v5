'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'

/**
 * Drag-to-reorder for a grid of tiles, built on Pointer Events so it works the
 * same with a mouse, a pen or a finger (the HTML5 drag-and-drop API does not
 * work on most touch screens).
 *
 * - Mouse: press a tile and move a few pixels.
 * - Touch and pen: press and hold a tile briefly (a quick swipe still scrolls),
 *   or drag its handle (`data-drag-handle`) straight away.
 *
 * Tiles are found in `grid` by their `data-sort-key` attribute, in list order.
 * While dragging, the page scrolls when the pointer nears the top or bottom.
 */

export interface DragState {
  keys: string[]
  x: number
  y: number
  /** Insertion index in the full list (before the item at that index). */
  dropIndex: number | null
}

const MOUSE_THRESHOLD = 4
const TOUCH_SLOP = 10
const LONG_PRESS_MS = 300
const EDGE = 72

interface Pending {
  key: string
  pointerId: number
  x: number
  y: number
  touch: boolean
  /** Started on the drag handle (or with a mouse): no long press needed. */
  immediate: boolean
  armed: boolean
  timer?: ReturnType<typeof setTimeout>
}

export const useDragSort = ({
  grid,
  keysFor,
  onDrop,
}: {
  grid: RefObject<HTMLElement | null>
  /** The keys that move when `key` is dragged (e.g. the whole selection). */
  keysFor: (key: string) => string[]
  onDrop: (keys: string[], index: number) => void
}) => {
  const [drag, setDrag] = useState<DragState | null>(null)
  const pending = useRef<Pending | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const suppressClick = useRef(false)
  const latest = useRef({ keysFor, onDrop })
  useEffect(() => {
    latest.current = { keysFor, onDrop }
  })

  const dropIndexAt = useCallback(
    (x: number, y: number): number | null => {
      const tiles = Array.from(grid.current?.querySelectorAll<HTMLElement>('[data-sort-key]') ?? [])
      let best: { index: number; before: boolean } | null = null
      let bestDistance = Infinity
      tiles.forEach((tile, index) => {
        const r = tile.getBoundingClientRect()
        // Distance to the tile's box; rows count more than columns.
        const dx = Math.max(r.left - x, 0, x - r.right)
        const dy = Math.max(r.top - y, 0, y - r.bottom)
        const distance = dx * dx + dy * dy * 4
        if (distance < bestDistance) {
          bestDistance = distance
          best = { index, before: x < r.left + r.width / 2 }
        }
      })
      if (!best) return null
      const { index, before } = best as { index: number; before: boolean }
      return before ? index : index + 1
    },
    [grid],
  )

  const update = (next: DragState | null) => {
    dragRef.current = next
    setDrag(next)
  }

  const reset = () => {
    if (pending.current?.timer) clearTimeout(pending.current.timer)
    pending.current = null
    update(null)
    document.body.style.removeProperty('user-select')
    document.body.style.removeProperty('-webkit-user-select')
  }

  const begin = (p: Pending) => {
    const keys = latest.current.keysFor(p.key)
    document.body.style.setProperty('user-select', 'none')
    document.body.style.setProperty('-webkit-user-select', 'none')
    if (p.touch) navigator.vibrate?.(10)
    update({ keys, x: pointer.current.x, y: pointer.current.y, dropIndex: dropIndexAt(pointer.current.x, pointer.current.y) })
  }

  // Window listeners for the lifetime of a press.
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const p = pending.current
      if (!p || event.pointerId !== p.pointerId) return
      pointer.current = { x: event.clientX, y: event.clientY }
      const current = dragRef.current
      if (current) {
        update({ ...current, x: event.clientX, y: event.clientY, dropIndex: dropIndexAt(event.clientX, event.clientY) })
        return
      }
      const moved = Math.hypot(event.clientX - p.x, event.clientY - p.y)
      if (p.immediate && moved > MOUSE_THRESHOLD) begin(p)
      else if (!p.immediate && moved > TOUCH_SLOP) reset() // A swipe: let the page scroll.
    }
    const onUp = (event: PointerEvent) => {
      const p = pending.current
      if (!p || event.pointerId !== p.pointerId) return
      const current = dragRef.current
      if (current) {
        suppressClick.current = true
        setTimeout(() => (suppressClick.current = false), 0)
        if (current.dropIndex !== null) latest.current.onDrop(current.keys, current.dropIndex)
      }
      reset()
    }
    const onCancel = (event: PointerEvent) => {
      if (pending.current && event.pointerId === pending.current.pointerId) reset()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dragRef.current) reset()
    }
    // Once a touch drag has started, keep the page from scrolling under it.
    const onTouchMove = (event: TouchEvent) => {
      if (dragRef.current || pending.current?.armed) event.preventDefault()
    }
    const onContextMenu = (event: Event) => {
      if (pending.current?.touch) event.preventDefault()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('contextmenu', onContextMenu)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('contextmenu', onContextMenu)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropIndexAt])

  // Scroll while the pointer is near the top or bottom edge.
  useEffect(() => {
    if (!drag) return
    let frame = 0
    const step = () => {
      const { y } = pointer.current
      const speed = y < EDGE ? -(EDGE - y) / 4 : y > window.innerHeight - EDGE ? (y - (window.innerHeight - EDGE)) / 4 : 0
      if (speed) {
        window.scrollBy(0, speed)
        const current = dragRef.current
        if (current) update({ ...current, dropIndex: dropIndexAt(pointer.current.x, pointer.current.y) })
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
    // Restart only when a drag starts or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag, dropIndexAt])

  /** Pointer-down handler for a tile. */
  const onPointerDown = (key: string) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const target = event.target as HTMLElement
    const onHandle = !!target.closest('[data-drag-handle]')
    // The tile's own buttons and inputs keep working.
    if (!onHandle && target.closest('button, input, a')) return
    if (pending.current?.timer) clearTimeout(pending.current.timer)
    const touch = event.pointerType !== 'mouse'
    const p: Pending = {
      key,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      touch,
      immediate: !touch || onHandle,
      armed: !touch || onHandle,
    }
    pointer.current = { x: event.clientX, y: event.clientY }
    if (!p.immediate) {
      p.timer = setTimeout(() => {
        if (pending.current !== p) return
        p.armed = true
        begin(p)
      }, LONG_PRESS_MS)
    }
    pending.current = p
    // Keep receiving moves when the pointer leaves the tile (mouse and handle).
    if (p.immediate) {
      try {
        ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      } catch {
        // Not an active pointer (e.g. a synthetic event); window listeners still work.
      }
    }
  }

  /** True once after a drag ended, so the tile's click handler can ignore it. */
  const consumeClick = () => {
    if (!suppressClick.current) return false
    suppressClick.current = false
    return true
  }

  return { drag, onPointerDown, consumeClick }
}
