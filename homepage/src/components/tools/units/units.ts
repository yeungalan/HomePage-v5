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
 *
 * The extras at the end convert between kinds of quantity that need one more
 * number, their condition: charge to energy at a voltage (mAh to Wh), current
 * to power at a voltage (A to W), volume to weight at a density (cups to
 * grams) and pixels to length at a resolution (px to cm). Their `scaled` units
 * are multiplied by the condition on the way to the base unit.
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
  | 'battery'
  | 'current'
  | 'cooking'
  | 'pixels'

/** Where a unit is listed: units of a system (or, in the extras, of a kind) are grouped together in the menus. */
export type UnitGroup =
  | 'metric'
  | 'imperial'
  | 'asian'
  | 'other'
  | 'charge'
  | 'energy'
  | 'power'
  | 'current'
  | 'volume'
  | 'weight'
  | 'screen'
  | 'print'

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
  /** Its factor is multiplied by the category's condition (volts, grams per millilitre, dots per inch). */
  scaled?: boolean
}

/** The one more number an extra category needs, with typical values to pick from. */
export interface Condition {
  id: 'voltage' | 'density' | 'resolution'
  symbol: string
  default: number
  /** Names live in the i18n catalogues under `tools.units.presets.<id>`. */
  presets: { id: string; value: number }[]
}

export interface Category {
  id: CategoryId
  icon: string
  units: Unit[]
  condition?: Condition
}

const linear = (id: string, symbol: string, factor: number, group: UnitGroup, aliases?: string[]): Unit => ({
  id,
  symbol,
  factor,
  group,
  aliases,
})

const scaled = (id: string, symbol: string, factor: number, group: UnitGroup, aliases?: string[]): Unit => ({
  ...linear(id, symbol, factor, group, aliases),
  scaled: true,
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
  // Extras: conversions that need one more number.
  {
    // Base: watt-hours. Charge times voltage is energy.
    id: 'battery',
    icon: 'mingcute:battery-charging-line',
    condition: {
      id: 'voltage',
      symbol: 'V',
      default: 3.7,
      presets: [
        { id: 'nimh', value: 1.2 },
        { id: 'lifepo4', value: 3.2 },
        { id: 'liion', value: 3.7 },
        { id: 'liionHv', value: 3.85 },
        { id: 'usb', value: 5 },
        { id: 'twoCell', value: 7.4 },
        { id: 'car', value: 12 },
      ],
    },
    units: [
      scaled('mah', 'mAh', 1e-3, 'charge', ['milliamp hour', 'milliampere hour', 'milliampere-hour', '毫安時', '毫安']),
      scaled('ah', 'Ah', 1, 'charge', ['amp hour', 'ampere hour', 'ampere-hour', '安時']),
      linear('mwh', 'mWh', 1e-3, 'energy', ['milliwatt hour', 'milliwatt-hour']),
      linear('wh', 'Wh', 1, 'energy', ['watt hour', 'watt-hour']),
      linear('kwh', 'kWh', 1e3, 'energy', ['kilowatt hour', 'kilowatt-hour', '度']),
      linear('j', 'J', 1 / 3600, 'energy', ['joule', 'joules']),
    ],
  },
  {
    // Base: watts. Current times voltage is power (for alternating current,
    // with a power factor of 1).
    id: 'current',
    icon: 'mingcute:plugin-line',
    condition: {
      id: 'voltage',
      symbol: 'V',
      default: 230,
      presets: [
        { id: 'jp', value: 100 },
        { id: 'tw', value: 110 },
        { id: 'us', value: 120 },
        { id: 'hk', value: 220 },
        { id: 'eu', value: 230 },
        { id: 'usb', value: 5 },
        { id: 'car', value: 12 },
      ],
    },
    units: [
      linear('w', 'W', 1, 'power', ['watt', 'watts']),
      linear('kw', 'kW', 1e3, 'power', ['kilowatt', 'kilowatts']),
      scaled('a', 'A', 1, 'current', ['amp', 'amps', 'ampere', 'amperes', '安培']),
      scaled('ma', 'mA', 1e-3, 'current', ['milliamp', 'milliamps', 'milliampere', '毫安']),
    ],
  },
  {
    // Base: grams. Volume times density is weight. Densities are typical
    // values, mostly from the gram weights in Japanese and American cooking
    // tables (a cup of flour spooned in, 1 gō of rice at 150 g).
    id: 'cooking',
    icon: 'mingcute:bowl-line',
    condition: {
      id: 'density',
      symbol: 'g/mL',
      default: 0.53,
      presets: [
        { id: 'water', value: 1 },
        { id: 'milk', value: 1.03 },
        { id: 'oil', value: 0.92 },
        { id: 'butter', value: 0.96 },
        { id: 'honey', value: 1.42 },
        { id: 'soy', value: 1.2 },
        { id: 'flour', value: 0.53 },
        { id: 'sugar', value: 0.85 },
        { id: 'brownSugar', value: 0.9 },
        { id: 'icingSugar', value: 0.5 },
        { id: 'rice', value: 0.83 },
        { id: 'salt', value: 1.2 },
      ],
    },
    units: [
      scaled('ml', 'mL', 1, 'volume', ['ml', 'cc', 'milliliter', 'millilitre']),
      scaled('l', 'L', 1e3, 'volume', ['l', 'liter', 'litre']),
      scaled('tsp-metric', 'tsp', 5, 'volume', ['teaspoon', '小さじ', '茶匙']),
      scaled('tbsp-metric', 'tbsp', 15, 'volume', ['tablespoon', '大さじ', '湯匙']),
      scaled('cup-metric', 'cup', 250, 'volume', ['metric cup']),
      scaled('tsp-us', 'tsp', (US_GALLON / 768) * 1e3, 'volume', ['us teaspoon']),
      scaled('tbsp-us', 'tbsp', (US_GALLON / 256) * 1e3, 'volume', ['us tablespoon']),
      scaled('floz-us', 'fl oz', (US_GALLON / 128) * 1e3, 'volume', ['floz', 'fluid ounce']),
      scaled('cup-us', 'cup', (US_GALLON / 16) * 1e3, 'volume', ['cup', 'cups', 'us cup']),
      scaled('cup-jp', 'cup', 200, 'volume', ['japanese cup', 'カップ']),
      scaled('go', '合', (JP_SHO / 10) * 1e3, 'volume', ['go', 'gou']),
      linear('g', 'g', 1, 'weight', ['gram', 'grams']),
      linear('kg', 'kg', 1e3, 'weight', ['kilo', 'kilogram']),
      linear('oz', 'oz', 28.349523125, 'weight', ['ounce', 'ounces']),
      linear('lb', 'lb', 453.59237, 'weight', ['lbs', 'pound', 'pounds']),
      linear('hk-tael', '兩', (HK_CATTY / 16) * 1e3, 'weight', ['tael', 'taels', 'leung']),
      linear('hk-catty', '斤', HK_CATTY * 1e3, 'weight', ['catty', 'catties', 'gan']),
    ],
  },
  {
    // Base: pixels. Length times resolution is pixels.
    id: 'pixels',
    icon: 'mingcute:print-line',
    condition: {
      id: 'resolution',
      symbol: 'dpi',
      default: 300,
      presets: [
        { id: 'screen72', value: 72 },
        { id: 'css96', value: 96 },
        { id: 'print150', value: 150 },
        { id: 'print300', value: 300 },
      ],
    },
    units: [
      linear('px', 'px', 1, 'screen', ['pixel', 'pixels', '像素', 'ピクセル']),
      scaled('pt', 'pt', 1 / 72, 'print', ['point', 'points', 'pt (type)']),
      scaled('mm', 'mm', 1 / 25.4, 'print', ['millimeter', 'millimetre']),
      scaled('cm', 'cm', 1 / 2.54, 'print', ['centimeter', 'centimetre']),
      scaled('in', 'in', 1, 'print', ['inch', 'inches', '"']),
    ],
  },
]

export const getCategory = (id: string) => CATEGORIES.find((category) => category.id === id)

export const getUnit = (category: Category, id: string) => category.units.find((unit) => unit.id === id)

/** Every unit with its category, for search. */
export const ALL_UNITS = CATEGORIES.flatMap((category) => category.units.map((unit) => ({ category, unit })))

export const GROUP_ORDER: UnitGroup[] = [
  'metric',
  'imperial',
  'asian',
  'other',
  'charge',
  'energy',
  'power',
  'current',
  'volume',
  'weight',
  'screen',
  'print',
]

/** Base units per one `unit`, given the category's condition (ignored by units that aren't scaled). */
const factorOf = (unit: Unit, condition: number) => (unit.factor ?? 1) * (unit.scaled ? condition : 1)

export const toBase = (unit: Unit, value: number, condition = 1) =>
  unit.toBase ? unit.toBase(value) : value * factorOf(unit, condition)

export const fromBase = (unit: Unit, value: number, condition = 1) =>
  unit.fromBase ? unit.fromBase(value) : value / factorOf(unit, condition)

/**
 * `value` in `from` expressed in `to`, at the category's condition if it has
 * one. Factors are divided in one step (not through the base unit) so that,
 * for example, 12 in is exactly 1 ft.
 */
export const convert = (value: number, from: Unit, to: Unit, condition = 1) => {
  if (from === to) return value
  if (!from.toBase && !to.fromBase) return (value * factorOf(from, condition)) / factorOf(to, condition)
  return fromBase(to, toBase(from, value, condition), condition)
}

/** Voltages that suit a language better than the default: Hong Kong's mains are 220 V, Japan's 100 V. */
export const LOCALE_CONDITIONS: Record<string, Partial<Record<CategoryId, number>>> = {
  'zh-HK': { current: 220 },
  'ja-JP': { current: 100 },
}

/**
 * What IATA's guidance for passengers allows for a lithium-ion battery of
 * this many watt-hours: up to 100 Wh freely, up to 160 Wh with the airline's
 * approval, nothing larger.
 */
export const flightRule = (wh: number): 'ok' | 'approval' | 'no' => (wh <= 100 ? 'ok' : wh <= 160 ? 'approval' : 'no')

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
  battery: ['mah', 'wh'],
  current: ['w', 'a'],
  cooking: ['cup-us', 'g'],
  pixels: ['px', 'cm'],
}

/** Pairs that suit a language better than the defaults: Hong Kong flats in square feet and catties at the market, Japanese flats in tsubo. */
export const LOCALE_PAIRS: Record<string, Partial<Record<CategoryId, [string, string]>>> = {
  'zh-HK': { area: ['ft2', 'm2'], mass: ['kg', 'hk-catty'] },
  'ja-JP': { area: ['m2', 'tsubo'], fuel: ['kml', 'l100'], cooking: ['tbsp-metric', 'g'] },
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

/** Units of the regular categories; the extras repeat some of them (g, W, cm), which search lists only once. */
const REGULAR_UNIT_IDS = new Set(CATEGORIES.filter((category) => !category.condition).flatMap((category) => category.units.map((unit) => unit.id)))

/**
 * Units whose symbol, name or alias match the text, best first. `names`
 * gives a unit's names in the page's language; `prefer` is the id prefix of
 * the units that win a tie (see LOCAL_UNIT_PREFIX). The extras' copies of
 * regular units are left out unless `everyCopy` is set.
 */
export const searchUnits = (
  query: string,
  names: (unit: Unit) => string[],
  prefer = '',
  limit = 8,
  everyCopy = false,
): UnitMatch[] => {
  const q = normalize(query)
  if (!q) return []
  const matches: UnitMatch[] = []
  for (const { category, unit } of ALL_UNITS) {
    if (!everyCopy && category.condition && REGULAR_UNIT_IDS.has(unit.id)) continue
    let score = 0
    if (unit.symbol === query.trim()) score = 100
    const keys = [unit.symbol, unit.id, ...(unit.aliases ?? []), ...names(unit)].map(normalize)
    for (const key of keys) {
      if (!key) continue
      if (key === q) score = Math.max(score, 90)
      else if (key.startsWith(q)) score = Math.max(score, 60 - Math.min(20, key.length - q.length))
      else if (q.length >= 2 && key.includes(q)) score = Math.max(score, 30)
    }
    // Several units can share a symbol (cup); the one that is also called by it wins (the US cup).
    if (score === 100 && unit.aliases?.some((alias) => normalize(alias) === q)) score += 0.5
    if (score && prefer && unit.id.startsWith(prefer)) score += 1
    if (score) matches.push({ category, unit, score })
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, limit)
}

/**
 * Reads "5 ft to cm", "5ft in cm", "100 km/h", "3.5 坪 m2": a value and a
 * unit, optionally followed by the unit to convert to (of the same kind).
 * A pair that only an extra holds goes there: "10000 mAh to Wh", "1 cup to g".
 */
export const parseQuery = (query: string, names: (unit: Unit) => string[], prefer = '') => {
  const text = query.normalize('NFKC').trim()
  const match = /^([-+]?[\d.,()+\-*/^×÷\s]*\d[\d.,)]*(?:e[+-]?\d+)?)\s*(.+)$/i.exec(text)
  if (!match) return null
  const value = evaluate(match[1])
  if (value === null) return null
  const rest = match[2].trim()
  // Units the text names outright, regular categories first.
  const candidates = (part: string) => searchUnits(part, names, prefer, 60, true).filter((found) => found.score >= 90)
  // The first source unit whose category also has the target unit.
  const pair = (source: string, target: string) => {
    const targets = candidates(target)
    for (const from of targets.length ? candidates(source) : []) {
      const to = targets.find((found) => found.category === from.category)
      if (to) return { value, category: from.category, from: from.unit, to: to.unit }
    }
    return null
  }
  // Try every split of the rest into "<unit> [to|in|=|→] <unit>", longest source unit first.
  const separators = /^(.+?)\s*(?:\s(?:to|in|into|as)\s|→|->|=|>|轉|换|換|に|を)\s*(.+)$/i
  const split = separators.exec(rest)
  const found = split && pair(split[1], split[2])
  if (found) return found
  const from = candidates(rest)[0]
  if (from) return { value, category: from.category, from: from.unit, to: null }
  // "5 ft cm": no separator.
  const words = rest.split(' ')
  for (let i = words.length - 1; i > 0; i--) {
    const result = pair(words.slice(0, i).join(' '), words.slice(i).join(' '))
    if (result) return result
  }
  return null
}
