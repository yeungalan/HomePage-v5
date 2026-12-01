import type { Locale } from '../config'
import { enUS, type Messages } from './en-US'
import { zhHK } from './zh-HK'
import { jaJP } from './ja-JP'
import { enUSTools, type ToolMessages } from './tools/en-US'
import { zhHKTools } from './tools/zh-HK'
import { jaJPTools } from './tools/ja-JP'

export type { Messages, ToolMessages }

/** A locale's whole catalogue: the site's messages plus the small tools' (`tools.*`). */
export type FullMessages = Messages & { tools: ToolMessages }

/**
 * The site's messages without the tools', per locale. The root layout passes
 * the page's one language to the browser (see `providers.tsx`).
 */
export const BASE_MESSAGES: Record<Locale, Messages> = {
  'en-US': enUS,
  'zh-HK': zhHK,
  'ja-JP': jaJP,
}

/**
 * Every catalogue, for server code (pages, metadata, the Markdown versions of
 * pages). The browser never gets this object: each page sends only its own
 * language (see `providers.tsx` and `toolMessages`).
 */
export const MESSAGES: Record<Locale, FullMessages> = {
  'en-US': { ...enUS, tools: enUSTools },
  'zh-HK': { ...zhHK, tools: zhHKTools },
  'ja-JP': { ...jaJP, tools: jaJPTools },
}

/** The tools' own message groups (`recorder`, `raw`…), as opposed to the shared strings. */
type ToolKey = { [K in keyof ToolMessages]: ToolMessages[K] extends string ? never : K }[keyof ToolMessages]

/**
 * The `tools.*` messages one tool page needs in the browser: the strings shared
 * by every tool (Download, Settings…) and that tool's own, in one language.
 */
export const toolMessages = (locale: Locale, key: ToolKey) => {
  const tools = MESSAGES[locale].tools
  const shared = Object.fromEntries(Object.entries(tools).filter(([, value]) => typeof value === 'string'))
  return { tools: { ...shared, [key]: tools[key] } }
}
