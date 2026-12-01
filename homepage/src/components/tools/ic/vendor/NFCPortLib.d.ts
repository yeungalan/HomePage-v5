/**
 * Types for the parts of Sony's NFC Port Library for WebClient (NFCPortLib.js,
 * from the SDK for NFC Web Client) that the IC card reader uses. The library
 * drives Sony's PaSoRi readers (RC-S300, RC-S380) over WebUSB.
 */

export class NFCPortError extends Error {
  errorType: string | number
}

export class Configuration {
  constructor(ackTimeout: number, receiveTimeout: number, autoBaudRate: boolean, autoDeviceSelect: boolean)
}

export class DetectionOption {
  constructor(
    systemCode: Uint8Array | null,
    timeSlot: number,
    requestSystemCode: boolean,
    requestBaudRate: boolean,
    uid: Uint8Array | null,
  )
}

export class CommunicationOption {}

export class TargetCard {
  idm: ArrayLike<number>
  pmm: ArrayLike<number>
  systemCode: ArrayLike<number> | null
}

export class NFCPortLib {
  deviceName: string | null
  modelName: string | null
  init(config: Configuration): Promise<void>
  open(): Promise<void>
  close(): Promise<void>
  detectCard(type: 'iso18092', option: DetectionOption): Promise<TargetCard>
  communicateThru(command: Uint8Array, timeout: number, option: DetectionOption): Promise<ArrayLike<number>>
}

export function enableDebugLog(enable: boolean): void
