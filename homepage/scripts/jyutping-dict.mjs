// Writes public/cantonese-dict.txt, the dictionary of the Cantonese input tool
// (/projects/tools/cantonese-input), from the Rime Cantonese dictionaries by
// CanCLID (github.com/rime/rime-cantonese, CC BY 4.0):
//
//   jyut6ping3.chars.dict.yaml   characters and their Jyutping readings
//   jyut6ping3.words.dict.yaml   words and their Jyutping
//   essay-cantonese.txt          how often each character and word is used
//
// The output is committed. To update it, download those three files into one
// folder and run:
//   node scripts/jyutping-dict.mjs path/to/rime-cantonese
//
// Format: a header of `#` lines, then one line per pronunciation: the Jyutping
// syllables with tones, joined by spaces, a tab, then the characters or words
// read that way, most used first. Each word is followed by one ASCII character,
// its frequency score (0–61 as 0-9a-zA-Z, about 3.5 × ln(uses + 1)); words are
// Chinese characters only, so the score also marks where the next word starts.
// The tool fetches the file the first time it is opened.

import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = 'public/cantonese-dict.txt'

const input = process.argv[2]
if (!input) {
  console.error('Usage: node scripts/jyutping-dict.mjs path/to/rime-cantonese')
  process.exit(1)
}

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SYLLABLE = /^[a-z]+[1-6]$/
// Han characters only (the few words with Latin letters are left out).
const HAN = /^[\p{Script=Han}〇]+$/u

/** The entries of a Rime dictionary: lines after `...`, tab-separated. */
const rimeEntries = (text) => {
  const lines = text.split(/\r?\n/)
  const start = lines.indexOf('...')
  return lines
    .slice(start + 1)
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('\t'))
}

const essay = new Map()
for (const line of (await readFile(join(input, 'essay-cantonese.txt'), 'utf8')).split(/\r?\n/)) {
  const [word, count] = line.split('\t')
  if (word && count) essay.set(word, Number(count))
}

/** pronunciation → (word → weighted uses) */
const groups = new Map()
const add = (word, jyutping, weight) => {
  if (!HAN.test(word)) return
  const syllables = jyutping.trim().split(/\s+/)
  if ([...word].length !== syllables.length || !syllables.every((s) => SYLLABLE.test(s))) return
  const key = syllables.join(' ')
  let group = groups.get(key)
  if (!group) groups.set(key, (group = new Map()))
  group.set(word, Math.max(group.get(word) ?? 0, weight))
}

/**
 * A reading's share of the word's uses: the dictionaries mark the less common
 * readings of a character with a percentage (0 % for ones the input method
 * shouldn't pick by itself); the others are the usual reading.
 */
const share = (weight) => {
  if (!weight) return 1
  const percent = /^([\d.]+)%$/.exec(weight)
  if (!percent) return 1
  return Math.max(Number(percent[1]) / 100, 0.002)
}

/** character → its readings and their shares */
const charReadings = new Map()
for (const [char, jyutping, weight] of rimeEntries(await readFile(join(input, 'jyut6ping3.chars.dict.yaml'), 'utf8'))) {
  if (!char || !jyutping) continue
  add(char, jyutping, (essay.get(char) ?? 0) * share(weight))
  let readings = charReadings.get(char)
  if (!readings) charReadings.set(char, (readings = []))
  readings.push([jyutping, share(weight)])
}

// Words of the word list the frequency list doesn't have get a small count, so
// they still come before words that aren't in the dictionary at all.
const LISTED_WORD_USES = 100
const listed = new Set()
for (const [word, jyutping, weight] of rimeEntries(await readFile(join(input, 'jyut6ping3.words.dict.yaml'), 'utf8'))) {
  if (!word || !jyutping) continue
  listed.add(word)
  add(word, jyutping, (essay.get(word) ?? LISTED_WORD_USES) * share(weight))
}

// Common words of the frequency list that the word list lacks (你好, 我想…):
// Rime reads them from their characters' readings, and so does this, keeping
// the likely combinations (each character's usual readings, at most 4 per word).
const ESSAY_WORD_MIN_USES = 1000
const MIN_COMBINATION_SHARE = 0.05
for (const [word, uses] of essay) {
  const chars = [...word]
  if (chars.length < 2 || uses < ESSAY_WORD_MIN_USES || listed.has(word) || !HAN.test(word)) continue
  let combinations = [[[], 1]]
  for (const char of chars) {
    const readings = charReadings.get(char)
    if (!readings) {
      combinations = []
      break
    }
    combinations = combinations
      .flatMap(([syllables, weight]) => readings.map(([reading, s]) => [[...syllables, reading], weight * s]))
      .filter(([, weight]) => weight >= MIN_COMBINATION_SHARE)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
  }
  for (const [syllables, weight] of combinations) add(word, syllables.join(' '), uses * weight)
}

const score = (uses) => DIGITS[Math.min(DIGITS.length - 1, Math.round(3.5 * Math.log(uses + 1)))]

const lines = [...groups]
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([key, words]) => {
    const entries = [...words].sort((a, b) => b[1] - a[1]).map(([word, uses]) => word + score(uses))
    return `${key}\t${entries.join('')}`
  })

const header = [
  '# Cantonese dictionary of the Cantonese input tool (/projects/tools/cantonese-input).',
  '# From Rime Cantonese by CanCLID, https://github.com/rime/rime-cantonese, CC BY 4.0',
  '# (https://creativecommons.org/licenses/by/4.0/). Written by scripts/jyutping-dict.mjs.',
]
await writeFile(join(ROOT, OUTPUT), `${[...header, ...lines].join('\n')}\n`)
console.log(`Wrote ${OUTPUT}: ${lines.length} pronunciations, ${[...groups.values()].reduce((n, g) => n + g.size, 0)} entries`)
