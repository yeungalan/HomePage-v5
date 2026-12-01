/**
 * Reading a transit IC card through a Sony PaSoRi USB reader (RC-S300 or
 * RC-S380) with WebUSB. Sony's NFC Port Library (vendor/NFCPortLib.js) talks
 * to the reader; this sends the FeliCa commands. The library is loaded on
 * first use, so the page doesn't carry it until someone reads a card.
 */

import { blockFromResponse, toHex, type CardDump } from './card'

type Lib = typeof import('./vendor/NFCPortLib.js')
type Port = InstanceType<Lib['NFCPortLib']>
type Option = InstanceType<Lib['DetectionOption']>

/** Usage history (Suica's 0x090F) and commuter passes (0x108F), little-endian. */
const HISTORY_SERVICE = [0x0f, 0x09]
const PASS_SERVICE = [0x8f, 0x10]
const HISTORY_BLOCKS = 20
const PASS_BLOCKS = 3
/** The cards' common system code (0x0003, transit). */
const TRANSIT_SYSTEM = [0x00, 0x03]

export type ReaderErrorCode = 'unsupported' | 'cancelled' | 'busy' | 'noCard' | 'failed'

export class ReaderError extends Error {
  constructor(
    readonly code: ReaderErrorCode,
    message: string = code,
  ) {
    super(message)
  }
}

export const webUsbSupported = () => typeof navigator !== 'undefined' && 'usb' in navigator

/** `navigator.usb`, for its connect and disconnect events (TypeScript's DOM types don't include WebUSB). */
export const usbEvents = () => (navigator as Navigator & { usb: EventTarget }).usb

let libPromise: Promise<Lib> | null = null
/** Loads the reader library; called early so a click doesn't wait for it (the USB chooser needs the click's activation). */
export const preloadReaderLibrary = () => (libPromise ??= import('./vendor/NFCPortLib.js'))

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Read Without Encryption of one block of one service. */
const readCommand = (idm: ArrayLike<number>, service: number[], block: number) => {
  const command = new Uint8Array(16)
  command[0] = 16
  command[1] = 0x06
  command.set(Array.from(idm).slice(0, 8), 2)
  command.set([1, ...service, 1, 0x80, block], 10)
  return command
}

export class IcReader {
  private port: Port | null = null
  private option: Option | null = null
  /** The reader's model, once connected. */
  deviceName: string | null = null

  get connected() {
    return this.port !== null
  }

  /**
   * Opens the reader, asking the browser for it the first time (a USB device
   * chooser). Call it from a click.
   */
  async connect() {
    if (this.port) return
    if (!webUsbSupported()) throw new ReaderError('unsupported')
    const lib = await preloadReaderLibrary()
    const port = new lib.NFCPortLib()
    try {
      await port.init(new lib.Configuration(1000, 1000, true, true))
      await port.open()
    } catch (error) {
      const message = messageOf(error)
      if (/no device selected|NotFoundError/i.test(message)) throw new ReaderError('cancelled', message)
      if (/claim|access denied|in use|SecurityError|NetworkError/i.test(message)) throw new ReaderError('busy', message)
      throw new ReaderError('failed', message)
    }
    this.port = port
    this.option = new lib.DetectionOption(new Uint8Array(TRANSIT_SYSTEM), 0, true, false, null)
    this.deviceName = port.modelName || port.deviceName
  }

  /** Forgets the reader (after it was unplugged, or an error left it in a bad state). */
  async disconnect() {
    const port = this.port
    this.port = null
    this.option = null
    this.deviceName = null
    try {
      await port?.close()
    } catch {
      // Already gone.
    }
  }

  private async detect() {
    try {
      return await this.port!.detectCard('iso18092', this.option!)
    } catch (error) {
      throw new ReaderError('noCard', messageOf(error))
    }
  }

  /**
   * Reads the card on the reader: its history and commuter passes. Each block
   * is read on its own; one that fails is tried again after finding the card
   * again, then left out.
   */
  async read(onProgress?: (done: number, total: number) => void): Promise<CardDump> {
    if (!this.port || !this.option) throw new ReaderError('failed', 'not connected')
    let card = await this.detect()
    const total = HISTORY_BLOCKS + PASS_BLOCKS
    let done = 0

    const readBlock = async (service: number[], block: number) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await this.port!.communicateThru(readCommand(card.idm, service, block), 100, this.option!)
          return blockFromResponse(response)
        } catch {
          if (attempt === 0) card = await this.detect()
        }
      }
      return null
    }

    const history: Uint8Array[] = []
    for (let block = 0; block < HISTORY_BLOCKS; block++) {
      const data = await readBlock(HISTORY_SERVICE, block)
      if (data) history.push(data)
      onProgress?.(++done, total)
    }
    // Cards without a commuter pass may not have the service: errors are expected.
    const passes: Uint8Array[] = []
    for (let block = 0; block < PASS_BLOCKS; block++) {
      const data = await readBlock(PASS_SERVICE, block).catch(() => null)
      if (data) passes.push(data)
      onProgress?.(++done, total)
    }
    if (!history.length) throw new ReaderError('failed', 'The card returned no history. Is it a transit IC card?')
    return { idm: toHex(card.idm), history, passes }
  }
}
