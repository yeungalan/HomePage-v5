/**
 * The RAW editor's preset library, kept in this browser's localStorage: XMP
 * files the visitor imported and looks they saved from the editor. Each entry
 * keeps the XMP text itself, so it can be exported again unchanged.
 */

import { randomId } from '@/lib/tools/files'

export interface StoredPreset {
  id: string
  name: string
  xmp: string
  /** `import` for uploaded files, `saved` for looks saved in the editor. */
  source: 'import' | 'saved'
  createdAt: string
}

const STORAGE_KEY = 'tools.raw.presets.v1'

export const loadPresets = (): StoredPreset[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is StoredPreset => typeof entry?.id === 'string' && typeof entry?.xmp === 'string')
      : []
  } catch {
    return []
  }
}

export class PresetStorageError extends Error {}

/** Save the whole list; throws PresetStorageError when storage is full or blocked. */
export const savePresets = (presets: StoredPreset[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets))
  } catch (error) {
    throw new PresetStorageError(error instanceof Error ? error.message : String(error))
  }
}

export const createPreset = (name: string, xmp: string, source: StoredPreset['source']): StoredPreset => ({
  id: randomId(),
  name: name.trim() || 'Preset',
  xmp,
  source,
  createdAt: new Date().toISOString(),
})
