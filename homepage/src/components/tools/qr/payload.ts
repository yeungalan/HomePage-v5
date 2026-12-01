/**
 * The text a QR code carries for each kind of content. Phones recognise these
 * formats and offer the matching action: join a Wi-Fi network, save a contact,
 * write an email or text, call, open a map or add a calendar event.
 */

export type ContentType = 'text' | 'wifi' | 'contact' | 'email' | 'sms' | 'phone' | 'location' | 'event'

export const CONTENT_TYPES: { type: ContentType; icon: string }[] = [
  { type: 'text', icon: 'mingcute:link-line' },
  { type: 'wifi', icon: 'mingcute:wifi-line' },
  { type: 'contact', icon: 'mingcute:contacts-2-line' },
  { type: 'email', icon: 'mingcute:mail-line' },
  { type: 'sms', icon: 'mingcute:message-2-line' },
  { type: 'phone', icon: 'mingcute:phone-line' },
  { type: 'location', icon: 'mingcute:map-pin-line' },
  { type: 'event', icon: 'mingcute:calendar-2-line' },
]

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass'
export type MapFormat = 'geo' | 'google' | 'apple'

export interface ContentFields {
  text: string
  wifiSsid: string
  wifiPassword: string
  wifiSecurity: WifiSecurity
  wifiHidden: boolean
  firstName: string
  lastName: string
  org: string
  jobTitle: string
  contactPhone: string
  contactEmail: string
  website: string
  address: string
  emailTo: string
  emailSubject: string
  emailBody: string
  smsNumber: string
  smsMessage: string
  phone: string
  latitude: string
  longitude: string
  mapFormat: MapFormat
  eventTitle: string
  /** `YYYY-MM-DDTHH:mm` (datetime-local), or `YYYY-MM-DD` when all day. */
  eventStart: string
  eventEnd: string
  eventAllDay: boolean
  eventLocation: string
  eventDescription: string
}

export const EMPTY_FIELDS: ContentFields = {
  text: '',
  wifiSsid: '',
  wifiPassword: '',
  wifiSecurity: 'WPA',
  wifiHidden: false,
  firstName: '',
  lastName: '',
  org: '',
  jobTitle: '',
  contactPhone: '',
  contactEmail: '',
  website: '',
  address: '',
  emailTo: '',
  emailSubject: '',
  emailBody: '',
  smsNumber: '',
  smsMessage: '',
  phone: '',
  latitude: '',
  longitude: '',
  mapFormat: 'google',
  eventTitle: '',
  eventStart: '',
  eventEnd: '',
  eventAllDay: false,
  eventLocation: '',
  eventDescription: '',
}

/** Wi-Fi fields escape `\ ; , : "` with a backslash (the ZXing format every phone reads). */
const escapeWifi = (value: string) => value.replace(/([\\;,:"])/g, '\\$1')

/** vCard and iCalendar text values escape `\ ; ,` and newlines. */
const escapeText = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')

/** Keep the digits and a leading +: `+852 1234-5678` → `+85212345678`. */
export const cleanPhone = (value: string) => {
  const trimmed = value.trim()
  const digits = trimmed.replace(/[^\d]/g, '')
  return trimmed.startsWith('+') && digits ? `+${digits}` : digits
}

/** A coordinate as typed, if it is a number within `limit`. */
export const parseCoordinate = (value: string, limit: number): number | null => {
  if (!value.trim()) return null
  const number = Number(value.trim())
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null
}

/** `2026-12-01T09:30` → `20261201T093000`; `2026-12-01` → `20261201`. */
const icsDate = (value: string, allDay: boolean) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value)
  if (!match) return null
  const [, y, m, d, hh = '00', mm = '00'] = match
  return allDay ? `${y}${m}${d}` : `${y}${m}${d}T${hh}${mm}00`
}

/** The day after a `YYYYMMDD` date: an all-day event's end date is exclusive. */
const nextDay = (value: string) => {
  const date = new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(4, 6)) - 1, Number(value.slice(6, 8)) + 1))
  return date.toISOString().slice(0, 10).replace(/-/g, '')
}

/** CRLF-separated lines, leaving out the empty ones. */
const lines = (...entries: (string | false | null | undefined)[]) =>
  entries.filter((entry): entry is string => Boolean(entry)).join('\r\n')

/**
 * The text to encode, or '' when there is nothing to encode yet (so the
 * preview can say so instead of showing an empty code).
 */
export const buildPayload = (type: ContentType, f: ContentFields): string => {
  switch (type) {
    case 'text':
      return f.text
    case 'wifi': {
      if (!f.wifiSsid) return ''
      const password = f.wifiSecurity === 'nopass' ? '' : `P:${escapeWifi(f.wifiPassword)};`
      return `WIFI:T:${f.wifiSecurity};S:${escapeWifi(f.wifiSsid)};${password}${f.wifiHidden ? 'H:true;' : ''};`
    }
    case 'contact': {
      const first = f.firstName.trim()
      const last = f.lastName.trim()
      const fullName = [first, last].filter(Boolean).join(' ') || f.org.trim()
      if (!fullName && !f.contactPhone.trim() && !f.contactEmail.trim()) return ''
      return lines(
        'BEGIN:VCARD',
        'VERSION:3.0',
        `N:${escapeText(last)};${escapeText(first)};;;`,
        `FN:${escapeText(fullName)}`,
        f.org.trim() && `ORG:${escapeText(f.org.trim())}`,
        f.jobTitle.trim() && `TITLE:${escapeText(f.jobTitle.trim())}`,
        cleanPhone(f.contactPhone) && `TEL;TYPE=CELL:${cleanPhone(f.contactPhone)}`,
        f.contactEmail.trim() && `EMAIL:${f.contactEmail.trim()}`,
        f.website.trim() && `URL:${f.website.trim()}`,
        f.address.trim() && `ADR:;;${escapeText(f.address.trim())};;;;`,
        'END:VCARD',
      )
    }
    case 'email': {
      const to = f.emailTo.trim()
      if (!to && !f.emailSubject && !f.emailBody) return ''
      const query = [
        f.emailSubject && `subject=${encodeURIComponent(f.emailSubject)}`,
        f.emailBody && `body=${encodeURIComponent(f.emailBody)}`,
      ].filter(Boolean)
      return `mailto:${to.split(/[\s,;]+/).filter(Boolean).join(',')}${query.length ? `?${query.join('&')}` : ''}`
    }
    case 'sms': {
      const number = cleanPhone(f.smsNumber)
      if (!number && !f.smsMessage) return ''
      return f.smsMessage ? `SMSTO:${number}:${f.smsMessage}` : `SMSTO:${number}`
    }
    case 'phone': {
      const number = cleanPhone(f.phone)
      return number ? `tel:${number}` : ''
    }
    case 'location': {
      const lat = parseCoordinate(f.latitude, 90)
      const lng = parseCoordinate(f.longitude, 180)
      if (lat === null || lng === null) return ''
      if (f.mapFormat === 'geo') return `geo:${lat},${lng}`
      if (f.mapFormat === 'apple') return `https://maps.apple.com/?ll=${lat},${lng}&q=${lat},${lng}`
      return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
    }
    case 'event': {
      const start = icsDate(f.eventStart, f.eventAllDay)
      if (!f.eventTitle.trim() || !start) return ''
      let end = icsDate(f.eventEnd, f.eventAllDay)
      if (f.eventAllDay) end = nextDay(end && end >= start ? end : start)
      else if (end && end < start) end = null
      return lines(
        'BEGIN:VEVENT',
        `SUMMARY:${escapeText(f.eventTitle.trim())}`,
        f.eventAllDay ? `DTSTART;VALUE=DATE:${start}` : `DTSTART:${start}`,
        end && (f.eventAllDay ? `DTEND;VALUE=DATE:${end}` : `DTEND:${end}`),
        f.eventLocation.trim() && `LOCATION:${escapeText(f.eventLocation.trim())}`,
        f.eventDescription.trim() && `DESCRIPTION:${escapeText(f.eventDescription.trim())}`,
        'END:VEVENT',
      )
    }
  }
}
