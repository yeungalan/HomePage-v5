/**
 * The row of frames behind the trim editor's handles. Frames come from
 * Mediabunny (WebCodecs) when it can decode the video, else from seeking a
 * hidden <video> element, and are drawn into one canvas, one slot each.
 */

export interface FilmstripSource {
  file: File
  /** Object URL of the file, for the <video> fallback. */
  src: string
  /** WebCodecs can decode the video track (from the probe). */
  decodable: boolean
  duration: number
  /** Display width / height, to size the slots before any frame is decoded. */
  aspect: number
}

type Draw = (image: CanvasImageSource, width: number, height: number, index: number) => void

/** Waits for a media event; rejects on an error, on abort, or after `timeout` ms. */
const waitFor = (video: HTMLVideoElement, event: string, signal: AbortSignal, timeout = 8000) =>
  new Promise<void>((resolve, reject) => {
    const done = (error?: unknown) => {
      clearTimeout(timer)
      video.removeEventListener(event, onEvent)
      video.removeEventListener('error', onError)
      signal.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve()
    }
    const onEvent = () => done()
    const onError = () => done(new Error('video error'))
    const onAbort = () => done(new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(() => done(new Error(`no ${event}`)), timeout)
    video.addEventListener(event, onEvent)
    video.addEventListener('error', onError)
    signal.addEventListener('abort', onAbort)
  })

const withMediabunny = async ({ file }: FilmstripSource, timestamps: number[], height: number, draw: Draw, signal: AbortSignal) => {
  const mb = await import('mediabunny')
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('no video track')
    const sink = new mb.CanvasSink(track, { height })
    let index = 0
    for await (const frame of sink.canvasesAtTimestamps(timestamps)) {
      if (signal.aborted) return
      if (frame) draw(frame.canvas, frame.canvas.width, frame.canvas.height, index)
      index++
    }
  } finally {
    input.dispose()
  }
}

const withVideoElement = async ({ src }: FilmstripSource, timestamps: number[], draw: Draw, signal: AbortSignal) => {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = src
  try {
    await waitFor(video, 'loadeddata', signal)
    for (const [index, time] of timestamps.entries()) {
      video.currentTime = time
      await waitFor(video, 'seeked', signal)
      if (signal.aborted) return
      draw(video, video.videoWidth, video.videoHeight, index)
    }
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

/**
 * Fill `canvas` (at its current CSS size) with frames spread evenly over the
 * video, each cropped to cover its slot. Frames appear as they are decoded;
 * nothing is drawn once `signal` aborts.
 */
export const drawFilmstrip = async (canvas: HTMLCanvasElement, source: FilmstripSource, signal: AbortSignal) => {
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.round(canvas.clientWidth * ratio)
  const height = Math.round(canvas.clientHeight * ratio)
  const context = canvas.getContext('2d')
  if (!context || !width || !height || !(source.duration > 0)) return
  canvas.width = width
  canvas.height = height

  const aspect = Number.isFinite(source.aspect) && source.aspect > 0 ? Math.min(Math.max(source.aspect, 0.4), 2.5) : 16 / 9
  const count = Math.max(1, Math.ceil(width / (height * aspect)))
  const slot = width / count
  // The middle of each slot, just short of the very end (which may have no frame).
  const timestamps = Array.from({ length: count }, (_, index) => Math.min(((index + 0.5) / count) * source.duration, source.duration - 0.05))
  const draw: Draw = (image, imageWidth, imageHeight, index) => {
    if (signal.aborted || !imageWidth || !imageHeight) return
    const x = Math.round(index * slot)
    const w = Math.round((index + 1) * slot) - x
    const scale = Math.max(w / imageWidth, height / imageHeight)
    const cropWidth = w / scale
    const cropHeight = height / scale
    context.drawImage(image, (imageWidth - cropWidth) / 2, (imageHeight - cropHeight) / 2, cropWidth, cropHeight, x, 0, w, height)
  }

  if (source.decodable) {
    try {
      return await withMediabunny(source, timestamps, height, draw, signal)
    } catch {
      if (signal.aborted) return
      // Fall through to the browser's own player.
    }
  }
  await withVideoElement(source, timestamps, draw, signal).catch(() => {})
}
