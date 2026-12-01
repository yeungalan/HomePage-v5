'use client'

import { Icon } from '@/components/Icon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n, useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { downloadBlob, fileStamp } from '@/lib/tools/files'
import { Notice, ProgressBar, ToolButton, ToolPanel } from '../ui'
import {
  amountsOf,
  entryAreaOf,
  exampleCard,
  lookupStation,
  parseHistoryBlock,
  parsePassBlock,
  buildStations,
  type CardDump,
  type EntryKind,
  type HistoryEntry,
  type Station,
  type StationTable,
} from './card'
import { IcReader, ReaderError, preloadReaderLibrary, usbEvents, webUsbSupported } from './reader'

/**
 * Japanese transit IC card reader: reads a Suica, PASMO, ICOCA… card through
 * a Sony PaSoRi USB reader with WebUSB and shows its balance, last 20 uses
 * and commuter passes. Everything happens in the browser. The station names
 * (stations.ts, about 6,000) are a separate chunk, loaded the first time a
 * card is shown.
 */

const KIND_ICONS: Record<EntryKind, string> = {
  train: 'mingcute:train-line',
  charge: 'mingcute:add-circle-line',
  shop: 'mingcute:shopping-bag-1-line',
  bus: 'mingcute:bus-line',
  other: 'mingcute:card-pay-line',
}

let stationsPromise: Promise<StationTable> | null = null
const loadStations = () =>
  (stationsPromise ??= import('./stations')
    .then(({ STATION_COMPANIES, STATION_LINES }) => buildStations(STATION_COMPANIES, STATION_LINES))
    .catch((error) => {
      stationsPromise = null
      throw error
    }))

type Status = 'idle' | 'connecting' | 'reading'

interface Result {
  dump: CardDump
  example: boolean
  readAt: number
}

const hexCode = (value: number) => value.toString(16).padStart(2, '0')

export const IcCardReader = () => {
  const t = useTranslation()
  const { locale } = useI18n()
  const [supported, setSupported] = useState<boolean | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [stations, setStations] = useState<StationTable | null>(null)
  const [stationsFailed, setStationsFailed] = useState(false)
  const [deviceName, setDeviceName] = useState<string | null>(null)
  const reader = useRef<IcReader | null>(null)

  useEffect(() => {
    const ok = webUsbSupported()
    setSupported(ok)
    if (!ok) return
    // Load the reader library now, so pressing Read can open the USB chooser straight away.
    preloadReaderLibrary().catch(() => {})
    const onDisconnect = () => {
      reader.current?.disconnect()
      reader.current = null
      setDeviceName(null)
    }
    const usb = usbEvents()
    usb.addEventListener('disconnect', onDisconnect)
    return () => {
      usb.removeEventListener('disconnect', onDisconnect)
      reader.current?.disconnect()
      reader.current = null
    }
  }, [])

  const showStations = () => {
    if (stations) return
    loadStations()
      .then((table) => {
        setStations(table)
        setStationsFailed(false)
      })
      .catch(() => setStationsFailed(true))
  }

  const read = async () => {
    setError(null)
    setStatus('connecting')
    setProgress(0)
    showStations()
    const current = (reader.current ??= new IcReader())
    try {
      await current.connect()
      setDeviceName(current.deviceName)
      setStatus('reading')
      const dump = await current.read((done, total) => setProgress(done / total))
      setResult({ dump, example: false, readAt: Date.now() })
    } catch (caught) {
      const code = caught instanceof ReaderError ? caught.code : 'failed'
      const message = caught instanceof Error ? caught.message : String(caught)
      setError(code === 'failed' ? t('tools.ic.failed', { message }) : t(`tools.ic.${code}`))
      // Start over with a fresh connection next time, unless only the card was missing.
      if (code !== 'noCard') {
        await current.disconnect()
        reader.current = null
        setDeviceName(null)
      }
    } finally {
      setStatus('idle')
    }
  }

  const showExample = () => {
    setError(null)
    showStations()
    setResult({ dump: exampleCard(), example: true, readAt: Date.now() })
  }

  const entries = useMemo(
    () => (result?.dump.history ?? []).map(parseHistoryBlock).filter((entry): entry is HistoryEntry => entry !== null),
    [result],
  )
  const amounts = useMemo(() => amountsOf(entries), [entries])
  const passes = useMemo(
    () => (result?.dump.passes ?? []).map(parsePassBlock).filter((pass) => pass !== null),
    [result],
  )

  const yen = useMemo(() => new Intl.NumberFormat(locale, { style: 'currency', currency: 'JPY' }), [locale])
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }),
    [locale],
  )
  const formatDate = ({ year, month, day }: { year: number; month: number; day: number }) =>
    dateFormat.format(Date.UTC(year, month - 1, day))
  const formatTime = (time: HistoryEntry['time']) =>
    time ? `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}` : ''
  const signed = (amount: number | null) =>
    amount === null ? '–' : amount > 0 ? `+${yen.format(amount)}` : amount < 0 ? `−${yen.format(-amount)}` : yen.format(0)

  const labelFor = (group: 'process' | 'terminal', code: number) => {
    const key = `tools.ic.${group}.${group === 'process' ? 'p' : 't'}${hexCode(code)}`
    const label = t(key)
    return label === key ? t('tools.ic.unknownCode', { code: hexCode(code).toUpperCase() }) : label
  }

  const stationOf = (code: string | null, fallbackArea?: number): Station | null | undefined =>
    code === null ? null : lookupStation(stations, code, fallbackArea)
  const stationText = (code: string | null, station: Station | null | undefined) =>
    code === null ? '' : station ? station.name : t('tools.ic.unknownStation', { code })

  const downloadCsv = () => {
    const quote = (value: string | number) => {
      const text = String(value)
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
    }
    const header = [
      t('tools.ic.date'),
      t('tools.ic.time'),
      t('tools.ic.type'),
      t('tools.ic.terminalLabel'),
      t('tools.ic.from'),
      t('tools.ic.to'),
      t('tools.ic.amount'),
      t('tools.ic.balanceAfter'),
    ]
    const pad = (n: number) => String(n).padStart(2, '0')
    const rows = entries.map((entry, index) => {
      return [
        `${entry.year}-${pad(entry.month)}-${pad(entry.day)}`,
        formatTime(entry.time),
        labelFor('process', entry.process),
        labelFor('terminal', entry.terminal),
        stationText(entry.entryCode, stationOf(entry.entryCode)),
        stationText(entry.exitCode, stationOf(entry.exitCode, entryAreaOf(entry))),
        amounts[index] ?? '',
        entry.balance,
      ]
    })
    // A byte order mark, so spreadsheet apps read the station names as UTF-8.
    const csv = '﻿' + [header, ...rows].map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n'
    // Named after the newest use, which is how far the history goes.
    const newest = entries[0]
    const stamp = newest ? `${newest.year}-${pad(newest.month)}-${pad(newest.day)}` : fileStamp()
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `ic-card-history-${stamp}.csv`)
  }

  const busy = status !== 'idle'
  const today = new Date()
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())

  return (
    <div className="flex flex-col gap-5">
      <ToolPanel title={t('tools.ic.readerTitle')} icon="mingcute:usb-line">
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
          <li>{t('tools.ic.step1')}</li>
          <li>{t('tools.ic.step2')}</li>
          <li>{t('tools.ic.step3')}</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <ToolButton variant="primary" icon="mingcute:nfc-line" onClick={read} disabled={busy || supported === false}>
            {status === 'connecting' ? t('tools.ic.connecting') : status === 'reading' ? t('tools.ic.reading') : result && !result.example ? t('tools.ic.readAgain') : t('tools.ic.read')}
          </ToolButton>
          <ToolButton variant="ghost" icon="mingcute:eye-line" onClick={showExample} disabled={busy}>
            {t('tools.ic.example')}
          </ToolButton>
          {deviceName && (
            <span className="text-xs text-gray-500 dark:text-gray-400">{t('tools.ic.connected', { name: deviceName })}</span>
          )}
        </div>
        {status === 'reading' && (
          <div className="mt-4">
            <ProgressBar value={progress} label={t('tools.ic.reading')} />
            <p className="mt-2 text-xs text-gray-500">{t('tools.ic.keepCard')}</p>
          </div>
        )}
        {supported === false && (
          <Notice tone="warning" className="mt-4">
            {t('tools.ic.unsupported')}
          </Notice>
        )}
        {error && (
          <Notice tone="error" className="mt-4">
            {error}
          </Notice>
        )}
        <p className="mt-4 flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <Icon icon="mingcute:lock-line" className="mt-px shrink-0" aria-hidden />
          {t('tools.ic.privacy')}
        </p>
      </ToolPanel>

      {result && (
        <>
          <ToolPanel
            title={t('tools.ic.balance')}
            icon="mingcute:wallet-4-line"
            actions={
              <ToolButton size="sm" icon="mingcute:download-2-line" onClick={downloadCsv} disabled={!entries.length}>
                {t('tools.ic.downloadCsv')}
              </ToolButton>
            }
          >
            {result.example && <Notice className="mb-4">{t('tools.ic.exampleNote')}</Notice>}
            <p className="text-4xl font-bold tabular-nums text-gray-900 dark:text-white" data-testid="ic-balance">
              {entries.length ? yen.format(entries[0].balance) : '–'}
            </p>
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
              <div className="flex gap-1">
                <dt>{t('tools.ic.cardId')}:</dt>
                <dd className="font-mono">{result.dump.idm}</dd>
              </div>
              <div className="flex gap-1">
                <dt>{t('tools.ic.uses')}:</dt>
                <dd>{entries.length}</dd>
              </div>
            </dl>
            {stationsFailed && (
              <Notice tone="warning" className="mt-4">
                {t('tools.ic.stationsFailed')}
              </Notice>
            )}
          </ToolPanel>

          <ToolPanel title={t('tools.ic.passes')} icon="mingcute:ticket-line">
            {passes.length ? (
              <ul className="flex flex-col gap-3">
                {passes.map((pass, index) => {
                  const from = stationOf(pass.fromCode) ?? stationOf(pass.fromCodeAlt)
                  const to = stationOf(pass.toCode) ?? stationOf(pass.toCodeAlt)
                  const valid = Date.UTC(pass.end.year, pass.end.month - 1, pass.end.day) >= todayUtc
                  const typeKey = `tools.ic.pass_${pass.type}`
                  const typeLabel = t(typeKey) === typeKey ? t('tools.ic.pass_other') : t(typeKey)
                  return (
                    <li key={index} className="rounded-xl border border-gray-200 p-3 dark:border-zinc-800">
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 font-medium text-accent">{typeLabel}</span>
                        <span
                          className={clsxm(
                            'rounded-full px-2 py-0.5 font-medium',
                            valid
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
                          )}
                        >
                          {valid ? t('tools.ic.passValid') : t('tools.ic.passExpired')}
                        </span>
                      </div>
                      <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
                        {stationText(pass.fromCode, from)}
                        <Icon icon="mingcute:arrow-right-line" className="text-gray-400" aria-hidden />
                        <span className="sr-only">→</span>
                        {stationText(pass.toCode, to)}
                      </p>
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        {t('tools.ic.passPeriod', { start: formatDate(pass.start), end: formatDate(pass.end) })}
                      </p>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-sm text-gray-500">{t('tools.ic.noPass')}</p>
            )}
          </ToolPanel>

          <ToolPanel title={t('tools.ic.history')} icon="mingcute:history-line">
            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t('tools.ic.historyHint')}</p>
            {entries.length ? (
              <div className="-mx-4 overflow-x-auto sm:-mx-5">
                <table className="w-full min-w-[40rem] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-xs text-gray-500 dark:border-zinc-800 dark:text-gray-400">
                      <th className="px-4 py-2 font-medium sm:pl-5">{t('tools.ic.date')}</th>
                      <th className="px-2 py-2 font-medium">{t('tools.ic.type')}</th>
                      <th className="px-2 py-2 font-medium">{t('tools.ic.from')}</th>
                      <th className="px-2 py-2 font-medium">{t('tools.ic.to')}</th>
                      <th className="px-2 py-2 text-right font-medium">{t('tools.ic.amount')}</th>
                      <th className="px-4 py-2 text-right font-medium sm:pr-5">{t('tools.ic.balanceAfter')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry, index) => {
                      const amount = amounts[index]
                      const entryStation = stationOf(entry.entryCode)
                      const exitStation = stationOf(entry.exitCode, entryAreaOf(entry))
                      const stationCell = (code: string | null, station: Station | null | undefined) =>
                        code === null ? (
                          <span className="text-gray-400">–</span>
                        ) : (
                          <span className="flex flex-col">
                            <span className="text-gray-900 dark:text-gray-100">{stationText(code, station)}</span>
                            {station && (
                              <span className="whitespace-nowrap text-xs text-gray-500">
                                {station.line} · {station.company}
                              </span>
                            )}
                          </span>
                        )
                      return (
                        <tr key={index} className="border-b border-gray-100 align-top last:border-0 dark:border-zinc-800/70">
                          <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-gray-700 sm:pl-5 dark:text-gray-300">
                            {formatDate(entry)}
                            {entry.time && <span className="block text-xs text-gray-500">{formatTime(entry.time)}</span>}
                          </td>
                          <td className="px-2 py-2.5">
                            <span className="flex items-start gap-2">
                              <Icon icon={KIND_ICONS[entry.kind]} className="mt-0.5 shrink-0 text-base text-gray-500" aria-hidden />
                              <span className="flex flex-col">
                                <span className="text-gray-900 dark:text-gray-100">{labelFor('process', entry.process)}</span>
                                <span className="text-xs text-gray-500">{labelFor('terminal', entry.terminal)}</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-2 py-2.5">{stationCell(entry.entryCode, entryStation)}</td>
                          <td className="px-2 py-2.5">{stationCell(entry.exitCode, exitStation)}</td>
                          <td
                            className={clsxm(
                              'whitespace-nowrap px-2 py-2.5 text-right tabular-nums',
                              amount !== null && amount > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-700 dark:text-gray-300',
                            )}
                          >
                            {signed(amount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-gray-900 sm:pr-5 dark:text-gray-100">
                            {yen.format(entry.balance)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-gray-500">{t('tools.ic.noHistory')}</p>
            )}
          </ToolPanel>
        </>
      )}
    </div>
  )
}
