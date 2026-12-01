'use client'

import { Icon } from '@/components/tools/Icon'
import { useEffect, useRef, useState } from 'react'
import { useI18n, useTranslation } from '@/i18n'
import { clsxm } from '@/lib/helper'
import { randomId } from '@/lib/tools/files'
import { Checkbox, Notice, ToolButton, ToolPanel } from '../ui'

/**
 * Countdown timers that ring and send a notification when they finish. Each
 * timer stores the moment it ends, so it stays right however much the
 * browser slows a background tab's clocks, and survives a reload.
 */

type TimerStatus = 'idle' | 'running' | 'paused' | 'done'

interface Timer {
  id: string
  label: string
  /** Full length in milliseconds. */
  duration: number
  status: TimerStatus
  /** Running: when it ends (epoch ms). */
  endsAt: number | null
  /** Paused or idle: what's left, in milliseconds. */
  remaining: number
  /** Done: when it finished, and whether the page was open then. */
  finishedAt?: number
  finishedAway?: boolean
}

const STORAGE_KEY = 'tools.timer.v1'
const SETTINGS_KEY = 'tools.timer.settings'
const SW_SCOPE = '/projects/tools/timer'
const PRESETS = [1, 3, 5, 10, 15, 25, 30, 45, 60]
const MAX_SECONDS = 99 * 3600 + 59 * 60 + 59

/** 5:00, 1:04:59 — whole seconds, rounded up so the start shows the full time. */
const formatRemaining = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const remainingOf = (timer: Timer, now: number) =>
  timer.status === 'running' && timer.endsAt !== null ? Math.max(0, timer.endsAt - now) : timer.status === 'done' ? 0 : timer.remaining

const loadTimers = (): Timer[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(saved)) return []
    const now = Date.now()
    // Timers that ran out while the page was closed are shown as done.
    return saved
      .filter((timer): timer is Timer => timer && typeof timer.id === 'string' && typeof timer.duration === 'number')
      .map((timer) =>
        timer.status === 'running' && timer.endsAt !== null && timer.endsAt <= now
          ? { ...timer, status: 'done', remaining: 0, finishedAt: timer.endsAt, finishedAway: true }
          : timer,
      )
  } catch {
    return []
  }
}

/** A short alarm: three rising beeps, generated with Web Audio. */
const beep = (context: AudioContext) => {
  const start = context.currentTime + 0.02
  for (let i = 0; i < 3; i++) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = 880 + i * 220
    const t0 = start + i * 0.22
    gain.gain.setValueAtTime(0, t0)
    gain.gain.linearRampToValueAtTime(0.3, t0 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(t0)
    oscillator.stop(t0 + 0.2)
  }
}

type Permission = NotificationPermission | 'unsupported'

export const CountdownTimer = () => {
  const t = useTranslation()
  const { locale } = useI18n()
  const [timers, setTimers] = useState<Timer[]>([])
  const [loaded, setLoaded] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [hours, setHours] = useState(0)
  const [minutes, setMinutes] = useState(5)
  const [seconds, setSeconds] = useState(0)
  const [label, setLabel] = useState('')
  const [sound, setSound] = useState(true)
  const [permission, setPermission] = useState<Permission>('default')
  /** Timers that finished while this page was open and haven't been dealt with yet. */
  const [alerting, setAlerting] = useState<string[]>([])

  const audioRef = useRef<AudioContext | null>(null)
  const timersRef = useRef(timers)
  const soundRef = useRef(sound)
  useEffect(() => {
    timersRef.current = timers
    soundRef.current = sound
  }, [timers, sound])

  const clock = (time: number) => new Date(time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

  // Restore timers and settings; set up notifications.
  useEffect(() => {
    setTimers(loadTimers())
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
      if (typeof saved.sound === 'boolean') setSound(saved.sound)
    } catch {}
    setLoaded(true)
    setPermission('Notification' in window ? Notification.permission : 'unsupported')
    // Android only shows notifications from a service worker.
    navigator.serviceWorker?.register('/timer-sw.js', { scope: SW_SCOPE }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(timers))
    } catch {}
  }, [timers, loaded])

  /** The audio context starts from a click, so the alarm can play later from a timeout. */
  const unlockAudio = () => {
    if (typeof AudioContext === 'undefined') return
    audioRef.current ??= new AudioContext()
    if (audioRef.current.state === 'suspended') audioRef.current.resume().catch(() => {})
  }

  const notify = async (timer: Timer) => {
    const title = timer.label ? t('tools.timer.notifyTitleNamed', { label: timer.label }) : t('tools.timer.notifyTitle')
    const body = t('tools.timer.notifyBody', { duration: formatRemaining(timer.duration), time: clock(Date.now()) })
    if (soundRef.current && audioRef.current) {
      const context = audioRef.current
      beep(context)
      setTimeout(() => beep(context), 1000)
      setTimeout(() => beep(context), 2000)
    }
    navigator.vibrate?.([300, 150, 300, 150, 600])
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    const options: NotificationOptions = { body, tag: `timer-${timer.id}`, requireInteraction: true, icon: '/icons/icon-192.png' }
    try {
      const registration = await navigator.serviceWorker?.getRegistration(SW_SCOPE)
      if (registration) return await registration.showNotification(title, options)
    } catch {}
    try {
      const notification = new Notification(title, options)
      notification.onclick = () => {
        window.focus()
        notification.close()
      }
    } catch {}
  }

  /** Mark a running timer done (once) and ring. */
  const finish = (id: string) => {
    const timer = timersRef.current.find((entry) => entry.id === id)
    if (!timer || timer.status !== 'running') return
    const done: Timer = { ...timer, status: 'done', endsAt: null, remaining: 0, finishedAt: Date.now(), finishedAway: false }
    timersRef.current = timersRef.current.map((entry) => (entry.id === id ? done : entry))
    setTimers(timersRef.current)
    setAlerting((list) => [...list, id])
    void notify(done)
  }

  // One timeout per running timer, at the moment it ends. (Not chained, so
  // background tabs only round it to the second.)
  const schedule = timers
    .filter((timer) => timer.status === 'running')
    .map((timer) => `${timer.id}@${timer.endsAt}`)
    .join(',')
  useEffect(() => {
    if (!schedule) return
    const handles = schedule.split(',').map((entry) => {
      const [id, endsAt] = entry.split('@')
      return setTimeout(() => finish(id), Math.max(0, Number(endsAt) - Date.now()))
    })
    return () => handles.forEach(clearTimeout)
  }, [schedule]) // eslint-disable-line react-hooks/exhaustive-deps

  // Redraw while something is counting (and catch any timeout the browser delayed).
  const counting = timers.some((timer) => timer.status === 'running')
  useEffect(() => {
    if (!counting) return
    const interval = setInterval(() => {
      const current = Date.now()
      setNow(current)
      for (const timer of timersRef.current) {
        if (timer.status === 'running' && timer.endsAt !== null && timer.endsAt <= current) finish(timer.id)
      }
    }, 250)
    return () => clearInterval(interval)
  }, [counting]) // eslint-disable-line react-hooks/exhaustive-deps

  // The tab title shows the next timer to end, or that one is done.
  const done = timers.filter((timer) => timer.status === 'done' && alerting.includes(timer.id))
  const next = timers
    .filter((timer) => timer.status === 'running')
    .sort((a, b) => (a.endsAt ?? 0) - (b.endsAt ?? 0))[0]
  const tabTitle = done.length
    ? t('tools.timer.tabDone', { label: done[0].label || t('tools.timer.defaultLabel') })
    : next
      ? `${formatRemaining(remainingOf(next, now))} · ${next.label || t('tools.timer.defaultLabel')}`
      : null
  useEffect(() => {
    if (!tabTitle) return
    const original = document.title
    document.title = tabTitle
    return () => {
      document.title = original
    }
  }, [tabTitle])

  const update = (id: string, change: (timer: Timer) => Timer) => {
    setTimers((list) => list.map((timer) => (timer.id === id ? change(timer) : timer)))
    setAlerting((list) => list.filter((entry) => entry !== id))
  }

  const start = (totalSeconds: number, name = label.trim()) => {
    if (totalSeconds <= 0) return
    unlockAudio()
    const duration = Math.min(totalSeconds, MAX_SECONDS) * 1000
    const current = Date.now()
    setNow(current)
    setTimers((list) => [{ id: randomId(), label: name, duration, status: 'running', endsAt: current + duration, remaining: duration }, ...list])
    setLabel('')
  }

  const pause = (timer: Timer) =>
    update(timer.id, (entry) => ({ ...entry, status: 'paused', remaining: remainingOf(entry, Date.now()), endsAt: null }))
  const resume = (timer: Timer) => {
    unlockAudio()
    const current = Date.now()
    setNow(current)
    update(timer.id, (entry) => ({ ...entry, status: 'running', endsAt: current + entry.remaining }))
  }
  const restart = (timer: Timer) => {
    unlockAudio()
    const current = Date.now()
    setNow(current)
    update(timer.id, (entry) => ({ ...entry, status: 'running', endsAt: current + entry.duration, remaining: entry.duration, finishedAt: undefined }))
  }
  const addMinute = (timer: Timer) => {
    unlockAudio()
    const current = Date.now()
    setNow(current)
    update(timer.id, (entry) =>
      entry.status === 'running' && entry.endsAt !== null
        ? { ...entry, endsAt: entry.endsAt + 60_000, duration: entry.duration + 60_000 }
        : entry.status === 'done'
          ? { ...entry, status: 'running', endsAt: current + 60_000, remaining: 60_000, finishedAt: undefined }
          : { ...entry, remaining: entry.remaining + 60_000, duration: entry.duration + 60_000 },
    )
  }
  const remove = (timer: Timer) => {
    setTimers((list) => list.filter((entry) => entry.id !== timer.id))
    setAlerting((list) => list.filter((entry) => entry !== timer.id))
  }
  const dismiss = (timer: Timer) => update(timer.id, (entry) => ({ ...entry, status: 'idle', remaining: entry.duration, finishedAt: undefined }))

  const enableNotifications = async () => {
    if (!('Notification' in window)) return
    unlockAudio()
    setPermission(await Notification.requestPermission())
  }

  const setSoundSetting = (value: boolean) => {
    setSound(value)
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sound: value }))
    } catch {}
  }

  const totalSeconds = hours * 3600 + minutes * 60 + seconds
  const numberField = (value: number, set: (value: number) => void, max: number, name: string) => (
    <label className="flex flex-col items-center gap-1">
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        value={value}
        onChange={(event) => set(Math.min(max, Math.max(0, Math.floor(Number(event.target.value) || 0))))}
        onFocus={(event) => event.target.select()}
        aria-label={name}
        className="w-20 rounded-xl border border-gray-300 bg-white py-2 text-center font-mono text-3xl tabular-nums text-gray-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100"
      />
      <span className="text-xs text-gray-500 dark:text-gray-400">{name}</span>
    </label>
  )

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <ToolPanel title={t('tools.timer.newTimer')} icon="mingcute:add-line">
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              start(totalSeconds)
            }}
          >
            <div className="flex flex-wrap items-start justify-center gap-2 sm:justify-start">
              {numberField(hours, setHours, 99, t('tools.timer.hours'))}
              <span className="pt-2 font-mono text-3xl text-gray-400">:</span>
              {numberField(minutes, setMinutes, 59, t('tools.timer.minutes'))}
              <span className="pt-2 font-mono text-3xl text-gray-400">:</span>
              {numberField(seconds, setSeconds, 59, t('tools.timer.seconds'))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={label}
                maxLength={60}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={t('tools.timer.labelPlaceholder')}
                aria-label={t('tools.timer.label')}
                className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100"
              />
              <ToolButton type="submit" variant="primary" icon="mingcute:play-line" disabled={totalSeconds <= 0}>
                {t('tools.timer.start')}
              </ToolButton>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-xs text-gray-500 dark:text-gray-400">{t('tools.timer.presets')}</span>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((preset) => (
                  <ToolButton key={preset} size="sm" onClick={() => start(preset * 60)}>
                    {preset < 60 ? t('tools.timer.presetMinutes', { count: preset }) : t('tools.timer.presetHours', { count: preset / 60 })}
                  </ToolButton>
                ))}
              </div>
            </div>
          </form>
        </ToolPanel>

        <ToolPanel title={t('tools.timer.timers', { count: timers.length })} icon="mingcute:time-line">
          {timers.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('tools.timer.none')}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {timers.map((timer) => {
                const left = remainingOf(timer, now)
                const fraction = timer.duration ? left / timer.duration : 0
                const isDone = timer.status === 'done'
                const radius = 44
                const circumference = 2 * Math.PI * radius
                return (
                  <li
                    key={timer.id}
                    data-status={timer.status}
                    className={clsxm(
                      'flex flex-col items-center gap-3 rounded-2xl border p-4',
                      isDone
                        ? 'border-accent bg-accent/10'
                        : 'border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900',
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-gray-900 dark:text-gray-100" title={timer.label}>
                        {timer.label || t('tools.timer.defaultLabel')}
                      </span>
                      <button
                        type="button"
                        onClick={() => remove(timer)}
                        aria-label={t('tools.timer.remove', { label: timer.label || t('tools.timer.defaultLabel') })}
                        className="rounded p-1 text-gray-400 hover:text-red-600"
                      >
                        <Icon icon="mingcute:delete-2-line" aria-hidden />
                      </button>
                    </div>
                    <div className="relative flex size-36 items-center justify-center">
                      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
                        <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="5" className="stroke-gray-200 dark:stroke-zinc-800" />
                        <circle
                          cx="50"
                          cy="50"
                          r={radius}
                          fill="none"
                          strokeWidth="5"
                          strokeLinecap="round"
                          className={clsxm('stroke-accent', timer.status === 'running' && 'transition-[stroke-dashoffset] duration-300 ease-linear')}
                          strokeDasharray={circumference}
                          strokeDashoffset={circumference * (1 - fraction)}
                        />
                      </svg>
                      <span
                        role="timer"
                        aria-live="off"
                        className={clsxm(
                          'relative font-mono font-semibold tabular-nums text-gray-900 dark:text-gray-100',
                          left >= 3600_000 ? 'text-2xl' : 'text-3xl',
                          isDone && 'text-accent',
                          alerting.includes(timer.id) && 'animate-pulse',
                        )}
                      >
                        {formatRemaining(left)}
                      </span>
                    </div>
                    <p className="min-h-4 text-xs text-gray-500 dark:text-gray-400" aria-live="polite">
                      {timer.status === 'running' && timer.endsAt !== null && t('tools.timer.endsAt', { time: clock(timer.endsAt) })}
                      {timer.status === 'paused' && t('tools.timer.paused')}
                      {isDone &&
                        timer.finishedAt &&
                        (timer.finishedAway
                          ? t('tools.timer.doneAway', { time: clock(timer.finishedAt) })
                          : t('tools.timer.doneAt', { time: clock(timer.finishedAt) }))}
                      {timer.status === 'idle' && formatRemaining(timer.duration)}
                    </p>
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {timer.status === 'running' && (
                        <ToolButton size="sm" variant="primary" icon="mingcute:pause-line" onClick={() => pause(timer)}>
                          {t('tools.timer.pause')}
                        </ToolButton>
                      )}
                      {timer.status === 'paused' && (
                        <ToolButton size="sm" variant="primary" icon="mingcute:play-line" onClick={() => resume(timer)}>
                          {t('tools.timer.resume')}
                        </ToolButton>
                      )}
                      {(timer.status === 'idle' || isDone) && (
                        <ToolButton size="sm" variant="primary" icon="mingcute:play-line" onClick={() => restart(timer)}>
                          {t('tools.timer.startAgain')}
                        </ToolButton>
                      )}
                      <ToolButton size="sm" icon="mingcute:add-line" onClick={() => addMinute(timer)}>
                        {t('tools.timer.addMinute')}
                      </ToolButton>
                      {(timer.status === 'running' || timer.status === 'paused') && (
                        <ToolButton size="sm" variant="ghost" icon="mingcute:refresh-anticlockwise-1-line" onClick={() => restart(timer)}>
                          {t('tools.timer.restart')}
                        </ToolButton>
                      )}
                      {isDone && (
                        <ToolButton size="sm" variant="ghost" icon="mingcute:check-line" onClick={() => dismiss(timer)}>
                          {t('tools.timer.dismiss')}
                        </ToolButton>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </ToolPanel>
      </div>

      {/* On phones, put the notification switch first until it has been answered. */}
      <div className={clsxm('flex flex-col gap-4 self-start lg:sticky lg:top-24', permission === 'default' && 'order-first lg:order-none')}>
        <ToolPanel title={t('tools.timer.alerts')} icon="mingcute:notification-line">
          <div className="flex flex-col gap-3">
            {permission === 'granted' && <Notice tone="info">{t('tools.timer.notifyOn')}</Notice>}
            {permission === 'denied' && <Notice tone="warning">{t('tools.timer.notifyDenied')}</Notice>}
            {permission === 'unsupported' && <Notice tone="warning">{t('tools.timer.notifyUnsupported')}</Notice>}
            {permission === 'default' && (
              <ToolButton variant="primary" icon="mingcute:notification-line" onClick={enableNotifications}>
                {t('tools.timer.enableNotifications')}
              </ToolButton>
            )}
            <Checkbox checked={sound} onChange={setSoundSetting} label={t('tools.timer.sound')} />
            <ToolButton
              size="sm"
              variant="ghost"
              icon="mingcute:bell-ringing-line"
              onClick={() => {
                unlockAudio()
                void notify({ id: 'test', label: t('tools.timer.testLabel'), duration: 0, status: 'done', endsAt: null, remaining: 0 })
              }}
            >
              {t('tools.timer.test')}
            </ToolButton>
            <p className="text-xs text-gray-500 dark:text-gray-400">{t('tools.timer.keepOpen')}</p>
          </div>
        </ToolPanel>
      </div>
    </div>
  )
}
