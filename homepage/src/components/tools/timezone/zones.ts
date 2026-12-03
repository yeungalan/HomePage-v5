/**
 * Time zone arithmetic for the time zone converter, on top of the browser's
 * IANA time zone data (Intl). A zone is an IANA name ("Asia/Tokyo") or a
 * fixed offset written "UTC+05:30". Every function takes an instant in epoch
 * milliseconds; local times are worked out as offsets from UTC, so the
 * displayed clock of any zone is `new Date(instant + offset)` read in UTC.
 */

const formatters = new Map<string, Intl.DateTimeFormat>()

const partsFormatter = (zone: string) => {
  let formatter = formatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    formatters.set(zone, formatter)
  }
  return formatter
}

/** Minutes east of UTC of a "UTC+05:30" zone, or null for any other name. */
export const fixedOffset = (zone: string): number | null => {
  if (zone === 'UTC' || zone === 'Etc/UTC') return 0
  const match = /^UTC([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(zone)
  if (!match) return null
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0)
  return minutes > 14 * 60 ? null : match[1] === '-' ? -minutes : minutes
}

/** Whether the browser knows the zone (or it's a fixed offset). */
export const isValidZone = (zone: string) => {
  if (fixedOffset(zone) !== null) return true
  try {
    partsFormatter(zone)
    return true
  } catch {
    return false
  }
}

/** The zone's offset from UTC at an instant, in minutes. */
export const offsetAt = (zone: string, instant: number): number => {
  const fixed = fixedOffset(zone)
  if (fixed !== null) return fixed
  const values: Record<string, number> = {}
  for (const part of partsFormatter(zone).formatToParts(new Date(instant))) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  const local = Date.UTC(values.year, values.month - 1, values.day, values.hour % 24, values.minute, values.second)
  return Math.round((local - Math.floor(instant / 1000) * 1000) / 60_000)
}

export interface LocalTime {
  year: number
  /** 1–12 */
  month: number
  day: number
  /** 0 (Sunday) – 6 */
  weekday: number
  /** Minutes since local midnight. */
  minutes: number
  offset: number
  /** The local clock as a UTC date, for formatting with `timeZone: 'UTC'`. */
  clock: Date
}

export const localTime = (zone: string, instant: number): LocalTime => {
  const offset = offsetAt(zone, instant)
  const clock = new Date(instant + offset * 60_000)
  return {
    year: clock.getUTCFullYear(),
    month: clock.getUTCMonth() + 1,
    day: clock.getUTCDate(),
    weekday: clock.getUTCDay(),
    minutes: clock.getUTCHours() * 60 + clock.getUTCMinutes(),
    offset,
    clock,
  }
}

/**
 * The instant at which the zone's clock reads the given local date and time.
 * A time skipped by a change to daylight saving time comes out an hour
 * later; a time that happens twice gives the first.
 */
export const instantAt = (zone: string, year: number, month: number, day: number, minutes: number): number => {
  const wall = Date.UTC(year, month - 1, day) + minutes * 60_000
  const first = wall - offsetAt(zone, wall) * 60_000
  const second = wall - offsetAt(zone, first) * 60_000
  if (first === second) return first
  // Near a change the two guesses differ: take the earlier one whose clock reads right.
  const candidates = [first, second].sort((a, b) => a - b)
  return candidates.find((candidate) => candidate + offsetAt(zone, candidate) * 60_000 === wall) ?? candidates[1]
}

/** A local date (y, m, d) as a day count, for comparing dates across zones. */
export const dayNumber = (local: Pick<LocalTime, 'year' | 'month' | 'day'>) =>
  Math.round(Date.UTC(local.year, local.month - 1, local.day) / 86_400_000)

/** "UTC+9", "UTC−3:30", "UTC±0". */
export const formatOffset = (minutes: number) => {
  if (minutes === 0) return 'UTC±0'
  const sign = minutes > 0 ? '+' : '−'
  const absolute = Math.abs(minutes)
  const hours = Math.floor(absolute / 60)
  const rest = absolute % 60
  return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`
}

/** Whether the zone is on daylight saving (summer) time at the instant. */
export const isDaylightTime = (zone: string, instant: number) => {
  if (fixedOffset(zone) !== null) return false
  const year = new Date(instant).getUTCFullYear()
  const january = offsetAt(zone, Date.UTC(year, 0, 1))
  const july = offsetAt(zone, Date.UTC(year, 6, 1))
  return january !== july && offsetAt(zone, instant) === Math.max(january, july)
}

/** Whether the zone changes its clocks at all around this year. */
export const observesDaylightTime = (zone: string, instant: number) => {
  if (fixedOffset(zone) !== null) return false
  const year = new Date(instant).getUTCFullYear()
  return offsetAt(zone, Date.UTC(year, 0, 1)) !== offsetAt(zone, Date.UTC(year, 6, 1))
}

export interface Transition {
  /** The first instant with the new offset. */
  at: number
  from: number
  to: number
}

/**
 * The zone's next change of offset after `instant`, within about a year and a
 * half. Steps a week at a time (zones never change twice in a week), then
 * narrows it down to the minute.
 */
export const nextTransition = (zone: string, instant: number): Transition | null => {
  if (fixedOffset(zone) !== null) return null
  const WEEK = 7 * 86_400_000
  const start = offsetAt(zone, instant)
  let low = instant
  for (let step = 1; step <= 80; step++) {
    const high = instant + step * WEEK
    if (offsetAt(zone, high) !== start) {
      let a = low
      let b = high
      while (b - a > 60_000) {
        const middle = a + Math.floor((b - a) / 120_000) * 60_000
        if (offsetAt(zone, middle) === start) a = middle
        else b = middle
      }
      return { at: b, from: start, to: offsetAt(zone, b) }
    }
    low = high
  }
  return null
}

// ---------------------------------------------------------------------------
// Abbreviations

/**
 * Common abbreviations of zones' standard and daylight time. Intl only gives
 * these for a few zones in some languages (it writes "GMT+9" for Tokyo in
 * English), so they are listed here. Zones without a well-known one show
 * only their offset.
 */
export const ABBREVIATIONS: Record<string, [standard: string, daylight?: string]> = {
  'America/Los_Angeles': ['PST', 'PDT'],
  'America/Vancouver': ['PST', 'PDT'],
  'America/Tijuana': ['PST', 'PDT'],
  'America/Denver': ['MST', 'MDT'],
  'America/Edmonton': ['MST', 'MDT'],
  'America/Phoenix': ['MST'],
  'America/Chicago': ['CST', 'CDT'],
  'America/Winnipeg': ['CST', 'CDT'],
  'America/Mexico_City': ['CST'],
  'America/New_York': ['EST', 'EDT'],
  'America/Toronto': ['EST', 'EDT'],
  'America/Detroit': ['EST', 'EDT'],
  'America/Halifax': ['AST', 'ADT'],
  'America/St_Johns': ['NST', 'NDT'],
  'America/Anchorage': ['AKST', 'AKDT'],
  'Pacific/Honolulu': ['HST'],
  'America/Sao_Paulo': ['BRT'],
  'America/Argentina/Buenos_Aires': ['ART'],
  'Europe/London': ['GMT', 'BST'],
  'Europe/Dublin': ['GMT', 'IST'],
  'Europe/Lisbon': ['WET', 'WEST'],
  'Atlantic/Canary': ['WET', 'WEST'],
  'Europe/Paris': ['CET', 'CEST'],
  'Europe/Berlin': ['CET', 'CEST'],
  'Europe/Madrid': ['CET', 'CEST'],
  'Europe/Rome': ['CET', 'CEST'],
  'Europe/Amsterdam': ['CET', 'CEST'],
  'Europe/Brussels': ['CET', 'CEST'],
  'Europe/Zurich': ['CET', 'CEST'],
  'Europe/Vienna': ['CET', 'CEST'],
  'Europe/Stockholm': ['CET', 'CEST'],
  'Europe/Oslo': ['CET', 'CEST'],
  'Europe/Copenhagen': ['CET', 'CEST'],
  'Europe/Prague': ['CET', 'CEST'],
  'Europe/Warsaw': ['CET', 'CEST'],
  'Europe/Budapest': ['CET', 'CEST'],
  'Europe/Athens': ['EET', 'EEST'],
  'Europe/Helsinki': ['EET', 'EEST'],
  'Europe/Kyiv': ['EET', 'EEST'],
  'Europe/Bucharest': ['EET', 'EEST'],
  'Africa/Cairo': ['EET', 'EEST'],
  'Europe/Istanbul': ['TRT'],
  'Europe/Moscow': ['MSK'],
  'Africa/Johannesburg': ['SAST'],
  'Africa/Lagos': ['WAT'],
  'Africa/Nairobi': ['EAT'],
  'Asia/Dubai': ['GST'],
  'Asia/Karachi': ['PKT'],
  'Asia/Kolkata': ['IST'],
  'Asia/Kathmandu': ['NPT'],
  'Asia/Bangkok': ['ICT'],
  'Asia/Ho_Chi_Minh': ['ICT'],
  'Asia/Jakarta': ['WIB'],
  'Asia/Singapore': ['SGT'],
  'Asia/Kuala_Lumpur': ['MYT'],
  'Asia/Manila': ['PHT'],
  'Asia/Hong_Kong': ['HKT'],
  'Asia/Macau': ['CST'],
  'Asia/Shanghai': ['CST'],
  'Asia/Taipei': ['CST'],
  'Asia/Seoul': ['KST'],
  'Asia/Tokyo': ['JST'],
  'Australia/Perth': ['AWST'],
  'Australia/Darwin': ['ACST'],
  'Australia/Adelaide': ['ACST', 'ACDT'],
  'Australia/Brisbane': ['AEST'],
  'Australia/Sydney': ['AEST', 'AEDT'],
  'Australia/Melbourne': ['AEST', 'AEDT'],
  'Australia/Hobart': ['AEST', 'AEDT'],
  'Pacific/Auckland': ['NZST', 'NZDT'],
  UTC: ['UTC'],
}

export const abbreviation = (zone: string, instant: number) => {
  const names = ABBREVIATIONS[zone]
  if (!names) return null
  return isDaylightTime(zone, instant) && names[1] ? names[1] : names[0]
}

/**
 * Abbreviations people search for, and the zone each stands for. The generic
 * North American ones (PT, ET…) follow daylight saving time; PST and the
 * like name the same zone, as people use them all year round.
 */
export const ABBREVIATION_ZONES: Record<string, string> = {
  PT: 'America/Los_Angeles',
  PST: 'America/Los_Angeles',
  PDT: 'America/Los_Angeles',
  MT: 'America/Denver',
  MST: 'America/Denver',
  MDT: 'America/Denver',
  CT: 'America/Chicago',
  CST: 'America/Chicago',
  CDT: 'America/Chicago',
  ET: 'America/New_York',
  EST: 'America/New_York',
  EDT: 'America/New_York',
  AT: 'America/Halifax',
  AST: 'America/Halifax',
  ADT: 'America/Halifax',
  NT: 'America/St_Johns',
  NST: 'America/St_Johns',
  AKT: 'America/Anchorage',
  AKST: 'America/Anchorage',
  AKDT: 'America/Anchorage',
  HT: 'Pacific/Honolulu',
  HST: 'Pacific/Honolulu',
  BRT: 'America/Sao_Paulo',
  ART: 'America/Argentina/Buenos_Aires',
  GMT: 'Europe/London',
  BST: 'Europe/London',
  UTC: 'UTC',
  Z: 'UTC',
  WET: 'Europe/Lisbon',
  WEST: 'Europe/Lisbon',
  CET: 'Europe/Paris',
  CEST: 'Europe/Paris',
  EET: 'Europe/Athens',
  EEST: 'Europe/Athens',
  TRT: 'Europe/Istanbul',
  MSK: 'Europe/Moscow',
  SAST: 'Africa/Johannesburg',
  WAT: 'Africa/Lagos',
  EAT: 'Africa/Nairobi',
  GST: 'Asia/Dubai',
  PKT: 'Asia/Karachi',
  IST: 'Asia/Kolkata',
  NPT: 'Asia/Kathmandu',
  ICT: 'Asia/Bangkok',
  WIB: 'Asia/Jakarta',
  SGT: 'Asia/Singapore',
  MYT: 'Asia/Kuala_Lumpur',
  PHT: 'Asia/Manila',
  HKT: 'Asia/Hong_Kong',
  KST: 'Asia/Seoul',
  JST: 'Asia/Tokyo',
  AWST: 'Australia/Perth',
  ACST: 'Australia/Adelaide',
  ACDT: 'Australia/Adelaide',
  AEST: 'Australia/Sydney',
  AEDT: 'Australia/Sydney',
  AET: 'Australia/Sydney',
  NZST: 'Pacific/Auckland',
  NZDT: 'Pacific/Auckland',
  NZT: 'Pacific/Auckland',
}

/** "UTC+8", "GMT-3:30", "+0530", "utc 9" as a fixed-offset zone name. */
export const parseOffsetZone = (text: string): string | null => {
  const match = /^(?:utc|gmt)?\s*([+\-−])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(text.trim())
  if (!match) return null
  const hours = Number(match[2])
  const minutes = Number(match[3] ?? 0)
  if (hours > 14 || minutes >= 60) return null
  const sign = match[1] === '+' ? '+' : '-'
  return `UTC${sign}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** The city part of an IANA name: "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export const zoneCity = (zone: string) => zone.split('/').pop()!.replace(/_/g, ' ')
