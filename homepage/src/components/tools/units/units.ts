/**
 * Units of the unit converter, by category. Each unit converts to and from
 * its category's base unit (the SI unit where there is one): most by a
 * factor, temperatures by an offset as well, and fuel economy per litre or
 * per 100 km by an inverse. Names live in the i18n catalogues under
 * `tools.units.unit.<id>`; symbols are the same in every language.
 *
 * Factors are exact by definition unless noted (the international yard and
 * pound of 1959, US and imperial gallons, the Hong Kong catty and chek of the
 * Weights and Measures Ordinance, the Japanese shaku of 1891 at 10/33 m).
 */

export type CategoryId =
  | 'length'
  | 'area'
  | 'volume'
  | 'mass'
  | 'temperature'
  | 'speed'
  | 'time'
  | 'data'
  | 'dataRate'
  | 'pressure'
  | 'energy'
  | 'power'
  | 'angle'
  | 'fuel'

/** Where a unit is listed: units of a system are grouped together in the menus. */
export type UnitGroup = 'metric' | 'imperial' | 'asian' | 'other'

export interface Unit {
  id: string
  symbol: string
  group: UnitGroup
  /** Base units per one of this unit (linear units). */
  factor?: number
  /** Custom conversion (temperatures, inverse fuel economy). */
  toBase?: (value: number) => number
  fromBase?: (value: number) => number
  /** Other spellings people type in the search box (lower case). */
  aliases?: string[]
}

export interface Category {
  id: CategoryId
  icon: string
  units: Unit[]
}

const linear = (id: string, symbol: string, factor: number, group: UnitGroup, aliases?: string[]): Unit => ({
  id,
  symbol,
  factor,
  group,
  aliases,
})

const HK_CHEK = 0.371475
const JP_SHAKU = 10 / 33
const HK_CATTY = 0.60478982
const US_GALLON = 3.785411784
const UK_GALLON = 4.54609
const MILE = 1609.344
const JP_SHO = 2401 / 1331

export const CATEGORIES: Category[] = [
  {
    id: 'length',
    icon: 'mingcute:ruler-line',
    units: [
      linear('nm', 'nm', 1e-9, 'metric', ['nanometer', 'nanometre']),
      linear('um', 'µm', 1e-6, 'metric', ['um', 'micron', 'micrometer', 'micrometre']),
      linear('mm', 'mm', 1e-3, 'metric', ['millimeter', 'millimetre']),
      linear('cm', 'cm', 1e-2, 'metric', ['centimeter', 'centimetre']),
      linear('m', 'm', 1, 'metric', ['meter', 'metre', 'meters', 'metres']),
      linear('km', 'km', 1e3, 'metric', ['kilometer', 'kilometre', 'kms']),
      linear('in', 'in', 0.0254, 'imperial', ['inch', 'inches', '"', '″']),
      linear('ft', 'ft', 0.3048, 'imperial', ['foot', 'feet', "'", '′']),
      linear('yd', 'yd', 0.9144, 'imperial', ['yard', 'yards']),
      linear('mi', 'mi', MILE, 'imperial', ['mile', 'miles']),
      linear('nmi', 'nmi', 1852, 'other', ['nautical mile', 'nmile']),
      linear('au', 'au', 149_597_870_700, 'other', ['astronomical unit']),
      linear('ly', 'ly', 9_460_730_472_580_800, 'other', ['light year', 'light-year', 'lightyear']),
      linear('hk-chek', '尺', HK_CHEK, 'asian', ['chek', 'hk foot']),
      linear('hk-tsun', '寸', HK_CHEK / 10, 'asian', ['tsun', 'hk inch']),
      linear('cn-chi', '市尺', 1 / 3, 'asian', ['shi chi', 'chi']),
      linear('cn-li', '市里', 500, 'asian', ['shi li', 'li']),
      linear('jp-shaku', '尺', JP_SHAKU, 'asian', ['shaku']),
      linear('jp-sun', '寸', JP_SHAKU / 10, 'asian', ['sun']),
      linear('jp-ken', '間', JP_SHAKU * 6, 'asian', ['ken']),
      linear('jp-ri', '里', JP_SHAKU * 12_960, 'asian', ['ri']),
    ],
  },
  {
    id: 'area',
    icon: 'mingcute:layout-grid-line',
    units: [
      linear('mm2', 'mm²', 1e-6, 'metric', ['mm2', 'sq mm']),
      linear('cm2', 'cm²', 1e-4, 'metric', ['cm2', 'sq cm']),
      linear('m2', 'm²', 1, 'metric', ['m2', 'sq m', 'sqm', 'square meter', 'square metre', '平米']),
      linear('ha', 'ha', 1e4, 'metric', ['hectare', 'hectares']),
      linear('km2', 'km²', 1e6, 'metric', ['km2', 'sq km']),
      linear('in2', 'in²', 0.0254 ** 2, 'imperial', ['in2', 'sq in', 'square inch']),
      linear('ft2', 'ft²', 0.3048 ** 2, 'imperial', ['ft2', 'sq ft', 'sqft', 'square foot', 'square feet', '呎', '平方呎']),
      linear('yd2', 'yd²', 0.9144 ** 2, 'imperial', ['yd2', 'sq yd', 'square yard']),
      linear('acre', 'ac', 4046.8564224, 'imperial', ['acre', 'acres']),
      linear('mi2', 'mi²', MILE ** 2, 'imperial', ['mi2', 'sq mi', 'square mile']),
      linear('tsubo', '坪', 400 / 121, 'asian', ['tsubo', 'ping']),
      // Japanese listings count a mat as at least 1.62 m² (the real estate fair trade code).
      linear('jo', '畳', 1.62, 'asian', ['jo', 'tatami', '疊']),
      linear('mu', '畝', 10_000 / 15, 'asian', ['mu', '亩']),
    ],
  },
  {
    id: 'volume',
    icon: 'mingcute:drop-line',
    units: [
      linear('ml', 'mL', 1e-3, 'metric', ['ml', 'cc', 'cm3', 'cm³', 'milliliter', 'millilitre']),
      linear('l', 'L', 1, 'metric', ['l', 'liter', 'litre', 'liters', 'litres']),
      linear('m3', 'm³', 1e3, 'metric', ['m3', 'cubic meter', 'cubic metre', 'cbm']),
      linear('tsp-metric', 'tsp', 5e-3, 'metric', ['teaspoon', '小さじ', '茶匙']),
      linear('tbsp-metric', 'tbsp', 15e-3, 'metric', ['tablespoon', '大さじ', '湯匙']),
      linear('cup-metric', 'cup', 0.25, 'metric', ['metric cup']),
      linear('tsp-us', 'tsp', US_GALLON / 768, 'imperial', ['us teaspoon']),
      linear('tbsp-us', 'tbsp', US_GALLON / 256, 'imperial', ['us tablespoon']),
      linear('floz-us', 'fl oz', US_GALLON / 128, 'imperial', ['floz', 'fluid ounce', 'us fl oz']),
      linear('cup-us', 'cup', US_GALLON / 16, 'imperial', ['cup', 'cups', 'us cup']),
      linear('pt-us', 'pt', US_GALLON / 8, 'imperial', ['pint', 'us pint']),
      linear('qt-us', 'qt', US_GALLON / 4, 'imperial', ['quart', 'us quart']),
      linear('gal-us', 'gal', US_GALLON, 'imperial', ['gallon', 'gallons', 'us gallon', 'gal']),
      linear('floz-uk', 'fl oz', UK_GALLON / 160, 'imperial', ['uk fl oz', 'imperial fluid ounce']),
      linear('pt-uk', 'pt', UK_GALLON / 8, 'imperial', ['uk pint', 'imperial pint']),
      linear('gal-uk', 'gal', UK_GALLON, 'imperial', ['uk gallon', 'imperial gallon']),
      linear('in3', 'in³', 0.0254 ** 3 * 1e3, 'imperial', ['in3', 'cubic inch', 'cu in']),
      linear('ft3', 'ft³', 0.3048 ** 3 * 1e3, 'imperial', ['ft3', 'cubic foot', 'cubic feet', 'cu ft']),
      linear('cup-jp', 'cup', 0.2, 'asian', ['japanese cup', 'カップ']),
      linear('go', '合', JP_SHO / 10, 'asian', ['go', 'gou']),
      linear('sho', '升', JP_SHO, 'asian', ['sho', 'shou']),
      linear('bbl', 'bbl', 0.158987294928 * 1e3, 'other', ['barrel', 'barrels', 'oil barrel']),
    ],
  },
  {
    id: 'mass',
    icon: 'mingcute:scale-line',
    units: [
      linear('mg', 'mg', 1e-6, 'metric', ['milligram', 'milligramme']),
      linear('g', 'g', 1e-3, 'metric', ['gram', 'gramme', 'grams']),
      linear('kg', 'kg', 1, 'metric', ['kilo', 'kilos', 'kilogram', 'kilogramme', 'kgs']),
      linear('t', 't', 1e3, 'metric', ['tonne', 'tonnes', 'metric ton']),
      linear('ct', 'ct', 2e-4, 'metric', ['carat', 'carats']),
      linear('oz', 'oz', 0.45359237 / 16, 'imperial', ['ounce', 'ounces']),
      linear('lb', 'lb', 0.45359237, 'imperial', ['lbs', 'pound', 'pounds']),
      linear('st', 'st', 0.45359237 * 14, 'imperial', ['stone', 'stones']),
      linear('ton-us', 'ton', 0.45359237 * 2000, 'imperial', ['short ton', 'us ton']),
      linear('ton-uk', 'ton', 0.45359237 * 2240, 'imperial', ['long ton', 'uk ton', 'imperial ton']),
      linear('ozt', 'oz t', 0.0311034768, 'other', ['troy ounce', 'troy oz', 'ozt']),
      linear('hk-catty', '斤', HK_CATTY, 'asian', ['catty', 'catties', 'gan']),
      linear('hk-tael', '兩', HK_CATTY / 16, 'asian', ['tael', 'taels', 'leung']),
      linear('hk-mace', '錢', HK_CATTY / 160, 'asian', ['mace', 'chin']),
      linear('cn-jin', '市斤', 0.5, 'asian', ['jin', 'shi jin', '市斤']),
      linear('cn-liang', '市兩', 0.05, 'asian', ['liang', 'shi liang', '市两']),
      linear('jp-kin', '斤', 0.6, 'asian', ['kin', 'taiwan catty', '台斤']),
      linear('jp-kan', '貫', 3.75, 'asian', ['kan', 'kanme']),
      linear('jp-monme', '匁', 3.75e-3, 'asian', ['monme', 'momme']),
    ],
  },
  {
    id: 'temperature',
    icon: 'mingcute:thermometer-line',
    units: [
      { id: 'c', symbol: '°C', group: 'metric', toBase: (v) => v, fromBase: (v) => v, aliases: ['c', 'celsius', 'centigrade', 'degc', '℃'] },
      {
        id: 'f',
        symbol: '°F',
        group: 'imperial',
        toBase: (v) => ((v - 32) * 5) / 9,
        fromBase: (v) => (v * 9) / 5 + 32,
        aliases: ['f', 'fahrenheit', 'degf', '℉'],
      },
      { id: 'k', symbol: 'K', group: 'metric', toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15, aliases: ['k', 'kelvin'] },
      {
        id: 'r',
        symbol: '°R',
        group: 'other',
        toBase: (v) => ((v - 491.67) * 5) / 9,
        fromBase: (v) => ((v + 273.15) * 9) / 5,
        aliases: ['rankine'],
      },
    ],
  },
  {
    id: 'speed',
    icon: 'mingcute:dashboard-3-line',
    units: [
      linear('mps', 'm/s', 1, 'metric', ['meters per second', 'metres per second']),
      linear('kmh', 'km/h', 1 / 3.6, 'metric', ['kph', 'kmh', 'kmph', 'km/hr']),
      linear('mph', 'mph', MILE / 3600, 'imperial', ['mi/h', 'miles per hour']),
      linear('fps', 'ft/s', 0.3048, 'imperial', ['fps', 'feet per second']),
      linear('kn', 'kn', 1852 / 3600, 'other', ['knot', 'knots', 'kt', 'kts']),
      // Speed of sound in the standard atmosphere at sea level (15 °C).
      linear('mach', 'Ma', 340.294, 'other', ['mach']),
    ],
  },
  {
    id: 'time',
    icon: 'mingcute:time-line',
    units: [
      linear('ns', 'ns', 1e-9, 'metric', ['nanosecond', 'nanoseconds']),
      linear('us', 'µs', 1e-6, 'metric', ['us', 'microsecond', 'microseconds']),
      linear('ms', 'ms', 1e-3, 'metric', ['millisecond', 'milliseconds']),
      linear('s', 's', 1, 'metric', ['sec', 'secs', 'second', 'seconds']),
      linear('min', 'min', 60, 'metric', ['mins', 'minute', 'minutes']),
      linear('h', 'h', 3600, 'metric', ['hr', 'hrs', 'hour', 'hours']),
      linear('d', 'd', 86_400, 'metric', ['day', 'days']),
      linear('wk', 'wk', 604_800, 'other', ['week', 'weeks']),
      // A Gregorian month and year on average (the year is 365.2425 days).
      linear('mo', 'mo', 2_629_746, 'other', ['month', 'months']),
      linear('yr', 'yr', 31_556_952, 'other', ['year', 'years', 'y']),
    ],
  },
  {
    id: 'data',
    icon: 'mingcute:storage-line',
    units: [
      linear('bit', 'bit', 1 / 8, 'metric', ['bits']),
      linear('byte', 'B', 1, 'metric', ['byte', 'bytes']),
      linear('kb', 'kB', 1e3, 'metric', ['kilobyte', 'kilobytes', 'kb']),
      linear('mb', 'MB', 1e6, 'metric', ['megabyte', 'megabytes', 'mb']),
      linear('gb', 'GB', 1e9, 'metric', ['gigabyte', 'gigabytes', 'gb', 'gig', 'gigs']),
      linear('tb', 'TB', 1e12, 'metric', ['terabyte', 'terabytes', 'tb']),
      linear('pb', 'PB', 1e15, 'metric', ['petabyte', 'petabytes', 'pb']),
      linear('kbit', 'kbit', 1e3 / 8, 'metric', ['kilobit', 'kilobits', 'kbit']),
      linear('mbit', 'Mbit', 1e6 / 8, 'metric', ['megabit', 'megabits', 'mbit']),
      linear('gbit', 'Gbit', 1e9 / 8, 'metric', ['gigabit', 'gigabits', 'gbit']),
      linear('kib', 'KiB', 1024, 'other', ['kibibyte', 'kib']),
      linear('mib', 'MiB', 1024 ** 2, 'other', ['mebibyte', 'mib']),
      linear('gib', 'GiB', 1024 ** 3, 'other', ['gibibyte', 'gib']),
      linear('tib', 'TiB', 1024 ** 4, 'other', ['tebibyte', 'tib']),
    ],
  },
  {
    id: 'dataRate',
    icon: 'mingcute:wifi-line',
    units: [
      linear('bit-s', 'bit/s', 1 / 8, 'metric', ['bps', 'bits per second']),
      linear('kbit-s', 'kbit/s', 1e3 / 8, 'metric', ['kbps', 'kbit/s']),
      linear('mbit-s', 'Mbit/s', 1e6 / 8, 'metric', ['mbps', 'mbit/s']),
      linear('gbit-s', 'Gbit/s', 1e9 / 8, 'metric', ['gbps', 'gbit/s']),
      linear('byte-s', 'B/s', 1, 'metric', ['bytes per second']),
      linear('kb-s', 'kB/s', 1e3, 'metric', ['kbytes/s']),
      linear('mb-s', 'MB/s', 1e6, 'metric', ['mbytes/s']),
      linear('gb-s', 'GB/s', 1e9, 'metric', ['gbytes/s']),
      linear('mib-s', 'MiB/s', 1024 ** 2, 'other', ['mib/s']),
    ],
  },
  {
    id: 'pressure',
    icon: 'mingcute:dashboard-line',
    units: [
      linear('pa', 'Pa', 1, 'metric', ['pascal', 'pascals']),
      linear('hpa', 'hPa', 100, 'metric', ['hectopascal', 'mbar', 'millibar']),
      linear('kpa', 'kPa', 1e3, 'metric', ['kilopascal']),
      linear('mpa', 'MPa', 1e6, 'metric', ['megapascal']),
      linear('bar', 'bar', 1e5, 'metric', ['bars']),
      linear('kgfcm2', 'kgf/cm²', 98_066.5, 'metric', ['kgf/cm2', 'kg/cm2', 'kg/cm²']),
      linear('psi', 'psi', 6894.757293168361, 'imperial', ['lb/in2', 'pounds per square inch']),
      linear('inhg', 'inHg', 3386.389, 'imperial', ['inches of mercury']),
      linear('atm', 'atm', 101_325, 'other', ['atmosphere', 'atmospheres']),
      linear('mmhg', 'mmHg', 133.322387415, 'other', ['torr', 'millimeters of mercury']),
    ],
  },
  {
    id: 'energy',
    icon: 'mingcute:fire-line',
    units: [
      linear('j', 'J', 1, 'metric', ['joule', 'joules']),
      linear('kj', 'kJ', 1e3, 'metric', ['kilojoule', 'kilojoules']),
      linear('mj', 'MJ', 1e6, 'metric', ['megajoule', 'megajoules']),
      linear('cal', 'cal', 4.184, 'metric', ['calorie', 'calories']),
      linear('kcal', 'kcal', 4184, 'metric', ['kilocalorie', 'kilocalories', 'food calorie', '大卡']),
      linear('wh', 'Wh', 3600, 'metric', ['watt hour', 'watt-hour']),
      linear('kwh', 'kWh', 3.6e6, 'metric', ['kilowatt hour', 'kilowatt-hour', '度']),
      linear('btu', 'BTU', 1055.05585262, 'imperial', ['btus', 'british thermal unit']),
      linear('ftlbf', 'ft·lbf', 1.3558179483314004, 'imperial', ['ft-lb', 'ft lbf', 'foot-pound', 'foot pound']),
      linear('ev', 'eV', 1.602176634e-19, 'other', ['electronvolt', 'electron volt']),
    ],
  },
  {
    id: 'power',
    icon: 'mingcute:flash-line',
    units: [
      linear('w', 'W', 1, 'metric', ['watt', 'watts']),
      linear('kw', 'kW', 1e3, 'metric', ['kilowatt', 'kilowatts']),
      linear('mw', 'MW', 1e6, 'metric', ['megawatt', 'megawatts']),
      linear('ps', 'PS', 735.49875, 'metric', ['metric horsepower', 'cv', '馬力']),
      linear('kcalh', 'kcal/h', 4184 / 3600, 'metric', ['kcal/hr']),
      linear('hp', 'hp', 745.69987158227022, 'imperial', ['horsepower', 'bhp']),
      linear('btuh', 'BTU/h', 1055.05585262 / 3600, 'imperial', ['btu/hr', 'btuh']),
    ],
  },
  {
    id: 'angle',
    icon: 'mingcute:compass-line',
    units: [
      linear('deg', '°', 1, 'metric', ['deg', 'degree', 'degrees']),
      linear('rad', 'rad', 180 / Math.PI, 'metric', ['radian', 'radians']),
      linear('grad', 'gon', 0.9, 'metric', ['grad', 'gradian', 'gradians']),
      linear('arcmin', '′', 1 / 60, 'other', ['arcmin', 'arcminute', 'minute of arc']),
      linear('arcsec', '″', 1 / 3600, 'other', ['arcsec', 'arcsecond', 'second of arc']),
      linear('turn', 'tr', 360, 'other', ['turn', 'turns', 'revolution', 'rev']),
    ],
  },
  {
    // Base: kilometres per litre. Litres per 100 km is its inverse.
    id: 'fuel',
    icon: 'mingcute:gas-station-line',
    units: [
      { id: 'kml', symbol: 'km/L', group: 'metric', factor: 1, aliases: ['kmpl', 'km/l'] },
      { id: 'l100', symbol: 'L/100 km', group: 'metric', toBase: (v) => 100 / v, fromBase: (v) => 100 / v, aliases: ['l/100km', 'l/100 km', 'lp100k'] },
      { id: 'mpg-us', symbol: 'mpg (US)', group: 'imperial', factor: MILE / 1000 / US_GALLON, aliases: ['mpg', 'us mpg'] },
      { id: 'mpg-uk', symbol: 'mpg (UK)', group: 'imperial', factor: MILE / 1000 / UK_GALLON, aliases: ['uk mpg', 'imperial mpg'] },
    ],
  },
]

export const getCategory = (id: string) => CATEGORIES.find((category) => category.id === id)

export const getUnit = (category: Category, id: string) => category.units.find((unit) => unit.id === id)

/** Every unit with its category, for search. */
export const ALL_UNITS = CATEGORIES.flatMap((category) => category.units.map((unit) => ({ category, unit })))

export const GROUP_ORDER: UnitGroup[] = ['metric', 'imperial', 'asian', 'other']

export const toBase = (unit: Unit, value: number) => (unit.toBase ? unit.toBase(value) : value * (unit.factor ?? 1))

export const fromBase = (unit: Unit, value: number) => (unit.fromBase ? unit.fromBase(value) : value / (unit.factor ?? 1))

/**
 * `value` in `from` expressed in `to`. Factors are divided in one step (not
 * through the base unit) so that, for example, 12 in is exactly 1 ft.
 */
export const convert = (value: number, from: Unit, to: Unit) => {
  if (from === to) return value
  if (!from.toBase && !to.fromBase) return (value * (from.factor ?? 1)) / (to.factor ?? 1)
  return fromBase(to, toBase(from, value))
}

/** Starting pair of units per category (the converter remembers the visitor's own). */
export const DEFAULT_PAIRS: Record<CategoryId, [string, string]> = {
  length: ['m', 'ft'],
  area: ['m2', 'ft2'],
  volume: ['l', 'gal-us'],
  mass: ['kg', 'lb'],
  temperature: ['c', 'f'],
  speed: ['kmh', 'mph'],
  time: ['h', 'min'],
  data: ['gb', 'gib'],
  dataRate: ['mbit-s', 'mb-s'],
  pressure: ['bar', 'psi'],
  energy: ['kcal', 'kj'],
  power: ['kw', 'hp'],
  angle: ['deg', 'rad'],
  fuel: ['l100', 'mpg-us'],
}

/** Pairs that suit a language better than the defaults: Hong Kong flats in square feet and catties at the market, Japanese flats in tsubo. */
export const LOCALE_PAIRS: Record<string, Partial<Record<CategoryId, [string, string]>>> = {
  'zh-HK': { area: ['ft2', 'm2'], mass: ['kg', 'hk-catty'] },
  'ja-JP': { area: ['m2', 'tsubo'], fuel: ['kml', 'l100'] },
}

// ---------------------------------------------------------------------------
// Typed values: numbers and simple sums

/**
 * Evaluates what was typed in a value box: a number (with thousands
 * separators, full-width digits or an exponent) or a sum of them with
 * + − × ÷ ^ and brackets. Returns null for anything else.
 */
export const evaluate = (input: string): number | null => {
  const text = input
    .normalize('NFKC')
    .replace(/[,\s_]/g, '')
    .replace(/[×xX]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/\*\*/g, '^')
  if (!text) return null
  let position = 0
  const peek = () => text[position]

  const number = (): number | null => {
    const match = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(text.slice(position))
    if (!match) return null
    position += match[0].length
    return Number(match[0])
  }
  const primary = (): number | null => {
    if (peek() === '(') {
      position++
      const value = sum()
      if (value === null || peek() !== ')') return null
      position++
      return value
    }
    return number()
  }
  const unary = (): number | null => {
    if (peek() === '-' || peek() === '+') {
      const sign = text[position++] === '-' ? -1 : 1
      const value = unary()
      return value === null ? null : sign * value
    }
    return power()
  }
  const power = (): number | null => {
    const base = primary()
    if (base === null) return null
    if (peek() === '^') {
      position++
      const exponent = unary()
      return exponent === null ? null : base ** exponent
    }
    return base
  }
  const product = (): number | null => {
    let value = unary()
    while (value !== null && (peek() === '*' || peek() === '/')) {
      const operator = text[position++]
      const right = unary()
      if (right === null) return null
      value = operator === '*' ? value * right : value / right
    }
    return value
  }
  const sum = (): number | null => {
    let value = product()
    while (value !== null && (peek() === '+' || peek() === '-')) {
      const operator = text[position++]
      const right = product()
      if (right === null) return null
      value = operator === '+' ? value + right : value - right
    }
    return value
  }

  const result = sum()
  return result !== null && position === text.length && !Number.isNaN(result) ? result : null
}

// ---------------------------------------------------------------------------
// Showing values

/**
 * A value to `digits` significant digits, with thousands separators. Whole
 * numbers keep all their digits (1 GiB is 1,073,741,824 B, not
 * 1,073,741,800); very large and very small values use an exponent.
 */
export const formatValue = (value: number, digits: number, locale: string, grouping = true): string => {
  if (!Number.isFinite(value)) return '–'
  if (value === 0) return '0'
  const magnitude = Math.floor(Math.log10(Math.abs(value)))
  if (magnitude >= 18 || magnitude < -9) {
    const [mantissa, exponent] = value.toExponential(digits - 1).split('e')
    return `${mantissa.replace(/\.?0+$/, '')}e${Number(exponent)}`
  }
  const fractionDigits = Math.min(20, Math.max(0, digits - magnitude - 1))
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: fractionDigits, useGrouping: grouping }).format(value)
  // Rounding can leave "-0".
  return text === '-0' ? '0' : text
}

/** Feet and inches, pounds and ounces, stone and pounds: a whole number of the big unit and the rest in the small one. */
export const COMPOUNDS: Partial<Record<CategoryId, { key: string; big: string; small: string }[]>> = {
  length: [{ key: 'ftIn', big: 'ft', small: 'in' }],
  mass: [
    { key: 'stLb', big: 'st', small: 'lb' },
    { key: 'lbOz', big: 'lb', small: 'oz' },
  ],
}

export const splitCompound = (base: number, big: Unit, small: Unit, digits: number) => {
  const sign = base < 0 ? -1 : 1
  const total = fromBase(small, Math.abs(base))
  const perBig = (big.factor ?? 1) / (small.factor ?? 1)
  let whole = Math.floor(total / perBig + 1e-9)
  let rest = Math.max(0, total - whole * perBig)
  // 5 ft 12 in reads as 6 ft 0 in once the rest is rounded.
  const rounded = Number(rest.toFixed(Math.max(0, digits - 2)))
  if (rounded >= perBig) {
    whole += 1
    rest = 0
  }
  return { sign, whole, rest }
}

// ---------------------------------------------------------------------------
// Search: "坪", "mph", "5 ft to cm"

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')

export interface UnitMatch {
  category: Category
  unit: Unit
  score: number
}

/** The local units a language means by an ambiguous character: 斤 is a Hong Kong catty in Hong Kong and a kin in Japan. */
export const LOCAL_UNIT_PREFIX: Record<string, string> = { 'zh-HK': 'hk-', 'ja-JP': 'jp-' }

/**
 * Units whose symbol, name or alias match the text, best first. `names`
 * gives a unit's names in the page's language; `prefer` is the id prefix of
 * the units that win a tie (see LOCAL_UNIT_PREFIX).
 */
export const searchUnits = (query: string, names: (unit: Unit) => string[], prefer = '', limit = 8): UnitMatch[] => {
  const q = normalize(query)
  if (!q) return []
  const matches: UnitMatch[] = []
  for (const { category, unit } of ALL_UNITS) {
    let score = 0
    if (unit.symbol === query.trim()) score = 100
    const keys = [unit.symbol, unit.id, ...(unit.aliases ?? []), ...names(unit)].map(normalize)
    for (const key of keys) {
      if (!key) continue
      if (key === q) score = Math.max(score, 90)
      else if (key.startsWith(q)) score = Math.max(score, 60 - Math.min(20, key.length - q.length))
      else if (q.length >= 2 && key.includes(q)) score = Math.max(score, 30)
    }
    if (score && prefer && unit.id.startsWith(prefer)) score += 1
    if (score) matches.push({ category, unit, score })
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, limit)
}

/**
 * Reads "5 ft to cm", "5ft in cm", "100 km/h", "3.5 坪 m2": a value and a
 * unit, optionally followed by the unit to convert to (of the same kind).
 */
export const parseQuery = (query: string, names: (unit: Unit) => string[], prefer = '') => {
  const text = query.normalize('NFKC').trim()
  const match = /^([-+]?[\d.,()+\-*/^×÷\s]*\d[\d.,)]*(?:e[+-]?\d+)?)\s*(.+)$/i.exec(text)
  if (!match) return null
  const value = evaluate(match[1])
  if (value === null) return null
  const rest = match[2].trim()
  // Try every split of the rest into "<unit> [to|in|=|→] <unit>", longest source unit first.
  const separators = /^(.+?)\s*(?:\s(?:to|in|into|as)\s|→|->|=|>|轉|换|換|に|を)\s*(.+)$/i
  const best = (part: string, category?: Category) =>
    searchUnits(part, names, prefer, 30).find(
      (found) => found.score >= 90 && (!category || found.category === category),
    )
  const split = separators.exec(rest)
  if (split) {
    const from = best(split[1])
    if (from) {
      const to = best(split[2], from.category)
      if (to) return { value, category: from.category, from: from.unit, to: to.unit }
    }
  }
  const from = best(rest)
  if (from) return { value, category: from.category, from: from.unit, to: null }
  // "5 ft cm": no separator.
  const words = rest.split(' ')
  for (let i = words.length - 1; i > 0; i--) {
    const source = best(words.slice(0, i).join(' '))
    const target = source && best(words.slice(i).join(' '), source.category)
    if (source && target) return { value, category: source.category, from: source.unit, to: target.unit }
  }
  return null
}
