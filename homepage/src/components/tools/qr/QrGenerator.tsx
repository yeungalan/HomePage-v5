'use client'

import { Icon } from '@/components/tools/Icon'
import type { ReactNode } from 'react'
import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { downloadBlob } from '@/lib/tools/files'
import { Checkbox, DropZone, Field, Notice, Segmented, Select, ToolButton, ToolPanel } from '../ui'
import {
  CONTENT_TYPES,
  EMPTY_FIELDS,
  buildPayload,
  parseCoordinate,
  type ContentFields,
  type ContentType,
  type MapFormat,
  type WifiSecurity,
} from './payload'
import {
  DEFAULT_STYLE,
  ECC_LEVELS,
  MAX_BYTES,
  canvasToBlob,
  contrastIssue,
  cornerColorOf,
  drawQr,
  loadLogo,
  toCanvas,
  toSvg,
  type CornerStyle,
  type DotStyle,
  type Ecc,
  type QrLogo,
  type QrStyle,
} from './render'

/**
 * QR code generator: text and links, Wi-Fi, contacts, email, SMS, phone,
 * places and events, drawn in the chosen colours and shapes with an optional
 * logo, saved as PNG or SVG. Where the browser has a BarcodeDetector, the
 * result is read back to check that it scans.
 */

const STYLE_KEY = 'tools.qr.style.v1'
const PNG_SIZES = [256, 512, 1024, 2048, 4096]

const INPUT_CLASS =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-accent/50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100 dark:placeholder:text-gray-500'

const loadStyle = (): QrStyle => {
  try {
    const saved = JSON.parse(localStorage.getItem(STYLE_KEY) ?? '{}')
    if (!saved || typeof saved !== 'object') return DEFAULT_STYLE
    const style = { ...DEFAULT_STYLE }
    for (const key of Object.keys(DEFAULT_STYLE) as (keyof QrStyle)[]) {
      if (typeof saved[key] === typeof DEFAULT_STYLE[key]) (style as Record<string, unknown>)[key] = saved[key]
    }
    return style
  } catch {
    return DEFAULT_STYLE
  }
}

/** A labelled text input or textarea. */
const TextField = ({
  label,
  value,
  onChange,
  placeholder,
  hint,
  multiline,
  rows = 3,
  type = 'text',
  inputMode,
  autoComplete = 'off',
  className,
  trailing,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: ReactNode
  multiline?: boolean
  rows?: number
  type?: string
  inputMode?: 'text' | 'email' | 'tel' | 'url' | 'decimal' | 'numeric'
  autoComplete?: string
  className?: string
  trailing?: ReactNode
}) => {
  const id = useId()
  return (
    <Field label={label} htmlFor={id} hint={hint} className={className}>
      {multiline ? (
        <textarea
          id={id}
          value={value}
          rows={rows}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          className={clsxm(INPUT_CLASS, 'resize-y')}
        />
      ) : (
        <div className="relative">
          <input
            id={id}
            type={type}
            value={value}
            placeholder={placeholder}
            inputMode={inputMode}
            autoComplete={autoComplete}
            spellCheck={false}
            onChange={(event) => onChange(event.target.value)}
            className={clsxm(INPUT_CLASS, trailing && 'pr-10')}
          />
          {trailing && <div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div>}
        </div>
      )}
    </Field>
  )
}

const ColorField = ({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) => (
  <label className={clsxm('flex flex-col gap-1.5', disabled && 'opacity-45')}>
    <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{label}</span>
    <span className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white p-1 pr-2.5 dark:border-zinc-700 dark:bg-zinc-800">
      <input
        type="color"
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 w-9 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 disabled:cursor-not-allowed"
      />
      <span className="font-mono text-xs uppercase text-gray-700 dark:text-gray-300">{value}</span>
    </span>
  </label>
)

type CopyState = { tone: 'info' | 'error'; text: string } | null

export const QrGenerator = () => {
  const t = useTranslation()
  const [type, setType] = useState<ContentType>('text')
  const [fields, setFields] = useState<ContentFields>(EMPTY_FIELDS)
  const [style, setStyle] = useState<QrStyle>(DEFAULT_STYLE)
  const [loaded, setLoaded] = useState(false)
  const [logo, setLogo] = useState<(QrLogo & { name: string }) | null>(null)
  const [logoError, setLogoError] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [message, setMessage] = useState<CopyState>(null)
  const [verified, setVerified] = useState<{ rendered: object; result: 'ok' | 'fail' } | null>(null)
  const [canShare, setCanShare] = useState(false)

  useEffect(() => {
    setStyle(loadStyle())
    setLoaded(true)
    try {
      setCanShare(
        typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [new File([''], 'qr.png', { type: 'image/png' })] }),
      )
    } catch {}
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(STYLE_KEY, JSON.stringify(style))
    } catch {}
  }, [style, loaded])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), 4000)
    return () => clearTimeout(timer)
  }, [message])

  const set = <K extends keyof ContentFields>(key: K) => (value: ContentFields[K]) =>
    setFields((current) => ({ ...current, [key]: value }))
  const setStyleValue = <K extends keyof QrStyle>(key: K) => (value: QrStyle[K]) =>
    setStyle((current) => ({ ...current, [key]: value }))

  // A logo covers part of the code, so it gets the most error correction.
  const ecc: Ecc = logo ? 'H' : style.ecc
  const payload = useDeferredValue(useMemo(() => buildPayload(type, fields), [type, fields]))
  const bytes = useMemo(() => new TextEncoder().encode(payload).length, [payload])

  // Colours don't change the drawing, so dragging a colour picker doesn't re-encode.
  const { dots, corners, margin, logoSize, logoClear } = style
  const { drawing, error } = useMemo(() => {
    if (!payload) return { drawing: null, error: null }
    try {
      return { drawing: drawQr(payload, { ecc, dots, corners, margin, logoSize, logoClear }, logo), error: null }
    } catch (caught) {
      return { drawing: null, error: caught instanceof RangeError && /too long/i.test(caught.message) ? 'tooLong' : 'invalid' }
    }
  }, [payload, ecc, dots, corners, margin, logoSize, logoClear, logo])

  // Read the code back where the browser can (Chrome on Android and macOS, for example).
  // The result counts only for the image it was checked on.
  const rendered = useMemo(() => ({ drawing, style, logo }), [drawing, style, logo])
  const verify = verified?.rendered === rendered ? verified.result : null
  useEffect(() => {
    if (!drawing) return
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector
    if (!Detector) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const formats = await Detector.getSupportedFormats?.()
        if (formats && !formats.includes('qr_code')) return
        const canvas = toCanvas(drawing, style, logo, 640, true)
        const found = await new Detector({ formats: ['qr_code'] }).detect(canvas)
        const normalise = (text: string) => text.replace(/\r\n/g, '\n')
        if (!cancelled) {
          const ok = found.some((code) => normalise(code.rawValue) === normalise(payload))
          setVerified({ rendered, result: ok ? 'ok' : 'fail' })
        }
      } catch {}
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [rendered, payload]) // eslint-disable-line react-hooks/exhaustive-deps

  const fileName = `qr-${type}`
  const contrast = style.transparent
    ? null
    : (contrastIssue(style.foreground, style.background) ?? contrastIssue(cornerColorOf(style), style.background))

  const pngBlob = () => {
    if (!drawing) throw new Error('Nothing to draw')
    return canvasToBlob(toCanvas(drawing, style, logo, style.pngSize))
  }

  const downloadPng = async () => {
    try {
      downloadBlob(await pngBlob(), `${fileName}.png`)
    } catch (caught) {
      setMessage({ tone: 'error', text: t('tools.qr.saveFailed', { message: (caught as Error).message }) })
    }
  }

  const downloadSvg = () => {
    if (!drawing) return
    downloadBlob(new Blob([toSvg(drawing, style, logo)], { type: 'image/svg+xml' }), `${fileName}.svg`)
  }

  const copyImage = async () => {
    try {
      // Safari needs the ClipboardItem made during the click, with the image still to come.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob() })])
      setMessage({ tone: 'info', text: t('tools.qr.copied') })
    } catch (caught) {
      setMessage({ tone: 'error', text: t('tools.qr.copyFailed', { message: (caught as Error).message }) })
    }
  }

  const share = async () => {
    try {
      const file = new File([await pngBlob()], `${fileName}.png`, { type: 'image/png' })
      await navigator.share({ files: [file] })
    } catch (caught) {
      if ((caught as Error).name !== 'AbortError') {
        setMessage({ tone: 'error', text: t('tools.qr.copyFailed', { message: (caught as Error).message }) })
      }
    }
  }

  const addLogo = async (files: File[]) => {
    const file = files.find((entry) => entry.type.startsWith('image/') || /\.svg$/i.test(entry.name))
    setLogoError(false)
    if (!file) return setLogoError(true)
    try {
      setLogo({ ...(await loadLogo(file)), name: file.name })
    } catch {
      setLogoError(true)
    }
  }

  const locate = () => {
    if (!navigator.geolocation) return setLocationError(t('tools.qr.locationUnsupported'))
    setLocating(true)
    setLocationError(null)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false)
        setFields((current) => ({
          ...current,
          latitude: position.coords.latitude.toFixed(6),
          longitude: position.coords.longitude.toFixed(6),
        }))
      },
      (failure) => {
        setLocating(false)
        setLocationError(t('tools.qr.locationError', { message: failure.message }))
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }

  /** Pasting "22.28, 114.15" into the latitude fills both. */
  const setLatitude = (value: string) => {
    const pair = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value)
    if (pair) setFields((current) => ({ ...current, latitude: pair[1], longitude: pair[2] }))
    else set('latitude')(value)
  }

  const coordinatesInvalid =
    type === 'location' &&
    ((fields.latitude.trim() && parseCoordinate(fields.latitude, 90) === null) ||
      (fields.longitude.trim() && parseCoordinate(fields.longitude, 180) === null))

  const contentFields = () => {
    switch (type) {
      case 'text':
        return (
          <TextField
            label={t('tools.qr.types.text')}
            value={fields.text}
            onChange={set('text')}
            placeholder={t('tools.qr.textPlaceholder')}
            hint={t('tools.qr.textHint')}
            multiline
            rows={4}
          />
        )
      case 'wifi':
        return (
          <>
            <TextField label={t('tools.qr.wifiSsid')} value={fields.wifiSsid} onChange={set('wifiSsid')} />
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{t('tools.qr.wifiSecurity')}</span>
              <Segmented<WifiSecurity>
                label={t('tools.qr.wifiSecurity')}
                value={fields.wifiSecurity}
                onChange={set('wifiSecurity')}
                options={[
                  { value: 'WPA', label: 'WPA/WPA2/WPA3' },
                  { value: 'WEP', label: 'WEP' },
                  { value: 'nopass', label: t('tools.qr.wifiNone') },
                ]}
              />
            </div>
            {fields.wifiSecurity !== 'nopass' && (
              <TextField
                label={t('tools.qr.wifiPassword')}
                value={fields.wifiPassword}
                onChange={set('wifiPassword')}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPassword((shown) => !shown)}
                    aria-label={showPassword ? t('tools.qr.hidePassword') : t('tools.qr.showPassword')}
                    title={showPassword ? t('tools.qr.hidePassword') : t('tools.qr.showPassword')}
                    className="rounded p-1.5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                  >
                    <Icon icon={showPassword ? 'mingcute:eye-close-line' : 'mingcute:eye-line'} aria-hidden />
                  </button>
                }
              />
            )}
            <Checkbox checked={fields.wifiHidden} onChange={set('wifiHidden')} label={t('tools.qr.wifiHidden')} />
            <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.qr.wifiHint')}</p>
          </>
        )
      case 'contact':
        return (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label={t('tools.qr.firstName')} value={fields.firstName} onChange={set('firstName')} autoComplete="given-name" />
              <TextField label={t('tools.qr.lastName')} value={fields.lastName} onChange={set('lastName')} autoComplete="family-name" />
              <TextField label={t('tools.qr.org')} value={fields.org} onChange={set('org')} autoComplete="organization" />
              <TextField label={t('tools.qr.jobTitle')} value={fields.jobTitle} onChange={set('jobTitle')} autoComplete="organization-title" />
              <TextField label={t('tools.qr.phone')} value={fields.contactPhone} onChange={set('contactPhone')} type="tel" inputMode="tel" autoComplete="tel" />
              <TextField label={t('tools.qr.email')} value={fields.contactEmail} onChange={set('contactEmail')} type="email" inputMode="email" autoComplete="email" />
            </div>
            <TextField label={t('tools.qr.website')} value={fields.website} onChange={set('website')} type="url" inputMode="url" placeholder="https://" autoComplete="url" />
            <TextField label={t('tools.qr.address')} value={fields.address} onChange={set('address')} multiline rows={2} />
          </>
        )
      case 'email':
        return (
          <>
            <TextField label={t('tools.qr.emailTo')} value={fields.emailTo} onChange={set('emailTo')} type="email" inputMode="email" />
            <TextField label={t('tools.qr.emailSubject')} value={fields.emailSubject} onChange={set('emailSubject')} />
            <TextField label={t('tools.qr.message')} value={fields.emailBody} onChange={set('emailBody')} multiline rows={4} />
          </>
        )
      case 'sms':
        return (
          <>
            <TextField label={t('tools.qr.phone')} value={fields.smsNumber} onChange={set('smsNumber')} type="tel" inputMode="tel" placeholder={t('tools.qr.phonePlaceholder')} />
            <TextField label={t('tools.qr.message')} value={fields.smsMessage} onChange={set('smsMessage')} multiline rows={3} />
          </>
        )
      case 'phone':
        return (
          <TextField
            label={t('tools.qr.phone')}
            value={fields.phone}
            onChange={set('phone')}
            type="tel"
            inputMode="tel"
            placeholder={t('tools.qr.phonePlaceholder')}
            hint={t('tools.qr.phoneHint')}
          />
        )
      case 'location':
        return (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label={t('tools.qr.latitude')} value={fields.latitude} onChange={setLatitude} inputMode="decimal" placeholder="22.2783" />
              <TextField label={t('tools.qr.longitude')} value={fields.longitude} onChange={set('longitude')} inputMode="decimal" placeholder="114.1747" />
            </div>
            <div>
              <ToolButton size="sm" icon="mingcute:location-line" onClick={locate} disabled={locating}>
                {locating ? t('tools.qr.locating') : t('tools.qr.useMyLocation')}
              </ToolButton>
            </div>
            {locationError && <Notice tone="error">{locationError}</Notice>}
            {coordinatesInvalid && <Notice tone="warning">{t('tools.qr.coordinatesInvalid')}</Notice>}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{t('tools.qr.mapFormat')}</span>
              <Segmented<MapFormat>
                label={t('tools.qr.mapFormat')}
                value={fields.mapFormat}
                onChange={set('mapFormat')}
                options={[
                  { value: 'google', label: 'Google Maps' },
                  { value: 'apple', label: 'Apple Maps' },
                  { value: 'geo', label: t('tools.qr.mapGeo') },
                ]}
              />
              <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.qr.mapHint')}</p>
            </div>
          </>
        )
      case 'event':
        return (
          <>
            <TextField label={t('tools.qr.eventTitle')} value={fields.eventTitle} onChange={set('eventTitle')} />
            <Checkbox
              checked={fields.eventAllDay}
              onChange={(allDay) =>
                setFields((current) => ({
                  ...current,
                  eventAllDay: allDay,
                  // Keep the dates when switching between date and date-and-time inputs.
                  eventStart: allDay ? current.eventStart.slice(0, 10) : current.eventStart && `${current.eventStart.slice(0, 10)}T09:00`,
                  eventEnd: allDay ? current.eventEnd.slice(0, 10) : current.eventEnd && `${current.eventEnd.slice(0, 10)}T10:00`,
                }))
              }
              label={t('tools.qr.eventAllDay')}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={t('tools.qr.eventStart')}
                value={fields.eventStart}
                onChange={set('eventStart')}
                type={fields.eventAllDay ? 'date' : 'datetime-local'}
              />
              <TextField
                label={t('tools.qr.eventEnd')}
                value={fields.eventEnd}
                onChange={set('eventEnd')}
                type={fields.eventAllDay ? 'date' : 'datetime-local'}
              />
            </div>
            <TextField label={t('tools.qr.eventLocation')} value={fields.eventLocation} onChange={set('eventLocation')} />
            <TextField label={t('tools.qr.eventDescription')} value={fields.eventDescription} onChange={set('eventDescription')} multiline rows={3} />
            <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.qr.eventHint')}</p>
          </>
        )
    }
  }

  const checkerboard = {
    backgroundImage: 'repeating-conic-gradient(#d4d4d8 0% 25%, #f4f4f5 0% 50%)',
    backgroundSize: '16px 16px',
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <ToolPanel title={t('tools.qr.content')} icon="mingcute:edit-2-line" className="lg:col-start-1">
        <div className="flex flex-col gap-4">
          <div role="radiogroup" aria-label={t('tools.qr.type')} className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
            {CONTENT_TYPES.map((entry) => (
              <button
                key={entry.type}
                type="button"
                role="radio"
                aria-checked={type === entry.type}
                onClick={() => setType(entry.type)}
                className={clsxm(
                  'flex flex-col items-center gap-1 rounded-xl border px-1 py-2.5 text-xs font-medium transition',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  type === entry.type
                    ? 'border-accent bg-accent/10 text-gray-900 dark:text-white'
                    : 'border-gray-200 text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:border-zinc-800 dark:text-gray-400 dark:hover:border-zinc-700 dark:hover:text-gray-100',
                )}
              >
                <Icon icon={entry.icon} className="text-xl" aria-hidden />
                <span className="text-center leading-tight">{t(`tools.qr.types.${entry.type}`)}</span>
              </button>
            ))}
          </div>
          {contentFields()}
        </div>
      </ToolPanel>

      {/* On phones the preview comes straight after the content; on wide screens it stays beside everything. */}
      <div className="flex flex-col gap-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-3 lg:row-start-1">
        <ToolPanel title={t('tools.qr.preview')} icon="mingcute:qrcode-line">
          <div className="flex flex-col gap-4">
            <div
              className="mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-xl border border-gray-200 dark:border-zinc-800"
              style={drawing && style.transparent ? checkerboard : undefined}
            >
              {drawing ? (
                <svg
                  role="img"
                  aria-label={t('tools.qr.previewLabel')}
                  data-version={drawing.version}
                  viewBox={`0 0 ${drawing.size} ${drawing.size}`}
                  className="block size-full"
                >
                  {!style.transparent && <rect width={drawing.size} height={drawing.size} fill={style.background} />}
                  <path d={drawing.dotsPath} fill={style.foreground} fillRule="evenodd" />
                  <path d={drawing.cornersPath} fill={cornerColorOf(style)} fillRule="evenodd" />
                  {logo && drawing.logoBox && (
                    <image
                      href={logo.src}
                      x={drawing.logoBox.x}
                      y={drawing.logoBox.y}
                      width={drawing.logoBox.width}
                      height={drawing.logoBox.height}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  )}
                </svg>
              ) : (
                <div className="flex size-full flex-col items-center justify-center gap-3 bg-gray-50 p-6 text-center text-sm text-gray-500 dark:bg-zinc-900/60 dark:text-gray-400">
                  <Icon icon="mingcute:qrcode-2-line" className="text-6xl opacity-30" aria-hidden />
                  {error ? null : t('tools.qr.empty')}
                </div>
              )}
            </div>

            {error === 'tooLong' && (
              <Notice tone="error">{t('tools.qr.tooLong', { bytes, max: MAX_BYTES[ecc], level: ecc })}</Notice>
            )}
            {error === 'invalid' && <Notice tone="error">{t('tools.qr.invalid')}</Notice>}

            {drawing && (
              <p className="text-center text-xs text-gray-500 dark:text-gray-400" data-testid="qr-info">
                {t('tools.qr.info', { version: drawing.version, modules: drawing.modules, bytes, level: ecc })}
              </p>
            )}
            {drawing && verify === 'ok' && (
              <p className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <Icon icon="mingcute:check-circle-line" aria-hidden />
                {t('tools.qr.verifyOk')}
              </p>
            )}
            {drawing && verify === 'fail' && <Notice tone="warning">{t('tools.qr.verifyFail')}</Notice>}
            {drawing && contrast === 'inverted' && <Notice tone="warning">{t('tools.qr.contrastInverted')}</Notice>}
            {drawing && contrast === 'low' && <Notice tone="warning">{t('tools.qr.contrastLow')}</Notice>}

            <Field label={t('tools.qr.pngSize')} htmlFor="qr-png-size">
              <Select
                id="qr-png-size"
                value={style.pngSize}
                onChange={(event) => setStyleValue('pngSize')(Number(event.target.value))}
              >
                {PNG_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size} × {size} px
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <ToolButton variant="primary" icon="mingcute:download-2-line" disabled={!drawing} onClick={downloadPng}>
                PNG
              </ToolButton>
              <ToolButton variant="primary" icon="mingcute:download-2-line" disabled={!drawing} onClick={downloadSvg}>
                SVG
              </ToolButton>
              <ToolButton icon="mingcute:copy-2-line" disabled={!drawing} onClick={copyImage} className={canShare ? '' : 'col-span-2'}>
                {t('tools.qr.copy')}
              </ToolButton>
              {canShare && (
                <ToolButton icon="mingcute:share-forward-line" disabled={!drawing} onClick={share}>
                  {t('tools.qr.share')}
                </ToolButton>
              )}
            </div>
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
            <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.qr.printHint')}</p>
            {payload && (
              <details className="group text-xs">
                <summary className="cursor-pointer select-none text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100">
                  {t('tools.qr.encoded')}
                </summary>
                <pre
                  data-testid="qr-payload"
                  className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-gray-50 p-2.5 font-mono text-gray-800 dark:bg-zinc-950 dark:text-gray-200"
                >
                  {payload}
                </pre>
              </details>
            )}
          </div>
        </ToolPanel>
      </div>

      <ToolPanel
        title={t('tools.qr.style')}
        icon="mingcute:palette-line"
        className="lg:col-start-1"
        actions={
          <ToolButton size="sm" variant="ghost" icon="mingcute:refresh-anticlockwise-1-line" onClick={() => setStyle({ ...DEFAULT_STYLE, pngSize: style.pngSize })}>
            {t('tools.qr.resetStyle')}
          </ToolButton>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{t('tools.qr.ecc')}</span>
            <div>
              <Segmented<Ecc>
                label={t('tools.qr.ecc')}
                value={ecc}
                onChange={setStyleValue('ecc')}
                options={ECC_LEVELS.map(({ level, percent }) => ({
                  value: level,
                  label: <span className="whitespace-nowrap">{`${level} · ${percent}%`}</span>,
                  title: t('tools.qr.eccTitle', { percent }),
                }))}
              />
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">{logo ? t('tools.qr.eccLogo') : t('tools.qr.eccHint')}</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{t('tools.qr.dots')}</span>
              <div>
                <Segmented<DotStyle>
                  label={t('tools.qr.dots')}
                  value={style.dots}
                  onChange={setStyleValue('dots')}
                  options={[
                    { value: 'square', label: t('tools.qr.shapeSquare') },
                    { value: 'rounded', label: t('tools.qr.shapeRounded') },
                    { value: 'dots', label: t('tools.qr.shapeDots') },
                  ]}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{t('tools.qr.corners')}</span>
              <div>
                <Segmented<CornerStyle>
                  label={t('tools.qr.corners')}
                  value={style.corners}
                  onChange={setStyleValue('corners')}
                  options={[
                    { value: 'square', label: t('tools.qr.shapeSquare') },
                    { value: 'rounded', label: t('tools.qr.shapeRounded') },
                    { value: 'circle', label: t('tools.qr.shapeCircle') },
                  ]}
                />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <ColorField label={t('tools.qr.foreground')} value={style.foreground} onChange={setStyleValue('foreground')} />
              <ColorField
                label={t('tools.qr.background')}
                value={style.background}
                onChange={setStyleValue('background')}
                disabled={style.transparent}
              />
              {style.separateCorners && (
                <ColorField label={t('tools.qr.cornerColor')} value={style.cornerColor} onChange={setStyleValue('cornerColor')} />
              )}
            </div>
            <Checkbox
              checked={style.separateCorners}
              onChange={(separate) =>
                setStyle((current) => ({
                  ...current,
                  separateCorners: separate,
                  cornerColor: separate && !current.separateCorners ? current.foreground : current.cornerColor,
                }))
              }
              label={t('tools.qr.separateCorners')}
            />
            <Checkbox
              checked={style.transparent}
              onChange={setStyleValue('transparent')}
              label={t('tools.qr.transparent')}
              description={t('tools.qr.transparentHint')}
            />
          </div>
          <Field label={t('tools.qr.margin', { count: style.margin })} htmlFor="qr-margin" hint={t('tools.qr.marginHint')}>
            <input
              id="qr-margin"
              type="range"
              min={0}
              max={8}
              step={1}
              value={style.margin}
              onChange={(event) => setStyleValue('margin')(Number(event.target.value))}
              className="w-full accent-[var(--color-accent)]"
            />
          </Field>
        </div>
      </ToolPanel>

      <ToolPanel title={t('tools.qr.logo')} icon="mingcute:pic-line" className="lg:col-start-1">
        <div className="flex flex-col gap-4">
          {logo ? (
            <div className="flex items-center gap-3">
              <span
                className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 dark:border-zinc-700"
                style={checkerboard}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={logo.src} alt="" className="max-h-full max-w-full object-contain" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-gray-200" title={logo.name}>
                {logo.name}
              </span>
              <ToolButton size="sm" variant="ghost" icon="mingcute:delete-2-line" onClick={() => setLogo(null)}>
                {t('tools.qr.removeLogo')}
              </ToolButton>
            </div>
          ) : (
            <DropZone onFiles={addLogo} accept="image/*,.svg" label={t('tools.qr.addLogo')} className="p-5">
              <Icon icon="mingcute:pic-line" className="text-3xl opacity-60" aria-hidden />
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200">{t('tools.qr.addLogo')}</span>
              <span className="text-xs">{t('tools.qr.logoHint')}</span>
            </DropZone>
          )}
          {logoError && <Notice tone="error">{t('tools.qr.logoError')}</Notice>}
          {logo && (
            <>
              <Field
                label={t('tools.qr.logoSize', { percent: Math.round(style.logoSize * 100) })}
                htmlFor="qr-logo-size"
              >
                <input
                  id="qr-logo-size"
                  type="range"
                  min={0.1}
                  max={0.3}
                  step={0.01}
                  value={style.logoSize}
                  onChange={(event) => setStyleValue('logoSize')(Number(event.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </Field>
              <Checkbox
                checked={style.logoClear}
                onChange={setStyleValue('logoClear')}
                label={t('tools.qr.logoClear')}
                description={t('tools.qr.logoClearHint')}
              />
            </>
          )}
        </div>
      </ToolPanel>
    </div>
  )
}

/** The Shape Detection API's barcode reader (not in TypeScript's DOM types yet). */
interface BarcodeDetectorConstructor {
  new (options?: { formats: string[] }): { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
  getSupportedFormats?: () => Promise<string[]>
}
