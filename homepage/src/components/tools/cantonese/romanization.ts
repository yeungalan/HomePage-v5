/**
 * Cantonese romanization for the Cantonese input tool: how each Jyutping
 * syllable is spelled in the systems people type, and the "lazy" and
 * near-miss pronunciations that should still find it.
 *
 * The dictionary is keyed by Jyutping. Everything typed is turned into
 * Jyutping syllables through a spelling map: spelling → the Jyutping syllables
 * it can stand for, each with a cost (0 for a regular spelling, more for a
 * fuzzy one), so candidates can be ranked by how far they are from what was
 * typed.
 */

/** The romanization systems the tool reads. */
export const SCHEMES = ['jyutping', 'yale', 'cpa', 'lau', 'hk'] as const
export type Scheme = (typeof SCHEMES)[number]
/** A scheme, or `auto`: all of them at once. */
export type SchemeChoice = 'auto' | Scheme
export const SCHEME_CHOICES: SchemeChoice[] = ['auto', ...SCHEMES]

/** Kinds of fuzzy matching, each a setting of its own. */
export const FUZZY_KINDS = ['nl', 'ng', 'gw', 'coda', 'vowels', 'tones', 'typos'] as const
export type FuzzyKind = (typeof FUZZY_KINDS)[number]
export type FuzzyOptions = Record<FuzzyKind, boolean>
export const ALL_FUZZY: FuzzyOptions = { nl: true, ng: true, gw: true, coda: true, vowels: true, tones: true, typos: true }

// Jyutping initials, longest first so `ng` and `gw` win over `n` and `g`.
const INITIALS = ['ng', 'gw', 'kw', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'w', 'z', 'c', 's', 'j']

/** A Jyutping syllable (no tone) as initial and final; syllabic m and ng have no initial. */
export const splitSyllable = (syllable: string): [string, string] => {
  if (syllable === 'm' || syllable === 'ng') return ['', syllable]
  for (const initial of INITIALS) {
    if (syllable.length > initial.length && syllable.startsWith(initial)) return [initial, syllable.slice(initial.length)]
  }
  return ['', syllable]
}

/**
 * Spellings of Jyutping initials and finals in the other systems; anything not
 * listed is spelled as in Jyutping. `|` separates spellings the system allows
 * equally (the Hong Kong government's place and family names aren't consistent).
 */
type Table = Record<string, string>
const SPELLINGS: Record<Scheme, { initials: Table; finals: Table }> = {
  jyutping: { initials: {}, finals: {} },
  // Yale: low tones (4, 5, 6) add an h after the vowel, see `yaleLow`.
  yale: {
    initials: { z: 'j', c: 'ch', j: 'y' },
    finals: { aa: 'a', oe: 'eu', oeng: 'eung', oek: 'euk', oet: 'eut', eoi: 'eui', eon: 'eun', eot: 'eut' },
  },
  // Cantonese Pinyin (the Education Bureau's 教院式), with entering tones 7, 8, 9.
  cpa: {
    initials: { z: 'dz', c: 'ts' },
    finals: { aa: 'a', eoi: 'oey', eon: 'oen', eot: 'oet', yu: 'y', yun: 'yn', yut: 'yt' },
  },
  // Sidney Lau.
  lau: {
    initials: { z: 'j', c: 'ch', j: 'y' },
    finals: {
      aa: 'a',
      o: 'oh',
      ou: 'o',
      oe: 'euh',
      oeng: 'eung',
      oek: 'euk',
      oet: 'eut',
      eoi: 'ui',
      eon: 'un',
      eot: 'ut',
      u: 'oo',
      ui: 'ooi',
      un: 'oon',
      ut: 'oot',
      yu: 'ue',
      yun: 'uen',
      yut: 'uet',
    },
  },
  // The Hong Kong government's spelling of places and family names (Tsim Sha
  // Tsui, Cheung, Kowloon): no tones, b/d/g written p/t/k, and several
  // spellings for many sounds.
  hk: {
    initials: { b: 'p|b', d: 't|d', g: 'k|g', gw: 'kw', z: 'ch|ts|j', c: 'ch|ts', s: 's|sh', j: 'y' },
    finals: {
      aa: 'a|ah',
      aai: 'ai|aai',
      aau: 'au|ow|aau',
      au: 'au|ow',
      ei: 'ei|ee|i',
      o: 'o|oh|aw',
      oi: 'oi|oy',
      ou: 'o|ou',
      oe: 'eu|oe',
      // ong as in Hong Kong (香港).
      oeng: 'eung|ong',
      oek: 'euk',
      oet: 'eut|ut',
      eoi: 'ui|eui',
      eon: 'un|eun',
      eot: 'ut|eut',
      u: 'u|oo',
      ui: 'ui|ooi',
      un: 'un|oon',
      ut: 'ut|oot',
      yu: 'u|ue|yu',
      yun: 'uen|un|yun',
      yut: 'uet|ut|yut',
    },
  },
}

/** Extra Hong Kong spellings of `si`, `zi`, `ci`: Sze, Tsz, Chi. */
const hkExtraFinals = (initial: string, final: string) =>
  final === 'i' && (initial === 'z' || initial === 'c' || initial === 's') ? ['z', 'ze'] : []

const alternatives = (table: Table, key: string) => (table[key] ?? key).split('|')

/** Yale low tone: an h after the vowels, before any final consonant (néih, sihk, leuhng, ngh). */
const yaleLow = (spelling: string) => {
  const coda = /[aeiouy](ng|m|n|p|t|k)$/.exec(spelling)
  if (!coda) return `${spelling}h`
  const at = spelling.length - coda[1].length
  return `${spelling.slice(0, at)}h${spelling.slice(at)}`
}

export interface Spelling {
  text: string
  /** Yale with the low-tone h: only tones 4, 5 and 6. */
  low: boolean
}

/** How `syllable` (Jyutping, no tone) can be spelled in `scheme`. */
export const spellSyllable = (syllable: string, scheme: Scheme): Spelling[] => {
  if (scheme === 'jyutping') return [{ text: syllable, low: false }]
  const [initial, final] = splitSyllable(syllable)
  const { initials, finals } = SPELLINGS[scheme]
  const finalSpellings = [...alternatives(finals, final), ...(scheme === 'hk' ? hkExtraFinals(initial, final) : [])]
  const out: Spelling[] = []
  for (const i of alternatives(initials, initial)) {
    for (const f of finalSpellings) {
      // Initial y before a final that starts with y (Jyutping jyu → Yale yu).
      const text = (i + f).replace(/^yy/, 'y')
      out.push({ text, low: false })
      if (scheme === 'yale') out.push({ text: yaleLow(text), low: true })
    }
  }
  return out
}

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'

/**
 * A Jyutping reading (`nei5 hou2`) written in `scheme`, for showing under a
 * candidate: the first spelling of each syllable with its tone number (Sidney
 * Lau's as superscripts, Cantonese Pinyin's entering tones as 7, 8, 9), and no
 * tones in the Hong Kong spelling.
 */
export const romanize = (jyutping: string, scheme: Scheme): string =>
  jyutping
    .split(' ')
    .map((syllable) => {
      const tone = Number(syllable.at(-1))
      const base = syllable.slice(0, -1)
      if (scheme === 'jyutping') return syllable
      const spelling = spellSyllable(base, scheme)[0].text
      if (scheme === 'hk') return spelling
      if (scheme === 'lau') return spelling + SUPERSCRIPT[tone]
      if (scheme === 'cpa' && /[ptk]$/.test(base)) return spelling + (tone === 1 ? 7 : tone === 3 ? 8 : tone === 6 ? 9 : tone)
      if (scheme === 'yale') return (tone >= 4 ? yaleLow(spelling) : spelling) + tone
      return spelling + tone
    })
    .join(' ')

// ---------------------------------------------------------------------------
// Fuzzy pronunciations

type Variant = [initial: string, final: string, cost: number]

const VOWEL_START = /^[aeiou]/

/**
 * Pronunciations close to `initial` + `final` that someone might type for it,
 * by kind: the common "lazy" sounds of Hong Kong Cantonese (n → l, dropping
 * ng-, gw → g, -ng → -n, -k → -t), and vowels learners mix up. The costs are
 * lower for the direction people actually drift in (saying lei for nei is
 * common; nei for lei much less so).
 */
const RULES: Record<Exclude<FuzzyKind, 'tones' | 'typos'>, (initial: string, final: string) => Variant[]> = {
  nl: (initial, final) => {
    if (initial === 'n') return [['l', final, 0.3]]
    if (initial === 'l') return [['n', final, 0.7]]
    return []
  },
  ng: (initial, final) => {
    const out: Variant[] = []
    if (initial === 'ng') out.push(['', final, 0.3])
    if (initial === '' && VOWEL_START.test(final) && final !== 'ng') out.push(['ng', final, 0.5])
    if (initial === '' && final === 'ng') out.push(['', 'm', 0.3])
    if (initial === '' && final === 'm') out.push(['', 'ng', 0.5])
    return out
  },
  gw: (initial, final) => {
    if (initial === 'gw') return [['g', final, final.startsWith('o') ? 0.2 : 0.4]]
    if (initial === 'kw') return [['k', final, final.startsWith('o') ? 0.2 : 0.4]]
    return []
  },
  coda: (initial, final) => {
    if (final === 'ng' || final === 'm') return []
    if (final.endsWith('ng')) return [[initial, final.slice(0, -1), 0.4]]
    if (final.endsWith('n')) return [[initial, `${final}g`, 0.6]]
    if (final.endsWith('k')) return [[initial, `${final.slice(0, -1)}t`, 0.4]]
    if (final.endsWith('t')) return [[initial, `${final.slice(0, -1)}k`, 0.6]]
    return []
  },
  vowels: (initial, final) => {
    const out: Variant[] = []
    // Long and short a: faan / fan, gaai / gai.
    if (/^aa./.test(final)) out.push([initial, final.slice(1), 0.5])
    else if (/^a[^a]/.test(final)) out.push([initial, `a${final}`, 0.5])
    // o and ou: hou / ho.
    if (final === 'ou') out.push([initial, 'o', 0.6])
    if (final === 'o') out.push([initial, 'ou', 0.6])
    // eo and oe written the wrong way round: seoi / soei, loeng / leong.
    if (final.startsWith('eo')) out.push([initial, `oe${final.slice(2)}`, 0.4])
    if (final.startsWith('oe')) out.push([initial, `eo${final.slice(2)}`, 0.4])
    // eoi said or spelled like ui, and eu for oe.
    if (final === 'eoi') out.push([initial, 'ui', 0.6])
    if (final.startsWith('oe')) out.push([initial, `eu${final.slice(2)}`, 0.6])
    // i and e before k and ng (sik / sek, ging / geng).
    if (final === 'ik' || final === 'ing') out.push([initial, `e${final.slice(1)}`, 0.6])
    if (final === 'ek' || final === 'eng') out.push([initial, `i${final.slice(1)}`, 0.6])
    // The y of yu left out after j: jyu → ju.
    if (initial === 'j' && final.startsWith('yu')) out.push([initial, final.slice(1), 0.4])
    if (initial === '' && final.startsWith('yu')) out.push(['j', final, 0.3])
    return out
  },
}

const MAX_VARIANT_COST = 1

/**
 * `syllable` and the pronunciations within the enabled fuzzy kinds, with their
 * costs: one or two rules applied (ngong → ong → on).
 */
export const syllableVariants = (syllable: string, fuzzy: FuzzyOptions): Map<string, number> => {
  const out = new Map<string, number>([[syllable, 0]])
  const rules = (Object.keys(RULES) as (keyof typeof RULES)[]).filter((kind) => fuzzy[kind]).map((kind) => RULES[kind])
  let frontier: [string, string, number][] = [[...splitSyllable(syllable), 0]]
  for (let round = 0; round < 2 && frontier.length; round++) {
    const next: [string, string, number][] = []
    for (const [initial, final, cost] of frontier) {
      for (const rule of rules) {
        for (const [i, f, c] of rule(initial, final)) {
          const total = cost + c
          const text = i + f
          if (total > MAX_VARIANT_COST || !f || (out.get(text) ?? Infinity) <= total) continue
          out.set(text, total)
          next.push([i, f, total])
        }
      }
    }
    frontier = next
  }
  return out
}

// ---------------------------------------------------------------------------
// The spelling map

export interface Reading {
  /** Jyutping syllable without tone. */
  syllable: string
  cost: number
  /** Spelled with Yale's low-tone h. */
  low: boolean
}

/** Cost of a spelling from another system when typing in `auto`, so Jyutping wins ties. */
const AUTO_COST: Record<Scheme, number> = { jyutping: 0, yale: 0.3, cpa: 0.3, lau: 0.3, hk: 0.5 }

export type SpellingMap = Map<string, Reading[]>

/**
 * Spelling → readings for every syllable in the dictionary, in the chosen
 * system (or all of them) with the enabled fuzzy pronunciations.
 */
export const buildSpellingMap = (syllables: Iterable<string>, choice: SchemeChoice, fuzzy: FuzzyOptions): SpellingMap => {
  const schemes: Scheme[] = choice === 'auto' ? [...SCHEMES] : [choice]
  const best = new Map<string, Map<string, Reading>>()
  for (const syllable of syllables) {
    for (const [variant, variantCost] of syllableVariants(syllable, fuzzy)) {
      for (const scheme of schemes) {
        const schemeCost = choice === 'auto' ? AUTO_COST[scheme] : 0
        for (const { text, low } of spellSyllable(variant, scheme)) {
          const cost = variantCost + schemeCost
          let readings = best.get(text)
          if (!readings) best.set(text, (readings = new Map()))
          const key = `${syllable}${low ? 'h' : ''}`
          const current = readings.get(key)
          if (!current || current.cost > cost) readings.set(key, { syllable, cost, low })
        }
      }
    }
  }
  const map: SpellingMap = new Map()
  for (const [text, readings] of best) map.set(text, [...readings.values()].sort((a, b) => a.cost - b.cost))
  return map
}
