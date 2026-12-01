/**
 * Colour maths for the RAW editor: white balance as temperature and tint, the
 * camera's as-shot white point, and the tone-curve lookup table.
 *
 * White balance model. LibRaw renders the image in linear sRGB with the
 * camera's as-shot multipliers. A temperature/tint pair names an illuminant:
 * a point on the Planckian locus (Kim et al. cubic fit) moved off it by
 * Duv = tint / 3000, as in Adobe's DNG SDK (positive tint = a greener light,
 * so the photo turns more magenta to compensate). Changing the white balance
 * multiplies each channel by illuminant(as shot) / illuminant(target).
 */

import type { CurvePoint, DevelopSettings } from './develop'

type Vec3 = [number, number, number]

const LUMA: Vec3 = [0.2126, 0.7152, 0.0722]

/** Linear sRGB (D65) ⇄ CIE XYZ. */
const XYZ_TO_RGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
]
const RGB_TO_XYZ = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
]

const mul = (m: number[][], v: Vec3): Vec3 => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
]

/** CIE 1931 xy of a blackbody at `kelvin` (Kim et al. 2002, extended past 25000 K). */
const planckXy = (kelvin: number): [number, number] => {
  const t = Math.min(Math.max(kelvin, 1667), 50000)
  const t2 = t * t
  const t3 = t2 * t
  const x =
    t <= 4000
      ? -0.2661239e9 / t3 - 0.2343589e6 / t2 + 0.8776956e3 / t + 0.17991
      : -3.0258469e9 / t3 + 2.1070379e6 / t2 + 0.2226347e3 / t + 0.24039
  const x2 = x * x
  const x3 = x2 * x
  const y =
    t <= 2222
      ? -1.1063814 * x3 - 1.3481102 * x2 + 2.18555832 * x - 0.20219683
      : t <= 4000
        ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x3 - 5.8733867 * x2 + 3.75112997 * x - 0.37001483
  return [x, y]
}

/** CIE 1960 uv ⇄ xy. */
const xyToUv = ([x, y]: [number, number]): [number, number] => {
  const d = -2 * x + 12 * y + 3
  return [(4 * x) / d, (6 * y) / d]
}
const uvToXy = ([u, v]: [number, number]): [number, number] => {
  const d = 2 * u - 8 * v + 4
  return [(3 * u) / d, (2 * v) / d]
}

/** Point on the locus and the unit normal pointing to the green side, in uv. */
const locus = (kelvin: number) => {
  const p = xyToUv(planckXy(kelvin))
  const q = xyToUv(planckXy(kelvin * 1.01))
  let nu = -(q[1] - p[1])
  let nv = q[0] - p[0]
  const len = Math.hypot(nu, nv) || 1
  nu /= len
  nv /= len
  if (nv < 0) {
    nu = -nu
    nv = -nv
  }
  return { uv: p, normal: [nu, nv] as [number, number] }
}

const TINT_SCALE = 3000

/** The illuminant's colour in linear sRGB, scaled to luminance 1. */
export const illuminantRgb = (kelvin: number, tint: number): Vec3 => {
  const { uv, normal } = locus(kelvin)
  const duv = tint / TINT_SCALE
  const [x, y] = uvToXy([uv[0] + normal[0] * duv, uv[1] + normal[1] * duv])
  const rgb = mul(XYZ_TO_RGB, [x / y, 1, (1 - x - y) / y])
  return rgb.map((c) => Math.max(c, 1e-4)) as Vec3
}

/** Temperature and tint of a light whose colour in linear sRGB is `rgb`. */
export const rgbToTemperatureTint = (rgb: Vec3): { temperature: number; tint: number } => {
  const [X, Y, Z] = mul(RGB_TO_XYZ, rgb.map((c) => Math.max(c, 1e-6)) as Vec3)
  const sum = X + Y + Z
  const target = xyToUv([X / sum, Y / sum])
  // Nearest point of the locus, searched in mireds, then refined.
  let best = 6500
  let bestDistance = Infinity
  for (let mired = 20; mired <= 500; mired += 2) {
    const { uv } = locus(1e6 / mired)
    const distance = Math.hypot(target[0] - uv[0], target[1] - uv[1])
    if (distance < bestDistance) {
      bestDistance = distance
      best = mired
    }
  }
  for (let mired = best - 2; mired <= best + 2; mired += 0.05) {
    const { uv } = locus(1e6 / mired)
    const distance = Math.hypot(target[0] - uv[0], target[1] - uv[1])
    if (distance < bestDistance) {
      bestDistance = distance
      best = mired
    }
  }
  const kelvin = 1e6 / best
  const { uv, normal } = locus(kelvin)
  const tint = ((target[0] - uv[0]) * normal[0] + (target[1] - uv[1]) * normal[1]) * TINT_SCALE
  return {
    temperature: Math.round(Math.min(50000, Math.max(2000, kelvin)) / 50) * 50,
    tint: Math.round(Math.min(150, Math.max(-150, tint))),
  }
}

/**
 * The as-shot illuminant from LibRaw's colour data: the camera's response to
 * it is 1 / cam_mul; pre_mul balances the camera for daylight and rgb_cam turns
 * daylight-balanced camera RGB into linear sRGB.
 */
export const estimateAsShot = (color?: {
  cam_mul?: number[]
  pre_mul?: number[]
  rgb_cam?: number[][]
}): { temperature: number; tint: number } | null => {
  const cam = color?.cam_mul
  const pre = color?.pre_mul
  const m = color?.rgb_cam
  if (!cam || !pre || !m || cam.length < 3 || pre.length < 3 || m.length < 3) return null
  if (![cam[0], cam[1], cam[2], pre[0], pre[1], pre[2]].every((v) => Number.isFinite(v) && v > 0)) return null
  const camera: Vec3 = [pre[0] / cam[0], pre[1] / cam[1], pre[2] / cam[2]]
  const rgb = mul(m, camera)
  if (rgb.some((c) => !Number.isFinite(c))) return null
  return rgbToTemperatureTint(rgb)
}

/** Channel gains that move the white balance from as-shot to the target, at constant luminance. */
export const whiteBalanceGains = (
  asShot: { temperature: number; tint: number },
  target: { temperature: number; tint: number },
): Vec3 => {
  const from = illuminantRgb(asShot.temperature, asShot.tint)
  const to = illuminantRgb(target.temperature, target.tint)
  const gains: Vec3 = [from[0] / to[0], from[1] / to[1], from[2] / to[2]]
  const luma = gains[0] * LUMA[0] + gains[1] * LUMA[1] + gains[2] * LUMA[2]
  return gains.map((g) => g / luma) as Vec3
}

/** Grey-world auto white balance from the image's average colour (as shot). */
export const autoWhiteBalance = (
  asShot: { temperature: number; tint: number },
  average: Vec3,
): { temperature: number; tint: number } => {
  const light = illuminantRgb(asShot.temperature, asShot.tint)
  return rgbToTemperatureTint([light[0] * average[0], light[1] * average[1], light[2] * average[2]])
}

// ---------------------------------------------------------------------------
// Tone curves

export const LUT_SIZE = 1024

/**
 * A natural cubic spline through the points (x ascending, 0–255), sampled into
 * LUT_SIZE values in 0–1. Camera Raw draws its point curves the same way.
 */
const splineLut = (points: CurvePoint[]): Float32Array => {
  const pts = [...points]
    .map(([x, y]) => [Math.min(255, Math.max(0, x)) / 255, Math.min(255, Math.max(0, y)) / 255] as const)
    .sort((a, b) => a[0] - b[0])
    .filter((point, i, list) => i === 0 || point[0] > list[i - 1][0])
  const out = new Float32Array(LUT_SIZE)
  if (pts.length === 0) {
    for (let i = 0; i < LUT_SIZE; i++) out[i] = i / (LUT_SIZE - 1)
    return out
  }
  if (pts.length === 1) return out.fill(pts[0][1])

  const n = pts.length
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  // Second derivatives (natural boundary: zero at both ends).
  const m = new Float64Array(n)
  if (n > 2) {
    const a = new Float64Array(n)
    const b = new Float64Array(n)
    const c = new Float64Array(n)
    const r = new Float64Array(n)
    for (let i = 1; i < n - 1; i++) {
      const h0 = xs[i] - xs[i - 1]
      const h1 = xs[i + 1] - xs[i]
      a[i] = h0
      b[i] = 2 * (h0 + h1)
      c[i] = h1
      r[i] = 6 * ((ys[i + 1] - ys[i]) / h1 - (ys[i] - ys[i - 1]) / h0)
    }
    // Thomas algorithm over the interior points.
    for (let i = 2; i < n - 1; i++) {
      const w = a[i] / b[i - 1]
      b[i] -= w * c[i - 1]
      r[i] -= w * r[i - 1]
    }
    for (let i = n - 2; i >= 1; i--) m[i] = (r[i] - (i < n - 2 ? c[i] * m[i + 1] : 0)) / b[i]
  }

  let seg = 0
  for (let i = 0; i < LUT_SIZE; i++) {
    const x = i / (LUT_SIZE - 1)
    let y: number
    if (x <= xs[0]) y = ys[0]
    else if (x >= xs[n - 1]) y = ys[n - 1]
    else {
      while (seg < n - 2 && x > xs[seg + 1]) seg++
      const h = xs[seg + 1] - xs[seg]
      const t = (x - xs[seg]) / h
      const s = 1 - t
      y = s * ys[seg] + t * ys[seg + 1] + ((s * s * s - s) * m[seg] + (t * t * t - t) * m[seg + 1]) * (h * h) / 6
    }
    out[i] = Math.min(1, Math.max(0, y))
  }
  return out
}

/**
 * Camera Raw's parametric curve, approximated: each region (split at 25, 50
 * and 75 %) bends the curve up or down with a smooth bump.
 */
const parametricLut = (p: DevelopSettings['parametric']): Float32Array => {
  const out = new Float32Array(LUT_SIZE)
  const regions: [number, number, number][] = [
    [0, 0.25, p.shadows],
    [0.25, 0.5, p.darks],
    [0.5, 0.75, p.lights],
    [0.75, 1, p.highlights],
  ]
  for (let i = 0; i < LUT_SIZE; i++) {
    const x = i / (LUT_SIZE - 1)
    let y = x
    for (const [start, end, value] of regions) {
      if (!value) continue
      const centre = (start + end) / 2
      const width = (end - start) * 1.5
      const d = (x - centre) / width
      if (Math.abs(d) < 1) y += (value / 100) * 0.12 * (0.5 + 0.5 * Math.cos(Math.PI * d)) * Math.min(1, 4 * x * (1 - x) + 0.15)
    }
    out[i] = y
  }
  // Keep it monotonic and pinned to the ends.
  out[0] = Math.min(Math.max(out[0], 0), 1)
  for (let i = 1; i < LUT_SIZE; i++) out[i] = Math.min(1, Math.max(out[i], out[i - 1]))
  return out
}

const sample = (lut: Float32Array, x: number) => {
  const f = Math.min(1, Math.max(0, x)) * (LUT_SIZE - 1)
  const i = Math.floor(f)
  const j = Math.min(LUT_SIZE - 1, i + 1)
  return lut[i] + (lut[j] - lut[i]) * (f - i)
}

/**
 * The curve texture, RGBA per entry: the red, green and blue point curves and
 * in alpha the master curve (parametric, then point).
 */
export const buildCurveLut = (settings: Pick<DevelopSettings, 'curve' | 'parametric' | 'look'>): Float32Array => {
  const master = splineLut(settings.curve.master)
  const parametric = parametricLut(settings.parametric)
  const red = splineLut(settings.curve.red)
  const green = splineLut(settings.curve.green)
  const blue = splineLut(settings.curve.blue)
  // A look's own curves come first (the profile renders before the sliders),
  // blended towards straight by its amount.
  const look = settings.look
  const k = look ? look.amount / 100 : 0
  const lookCurve = (points?: CurvePoint[]) => {
    if (!points || !k) return (x: number) => x
    const lut = splineLut(points)
    return (x: number) => x + (sample(lut, x) - x) * k
  }
  const lookMaster = lookCurve(look?.params.curve?.master)
  const lookRed = lookCurve(look?.params.curve?.red)
  const lookGreen = lookCurve(look?.params.curve?.green)
  const lookBlue = lookCurve(look?.params.curve?.blue)
  const out = new Float32Array(LUT_SIZE * 4)
  for (let i = 0; i < LUT_SIZE; i++) {
    const x = i / (LUT_SIZE - 1)
    out[i * 4] = sample(red, lookRed(x))
    out[i * 4 + 1] = sample(green, lookGreen(x))
    out[i * 4 + 2] = sample(blue, lookBlue(x))
    out[i * 4 + 3] = sample(master, sample(parametric, lookMaster(x)))
  }
  return out
}

/** Sample a single point curve for drawing it (x, y in 0–1). */
export const curveSampler = (points: CurvePoint[]) => {
  const lut = splineLut(points)
  return (x: number) => sample(lut, x)
}
