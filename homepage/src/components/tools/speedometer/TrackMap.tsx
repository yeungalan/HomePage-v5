'use client'

import 'leaflet/dist/leaflet.css'
import type * as Leaflet from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import { ToolButton } from '../ui'
import type { Segment, TrackPoint } from './track'

/**
 * The track on a Leaflet map: the route coloured by speed (blue slow, red
 * fast), and where you are now with its accuracy circle. Leaflet is loaded in
 * the browser only (it needs `window`). Tiles are OpenStreetMap's own; in
 * dark mode a CSS filter inverts them (globals.css, `.track-map`).
 */

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

/** Slow → fast. */
const SPEED_COLORS = ['#3b82f6', '#06b6d4', '#22c55e', '#eab308', '#f97316', '#ef4444']

const colorIndex = (speed: number | null, max: number) =>
  speed === null || max <= 0 ? 0 : Math.min(SPEED_COLORS.length - 1, Math.floor((speed / max) * SPEED_COLORS.length))

interface MapState {
  L: typeof Leaflet
  map: Leaflet.Map
  track: Leaflet.LayerGroup
  accuracy: Leaflet.Circle
  marker: Leaflet.CircleMarker
}

export const TrackMap = ({
  segments,
  current,
  maxSpeed,
}: {
  segments: Segment[]
  /** The latest fix, recorded or not. */
  current: TrackPoint | null
  /** m/s, to scale the colours. */
  maxSpeed: number
}) => {
  const t = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const state = useRef<MapState | null>(null)
  const [ready, setReady] = useState(false)
  const [follow, setFollow] = useState(true)
  const centred = useRef(false)

  // Create the map once.
  useEffect(() => {
    let disposed = false
    import('leaflet').then((module) => {
      const L = ((module as unknown as { default?: typeof Leaflet }).default ?? module) as typeof Leaflet
      if (disposed || !container.current) return
      const map = L.map(container.current, { zoomControl: true, worldCopyJump: true }).setView([22.3, 114.17], 3)
      L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map)
      const track = L.layerGroup().addTo(map)
      const accuracy = L.circle([0, 0], { radius: 0, weight: 1, color: '#33a6b8', fillColor: '#33a6b8', fillOpacity: 0.12, interactive: false })
      const marker = L.circleMarker([0, 0], { radius: 7, weight: 3, color: '#ffffff', fillColor: '#33a6b8', fillOpacity: 1, interactive: false })
      // Dragging the map stops it from following you.
      map.on('dragstart', () => setFollow(false))
      state.current = { L, map, track, accuracy, marker }
      setReady(true)
    })
    return () => {
      disposed = true
      state.current?.map.remove()
      state.current = null
    }
  }, [])

  // Redraw the route, in runs of one colour.
  useEffect(() => {
    const s = state.current
    if (!ready || !s) return
    s.track.clearLayers()
    const draw = (run: Leaflet.LatLngExpression[], color: number) =>
      s.L.polyline(run, { color: SPEED_COLORS[color], weight: 5, opacity: 0.9, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(s.track)
    for (const segment of segments) {
      if (segment.length < 2) continue
      // Each stretch takes the colour of the speed at its far end.
      let color = colorIndex(segment[1].speed, maxSpeed)
      let run: Leaflet.LatLngExpression[] = [[segment[0].lat, segment[0].lon]]
      for (let i = 1; i < segment.length; i++) {
        const next = colorIndex(segment[i].speed, maxSpeed)
        if (next !== color) {
          draw(run, color)
          run = [[segment[i - 1].lat, segment[i - 1].lon]]
          color = next
        }
        run.push([segment[i].lat, segment[i].lon])
      }
      draw(run, color)
    }
    // A track restored from an earlier visit, before any new fix: show it.
    const points = segments.flat()
    if (!centred.current && !current && points.length) {
      centred.current = true
      s.map.fitBounds(s.L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])), { padding: [32, 32], maxZoom: 17 })
    }
  }, [ready, segments, maxSpeed]) // eslint-disable-line react-hooks/exhaustive-deps

  // Where you are now.
  useEffect(() => {
    const s = state.current
    if (!ready || !s || !current) return
    const at: Leaflet.LatLngExpression = [current.lat, current.lon]
    s.marker.setLatLng(at).addTo(s.map)
    s.accuracy.setLatLng(at).setRadius(current.acc).addTo(s.map)
    if (!centred.current) {
      centred.current = true
      s.map.setView(at, 17)
    } else if (follow) {
      s.map.panTo(at, { animate: true })
    }
  }, [ready, current, follow])

  const fitTrack = () => {
    const s = state.current
    const points = segments.flat()
    if (!s || !points.length) return
    setFollow(false)
    s.map.fitBounds(s.L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])), { padding: [32, 32], maxZoom: 18 })
  }

  return (
    <div className="track-map relative isolate overflow-hidden rounded-2xl border border-gray-200 dark:border-zinc-800">
      <div ref={container} className="h-[50vh] min-h-80 w-full bg-gray-100 dark:bg-zinc-900" role="region" aria-label={t('tools.speedometer.mapLabel')} />
      <div className="absolute right-2 top-2 z-[1000] flex gap-1.5">
        <ToolButton
          size="sm"
          variant={follow ? 'primary' : 'secondary'}
          icon="mingcute:aiming-2-line"
          aria-pressed={follow}
          onClick={() => {
            setFollow(true)
            if (current && state.current) state.current.map.setView([current.lat, current.lon], Math.max(state.current.map.getZoom(), 16))
          }}
          disabled={!current}
        >
          {t('tools.speedometer.follow')}
        </ToolButton>
        <ToolButton size="sm" icon="mingcute:route-line" onClick={fitTrack} disabled={!segments.some((segment) => segment.length > 1)}>
          {t('tools.speedometer.fit')}
        </ToolButton>
      </div>
      <div className="pointer-events-none absolute bottom-6 left-2 z-[1000] flex items-center gap-1 rounded-full bg-white/85 px-2 py-1 text-[10px] text-gray-600 shadow-sm dark:bg-zinc-900/85 dark:text-gray-300">
        {t('tools.speedometer.slow')}
        <span className="h-1.5 w-16 rounded-full" style={{ background: `linear-gradient(90deg, ${SPEED_COLORS.join(', ')})` }} />
        {t('tools.speedometer.fast')}
      </div>
    </div>
  )
}
