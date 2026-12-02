/**
 * Profile "big tables": the colour lookup tables that camera profiles and
 * looks carry in XMP as `crs:Table_<fingerprint>`, referenced by
 * fingerprint from properties such as `crs:LookTable`.
 *
 * Encoding, as in the DNG reference code (dng_big_table): a little-endian binary
 * stream, zlib-compressed after a 4-byte uncompressed size, then turned into
 * text with a Z85-like base-85 alphabet (little-endian 32-bit words, least
 * significant digit first; a final group of n characters holds n − 1 bytes).
 *
 * Two table types are understood:
 *  - type 0, a look table: hue/saturation/value deltas over an HSV grid (hue
 *    shift in degrees, saturation and value scales), applied in linear
 *    ProPhoto RGB before the tone curve, optionally with value sRGB-encoded;
 *  - type 1, an RGB table: a 1D or 3D lookup in a given colour space (primaries
 *    and transfer curve), applied after the tone curve.
 */

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?`\'|()[]{}@%$#'
const DECODE = new Int16Array(128).fill(-1)
for (let i = 0; i < ALPHABET.length; i++) DECODE[ALPHABET.charCodeAt(i)] = i

export interface LookTable {
  kind: 'look'
  hueDivisions: number
  satDivisions: number
  valDivisions: number
  /** RGBA per entry (hue shift °, saturation scale, value scale, 0), ordered value → hue → saturation. */
  data: Float32Array
  /** The value axis is indexed (and scaled) in sRGB-encoded form. */
  srgbValue: boolean
}

export type TablePrimaries = 'sRGB' | 'opRGB' | 'ProPhoto' | 'P3' | 'Rec2020'
export type TableGamma = 'linear' | 'sRGB' | '1.8' | '2.2' | 'Rec2020'

export interface RgbTable {
  kind: 'rgb'
  /** Samples per side of the cube. */
  divisions: number
  /** RGBA per entry in 0–1, ordered red → green → blue (blue varies fastest). */
  data: Float32Array
  primaries: TablePrimaries
  gamma: TableGamma
  /** Out-of-gamut colours keep what was clipped off before the lookup. */
  gamutExtend: boolean
}

export type ProfileTable = LookTable | RgbTable

const PRIMARIES: TablePrimaries[] = ['sRGB', 'opRGB', 'ProPhoto', 'P3', 'Rec2020']
const GAMMAS: TableGamma[] = ['linear', 'sRGB', '1.8', '2.2', 'Rec2020']

/** Base-85 text → bytes. Characters outside the alphabet (whitespace) are skipped. */
export const decodeBase85 = (text: string): Uint8Array => {
  const digits: number[] = []
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const digit = code < 128 ? DECODE[code] : -1
    if (digit >= 0) digits.push(digit)
  }
  const out = new Uint8Array(Math.floor(digits.length / 5) * 4 + Math.max(0, (digits.length % 5) - 1))
  let o = 0
  for (let i = 0; i < digits.length; i += 5) {
    const n = Math.min(5, digits.length - i)
    let value = 0
    for (let k = n - 1; k >= 0; k--) value = value * 85 + digits[i + k]
    const bytes = n === 5 ? 4 : n - 1
    for (let b = 0; b < bytes; b++) out[o++] = Math.floor(value / 2 ** (8 * b)) & 0xff
  }
  return out
}

/** zlib inflate with the browser's own DecompressionStream. */
const inflate = async (bytes: Uint8Array): Promise<Uint8Array> => {
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    throw new Error('the table data is damaged or incomplete')
  }
}

const parseLookTable = (view: DataView): LookTable => {
  const version = view.getUint32(4, true)
  if (version !== 1 && version !== 2) throw new Error(`unknown look table version ${version}`)
  const hueDivisions = view.getUint32(8, true)
  const satDivisions = view.getUint32(12, true)
  const valDivisions = view.getUint32(16, true)
  const count = hueDivisions * satDivisions * valDivisions
  if (!hueDivisions || !satDivisions || !valDivisions || count > 1 << 20) throw new Error('bad look table size')
  const data = new Float32Array(count * 4)
  let o = 20
  for (let i = 0; i < count; i++) {
    data[i * 4] = view.getFloat32(o, true)
    data[i * 4 + 1] = view.getFloat32(o + 4, true)
    data[i * 4 + 2] = view.getFloat32(o + 8, true)
    o += 12
  }
  const encoding = view.getUint32(o, true)
  if (encoding > 1) throw new Error(`unknown look table encoding ${encoding}`)
  return { kind: 'look', hueDivisions, satDivisions, valDivisions, data, srgbValue: encoding === 1 }
}

const CUBE_FROM_1D = 33

const parseRgbTable = (view: DataView): RgbTable => {
  const version = view.getUint32(4, true)
  if (version !== 1) throw new Error(`unknown RGB table version ${version}`)
  const dimensions = view.getUint32(8, true)
  const divisions = view.getUint32(12, true)
  if ((dimensions !== 1 && dimensions !== 3) || divisions < 2 || divisions > (dimensions === 1 ? 4096 : 32)) {
    throw new Error('bad RGB table size')
  }
  // Samples are stored as 16-bit deltas from the identity ("no-op") value.
  const nop = (index: number) => Math.floor((index * 0xffff + (divisions >> 1)) / (divisions - 1))
  let o = 16
  const read = (index: number) => {
    const value = (view.getUint16(o, true) + nop(index)) & 0xffff
    o += 2
    return value / 65535
  }

  let cube: Float32Array
  let size: number
  if (dimensions === 3) {
    size = divisions
    cube = new Float32Array(divisions ** 3 * 4)
    let i = 0
    for (let r = 0; r < divisions; r++) {
      for (let g = 0; g < divisions; g++) {
        for (let b = 0; b < divisions; b++) {
          cube[i++] = read(r)
          cube[i++] = read(g)
          cube[i++] = read(b)
          cube[i++] = 0
        }
      }
    }
  } else {
    // Three channel curves: sample them into a cube so one code path draws both.
    const curves = [new Float32Array(divisions), new Float32Array(divisions), new Float32Array(divisions)]
    for (let i = 0; i < divisions; i++) {
      curves[0][i] = read(i)
      curves[1][i] = read(i)
      curves[2][i] = read(i)
    }
    const at = (curve: Float32Array, x: number) => {
      const f = x * (divisions - 1)
      const i = Math.min(divisions - 2, Math.floor(f))
      return curve[i] + (curve[i + 1] - curve[i]) * (f - i)
    }
    size = CUBE_FROM_1D
    cube = new Float32Array(size ** 3 * 4)
    let i = 0
    for (let r = 0; r < size; r++) {
      for (let g = 0; g < size; g++) {
        for (let b = 0; b < size; b++) {
          cube[i++] = at(curves[0], r / (size - 1))
          cube[i++] = at(curves[1], g / (size - 1))
          cube[i++] = at(curves[2], b / (size - 1))
          cube[i++] = 0
        }
      }
    }
  }
  const primaries = view.getUint32(o, true)
  const gamma = view.getUint32(o + 4, true)
  const gamut = view.getUint32(o + 8, true)
  if (primaries >= PRIMARIES.length || gamma >= GAMMAS.length || gamut > 1) throw new Error('bad RGB table colour space')
  return {
    kind: 'rgb',
    divisions: size,
    data: cube,
    primaries: PRIMARIES[primaries],
    gamma: GAMMAS[gamma],
    gamutExtend: gamut === 1,
  }
}

/** Decode a `crs:Table_…` value. */
export const decodeProfileTable = async (encoded: string): Promise<ProfileTable> => {
  const packed = decodeBase85(encoded)
  if (packed.length < 6) throw new Error('table data is too short')
  const expected = (packed[0] | (packed[1] << 8) | (packed[2] << 16) | (packed[3] << 24)) >>> 0
  const raw = await inflate(packed.subarray(4))
  if (raw.length !== expected) throw new Error('table data is incomplete')
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const type = view.getUint32(0, true)
  if (type === 0) return parseLookTable(view)
  if (type === 1) return parseRgbTable(view)
  throw new Error(`unsupported table type ${type}`)
}

// ---------------------------------------------------------------------------
// Cache: decoded tables by fingerprint, with their text for writing XMP again.

const cache = new Map<string, { encoded: string; table: Promise<ProfileTable> }>()

export const loadProfileTable = (hash: string, encoded: string): Promise<ProfileTable> => {
  const hit = cache.get(hash)
  if (hit) return hit.table
  const table = decodeProfileTable(encoded)
  cache.set(hash, { encoded, table })
  table.catch(() => cache.delete(hash))
  return table
}

export const encodedProfileTable = (hash: string) => cache.get(hash)?.encoded

export const cachedProfileTable = (hash: string) => cache.get(hash)?.table

// ---------------------------------------------------------------------------
// Colour spaces of the tables, relative to the editor's linear sRGB.

type Mat3 = number[][]

const RGB_TO_XYZ: Record<TablePrimaries, Mat3> = {
  sRGB: [
    [0.4124564, 0.3575761, 0.1804375],
    [0.2126729, 0.7151522, 0.072175],
    [0.0193339, 0.119192, 0.9503041],
  ],
  // opRGB (IEC 61966-2-5).
  opRGB: [
    [0.5767309, 0.185554, 0.1881852],
    [0.2973769, 0.6273491, 0.0752741],
    [0.0270343, 0.0706872, 0.9911085],
  ],
  // D50 white.
  ProPhoto: [
    [0.7976749, 0.1351917, 0.0313534],
    [0.2880402, 0.7118741, 0.0000857],
    [0, 0, 0.82521],
  ],
  P3: [
    [0.4865709, 0.2656677, 0.1982173],
    [0.2289746, 0.6917385, 0.0792869],
    [0, 0.0451134, 1.0439444],
  ],
  Rec2020: [
    [0.636958, 0.1446169, 0.168881],
    [0.2627002, 0.6779981, 0.0593017],
    [0, 0.0280727, 1.0609851],
  ],
}

/** Bradford adaptation from D65 to D50. */
const D65_TO_D50: Mat3 = [
  [1.0478112, 0.0228866, -0.050127],
  [0.0295424, 0.9904844, -0.0170491],
  [-0.0092345, 0.0150436, 0.7521316],
]

const multiply = (a: Mat3, b: Mat3): Mat3 =>
  a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]))

const invert = (m: Mat3): Mat3 => {
  const [[a, b, c], [d, e, f], [g, h, i]] = m
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ]
}

/** Linear sRGB → linear `primaries`, and back, as column-major arrays for GLSL. */
export const tableSpaceMatrices = (primaries: TablePrimaries) => {
  let toXyz = RGB_TO_XYZ.sRGB
  if (primaries === 'ProPhoto') toXyz = multiply(D65_TO_D50, toXyz)
  const forward = multiply(invert(RGB_TO_XYZ[primaries]), toXyz)
  const backward = invert(forward)
  const columnMajor = (m: Mat3) => [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]
  return { toTable: columnMajor(forward), fromTable: columnMajor(backward) }
}

export const GAMMA_CODES: Record<TableGamma, number> = { linear: 0, sRGB: 1, '1.8': 2, '2.2': 3, Rec2020: 4 }
