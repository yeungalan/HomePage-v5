'use client'

import { useEffect, useRef } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'

export interface HistogramData {
  r: Uint32Array
  g: Uint32Array
  b: Uint32Array
  /** Share of pixels at 0 / at 255 in any channel. */
  shadowsClipped: number
  highlightsClipped: number
}

/** 256-bin RGB histogram of rendered RGBA bytes. */
export const computeHistogram = (pixels: Uint8Array): HistogramData => {
  const r = new Uint32Array(256)
  const g = new Uint32Array(256)
  const b = new Uint32Array(256)
  let low = 0
  let high = 0
  const count = pixels.length / 4
  for (let i = 0; i < pixels.length; i += 4) {
    const pr = pixels[i]
    const pg = pixels[i + 1]
    const pb = pixels[i + 2]
    r[pr]++
    g[pg]++
    b[pb]++
    if (pr === 255 || pg === 255 || pb === 255) high++
    if (pr === 0 && pg === 0 && pb === 0) low++
  }
  return { r, g, b, shadowsClipped: low / count, highlightsClipped: high / count }
}

/**
 * Camera Raw style histogram: the three channels drawn additively, so their
 * overlap reads as white, with clipping-warning toggles in the corners.
 */
export const Histogram = ({
  data,
  clipWarning,
  onToggleClip,
}: {
  data: HistogramData | null
  clipWarning: number
  onToggleClip: (bit: number) => void
}) => {
  const t = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx) return
    const dpr = window.devicePixelRatio || 1
    const width = element.clientWidth * dpr
    const height = element.clientHeight * dpr
    element.width = width
    element.height = height
    ctx.clearRect(0, 0, width, height)
    if (!data) return

    // Scale to the tallest bin, ignoring the end bins (clipped pixels pile up there).
    let max = 1
    for (const channel of [data.r, data.g, data.b]) {
      for (let i = 1; i < 255; i++) max = Math.max(max, channel[i])
    }
    ctx.globalCompositeOperation = 'lighter'
    const draw = (channel: Uint32Array, color: string) => {
      ctx.beginPath()
      ctx.moveTo(0, height)
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * width
        const y = height - Math.min(1, Math.sqrt(channel[i] / max)) * height * 0.95
        ctx.lineTo(x, y)
      }
      ctx.lineTo(width, height)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }
    draw(data.r, 'rgba(239, 68, 68, 0.75)')
    draw(data.g, 'rgba(34, 197, 94, 0.75)')
    draw(data.b, 'rgba(59, 130, 246, 0.75)')
    ctx.globalCompositeOperation = 'source-over'
  }, [data])

  const toggle = (bit: number, label: string, side: 'left' | 'right', clipped: number) => {
    const active = (clipWarning & bit) !== 0
    return (
      <button
        type="button"
        aria-pressed={active}
        title={`${label}${clipped > 0.0005 ? ` (${(clipped * 100).toFixed(1)}%)` : ''}`}
        aria-label={label}
        onClick={() => onToggleClip(bit)}
        className={clsxm(
          'absolute top-1.5 flex size-5 items-center justify-center rounded',
          side === 'left' ? 'left-1.5' : 'right-1.5',
          active ? 'bg-white/20' : 'hover:bg-white/10',
        )}
      >
        <span
          className={clsxm(
            'block size-0 border-x-[5px] border-b-[8px] border-x-transparent',
            clipped > 0.0005
              ? side === 'left'
                ? 'border-b-sky-400'
                : 'border-b-red-400'
              : 'border-b-zinc-500',
            active && 'drop-shadow-[0_0_3px_rgba(255,255,255,0.8)]',
          )}
        />
      </button>
    )
  }

  return (
    <div className="relative h-28 overflow-hidden rounded-xl bg-zinc-900">
      <canvas ref={canvas} className="h-full w-full" aria-label={t('tools.raw.histogram')} role="img" />
      {toggle(2, t('tools.raw.shadowClipping'), 'left', data?.shadowsClipped ?? 0)}
      {toggle(1, t('tools.raw.highlightClipping'), 'right', data?.highlightsClipped ?? 0)}
    </div>
  )
}
