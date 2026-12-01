/**
 * Draws a QR code: uqr encodes the text into a grid of modules, and this turns
 * the grid into SVG path data in the chosen style. The same paths fill the
 * on-page preview, the SVG file and (through Path2D) the PNG canvas, so all
 * three look the same.
 */

import { QrCodeDataType, encode } from 'uqr'

export type Ecc = 'L' | 'M' | 'Q' | 'H'
export type DotStyle = 'square' | 'rounded' | 'dots'
export type CornerStyle = 'square' | 'rounded' | 'circle'

export interface QrStyle {
  ecc: Ecc
  dots: DotStyle
  corners: CornerStyle
  foreground: string
  background: string
  transparent: boolean
  separateCorners: boolean
  cornerColor: string
  /** Quiet zone, in modules. */
  margin: number
  /** Width of the PNG, in pixels. */
  pngSize: number
  /** Longer side of the logo, as a fraction of the code's width. */
  logoSize: number
  /** Leave the modules under the logo out. */
  logoClear: boolean
}

export const DEFAULT_STYLE: QrStyle = {
  ecc: 'M',
  dots: 'square',
  corners: 'square',
  foreground: '#000000',
  background: '#ffffff',
  transparent: false,
  separateCorners: false,
  cornerColor: '#000000',
  margin: 4,
  pngSize: 1024,
  logoSize: 0.22,
  logoClear: true,
}

export const ECC_LEVELS: { level: Ecc; percent: number }[] = [
  { level: 'L', percent: 7 },
  { level: 'M', percent: 15 },
  { level: 'Q', percent: 25 },
  { level: 'H', percent: 30 },
]

/** The most bytes (of UTF-8 text) a version 40 code holds at each level. */
export const MAX_BYTES: Record<Ecc, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 }

export interface QrLogo {
  /** Data URL put in the SVG (the original file for SVG logos). */
  src: string
  /** What the PNG canvas draws. */
  image: CanvasImageSource
  width: number
  height: number
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface QrDrawing {
  version: number
  /** Modules across the code itself. */
  modules: number
  /** Modules across the whole image, margin included. */
  size: number
  /** Data, timing and alignment modules (even-odd fill; the shapes never overlap). */
  dotsPath: string
  /** The three position squares (even-odd fill). */
  cornersPath: string
  /** Where the logo goes, in modules from the image's top left. */
  logoBox: Box | null
}

const num = (value: number) => String(Math.round(value * 1000) / 1000)

/** The smallest odd whole number at least `value` (and at least 3). */
const oddCeil = (value: number) => {
  const n = Math.max(3, Math.ceil(value))
  return n % 2 ? n : n + 1
}

const roundedRect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${num(x + r)} ${num(y)}H${num(x + w - r)}A${num(r)} ${num(r)} 0 0 1 ${num(x + w)} ${num(y + r)}` +
  `V${num(y + h - r)}A${num(r)} ${num(r)} 0 0 1 ${num(x + w - r)} ${num(y + h)}` +
  `H${num(x + r)}A${num(r)} ${num(r)} 0 0 1 ${num(x)} ${num(y + h - r)}` +
  `V${num(y + r)}A${num(r)} ${num(r)} 0 0 1 ${num(x + r)} ${num(y)}Z`

const circle = (cx: number, cy: number, r: number) =>
  `M${num(cx - r)} ${num(cy)}A${num(r)} ${num(r)} 0 1 0 ${num(cx + r)} ${num(cy)}A${num(r)} ${num(r)} 0 1 0 ${num(cx - r)} ${num(cy)}Z`

/** A position square (7 × 7 modules) at x, y: ring, gap and centre. */
const finder = (x: number, y: number, style: CornerStyle) => {
  if (style === 'circle') return circle(x + 3.5, y + 3.5, 3.5) + circle(x + 3.5, y + 3.5, 2.5) + circle(x + 3.5, y + 3.5, 1.5)
  if (style === 'rounded') return roundedRect(x, y, 7, 7, 2) + roundedRect(x + 1, y + 1, 5, 5, 1.25) + roundedRect(x + 2, y + 2, 3, 3, 0.9)
  return `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}h5v5h-5zM${x + 2} ${y + 2}h3v3h-3z`
}

/**
 * An alignment pattern (5 × 5 modules) at x, y, drawn whole. Scanners look for
 * its 1:1:1 ring, which separate dots break up.
 */
const alignment = (x: number, y: number, style: CornerStyle) => {
  if (style === 'circle') return circle(x + 2.5, y + 2.5, 2.5) + circle(x + 2.5, y + 2.5, 1.5) + circle(x + 2.5, y + 2.5, 0.5)
  if (style === 'rounded') return roundedRect(x, y, 5, 5, 1.5) + roundedRect(x + 1, y + 1, 3, 3, 0.75) + circle(x + 2.5, y + 2.5, 0.5)
  return `M${x} ${y}h5v5h-5zM${x + 1} ${y + 1}h3v3h-3zM${x + 2} ${y + 2}h1v1h-1z`
}

/**
 * Encode `payload` and draw it. Throws (a RangeError from uqr) when the text
 * doesn't fit in a QR code at this error correction level.
 */
export const drawQr = (
  payload: string,
  style: Pick<QrStyle, 'ecc' | 'dots' | 'corners' | 'margin' | 'logoSize' | 'logoClear'>,
  logo: Pick<QrLogo, 'width' | 'height'> | null,
): QrDrawing => {
  const qr = encode(payload, { ecc: style.ecc, border: 0 })
  const n = qr.size
  const m = style.margin

  const inFinder = (x: number, y: number) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8)

  // The logo's area: whole modules, centred (n is odd, so odd sizes centre exactly),
  // half a module larger than the logo on each side.
  let cleared: { x0: number; y0: number; x1: number; y1: number } | null = null
  let logoBox: Box | null = null
  if (logo && logo.width > 0 && logo.height > 0) {
    const aspect = logo.width / logo.height
    const long = style.logoSize * n
    const w = oddCeil((aspect >= 1 ? long : long * aspect) + 1)
    const h = oddCeil((aspect >= 1 ? long / aspect : long) + 1)
    const x0 = (n - w) / 2
    const y0 = (n - h) / 2
    if (style.logoClear) cleared = { x0, y0, x1: x0 + w, y1: y0 + h }
    // Fit the logo, keeping its shape, inside the area less the half-module border.
    const scale = Math.min((w - 1) / logo.width, (h - 1) / logo.height)
    const lw = logo.width * scale
    const lh = logo.height * scale
    logoBox = { x: m + (n - lw) / 2, y: m + (n - lh) / 2, width: lw, height: lh }
  }

  const dark = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < n &&
    y < n &&
    qr.data[y][x] &&
    !inFinder(x, y) &&
    !(cleared && x >= cleared.x0 && x < cleared.x1 && y >= cleared.y0 && y < cleared.y1)

  const parts: string[] = []
  // Dots draw the alignment patterns whole, in the corners' shape.
  const solidAlignment = style.dots === 'dots'
  const isAlignment = (x: number, y: number) => qr.types[y]?.[x] === QrCodeDataType.Alignment
  if (solidAlignment) {
    for (let y = 2; y < n - 2; y++) {
      for (let x = 2; x < n - 2; x++) {
        // The centre: an alignment module two in from both edges of the pattern.
        if (isAlignment(x, y) && isAlignment(x - 2, y - 2) && isAlignment(x + 2, y + 2) && !isAlignment(x - 3, y) && !isAlignment(x, y - 3)) {
          parts.push(alignment(x - 2 + m, y - 2 + m, style.corners))
        }
      }
    }
  }
  for (let y = 0; y < n; y++) {
    if (style.dots === 'square') {
      // One rectangle per horizontal run keeps the path short.
      for (let x = 0; x < n; x++) {
        if (!dark(x, y)) continue
        let run = 1
        while (dark(x + run, y)) run++
        parts.push(`M${x + m} ${y + m}h${run}v1h-${run}z`)
        x += run - 1
      }
      continue
    }
    for (let x = 0; x < n; x++) {
      if (!dark(x, y)) continue
      if (style.dots === 'dots') {
        if (solidAlignment && isAlignment(x, y)) continue
        parts.push(circle(x + m + 0.5, y + m + 0.5, 0.45))
        continue
      }
      // Rounded: round a corner only where both modules beside it are light,
      // so neighbours join into smooth shapes.
      const up = dark(x, y - 1)
      const down = dark(x, y + 1)
      const left = dark(x - 1, y)
      const right = dark(x + 1, y)
      const r = 0.5
      const tl = !up && !left ? r : 0
      const tr = !up && !right ? r : 0
      const br = !down && !right ? r : 0
      const bl = !down && !left ? r : 0
      const X = x + m
      const Y = y + m
      parts.push(
        `M${num(X + tl)} ${Y}H${num(X + 1 - tr)}` +
          (tr ? `A${r} ${r} 0 0 1 ${X + 1} ${num(Y + tr)}` : '') +
          `V${num(Y + 1 - br)}` +
          (br ? `A${r} ${r} 0 0 1 ${num(X + 1 - br)} ${Y + 1}` : '') +
          `H${num(X + bl)}` +
          (bl ? `A${r} ${r} 0 0 1 ${X} ${num(Y + 1 - bl)}` : '') +
          `V${num(Y + tl)}` +
          (tl ? `A${r} ${r} 0 0 1 ${num(X + tl)} ${Y}` : '') +
          'Z',
      )
    }
  }

  return {
    version: qr.version,
    modules: n,
    size: n + 2 * m,
    dotsPath: parts.join(''),
    cornersPath: finder(m, m, style.corners) + finder(m + n - 7, m, style.corners) + finder(m, m + n - 7, style.corners),
    logoBox,
  }
}

export const cornerColorOf = (style: QrStyle) => (style.separateCorners ? style.cornerColor : style.foreground)

const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** A standalone SVG file. */
export const toSvg = (drawing: QrDrawing, style: QrStyle, logo: QrLogo | null) => {
  const { size, logoBox } = drawing
  const crisp = style.dots === 'square' && style.corners === 'square' ? ' shape-rendering="crispEdges"' : ''
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${size} ${size}" width="${style.pngSize}" height="${style.pngSize}">`,
    style.transparent ? '' : `<rect width="${size}" height="${size}" fill="${escapeAttribute(style.background)}"/>`,
    `<path d="${drawing.dotsPath}" fill="${escapeAttribute(style.foreground)}" fill-rule="evenodd"${crisp}/>`,
    `<path d="${drawing.cornersPath}" fill="${escapeAttribute(cornerColorOf(style))}" fill-rule="evenodd"${crisp}/>`,
    logo && logoBox
      ? `<image xlink:href="${escapeAttribute(logo.src)}" x="${num(logoBox.x)}" y="${num(logoBox.y)}" width="${num(logoBox.width)}" height="${num(logoBox.height)}" preserveAspectRatio="xMidYMid meet"/>`
      : '',
    '</svg>',
    '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** Draw the code on a canvas `pixels` wide. `opaque` puts white under a transparent background. */
export const toCanvas = (drawing: QrDrawing, style: QrStyle, logo: QrLogo | null, pixels: number, opaque = false) => {
  const canvas = document.createElement('canvas')
  canvas.width = pixels
  canvas.height = pixels
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D is not available')
  if (!style.transparent || opaque) {
    context.fillStyle = style.transparent ? '#ffffff' : style.background
    context.fillRect(0, 0, pixels, pixels)
  }
  const scale = pixels / drawing.size
  context.scale(scale, scale)
  context.fillStyle = style.foreground
  context.fill(new Path2D(drawing.dotsPath), 'evenodd')
  context.fillStyle = cornerColorOf(style)
  context.fill(new Path2D(drawing.cornersPath), 'evenodd')
  if (logo && drawing.logoBox) {
    const { x, y, width, height } = drawing.logoBox
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(logo.image, x, y, width, height)
  }
  return canvas
}

export const canvasToBlob = (canvas: HTMLCanvasElement, type = 'image/png') =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the image'))), type),
  )

// ---------------------------------------------------------------------------
// Colour contrast (WCAG relative luminance)

const luminance = (hex: string) => {
  const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex)
  if (!match) return null
  const [r, g, b] = match.slice(1).map((part) => {
    const c = parseInt(part, 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * How readable the code's colours are: 'inverted' when the code is lighter
 * than the background (not every scanner reads that), 'low' when the
 * contrast is under 3:1.
 */
export const contrastIssue = (code: string, background: string): 'inverted' | 'low' | null => {
  const fg = luminance(code)
  const bg = luminance(background)
  if (fg === null || bg === null) return null
  if (fg > bg) return 'inverted'
  return (bg + 0.05) / (fg + 0.05) < 3 ? 'low' : null
}

// ---------------------------------------------------------------------------
// Logo files

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read the image'))
    image.src = src
  })

const readAsDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsDataURL(file)
  })

/** Longest side a logo is kept at: plenty for a logo a fifth of a 4096 px code. */
const LOGO_MAX = 1024

/**
 * Read a logo file. Raster images are scaled down to at most 1024 px (so the
 * SVG doesn't carry a 12 MB photo); SVG logos stay vector in the SVG file and
 * are drawn to a canvas for the PNG.
 */
export const loadLogo = async (file: File): Promise<QrLogo> => {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
  const original = await readAsDataUrl(file)
  const image = await loadImage(original)
  let width = image.naturalWidth || (isSvg ? LOGO_MAX : 0)
  let height = image.naturalHeight || (isSvg ? LOGO_MAX : 0)
  if (!width || !height) throw new Error('Could not read the image')
  const scale = isSvg ? LOGO_MAX / Math.max(width, height) : Math.min(1, LOGO_MAX / Math.max(width, height))
  width = Math.max(1, Math.round(width * scale))
  height = Math.max(1, Math.round(height * scale))
  if (!isSvg && scale === 1) return { src: original, image, width, height }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D is not available')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  return { src: isSvg ? original : canvas.toDataURL('image/png'), image: canvas, width, height }
}
