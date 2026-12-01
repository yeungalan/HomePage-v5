'use client'

import { useTranslation } from './context'
import type { TranslateVars } from './translate'

/**
 * One translated message, for Server Components. The language is chosen in the
 * browser (see context.tsx), so a server-rendered page can't call `t()` itself:
 * it renders the markup and leaves just the text to this small client leaf.
 */
export const T = ({ k, vars }: { k: string; vars?: TranslateVars }) => useTranslation()(k, vars)
