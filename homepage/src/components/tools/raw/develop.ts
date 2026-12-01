/**
 * The RAW editor's develop settings: what each slider holds, its range and
 * default, modelled on Adobe Camera Raw (Process Version 2012 and later) so
 * that XMP sidecars and presets map onto them one to one (see xmp.ts).
 */

export const HSL_BANDS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'] as const
export type HslBand = (typeof HSL_BANDS)[number]

/** Hue (degrees) at the centre of each band, as in Camera Raw's colour mixer. */
export const HSL_CENTERS = [0, 30, 60, 120, 180, 240, 270, 300]

/** Swatch colour of each band in the UI. */
export const HSL_SWATCHES = ['#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#d6409f']

/** A tone-curve point in Camera Raw's 0–255 input/output scale. */
export type CurvePoint = [number, number]

export type CurveChannel = 'master' | 'red' | 'green' | 'blue'

export const LINEAR_CURVE: CurvePoint[] = [
  [0, 0],
  [255, 255],
]

export type WhiteBalanceMode =
  | 'asShot'
  | 'auto'
  | 'daylight'
  | 'cloudy'
  | 'shade'
  | 'tungsten'
  | 'fluorescent'
  | 'flash'
  | 'custom'

/** Camera Raw's white-balance presets. */
export const WB_PRESETS: Partial<Record<WhiteBalanceMode, { temperature: number; tint: number }>> = {
  daylight: { temperature: 5500, tint: 10 },
  cloudy: { temperature: 6500, tint: 10 },
  shade: { temperature: 7500, tint: 10 },
  tungsten: { temperature: 2850, tint: 0 },
  fluorescent: { temperature: 3800, tint: 21 },
  flash: { temperature: 5500, tint: 0 },
}

/** A crop in the oriented (displayed) image, as fractions of its width and height. */
export interface Crop {
  left: number
  top: number
  right: number
  bottom: number
  /** Straighten angle in degrees, positive = clockwise. */
  angle: number
}

export const FULL_CROP: Crop = { left: 0, top: 0, right: 1, bottom: 1, angle: 0 }

/**
 * A profile look from an Adobe XMP: its colour tables (decoded and cached by
 * fingerprint in adobeTables.ts), its own parameters, and how strongly to
 * apply them.
 */
export interface Look {
  name: string
  /** Camera Raw's profile UUID, to find the profile's own XMP in the library. */
  uuid?: string
  /** Table fingerprints and the crs property that referenced each (LookTable, RGBTable, …). */
  tables: { hash: string; property: string }[]
  /** 0–200 %. */
  amount: number
  /** Settings built into the look, applied on top of the photo's own (see withLook). */
  params: LookParams
}

export interface DevelopSettings {
  whiteBalance: WhiteBalanceMode
  /** Kelvin, 2000–50000. */
  temperature: number
  /** −150 (green) … +150 (magenta). */
  tint: number
  /** Stops, −5 … +5. */
  exposure: number
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  clarity: number
  dehaze: number
  vibrance: number
  saturation: number
  /** Parametric curve, −100 … 100 per region. */
  parametric: { highlights: number; lights: number; darks: number; shadows: number }
  curve: Record<CurveChannel, CurvePoint[]>
  hue: number[]
  sat: number[]
  lum: number[]
  vignette: { amount: number; midpoint: number; feather: number; roundness: number }
  crop: Crop
  look: Look | null
}

/** What a look can carry as its own parameters. */
export type LookParams = Partial<
  Pick<
    DevelopSettings,
    | 'exposure'
    | 'contrast'
    | 'highlights'
    | 'shadows'
    | 'whites'
    | 'blacks'
    | 'clarity'
    | 'dehaze'
    | 'vibrance'
    | 'saturation'
    | 'parametric'
    | 'curve'
    | 'hue'
    | 'sat'
    | 'lum'
    | 'vignette'
  >
>

export const createDefaultSettings = (asShot = { temperature: 5500, tint: 0 }): DevelopSettings => ({
  whiteBalance: 'asShot',
  temperature: asShot.temperature,
  tint: asShot.tint,
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  clarity: 0,
  dehaze: 0,
  vibrance: 0,
  saturation: 0,
  parametric: { highlights: 0, lights: 0, darks: 0, shadows: 0 },
  curve: { master: LINEAR_CURVE, red: LINEAR_CURVE, green: LINEAR_CURVE, blue: LINEAR_CURVE },
  hue: Array(8).fill(0),
  sat: Array(8).fill(0),
  lum: Array(8).fill(0),
  vignette: { amount: 0, midpoint: 50, feather: 50, roundness: 0 },
  crop: FULL_CROP,
  look: null,
})

/** Slider definitions for the Basic panel (and friends), in panel order. */
export type BasicKey =
  | 'temperature'
  | 'tint'
  | 'exposure'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'whites'
  | 'blacks'
  | 'clarity'
  | 'dehaze'
  | 'vibrance'
  | 'saturation'

export interface SliderSpec {
  min: number
  max: number
  step: number
  /** Digits after the decimal point in the value box. */
  digits: number
  /** CSS gradient for the track, Camera Raw style; neutral when absent. */
  track?: string
}

export const BASIC_SLIDERS: Record<BasicKey, SliderSpec> = {
  temperature: {
    min: 2000,
    max: 50000,
    step: 50,
    digits: 0,
    track: 'linear-gradient(90deg, #3b82f6, #e5e7eb 45%, #f59e0b)',
  },
  tint: { min: -150, max: 150, step: 1, digits: 0, track: 'linear-gradient(90deg, #22c55e, #e5e7eb 50%, #d946ef)' },
  exposure: { min: -5, max: 5, step: 0.05, digits: 2, track: 'linear-gradient(90deg, #111, #888 50%, #fff)' },
  contrast: { min: -100, max: 100, step: 1, digits: 0 },
  highlights: { min: -100, max: 100, step: 1, digits: 0 },
  shadows: { min: -100, max: 100, step: 1, digits: 0 },
  whites: { min: -100, max: 100, step: 1, digits: 0 },
  blacks: { min: -100, max: 100, step: 1, digits: 0 },
  clarity: { min: -100, max: 100, step: 1, digits: 0 },
  dehaze: { min: -100, max: 100, step: 1, digits: 0 },
  vibrance: { min: -100, max: 100, step: 1, digits: 0, track: 'linear-gradient(90deg, #9ca3af, #f472b6 50%, #ef4444)' },
  saturation: {
    min: -100,
    max: 100,
    step: 1,
    digits: 0,
    track: 'linear-gradient(90deg, #9ca3af, #fb923c 50%, #dc2626)',
  },
}

/** The temperature slider moves in mireds, so the warm end isn't squeezed. */
export const kelvinToSlider = (kelvin: number) => 1 - (1e6 / kelvin - 1e6 / 50000) / (1e6 / 2000 - 1e6 / 50000)
export const sliderToKelvin = (position: number) => {
  const mired = 1e6 / 50000 + (1 - position) * (1e6 / 2000 - 1e6 / 50000)
  return Math.round(1e6 / mired / 50) * 50
}

const sameCurve = (a: CurvePoint[], b: CurvePoint[]) =>
  a.length === b.length && a.every((point, i) => point[0] === b[i][0] && point[1] === b[i][1])

export const isLinearCurve = (points: CurvePoint[]) => sameCurve(points, LINEAR_CURVE)

/** True when the settings differ from the defaults for this image. */
export const isEdited = (settings: DevelopSettings, defaults: DevelopSettings): boolean =>
  JSON.stringify(settings) !== JSON.stringify(defaults)

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const ADDITIVE_KEYS = ['contrast', 'highlights', 'shadows', 'whites', 'blacks', 'clarity', 'dehaze', 'vibrance', 'saturation'] as const

/**
 * The settings the photo renders with: its own plus the look's parameters,
 * added and scaled by the look's amount, as Camera Raw stacks a profile's
 * settings under the sliders. (The look's tone curve is composed in
 * buildCurveLut.)
 */
export const withLook = (s: DevelopSettings): DevelopSettings => {
  const look = s.look
  if (!look) return s
  const k = look.amount / 100
  const p = look.params
  const next: DevelopSettings = { ...s, exposure: clamp(s.exposure + (p.exposure ?? 0) * k, -5, 5) }
  for (const key of ADDITIVE_KEYS) next[key] = clamp(s[key] + (p[key] ?? 0) * k, -100, 100)
  if (p.parametric) {
    next.parametric = { ...s.parametric }
    for (const key of Object.keys(p.parametric) as (keyof DevelopSettings['parametric'])[]) {
      next.parametric[key] = clamp(s.parametric[key] + p.parametric[key] * k, -100, 100)
    }
  }
  for (const key of ['hue', 'sat', 'lum'] as const) {
    const extra = p[key]
    if (extra) next[key] = s[key].map((value, i) => clamp(value + (extra[i] ?? 0) * k, -100, 100))
  }
  if (p.vignette) next.vignette = { ...s.vignette, amount: clamp(s.vignette.amount + p.vignette.amount * k, -100, 100) }
  return next
}
