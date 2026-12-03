/**
 * The time zone converter's places and its search box: cities, zone
 * abbreviations (PT, JST), UTC offsets and any IANA zone, and times typed in
 * English, Chinese or Japanese ("3pm", "15:30", "下午3點", "午後3時半").
 */

import { CITIES, cityName, getCity, zoneNamesake } from './cities'
import { ABBREVIATION_ZONES, fixedOffset, formatOffset, isValidZone, parseOffsetZone, zoneCity } from './zones'

/** A row of the converter: a city, an abbreviation or a bare zone. */
export interface Place {
  zone: string
  city?: string
  abbr?: string
}

export const placeKey = (place: Place) => place.city ?? (place.abbr ? `abbr:${place.abbr}` : place.zone)

/** The row's title: the city's name, the abbreviation, or the zone's city. */
export const placeLabel = (place: Place, locale: string) => {
  const city = getCity(place.city)
  if (city) return cityName(city, locale)
  if (place.abbr) return place.abbr
  const fixed = fixedOffset(place.zone)
  if (fixed !== null) return place.zone === 'UTC' ? 'UTC' : formatOffset(fixed)
  const namesake = zoneNamesake(place.zone)
  return namesake ? cityName(namesake, locale) : zoneCity(place.zone)
}

/** Places in share links: city ids, abbreviations and zone names, comma-separated. */
export const encodePlaces = (places: Place[]) => places.map((place) => place.city ?? place.abbr ?? place.zone).join(',')

export const decodePlace = (token: string): Place | null => {
  const city = getCity(token)
  if (city) return { zone: city.zone, city: city.id }
  if (ABBREVIATION_ZONES[token]) return { zone: ABBREVIATION_ZONES[token], abbr: token }
  const offset = parseOffsetZone(token)
  if (offset) return { zone: offset }
  return isValidZone(token) ? { zone: token } : null
}

// ---------------------------------------------------------------------------
// Typed times

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')

const minutesOf = (hour: number, minute: number, meridiem: 'am' | 'pm' | null) => {
  if (minute >= 60) return null
  if (meridiem) {
    if (hour < 1 || hour > 12) return null
    return ((hour % 12) + (meridiem === 'pm' ? 12 : 0)) * 60 + minute
  }
  if (hour > 24 || (hour === 24 && minute > 0)) return null
  return (hour % 24) * 60 + minute
}

/**
 * A time of day typed on its own, in minutes since midnight: "3pm", "3:30 pm",
 * "15:00", "noon", "下午3點半", "午後3時15分", "15時". Null if it isn't one.
 */
export const parseTime = (input: string): number | null => {
  const text = normalize(input).replace(/：/g, ':')
  if (!text) return null
  if (/^(noon|midday|正午|中午|中午12點|中午十二點)$/.test(text)) return 12 * 60
  if (/^(midnight|午夜|深夜0時|午前0時)$/.test(text)) return 0

  // English: 3pm, 3 p.m., 3:30pm, 15:30, 3.30pm
  let match = /^(\d{1,2})(?:[:.](\d{2}))?\s*(a|p)\.?m?\.?$/.exec(text)
  if (match) return minutesOf(Number(match[1]), Number(match[2] ?? 0), match[3] === 'a' ? 'am' : 'pm')
  match = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (match) return minutesOf(Number(match[1]), Number(match[2]), null)

  // Chinese and Japanese: 下午3點, 晚上8點半, 3點15分, 午後3時, 15時30分, 午前9時半
  match = /^(上午|早上|朝早|下午|晏晝|晚上|夜晚|凌晨|午前|午後|朝|夜)?\s*(\d{1,2})\s*(?:[點点時时]|:)\s*(?:(\d{1,2})\s*分?|(半))?$/.exec(text)
  if (match) {
    const period = match[1]
    const hour = Number(match[2])
    const minute = match[4] ? 30 : Number(match[3] ?? 0)
    if (!period) return minutesOf(hour, minute, null)
    const pm = /下午|晏晝|晚上|夜晚|午後|夜/.test(period)
    // 凌晨 (small hours) and 朝 are morning; 12 in the morning is midnight.
    if (hour > 12) return pm ? minutesOf(hour, minute, null) : null
    return minutesOf(hour === 0 ? 12 : hour, minute, pm ? 'pm' : 'am')
  }
  return null
}

/**
 * "3pm tokyo", "tokyo 3pm", "15:00 in PT": a time and a place, split at the
 * first space that leaves a time on one side.
 */
export const splitTimeAndPlace = (input: string): { minutes: number; rest: string } | null => {
  const words = input.trim().split(/\s+/)
  for (let i = 1; i < words.length; i++) {
    const head = words.slice(0, i).join(' ')
    const tail = words.slice(i).join(' ').replace(/^(in|at)\s+/i, '')
    const headTime = parseTime(head)
    if (headTime !== null && tail) return { minutes: headTime, rest: tail }
    const tailTime = parseTime(words.slice(i).join(' '))
    if (tailTime !== null) return { minutes: tailTime, rest: head.replace(/\s+(at|in)$/i, '') }
  }
  // Chinese and Japanese often leave out the space: 東京下午3點, 東京15時
  const attached = /^(.+?)((?:上午|早上|下午|晚上|凌晨|午前|午後)?\s*\d{1,2}\s*[點点時时:：].*)$/.exec(input.trim())
  if (attached) {
    const minutes = parseTime(attached[2])
    if (minutes !== null) return { minutes, rest: attached[1] }
  }
  return null
}

// ---------------------------------------------------------------------------
// Places

interface Entry {
  place: Place
  keys: string[]
  /** Lower ranks first among equal matches. */
  rank: number
  /** Country names, which only rank below names. */
  countryKeys: string[]
}

let entriesCache: { locale: string; entries: Entry[] } | null = null

const buildEntries = (locale: string): Entry[] => {
  const regions = (() => {
    try {
      const local = new Intl.DisplayNames([locale], { type: 'region' })
      const english = new Intl.DisplayNames(['en'], { type: 'region' })
      return (code: string) => [local.of(code), english.of(code)].filter((name): name is string => !!name)
    } catch {
      return () => []
    }
  })()

  const entries: Entry[] = []
  const cityNames = new Set<string>()
  CITIES.forEach((city, index) => {
    const names = [city.en, city.zh, city.ja, ...(city.aliases ?? [])].map(normalize)
    names.forEach((name) => cityNames.add(name))
    // The city a zone is named after can also be found by the zone's name.
    if (zoneNamesake(city.zone) === city) names.push(normalize(city.zone))
    entries.push({
      place: { zone: city.zone, city: city.id },
      keys: names,
      countryKeys: regions(city.country).map(normalize),
      rank: index,
    })
  })
  // Zones by their city, except where a listed city goes by that name
  // (Europe/Kiev is Kyiv, Asia/Saigon is Ho Chi Minh City).
  const zones = (() => {
    try {
      return Intl.supportedValuesOf('timeZone')
    } catch {
      return []
    }
  })()
  zones.forEach((zone, index) => {
    if (zoneNamesake(zone) || cityNames.has(normalize(zoneCity(zone)))) return
    entries.push({
      place: { zone },
      keys: [normalize(zoneCity(zone)), normalize(zone)],
      countryKeys: [],
      rank: 1000 + index,
    })
  })
  return entries
}

const getEntries = (locale: string) => {
  if (entriesCache?.locale !== locale) entriesCache = { locale, entries: buildEntries(locale) }
  return entriesCache.entries
}

export interface PlaceMatch {
  place: Place
  score: number
}

/** Places matching the text, best first. */
export const searchPlaces = (input: string, locale: string, limit = 8): PlaceMatch[] => {
  const query = normalize(input)
  if (!query) return []
  const results: PlaceMatch[] = []

  const offset = parseOffsetZone(query)
  if (offset) results.push({ place: { zone: offset }, score: 1000 })

  const abbreviation = input.trim().toUpperCase()
  if (ABBREVIATION_ZONES[abbreviation]) {
    results.push({ place: { zone: ABBREVIATION_ZONES[abbreviation], abbr: abbreviation }, score: 900 })
  }

  for (const entry of getEntries(locale)) {
    let score = 0
    for (const key of entry.keys) {
      if (key === query) score = Math.max(score, 800)
      else if (key.startsWith(query)) score = Math.max(score, 600)
      else if (query.length >= 2 && key.split(/[\s/(（-]+/).some((word) => word.startsWith(query))) score = Math.max(score, 500)
      else if (query.length >= 3 && key.includes(query)) score = Math.max(score, 300)
    }
    for (const key of entry.countryKeys) {
      if (key === query) score = Math.max(score, 400)
      else if (query.length >= 2 && key.startsWith(query)) score = Math.max(score, 200)
    }
    if (score) results.push({ place: entry.place, score: score - entry.rank / 10_000 })
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** Fallbacks for the rows shown on a first visit, next to the visitor's own zone. */
export const DEFAULT_PLACES: Place[] = [
  { zone: 'America/Los_Angeles', city: 'los-angeles' },
  { zone: 'Asia/Tokyo', city: 'tokyo' },
  { zone: 'Europe/London', city: 'london' },
  { zone: 'Asia/Hong_Kong', city: 'hong-kong' },
]

/** The visitor's own zone as a place: its city if it is one we know, else the zone. */
export const placeForZone = (zone: string): Place => {
  const namesake = zoneNamesake(zone)
  if (namesake) return { zone, city: namesake.id }
  return { zone }
}
