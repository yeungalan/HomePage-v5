'use client'

import { useMemo, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { Segmented } from '../ui'
import { curveSampler } from './color'
import { LINEAR_CURVE, type CurveChannel, type CurvePoint, type DevelopSettings } from './develop'

const SIZE = 256
const CHANNEL_COLORS: Record<CurveChannel, string> = {
  master: 'currentColor',
  red: '#ef4444',
  green: '#22c55e',
  blue: '#3b82f6',
}

/**
 * Point curve editor in Camera Raw's 0–255 scale. Click to add a point, drag
 * to move it, double-click a point (or drag it off the side) to remove it.
 */
export const CurveEditor = ({
  curve,
  onChange,
}: {
  curve: DevelopSettings['curve']
  onChange: (curve: DevelopSettings['curve']) => void
}) => {
  const t = useTranslation()
  const [channel, setChannel] = useState<CurveChannel>('master')
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ index: number; pointerId: number } | null>(null)
  const points = curve[channel]

  const path = useMemo(() => {
    const sample = curveSampler(points)
    let d = ''
    for (let i = 0; i <= 128; i++) {
      const x = i / 128
      d += `${i ? 'L' : 'M'}${(x * SIZE).toFixed(1)},${((1 - sample(x)) * SIZE).toFixed(1)}`
    }
    return d
  }, [points])

  const toCurve = (event: { clientX: number; clientY: number }): CurvePoint => {
    const rect = svg.current!.getBoundingClientRect()
    return [
      Math.round(((event.clientX - rect.left) / rect.width) * 255),
      Math.round((1 - (event.clientY - rect.top) / rect.height) * 255),
    ]
  }

  const setPoints = (next: CurvePoint[]) => onChange({ ...curve, [channel]: next })

  const movePoint = (index: number, [x, y]: CurvePoint, list = points) => {
    const prev = list[index - 1]
    const next = list[index + 1]
    const minX = prev ? prev[0] + 1 : 0
    const maxX = next ? next[0] - 1 : 255
    const moved = list.map((point, i) =>
      i === index ? ([Math.min(maxX, Math.max(minX, x)), Math.min(255, Math.max(0, y))] as CurvePoint) : point,
    )
    setPoints(moved)
    return moved
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Segmented
          size="sm"
          label={t('tools.raw.curveChannel')}
          value={channel}
          onChange={setChannel}
          options={[
            { value: 'master', label: 'RGB' },
            { value: 'red', label: t('tools.raw.red') },
            { value: 'green', label: t('tools.raw.green') },
            { value: 'blue', label: t('tools.raw.blue') },
          ]}
        />
        <button
          type="button"
          onClick={() => setPoints(LINEAR_CURVE)}
          className="text-xs text-gray-500 hover:text-gray-900 dark:hover:text-gray-100"
        >
          {t('tools.raw.reset')}
        </button>
      </div>
      <svg
        ref={svg}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={t('tools.raw.curveLabel')}
        className="aspect-square w-full touch-none rounded-lg bg-zinc-900 text-gray-100"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          const [x, y] = toCurve(event)
          // Grab a nearby point, or add one on the curve's x.
          let index = points.findIndex((p) => Math.abs(p[0] - x) <= 8 && Math.abs(p[1] - y) <= 12)
          let list = points
          if (index === -1) {
            if (points.some((p) => p[0] === x)) return
            list = [...points, [x, y] as CurvePoint].sort((a, b) => a[0] - b[0])
            index = list.findIndex((p) => p[0] === x)
            setPoints(list)
          }
          drag.current = { index, pointerId: event.pointerId }
          ;(event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId)
          movePoint(index, [x, y], list)
        }}
        onPointerMove={(event) => {
          const current = drag.current
          if (!current || current.pointerId !== event.pointerId) return
          movePoint(current.index, toCurve(event))
        }}
        onPointerUp={(event) => {
          const current = drag.current
          drag.current = null
          if (!current) return
          // Dragged well outside the box sideways: remove (keeping two points).
          const rect = svg.current!.getBoundingClientRect()
          const outside = event.clientX < rect.left - 24 || event.clientX > rect.right + 24
          if (outside && points.length > 2 && current.index > 0 && current.index < points.length - 1) {
            setPoints(points.filter((_, i) => i !== current.index))
          }
        }}
        onDoubleClick={(event) => {
          const [x, y] = toCurve(event)
          const index = points.findIndex((p) => Math.abs(p[0] - x) <= 8 && Math.abs(p[1] - y) <= 12)
          if (index > 0 && index < points.length - 1) setPoints(points.filter((_, i) => i !== index))
        }}
      >
        {[64, 128, 192].map((v) => (
          <g key={v} stroke="currentColor" strokeOpacity={0.15} strokeWidth={1}>
            <line x1={v} y1={0} x2={v} y2={SIZE} />
            <line x1={0} y1={v} x2={SIZE} y2={v} />
          </g>
        ))}
        <line x1={0} y1={SIZE} x2={SIZE} y2={0} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="4 4" />
        <path d={path} fill="none" stroke={CHANNEL_COLORS[channel]} strokeWidth={2} />
        {points.map(([x, y], i) => (
          <circle
            key={i}
            cx={(x / 255) * SIZE}
            cy={(1 - y / 255) * SIZE}
            r={5}
            className={clsxm('cursor-grab')}
            fill="#18181b"
            stroke={CHANNEL_COLORS[channel]}
            strokeWidth={2}
          />
        ))}
      </svg>
      <p className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">{t('tools.raw.curveHint')}</p>
    </div>
  )
}
