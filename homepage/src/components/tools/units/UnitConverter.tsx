'use client'

import { Icon } from '@/components/Icon'
import type { ReactNode } from 'react'
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useI18n, useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { Segmented, ToolPanel } from '../ui'
import {
  CATEGORIES,
  COMPOUNDS,
  DEFAULT_PAIRS,
  GROUP_ORDER,
  LOCAL_UNIT_PREFIX,
  LOCALE_CONDITIONS,
  LOCALE_PAIRS,
  convert,
  evaluate,
  flightRule,
  formatValue,
  fromBase,
  getCategory,
  getUnit,
  parseQuery,
  searchUnits,
  splitCompound,
  toBase,
  type Category,
  type CategoryId,
  type Condition,
  type Unit,
} from './units'

/**
 * Unit converter: two boxes, either of which can be typed in (numbers or
 * sums), the value in every unit of the category below, and a search box that
 * finds a unit or reads "5 ft to cm". The extras (mAh to Wh, watts to amps,
 * cups to grams, pixels to centimetres) take one more number, picked from
 * typical values or typed. The category, units, value, precision and those
 * numbers are remembered in the browser.
 */

const STORAGE_KEY = 'tools.units.v1'
const DIGIT_OPTIONS = [4, 6, 8, 12]

type Side = 'from' | 'to'
type Pairs = Record<CategoryId, [string, string]>

interface State {
  category: CategoryId
  pairs: Pairs
  /** What was typed, and in which box; the other box shows the conversion. */
  side: Side
  text: string
  digits: number
  /** The extras' voltage, density or resolution, where the visitor changed it. */
  conditions: Partial<Record<CategoryId, number>>
}

const initialState = (locale: string): State => ({
  category: 'length',
  pairs: { ...DEFAULT_PAIRS, ...LOCALE_PAIRS[locale] },
  side: 'from',
  text: '1',
  digits: 8,
  conditions: {},
})

const loadState = (fallback: State): State => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return fallback
    const pairs = { ...fallback.pairs }
    for (const category of CATEGORIES) {
      const pair = saved.pairs?.[category.id]
      if (Array.isArray(pair) && pair.every((id) => typeof id === 'string' && getUnit(category, id))) {
        pairs[category.id] = [pair[0], pair[1]]
      }
    }
    const conditions: State['conditions'] = {}
    for (const category of CATEGORIES) {
      const value = saved.conditions?.[category.id]
      if (category.condition && typeof value === 'number' && Number.isFinite(value) && value > 0) conditions[category.id] = value
    }
    return {
      category: getCategory(saved.category) ? saved.category : fallback.category,
      pairs,
      side: saved.side === 'to' ? 'to' : 'from',
      text: typeof saved.text === 'string' ? saved.text.slice(0, 100) : fallback.text,
      digits: DIGIT_OPTIONS.includes(saved.digits) ? saved.digits : fallback.digits,
      conditions,
    }
  } catch {
    return fallback
  }
}

/** A footnote under the list of units, by category. */
const NOTES: Partial<Record<CategoryId, string>> = {
  area: 'noteJo',
  fuel: 'noteFuel',
  time: 'noteTime',
  battery: 'noteBattery',
  current: 'noteCurrent',
  cooking: 'noteCooking',
  pixels: 'notePixels',
}

const INPUT_CLASS =
  'w-full min-w-0 rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 font-mono text-2xl font-semibold tabular-nums text-gray-900 placeholder:text-gray-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 sm:text-3xl dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100'

const SELECT_CLASS =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-accent/50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100'

export const UnitConverter = () => {
  const t = useTranslation()
  const { locale } = useI18n()
  const [state, setState] = useState<State>(() => initialState(locale))
  const [loaded, setLoaded] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const id = useId()

  useEffect(() => {
    setState((current) => loadState(current))
    setLoaded(true)
  }, [])
  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {}
  }, [state, loaded])
  useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(null), 1500)
    return () => clearTimeout(timeout)
  }, [copied])

  const unitName = (unit: Unit) => t(`tools.units.unit.${unit.id}`)
  const prefer = LOCAL_UNIT_PREFIX[locale] ?? ''
  const category = getCategory(state.category) ?? CATEGORIES[0]
  const [fromId, toId] = state.pairs[category.id]
  const fromUnit = getUnit(category, fromId) ?? category.units[0]
  const toUnit = getUnit(category, toId) ?? category.units[1]
  // The extras' voltage, density or resolution; 1 (unused) elsewhere.
  const conditionOf = (entry: Category) =>
    entry.condition ? (state.conditions[entry.id] ?? LOCALE_CONDITIONS[locale]?.[entry.id] ?? entry.condition.default) : 1
  const condition = conditionOf(category)

  const typed = evaluate(state.text)
  const fromValue = typed === null ? null : state.side === 'from' ? typed : convert(typed, toUnit, fromUnit, condition)
  const toValue = typed === null ? null : state.side === 'to' ? typed : convert(typed, fromUnit, toUnit, condition)
  const base = fromValue === null ? null : toBase(fromUnit, fromValue, condition)
  const format = (value: number, grouping = true) => formatValue(value, state.digits, locale, grouping)

  const update = (change: Partial<State>) => setState((current) => ({ ...current, ...change }))
  const setPair = (categoryId: CategoryId, pair: [string, string]) =>
    setState((current) => ({ ...current, category: categoryId, pairs: { ...current.pairs, [categoryId]: pair } }))

  const setUnit = (side: Side, id: string) => {
    // Picking the unit already on the other side swaps them.
    const other = side === 'from' ? toUnit.id : fromUnit.id
    const mine = side === 'from' ? fromUnit.id : toUnit.id
    const pair: [string, string] = side === 'from' ? [id, id === other ? mine : other] : [id === other ? mine : other, id]
    setPair(category.id, pair)
  }

  const swap = () => setPair(category.id, [toUnit.id, fromUnit.id])

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
    } catch {}
  }

  // Shown in the box that wasn't typed in.
  const shown = (side: Side) => {
    if (side === state.side) return state.text
    const value = side === 'from' ? fromValue : toValue
    return value === null ? '' : format(value)
  }

  const unitBox = (side: Side) => {
    const unit = side === 'from' ? fromUnit : toUnit
    const value = side === 'from' ? fromValue : toValue
    const isTyped = side === state.side
    // A sum (5*12) gets its result spelled out under it.
    const sum = isTyped && typed !== null && Number(state.text.replace(/[,\s]/g, '')) !== typed
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor={`${id}-${side}`} className="text-xs font-medium text-gray-600 dark:text-gray-400">
          {t(`tools.units.${side}`)}
        </label>
        <input
          id={`${id}-${side}`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={shown(side)}
          onChange={(event) => update({ side, text: event.target.value })}
          onFocus={(event) => event.target.select()}
          aria-invalid={isTyped && state.text.trim() !== '' && typed === null}
          aria-describedby={`${id}-${side}-note`}
          data-value={value === null ? '' : String(value)}
          className={INPUT_CLASS}
        />
        <select
          value={unit.id}
          onChange={(event) => setUnit(side, event.target.value)}
          aria-label={t(`tools.units.${side}Unit`)}
          className={SELECT_CLASS}
        >
          {GROUP_ORDER.map((group) => {
            const units = category.units.filter((entry) => entry.group === group)
            if (!units.length) return null
            return (
              <optgroup key={group} label={t(`tools.units.group.${group}`)}>
                {units.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {unitName(entry)} ({entry.symbol})
                  </option>
                ))}
              </optgroup>
            )
          })}
        </select>
        <p id={`${id}-${side}-note`} className="min-h-4 text-xs text-gray-500 dark:text-gray-400" aria-live="polite">
          {isTyped && state.text.trim() !== '' && typed === null && <span className="text-red-600 dark:text-red-400">{t('tools.units.invalid')}</span>}
          {sum && value !== null && `= ${format(value)} ${unit.symbol}`}
        </p>
      </div>
    )
  }

  const compounds = COMPOUNDS[category.id] ?? []

  return (
    <div className="flex flex-col gap-6">
      <ToolPanel>
        <div className="flex flex-col gap-5">
          <UnitSearch
            names={(unit) => [unitName(unit)]}
            prefer={prefer}
            format={format}
            onPickUnit={(found, unit) => {
              // The unit goes in the first box; the second keeps its unit unless it's the same one.
              const [current, other] = state.pairs[found.id]
              setPair(found.id, [unit.id, other === unit.id ? current : other])
            }}
            onPickQuery={(found, from, to, value) =>
              setState((current) => ({
                ...current,
                category: found.id,
                pairs: { ...current.pairs, [found.id]: [from.id, to.id] },
                side: 'from',
                text: String(value),
              }))
            }
            currentPair={(found) => state.pairs[found.id]}
            conditionOf={conditionOf}
          />

          <div role="radiogroup" aria-label={t('tools.units.category')} className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((entry, index) => {
              const active = entry.id === category.id
              const firstExtra = entry.condition && !CATEGORIES[index - 1]?.condition
              return (
                <Fragment key={entry.id}>
                  {firstExtra && (
                    <span aria-hidden className="ml-1 flex items-center gap-1.5 self-center text-xs font-medium text-gray-500 dark:text-gray-400">
                      <span className="h-5 w-px bg-gray-200 dark:bg-zinc-700" />
                      {t('tools.units.extras')}
                    </span>
                  )}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => update({ category: entry.id })}
                    className={clsxm(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition',
                      active
                        ? 'border-accent bg-accent text-white shadow-sm dark:text-zinc-900'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-200 dark:hover:bg-zinc-700',
                    )}
                  >
                    <Icon icon={entry.icon} className="text-base" aria-hidden />
                    {t(`tools.units.cat.${entry.id}`)}
                  </button>
                </Fragment>
              )
            })}
          </div>

          <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
            {unitBox('from')}
            <button
              type="button"
              onClick={swap}
              aria-label={t('tools.units.swap')}
              title={t('tools.units.swap')}
              className="mx-auto flex size-10 items-center justify-center rounded-full border border-gray-300 bg-white text-lg text-gray-700 transition hover:border-accent hover:text-accent sm:mt-9 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-200"
            >
              <Icon icon="mingcute:transfer-horizontal-line" className="rotate-90 sm:rotate-0" aria-hidden />
            </button>
            {unitBox('to')}
          </div>

          {category.condition && (
            <ConditionField
              key={category.id}
              category={category}
              condition={category.condition}
              value={condition}
              // Between two units of the same kind (mAh and Ah) the number makes no difference.
              unused={!!fromUnit.scaled === !!toUnit.scaled}
              onChange={(value) => setState((current) => ({ ...current, conditions: { ...current.conditions, [category.id]: value } }))}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4 dark:border-zinc-800">
            <p className="flex flex-col gap-0.5 font-mono text-sm text-gray-600 tabular-nums dark:text-gray-400" data-testid="units-formula">
              <span>
                1 {fromUnit.symbol} = {format(convert(1, fromUnit, toUnit, condition))} {toUnit.symbol}
              </span>
              <span>
                1 {toUnit.symbol} = {format(convert(1, toUnit, fromUnit, condition))} {fromUnit.symbol}
              </span>
            </p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 dark:text-gray-400">{t('tools.units.precision')}</span>
              <Segmented
                size="sm"
                label={t('tools.units.precision')}
                value={String(state.digits)}
                options={DIGIT_OPTIONS.map((digits) => ({ value: String(digits), label: String(digits) }))}
                onChange={(value) => update({ digits: Number(value) })}
              />
            </div>
          </div>
          <p className="-mt-2 text-xs text-gray-500 dark:text-gray-400">{t('tools.units.sumHint')}</p>
        </div>
      </ToolPanel>

      {category.id === 'battery' && <FlightRules wh={base} format={format} />}

      <ToolPanel title={t('tools.units.allUnits', { category: t(`tools.units.cat.${category.id}`) })} icon={category.icon}>
        <div className="flex flex-col gap-5">
          {GROUP_ORDER.map((group) => {
            const units = category.units.filter((entry) => entry.group === group)
            if (!units.length) return null
            return (
              <section key={group}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  {t(`tools.units.group.${group}`)}
                </h3>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {units.map((unit) => {
                    const value = base === null ? null : fromBase(unit, base, condition)
                    const text = value === null ? '–' : format(value)
                    const isFrom = unit.id === fromUnit.id
                    const isTo = unit.id === toUnit.id
                    return (
                      <li key={unit.id} data-unit={unit.id} className="group relative">
                        <button
                          type="button"
                          onClick={() => !isFrom && setUnit('to', unit.id)}
                          aria-label={t('tools.units.useAsTarget', { unit: unitName(unit) })}
                          aria-pressed={isTo}
                          className={clsxm(
                            'flex w-full items-baseline justify-between gap-3 rounded-xl border px-3 py-2 pr-10 text-left transition',
                            isFrom
                              ? 'cursor-default border-gray-300 bg-gray-50 dark:border-zinc-600 dark:bg-zinc-800'
                              : isTo
                                ? 'border-accent bg-accent/10'
                                : 'border-gray-100 hover:border-gray-300 hover:bg-gray-50 dark:border-zinc-800 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/60',
                          )}
                        >
                          <span className="min-w-0 truncate text-sm text-gray-700 dark:text-gray-300" title={unitName(unit)}>
                            {unitName(unit)}
                          </span>
                          <span className="shrink-0 font-mono text-sm tabular-nums text-gray-900 dark:text-gray-100">
                            <span data-testid="unit-value">{text}</span>{' '}
                            <span className="text-gray-500 dark:text-gray-400">{unit.symbol}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => value !== null && copy(unit.id, `${text} ${unit.symbol}`)}
                          aria-label={copied === unit.id ? t('tools.units.copied') : t('tools.units.copyValue', { unit: unitName(unit) })}
                          title={copied === unit.id ? t('tools.units.copied') : t('tools.units.copy')}
                          className="absolute inset-y-0 right-1 my-auto flex size-8 items-center justify-center rounded-lg text-gray-400 opacity-60 transition hover:bg-gray-100 hover:text-gray-700 group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-zinc-700 dark:hover:text-gray-100"
                        >
                          <Icon icon={copied === unit.id ? 'mingcute:check-line' : 'mingcute:copy-2-line'} aria-hidden />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}

          {compounds.length > 0 && (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                {t('tools.units.combined')}
              </h3>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {compounds.map(({ key, big, small }) => {
                  const bigUnit = getUnit(category, big)!
                  const smallUnit = getUnit(category, small)!
                  const parts = base === null ? null : splitCompound(base, bigUnit, smallUnit, state.digits)
                  const text = parts
                    ? `${parts.sign < 0 ? '−' : ''}${parts.whole} ${bigUnit.symbol} ${formatValue(parts.rest, Math.max(3, state.digits - 2), locale)} ${smallUnit.symbol}`
                    : '–'
                  return (
                    <li key={key} data-unit={key} className="flex items-baseline justify-between gap-3 rounded-xl border border-dashed border-gray-200 px-3 py-2 dark:border-zinc-700">
                      <span className="text-sm text-gray-700 dark:text-gray-300">{t(`tools.units.${key}`)}</span>
                      <span className="font-mono text-sm tabular-nums text-gray-900 dark:text-gray-100" data-testid="unit-value">
                        {text}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {NOTES[category.id] && <p className="text-xs text-gray-500 dark:text-gray-400">{t(`tools.units.${NOTES[category.id]}`)}</p>}
        </div>
      </ToolPanel>
    </div>
  )
}

/**
 * The search box: finds units by symbol, name or alias in any category, and
 * reads "<value> <unit> [to <unit>]" as a conversion to show.
 */
const UnitSearch = ({
  names,
  prefer,
  format,
  onPickUnit,
  onPickQuery,
  currentPair,
  conditionOf,
}: {
  names: (unit: Unit) => string[]
  prefer: string
  format: (value: number) => string
  onPickUnit: (category: Category, unit: Unit) => void
  onPickQuery: (category: Category, from: Unit, to: Unit, value: number) => void
  currentPair: (category: Category) => [string, string]
  conditionOf: (category: Category) => number
}) => {
  const t = useTranslation()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const containerRef = useRef<HTMLDivElement>(null)

  const parsed = useMemo(() => (query.trim() ? parseQuery(query, names, prefer) : null), [query]) // eslint-disable-line react-hooks/exhaustive-deps
  const matches = useMemo(() => (query.trim() && !parsed ? searchUnits(query, names, prefer) : []), [query, parsed]) // eslint-disable-line react-hooks/exhaustive-deps

  type Option = { key: string; label: ReactNode; detail: string; pick: () => void }
  const options: Option[] = []
  if (parsed) {
    const { category, from, value } = parsed
    // Without a target unit, convert to the one the category was showing.
    const [current, other] = currentPair(category)
    const to = parsed.to ?? getUnit(category, other === from.id ? current : other)!
    options.push({
      key: 'query',
      label: (
        <span className="font-mono tabular-nums">
          {format(value)} {from.symbol} = <strong className="text-accent">{format(convert(value, from, to, conditionOf(category)))}</strong> {to.symbol}
        </span>
      ),
      detail: t(`tools.units.cat.${category.id}`),
      pick: () => onPickQuery(category, from, to, value),
    })
  }
  for (const { category, unit } of matches) {
    options.push({
      key: unit.id,
      label: (
        <span>
          {names(unit)[0]} <span className="text-gray-500 dark:text-gray-400">({unit.symbol})</span>
        </span>
      ),
      detail: t(`tools.units.cat.${category.id}`),
      pick: () => onPickUnit(category, unit),
    })
  }

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const choose = (option: Option) => {
    option.pick()
    setQuery('')
    setOpen(false)
  }

  const showList = open && query.trim() !== ''
  return (
    <div ref={containerRef} className="relative">
      <Icon
        icon="mingcute:search-line"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-gray-400"
        aria-hidden
      />
      <input
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && options[active] ? `${listId}-${active}` : undefined}
        aria-label={t('tools.units.searchLabel')}
        placeholder={t('tools.units.search')}
        value={query}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!options.length) return
            setOpen(true)
            setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
          } else if (event.key === 'Enter') {
            if (event.nativeEvent.isComposing) return
            event.preventDefault()
            if (options[active]) choose(options[active])
          } else if (event.key === 'Escape') {
            setOpen(false)
          }
        }}
        className="w-full rounded-xl border border-gray-300 bg-white py-2.5 pl-10 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100 dark:placeholder:text-gray-500"
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('tools.units.searchLabel')}
          className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          {options.length === 0 && <li className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400">{t('tools.units.noResults')}</li>}
          {options.map((option, index) => (
            <li
              key={option.key}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
              onPointerMove={() => setActive(index)}
              className={clsxm(
                'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-gray-800 dark:text-gray-200',
                index === active && 'bg-gray-100 dark:bg-zinc-800',
              )}
            >
              {option.label}
              <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{option.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * The extras' one more number: a typical value to pick (a battery type, a
 * country's mains, an ingredient, a print resolution) or one to type.
 */
const ConditionField = ({
  category,
  condition,
  value,
  unused,
  onChange,
}: {
  category: Category
  condition: Condition
  value: number
  unused: boolean
  onChange: (value: number) => void
}) => {
  const t = useTranslation()
  const { locale } = useI18n()
  const id = useId()
  // What is being typed, until the box loses focus; otherwise the value itself.
  const [draft, setDraft] = useState<string | null>(null)
  const preset = condition.presets.find((entry) => entry.value === value)
  const parsed = draft === null ? value : evaluate(draft)
  const invalid = parsed === null || parsed <= 0
  const number = (entry: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(entry)

  return (
    <div
      data-testid="units-condition"
      className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-zinc-700 dark:bg-zinc-800/40"
    >
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${id}-preset`} className="text-xs font-medium text-gray-600 dark:text-gray-400">
            {t(`tools.units.presetLabel.${category.id}`)}
          </label>
          <select
            id={`${id}-preset`}
            value={preset?.id ?? 'custom'}
            onChange={(event) => {
              const picked = condition.presets.find((entry) => entry.id === event.target.value)
              if (picked) {
                setDraft(null)
                onChange(picked.value)
              }
            }}
            className={SELECT_CLASS}
          >
            {condition.presets.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {t(`tools.units.presets.${entry.id}`)} ({number(entry.value)} {condition.symbol})
              </option>
            ))}
            {!preset && <option value="custom">{t('tools.units.custom')}</option>}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-value`} className="text-xs font-medium text-gray-600 dark:text-gray-400">
            {t(`tools.units.cond.${condition.id}`)}
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${id}-value`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={draft ?? String(value)}
              onChange={(event) => {
                setDraft(event.target.value)
                const next = evaluate(event.target.value)
                if (next !== null && next > 0) onChange(next)
              }}
              onFocus={(event) => event.target.select()}
              onBlur={() => setDraft(null)}
              aria-invalid={invalid}
              className="w-28 rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-gray-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100"
            />
            <span className="text-sm text-gray-500 dark:text-gray-400">{condition.symbol}</span>
          </div>
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <span className="font-mono">{t(`tools.units.formula.${category.id}`)}</span>
        {invalid && <span className="text-red-600 dark:text-red-400">{t('tools.units.conditionInvalid')}</span>}
        {!invalid && unused && <span data-testid="condition-unused">{t('tools.units.conditionUnused')}</span>}
      </p>
    </div>
  )
}

const FLIGHT_STYLES = {
  ok: {
    icon: 'mingcute:check-circle-line',
    active: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700/70 dark:bg-emerald-950/40 dark:text-emerald-100',
  },
  approval: {
    icon: 'mingcute:warning-line',
    active: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-100',
  },
  no: {
    icon: 'mingcute:close-circle-line',
    active: 'border-red-300 bg-red-50 text-red-900 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-100',
  },
} as const

/** Whether a battery of this many watt-hours can fly, by IATA's limits for passengers. */
const FlightRules = ({ wh, format }: { wh: number | null; format: (value: number) => string }) => {
  const t = useTranslation()
  const rule = wh !== null && wh > 0 ? flightRule(wh) : null
  return (
    <ToolPanel title={t('tools.units.flight.title')} icon="mingcute:airplane-line">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-gray-700 dark:text-gray-300" aria-live="polite">
          {rule ? t('tools.units.flight.yours', { wh: format(wh!) }) : t('tools.units.flight.enter')}
        </p>
        <ul className="flex flex-col gap-1.5" data-testid="flight-rules">
          {(['ok', 'approval', 'no'] as const).map((entry) => (
            <li
              key={entry}
              data-rule={entry}
              data-active={entry === rule || undefined}
              className={clsxm(
                'flex items-start gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors',
                entry === rule ? FLIGHT_STYLES[entry].active : 'border-gray-100 text-gray-500 dark:border-zinc-800 dark:text-gray-400',
              )}
            >
              <Icon icon={FLIGHT_STYLES[entry].icon} className="mt-0.5 shrink-0 text-base" aria-hidden />
              <span>{t(`tools.units.flight.${entry}`)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.units.flight.spare')}</p>
      </div>
    </ToolPanel>
  )
}
