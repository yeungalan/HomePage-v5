'use client'

import { Icon } from '@/components/Icon'
import type { ReactNode } from 'react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useI18n, useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { downloadBlob, randomId } from '@/lib/tools/files'
import { ToolButton } from '../ui'
import { getCity } from './cities'
import { Menu, type MenuItem } from './Menu'
import {
  DEFAULT_PLACES,
  decodePlace,
  encodePlaces,
  parseTime,
  placeForZone,
  placeKey,
  placeLabel,
  searchPlaces,
  splitTimeAndPlace,
  type Place,
} from './search'
import {
  abbreviation,
  dayNumber,
  fixedOffset,
  formatOffset,
  instantAt,
  isValidZone,
  localTime,
  nextTransition,
  offsetAt,
  type LocalTime,
} from './zones'

/**
 * Time zone converter: one row per place with its local time on a 24-hour
 * track. Drag any track (or use the arrow keys on it) and every row follows;
 * the first row is the reference for the date picker, the day markers and the
 * best time to meet. Other views list the differences between the places and
 * their next clock changes, and the day hour by hour. The places and the
 * clock format are remembered in the browser; Copy link shares them.
 */

const STORAGE_KEY = 'tools.timezone.v1'
const MAX_PLACES = 12
/** Minutes per step when dragging or pressing an arrow key. */
const STEP = 15
const DAY = 24 * 60
const WORK_HOURS: [number, number] = [9 * 60, 18 * 60]
const WAKING_HOURS: [number, number] = [8 * 60, 22 * 60]

type Tab = 'converter' | 'difference' | 'table'
const TABS: Tab[] = ['converter', 'difference', 'table']

/** Night, dawn, day, dusk, night across the local day (colours set on the root). */
const TRACK_GRADIENT =
  'linear-gradient(to right, var(--tz-night) 0%, var(--tz-night) 21%, var(--tz-day) 33%, var(--tz-day) 71%, var(--tz-night) 83%, var(--tz-night) 100%)'

const isPlace = (value: unknown): value is Place => {
  if (!value || typeof value !== 'object') return false
  const place = value as Place
  return (
    typeof place.zone === 'string' &&
    isValidZone(place.zone) &&
    (place.city === undefined || getCity(place.city)?.zone === place.zone) &&
    (place.abbr === undefined || typeof place.abbr === 'string')
  )
}

/** The visitor's own zone first, then two of the defaults that show a different time. */
const defaultPlaces = (): Place[] => {
  let zone = 'UTC'
  try {
    const resolved = new Intl.DateTimeFormat().resolvedOptions().timeZone
    if (resolved && isValidZone(resolved)) zone = resolved
  } catch {}
  const now = Date.now()
  const places = [placeForZone(zone)]
  for (const place of DEFAULT_PLACES) {
    if (places.length >= 3) break
    if (places.every((entry) => offsetAt(entry.zone, now) !== offsetAt(place.zone, now))) places.push(place)
  }
  return places
}

const defaultHour12 = (locale: string) => {
  const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle
  return cycle === 'h12' || cycle === 'h11'
}

/** Date and time formats in the page's language, applied to a zone's clock (a Date read in UTC). */
const useFormats = (locale: string, hour12: boolean) =>
  useMemo(() => {
    const hourCycle = hour12 ? 'h12' : 'h23'
    const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', hourCycle, timeZone: 'UTC' })
    const hour = new Intl.DateTimeFormat(locale, { hour: 'numeric', hourCycle, timeZone: 'UTC' })
    const date = new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
    const longDate = new Intl.DateTimeFormat(locale, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
    const hours = new Intl.NumberFormat(locale, { style: 'unit', unit: 'hour', unitDisplay: 'long' })
    const minutes = new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute', unitDisplay: 'long' })
    const list = (() => {
      try {
        return new Intl.ListFormat(locale, { type: 'unit', style: 'long' })
      } catch {
        return null
      }
    })()
    const zoneNames = new Map<string, string>()
    return {
      time: (clock: Date) => time.format(clock),
      hour: (h: number) => hour.format(new Date(Date.UTC(2000, 0, 1, h))),
      date: (clock: Date) => date.format(clock),
      longDate: (clock: Date) => longDate.format(clock),
      weekday: (clock: Date) => weekday.format(clock),
      /** "5 hours 30 minutes", "17 hours". */
      duration: (total: number) => {
        const absolute = Math.abs(total)
        const parts = [Math.floor(absolute / 60) && hours.format(Math.floor(absolute / 60)), absolute % 60 && minutes.format(absolute % 60)].filter(
          (part): part is string => !!part,
        )
        if (!parts.length) return hours.format(0)
        return list ? list.format(parts) : parts.join(' ')
      },
      /** The zone's name in the page's language ("Pacific Standard Time"), or its offset for fixed zones. */
      zoneName: (zone: string, instant: number) => {
        const fixed = fixedOffset(zone)
        if (fixed !== null && zone !== 'UTC') return formatOffset(fixed)
        const key = `${zone}|${offsetAt(zone, instant)}`
        let name = zoneNames.get(key)
        if (name === undefined) {
          try {
            name =
              new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: 'long' })
                .formatToParts(new Date(instant))
                .find((part) => part.type === 'timeZoneName')?.value ?? zone
          } catch {
            name = zone
          }
          zoneNames.set(key, name)
        }
        return name
      },
    }
  }, [locale, hour12])

type Formats = ReturnType<typeof useFormats>

/** "+17 h", "−8 h", "+5:30 h", "±0". */
const formatDiff = (minutes: number) => {
  if (minutes === 0) return '±0'
  const sign = minutes > 0 ? '+' : '−'
  const absolute = Math.abs(minutes)
  const rest = absolute % 60
  return `${sign}${Math.floor(absolute / 60)}${rest ? `:${String(rest).padStart(2, '0')}` : ''} h`
}

/** 24-hour "HH:MM" of a clock, for tests and machine reading. */
const isoTime = (local: LocalTime) => `${String(Math.floor(local.minutes / 60)).padStart(2, '0')}:${String(local.minutes % 60).padStart(2, '0')}`

const isoDate = (local: Pick<LocalTime, 'year' | 'month' | 'day'>) =>
  `${local.year}-${String(local.month).padStart(2, '0')}-${String(local.day).padStart(2, '0')}`

/** The longest stretch of the reference day (15-minute steps) inside the given hours everywhere. */
const commonWindow = (zones: string[], reference: string, day: LocalTime, [from, to]: [number, number]) => {
  const start = instantAt(reference, day.year, day.month, day.day, 0)
  const end = instantAt(reference, day.year, day.month, day.day + 1, 0)
  let best: { start: number; end: number } | null = null
  let runStart: number | null = null
  for (let instant = start; instant <= end; instant += STEP * 60_000) {
    const fits =
      instant < end &&
      zones.every((zone) => {
        const minutes = localTime(zone, instant).minutes
        return minutes >= from && minutes < to
      })
    if (fits && runStart === null) runStart = instant
    if (!fits && runStart !== null) {
      if (!best || instant - runStart > best.end - best.start) best = { start: runStart, end: instant }
      runStart = null
    }
  }
  return best
}

/** When the difference between two zones next changes (one of them changes its clocks), and to what. */
const nextDifferenceChange = (reference: string, zone: string, instant: number) => {
  const current = offsetAt(zone, instant) - offsetAt(reference, instant)
  let cursor = instant
  for (let i = 0; i < 4; i++) {
    const next = [nextTransition(reference, cursor), nextTransition(zone, cursor)]
      .filter((entry) => entry !== null)
      .sort((a, b) => a.at - b.at)[0]
    if (!next) return null
    const difference = offsetAt(zone, next.at) - offsetAt(reference, next.at)
    if (difference !== current) return { at: next.at, difference }
    cursor = next.at
  }
  return null
}

const icsText = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
const icsTime = (instant: number) => new Date(instant).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

export const TimeZoneConverter = () => {
  const t = useTranslation()
  const { locale } = useI18n()
  const [places, setPlaces] = useState<Place[]>([])
  const [instant, setInstant] = useState<number | null>(null)
  const [live, setLive] = useState(true)
  const [hour12Setting, setHour12Setting] = useState<boolean | null>(null)
  const [tab, setTab] = useState<Tab>('converter')
  const [editing, setEditing] = useState(false)
  const [bestHidden, setBestHidden] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  /** Places opened from a shared link aren't saved over the visitor's own until they change them. */
  const persist = useRef(true)
  const tabsId = useId()

  const hour12 = hour12Setting ?? defaultHour12(locale)
  const formats = useFormats(locale, hour12)

  // Restore the places from a shared link, else from the last visit, else start from the visitor's zone.
  useEffect(() => {
    let restored: Place[] = []
    let time: number | null = null
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
      if (Array.isArray(saved?.places)) restored = saved.places.filter(isPlace).slice(0, MAX_PLACES)
      if (typeof saved?.hour12 === 'boolean') setHour12Setting(saved.hour12)
    } catch {}
    const params = new URLSearchParams(window.location.search)
    const linked = (params.get('p') ?? '')
      .split(',')
      .filter(Boolean)
      .map(decodePlace)
      .filter((place): place is Place => place !== null)
      .slice(0, MAX_PLACES)
    if (linked.length) {
      restored = linked
      persist.current = false
      const parsed = Date.parse(params.get('t') ?? '')
      if (!Number.isNaN(parsed)) time = parsed
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash)
    }
    setPlaces(restored.length ? restored : defaultPlaces())
    setInstant(time ?? Date.now())
    setLive(time === null)
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded || !persist.current) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ places, hour12: hour12Setting }))
    } catch {}
  }, [places, hour12Setting, loaded])

  // Follow the clock while showing "now" (re-rendering only when the minute changes).
  useEffect(() => {
    if (!live || !loaded) return
    const tick = () => {
      const now = Date.now()
      setInstant((previous) => (previous !== null && Math.floor(previous / 60_000) === Math.floor(now / 60_000) ? previous : now))
    }
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [live, loaded])

  useEffect(() => {
    if (!status) return
    const timeout = setTimeout(() => setStatus(null), 2500)
    return () => clearTimeout(timeout)
  }, [status])

  const changePlaces = (change: (list: Place[]) => Place[]) => {
    persist.current = true
    setPlaces(change)
  }
  const setTime = (value: number) => {
    setInstant(value)
    setLive(false)
  }
  /** Sets the clock of one zone, on the local day it's showing (minutes past the day roll over). */
  const setLocalTime = (zone: string, local: Pick<LocalTime, 'year' | 'month' | 'day'>, minutes: number) =>
    setTime(instantAt(zone, local.year, local.month, local.day, minutes))

  const addPlace = (place: Place) => {
    changePlaces((list) => (list.some((entry) => placeKey(entry) === placeKey(place)) || list.length >= MAX_PLACES ? list : [...list, place]))
  }

  const reference = places[0]
  const referenceLocal = reference && instant !== null ? localTime(reference.zone, instant) : null
  const label = (place: Place) => placeLabel(place, locale)

  const zonesKey = places.map((place) => place.zone).join(',')
  const dayKey = referenceLocal ? isoDate(referenceLocal) : ''
  const best = useMemo(() => {
    if (!reference || !referenceLocal || places.length < 2) return null
    const zones = [...new Set(places.map((place) => place.zone))]
    const work = commonWindow(zones, reference.zone, referenceLocal, WORK_HOURS)
    if (work) return { ...work, level: 'work' as const }
    const awake = commonWindow(zones, reference.zone, referenceLocal, WAKING_HOURS)
    return awake ? { ...awake, level: 'awake' as const } : null
  }, [zonesKey, dayKey]) // eslint-disable-line react-hooks/exhaustive-deps

  /** "Tokyo: Fri, Dec 4, 9:00 AM – 11:00 AM (JST)" for every place. */
  const describeTimes = (start: number, end?: number) =>
    places
      .map((place) => {
        const from = localTime(place.zone, start)
        const range = end === undefined ? formats.time(from.clock) : `${formats.time(from.clock)} – ${formats.time(localTime(place.zone, end).clock)}`
        return `${label(place)}: ${formats.date(from.clock)}, ${range} (${abbreviation(place.zone, start) ?? formatOffset(from.offset)})`
      })
      .join('\n')

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus(message)
    } catch {
      setStatus(t('tools.timezone.copyFailed'))
    }
  }

  const calendarFile = (start: number, end: number) => {
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Time Zone Converter//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${randomId()}@time-zone-converter`,
      `DTSTAMP:${icsTime(Date.now())}`,
      `DTSTART:${icsTime(start)}`,
      `DTEND:${icsTime(end)}`,
      `SUMMARY:${icsText(t('tools.timezone.meetingTitle'))}`,
      `DESCRIPTION:${icsText(describeTimes(start, end))}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ]
    downloadBlob(new Blob([`${lines.join('\r\n')}\r\n`], { type: 'text/calendar' }), 'meeting.ics')
  }

  const googleCalendar = (start: number, end: number) => {
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: t('tools.timezone.meetingTitle'),
      dates: `${icsTime(start)}/${icsTime(end)}`,
      details: describeTimes(start, end),
    })
    window.open(`https://calendar.google.com/calendar/render?${params}`, '_blank', 'noopener')
  }

  const shareLink = () => {
    const params = new URLSearchParams({ p: encodePlaces(places) })
    if (!live && instant !== null) params.set('t', `${new Date(instant).toISOString().slice(0, 16)}Z`)
    return `${window.location.origin}${window.location.pathname}?${params}`
  }

  const moreItems: MenuItem[] = [
    { label: t('tools.timezone.clock24'), icon: 'mingcute:time-line', checked: !hour12, onSelect: () => setHour12Setting(!hour12) },
    { label: t('tools.timezone.copyLink'), icon: 'mingcute:link-line', onSelect: () => copy(shareLink(), t('tools.timezone.linkCopied')), disabled: !places.length },
    {
      label: t('tools.timezone.copyTimes'),
      icon: 'mingcute:copy-2-line',
      onSelect: () => instant !== null && copy(describeTimes(instant), t('tools.timezone.timesCopied')),
      disabled: !places.length,
    },
    {
      label: t('tools.timezone.addToCalendar'),
      icon: 'mingcute:calendar-add-line',
      onSelect: () => instant !== null && calendarFile(instant, instant + 3_600_000),
      disabled: !places.length,
    },
    {
      label: t('tools.timezone.reset'),
      icon: 'mingcute:refresh-anticlockwise-1-line',
      onSelect: () => {
        changePlaces(() => defaultPlaces())
        setHour12Setting(null)
        setLive(true)
        setInstant(Date.now())
        setBestHidden(false)
      },
    },
  ]

  const bestRange =
    best && reference
      ? `${formats.time(localTime(reference.zone, best.start).clock)} – ${formats.time(localTime(reference.zone, best.end).clock)}`
      : ''
  const planItems: MenuItem[] = best
    ? [
        { label: t('tools.timezone.goToBest'), icon: 'mingcute:time-line', onSelect: () => setTime(best.start) },
        { label: t('tools.timezone.copyTimes'), icon: 'mingcute:copy-2-line', onSelect: () => copy(describeTimes(best.start, best.end), t('tools.timezone.timesCopied')) },
        { label: t('tools.timezone.downloadIcs'), icon: 'mingcute:calendar-add-line', onSelect: () => calendarFile(best.start, Math.min(best.end, best.start + 3_600_000)) },
        { label: t('tools.timezone.googleCalendar'), icon: 'mingcute:calendar-line', onSelect: () => googleCalendar(best.start, Math.min(best.end, best.start + 3_600_000)) },
      ]
    : []

  const ready = loaded && instant !== null && referenceLocal !== null

  return (
    <div className="flex flex-col gap-3 [--tz-day:#fde68a] [--tz-night:#bfdbfe] dark:[--tz-day:#d8c78c] dark:[--tz-night:#3f5d8c]">
      <div role="tablist" aria-label={t('tools.timezone.views')} className="inline-flex self-start rounded-lg bg-gray-100 p-0.5 dark:bg-zinc-800">
        {TABS.map((entry) => (
          <button
            key={entry}
            type="button"
            role="tab"
            id={`${tabsId}-${entry}`}
            aria-selected={tab === entry}
            aria-controls={`${tabsId}-panel`}
            onClick={() => setTab(entry)}
            className={clsxm(
              'rounded-md px-3 py-1.5 text-sm font-medium transition',
              tab === entry
                ? 'bg-white text-gray-900 shadow-sm dark:bg-zinc-600 dark:text-white'
                : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100',
            )}
          >
            {t(`tools.timezone.tab.${entry}`)}
          </button>
        ))}
      </div>

      <section className="rounded-2xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2 p-4 sm:p-5">
          <PlaceSearch
            className="min-w-0 flex-[1_1_16rem]"
            places={places}
            instant={instant}
            formats={formats}
            referenceLabel={reference ? label(reference) : ''}
            onAdd={addPlace}
            onTime={(minutes, place) => {
              if (instant === null) return
              const target = place ?? reference
              if (!target) return
              if (place) addPlace(place)
              setLocalTime(target.zone, localTime(target.zone, instant), minutes)
            }}
          />
          <label className="relative flex items-center">
            <span className="sr-only">{t('tools.timezone.date', { place: reference ? label(reference) : '' })}</span>
            <input
              type="date"
              value={referenceLocal ? isoDate(referenceLocal) : ''}
              disabled={!ready}
              onChange={(event) => {
                const [year, month, day] = event.target.value.split('-').map(Number)
                if (!reference || !referenceLocal || !year || !month || !day) return
                setLocalTime(reference.zone, { year, month, day }, referenceLocal.minutes)
              }}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-accent/50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100 dark:[color-scheme:dark]"
            />
          </label>
          <div className="flex items-center gap-2">
            <ToolButton
              onClick={() => {
                setLive(true)
                setInstant(Date.now())
              }}
              aria-pressed={live}
              title={t('tools.timezone.nowHint')}
            >
              <span className={clsxm('size-2 rounded-full', live ? 'bg-emerald-500' : 'bg-gray-400 dark:bg-zinc-500')} aria-hidden />
              {t('tools.timezone.now')}
            </ToolButton>
            <ToolButton
              icon={editing ? 'mingcute:check-line' : 'mingcute:edit-2-line'}
              onClick={() => setEditing((value) => !value)}
              aria-pressed={editing}
              disabled={!places.length}
            >
              {editing ? t('tools.timezone.done') : t('tools.timezone.edit')}
            </ToolButton>
            <Menu label={t('tools.timezone.more')} items={moreItems} />
          </div>
          <p className="w-full text-xs text-accent empty:hidden" role="status" aria-live="polite">
            {status}
          </p>
        </div>

        {ready && places.length > 1 && !bestHidden && tab === 'converter' && (
          <div
            className="flex items-start justify-between gap-3 border-t border-gray-100 bg-accent/5 px-4 py-3 sm:px-5 dark:border-zinc-800"
            data-testid="best-time"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-accent">
                {best ? t('tools.timezone.bestTime', { range: bestRange, place: label(reference) }) : t('tools.timezone.noBestTime')}
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400">
                {best?.level === 'work'
                  ? t('tools.timezone.bestWork')
                  : best
                    ? t('tools.timezone.bestAwake')
                    : t('tools.timezone.noBestHint')}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {best && (
                <Menu
                  label={t('tools.timezone.plan')}
                  items={planItems}
                  buttonClassName="border-transparent bg-transparent px-2 py-1 text-accent hover:bg-accent/10 dark:border-transparent dark:bg-transparent dark:text-accent dark:hover:bg-accent/10"
                />
              )}
              <button
                type="button"
                onClick={() => setBestHidden(true)}
                aria-label={t('tools.timezone.hideBest')}
                title={t('tools.timezone.hideBest')}
                className="flex size-8 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-zinc-800 dark:hover:text-gray-100"
              >
                <Icon icon="mingcute:close-line" aria-hidden />
              </button>
            </div>
          </div>
        )}

        <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`} className="border-t border-gray-100 dark:border-zinc-800">
          {!ready ? (
            <Skeleton />
          ) : !places.length ? (
            <p className="px-4 py-10 text-center text-sm text-gray-500 sm:px-5 dark:text-gray-400">{t('tools.timezone.empty')}</p>
          ) : tab === 'converter' ? (
            <ul className="divide-y divide-gray-100 dark:divide-zinc-800">
              {places.map((place, index) => (
                <PlaceRow
                  key={placeKey(place)}
                  place={place}
                  index={index}
                  count={places.length}
                  instant={instant}
                  referenceLocal={referenceLocal}
                  formats={formats}
                  label={label(place)}
                  editing={editing}
                  onTime={(minutes, local) => setLocalTime(place.zone, local, minutes)}
                  onMove={(to) =>
                    changePlaces((list) => {
                      const next = list.filter((_, i) => i !== index)
                      next.splice(to, 0, place)
                      return next
                    })
                  }
                  onRemove={() => changePlaces((list) => list.filter((_, i) => i !== index))}
                />
              ))}
            </ul>
          ) : tab === 'difference' ? (
            <DifferenceView places={places} instant={instant} formats={formats} label={label} />
          ) : (
            <HourTable places={places} instant={instant} referenceLocal={referenceLocal} formats={formats} label={label} onPick={setTime} />
          )}
        </div>
      </section>
      <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.timezone.footnote')}</p>
    </div>
  )
}

const Skeleton = () => (
  <ul aria-busy="true" className="divide-y divide-gray-100 dark:divide-zinc-800">
    {[0, 1, 2].map((row) => (
      <li key={row} className="flex flex-col gap-4 px-4 py-5 sm:px-5">
        <div className="flex justify-between">
          <div className="flex flex-col gap-2">
            <span className="h-5 w-28 animate-pulse rounded bg-gray-200 dark:bg-zinc-800" />
            <span className="h-3.5 w-40 animate-pulse rounded bg-gray-100 dark:bg-zinc-800/70" />
          </div>
          <span className="h-8 w-24 animate-pulse rounded bg-gray-200 dark:bg-zinc-800" />
        </div>
        <span className="h-2.5 w-full animate-pulse rounded-full bg-gray-100 dark:bg-zinc-800" />
      </li>
    ))}
  </ul>
)

const PlaceRow = ({
  place,
  index,
  count,
  instant,
  referenceLocal,
  formats,
  label,
  editing,
  onTime,
  onMove,
  onRemove,
}: {
  place: Place
  index: number
  count: number
  instant: number
  referenceLocal: LocalTime
  formats: Formats
  label: string
  editing: boolean
  onTime: (minutes: number, local: LocalTime) => void
  onMove: (to: number) => void
  onRemove: () => void
}) => {
  const t = useTranslation()
  const local = localTime(place.zone, instant)
  const days = dayNumber(local) - dayNumber(referenceLocal)
  const difference = local.offset - referenceLocal.offset
  const short = abbreviation(place.zone, instant)
  const time = formats.time(local.clock)
  const editButton = 'flex size-8 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:pointer-events-none disabled:opacity-30 dark:hover:bg-zinc-800 dark:hover:text-gray-100'

  return (
    <li className="px-4 pb-3 pt-4 sm:px-5" data-zone={place.zone} data-place={placeKey(place)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 truncate text-lg font-semibold text-gray-900 sm:text-xl dark:text-gray-100">
            {index === 0 && <Icon icon="mingcute:home-4-line" className="shrink-0 text-base text-gray-400" aria-label={t('tools.timezone.reference')} />}
            <span className="truncate">{label}</span>
          </h3>
          <p className="truncate text-sm text-accent">{formats.zoneName(place.zone, instant)}</p>
          {editing && (
            <div className="mt-2 flex items-center gap-1">
              <button type="button" className={editButton} disabled={index === 0} onClick={() => onMove(0)} aria-label={t('tools.timezone.makeReference', { place: label })} title={t('tools.timezone.makeReference', { place: label })}>
                <Icon icon="mingcute:home-4-line" aria-hidden />
              </button>
              <button type="button" className={editButton} disabled={index === 0} onClick={() => onMove(index - 1)} aria-label={t('tools.timezone.moveUp', { place: label })} title={t('tools.timezone.moveUp', { place: label })}>
                <Icon icon="mingcute:arrow-up-line" aria-hidden />
              </button>
              <button type="button" className={editButton} disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label={t('tools.timezone.moveDown', { place: label })} title={t('tools.timezone.moveDown', { place: label })}>
                <Icon icon="mingcute:arrow-down-line" aria-hidden />
              </button>
              <button type="button" className={clsxm(editButton, 'hover:text-red-600 dark:hover:text-red-400')} onClick={onRemove} aria-label={t('tools.timezone.remove', { place: label })} title={t('tools.timezone.remove', { place: label })}>
                <Icon icon="mingcute:delete-2-line" aria-hidden />
              </button>
            </div>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-semibold tabular-nums text-gray-900 sm:text-3xl dark:text-gray-100" data-time={isoTime(local)} data-date={isoDate(local)}>
            {time}
          </p>
          <p className="text-xs text-gray-500 tabular-nums dark:text-gray-400">
            {short && `${short} · `}
            {formatOffset(local.offset)}
            {index > 0 && ` (${formatDiff(difference)})`}
            {' · '}
            <span className={clsxm(days !== 0 && 'font-medium text-amber-600 dark:text-amber-300')} title={days ? t(days > 0 ? 'tools.timezone.dayAhead' : 'tools.timezone.dayBehind') : undefined}>
              {formats.date(local.clock)}
            </span>
          </p>
        </div>
      </div>
      <TimeTrack
        minutes={local.minutes}
        label={t('tools.timezone.trackLabel', { place: label })}
        valueText={`${time}, ${formats.date(local.clock)}`}
        hourLabel={formats.hour}
        onChange={(minutes) => onTime(minutes, local)}
      />
    </li>
  )
}

/**
 * The 24-hour track of a row: drag the handle (or click anywhere on it) to
 * set the time in 15-minute steps; on the keyboard the arrows step 15 minutes
 * (crossing into the next or previous day), Page Up and Down an hour, Home
 * and End go to the start and end of the day.
 */
const TimeTrack = ({
  minutes,
  label,
  valueText,
  hourLabel,
  onChange,
}: {
  minutes: number
  label: string
  valueText: string
  hourLabel: (hour: number) => string
  onChange: (minutes: number) => void
}) => {
  const barRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  const fromPointer = (clientX: number) => {
    const rect = barRef.current!.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return Math.min(DAY - STEP, Math.round((fraction * DAY) / STEP) * STEP)
  }

  return (
    <div className="mx-3 mt-3">
      <div
        ref={barRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={DAY - 1}
        aria-valuenow={minutes}
        aria-valuetext={valueText}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          dragging.current = true
          onChange(fromPointer(event.clientX))
        }}
        onPointerMove={(event) => {
          if (dragging.current) onChange(fromPointer(event.clientX))
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(event) => {
          const steps: Record<string, number> = {
            ArrowRight: Math.floor(minutes / STEP) * STEP + STEP,
            ArrowUp: Math.floor(minutes / STEP) * STEP + STEP,
            ArrowLeft: Math.ceil(minutes / STEP) * STEP - STEP,
            ArrowDown: Math.ceil(minutes / STEP) * STEP - STEP,
            PageUp: minutes + 60,
            PageDown: minutes - 60,
            Home: 0,
            End: DAY - STEP,
          }
          if (!(event.key in steps)) return
          event.preventDefault()
          event.stopPropagation()
          onChange(steps[event.key])
        }}
        className="group relative h-7 cursor-pointer touch-pan-y select-none focus-visible:outline-none"
      >
        <div className="absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 rounded-full" style={{ background: TRACK_GRADIENT }} />
        <div
          className="absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/10 bg-white shadow-md ring-accent/60 group-focus-visible:ring-4 dark:border-white/20 dark:bg-gray-100"
          style={{ left: `${(minutes / DAY) * 100}%` }}
        />
      </div>
      <div className="relative mt-0.5 h-4 text-[10px] leading-4 text-gray-500 dark:text-gray-400" aria-hidden>
        {[0, 3, 6, 9, 12, 15, 18, 21].map((hour) => (
          <span
            key={hour}
            className={clsxm('absolute -translate-x-1/2 whitespace-nowrap', hour % 6 !== 0 && 'hidden sm:block')}
            style={{ left: `${(hour / 24) * 100}%` }}
          >
            {hourLabel(hour)}
          </span>
        ))}
      </div>
    </div>
  )
}

/** How far ahead or behind each place is, a table of every pair, and the next clock changes. */
const DifferenceView = ({
  places,
  instant,
  formats,
  label,
}: {
  places: Place[]
  instant: number
  formats: Formats
  label: (place: Place) => string
}) => {
  const t = useTranslation()
  const [reference, ...others] = places
  const referenceOffset = offsetAt(reference.zone, instant)
  const zones = [...new Map(places.map((place) => [place.zone, place])).values()]

  const sentence = (place: Place, difference: number) =>
    difference === 0
      ? t('tools.timezone.same', { place: label(place), reference: label(reference) })
      : t(difference > 0 ? 'tools.timezone.ahead' : 'tools.timezone.behind', {
          place: label(place),
          reference: label(reference),
          amount: formats.duration(difference),
        })

  return (
    <div className="flex flex-col gap-6 px-4 py-5 sm:px-5">
      {others.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('tools.timezone.addMore')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {others.map((place) => {
            const difference = offsetAt(place.zone, instant) - referenceOffset
            const change = nextDifferenceChange(reference.zone, place.zone, instant)
            return (
              <li key={placeKey(place)} className="flex items-start gap-4 rounded-xl border border-gray-100 p-3 dark:border-zinc-800" data-place={placeKey(place)}>
                <span className="w-20 shrink-0 text-right text-xl font-semibold tabular-nums text-accent" data-diff={difference}>
                  {formatDiff(difference)}
                </span>
                <div className="min-w-0">
                  <p className="text-sm text-gray-900 dark:text-gray-100">{sentence(place, difference)}</p>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                    {change
                      ? t('tools.timezone.changesOn', {
                          date: formats.longDate(localTime(reference.zone, change.at).clock),
                          difference: formatDiff(change.difference),
                        })
                      : t('tools.timezone.noChange')}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {places.length > 2 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">{t('tools.timezone.allPairs')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className="sr-only">
                    {t('tools.timezone.place')}
                  </th>
                  {places.map((place) => (
                    <th key={placeKey(place)} scope="col" className="px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400">
                      {label(place)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {places.map((row) => (
                  <tr key={placeKey(row)}>
                    <th scope="row" className="border-t border-gray-100 px-3 py-2 text-left text-xs font-medium text-gray-500 dark:border-zinc-800 dark:text-gray-400">
                      {label(row)}
                    </th>
                    {places.map((column) => {
                      const difference = offsetAt(column.zone, instant) - offsetAt(row.zone, instant)
                      return (
                        <td
                          key={placeKey(column)}
                          className={clsxm(
                            'border-t border-gray-100 px-3 py-2 tabular-nums dark:border-zinc-800',
                            difference === 0 ? 'text-gray-400' : 'text-gray-900 dark:text-gray-100',
                          )}
                        >
                          {formatDiff(difference)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{t('tools.timezone.pairsHint')}</p>
        </div>
      )}

      <div>
        <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">{t('tools.timezone.clockChanges')}</h3>
        <ul className="flex flex-col gap-2">
          {zones.map((place) => {
            const transition = nextTransition(place.zone, instant)
            const name = formats.zoneName(place.zone, instant)
            let text: string
            if (!transition) text = t('tools.timezone.noDst')
            else {
              const before = new Date(transition.at + transition.from * 60_000)
              const vars = {
                date: formats.longDate(before),
                time: formats.time(before),
                amount: formats.duration(transition.to - transition.from),
                offset: formatOffset(transition.to),
              }
              text = t(transition.to > transition.from ? 'tools.timezone.forward' : 'tools.timezone.back', vars)
            }
            return (
              <li key={place.zone} className="flex flex-col text-sm sm:flex-row sm:gap-3">
                <span className="shrink-0 font-medium text-gray-900 sm:w-48 dark:text-gray-100">
                  {label(place)}
                  <span className="block text-xs font-normal text-accent">{name}</span>
                </span>
                <span className="text-gray-600 dark:text-gray-400">{text}</span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

/** The reference place's day hour by hour, with the time in every place, coloured by office, waking and night hours. */
const HourTable = ({
  places,
  instant,
  referenceLocal,
  formats,
  label,
  onPick,
}: {
  places: Place[]
  instant: number
  referenceLocal: LocalTime
  formats: Formats
  label: (place: Place) => string
  onPick: (instant: number) => void
}) => {
  const t = useTranslation()
  const reference = places[0]
  const { year, month, day } = referenceLocal
  const rows: number[] = []
  for (let hour = 0; hour < 24; hour++) {
    const at = instantAt(reference.zone, year, month, day, hour * 60)
    // An hour skipped by a change to summer time lands on the next one; list it once.
    if (Math.floor(localTime(reference.zone, at).minutes / 60) === hour) rows.push(at)
  }
  const currentRow = rows.filter((at) => at <= instant).pop()

  const tone = (minutes: number) =>
    minutes >= WORK_HOURS[0] && minutes < WORK_HOURS[1]
      ? 'work'
      : minutes >= WAKING_HOURS[0] && minutes < WAKING_HOURS[1]
        ? 'awake'
        : 'night'
  const TONES = {
    work: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200',
    awake: 'bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200',
    night: 'bg-slate-100 text-slate-500 dark:bg-zinc-800/60 dark:text-zinc-400',
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-5 sm:px-5">
      <div className="max-h-[36rem] overflow-auto rounded-xl border border-gray-100 dark:border-zinc-800">
        <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-white dark:bg-zinc-900">
            <tr>
              {places.map((place) => (
                <th key={placeKey(place)} scope="col" className="border-b border-gray-200 px-3 py-2 text-left text-xs font-semibold text-gray-700 dark:border-zinc-700 dark:text-gray-300">
                  {label(place)}
                  <span className="block font-normal text-gray-500 dark:text-gray-400">{abbreviation(place.zone, instant) ?? formatOffset(offsetAt(place.zone, instant))}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((at) => {
              const selected = at === currentRow
              return (
                <tr
                  key={at}
                  onClick={() => onPick(at)}
                  data-current={selected || undefined}
                  className={clsxm('cursor-pointer', selected && 'outline outline-2 -outline-offset-2 outline-accent')}
                >
                  {places.map((place, index) => {
                    const local = localTime(place.zone, at)
                    const days = dayNumber(local) - dayNumber(referenceLocal)
                    return (
                      <td key={placeKey(place)} className={clsxm('border-b border-white px-3 py-1.5 tabular-nums dark:border-zinc-900', TONES[tone(local.minutes)])}>
                        {index === 0 ? (
                          <button type="button" className="w-full text-left font-medium" aria-label={t('tools.timezone.pickHour', { time: formats.time(local.clock) })}>
                            {formats.time(local.clock)}
                          </button>
                        ) : (
                          formats.time(local.clock)
                        )}
                        {days !== 0 && <span className="ml-1.5 text-[11px] opacity-70">{formats.weekday(local.clock)}</span>}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-wrap gap-3 text-xs text-gray-600 dark:text-gray-400">
        {(['work', 'awake', 'night'] as const).map((key) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={clsxm('size-3 rounded', TONES[key])} aria-hidden />
            {t(`tools.timezone.legend.${key}`)}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The search box: a city, a zone abbreviation, a UTC offset or any IANA
 * zone adds a row; a time ("3pm", "15:30") sets the time in the first row's
 * zone, and a time with a place ("3pm tokyo") sets it there.
 */
const PlaceSearch = ({
  places,
  instant,
  formats,
  referenceLabel,
  onAdd,
  onTime,
  className,
}: {
  places: Place[]
  instant: number | null
  formats: Formats
  referenceLabel: string
  onAdd: (place: Place) => void
  onTime: (minutes: number, place?: Place) => void
  className?: string
}) => {
  const t = useTranslation()
  const { locale } = useI18n()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const keys = new Set(places.map(placeKey))
  const timeLabel = (minutes: number) => formats.time(new Date(Date.UTC(2000, 0, 1, 0, minutes)))

  type Option = { key: string; icon: string; title: ReactNode; detail?: string; aside?: string; pick: () => void; added?: boolean }
  const options = useMemo(() => {
    const list: Option[] = []
    const text = query.trim()
    if (!text) return list
    const time = parseTime(text)
    if (time !== null && referenceLabel) {
      list.push({
        key: 'time',
        icon: 'mingcute:time-line',
        title: t('tools.timezone.showTime', { time: timeLabel(time), place: referenceLabel }),
        pick: () => onTime(time),
      })
    }
    const split = time === null ? splitTimeAndPlace(text) : null
    const target = split ? searchPlaces(split.rest, locale, 1)[0]?.place : undefined
    if (split && target) {
      const existing = places.find((place) => placeKey(place) === placeKey(target))
      list.push({
        key: 'time-place',
        icon: 'mingcute:time-line',
        title: t('tools.timezone.showTime', { time: timeLabel(split.minutes), place: placeLabel(existing ?? target, locale) }),
        pick: () => onTime(split.minutes, existing ?? target),
      })
    }
    if (!split) {
      for (const { place } of searchPlaces(text, locale)) {
        const city = getCity(place.city)
        const local = instant === null ? null : localTime(place.zone, instant)
        list.push({
          key: placeKey(place),
          icon: city ? 'mingcute:location-line' : 'mingcute:world-2-line',
          title: placeLabel(place, locale),
          detail: [city && regionName(city.country, locale), instant !== null && formats.zoneName(place.zone, instant)].filter(Boolean).join(' · '),
          aside: local ? `${formats.time(local.clock)} · ${formatOffset(local.offset)}` : undefined,
          added: keys.has(placeKey(place)),
          pick: () => onAdd(place),
        })
      }
    }
    return list
  }, [query, places, instant, formats, referenceLabel, locale]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (option: Option) => {
    option.pick()
    setQuery('')
    setOpen(false)
  }
  const showList = open && query.trim() !== ''

  return (
    <div ref={containerRef} className={clsxm('relative', className)}>
      <Icon icon="mingcute:search-line" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-gray-400" aria-hidden />
      <input
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && options[active] ? `${listId}-${active}` : undefined}
        aria-label={t('tools.timezone.searchLabel')}
        placeholder={t('tools.timezone.search')}
        value={query}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!options.length) return
            setOpen(true)
            setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
          } else if (event.key === 'Enter') {
            if (event.nativeEvent.isComposing) return
            event.preventDefault()
            if (options[active]) choose(options[active])
          } else if (event.key === 'Escape') {
            setOpen(false)
          }
        }}
        className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-10 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100 dark:placeholder:text-gray-500"
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('tools.timezone.searchLabel')}
          className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-96 min-w-[18rem] overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          {options.length === 0 && <li className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400">{t('tools.timezone.noResults')}</li>}
          {options.map((option, index) => (
            <li
              key={option.key}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
              onPointerMove={() => setActive(index)}
              className={clsxm(
                'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-gray-800 dark:text-gray-200',
                index === active && 'bg-gray-100 dark:bg-zinc-800',
              )}
            >
              <Icon icon={option.icon} className="shrink-0 text-base text-gray-400" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{option.title}</span>
                {option.detail && <span className="truncate text-xs text-gray-500 dark:text-gray-400">{option.detail}</span>}
              </span>
              {option.added ? (
                <span className="shrink-0 text-xs text-accent">{t('tools.timezone.added')}</span>
              ) : (
                option.aside && <span className="shrink-0 text-xs tabular-nums text-gray-500 dark:text-gray-400">{option.aside}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const regionNames = new Map<string, Intl.DisplayNames | null>()
const regionName = (code: string, locale: string) => {
  if (!regionNames.has(locale)) {
    try {
      regionNames.set(locale, new Intl.DisplayNames([locale], { type: 'region' }))
    } catch {
      regionNames.set(locale, null)
    }
  }
  return regionNames.get(locale)?.of(code) ?? code
}

