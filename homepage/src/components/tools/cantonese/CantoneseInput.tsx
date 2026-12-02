'use client'

import { Icon } from '@/components/Icon'
import type { ChangeEvent, KeyboardEvent } from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { Checkbox, Field, Notice, ProgressBar, Segmented, Select, ToolButton, ToolPanel } from '../ui'
import { CantoneseEngine, parseDictionary, type Candidate } from './engine'
import { ALL_FUZZY, FUZZY_KINDS, SCHEME_CHOICES, type FuzzyOptions, type SchemeChoice } from './romanization'

/**
 * Cantonese input, as an input method in a text box: type romanized Cantonese
 * (Jyutping, Yale, Cantonese Pinyin, Sidney Lau or Hong Kong spelling) straight
 * into the text, and a candidate window pops up at the letters, like the input
 * methods of Windows and macOS: Space or a number picks, the arrows move,
 * - and = turn the page, Enter keeps the letters, Esc drops them, and a tap of
 * Shift switches between Chinese and English.
 *
 * The letters being typed (the composition) are ordinary text in the textarea,
 * so phone keyboards work as they do anywhere; a copy of the text behind it
 * underlines them and gives the candidate window its position. The dictionary
 * (public/cantonese-dict.txt, from Rime Cantonese) is fetched when the page
 * opens, Hong Kong's street names (public/cantonese-streets.txt) after it.
 * Words picked are remembered in this browser and come first next time.
 * Everything runs in the browser.
 */

const SETTINGS_KEY = 'tools.cantonese.settings.v2'
const LEARNED_KEY = 'tools.cantonese.learned.v1'
const DICTIONARY_URL = '/cantonese-dict.txt'
const STREETS_URL = '/cantonese-streets.txt'
/** Words remembered at most (the most picked are kept). */
const MAX_LEARNED = 3000
/** Candidates on a page of the candidate window (picked with 1–9). */
const PAGE = 9

interface Settings {
  scheme: SchemeChoice
  fuzzy: FuzzyOptions
  /** What the number keys do while composing: pick a candidate, or type a tone. */
  numberKeys: 'pick' | 'tones'
  /** , . ? ! and the like go in as ，。？！. */
  fullWidth: boolean
}

const DEFAULT_SETTINGS: Settings = { scheme: 'auto', fuzzy: ALL_FUZZY, numberKeys: 'pick', fullWidth: true }

const loadSettings = (): Settings => {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
    if (!saved || typeof saved !== 'object') return DEFAULT_SETTINGS
    const fuzzy = { ...ALL_FUZZY }
    for (const kind of FUZZY_KINDS) if (typeof saved.fuzzy?.[kind] === 'boolean') fuzzy[kind] = saved.fuzzy[kind]
    return {
      scheme: SCHEME_CHOICES.includes(saved.scheme) ? saved.scheme : DEFAULT_SETTINGS.scheme,
      fuzzy,
      numberKeys: saved.numberKeys === 'tones' ? 'tones' : 'pick',
      fullWidth: typeof saved.fullWidth === 'boolean' ? saved.fullWidth : DEFAULT_SETTINGS.fullWidth,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

/** Words picked before (word → times), from this browser. */
const loadLearned = (): Map<string, number> => {
  try {
    const saved = JSON.parse(localStorage.getItem(LEARNED_KEY) ?? '{}')
    return new Map(Object.entries(saved ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === 'number'))
  } catch {
    return new Map()
  }
}

/** Punctuation typed in Chinese mode, and the full-width mark it becomes. */
const PUNCTUATION: Record<string, string> = {
  ',': '，',
  '.': '。',
  '?': '？',
  '!': '！',
  ':': '：',
  ';': '；',
  '(': '（',
  ')': '）',
  '[': '「',
  ']': '」',
  '{': '『',
  '}': '』',
  '<': '《',
  '>': '》',
  '~': '～',
  '\\': '、',
}
const FULL_WIDTH = new Set('，。？！：；（）「」『』《》～、…—·')
const isPunctuation = (char: string) => char in PUNCTUATION || FULL_WIDTH.has(char)

/** Letters that start a composition: plain lowercase (Shift+letter types a capital, as in other input methods). */
const STARTS_COMPOSITION = /^[a-z]$/
/** What a composition can hold: letters (with Yale tone marks), tone numbers and ' between syllables. */
const COMPOSITION = /^[a-zA-ZÀ-ɏ][a-zA-ZÀ-ɏ̀-ͯ1-9']*$/
const LETTER = /[a-zA-ZÀ-ɏ]/

/**
 * The composition: the letters from `start` up to the caret, as long as the
 * caret is at their end and nothing else got in between.
 */
const readComposition = (text: string, caret: number, start: number | null) => {
  if (start === null || caret <= start || caret > text.length) return ''
  const letters = text.slice(start, caret)
  if (!COMPOSITION.test(letters) || LETTER.test(text[caret] ?? '')) return ''
  return letters
}

/**
 * All of `text` converted: a typed name, the sentence reading, or the first
 * candidate again and again. `context` is the text before it.
 */
const convertAll = (
  engine: CantoneseEngine,
  text: string,
  { scheme, fuzzy }: Settings,
  context: string,
  learned: ReadonlyMap<string, number>,
) => {
  let out = ''
  let rest = text
  for (let guard = 0; rest.replace(/'/g, '').trim() && guard < 200; guard++) {
    const { names, sentence, candidates } = engine.convert(rest, scheme, fuzzy, {
      limit: 1,
      context: context + out,
      learned,
    })
    const pick = names[0] ?? sentence ?? candidates[0]
    if (!pick) return out + rest
    out += pick.text
    rest = rest.slice(pick.consumed)
  }
  return out
}

type Status = 'loading' | 'ready' | 'error'
type Choice = Candidate & { sentence?: boolean }

export const CantoneseInput = () => {
  const t = useTranslation()
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [status, setStatus] = useState<Status>('loading')
  const [engine, setEngine] = useState<CantoneseEngine | null>(null)
  // Set once the street names are in the dictionary too, so candidates are redone.
  const [streets, setStreets] = useState(false)
  const [learned, setLearned] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [attempt, setAttempt] = useState(0)
  const [text, setText] = useState('')
  const [caret, setCaret] = useState(0)
  /** Where the composition starts in the text, while there is one. */
  const [start, setStart] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  const [chinese, setChinese] = useState(true)
  const [highlight, setHighlight] = useState(0)
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const markRef = useRef<HTMLElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  /** Caret to put back after the text is replaced. */
  const pendingCaret = useRef<number | null>(null)
  /** Shift went down and nothing else was pressed with it (a tap switches language). */
  const shiftTap = useRef(false)

  useEffect(() => {
    setSettings(loadSettings())
    setLearned(loadLearned())
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    } catch {}
  }, [settings, loaded])

  useEffect(() => {
    if (!loaded) return
    try {
      if (learned.size) localStorage.setItem(LEARNED_KEY, JSON.stringify(Object.fromEntries(learned)))
      else localStorage.removeItem(LEARNED_KEY)
    } catch {}
  }, [learned, loaded])

  // Fetch and read the dictionary.
  useEffect(() => {
    const controller = new AbortController()
    fetch(DICTIONARY_URL, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.text()
      })
      .then((body) => {
        if (controller.signal.aborted) return
        const dictionary = parseDictionary(body)
        setEngine(new CantoneseEngine(dictionary))
        setStatus('ready')
        // Street names next; the tool works without them.
        fetch(STREETS_URL, { signal: controller.signal })
          .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
          .then((streetText) => {
            parseDictionary(streetText, dictionary)
            setStreets(true)
          })
          .catch(() => {})
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    if (!copyState) return
    const timer = setTimeout(() => setCopyState(null), 2500)
    return () => clearTimeout(timer)
  }, [copyState])

  const composition = chinese ? readComposition(text, caret, start) : ''
  // The text just before the composition: its last word helps guess the next.
  const context = start !== null && composition ? text.slice(Math.max(0, start - 8), start) : ''
  const conversion = useMemo(
    () =>
      engine && composition
        ? engine.convert(composition, settings.scheme, settings.fuzzy, { context, learned })
        : null,
    // `streets` stands for the street names joining the dictionary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, composition, settings.scheme, settings.fuzzy, context, learned, streets],
  )
  const choices: Choice[] = useMemo(
    () =>
      conversion
        ? [
            ...conversion.names,
            ...(conversion.sentence ? [{ ...conversion.sentence, sentence: true }] : []),
            ...conversion.candidates,
          ]
        : [],
    [conversion],
  )
  const active = Math.min(highlight, Math.max(0, choices.length - 1))
  const pageStart = Math.floor(active / PAGE) * PAGE
  const pageCount = Math.max(1, Math.ceil(choices.length / PAGE))
  const shown = choices.slice(pageStart, pageStart + PAGE)
  const showBox = focused && Boolean(composition)

  /** Replace `from`–`to` with `insert`, and carry on composing `rest` after it if there is any. */
  const replace = (from: number, to: number, insert: string, rest = '') => {
    const next = text.slice(0, from) + insert + rest + text.slice(to)
    const nextCaret = from + insert.length + rest.length
    setText(next)
    setCaret(nextCaret)
    setStart(rest ? from + insert.length : null)
    setHighlight(0)
    pendingCaret.current = nextCaret
  }

  /** Remember the words picked, so they come first next time. */
  const learn = (words: string[]) =>
    setLearned((current) => {
      const next = new Map(current)
      for (const word of words) next.set(word, (next.get(word) ?? 0) + 1)
      if (next.size <= MAX_LEARNED) return next
      return new Map([...next].sort((a, b) => b[1] - a[1]).slice(0, MAX_LEARNED))
    })

  const pick = (choice: Choice | undefined) => {
    if (!choice || start === null) return
    learn(choice.words)
    // What the candidate didn't use stays as the composition (less any ').
    const rest = composition.slice(choice.consumed).replace(/^'+/, '')
    replace(start, start + composition.length, choice.text, rest)
  }

  /** Commit the whole composition (its best reading), then `after`. */
  const commitAll = (after: string) => {
    if (start === null) return
    const converted = engine ? convertAll(engine, composition, settings, context, learned) : composition
    replace(start, start + composition.length, converted + after)
  }

  const punctuation = (char: string) => (settings.fullWidth ? (PUNCTUATION[char] ?? char) : char)

  /** Keys handled while composing; true when the key was used up. */
  const composingKey = (key: string): boolean => {
    if (key === ' ') {
      if (!choices.length) {
        setStart(null)
        return false
      }
      pick(choices[active])
      return true
    }
    if (/^[1-9]$/.test(key) && settings.numberKeys === 'pick') {
      pick(choices[pageStart + Number(key) - 1])
      return true
    }
    if (isPunctuation(key)) {
      commitAll(punctuation(key))
      return true
    }
    return false
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    shiftTap.current = event.key === 'Shift' && !event.repeat
    if (!chinese || event.ctrlKey || event.metaKey || event.altKey) return
    if (composition) {
      const move = (to: number) => {
        event.preventDefault()
        if (choices.length) setHighlight(Math.min(choices.length - 1, Math.max(0, to)))
      }
      switch (event.key) {
        case 'Enter':
          // Keep the letters as they are.
          event.preventDefault()
          setStart(null)
          return
        case 'Escape':
          event.preventDefault()
          if (start !== null) replace(start, start + composition.length, '')
          return
        case 'ArrowRight':
        case 'ArrowDown':
          return move(active + 1)
        case 'ArrowLeft':
        case 'ArrowUp':
          return move(active - 1)
        case 'PageDown':
        case '=':
          return move(pageStart + PAGE)
        case 'PageUp':
        case '-':
          return move(pageStart - PAGE)
      }
      if (composingKey(event.key)) event.preventDefault()
      return
    }
    if (isPunctuation(event.key) && punctuation(event.key) !== event.key) {
      event.preventDefault()
      const area = event.currentTarget
      replace(area.selectionStart, area.selectionEnd, punctuation(event.key))
    }
  }

  const onKeyUp = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Shift' && shiftTap.current) {
      setChinese((value) => !value)
      setStart(null)
    }
    shiftTap.current = false
  }

  const onChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const area = event.target
    const value = area.value
    const position = area.selectionEnd
    // Phone keyboards don't say which key was pressed, so a single character
    // typed is worked out from the text: Space, a number or punctuation while
    // composing does what the key would.
    const typedOne =
      value.length === text.length + 1 && value.slice(0, position - 1) + value.slice(position) === text
    const char = typedOne ? value[position - 1] : ''
    if (chinese && char) {
      if (composition && composingKey(char)) return
      if (!composition && isPunctuation(char) && punctuation(char) !== char) {
        replace(position - 1, position - 1, punctuation(char))
        return
      }
    }
    setText(value)
    setCaret(position)
    if (!composition) {
      // A letter right after a Latin letter carries on that word (Hi, or
      // letters kept with Enter) instead of starting a composition.
      const startsHere = chinese && STARTS_COMPOSITION.test(char) && !/[A-Za-z]/.test(value[position - 2] ?? '')
      setStart(startsHere ? position - 1 : null)
      setHighlight(0)
    } else if (value !== text) setHighlight(0)
  }

  const onSelect = () => {
    const area = areaRef.current
    if (!area) return
    if (area.selectionStart !== area.selectionEnd) setStart(null)
    setCaret(area.selectionEnd)
  }

  // Put the caret back after replacing text, keep the copy behind the textarea
  // lined up with it, and move the candidate window to the composition.
  useLayoutEffect(() => {
    const area = areaRef.current
    const backdrop = backdropRef.current
    if (!area || !backdrop) return
    if (pendingCaret.current !== null) {
      area.setSelectionRange(pendingCaret.current, pendingCaret.current)
      pendingCaret.current = null
    }
    // A scrollbar narrows the textarea's text; the copy must wrap the same.
    backdrop.style.paddingRight = `calc(1rem + ${area.offsetWidth - area.clientWidth}px)`
    backdrop.scrollTop = area.scrollTop
    const box = boxRef.current
    const mark = markRef.current
    const wrapper = wrapperRef.current
    if (!box || !mark || !wrapper) return
    const lineTop = mark.offsetTop - area.scrollTop
    let top = lineTop + mark.offsetHeight + 6
    const left = Math.max(0, Math.min(mark.offsetLeft - 8, wrapper.clientWidth - box.offsetWidth))
    // Open above the letters when there's no room below (a phone's keyboard).
    const viewport = window.visualViewport?.height ?? window.innerHeight
    const wrapperTop = wrapper.getBoundingClientRect().top
    if (wrapperTop + top + box.offsetHeight > viewport - 8 && wrapperTop + lineTop - box.offsetHeight - 6 > 0) {
      top = lineTop - box.offsetHeight - 6
    }
    box.style.transform = `translate(${left}px, ${top}px)`
  })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopyState('copied')
    } catch {
      // Older browsers, or no clipboard permission: select it for the user.
      areaRef.current?.select()
      try {
        setCopyState(document.execCommand('copy') ? 'copied' : 'failed')
      } catch {
        setCopyState('failed')
      }
    }
  }

  const setFuzzy = (kind: (typeof FUZZY_KINDS)[number]) => (value: boolean) =>
    setSettings((current) => ({ ...current, fuzzy: { ...current.fuzzy, [kind]: value } }))

  const credit = t('tools.cantonese.credit').split('{{source}}')
  const markStart = composition && start !== null ? start : caret
  const textClass = 'px-4 py-3 text-lg leading-relaxed'

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <ToolPanel
        title={t('tools.cantonese.editorTitle')}
        icon="mingcute:keyboard-line"
        actions={
          <>
            <ToolButton
              size="sm"
              variant="ghost"
              icon="mingcute:delete-back-line"
              disabled={!text}
              onClick={() => {
                replace(0, text.length, '')
                areaRef.current?.focus()
              }}
            >
              {t('tools.cantonese.clear')}
            </ToolButton>
            <ToolButton
              size="sm"
              variant="primary"
              icon={copyState === 'copied' ? 'mingcute:check-line' : 'mingcute:copy-2-line'}
              disabled={!text}
              onClick={copy}
            >
              {copyState === 'copied' ? t('tools.cantonese.copied') : t('tools.cantonese.copy')}
            </ToolButton>
          </>
        }
        className="min-w-0"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setChinese((value) => !value)
                setStart(null)
                areaRef.current?.focus()
              }}
              aria-pressed={chinese}
              data-testid="cantonese-mode"
              className={clsxm(
                'inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-sm transition',
                chinese
                  ? 'border-accent/50 bg-accent/10 text-gray-900 dark:text-gray-100'
                  : 'border-gray-300 bg-white text-gray-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-300',
              )}
            >
              <span
                lang="zh-HK"
                className="flex size-6 items-center justify-center rounded-md bg-white font-medium shadow-sm dark:bg-zinc-700"
              >
                {chinese ? '中' : '英'}
              </span>
              {t(chinese ? 'tools.cantonese.modeChinese' : 'tools.cantonese.modeEnglish')}
            </button>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {t('tools.cantonese.count', { count: [...text].length })}
            </span>
          </div>

          <div
            ref={wrapperRef}
            className="relative rounded-xl border border-gray-300 bg-white focus-within:ring-2 focus-within:ring-accent/50 dark:border-zinc-700 dark:bg-zinc-800"
          >
            {/* The same text behind the textarea: underlines the composition and positions the window. */}
            <div
              ref={backdropRef}
              aria-hidden
              lang="zh-HK"
              className={clsxm(
                'pointer-events-none absolute inset-0 overflow-hidden break-words whitespace-pre-wrap text-transparent',
                textClass,
              )}
            >
              {text.slice(0, markStart)}
              <mark
                ref={markRef}
                className="rounded-sm bg-accent/10 text-transparent underline decoration-accent decoration-2 underline-offset-4"
              >
                {composition}
              </mark>
              {text.slice(markStart + composition.length)}
              {'​'}
            </div>
            <label htmlFor="cantonese-text" className="sr-only">
              {t('tools.cantonese.editorTitle')}
            </label>
            <textarea
              id="cantonese-text"
              ref={areaRef}
              data-testid="cantonese-text"
              value={text}
              onChange={onChange}
              onKeyDown={onKeyDown}
              onKeyUp={onKeyUp}
              onSelect={onSelect}
              onMouseDown={() => (shiftTap.current = false)}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false)
                setStart(null)
              }}
              onScroll={(event) => {
                if (backdropRef.current) backdropRef.current.scrollTop = event.currentTarget.scrollTop
              }}
              placeholder={t('tools.cantonese.placeholder')}
              rows={12}
              lang="zh-HK"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-describedby="cantonese-keys"
              aria-controls={showBox ? 'cantonese-candidates' : undefined}
              aria-activedescendant={showBox && choices.length ? `cantonese-choice-${active}` : undefined}
              className={clsxm(
                'relative block min-h-72 w-full resize-y rounded-xl bg-transparent text-gray-900 placeholder:text-base placeholder:text-gray-400 focus:outline-none dark:text-gray-100 dark:placeholder:text-gray-500',
                textClass,
              )}
            />

            {showBox && (
              <div
                ref={boxRef}
                data-testid="cantonese-candidates"
                className="absolute top-0 left-0 z-20 w-max max-w-full rounded-xl border border-gray-200 bg-white/95 p-1.5 shadow-lg backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95"
              >
                <div className="flex items-center justify-between gap-3 px-1.5 pb-1">
                  <span className="font-mono text-sm text-gray-700 dark:text-gray-300">{composition}</span>
                  {pageCount > 1 && (
                    <span className="flex items-center text-xs text-gray-500 tabular-nums dark:text-gray-400">
                      <button
                        type="button"
                        aria-label={t('tools.cantonese.previousPage')}
                        disabled={pageStart === 0}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => setHighlight(Math.max(0, pageStart - PAGE))}
                        className="rounded p-0.5 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-zinc-800"
                      >
                        <Icon icon="mingcute:left-line" aria-hidden />
                      </button>
                      {pageStart / PAGE + 1}/{pageCount}
                      <button
                        type="button"
                        aria-label={t('tools.cantonese.nextPage')}
                        disabled={pageStart + PAGE >= choices.length}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => setHighlight(pageStart + PAGE)}
                        className="rounded p-0.5 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-zinc-800"
                      >
                        <Icon icon="mingcute:right-line" aria-hidden />
                      </button>
                    </span>
                  )}
                </div>
                <div
                  id="cantonese-candidates"
                  role="listbox"
                  aria-label={t('tools.cantonese.candidates')}
                  className="flex flex-wrap gap-0.5"
                >
                  {shown.map((choice, index) => {
                    const number = pageStart + index
                    return (
                      <button
                        key={`${choice.sentence ? 's' : 'c'}${choice.text}${choice.consumed}`}
                        id={`cantonese-choice-${number}`}
                        type="button"
                        role="option"
                        aria-selected={number === active}
                        title={choice.fuzzy ? t('tools.cantonese.closeMatch') : undefined}
                        // Keep the focus (and a phone's keyboard) in the text.
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => pick(choice)}
                        className={clsxm(
                          'flex items-baseline gap-1 rounded-lg px-2 py-1 text-left',
                          number === active
                            ? 'bg-accent text-white dark:text-zinc-900'
                            : 'text-gray-900 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-zinc-800',
                        )}
                      >
                        <span
                          className={clsxm('text-xs tabular-nums', number === active ? 'opacity-80' : 'text-gray-400')}
                        >
                          {index + 1}
                        </span>
                        <span lang="zh-HK" className="text-xl leading-snug">
                          {choice.text}
                        </span>
                        {choice.sentence && (
                          <span
                            className={clsxm(
                              'rounded px-1 text-[0.65rem] font-medium',
                              number === active ? 'bg-white/25' : 'bg-accent/15 text-accent',
                            )}
                          >
                            {t('tools.cantonese.sentence')}
                          </span>
                        )}
                      </button>
                    )
                  })}
                  {!choices.length && (
                    <span className="px-2 py-1 text-sm text-gray-500 dark:text-gray-400">
                      {status === 'loading'
                        ? t('tools.cantonese.loading')
                        : status === 'error'
                          ? t('tools.cantonese.loadError')
                          : t('tools.cantonese.noCandidates')}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {status === 'loading' && (
            <div className="flex flex-col gap-2">
              <span className="text-sm text-gray-600 dark:text-gray-400">{t('tools.cantonese.loading')}</span>
              <ProgressBar value={null} label={t('tools.cantonese.loading')} />
            </div>
          )}
          {status === 'error' && (
            <Notice tone="error">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{t('tools.cantonese.loadError')}</span>
                <ToolButton
                  size="sm"
                  icon="mingcute:refresh-2-line"
                  onClick={() => {
                    setStatus('loading')
                    setAttempt((n) => n + 1)
                  }}
                >
                  {t('tools.cantonese.retry')}
                </ToolButton>
              </div>
            </Notice>
          )}
          <p id="cantonese-keys" className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            {t(settings.numberKeys === 'pick' ? 'tools.cantonese.keysHint' : 'tools.cantonese.keysHintTones')}
          </p>
          {copyState === 'failed' && (
            <p className="text-xs text-red-600 dark:text-red-400">{t('tools.cantonese.copyFailed')}</p>
          )}
        </div>
      </ToolPanel>

      <div className="flex flex-col gap-4">
        <ToolPanel title={t('tools.settings')} icon="mingcute:settings-3-line">
          <div className="flex flex-col gap-5">
            <Field
              label={t('tools.cantonese.scheme')}
              htmlFor="cantonese-scheme"
              hint={t(`tools.cantonese.schemeExamples.${settings.scheme}`)}
            >
              <Select
                id="cantonese-scheme"
                value={settings.scheme}
                onChange={(event) => setSettings((current) => ({ ...current, scheme: event.target.value as SchemeChoice }))}
              >
                {SCHEME_CHOICES.map((scheme) => (
                  <option key={scheme} value={scheme}>
                    {t(`tools.cantonese.schemes.${scheme}`)}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t('tools.cantonese.numberKeys')} hint={t(`tools.cantonese.numberKeysHint.${settings.numberKeys}`)}>
              <Segmented
                label={t('tools.cantonese.numberKeys')}
                size="sm"
                value={settings.numberKeys}
                onChange={(numberKeys) => setSettings((current) => ({ ...current, numberKeys }))}
                options={[
                  { value: 'pick', label: t('tools.cantonese.numberKeysPick') },
                  { value: 'tones', label: t('tools.cantonese.numberKeysTones') },
                ]}
              />
            </Field>

            <fieldset className="flex flex-col gap-2.5">
              <legend className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-400">
                {t('tools.cantonese.fuzzy')}
              </legend>
              <p className="-mt-1 text-xs text-gray-500">{t('tools.cantonese.fuzzyHint')}</p>
              {FUZZY_KINDS.map((kind) => (
                <Checkbox
                  key={kind}
                  checked={settings.fuzzy[kind]}
                  onChange={setFuzzy(kind)}
                  label={t(`tools.cantonese.fuzzyKinds.${kind}`)}
                  description={t(`tools.cantonese.fuzzyExamples.${kind}`)}
                />
              ))}
            </fieldset>

            <div className="flex flex-col gap-2.5">
              <Checkbox
                checked={settings.fullWidth}
                onChange={(fullWidth) => setSettings((current) => ({ ...current, fullWidth }))}
                label={t('tools.cantonese.fullWidth')}
                description={t('tools.cantonese.fullWidthHint')}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.cantonese.learnedHint')}</p>
              <div>
                <ToolButton
                  size="sm"
                  icon="mingcute:delete-2-line"
                  disabled={!learned.size}
                  onClick={() => setLearned(new Map())}
                >
                  {t('tools.cantonese.forget', { count: learned.size })}
                </ToolButton>
              </div>
            </div>
          </div>
        </ToolPanel>

        <p className="flex items-start gap-1.5 px-1 text-xs text-gray-500 dark:text-gray-400">
          <Icon icon="mingcute:book-2-line" className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {credit[0]}
            <a
              href="https://github.com/rime/rime-cantonese"
              target="_blank"
              rel="noreferrer"
              className="underline decoration-dotted underline-offset-2 hover:text-gray-800 dark:hover:text-gray-200"
            >
              Rime Cantonese
            </a>
            {credit[1]}
          </span>
        </p>
      </div>
    </div>
  )
}
