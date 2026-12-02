/**
 * The Cantonese input tool's conversion: romanized Cantonese in, Chinese
 * characters out, like an input method.
 *
 * What was typed is read as a lattice of possible syllables (the letters can
 * often be split more than one way, and a fuzzy spelling can stand for
 * several syllables), then the dictionary is walked along it as a trie keyed
 * by toneless Jyutping. That gives the candidates for the start of the input
 * (words and characters to pick from), and the most likely reading of all of
 * it as a sentence: words chained by how common each is and how likely it is
 * after the word before it (a bigram model, starting from the word already
 * before the input).
 */

import {
  buildSpellingMap,
  type FuzzyOptions,
  type Reading,
  type SchemeChoice,
  type SpellingMap,
} from './romanization'

// ---------------------------------------------------------------------------
// The dictionary

export interface Entry {
  word: string
  /** Jyutping with tones, e.g. `nei5 hou2`. */
  reading: string
  /** The tones alone, e.g. `52`. */
  tones: string
  /** How common it is: 0–61, about 3.5 × ln(uses + 1). */
  score: number
}

interface TrieNode {
  entries: Entry[] | null
  /** Longer words start with this sequence. */
  more: boolean
}

export interface Dictionary {
  /** Toneless Jyutping sequence (`nei hou`) → node. */
  nodes: Map<string, TrieNode>
  /** Every toneless syllable in the dictionary. */
  syllables: Set<string>
  /** A name in letters (an English place name: `mongkok`) → the words it stands for. */
  names: Map<string, string[]>
  /** word → the words likely to follow it → how much likelier (ln). */
  followers: Map<string, Map<string, number>>
}

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SCORE = new Map([...DIGITS].map((digit, index) => [digit, index]))

export const emptyDictionary = (): Dictionary => ({
  nodes: new Map(),
  syllables: new Set(),
  names: new Map(),
  followers: new Map(),
})

/** Words, each followed by one digit (a score), as [word, value][]. */
const scoredWords = (text: string): [string, number][] => {
  const out: [string, number][] = []
  let word = ''
  for (const char of text) {
    const value = SCORE.get(char)
    if (value === undefined) word += char
    else {
      out.push([word, value])
      word = ''
    }
  }
  return out
}

/**
 * Reads public/cantonese-dict.txt or public/cantonese-streets.txt (format in
 * scripts/jyutping-dict.mjs) into `dictionary`.
 */
export const parseDictionary = (text: string, dictionary = emptyDictionary()): Dictionary => {
  const { nodes, syllables, names, followers } = dictionary
  const touched = new Set<TrieNode>()
  const node = (key: string) => {
    let found = nodes.get(key)
    if (!found) nodes.set(key, (found = { entries: null, more: false }))
    return found
  }
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    if (line.startsWith('@')) {
      names.set(line.slice(1, tab), line.slice(tab + 1).split(' '))
      continue
    }
    if (line.startsWith('>')) {
      const next = new Map<string, number>()
      for (const [word, bonus] of scoredWords(line.slice(tab + 1))) next.set(word, bonus / 4)
      followers.set(line.slice(1, tab), next)
      continue
    }
    const reading = line.slice(0, tab)
    const parts = reading.split(' ')
    const bare = parts.map((part) => part.slice(0, -1))
    const tones = parts.map((part) => part.slice(-1)).join('')
    for (const syllable of bare) syllables.add(syllable)
    for (let length = 1; length < bare.length; length++) node(bare.slice(0, length).join(' ')).more = true
    const target = node(bare.join(' '))
    const entries = (target.entries ??= [])
    for (const [word, score] of scoredWords(line.slice(tab + 1))) entries.push({ word, reading, tones, score })
    touched.add(target)
  }
  for (const target of touched) target.entries?.sort((a, b) => b.score - a.score)
  return dictionary
}

// ---------------------------------------------------------------------------
// Reading the input

interface Letter {
  /** Lowercase a–z, or '' for a character that is copied through as it is. */
  char: string
  /** Where it starts in the input. */
  start: number
  /** Where it ends in the input, with any tone number typed after it. */
  end: number
  /** Yale tone mark on it. */
  mark: 'macron' | 'acute' | 'grave' | null
  /** Tone number typed right after it (1–6; Cantonese Pinyin's 7, 8, 9 as 1, 3, 6). */
  tone: number
  /** A space, apostrophe or other separator follows it. */
  boundary: boolean
}

const MARKS: Record<string, Letter['mark']> = { '̄': 'macron', '́': 'acute', '̀': 'grave' }
const TONE_DIGITS: Record<string, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 1, 8: 3, 9: 6 }
const SEPARATOR = /[\s'’`\-_]/

/** The input as letters, with tones, tone marks and separators noted on them. */
const readLetters = (input: string): Letter[] => {
  const letters: Letter[] = []
  for (let index = 0; index < input.length; index++) {
    const char = input[index]
    const last = letters.at(-1)
    const decomposed = char.normalize('NFD')
    const base = decomposed[0].toLowerCase()
    if (base >= 'a' && base <= 'z') {
      const mark = [...decomposed.slice(1)].map((m) => MARKS[m]).find(Boolean) ?? null
      letters.push({ char: base, start: index, end: index + 1, mark, tone: 0, boundary: false })
    } else if (MARKS[char] !== undefined || /\p{M}/u.test(char)) {
      // A combining mark typed separately belongs to the letter before it.
      if (last) {
        last.mark ??= MARKS[char] ?? null
        last.end = index + 1
      }
    } else if (TONE_DIGITS[char] && last?.char && !last.tone && !last.boundary && last.end === index) {
      last.tone = TONE_DIGITS[char]
      last.end = index + 1
    } else if (SEPARATOR.test(char)) {
      if (last) last.boundary = true
    } else {
      if (last) last.boundary = true
      letters.push({ char: '', start: index, end: index + 1, mark: null, tone: 0, boundary: true })
    }
  }
  return letters
}

interface Alt {
  syllable: string
  cost: number
  /** Tone asked for (by a number or a Yale mark), 0 for any. */
  tone: number
  /** Yale low tone (4, 5 or 6) asked for by an h. */
  low: boolean
}

interface Edge {
  /** Letter index after the syllable. */
  to: number
  alts: Alt[]
}

/** Longest spelling of one syllable (Sidney Lau `cheung`, Yale `yeuhng`). */
const MAX_SPELLING = 7
/**
 * Finishing a syllable that's still being typed (the input's last letters), by
 * how many letters it has so far: a lone letter could be almost anything.
 */
const COMPLETION_COST = [0, 0.8, 0.5, 0.3]
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'
const VOWELS = new Set('aeiouy')

/**
 * Spellings one slip away from `text` (a letter left out, typed twice, swapped
 * with the next or wrong) with costs: a doubled letter is the cheapest slip,
 * and a vowel for another vowel is more likely than a random letter. A slip
 * costs more than a common word's edge over a rarer one, so splitting
 * what was typed oddly to reach common words doesn't beat reading it as typed.
 */
const typoNeighbours = (text: string): Map<string, number> => {
  const out = new Map<string, number>()
  const add = (candidate: string, cost: number) => {
    if (candidate !== text && (out.get(candidate) ?? Infinity) > cost) out.set(candidate, cost)
  }
  const n = text.length
  if (n < 2) return out
  // Insertions: a letter was left out.
  for (let i = 0; i <= n; i++) for (const c of LETTERS) add(text.slice(0, i) + c + text.slice(i), 1.5)
  if (n < 3) return out
  for (let i = 0; i < n; i++) {
    // Deletions: a letter too many (cheap when it doubles its neighbour).
    add(text.slice(0, i) + text.slice(i + 1), text[i] === text[i - 1] || text[i] === text[i + 1] ? 0.8 : 1.6)
    // Substitutions: a wrong letter.
    for (const c of LETTERS) {
      if (c !== text[i]) add(text.slice(0, i) + c + text.slice(i + 1), VOWELS.has(c) && VOWELS.has(text[i]) ? 1.3 : 1.6)
    }
    // Transpositions: two letters swapped.
    if (i < n - 1 && text[i] !== text[i + 1]) add(text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2), 1.2)
  }
  return out
}

// ---------------------------------------------------------------------------
// Conversion

export interface Candidate {
  text: string
  /** Jyutping of the words, with tones (`nei5 hou2`); empty for a name typed in letters. */
  reading: string
  /** How much of the input it uses up: picking it removes `input.slice(0, consumed)`. */
  consumed: number
  /** It needed fuzzy matching (a lazy sound, another tone, a typo). */
  fuzzy: boolean
  /** The words it's made of (a sentence has several). */
  words: string[]
}

export interface Conversion {
  /** Places whose name in letters is what was typed (mongkok → 旺角). */
  names: Candidate[]
  /** The most likely reading of the whole input, when it's more than the first candidate. */
  sentence: Candidate | null
  /** Words and characters for the start of the input, best first. */
  candidates: Candidate[]
}

export interface ConvertOptions {
  /** Most candidates to return. */
  limit?: number
  /** Text just before the input: its last word makes the words likely after it come first. */
  context?: string
  /** Words picked before, and how many times: they come first. */
  learned?: ReadonlyMap<string, number>
}

interface Match {
  entry: Entry
  /** Letter index after the word. */
  to: number
  cost: number
}

const MAX_WORD_SYLLABLES = 8
/** Most fuzziness one word may have (costs add up over its syllables). */
const MAX_COST = 3
const NEAR_TONES = new Set(['25', '52', '36', '63', '46', '64'])
/** ln of the dictionary's total uses: a word's probability is uses / total. */
const LN_TOTAL = 19.8
/** Prefer longer words in a sentence: a word beats its characters one by one. */
const WORD_BONUS = 3
/** Each unit of fuzziness costs this much log-probability in a sentence. */
const FUZZY_WEIGHT = 3
/** Passing a letter through as it is, when no reading covers it. */
const LITERAL_COST = 30
/** Letters read at once. */
const MAX_LETTERS = 72
/** Sentences kept at each point of the input while they are built (beam search). */
const BEAM = 8
/** Words tried at each point of a sentence, per place they end. */
const WORDS_PER_STEP = 24
/** How far a word picked before moves up (ln), at most. */
const MAX_LEARNED = 4
/** Shortest typed name that brings up the places it begins (sing → Singapore). */
const MIN_NAME_PREFIX = 4

export class CantoneseEngine {
  private spellings: SpellingMap = new Map()
  private sortedSpellings: string[] = []
  private completions = new Map<string, Reading[]>()
  private fuzzy: FuzzyOptions = { nl: false, ng: false, gw: false, coda: false, vowels: false, tones: false, typos: false }
  /** The settings the spelling map was built for. */
  private configured = ''

  constructor(private dictionary: Dictionary) {}

  /** Build the spelling map for these settings, unless it already is. */
  private configure(choice: SchemeChoice, fuzzy: FuzzyOptions) {
    const key = JSON.stringify([choice, fuzzy])
    if (key === this.configured) return
    this.configured = key
    this.fuzzy = { ...fuzzy }
    this.spellings = buildSpellingMap(this.dictionary.syllables, choice, fuzzy)
    this.sortedSpellings = [...this.spellings.keys()].sort()
    this.completions = new Map()
  }

  /** Readings of the spellings that start with `prefix` (a syllable still being typed). */
  private complete(prefix: string): Reading[] {
    const cached = this.completions.get(prefix)
    if (cached) return cached
    const best = new Map<string, Reading>()
    // The spellings are sorted, so the ones starting with `prefix` are together.
    let low = 0
    let high = this.sortedSpellings.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (this.sortedSpellings[mid] < prefix) low = mid + 1
      else high = mid
    }
    for (let i = low; i < this.sortedSpellings.length && this.sortedSpellings[i].startsWith(prefix); i++) {
      const spelling = this.sortedSpellings[i]
      if (spelling === prefix) continue
      for (const reading of this.spellings.get(spelling)!) {
        if (reading.cost > 0.5) continue
        const key = reading.syllable + (reading.low ? 'h' : '')
        const cost = reading.cost + COMPLETION_COST[Math.min(prefix.length, COMPLETION_COST.length - 1)]
        if ((best.get(key)?.cost ?? Infinity) > cost) best.set(key, { ...reading, cost })
      }
    }
    const readings = [...best.values()]
    this.completions.set(prefix, readings)
    return readings
  }

  /**
   * For each letter, the syllables that can start there and where they end.
   * `open`: the letters run to the end of the input, so the last ones may be a
   * syllable still being typed.
   */
  private lattice(letters: Letter[], open: boolean): Edge[][] {
    const lattice: Edge[][] = letters.map(() => [])
    for (let from = 0; from < letters.length; from++) {
      if (!letters[from].char) continue
      let text = ''
      for (let to = from + 1; to <= letters.length && to - from <= MAX_SPELLING; to++) {
        const letter = letters[to - 1]
        if (!letter.char) break
        text += letter.char
        const mark = letters.slice(from, to).find((l) => l.mark)?.mark ?? null
        const alts = new Map<string, Alt>()
        const add = (reading: Reading, extra: number) => {
          const cost = reading.cost + extra
          if (cost > MAX_COST) return
          const tone =
            letter.tone ||
            (mark === 'macron' ? 1 : mark === 'grave' ? (reading.low ? 4 : 1) : mark === 'acute' ? (reading.low ? 5 : 2) : 0)
          const key = reading.syllable + (reading.low ? 'h' : '')
          if ((alts.get(key)?.cost ?? Infinity) > cost) alts.set(key, { syllable: reading.syllable, cost, tone, low: reading.low })
        }
        const exact = this.spellings.get(text)
        exact?.forEach((reading) => add(reading, 0))
        // A slip of the finger, where what was typed spells nothing (two
        // letters at least: a lone letter one slip from a syllable is noise).
        if (!exact && this.fuzzy.typos && text.length >= 2) {
          for (const [neighbour, cost] of typoNeighbours(text)) this.spellings.get(neighbour)?.forEach((r) => add(r, cost))
        }
        // The input's last letters may be a syllable not finished yet.
        if (open && to === letters.length && !letter.tone && !letter.boundary) {
          for (const reading of this.complete(text)) add(reading, 0)
        }
        if (alts.size) lattice[from].push({ to, alts: [...alts.values()].sort((a, b) => a.cost - b.cost) })
        if (letter.tone || letter.boundary) break
      }
    }
    return lattice
  }

  private toneCost(tone: number, alt: Alt) {
    if (alt.tone) {
      if (tone === alt.tone) return 0
      if (!this.fuzzy.tones) return Infinity
      return NEAR_TONES.has(`${tone}${alt.tone}`) ? 0.3 : 0.9
    }
    if (alt.low && tone < 4) return 0.5
    return 0
  }

  /** The dictionary words that start at letter `start`. */
  private matchesFrom(lattice: Edge[][], start: number): Match[] {
    const matches: Match[] = []
    const path: Alt[] = []
    const walk = (position: number, key: string, cost: number) => {
      for (const edge of lattice[position] ?? []) {
        for (const alt of edge.alts) {
          const nextKey = key ? `${key} ${alt.syllable}` : alt.syllable
          const node = this.dictionary.nodes.get(nextKey)
          if (!node) continue
          const nextCost = cost + alt.cost
          if (nextCost > MAX_COST) continue
          path.push(alt)
          for (const entry of node.entries ?? []) {
            let total = nextCost
            for (let i = 0; i < path.length && total <= MAX_COST; i++) {
              total += this.toneCost(entry.tones.charCodeAt(i) - 48, path[i])
            }
            if (total <= MAX_COST) matches.push({ entry, to: edge.to, cost: total })
          }
          if (node.more && path.length < MAX_WORD_SYLLABLES && edge.to < lattice.length) walk(edge.to, nextKey, nextCost)
          path.pop()
        }
      }
    }
    walk(start, '', 0)
    return matches
  }

  /** The last word of `context` that the dictionary knows as a word with followers. */
  private lastWord(context: string | undefined): string | null {
    if (!context) return null
    const chars = [...context]
    for (let length = Math.min(6, chars.length); length >= 1; length--) {
      const word = chars.slice(chars.length - length).join('')
      if (this.dictionary.followers.has(word)) return word
    }
    return null
  }

  /** Places whose name in letters is `letters`, or starts with it. */
  private namesFor(letters: string, consumed: number): { exact: Candidate[]; partial: Candidate[] } {
    const exact: Candidate[] = []
    const partial: Candidate[] = []
    if (letters.length < 3) return { exact, partial }
    const make = (word: string): Candidate => ({ text: word, reading: '', consumed, fuzzy: false, words: [word] })
    for (const word of this.dictionary.names.get(letters) ?? []) exact.push(make(word))
    if (letters.length >= MIN_NAME_PREFIX) {
      for (const [name, words] of this.dictionary.names) {
        if (name.length > letters.length && name.startsWith(letters)) partial.push(...words.map(make))
        if (partial.length >= 3) break
      }
    }
    return { exact, partial: partial.slice(0, 3) }
  }

  /** `input` read in romanization `choice` with the `fuzzy` matching kinds on. */
  convert(input: string, choice: SchemeChoice, fuzzy: FuzzyOptions, options: ConvertOptions = {}): Conversion {
    const { limit = 200, context, learned } = options
    this.configure(choice, fuzzy)
    let letters = readLetters(input)
    const first = letters.findIndex((letter) => letter.char)
    if (first < 0) return { names: [], candidates: [], sentence: null }
    // A long paste is read a part at a time (cut after a syllable where one
    // can be told apart), so typing stays quick.
    let cutoff = input.length
    if (letters.length > MAX_LETTERS) {
      let cut = MAX_LETTERS
      for (let i = MAX_LETTERS; i > MAX_LETTERS / 2; i--) {
        if (letters[i - 1].boundary || letters[i - 1].tone) {
          cut = i
          break
        }
      }
      cutoff = letters[cut].start
      letters = letters.slice(0, cut)
    }
    const lattice = this.lattice(letters, cutoff === input.length)
    const consumedAt = (to: number) => (to < letters.length ? letters[to].start : cutoff)
    // Characters before the first letter (punctuation, a character typed some
    // other way) go out with whatever is picked first.
    const lead = input.slice(0, letters[first].start).replace(new RegExp(SEPARATOR.source, 'g'), '')
    const previous = this.lastWord(context)
    const followers = this.dictionary.followers
    const pairBonus = (before: string | null, word: string) => (before ? (followers.get(before)?.get(word) ?? 0) : 0)
    const learnedBonus = (word: string) => {
      const times = learned?.get(word)
      return times ? Math.min(MAX_LEARNED, 1.2 * Math.log(1 + times)) : 0
    }

    // How much each word costs in a sentence: −ln of its probability, less a
    // bonus per extra syllable and for words picked before, plus its fuzziness.
    const step = (match: Match) =>
      LN_TOTAL -
      match.entry.score / 3.5 -
      WORD_BONUS * (match.entry.tones.length - 1) +
      FUZZY_WEIGHT * match.cost -
      learnedBonus(match.entry.word)

    // The words starting at each letter, and the best cost of reading
    // everything from each letter to the end (from the back, words on their
    // own): how well a candidate fits the rest of the input.
    const matches: Match[][] = []
    const rest = new Array<number>(letters.length + 1).fill(Infinity)
    rest[letters.length] = 0
    for (let position = letters.length - 1; position >= first; position--) {
      matches[position] = this.matchesFrom(lattice, position)
      // Characters that aren't letters pass through for free; letters that no
      // syllable covers, at a price.
      rest[position] = rest[position + 1] + (letters[position].char ? LITERAL_COST : 0)
      for (const match of matches[position]) rest[position] = Math.min(rest[position], step(match) + rest[match.to])
    }

    // Candidates for the start, by the best sentence each one begins and how
    // likely it is after the text before it. One per word, with its best reading.
    const best = new Map<string, { match: Match; total: number }>()
    for (const match of matches[first]) {
      const total = step(match) - pairBonus(previous, match.entry.word) + rest[match.to]
      const current = best.get(match.entry.word)
      if (!current || current.total > total) best.set(match.entry.word, { match, total })
    }
    const candidates: Candidate[] = [...best.values()]
      .sort((a, b) => a.total - b.total)
      .slice(0, limit)
      .map(({ match }) => ({
        text: lead + match.entry.word,
        reading: match.entry.reading,
        consumed: consumedAt(match.to),
        fuzzy: match.cost > 0,
        words: [match.entry.word],
      }))

    // The sentence: a beam search from the start, each word costing less
    // when it's likely after the one before.
    interface State {
      cost: number
      word: string | null
      match: Match | null
      /** Letter index the last step started at. */
      from: number
      back: State | null
    }
    const beams: Map<string, State>[] = letters.map(() => new Map())
    beams.push(new Map())
    beams[first].set(previous ?? '', { cost: 0, word: previous, match: null, from: -1, back: null })
    const offer = (position: number, state: State) => {
      const key = state.word ?? ''
      const current = beams[position].get(key)
      if (!current || current.cost > state.cost) beams[position].set(key, state)
    }
    for (let position = first; position < letters.length; position++) {
      const states = [...beams[position].values()].sort((a, b) => a.cost - b.cost).slice(0, BEAM)
      if (!states.length) continue
      // The cheapest few words for each place they end.
      const byEnd = new Map<number, { match: Match; cost: number }[]>()
      for (const match of matches[position]) {
        let list = byEnd.get(match.to)
        if (!list) byEnd.set(match.to, (list = []))
        list.push({ match, cost: step(match) })
      }
      const tried: { match: Match; cost: number }[] = []
      for (const list of byEnd.values()) tried.push(...list.sort((a, b) => a.cost - b.cost).slice(0, WORDS_PER_STEP))
      for (const state of states) {
        for (const { match, cost } of tried) {
          const word = match.entry.word
          offer(match.to, {
            cost: state.cost + cost - pairBonus(state.word, word),
            word,
            match,
            from: position,
            back: state,
          })
        }
        offer(position + 1, {
          cost: state.cost + (letters[position].char ? LITERAL_COST : 0),
          word: null,
          match: null,
          from: position,
          back: state,
        })
      }
    }
    const end = [...beams[letters.length].values()].sort((a, b) => a.cost - b.cost)[0]
    const words: { text: string; reading: string; fuzzy: boolean; literal: boolean }[] = []
    for (let state: State | null = end ?? null; state && state.from >= 0; state = state.back) {
      if (state.match) {
        const { entry, cost } = state.match
        words.unshift({ text: entry.word, reading: entry.reading, fuzzy: cost > 0, literal: false })
      } else {
        const letter = letters[state.from]
        words.unshift({ text: input.slice(letter.start, letter.end), reading: '', fuzzy: true, literal: Boolean(letter.char) })
      }
    }
    const sentence: Candidate = {
      text: lead + words.map((word) => word.text).join(''),
      reading: words
        .map((word) => word.reading)
        .filter(Boolean)
        .join(' '),
      consumed: cutoff,
      fuzzy: words.some((word) => word.fuzzy),
      words: words.filter((word) => word.reading).map((word) => word.text),
    }

    // Names typed in letters (Mong Kok, Tokyo): what was typed, letters only.
    const typed = input
      .slice(letters[first].start, cutoff)
      .normalize('NFD')
      .toLowerCase()
      .replace(/[^a-z]/g, '')
    const names = this.namesFor(typed, cutoff)
    // Names that begin with what was typed go after the first two candidates.
    const shown = new Set([...names.exact.map((name) => name.text)])
    const partial = names.partial.filter((name) => !shown.has(name.text))
    const list = candidates.filter((candidate) => !shown.has(candidate.text) || candidate.consumed !== cutoff)
    list.splice(2, 0, ...partial.filter((name) => !list.some((candidate) => candidate.text === name.text)))

    // Only offer the sentence when it reads every letter. When it's one of the
    // candidates (a single word), that candidate goes first instead.
    const unread = words.some((word) => word.literal)
    const same = list.findIndex((candidate) => candidate.text === sentence.text && candidate.consumed === sentence.consumed)
    if (same > 0 && !unread) list.unshift(...list.splice(same, 1))
    const offered = words.length > 0 && !unread && same < 0 && !shown.has(sentence.text)
    return { names: names.exact, candidates: list, sentence: offered ? sentence : null }
  }
}
