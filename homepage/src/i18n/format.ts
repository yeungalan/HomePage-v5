/**
 * Message lookup and interpolation, shared by the server (`translate.ts`,
 * `server.ts`) and the browser (`context.tsx`). It holds no catalogue itself,
 * so importing it doesn't pull any language into a bundle.
 */

export type TranslateVars = Record<string, string | number>

/** Translate function shape, as returned by `useTranslation()`. */
export type TranslateFn = (key: string, vars?: TranslateVars) => string

/** Resolve a dot-path (`a.b.c`) against a nested message object. */
const lookup = (messages: unknown, key: string): string | undefined => {
  const value = key
    .split('.')
    .reduce<unknown>(
      (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
      messages,
    )
  return typeof value === 'string' ? value : undefined
}

const interpolate = (template: string, vars?: TranslateVars): string => {
  if (!vars) return template
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match))
}

/**
 * A `t()` that looks a dot-path key up in each catalogue in turn and falls back
 * to the key itself.
 */
export const createTranslator =
  (...catalogues: unknown[]): TranslateFn =>
  (key, vars) => {
    for (const messages of catalogues) {
      const template = lookup(messages, key)
      if (template !== undefined) return interpolate(template, vars)
    }
    return key
  }
