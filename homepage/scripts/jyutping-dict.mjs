// Writes the dictionaries of the Cantonese input tool (/projects/tools/cantonese-input):
//
//   public/cantonese-dict.txt     words and characters with their Jyutping and
//                                 frequencies, English names of places, and how
//                                 likely each word is after another
//   public/cantonese-streets.txt  Hong Kong street names (OpenStreetMap, ODbL)
//
// from these sources, downloaded into one folder:
//
//   rime-cantonese/  github.com/rime/rime-cantonese (CanCLID, CC BY 4.0):
//                    jyut6ping3.chars.dict.yaml, jyut6ping3.words.dict.yaml,
//                    essay-cantonese.txt (frequencies), and
//                    jyut6ping3.maps.dict.yaml (street names, ODbL)
//   hkcancor/        the Hong Kong Cantonese Corpus (CC BY 4.0), *.cha, as in
//                    PyCantonese (pypi.org/project/pycantonese, data/hkcancor):
//                    spoken Cantonese split into words, with Jyutping
//   ctcpc/sents.json the Cantonese sentences of the Cantonese-Traditional
//                    Chinese Parallel Corpus (CC0), also in PyCantonese
//   mtr/             mtr_lines_and_stations.csv and light_rail_routes_and_stops.csv
//                    from opendata.mtr.com.hk (MTR Corporation, via DATA.GOV.HK)
//
// and scripts/data/cantonese-places.tsv (Hong Kong places, countries, cities).
//
// The output is committed. To update it:
//   node scripts/jyutping-dict.mjs path/to/sources
//
// How it works: the words and readings come from Rime Cantonese, plus the
// common words of its frequency list and the place names, read from their
// characters' usual readings (as Rime does), and the words of HKCanCor with
// the readings it gives them. CTCPC is split into words with that dictionary.
// A word's frequency mixes the frequency list (mostly written Chinese) with how
// often it appears in CTCPC (written colloquial Cantonese) and HKCanCor (spoken
// Cantonese), so 唔知 and 我哋 rank as people use them. Word pairs that turn
// up together in those two corpora more than chance get a bonus, which the
// tool uses to pick each word of a sentence after the one before it.
//
// Format, after a header of `#` lines:
//   reading line   Jyutping syllables with tones, a tab, then the words read that
//                  way, most used first, each followed by one ASCII character:
//                  its frequency score (0–61 as 0-9a-zA-Z, about 3.5 × ln(uses + 1)).
//                  Words are Chinese characters only, so the score also marks
//                  where the next word starts.
//   @ line         `@name<tab>word word…`: a name typed in letters (an English
//                  place name, lowercase, letters only) and the words it stands for.
//   > line         `>word<tab>` then the words likely to follow it, each with one
//                  character for its bonus (0–61 as above, in quarter units of
//                  ln(how much likelier than its frequency alone)).

import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = 'public/cantonese-dict.txt'
const STREETS_OUTPUT = 'public/cantonese-streets.txt'
const PLACES = 'scripts/data/cantonese-places.tsv'

const input = process.argv[2]
if (!input) {
  console.error('Usage: node scripts/jyutping-dict.mjs path/to/sources')
  process.exit(1)
}
const source = (...parts) => join(input, ...parts)

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SYLLABLE = /^[a-z]+[1-6]$/
// Han characters only (the few words with Latin letters are left out).
const HAN = /^[\p{Script=Han}〇]+$/u
const HAN_RUN = /[\p{Script=Han}〇]+/gu

/** The entries of a Rime dictionary: lines after `...`, tab-separated. */
const rimeEntries = (text) => {
  const lines = text.split(/\r?\n/)
  const start = lines.indexOf('...')
  return lines
    .slice(start + 1)
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('\t'))
}

/**
 * A reading's share of the word's uses: the dictionaries mark the less common
 * readings of a character with a percentage (0 % for ones the input method
 * shouldn't pick by itself); the others are the usual reading.
 */
const share = (weight) => {
  const percent = /^([\d.]+)%$/.exec(weight ?? '')
  return percent ? Math.max(Number(percent[1]) / 100, 0.002) : 1
}

// ---------------------------------------------------------------------------
// Words and readings

const essay = new Map()
for (const line of (await readFile(source('rime-cantonese', 'essay-cantonese.txt'), 'utf8')).split(/\r?\n/)) {
  const [word, count] = line.split('\t')
  if (word && count) essay.set(word, Number(count))
}

/** word → (reading → share of the word's uses) */
const entries = new Map()
const add = (word, reading, weight) => {
  if (!HAN.test(word)) return false
  const syllables = reading.trim().split(/\s+/)
  if ([...word].length !== syllables.length || !syllables.every((s) => SYLLABLE.test(s))) return false
  const key = syllables.join(' ')
  let readings = entries.get(word)
  if (!readings) entries.set(word, (readings = new Map()))
  readings.set(key, Math.max(readings.get(key) ?? 0, weight))
  return true
}

/** character → [reading, share][] */
const charReadings = new Map()
for (const [char, reading, weight] of rimeEntries(await readFile(source('rime-cantonese', 'jyut6ping3.chars.dict.yaml'), 'utf8'))) {
  if (!char || !reading || !add(char, reading, share(weight))) continue
  let readings = charReadings.get(char)
  if (!readings) charReadings.set(char, (readings = []))
  readings.push([reading, share(weight)])
}

/**
 * A word's likely readings from its characters (each character's usual
 * readings, at most 4 combinations), with their shares.
 */
const readFromCharacters = (word) => {
  let combinations = [[[], 1]]
  for (const char of word) {
    const readings = charReadings.get(char)
    if (!readings) return []
    combinations = combinations
      .flatMap(([syllables, weight]) => readings.map(([reading, s]) => [[...syllables, reading], weight * s]))
      .filter(([, weight]) => weight >= 0.05)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
  }
  return combinations.map(([syllables, weight]) => [syllables.join(' '), weight])
}

// Words of the word list: their frequency comes from the corpora, or a small
// count when none of them has it, so they still come before unlisted words.
const LISTED_WORD_USES = 100
const listed = new Set()
for (const [word, reading, weight] of rimeEntries(await readFile(source('rime-cantonese', 'jyut6ping3.words.dict.yaml'), 'utf8'))) {
  if (word && reading && add(word, reading, share(weight))) listed.add(word)
}

// Common words of the frequency list that the word list lacks (你好, 我想…).
const ESSAY_WORD_MIN_USES = 1000
for (const [word, uses] of essay) {
  if ([...word].length < 2 || uses < ESSAY_WORD_MIN_USES || entries.has(word) || !HAN.test(word)) continue
  for (const [reading, weight] of readFromCharacters(word)) add(word, reading, weight)
}

// HKCanCor: utterances (`*XXA:` lines) split into words, and their readings
// (`%mor:` lines, `pos|jyutping` per word, the syllables run together).
/** word → (reading → times) */
const spoken = new Map()
/** The utterances, as runs of Chinese words between punctuation. */
const spokenRuns = []
const hkcancor = (await readdir(source('hkcancor'))).filter((name) => name.endsWith('.cha'))
for (const name of hkcancor) {
  // Tiers can wrap onto lines that start with a tab.
  const tiers = (await readFile(source('hkcancor', name), 'utf8')).replace(/\r?\n\t/g, ' ').split(/\r?\n/)
  for (let i = 0; i < tiers.length - 1; i++) {
    if (!tiers[i].startsWith('*') || !tiers[i + 1].startsWith('%mor:')) continue
    const words = tiers[i].slice(tiers[i].indexOf(':') + 1).trim().split(/\s+/)
    const morphs = tiers[i + 1].slice(5).trim().split(/\s+/)
    if (words.length !== morphs.length) continue
    let run = []
    words.forEach((word, index) => {
      const reading = (morphs[index].split('|')[1] ?? '').match(/[a-z]+[1-6]/g)?.join(' ')
      if (!HAN.test(word) || !reading) {
        if (run.length) spokenRuns.push(run)
        run = []
        return
      }
      if (add(word, reading, 1)) {
        let readings = spoken.get(word)
        if (!readings) spoken.set(word, (readings = new Map()))
        readings.set(reading, (readings.get(reading) ?? 0) + 1)
        run.push(word)
      }
    })
    if (run.length) spokenRuns.push(run)
  }
}

// Place names, and the names in letters that find them.
/** name in letters → words */
const aliases = new Map()
const PLACE_USES = 3000
const places = new Set()
const addPlace = (word, names) => {
  if (!HAN.test(word)) return
  if (!entries.has(word)) for (const [reading, weight] of readFromCharacters(word)) add(word, reading, weight)
  if (!entries.has(word)) return
  places.add(word)
  for (const name of names) {
    const key = name
      .normalize('NFD')
      .toLowerCase()
      .replace(/[^a-z]/g, '')
    if (key.length < 3) continue
    let words = aliases.get(key)
    if (!words) aliases.set(key, (words = []))
    if (!words.includes(word)) words.push(word)
  }
}
for (const line of (await readFile(join(ROOT, PLACES), 'utf8')).split(/\r?\n/)) {
  if (!line || line.startsWith('#')) continue
  const [word, names = ''] = line.split('\t')
  addPlace(word.trim(), names.split('|').filter(Boolean))
}
const csvRows = (text) =>
  text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .slice(1)
    .map((row) => row.split(',').map((field) => field.replace(/^"|"$/g, '').trim()))
for (const name of ['mtr_lines_and_stations.csv', 'light_rail_routes_and_stops.csv']) {
  for (const fields of csvRows(await readFile(source('mtr', name), 'utf8'))) {
    if (fields.length >= 6 && fields[4]) addPlace(fields[4], [fields[5]])
  }
}

// ---------------------------------------------------------------------------
// CTCPC, split into words

const LN_TOTAL = Math.log([...essay.values()].reduce((sum, n) => sum + n, 0))
const WORD_BONUS = 3
const MAX_WORD = 8
/** −ln probability of each word for splitting text, longer words preferred. */
const splitCost = new Map()
for (const [word] of entries) {
  const uses = essay.get(word) ?? (listed.has(word) || places.has(word) ? LISTED_WORD_USES : 10)
  splitCost.set(word, LN_TOTAL - Math.log(uses + 1) - WORD_BONUS * ([...word].length - 1))
}
/** Chinese text as words: the cheapest split (a character the dictionary lacks is a word of its own). */
const split = (run) => {
  const chars = [...run]
  const cost = [0]
  const back = [0]
  for (let end = 1; end <= chars.length; end++) {
    cost[end] = Infinity
    for (let length = 1; length <= MAX_WORD && length <= end; length++) {
      const word = chars.slice(end - length, end).join('')
      const step = splitCost.get(word) ?? (length === 1 ? 30 : undefined)
      if (step !== undefined && cost[end - length] + step < cost[end]) {
        cost[end] = cost[end - length] + step
        back[end] = end - length
      }
    }
  }
  const words = []
  for (let end = chars.length; end > 0; end = back[end]) words.unshift(chars.slice(back[end], end).join(''))
  return words
}

/** word → times in the corpora */
const corpusCounts = new Map()
/** "first\tsecond" → times one follows the other */
const pairCounts = new Map()
const countRun = (words) => {
  words.forEach((word, index) => {
    corpusCounts.set(word, (corpusCounts.get(word) ?? 0) + 1)
    if (index) {
      const pair = `${words[index - 1]}\t${word}`
      pairCounts.set(pair, (pairCounts.get(pair) ?? 0) + 1)
    }
  })
}
// A long word or set phrase also counts, partly, for the words inside it
// (屌你老母 for 屌你), which the split never shows on their own.
const PART_CREDIT = 0.3
const written = new Map()
const credit = (word, amount) => written.set(word, (written.get(word) ?? 0) + amount)
for (const sentence of JSON.parse(await readFile(source('ctcpc', 'sents.json'), 'utf8'))) {
  for (const run of sentence.match(HAN_RUN) ?? []) {
    const words = split(run)
    for (const word of words) {
      credit(word, 1)
      const chars = [...word]
      for (let from = 0; chars.length >= 3 && from < chars.length; from++) {
        for (let to = from + 2; to <= chars.length; to++) {
          const part = chars.slice(from, to).join('')
          if (part !== word && entries.has(part)) credit(part, PART_CREDIT)
        }
      }
    }
    countRun(words)
  }
}
for (const run of spokenRuns) countRun(run)

// ---------------------------------------------------------------------------
// Frequencies

const sum = (values) => [...values].reduce((total, n) => total + n, 0)
const essayTotal = Math.exp(LN_TOTAL)
// The colloquial corpora count as much as the frequency list (mostly written
// Chinese) in all: CTCPC as much, HKCanCor (smaller) a little less.
const writtenScale = essayTotal / sum(written.values())
const spokenTotal = sum([...spoken.values()].map((readings) => sum(readings.values())))
const spokenScale = (0.7 * essayTotal) / spokenTotal

const score = (uses) => DIGITS[Math.min(DIGITS.length - 1, Math.round(3.5 * Math.log(uses + 1)))]

/** pronunciation → (word → uses) */
const groups = new Map()
for (const [word, readings] of entries) {
  const base = (essay.get(word) ?? 0) + (written.get(word) ?? 0) * writtenScale
  const floor = places.has(word) ? PLACE_USES : listed.has(word) ? LISTED_WORD_USES : 0
  for (const [reading, weight] of readings) {
    const uses = Math.max(weight * base, weight * floor) + (spoken.get(word)?.get(reading) ?? 0) * spokenScale
    let group = groups.get(reading)
    if (!group) groups.set(reading, (group = new Map()))
    group.set(word, uses)
  }
}

const readingLines = [...groups]
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([reading, words]) => {
    const list = [...words].sort((a, b) => b[1] - a[1]).map(([word, uses]) => word + score(uses))
    return `${reading}\t${list.join('')}`
  })

// Word pairs: how much likelier the second word is after the first than on its
// own, smoothed (70 % the pair's own estimate, 30 % the word's frequency).
const MIN_PAIR = 3
const MIN_BONUS = 0.75
const corpusTotal = sum(corpusCounts.values())
/** first → [second, bonus][] */
const followers = new Map()
let pairs = 0
for (const [pair, count] of pairCounts) {
  if (count < MIN_PAIR) continue
  const [first, second] = pair.split('\t')
  const alone = corpusCounts.get(second) / corpusTotal
  const together = count / corpusCounts.get(first)
  const bonus = Math.log((0.7 * together + 0.3 * alone) / alone)
  if (bonus < MIN_BONUS) continue
  let list = followers.get(first)
  if (!list) followers.set(first, (list = []))
  list.push([second, Math.min(DIGITS.length - 1, Math.round(bonus * 4))])
  pairs++
}
const pairLines = [...followers]
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([first, list]) => `>${first}\t${list.map(([second, q]) => second + DIGITS[q]).join('')}`)

const aliasLines = [...aliases]
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([name, words]) => `@${name}\t${words.join(' ')}`)

const header = [
  '# Dictionary of the Cantonese input tool (/projects/tools/cantonese-input), written by scripts/jyutping-dict.mjs.',
  '# Words, readings and frequencies: Rime Cantonese by CanCLID, https://github.com/rime/rime-cantonese, CC BY 4.0.',
  '# Frequencies and word pairs also from the Hong Kong Cantonese Corpus (HKCanCor, CC BY 4.0) and the',
  '# Cantonese-Traditional Chinese Parallel Corpus (CC0), as distributed with PyCantonese.',
  '# Station names: MTR Corporation open data, via DATA.GOV.HK.',
]
await writeFile(join(ROOT, OUTPUT), `${[...header, ...readingLines, ...aliasLines, ...pairLines].join('\n')}\n`)
console.log(
  `Wrote ${OUTPUT}: ${readingLines.length} pronunciations, ${sum([...groups.values()].map((g) => g.size))} entries, ` +
    `${aliasLines.length} names in letters, ${pairs} word pairs`,
)

// ---------------------------------------------------------------------------
// Street names (a separate file: OpenStreetMap data is under the ODbL)

const STREET_USES = 300
const streetGroups = new Map()
const streetsText = await readFile(source('rime-cantonese', 'jyut6ping3.maps.dict.yaml'), 'utf8')
let streets = 0
for (const [name] of rimeEntries(streetsText)) {
  if (!name || entries.has(name) || !HAN.test(name)) continue
  const readings = readFromCharacters(name)
  if (!readings.length) continue
  streets++
  for (const [reading, weight] of readings) {
    let group = streetGroups.get(reading)
    if (!group) streetGroups.set(reading, (group = new Map()))
    group.set(name, weight * STREET_USES)
  }
}
const streetLines = [...streetGroups]
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([reading, words]) => `${reading}\t${[...words].map(([word, uses]) => word + score(uses)).join('')}`)
const streetHeader = [
  '# Hong Kong street names for the Cantonese input tool, written by scripts/jyutping-dict.mjs from the street list',
  '# of Rime Cantonese (jyut6ping3.maps), readings from its characters. Data © OpenStreetMap contributors,',
  '# licensed under the Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/',
]
await writeFile(join(ROOT, STREETS_OUTPUT), `${[...streetHeader, ...streetLines].join('\n')}\n`)
console.log(`Wrote ${STREETS_OUTPUT}: ${streets} street names`)
