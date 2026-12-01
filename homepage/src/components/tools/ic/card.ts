/**
 * Decoding what a Japanese transit IC card (Suica, PASMO, ICOCA, TOICA and the
 * other cards of the nationwide interoperable group) keeps in its FeliCa
 * chip: the last 20 uses (service 0x090F) and up to three commuter passes
 * (service 0x108F). Each record is one 16-byte block.
 *
 * Usage history block:
 *   [0]      terminal type (ticket gate, ticket machine, shop terminal…)
 *   [1]      process type (fare, charge, purchase…)
 *   [4-5]    date: 7 bits year (2000 +), 4 bits month, 5 bits day
 *   [6-7]    entry station (line code, station code); shops: the time
 *   [8-9]    exit station (line code, station code)
 *   [10-11]  balance after this use, little-endian yen
 *   [13-14]  sequence number
 *   [15]     bits 7-6: entry station's area, bits 5-4: exit station's area
 */

export type EntryKind = 'train' | 'charge' | 'shop' | 'bus' | 'other'

export interface Station {
  company: string
  line: string
  name: string
}

/** One use of the card, newest first. */
export interface HistoryEntry {
  /** Terminal type (block byte 0). */
  terminal: number
  /** Process type (block byte 1). */
  process: number
  kind: EntryKind
  year: number
  month: number
  day: number
  /** Shop and vending machine purchases record the time too. */
  time: { hour: number; minute: number } | null
  /** Station codes as `area-line-station` in hex (`0-25-0A`), or null where the record has none. */
  entryCode: string | null
  exitCode: string | null
  balance: number
  sequence: number
}

export interface CommuterPass {
  type: number
  start: { year: number; month: number; day: number }
  end: { year: number; month: number; day: number }
  fromCode: string
  toCode: string
  /** The codes to try if the first pair isn't a known station (older layouts). */
  fromCodeAlt: string
  toCodeAlt: string
}

/** What a read returns: the card's ID and its records' raw blocks. */
export interface CardDump {
  /** FeliCa IDm, as hex. */
  idm: string
  history: Uint8Array[]
  passes: Uint8Array[]
}

const hex2 = (value: number) => value.toString(16).toUpperCase().padStart(2, '0')

export const toHex = (bytes: ArrayLike<number>) => Array.from(bytes, hex2).join('')

export const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16))

const stationCode = (area: number, line: number, station: number) => `${area}-${hex2(line)}-${hex2(station)}`

/** 7 bits year, 4 bits month, 5 bits day. */
const decodeDate = (hi: number, lo: number) => {
  const packed = (hi << 8) | lo
  return { year: 2000 + (packed >> 9), month: (packed >> 5) & 0x0f, day: packed & 0x1f }
}

const validDate = ({ month, day }: { month: number; day: number }) => month >= 1 && month <= 12 && day >= 1 && day <= 31

// Terminal types whose records carry no station: bus terminals, shop terminals
// and vending machines (their bytes 6-9 hold other things).
const NO_STATIONS = new Set([0x02, 0x05, 0xc7, 0xc8])
// Terminals that only record where they are (ticket and charge machines, fare
// adjustment machines): one station, no exit.
const ENTRY_ONLY = new Set([0x03, 0x07, 0x08, 0x09, 0x12, 0x13, 0x14, 0x15, 0x1f])
const SHOP_TERMINALS = new Set([0xc7, 0xc8])

const BUS_PROCESSES = new Set([0x0d, 0x0f, 0x1f, 0x23])
const CHARGE_PROCESSES = new Set([0x02, 0x14, 0x15, 0x1f, 0x48, 0x49])
const SHOP_PROCESSES = new Set([0x46, 0x4a, 0x4b, 0xc6, 0xcb])
const TRAIN_PROCESSES = new Set([0x01, 0x03, 0x04, 0x05, 0x06, 0x13, 0x84, 0x85])

const kindOf = (terminal: number, process: number): EntryKind => {
  if (CHARGE_PROCESSES.has(process)) return 'charge'
  if (BUS_PROCESSES.has(process) || terminal === 0x05) return 'bus'
  if (SHOP_PROCESSES.has(process) || SHOP_TERMINALS.has(terminal)) return 'shop'
  if (TRAIN_PROCESSES.has(process)) return 'train'
  return 'other'
}

/**
 * The 16 data bytes of a Read Without Encryption response, or null if the
 * card refused the read (status flag non-zero) or the response is short.
 * Response: length, code 0x07, IDm (8 bytes), status flag 1 and 2, block
 * count, then the blocks.
 */
export const blockFromResponse = (response: ArrayLike<number>): Uint8Array | null => {
  const bytes = Uint8Array.from(response)
  if (bytes.length < 29 || bytes[1] !== 0x07 || bytes[10] !== 0x00) return null
  return bytes.slice(13, 29)
}

/** A usage-history block, or null for an empty one. */
export const parseHistoryBlock = (block: Uint8Array): HistoryEntry | null => {
  if (block.length < 16 || block.every((byte) => byte === 0)) return null
  const terminal = block[0]
  const process = block[1]
  const date = decodeDate(block[4], block[5])
  if (!validDate(date)) return null

  const entryArea = block[15] >> 6
  const exitArea = (block[15] >> 4) & 0x03
  const stations = !NO_STATIONS.has(terminal)
  const kind = kindOf(terminal, process)

  // Purchases: 5 bits hour, 6 bits minute, 5 bits half-seconds.
  let time: HistoryEntry['time'] = null
  if (SHOP_TERMINALS.has(terminal)) {
    const hour = block[6] >> 3
    const minute = ((block[6] & 0x07) << 3) | (block[7] >> 5)
    if (hour < 24 && minute < 60) time = { hour, minute }
  }

  return {
    terminal,
    process,
    kind,
    ...date,
    time,
    entryCode: stations ? stationCode(entryArea, block[6], block[7]) : null,
    exitCode: stations && !ENTRY_ONLY.has(terminal) ? stationCode(exitArea, block[8], block[9]) : null,
    balance: block[10] | (block[11] << 8),
    sequence: (block[13] << 8) | block[14],
  }
}

/**
 * A commuter-pass block, or null for an empty slot. Byte 0 is the pass type
 * (0 = none), bytes 2-3 and 4-5 the first and last day it is valid, and the
 * two stations are at bytes 10-13 (some cards: 6-9); byte 15's top bits give
 * their area, as in the history.
 */
export const parsePassBlock = (block: Uint8Array): CommuterPass | null => {
  if (block.length < 16 || block[0] === 0) return null
  const start = decodeDate(block[2], block[3])
  const end = decodeDate(block[4], block[5])
  if (!validDate(start) || !validDate(end)) return null
  const area = block[15] >> 6
  return {
    type: block[0],
    start,
    end,
    fromCode: stationCode(area, block[10], block[11]),
    toCode: stationCode(area, block[12], block[13]),
    fromCodeAlt: stationCode(area, block[6], block[7]),
    toCodeAlt: stationCode(area, block[8], block[9]),
  }
}

/**
 * What each use added to or took from the balance: the difference from the
 * use before it. The oldest record has nothing before it, so its amount is
 * unknown (null).
 */
export const amountsOf = (entries: HistoryEntry[]) =>
  entries.map((entry, index) => (index + 1 < entries.length ? entry.balance - entries[index + 1].balance : null))

// ---------------------------------------------------------------------------
// Stations

/** Station names by code (`0-25-0A`). */
export type StationTable = Map<string, Station>

/**
 * The lookup table from the generated station list (stations.ts): per line,
 * area, line code, company index and line name, then code and name pairs.
 */
export const buildStations = (
  companies: string[],
  lines: [number, number, number, string, ...(number | string)[]][],
): StationTable => {
  const table: StationTable = new Map()
  for (const [area, line, company, lineName, ...stations] of lines) {
    for (let i = 0; i + 1 < stations.length; i += 2) {
      table.set(stationCode(area, line, stations[i] as number), {
        company: companies[company],
        line: lineName,
        name: stations[i + 1] as string,
      })
    }
  }
  return table
}

/** The station for a code, trying the exit area first and then the entry area (older cards set only one). */
export const lookupStation = (table: StationTable | null, code: string | null, fallbackArea?: number) => {
  if (!table || !code) return undefined
  const found = table.get(code)
  if (found || fallbackArea === undefined) return found
  return table.get(`${fallbackArea}${code.slice(code.indexOf('-'))}`)
}

/** The entry station's area of a history entry, for exit-station lookups that miss. */
export const entryAreaOf = (entry: HistoryEntry) => (entry.entryCode ? Number(entry.entryCode.split('-')[0]) : undefined)

// ---------------------------------------------------------------------------
// Example card

/**
 * A made-up card for trying the page without a reader: a few trips on the
 * Yamanote line, a charge, a bus ride, two purchases and a commuter pass.
 * Encoded the way a real card stores them, so it goes through the same
 * decoding as a real read.
 */
const exampleBlock = (fields: {
  terminal: number
  process: number
  date: [number, number, number]
  b6?: number
  b7?: number
  b8?: number
  b9?: number
  balance: number
  sequence: number
}) => {
  const [year, month, day] = fields.date
  const packed = ((year - 2000) << 9) | (month << 5) | day
  return Uint8Array.from([
    fields.terminal,
    fields.process,
    0,
    0,
    packed >> 8,
    packed & 0xff,
    fields.b6 ?? 0,
    fields.b7 ?? 0,
    fields.b8 ?? 0,
    fields.b9 ?? 0,
    fields.balance & 0xff,
    fields.balance >> 8,
    0,
    fields.sequence >> 8,
    fields.sequence & 0xff,
    0,
  ])
}

const YAMANOTE = 0x25
const SHINAGAWA = 0x01
const SHIBUYA = 0x07
const SHINJUKU = 0x0a
const IKEBUKURO = 0x0f
const GATE = 0x16
const TICKET_MACHINE = 0x08
const FARE = 0x01
const CHARGE = 0x02
const shopTime = (hour: number, minute: number) => ({ b6: (hour << 3) | (minute >> 3), b7: (minute & 0x07) << 5 })

export const exampleCard = (): CardDump => {
  const trip = (date: [number, number, number], from: number, to: number, balance: number, sequence: number) =>
    exampleBlock({ terminal: GATE, process: FARE, date, b6: YAMANOTE, b7: from, b8: YAMANOTE, b9: to, balance, sequence })
  const history = [
    trip([2026, 11, 30], IKEBUKURO, SHINAGAWA, 2250, 0x2c),
    exampleBlock({ terminal: TICKET_MACHINE, process: CHARGE, date: [2026, 11, 29], b6: YAMANOTE, b7: IKEBUKURO, balance: 2460, sequence: 0x2b }),
    exampleBlock({ terminal: 0xc8, process: 0x46, date: [2026, 11, 28], ...shopTime(8, 15), balance: 1460, sequence: 0x2a }),
    trip([2026, 11, 27], SHINJUKU, IKEBUKURO, 1620, 0x29),
    exampleBlock({ terminal: 0x05, process: 0x0d, date: [2026, 11, 25], balance: 1790, sequence: 0x28 }),
    exampleBlock({ terminal: 0xc7, process: 0x46, date: [2026, 11, 23], ...shopTime(12, 34), balance: 2000, sequence: 0x27 }),
    trip([2026, 11, 21], SHIBUYA, SHINJUKU, 2480, 0x26),
    trip([2026, 11, 21], SHINJUKU, SHIBUYA, 2650, 0x25),
    exampleBlock({ terminal: TICKET_MACHINE, process: CHARGE, date: [2026, 11, 20], b6: YAMANOTE, b7: SHINJUKU, balance: 2820, sequence: 0x24 }),
  ]
  const pass = new Uint8Array(16)
  const passStart = (26 << 9) | (10 << 5) | 1 // 2026-10-01
  const passEnd = (27 << 9) | (3 << 5) | 31 // 2027-03-31
  pass.set([0x01, 0x00, passStart >> 8, passStart & 0xff, passEnd >> 8, passEnd & 0xff], 0)
  pass.set([YAMANOTE, SHINJUKU, YAMANOTE, SHIBUYA], 10)
  return { idm: '0123456789ABCDEF', history, passes: [pass] }
}
