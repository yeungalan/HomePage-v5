/**
 * A thin client for LibRaw-Wasm's worker (github.com/ybouane/LibRaw-Wasm).
 *
 * The package's own entry point creates its worker with
 * `new URL('./worker.js', import.meta.url)`, which depends on how the bundler
 * rewrites that URL. Instead the worker files are served as they are from
 * /vendor/libraw-wasm (scripts/copy-vendor.mjs) and this speaks the same small
 * message protocol: `{ id, fn, args }` in, `{ id, out }` or `{ id, error }` out.
 * Calls run one after another, like in the original wrapper.
 */

import type { LibRawSettings, Metadata, RawImageData, ThumbnailImageData } from 'libraw-wasm'

const WORKER_URL = '/vendor/libraw-wasm/worker.js'

const TRANSFERABLE = [Uint8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array]

export class LibRawClient {
  private worker: Worker
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private nextId = 0
  private queue: Promise<unknown> = Promise.resolve()
  private disposed = false

  constructor() {
    this.worker = new Worker(WORKER_URL, { type: 'module' })
    this.worker.onmessage = ({ data }) => {
      const call = this.pending.get(data?.id)
      if (!call) return
      this.pending.delete(data.id)
      if (data.error) call.reject(new Error(data.error))
      else call.resolve(data.out)
    }
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'LibRaw worker failed to start')
      this.pending.forEach((call) => call.reject(error))
      this.pending.clear()
    }
  }

  private run<T>(fn: string, ...args: unknown[]): Promise<T> {
    const call = () =>
      new Promise<T>((resolve, reject) => {
        if (this.disposed) return reject(new Error('LibRaw disposed'))
        const id = this.nextId++
        this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
        const transfer = args
          .filter((arg) => TRANSFERABLE.some((type) => arg instanceof type))
          .map((arg) => (arg as Uint8Array).buffer as ArrayBuffer)
        this.worker.postMessage({ id, fn, args }, transfer)
      })
    const result = this.queue.then(call, call)
    this.queue = result.catch(() => {})
    return result
  }

  /** Decode a RAW file. The buffer is transferred to the worker. */
  open(bytes: Uint8Array, settings: LibRawSettings) {
    return this.run<void>('open', bytes, settings)
  }

  async metadata(full = true): Promise<Metadata | undefined> {
    const meta = await this.run<Metadata | undefined>('metadata', full)
    if (meta && typeof meta.timestamp === 'number') meta.timestamp = new Date((meta.timestamp as number) * 1000)
    return meta
  }

  imageData() {
    return this.run<RawImageData | undefined>('imageData')
  }

  thumbnailData() {
    return this.run<ThumbnailImageData | undefined>('thumbnailData')
  }

  dispose() {
    this.disposed = true
    this.worker.terminate()
    this.pending.forEach((call) => call.reject(new Error('LibRaw disposed')))
    this.pending.clear()
  }
}

/** Pixel data as 16-bit samples, whatever typed array the worker sent. */
export const as16Bit = (image: RawImageData): Uint16Array => {
  const { data } = image
  if (data instanceof Uint16Array) return data
  if (image.bits === 16 && data.byteOffset % 2 === 0) {
    return new Uint16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2))
  }
  // 8-bit output: widen.
  const out = new Uint16Array(data.length)
  for (let i = 0; i < data.length; i++) out[i] = data[i] * 257
  return out
}
