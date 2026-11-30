'use client'

import { useRef } from 'react'
import { useTranslation } from '@/i18n'
import { clamp, type Crop } from './develop'

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

const MIN_SIZE = 0.03

/**
 * The crop rectangle drawn over the whole (uncropped) image while in crop
 * mode. Drag inside to move it, drag the corners or edges to resize it. With
 * an aspect ratio set, only the corners resize, keeping the ratio.
 */
export const CropOverlay = ({
  rect,
  crop,
  aspect,
  imageAspect,
  onChange,
}: {
  /** Where the image is drawn, in CSS pixels relative to the overlay's parent. */
  rect: { left: number; top: number; width: number; height: number }
  crop: Crop
  /** Width / height of the crop in pixels, or null for free. */
  aspect: number | null
  /** Width / height of the whole image. */
  imageAspect: number
  onChange: (crop: Crop) => void
}) => {
  const t = useTranslation()
  const drag = useRef<{ handle: Handle; x: number; y: number; start: Crop } | null>(null)

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    event.stopPropagation()
    event.preventDefault()
    const handle = (event.currentTarget.dataset.handle ?? 'move') as Handle
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { handle, x: event.clientX, y: event.clientY, start: crop }
  }

  const onPointerMove = (event: React.PointerEvent) => {
    const current = drag.current
    if (!current) return
    const dx = (event.clientX - current.x) / rect.width
    const dy = (event.clientY - current.y) / rect.height
    const s = current.start
    let { left, top, right, bottom } = s

    if (current.handle === 'move') {
      const w = right - left
      const h = bottom - top
      left = clamp(s.left + dx, 0, 1 - w)
      top = clamp(s.top + dy, 0, 1 - h)
      onChange({ ...s, left, top, right: left + w, bottom: top + h })
      return
    }

    const handle = current.handle
    if (handle.includes('w')) left = clamp(s.left + dx, 0, s.right - MIN_SIZE)
    if (handle.includes('e')) right = clamp(s.right + dx, s.left + MIN_SIZE, 1)
    if (handle.includes('n')) top = clamp(s.top + dy, 0, s.bottom - MIN_SIZE)
    if (handle.includes('s')) bottom = clamp(s.bottom + dy, s.top + MIN_SIZE, 1)

    if (aspect && handle.length === 2) {
      // Ratio in normalised units: (w * W) / (h * H) = aspect.
      const ratio = aspect / imageAspect
      const anchorX = handle.includes('w') ? s.right : s.left
      const anchorY = handle.includes('n') ? s.bottom : s.top
      let w = right - left
      let h = bottom - top
      if (w / h > ratio) w = h * ratio
      else h = w / ratio
      const maxW = handle.includes('w') ? anchorX : 1 - anchorX
      const maxH = handle.includes('n') ? anchorY : 1 - anchorY
      if (w > maxW) {
        w = maxW
        h = w / ratio
      }
      if (h > maxH) {
        h = maxH
        w = h * ratio
      }
      left = handle.includes('w') ? anchorX - w : anchorX
      right = left + w
      top = handle.includes('n') ? anchorY - h : anchorY
      bottom = top + h
    }
    onChange({ ...s, left, top, right, bottom })
  }

  const box = {
    left: rect.left + crop.left * rect.width,
    top: rect.top + crop.top * rect.height,
    width: (crop.right - crop.left) * rect.width,
    height: (crop.bottom - crop.top) * rect.height,
  }
  const handles: Handle[] = aspect ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  const handlePosition = (handle: Handle) => ({
    left: handle.includes('w') ? 0 : handle.includes('e') ? '100%' : '50%',
    top: handle.includes('n') ? 0 : handle.includes('s') ? '100%' : '50%',
  })

  return (
    <div className="absolute inset-0 touch-none" onPointerMove={onPointerMove} onPointerUp={() => (drag.current = null)}>
      <div
        role="group"
        aria-label={t('tools.raw.cropArea')}
        className="absolute cursor-move border border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
        style={box}
        data-handle="move"
        onPointerDown={onPointerDown}
      >
        {/* Rule of thirds */}
        <div className="pointer-events-none absolute inset-0">
          {[1, 2].map((i) => (
            <div key={`v${i}`} className="absolute inset-y-0 w-px bg-white/40" style={{ left: `${(i * 100) / 3}%` }} />
          ))}
          {[1, 2].map((i) => (
            <div key={`h${i}`} className="absolute inset-x-0 h-px bg-white/40" style={{ top: `${(i * 100) / 3}%` }} />
          ))}
        </div>
        {handles.map((handle) => (
          <div
            key={handle}
            data-handle={handle}
            onPointerDown={onPointerDown}
            className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-zinc-900/40 bg-white shadow"
            style={{
              ...handlePosition(handle),
              cursor: `${handle === 'n' || handle === 's' ? 'ns' : handle === 'e' || handle === 'w' ? 'ew' : handle === 'nw' || handle === 'se' ? 'nwse' : 'nesw'}-resize`,
            }}
          />
        ))}
      </div>
    </div>
  )
}
