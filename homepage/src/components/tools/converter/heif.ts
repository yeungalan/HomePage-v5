/**
 * HEIC / HEIF, the iPhone's photo format (and .HIF from Canon and Sony
 * cameras), for browsers that can't read it, which is every browser but
 * Safari: libheif compiled to WebAssembly (about 700 kB gzipped), run in a
 * worker that is started the first time a file needs it.
 *
 * The worker (heif.worker.js) and libheif are served as they are from
 * /vendor/libheif (scripts/copy-vendor.mjs), like the RAW editor's: Next's
 * production build turned `new Worker(new URL('./heif.worker.ts', …))` into a
 * copy of the untranspiled source instead of a worker bundle.
 *
 * Files are decoded one at a time, since a 12-megapixel photo is 48 MB of
 * pixels. A conversion goes ahead of thumbnails still waiting.
 */

const HEIF_EXTENSIONS = new Set(['heic', 'heif', 'hif'])
/** ftyp brands of HEVC-coded HEIF. */
const HEVC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs'])
/** Brands of plain HEIF, which AVIF files list too (next to `avif`). */
const HEIF_BRANDS = new Set(['mif1', 'msf1', 'mif2'])
const AV1_BRANDS = new Set(['avif', 'avis'])

/** Whether `file` is a HEIC / HEIF image: by its name or type, else by the brands in its ftyp box. */
export const isHeif = async (file: File, ext: string): Promise<boolean> => {
  if (HEIF_EXTENSIONS.has(ext) || file.type === 'image/heic' || file.type === 'image/heif') return true
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer())
  const fourcc = (at: number) => String.fromCharCode(...head.subarray(at, at + 4))
  if (head.length < 16 || fourcc(4) !== 'ftyp') return false
  const boxSize = Math.min(((head[0] << 24) | (head[1] << 16) | (head[2] << 8) | head[3]) >>> 0, head.length)
  // The major brand, then the compatible ones after the minor version.
  const brands = [fourcc(8)]
  for (let at = 16; at + 4 <= boxSize; at += 4) brands.push(fourcc(at))
  if (brands.some((brand) => HEVC_BRANDS.has(brand))) return true
  return brands.some((brand) => HEIF_BRANDS.has(brand)) && !brands.some((brand) => AV1_BRANDS.has(brand))
}

interface Decoded {
  width: number
  height: number
  pixels: Uint8ClampedArray<ArrayBuffer>
}

interface Job {
  file: Blob
  resolve: (decoded: Decoded) => void
  reject: (error: Error) => void
}

const WORKER_URL = '/vendor/libheif/heif.worker.js'

const jobs: Job[] = []
let current: Job | null = null
let worker: Worker | null = null

const startWorker = () => {
  const started = new Worker(WORKER_URL, { type: 'module' })
  const settle = (outcome: Decoded | Error) => {
    const job = current
    current = null
    if (outcome instanceof Error) job?.reject(outcome)
    else job?.resolve(outcome)
    void next()
  }
  started.onmessage = ({ data }) => settle(data.error ? new Error(data.error) : data)
  // It failed to load (offline, say) or crashed: start a new one for the next file.
  started.onerror = (event) => {
    event.preventDefault()
    started.terminate()
    worker = null
    settle(new Error(event.message || 'The HEIC decoder failed to load'))
  }
  return started
}

const next = async () => {
  if (current) return
  const job = jobs.shift()
  if (!job) return
  current = job
  try {
    const bytes = new Uint8Array(await job.file.arrayBuffer())
    worker ??= startWorker()
    worker.postMessage({ bytes }, [bytes.buffer])
  } catch (error) {
    current = null
    job.reject(error instanceof Error ? error : new Error(String(error)))
    void next()
  }
}

/** The primary image's pixels; `urgent` jobs go before the ones waiting. */
const decodeHeif = (file: Blob, urgent: boolean) =>
  new Promise<Decoded>((resolve, reject) => {
    const job = { file, resolve, reject }
    if (urgent) jobs.unshift(job)
    else jobs.push(job)
    void next()
  })

const canvasBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the image'))), type),
  )

/** Decode with libheif into PNG bytes, for ffmpeg to convert. */
export const heifToPng = async (file: Blob): Promise<Uint8Array> => {
  const { width, height, pixels } = await decodeHeif(file, true)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D canvas')
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
  return new Uint8Array(await (await canvasBlob(canvas, 'image/png')).arrayBuffer())
}

/**
 * A small preview (an object URL) for a HEIC / HEIF file the browser can't
 * show itself, or null when it can (Safari), so its own <img> is used.
 */
export const heifPreview = async (file: Blob, size = 160): Promise<string | null> => {
  try {
    ;(await createImageBitmap(file)).close()
    return null
  } catch {
    // Not readable here: decode it below.
  }
  const { width, height, pixels } = await decodeHeif(file, false)
  const scale = Math.min(1, size / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const bitmap = await createImageBitmap(new ImageData(pixels, width, height), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  // Sized again here for browsers that ignore the resize options.
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return URL.createObjectURL(await canvasBlob(canvas, 'image/png'))
}
