/**
 * XMP develop settings: reading them out of a sidecar or preset, and writing
 * the editor's settings back as one.
 *
 * Settings live in the `crs:` namespace, either as attributes of an
 * rdf:Description or as child elements (tone curves are rdf:Seq lists of
 * "x, y" points). Values outside what this editor models (Texture, Color
 * Grading, masks, lens corrections…) are reported as ignored.
 *
 * Crop rectangles in XMP are measured on the image as the sensor recorded it,
 * before the EXIF orientation; the editor works on the oriented image, so
 * crops are turned with LibRaw's `flip` on the way in and out.
 */

import { encodedProfileTable } from './lookTables'
import {
  FULL_CROP,
  HSL_BANDS,
  WB_PRESETS,
  clamp,
  isLinearCurve,
  type Crop,
  type CurveChannel,
  type CurvePoint,
  type DevelopSettings,
  type Look,
  type LookParams,
  type WhiteBalanceMode,
} from './develop'

// The namespace URI is the format's identifier: it has to stay as it is for
// other editors to read the files.
const CRS = 'http://ns.adobe.com/camera-raw-settings/1.0/'

const WB_NAMES: Record<string, WhiteBalanceMode> = {
  'As Shot': 'asShot',
  Auto: 'auto',
  Daylight: 'daylight',
  Cloudy: 'cloudy',
  Shade: 'shade',
  Tungsten: 'tungsten',
  Fluorescent: 'fluorescent',
  Flash: 'flash',
  Custom: 'custom',
}

const CURVE_TAGS: Record<CurveChannel, string> = {
  master: 'ToneCurvePV2012',
  red: 'ToneCurvePV2012Red',
  green: 'ToneCurvePV2012Green',
  blue: 'ToneCurvePV2012Blue',
}

/** crs names this editor understands. Everything else counts as ignored. */
const SIMPLE_KEYS: Record<string, keyof DevelopSettings> = {
  Exposure2012: 'exposure',
  Contrast2012: 'contrast',
  Highlights2012: 'highlights',
  Shadows2012: 'shadows',
  Whites2012: 'whites',
  Blacks2012: 'blacks',
  Clarity2012: 'clarity',
  Dehaze: 'dehaze',
  Vibrance: 'vibrance',
  Saturation: 'saturation',
}

const RANGES: Partial<Record<keyof DevelopSettings, [number, number]>> = {
  exposure: [-5, 5],
}

const PARAMETRIC_KEYS = {
  ParametricHighlights: 'highlights',
  ParametricLights: 'lights',
  ParametricDarks: 'darks',
  ParametricShadows: 'shadows',
} as const

const VIGNETTE_KEYS = {
  PostCropVignetteAmount: 'amount',
  PostCropVignetteMidpoint: 'midpoint',
  PostCropVignetteFeather: 'feather',
  PostCropVignetteRoundness: 'roundness',
} as const

const CROP_KEYS = ['CropTop', 'CropLeft', 'CropBottom', 'CropRight', 'CropAngle', 'HasCrop'] as const

/** Bookkeeping fields that are neither settings nor worth reporting. */
const METADATA_KEYS = new Set([
  'Version',
  'ProcessVersion',
  'CompatibleVersion',
  'HasSettings',
  'AlreadyApplied',
  'RawFileName',
  'ToneCurveName2012',
  'ToneCurveName',
  'CameraProfile',
  'CameraProfileDigest',
  'LookTable',
  'CropConstrainToWarp',
  'CropUnit',
  'CropWidth',
  'CropHeight',
  'CropConstrainAspectRatio',
  'SupportsAmount',
  'SupportsColor',
  'SupportsMonochrome',
  'SupportsHighDynamicRange',
  'SupportsNormalDynamicRange',
  'SupportsSceneReferred',
  'SupportsOutputReferred',
  'UUID',
  'Name',
  'ShortName',
  'Group',
  'SortName',
  'Copyright',
  'ContactInfo',
  'PresetType',
  'Cluster',
  'Amount',
  'ConvertToGrayscale',
  'OverrideLookVignette',
  'ParametricShadowSplit',
  'ParametricMidtoneSplit',
  'ParametricHighlightSplit',
  'PostCropVignetteStyle',
  'PostCropVignetteHighlightContrast',
  'WhiteBalance',
  'Temperature',
  'Tint',
  'PresetType',
  'CameraModelRestriction',
  'Description',
  'AutoToneDigest',
  'AutoToneDigestNoSat',
  'PointColors',
  'ColorVariance',
  'HDREditMode',
])

/** Defaults of the XMP settings this editor doesn't model: at these values they change nothing. */
const UNMODELLED_DEFAULTS: Record<string, number> = {
  Sharpness: 40,
  SharpenRadius: 1,
  SharpenDetail: 25,
  ColorNoiseReduction: 25,
  ColorNoiseReductionDetail: 50,
  ColorNoiseReductionSmoothness: 50,
  LuminanceNoiseReductionDetail: 50,
  ColorGradeBlending: 50,
  DefringePurpleHueLo: 30,
  DefringePurpleHueHi: 70,
  DefringeGreenHueLo: 40,
  DefringeGreenHueHi: 60,
  PerspectiveScale: 100,
  GrainSize: 25,
  GrainFrequency: 50,
}

export interface ParsedXmp {
  /** Only the settings the file sets. */
  settings: Partial<DevelopSettings>
  /** White balance as written: absolute Kelvin, or a named mode. */
  whiteBalance?: { mode: WhiteBalanceMode; temperature?: number; tint?: number }
  /** Crop in the sensor's orientation (turn it with `orientCrop`). */
  sensorCrop?: Crop | null
  /**
   * A profile look: its own parameters and colour tables. A table's data may
   * be missing (sidecars only reference built-in profiles); it can
   * then come from that profile's own XMP in the library.
   */
  look?: ParsedLook
  /** The file is a profile/look itself (PresetType="Look", or tables at the top level). */
  isProfile: boolean
  name?: string
  applied: number
  ignored: string[]
}

export interface ParsedLook {
  name: string
  uuid?: string
  amount: number
  tables: { hash: string; property: string; encoded?: string }[]
  params: LookParams
}

const parseNumber = (value: string | null | undefined) => {
  if (value == null) return undefined
  const n = Number.parseFloat(value.trim().replace(/^\+/, ''))
  return Number.isFinite(n) ? n : undefined
}

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'

/**
 * The crs:* values of the top-level rdf:Description elements: attributes,
 * simple child elements and rdf:Seq/Bag/Alt lists. Nested structures (the
 * profile's crs:Look, masks, …) are not read; their names are returned so they
 * can be reported.
 */
const collectValues = (doc: Document) => {
  const values = new Map<string, string>()
  const lists = new Map<string, string[]>()
  const structures = new Set<string>()
  const looks: Element[] = []
  const descriptions = Array.from(doc.getElementsByTagNameNS(RDF, 'Description')).filter(
    (element) => element.parentElement?.namespaceURI === RDF && element.parentElement.localName === 'RDF',
  )
  for (const description of descriptions) {
    for (const attr of Array.from(description.attributes)) {
      if (attr.namespaceURI === CRS) values.set(attr.localName, attr.value)
    }
    for (const child of Array.from(description.children)) {
      if (child.namespaceURI !== CRS) continue
      const container = Array.from(child.children).find(
        (element) => element.namespaceURI === RDF && ['Seq', 'Bag', 'Alt'].includes(element.localName),
      )
      if (container) {
        lists.set(
          child.localName,
          Array.from(container.children)
            .filter((element) => element.localName === 'li')
            .map((element) => element.textContent?.trim() ?? ''),
        )
      } else if (child.children.length === 0) {
        values.set(child.localName, child.textContent?.trim() ?? '')
      } else {
        if (child.localName === 'Look') looks.push(child)
        structures.add(child.localName)
      }
    }
  }
  return { values, lists, structures, looks }
}

/** The crs fields of a struct: an rdf:Description inside it, or the element itself (parseType="Resource"). */
const structFields = (element: Element) => {
  const node =
    Array.from(element.children).find((child) => child.namespaceURI === RDF && child.localName === 'Description') ?? element
  const fields = new Map<string, string>()
  const lists = new Map<string, string[]>()
  const children = new Map<string, Element>()
  for (const attr of Array.from(node.attributes)) {
    if (attr.namespaceURI === CRS) fields.set(attr.localName, attr.value)
  }
  for (const child of Array.from(node.children)) {
    if (child.namespaceURI !== CRS) continue
    const container = Array.from(child.children).find(
      (element) => element.namespaceURI === RDF && ['Seq', 'Bag', 'Alt'].includes(element.localName),
    )
    if (container) {
      lists.set(
        child.localName,
        Array.from(container.children)
          .filter((element) => element.localName === 'li')
          .map((element) => element.textContent?.trim() ?? ''),
      )
    }
    if (child.children.length === 0) fields.set(child.localName, child.textContent?.trim() ?? '')
    else children.set(child.localName, child)
  }
  return { fields, lists, children }
}

/** Text of an rdf:Alt (or plain) element, such as crs:Name. */
const altText = (element?: Element) =>
  element ? (Array.from(element.getElementsByTagNameNS(RDF, 'li'))[0]?.textContent ?? element.textContent ?? '').trim() : ''

/** Properties known to hold a table fingerprint, even when the table itself isn't in the file. */
const TABLE_PROPERTIES = new Set(['LookTable', 'RGBTable'])

/**
 * Big tables (`Table_<fingerprint>`) and the properties that reference them by
 * fingerprint (LookTable, RGBTable, …). Fingerprints are upper-cased.
 */
const tableReferences = (fields: Map<string, string>) => {
  const tables = new Map<string, string>()
  for (const [key, value] of fields) if (key.startsWith('Table_')) tables.set(key.slice(6).toUpperCase(), value)
  const references: ParsedLook['tables'] = []
  for (const [key, value] of fields) {
    if (key.startsWith('Table_')) continue
    const hash = value.trim().toUpperCase()
    if (tables.has(hash) || (TABLE_PROPERTIES.has(key) && /^[0-9A-F]{32}$/.test(hash))) {
      references.push({ hash, property: key, encoded: tables.get(hash) })
    }
  }
  return references
}

/** The tone, presence, colour, curve and vignette settings among a set of crs values. */
const readSettings = (values: Map<string, string>, lists: Map<string, string[]>) => {
  const settings: Partial<DevelopSettings> = {}
  let applied = 0
  const handled = new Set<string>()

  for (const [tag, key] of Object.entries(SIMPLE_KEYS)) {
    const value = parseNumber(values.get(tag))
    if (value === undefined) continue
    const [min, max] = RANGES[key] ?? [-100, 100]
    ;(settings as Record<string, number>)[key] = clamp(value, min, max)
    handled.add(tag)
    applied++
  }
  // Process Version 2010 exposure, if no 2012 value was given.
  if (settings.exposure === undefined && parseNumber(values.get('Exposure')) !== undefined) {
    settings.exposure = clamp(parseNumber(values.get('Exposure'))!, -5, 5)
    handled.add('Exposure')
    applied++
  }

  const parametric: Partial<DevelopSettings['parametric']> = {}
  for (const [tag, key] of Object.entries(PARAMETRIC_KEYS)) {
    const value = parseNumber(values.get(tag))
    if (value === undefined) continue
    parametric[key] = clamp(value, -100, 100)
    handled.add(tag)
    applied++
  }
  if (Object.keys(parametric).length) {
    settings.parametric = { highlights: 0, lights: 0, darks: 0, shadows: 0, ...parametric }
  }

  const vignette: Partial<DevelopSettings['vignette']> = {}
  for (const [tag, key] of Object.entries(VIGNETTE_KEYS)) {
    const value = parseNumber(values.get(tag))
    if (value === undefined) continue
    vignette[key] = key === 'midpoint' || key === 'feather' ? clamp(value, 0, 100) : clamp(value, -100, 100)
    handled.add(tag)
    applied++
  }
  if (Object.keys(vignette).length) {
    settings.vignette = { amount: 0, midpoint: 50, feather: 50, roundness: 0, ...vignette }
  }

  const hsl = { hue: 'HueAdjustment', sat: 'SaturationAdjustment', lum: 'LuminanceAdjustment' } as const
  for (const [key, prefix] of Object.entries(hsl) as [keyof typeof hsl, string][]) {
    const bands = HSL_BANDS.map((band) => parseNumber(values.get(`${prefix}${band}`)))
    if (bands.every((value) => value === undefined)) continue
    settings[key] = bands.map((value) => clamp(value ?? 0, -100, 100))
    HSL_BANDS.forEach((band) => handled.add(`${prefix}${band}`))
    applied += bands.filter((value) => value !== undefined).length
  }

  const curve: Partial<Record<CurveChannel, CurvePoint[]>> = {}
  for (const [channel, tag] of Object.entries(CURVE_TAGS) as [CurveChannel, string][]) {
    const list = lists.get(tag)
    if (!list) continue
    const points = list
      .map((entry) => entry.split(',').map((part) => parseNumber(part)))
      .filter((pair): pair is [number, number] => pair.length === 2 && pair.every((n) => n !== undefined))
      .map(([x, y]) => [clamp(Math.round(x), 0, 255), clamp(Math.round(y), 0, 255)] as CurvePoint)
    if (points.length >= 2) {
      curve[channel] = points
      applied++
    }
    handled.add(tag)
  }
  if (Object.keys(curve).length) {
    settings.curve = {
      master: curve.master ?? [[0, 0], [255, 255]],
      red: curve.red ?? [[0, 0], [255, 255]],
      green: curve.green ?? [[0, 0], [255, 255]],
      blue: curve.blue ?? [[0, 0], [255, 255]],
    }
  }

  return { settings, applied, handled }
}

/** The settings a look may carry as its own parameters (applied on top of the photo's). */
const lookParams = (settings: Partial<DevelopSettings>): LookParams => {
  const { exposure, contrast, highlights, shadows, whites, blacks, clarity, dehaze, vibrance, saturation, parametric, curve, hue, sat, lum, vignette } = settings
  const params: LookParams = { exposure, contrast, highlights, shadows, whites, blacks, clarity, dehaze, vibrance, saturation, parametric, curve, hue, sat, lum, vignette }
  for (const key of Object.keys(params) as (keyof LookParams)[]) if (params[key] === undefined) delete params[key]
  return params
}

export const parseXmp = (text: string): ParsedXmp => {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Not a valid XMP (XML) file')
  const { values, lists, structures, looks } = collectValues(doc)
  if (!values.size && !lists.size) throw new Error('No develop settings (crs:) found in this file')

  const top = readSettings(values, lists)
  let settings = top.settings
  let applied = top.applied
  const handled = top.handled
  const ignored: string[] = []

  let whiteBalance: ParsedXmp['whiteBalance'] | undefined
  const wbName = values.get('WhiteBalance')
  const temperature = parseNumber(values.get('Temperature'))
  const tint = parseNumber(values.get('Tint'))
  if (wbName !== undefined || temperature !== undefined) {
    const mode = (wbName && WB_NAMES[wbName]) || 'custom'
    whiteBalance = {
      mode,
      temperature: temperature === undefined ? undefined : clamp(temperature, 2000, 50000),
      tint: tint === undefined ? undefined : clamp(tint, -150, 150),
    }
    applied++
  }

  let sensorCrop: Crop | null | undefined = undefined
  const hasCrop = values.get('HasCrop')
  if (hasCrop !== undefined) {
    if (hasCrop.toLowerCase() === 'true') {
      const left = parseNumber(values.get('CropLeft')) ?? 0
      const top = parseNumber(values.get('CropTop')) ?? 0
      const right = parseNumber(values.get('CropRight')) ?? 1
      const bottom = parseNumber(values.get('CropBottom')) ?? 1
      const angle = parseNumber(values.get('CropAngle')) ?? 0
      if (right > left && bottom > top) {
        sensorCrop = {
          left: clamp(left, 0, 1),
          top: clamp(top, 0, 1),
          right: clamp(right, 0, 1),
          bottom: clamp(bottom, 0, 1),
          angle: clamp(angle, -45, 45),
        }
      }
    } else {
      sensorCrop = null
    }
    applied++
  }
  CROP_KEYS.forEach((key) => handled.add(key))

  // A profile look. In a profile/look file (a profile's own XMP) the whole
  // file is the look: its settings are the look's parameters and its tables
  // are at the top level. In a sidecar or preset the look is a crs:Look
  // structure, with parameters and table references inside.
  let look: ParsedLook | undefined
  const topTables = tableReferences(values)
  const isProfile = values.get('PresetType') === 'Look' || topTables.some((table) => table.encoded)
  if (isProfile) {
    look = {
      name: lists.get('Name')?.find(Boolean) ?? values.get('Name') ?? 'Profile',
      uuid: values.get('UUID')?.toUpperCase() || undefined,
      amount: 1,
      tables: topTables,
      params: lookParams(settings),
    }
    topTables.forEach((reference) => handled.add(reference.property))
    // A profile doesn't change the photo's own settings.
    settings = {}
    whiteBalance = undefined
    sensorCrop = undefined
    applied = 1
  } else {
    for (const element of looks) {
      const { fields, lists: structLists, children } = structFields(element)
      const parameters = children.get('Parameters')
      const inner = parameters ? structFields(parameters) : null
      const name = fields.get('Name') || altText(children.get('Name'))
      if (!name && !inner) continue
      look = {
        name: name || 'Profile',
        uuid: fields.get('UUID')?.toUpperCase() || undefined,
        amount: clamp(parseNumber(fields.get('Amount')) ?? 1, 0, 2),
        tables: inner ? tableReferences(inner.fields) : [],
        params: inner ? lookParams(readSettings(inner.fields, new Map([...structLists, ...inner.lists])).settings) : {},
      }
      applied++
      break
    }
  }
  // The look structure is handled above (or isn't a develop setting).
  structures.delete('Look')
  for (const key of [...values.keys(), ...lists.keys(), ...structures]) {
    if (handled.has(key) || METADATA_KEYS.has(key) || key.startsWith('Table_')) continue
    // Neutral values of features we don't model don't matter either.
    const value = values.get(key)
    const number = parseNumber(value)
    if (value !== undefined && (number === 0 || value === 'False' || value === '' || number === UNMODELLED_DEFAULTS[key])) continue
    ignored.push(key)
  }

  // A preset's display name (crs:Name, an rdf:Alt list).
  const name = lists.get('Name')?.find(Boolean) ?? values.get('Name') ?? undefined
  return { settings, whiteBalance, sensorCrop, look, isProfile, name, applied, ignored: [...new Set(ignored)] }
}

// ---------------------------------------------------------------------------
// Orientation

/** Map a crop between sensor orientation and the displayed image (LibRaw `flip`). */
export const orientCrop = (crop: Crop, flip: number, direction: 'toDisplay' | 'toSensor'): Crop => {
  const { left, top, right, bottom, angle } = crop
  // flip: 3 = 180°, 5 = 90° counter-clockwise, 6 = 90° clockwise.
  const mode = direction === 'toDisplay' ? flip : flip === 5 ? 6 : flip === 6 ? 5 : flip
  switch (mode) {
    case 3:
      return { left: 1 - right, right: 1 - left, top: 1 - bottom, bottom: 1 - top, angle }
    case 6:
      return { left: 1 - bottom, right: 1 - top, top: left, bottom: right, angle }
    case 5:
      return { left: top, right: bottom, top: 1 - right, bottom: 1 - left, angle }
    default:
      return { ...crop }
  }
}

// ---------------------------------------------------------------------------
// Writing

const signed = (value: number, digits = 0) => {
  const text = value.toFixed(digits)
  return value > 0 ? `+${text}` : text === `-${(0).toFixed(digits)}` ? (0).toFixed(digits) : text
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface WriteXmpOptions {
  /** RAW file name, written as crs:RawFileName for sidecars. */
  rawFileName?: string
  /** LibRaw flip of the image, for the crop. */
  flip?: number
  /** Leave white balance and crop out (a look preset rather than a sidecar). */
  preset?: boolean
  /** Preset name. */
  name?: string
}

const LOOK_SIMPLE: [keyof LookParams, string, number][] = [
  ['exposure', 'Exposure2012', 2],
  ['contrast', 'Contrast2012', 0],
  ['highlights', 'Highlights2012', 0],
  ['shadows', 'Shadows2012', 0],
  ['whites', 'Whites2012', 0],
  ['blacks', 'Blacks2012', 0],
  ['clarity', 'Clarity2012', 0],
  ['dehaze', 'Dehaze', 0],
  ['vibrance', 'Vibrance', 0],
  ['saturation', 'Saturation', 0],
]

const seq = (tag: string, points: CurvePoint[], pad: string) =>
  `\n${pad}<crs:${tag}>\n${pad} <rdf:Seq>\n` +
  points.map(([x, y]) => `${pad}  <rdf:li>${Math.round(x)}, ${Math.round(y)}</rdf:li>\n`).join('') +
  `${pad} </rdf:Seq>\n${pad}</crs:${tag}>`

const writeLook = (look: Look, pad: string) => {
  const p = look.params
  const attrs: [string, string][] = [
    ['Version', '15.0'],
    ['ProcessVersion', '11.0'],
  ]
  for (const [key, tag, digits] of LOOK_SIMPLE) {
    const value = p[key]
    if (typeof value === 'number' && value !== 0) attrs.push([tag, signed(value, digits)])
  }
  if (p.parametric) {
    attrs.push(
      ['ParametricShadows', signed(p.parametric.shadows)],
      ['ParametricDarks', signed(p.parametric.darks)],
      ['ParametricLights', signed(p.parametric.lights)],
      ['ParametricHighlights', signed(p.parametric.highlights)],
    )
  }
  const hsl = { hue: 'HueAdjustment', sat: 'SaturationAdjustment', lum: 'LuminanceAdjustment' } as const
  for (const [key, prefix] of Object.entries(hsl) as [keyof typeof hsl, string][]) {
    p[key]?.forEach((value, i) => value && attrs.push([`${prefix}${HSL_BANDS[i]}`, signed(value)]))
  }
  if (p.vignette?.amount) attrs.push(['PostCropVignetteAmount', signed(p.vignette.amount)])
  for (const table of look.tables) attrs.push([table.property, table.hash])
  for (const table of look.tables) {
    const encoded = encodedProfileTable(table.hash)
    if (encoded) attrs.push([`Table_${table.hash}`, encoded])
  }
  const inner = `${pad}  `
  const curves = p.curve
    ? (Object.entries(CURVE_TAGS) as [CurveChannel, string][])
        .filter(([channel]) => p.curve && !isLinearCurve(p.curve[channel]))
        .map(([channel, tag]) => seq(tag, p.curve![channel], `${inner}  `))
        .join('')
    : ''
  return (
    `\n${pad}<crs:Look>\n${pad} <rdf:Description\n${pad}  crs:Name="${escapeXml(look.name)}"` +
    (look.uuid ? `\n${pad}  crs:UUID="${escapeXml(look.uuid)}"` : '') +
    `\n${pad}  crs:Amount="${(look.amount / 100).toFixed(2)}">\n${inner}<crs:Parameters>\n${inner} <rdf:Description` +
    attrs.map(([key, value]) => `\n${inner}  crs:${key}="${escapeXml(value)}"`).join('') +
    (curves ? `>${curves}\n${inner} </rdf:Description>` : '/>') +
    `\n${inner}</crs:Parameters>\n${pad} </rdf:Description>\n${pad}</crs:Look>`
  )
}

const WB_LABELS: Record<WhiteBalanceMode, string> = Object.fromEntries(
  Object.entries(WB_NAMES).map(([label, mode]) => [mode, label]),
) as Record<WhiteBalanceMode, string>

export const writeXmp = (settings: DevelopSettings, options: WriteXmpOptions = {}): string => {
  const attrs: [string, string][] = [
    ['Version', '15.0'],
    ['ProcessVersion', '11.0'],
  ]
  if (options.rawFileName) attrs.push(['RawFileName', options.rawFileName])
  if (!options.preset) {
    const preset = WB_PRESETS[settings.whiteBalance]
    const named = settings.whiteBalance !== 'custom' && (settings.whiteBalance === 'asShot' || settings.whiteBalance === 'auto' || preset)
    attrs.push(['WhiteBalance', named ? WB_LABELS[settings.whiteBalance] : 'Custom'])
    attrs.push(['Temperature', String(Math.round(settings.temperature))])
    attrs.push(['Tint', signed(Math.round(settings.tint))])
  }
  attrs.push(
    ['Exposure2012', signed(settings.exposure, 2)],
    ['Contrast2012', signed(settings.contrast)],
    ['Highlights2012', signed(settings.highlights)],
    ['Shadows2012', signed(settings.shadows)],
    ['Whites2012', signed(settings.whites)],
    ['Blacks2012', signed(settings.blacks)],
    ['Clarity2012', signed(settings.clarity)],
    ['Dehaze', signed(settings.dehaze)],
    ['Vibrance', signed(settings.vibrance)],
    ['Saturation', signed(settings.saturation)],
    ['ParametricShadows', signed(settings.parametric.shadows)],
    ['ParametricDarks', signed(settings.parametric.darks)],
    ['ParametricLights', signed(settings.parametric.lights)],
    ['ParametricHighlights', signed(settings.parametric.highlights)],
    ['ParametricShadowSplit', '25'],
    ['ParametricMidtoneSplit', '50'],
    ['ParametricHighlightSplit', '75'],
  )
  HSL_BANDS.forEach((band, i) => attrs.push([`HueAdjustment${band}`, signed(settings.hue[i])]))
  HSL_BANDS.forEach((band, i) => attrs.push([`SaturationAdjustment${band}`, signed(settings.sat[i])]))
  HSL_BANDS.forEach((band, i) => attrs.push([`LuminanceAdjustment${band}`, signed(settings.lum[i])]))
  attrs.push(
    ['PostCropVignetteAmount', signed(settings.vignette.amount)],
    ['PostCropVignetteMidpoint', String(Math.round(settings.vignette.midpoint))],
    ['PostCropVignetteFeather', String(Math.round(settings.vignette.feather))],
    ['PostCropVignetteRoundness', signed(settings.vignette.roundness)],
    ['PostCropVignetteStyle', '1'],
  )
  if (!options.preset) {
    const crop = settings.crop
    const cropped =
      crop.left > 0.0001 || crop.top > 0.0001 || crop.right < 0.9999 || crop.bottom < 0.9999 || Math.abs(crop.angle) > 0.001
    if (cropped) {
      const sensor = orientCrop(crop, options.flip ?? 0, 'toSensor')
      attrs.push(
        ['CropTop', sensor.top.toFixed(6)],
        ['CropLeft', sensor.left.toFixed(6)],
        ['CropBottom', sensor.bottom.toFixed(6)],
        ['CropRight', sensor.right.toFixed(6)],
        ['CropAngle', sensor.angle.toFixed(4)],
        ['CropConstrainToWarp', '0'],
      )
    }
    attrs.push(['HasCrop', cropped ? 'True' : 'False'])
  }
  const curved = (Object.keys(CURVE_TAGS) as CurveChannel[]).some((channel) => !isLinearCurve(settings.curve[channel]))
  attrs.push(['ToneCurveName2012', curved ? 'Custom' : 'Linear'], ['HasSettings', 'True'], ['AlreadyApplied', 'False'])

  const pad = '    '
  const attributeText = attrs.map(([key, value]) => `\n${pad}crs:${key}="${escapeXml(value)}"`).join('')
  const curveText = (Object.entries(CURVE_TAGS) as [CurveChannel, string][])
    .map(
      ([channel, tag]) =>
        `\n${pad}<crs:${tag}>\n${pad} <rdf:Seq>\n` +
        settings.curve[channel].map(([x, y]) => `${pad}  <rdf:li>${Math.round(x)}, ${Math.round(y)}</rdf:li>\n`).join('') +
        `${pad} </rdf:Seq>\n${pad}</crs:${tag}>`,
    )
    .join('')
  const nameText = options.name
    ? `\n${pad}<crs:Name>\n${pad} <rdf:Alt>\n${pad}  <rdf:li xml:lang="x-default">${escapeXml(options.name)}</rdf:li>\n${pad} </rdf:Alt>\n${pad}</crs:Name>`
    : ''
  // The profile look, as sidecars carry it: a crs:Look
  // structure whose parameters carry the look's own settings, the table
  // references and, when known, the tables themselves.
  const lookText = settings.look ? writeLook(settings.look, pad) : ''
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="alanyeung.co RAW editor">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:crs="${CRS}"${attributeText}>${nameText}${lookText}${curveText}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`
}

export const toLook = (parsed: ParsedLook): Look => ({
  name: parsed.name,
  uuid: parsed.uuid,
  tables: parsed.tables.map(({ hash, property }) => ({ hash, property })),
  amount: Math.round(parsed.amount * 100),
  params: parsed.params,
})

/**
 * Apply a parsed XMP on top of the current settings. Only what the file sets
 * changes, as when applying a preset in any RAW editor.
 */
export const applyXmp = (
  current: DevelopSettings,
  parsed: ParsedXmp,
  image: { asShot: { temperature: number; tint: number }; auto: { temperature: number; tint: number }; flip: number },
): DevelopSettings => {
  const next: DevelopSettings = { ...current, ...parsed.settings }
  const wb = parsed.whiteBalance
  if (wb) {
    if (wb.mode === 'asShot') Object.assign(next, { whiteBalance: 'asShot', ...image.asShot })
    else if (wb.mode === 'auto') Object.assign(next, { whiteBalance: 'auto', ...image.auto })
    else {
      const preset = WB_PRESETS[wb.mode]
      next.whiteBalance = wb.mode
      next.temperature = wb.temperature ?? preset?.temperature ?? current.temperature
      next.tint = wb.tint ?? preset?.tint ?? current.tint
    }
  }
  if (parsed.sensorCrop === null) next.crop = FULL_CROP
  else if (parsed.sensorCrop) next.crop = orientCrop(parsed.sensorCrop, image.flip, 'toDisplay')
  if (parsed.look) next.look = toLook(parsed.look)
  return next
}
