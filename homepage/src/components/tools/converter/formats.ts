/**
 * Output formats of the image converter and the ffmpeg command line for each.
 * Every format here was checked against the encoders in @ffmpeg/core 0.12
 * (ffmpeg 5.1): it has no AV1 or HEVC still-image muxing, so AVIF and HEIC are
 * not offered as outputs.
 */

export type OutputFormat = 'png' | 'jpg' | 'webp' | 'gif' | 'bmp' | 'tiff' | 'ico' | 'tga' | 'qoi' | 'jp2'

export interface OutputSpec {
  label: string
  ext: string
  mime: string
  /** Has a quality setting. */
  lossy: boolean
  /** Keeps transparency. Formats without it get a background colour. */
  alpha: boolean
  /** Browsers can show it in an <img>. */
  previewable: boolean
}

export const OUTPUTS: Record<OutputFormat, OutputSpec> = {
  png: { label: 'PNG', ext: 'png', mime: 'image/png', lossy: false, alpha: true, previewable: true },
  jpg: { label: 'JPEG', ext: 'jpg', mime: 'image/jpeg', lossy: true, alpha: false, previewable: true },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', lossy: true, alpha: true, previewable: true },
  gif: { label: 'GIF', ext: 'gif', mime: 'image/gif', lossy: false, alpha: true, previewable: true },
  bmp: { label: 'BMP', ext: 'bmp', mime: 'image/bmp', lossy: false, alpha: true, previewable: true },
  tiff: { label: 'TIFF', ext: 'tiff', mime: 'image/tiff', lossy: false, alpha: true, previewable: false },
  ico: { label: 'ICO', ext: 'ico', mime: 'image/x-icon', lossy: false, alpha: true, previewable: true },
  tga: { label: 'TGA', ext: 'tga', mime: 'image/x-tga', lossy: false, alpha: true, previewable: false },
  qoi: { label: 'QOI', ext: 'qoi', mime: 'image/qoi', lossy: false, alpha: true, previewable: false },
  jp2: { label: 'JPEG 2000', ext: 'jp2', mime: 'image/jp2', lossy: false, alpha: true, previewable: false },
}

export const OUTPUT_ORDER: OutputFormat[] = ['png', 'jpg', 'webp', 'gif', 'bmp', 'tiff', 'ico', 'tga', 'qoi', 'jp2']

/** What the file picker offers; anything else dropped is still tried. */
export const INPUT_ACCEPT =
  'image/*,.tif,.tiff,.tga,.qoi,.jp2,.j2k,.ico,.bmp,.pcx,.ppm,.pgm,.pbm,.pam,.sgi,.exr,.dpx,.xbm,.heic,.heif,.hif,.avif'

/**
 * Inputs that ffmpeg 5.1 can't decode. The browser decodes them first; HEIC
 * and HEIF, which only Safari reads, fall back to libheif (heif.ts).
 */
export const BROWSER_DECODED_INPUTS = new Set(['heic', 'heif', 'hif', 'avif', 'svg'])

/** Inputs that may be animated, whose frames can be kept for GIF and WebP output. */
const ANIMATED_INPUTS = new Set(['gif', 'apng'])

export interface ConvertSettings {
  format: OutputFormat
  /** 1–100, for lossy formats. */
  quality: number
  /** WebP only. */
  lossless: boolean
  /** Fit within this box, keeping the aspect ratio; 0 = no limit. Never upscales. */
  maxWidth: number
  maxHeight: number
  /** Fills transparent areas for formats without alpha (JPEG). */
  background: string
  /** Keep every frame of an animated GIF when writing GIF or WebP. */
  keepAnimation: boolean
}

export const DEFAULT_CONVERT_SETTINGS: ConvertSettings = {
  format: 'png',
  quality: 85,
  lossless: false,
  maxWidth: 0,
  maxHeight: 0,
  background: '#ffffff',
  keepAnimation: true,
}

/** The settings that change the output, as a string to compare runs with. */
export const settingsKey = (settings: ConvertSettings): string => {
  const spec = OUTPUTS[settings.format]
  return JSON.stringify([
    settings.format,
    spec.lossy && !(settings.format === 'webp' && settings.lossless) ? settings.quality : null,
    settings.format === 'webp' ? settings.lossless : null,
    settings.maxWidth,
    settings.maxHeight,
    spec.alpha ? null : settings.background,
    settings.format === 'gif' || settings.format === 'webp' ? settings.keepAnimation : null,
  ])
}

const scaleFilter = (maxWidth: number, maxHeight: number): string | null => {
  if (!maxWidth && !maxHeight) return null
  const w = maxWidth ? `'min(${maxWidth},iw)'` : '-1'
  const h = maxHeight ? `'min(${maxHeight},ih)'` : '-1'
  return maxWidth && maxHeight
    ? `scale=${w}:${h}:force_original_aspect_ratio=decrease`
    : `scale=${w}:${h}`
}

/** `#33a6b8` → `0x33a6b8`, the colour syntax of ffmpeg's filters. */
const ffmpegColor = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `0x${hex.slice(1)}` : 'white')

/** The ffmpeg arguments that convert `input` into `output`. */
export const buildArgs = (input: string, output: string, inputExt: string, settings: ConvertSettings): string[] => {
  const { format, quality } = settings
  const animated =
    settings.keepAnimation && ANIMATED_INPUTS.has(inputExt) && (format === 'gif' || format === 'webp')
  // ICO holds at most 256 × 256.
  const scale =
    format === 'ico'
      ? scaleFilter(Math.min(settings.maxWidth || 256, 256), Math.min(settings.maxHeight || 256, 256))
      : scaleFilter(settings.maxWidth, settings.maxHeight)

  const args = ['-hide_banner', '-y', '-i', input, '-map_metadata', '-1']
  const filters = scale ? [scale] : []

  switch (format) {
    case 'jpg': {
      // Flatten onto the background colour, then pick the chroma subsampling:
      // full colour resolution at high quality, 4:2:0 below.
      const pix = quality >= 90 ? 'yuvj444p' : 'yuvj420p'
      const fg = [...filters, 'format=rgba'].join(',')
      args.push(
        '-filter_complex',
        `[0:v]${fg}[fg];color=c=${ffmpegColor(settings.background)}[bg];[bg][fg]scale2ref[bg][fg];` +
          `[bg][fg]overlay=shortest=1:format=auto,format=${pix}`,
        // mjpeg's scale: 2 (best) … 31 (worst).
        '-q:v',
        String(Math.round(31 - ((Math.min(100, Math.max(1, quality)) - 1) / 99) * 29)),
        // The standard Huffman tables, not ones fitted to the image (ffmpeg's
        // default, about 10–20 % smaller): fitting them crashes ffmpeg.wasm's
        // tab at 4:4:4 (quality 90 and up), at the top quality, and for most
        // images over about 7 megapixels, such as 12-megapixel iPhone photos.
        '-huffman',
        'default',
      )
      break
    }
    case 'webp':
      if (filters.length) args.push('-vf', filters.join(','))
      args.push('-c:v', animated ? 'libwebp_anim' : 'libwebp')
      if (settings.lossless) args.push('-lossless', '1', '-compression_level', '6')
      else args.push('-quality', String(quality), '-compression_level', '4')
      if (animated) args.push('-loop', '0')
      break
    case 'gif':
      args.push(
        '-filter_complex',
        `${filters.length ? `${filters.join(',')},` : ''}split[a][b];` +
          `[a]palettegen=reserve_transparent=1${animated ? ':stats_mode=diff' : ''}[p];` +
          `[b][p]paletteuse${animated ? '=dither=bayer:bayer_scale=5:diff_mode=rectangle' : ''}`,
      )
      if (animated) args.push('-loop', '0')
      break
    case 'png':
      if (filters.length) args.push('-vf', filters.join(','))
      args.push('-c:v', 'png', '-compression_level', '9')
      break
    case 'ico':
      if (filters.length) args.push('-vf', filters.join(','))
      // PNG inside the icon keeps transparency and stays small.
      args.push('-c:v', 'png')
      break
    case 'tiff':
      if (filters.length) args.push('-vf', filters.join(','))
      args.push('-compression_algo', 'lzw')
      break
    default:
      if (filters.length) args.push('-vf', filters.join(','))
  }

  if (!animated) args.push('-frames:v', '1')
  args.push(output)
  return args
}

const EXTENSION_ALIASES: Record<string, string> = { jpeg: 'jpg', tif: 'tiff', j2k: 'jp2' }

/** The converted file's name: same base name, new extension. */
export const outputName = (inputName: string, format: OutputFormat): string => {
  const dot = inputName.lastIndexOf('.')
  const base = dot > 0 ? inputName.slice(0, dot) : inputName || 'image'
  const inputExt = dot > 0 ? inputName.slice(dot + 1).toLowerCase() : ''
  const ext = OUTPUTS[format].ext
  const same = (EXTENSION_ALIASES[inputExt] ?? inputExt) === ext
  return same ? `${base}-converted.${ext}` : `${base}.${ext}`
}
