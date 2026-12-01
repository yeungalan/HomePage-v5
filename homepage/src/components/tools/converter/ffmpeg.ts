/**
 * Loads ffmpeg.wasm once per page.
 *
 * The @ffmpeg/ffmpeg class runs ffmpeg in a module worker. Its worker modules
 * are served from public/vendor/ffmpeg (copied by scripts/copy-vendor.mjs) so
 * the bundler doesn't have to handle them, and the single-threaded core (about
 * 32 MB, no SharedArrayBuffer needed) comes from jsDelivr, pinned, on first use.
 * The browser's HTTP cache keeps it for later visits.
 */

import type { FFmpeg } from '@ffmpeg/ffmpeg'

const CORE_VERSION = '0.12.10'
const CORE_BASE = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`

export type LoadProgress = { loaded: number; total: number }

let instance: Promise<FFmpeg> | null = null

/** Fetch a file into a blob: URL, reporting bytes as they arrive. */
const fetchToBlobUrl = async (url: string, type: string, onBytes: (loaded: number, total: number) => void) => {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`${response.status} ${url}`)
  const total = Number(response.headers.get('content-length')) || 0
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    onBytes(loaded, total)
  }
  return URL.createObjectURL(new Blob(chunks as BlobPart[], { type }))
}

export const loadFFmpeg = (onProgress?: (progress: LoadProgress) => void): Promise<FFmpeg> => {
  if (instance) return instance
  instance = (async () => {
    const { FFmpeg } = await import('@ffmpeg/ffmpeg')
    const progress = { core: [0, 0], wasm: [0, 0] }
    const report = () =>
      onProgress?.({
        loaded: progress.core[0] + progress.wasm[0],
        total: progress.core[1] + progress.wasm[1],
      })
    const [coreURL, wasmURL] = await Promise.all([
      fetchToBlobUrl(`${CORE_BASE}/ffmpeg-core.js`, 'text/javascript', (loaded, total) => {
        progress.core = [loaded, total]
        report()
      }),
      fetchToBlobUrl(`${CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm', (loaded, total) => {
        progress.wasm = [loaded, total]
        report()
      }),
    ])
    const ffmpeg = new FFmpeg()
    await ffmpeg.load({
      // An absolute URL: the class resolves it against its own module URL.
      classWorkerURL: new URL('/vendor/ffmpeg/worker.js', window.location.href).href,
      coreURL,
      wasmURL,
    })
    return ffmpeg
  })()
  // Let a failed load be retried.
  instance.catch(() => {
    instance = null
  })
  return instance
}

/** Forget the instance after `terminate()` (a stopped job), so the next call loads a fresh one. */
export const resetFFmpeg = () => {
  instance = null
}
