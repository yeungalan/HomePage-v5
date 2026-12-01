'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n, useTranslation } from '@/i18n'
import { downloadBlob } from '@/lib/tools/files'
import { Notice, Segmented, Select, ToolButton, ToolPanel } from '../ui'
import { Gauge } from './Gauge'
import { TrackMap } from './TrackMap'
import {
  UNITS,
  compassIndex,
  computeStats,
  formatClock,
  headingFor,
  packSegments,
  speedFor,
  toCsv,
  toGeoJson,
  toGpx,
  toKml,
  unpackSegments,
  type Segment,
  type SpeedUnit,
  type TrackPoint,
} from './track'

/**
 * GPS speedometer: the Geolocation API's fixes give the speed (the device's
 * own reading, else worked out from successive positions), the route is
 * drawn on a map, and the track exports as GPX, KML, GeoJSON or CSV. Nothing
 * is sent anywhere; the track is kept in this browser until cleared.
 */

type Status = 'idle' | 'tracking' | 'paused'

const TRACK_KEY = 'tools.speedometer.track.v1'
const SETTINGS_KEY = 'tools.speedometer.settings'
const ACCURACY_LIMITS = [10, 20, 30, 50, 100, 0]
/** A fix older than this means the signal is lost (or the browser has paused updates). */
const STALE_AFTER = 10_000

const EXPORTS = [
  { id: 'gpx', label: 'GPX', mime: 'application/gpx+xml' },
  { id: 'kml', label: 'KML', mime: 'application/vnd.google-earth.kml+xml' },
  { id: 'geojson', label: 'GeoJSON', mime: 'application/geo+json' },
  { id: 'csv', label: 'CSV', mime: 'text/csv' },
] as const

const stamp = (time: number) => {
  const d = new Date(time)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
}

export const Speedometer = () => {
  const t = useTranslation()
  const { locale } = useI18n()
  const [status, setStatus] = useState<Status>('idle')
  const [segments, setSegments] = useState<Segment[]>([])
  const [fix, setFix] = useState<TrackPoint | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [unit, setUnit] = useState<SpeedUnit>('kmh')
  const [accuracyLimit, setAccuracyLimit] = useState(30)
  /** Recording time before the current stretch, in ms. */
  const [recordedBefore, setRecordedBefore] = useState(0)
  const [recordingSince, setRecordingSince] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [awake, setAwake] = useState(false)
  const [restored, setRestored] = useState(0)
  const [loaded, setLoaded] = useState(false)

  const watchId = useRef<number | null>(null)
  /** When the current stretch of recording began (fixes from before it aren't recorded). */
  const sinceRef = useRef<number | null>(null)
  const lastFix = useRef<TrackPoint | null>(null)
  const wakeLock = useRef<WakeLockSentinel | null>(null)
  const statusRef = useRef(status)
  const limitRef = useRef(accuracyLimit)
  useEffect(() => {
    statusRef.current = status
    limitRef.current = accuracyLimit
  }, [status, accuracyLimit])

  // Restore the last track and settings.
  useEffect(() => {
    try {
      const settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
      if (settings.unit in UNITS) setUnit(settings.unit)
      if (ACCURACY_LIMITS.includes(settings.accuracyLimit)) setAccuracyLimit(settings.accuracyLimit)
      const saved = JSON.parse(localStorage.getItem(TRACK_KEY) ?? 'null')
      const track = unpackSegments(saved?.segments)
      if (track.length) {
        setSegments(track)
        setRecordedBefore(Number(saved.recorded) || 0)
        setStatus('paused')
        setRestored(track.reduce((sum, segment) => sum + segment.length, 0))
      }
    } catch {}
    setLoaded(true)
  }, [])

  const saveSettings = (next: { unit?: SpeedUnit; accuracyLimit?: number }) => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ unit, accuracyLimit, ...next }))
    } catch {}
  }

  const recorded = recordedBefore + (status === 'tracking' && recordingSince !== null ? now - recordingSince : 0)

  // Keep the track in this browser: a few seconds after it changes, and when the page is hidden.
  const saveTrack = useRef(() => {})
  useEffect(() => {
    saveTrack.current = () => {
      try {
        if (!segments.some((segment) => segment.length)) localStorage.removeItem(TRACK_KEY)
        else localStorage.setItem(TRACK_KEY, JSON.stringify({ segments: packSegments(segments), recorded }))
      } catch {
        // Full storage: the track is still in memory and can be exported.
      }
    }
  })
  useEffect(() => {
    if (!loaded) return
    const timer = setTimeout(() => saveTrack.current(), 3000)
    return () => clearTimeout(timer)
  }, [segments, loaded])
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && saveTrack.current()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
    }
  }, [])

  // Tick for the clock and the stale-fix check.
  useEffect(() => {
    if (status !== 'tracking') return
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [status])

  const requestWakeLock = async () => {
    try {
      if (!navigator.wakeLock || document.visibilityState !== 'visible') return
      const sentinel = await navigator.wakeLock.request('screen')
      wakeLock.current = sentinel
      setAwake(true)
      sentinel.addEventListener('release', () => setAwake(false))
    } catch {
      setAwake(false)
    }
  }
  const releaseWakeLock = () => {
    wakeLock.current?.release().catch(() => {})
    wakeLock.current = null
  }
  // The screen lock is dropped whenever the page is hidden; take it again on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && statusRef.current === 'tracking') void requestWakeLock()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const stopWatching = () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
    watchId.current = null
    releaseWakeLock()
  }
  // Stop the GPS and let the screen sleep when leaving the page.
  useEffect(
    () => () => {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
      wakeLock.current?.release().catch(() => {})
    },
    [],
  )

  const onPosition = (position: GeolocationPosition) => {
    const c = position.coords
    // Some browsers have reported odd timestamps; trust the clock when it's far off.
    const t = position.timestamp && Math.abs(Date.now() - position.timestamp) < 60_000 ? position.timestamp : Date.now()
    const base = {
      t,
      lat: c.latitude,
      lon: c.longitude,
      alt: c.altitude ?? null,
      acc: c.accuracy,
      speed: c.speed ?? null,
      heading: c.heading !== null && Number.isFinite(c.heading) ? c.heading : null,
    }
    const previous = lastFix.current
    if (previous && base.t <= previous.t) return
    const point: TrackPoint = { ...base, speed: speedFor(base, previous), heading: headingFor(base, previous) }
    lastFix.current = point
    setFix(point)
    setNow(Date.now())
    setError(null)
    const limit = limitRef.current
    const since = sinceRef.current
    if (statusRef.current === 'tracking' && since !== null && point.t >= since - 1000 && (!limit || point.acc <= limit)) {
      setSegments((list) => {
        const next = list.length ? list.slice() : [[]]
        next[next.length - 1] = [...next[next.length - 1], point]
        return next
      })
    }
  }

  const onError = (err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      setError(t('tools.speedometer.errorDenied'))
      pause()
    } else if (err.code === err.POSITION_UNAVAILABLE) {
      setError(t('tools.speedometer.errorUnavailable'))
    }
    // Timeouts just mean no fix yet; watchPosition keeps trying.
  }

  const start = () => {
    setError(null)
    if (!('geolocation' in navigator)) return setError(t('tools.speedometer.errorUnsupported'))
    if (!window.isSecureContext) return setError(t('tools.speedometer.errorInsecure'))
    setRestored(0)
    // Each start or resume opens a new stretch of track.
    setSegments((list) => (list.length && list[list.length - 1].length === 0 ? list : [...list, []]))
    const current = Date.now()
    sinceRef.current = current
    setRecordingSince(current)
    setNow(current)
    setStatus('tracking')
    statusRef.current = 'tracking'
    stopWatching()
    watchId.current = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 })
    void requestWakeLock()
  }

  const pause = () => {
    stopWatching()
    sinceRef.current = null
    setRecordedBefore((before) => before + (recordingSince !== null ? Date.now() - recordingSince : 0))
    setRecordingSince(null)
    setStatus('paused')
    statusRef.current = 'paused'
  }

  const clearTrack = () => {
    if (segments.some((segment) => segment.length) && !window.confirm(t('tools.speedometer.confirmClear'))) return
    stopWatching()
    setSegments([])
    setRecordedBefore(0)
    setRecordingSince(null)
    setStatus('idle')
    statusRef.current = 'idle'
    setRestored(0)
    lastFix.current = null
    try {
      localStorage.removeItem(TRACK_KEY)
    } catch {}
  }

  const stats = useMemo(() => computeStats(segments), [segments])
  const u = UNITS[unit]
  const stale = !!fix && status === 'tracking' && now - fix.t > STALE_AFTER
  const speedNow = fix && !stale && status === 'tracking' ? (fix.speed ?? 0) * u.factor : null
  const hasTrack = stats.points > 0
  const directions = t('tools.speedometer.directions').split(',')
  const firstPoint = segments.find((segment) => segment.length)?.[0]

  const exportTrack = (format: (typeof EXPORTS)[number]) => {
    if (!firstPoint) return
    const name = t('tools.speedometer.trackName', {
      date: new Date(firstPoint.t).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    })
    const text =
      format.id === 'gpx'
        ? toGpx(segments, name)
        : format.id === 'kml'
          ? toKml(segments, name)
          : format.id === 'geojson'
            ? toGeoJson(segments, name)
            : toCsv(segments)
    downloadBlob(new Blob([text], { type: format.mime }), `track-${stamp(firstPoint.t)}.${format.id}`)
  }

  const number = (value: number, digits = 1) => value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })
  const tiles: { label: string; value: string; hint?: string }[] = [
    { label: t('tools.speedometer.max'), value: `${number(stats.maxSpeed * u.factor)} ${u.label}` },
    { label: t('tools.speedometer.average'), value: `${number(stats.avgSpeed * u.factor)} ${u.label}` },
    { label: t('tools.speedometer.distance'), value: `${number(stats.distance * u.distanceFactor, 2)} ${u.distanceLabel}` },
    { label: t('tools.speedometer.time'), value: formatClock(recorded / 1000) },
    { label: t('tools.speedometer.movingTime'), value: formatClock(stats.movingTime) },
    {
      label: t('tools.speedometer.altitude'),
      value: fix?.alt != null ? `${Math.round(fix.alt)} m` : '–',
      hint: stats.minAlt !== null && stats.maxAlt !== null ? `${Math.round(stats.minAlt)}–${Math.round(stats.maxAlt)} m` : undefined,
    },
    {
      label: t('tools.speedometer.heading'),
      value: fix?.heading != null && (fix.speed ?? 0) > 0.5 ? `${directions[compassIndex(fix.heading)]} ${Math.round(fix.heading)}°` : '–',
    },
    { label: t('tools.speedometer.accuracy'), value: fix ? `± ${Math.round(fix.acc)} m` : '–' },
    { label: t('tools.speedometer.points'), value: stats.points.toLocaleString(locale) },
  ]

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <ToolPanel>
          <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
            <div className="flex w-full max-w-xs flex-col items-center gap-2">
              <Gauge
                value={speedNow}
                peak={stats.maxSpeed * u.factor}
                unit={u.label}
                label={t('tools.speedometer.speed')}
                dim={stale}
              />
              <p className="min-h-4 text-center text-xs text-gray-500 dark:text-gray-400" aria-live="polite">
                {status === 'tracking' && !fix && t('tools.speedometer.waiting')}
                {stale && fix && t('tools.speedometer.stale', { seconds: Math.round((now - fix.t) / 1000) })}
                {status === 'paused' && t('tools.speedometer.pausedNote')}
              </p>
            </div>
            <dl className="grid w-full flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
              {tiles.map((tile) => (
                <div key={tile.label} className="rounded-xl bg-gray-50 px-3 py-2 dark:bg-zinc-800/60">
                  <dt className="text-[11px] text-gray-500 dark:text-gray-400">{tile.label}</dt>
                  <dd className="font-mono text-base font-semibold tabular-nums text-gray-900 dark:text-gray-100">{tile.value}</dd>
                  {tile.hint && <dd className="text-[11px] tabular-nums text-gray-500 dark:text-gray-400">{tile.hint}</dd>}
                </div>
              ))}
            </dl>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 md:justify-start">
            {status === 'tracking' ? (
              <ToolButton variant="primary" icon="mingcute:pause-line" onClick={pause} className="min-w-40 py-2.5">
                {t('tools.speedometer.pause')}
              </ToolButton>
            ) : (
              <ToolButton variant="primary" icon="mingcute:play-line" onClick={start} className="min-w-40 py-2.5">
                {status === 'paused' ? t('tools.speedometer.resume') : t('tools.speedometer.start')}
              </ToolButton>
            )}
            <ToolButton variant="ghost" icon="mingcute:delete-2-line" onClick={clearTrack} disabled={status === 'idle' && !hasTrack}>
              {t('tools.speedometer.clear')}
            </ToolButton>
            {fix && (
              <span className="font-mono text-xs tabular-nums text-gray-500 md:ml-auto dark:text-gray-400">
                {t('tools.speedometer.position')}: {fix.lat.toFixed(6)}, {fix.lon.toFixed(6)}
              </span>
            )}
          </div>
          {status === 'tracking' && (
            <p className="mt-2 text-center text-xs text-gray-500 md:text-left dark:text-gray-400">
              {awake ? t('tools.speedometer.awake') : t('tools.speedometer.notAwake')}
            </p>
          )}
        </ToolPanel>

        {error && <Notice tone="error">{error}</Notice>}
        {restored > 0 && <Notice tone="info">{t('tools.speedometer.restored', { count: restored })}</Notice>}

        <TrackMap segments={segments} current={fix} maxSpeed={stats.maxSpeed} />
      </div>

      <div className="flex flex-col gap-4 self-start lg:sticky lg:top-24">
        <ToolPanel title={t('tools.settings')} icon="mingcute:settings-3-line">
          <div className="flex flex-col gap-4">
            <Segmented
              label={t('tools.speedometer.units')}
              value={unit}
              onChange={(value) => {
                setUnit(value)
                saveSettings({ unit: value })
              }}
              options={(Object.keys(UNITS) as SpeedUnit[]).map((key) => ({ value: key, label: UNITS[key].label }))}
            />
            <label className="flex flex-col gap-1.5 text-sm text-gray-700 dark:text-gray-300">
              {t('tools.speedometer.accuracyLimit')}
              <Select
                value={String(accuracyLimit)}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  setAccuracyLimit(value)
                  saveSettings({ accuracyLimit: value })
                }}
              >
                {ACCURACY_LIMITS.map((limit) => (
                  <option key={limit} value={limit}>
                    {limit ? t('tools.speedometer.withinMeters', { meters: limit }) : t('tools.speedometer.recordAll')}
                  </option>
                ))}
              </Select>
              <span className="text-xs text-gray-500 dark:text-gray-400">{t('tools.speedometer.accuracyHint')}</span>
            </label>
          </div>
        </ToolPanel>

        <ToolPanel title={t('tools.speedometer.export')} icon="mingcute:file-export-line">
          <div className="grid grid-cols-2 gap-2">
            {EXPORTS.map((format) => (
              <ToolButton key={format.id} icon="mingcute:download-2-line" onClick={() => exportTrack(format)} disabled={!hasTrack}>
                {format.label}
              </ToolButton>
            ))}
          </div>
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('tools.speedometer.exportHint')}</p>
        </ToolPanel>

        <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.speedometer.keepOpen')}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.speedometer.privacy')}</p>
      </div>
    </div>
  )
}
