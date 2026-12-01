/**
 * GPS track maths and export for the speedometer: distances, speeds and
 * statistics from Geolocation fixes, and the track written as GPX, KML,
 * GeoJSON or CSV.
 */

export interface TrackPoint {
  /** Epoch milliseconds. */
  t: number
  lat: number
  lon: number
  /** Metres above the WGS 84 ellipsoid, when the device knows. */
  alt: number | null
  /** Horizontal accuracy in metres (95 % confidence radius). */
  acc: number
  /** Metres per second: the device's own reading, else worked out from the last fix. */
  speed: number | null
  /** Degrees clockwise from true north, when moving. */
  heading: number | null
}

/** One unbroken stretch of recording (pausing starts a new one). */
export type Segment = TrackPoint[]

export type SpeedUnit = 'kmh' | 'mph' | 'kn' | 'ms'

export const UNITS: Record<SpeedUnit, { label: string; factor: number; distanceLabel: string; distanceFactor: number }> = {
  kmh: { label: 'km/h', factor: 3.6, distanceLabel: 'km', distanceFactor: 0.001 },
  mph: { label: 'mph', factor: 2.236936, distanceLabel: 'mi', distanceFactor: 1 / 1609.344 },
  kn: { label: 'kn', factor: 1.943844, distanceLabel: 'nmi', distanceFactor: 1 / 1852 },
  ms: { label: 'm/s', factor: 1, distanceLabel: 'km', distanceFactor: 0.001 },
}

/** Below this (m/s, 1.8 km/h) you count as standing still. */
export const MOVING_SPEED = 0.5
/** Faster than this (m/s, about 1,260 km/h) between two fixes is a glitch. */
const MAX_PLAUSIBLE_SPEED = 350

const EARTH_RADIUS = 6_371_008.8
const rad = (degrees: number) => (degrees * Math.PI) / 180

/** Great-circle distance in metres. */
export const haversine = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * The speed to store for a new fix: the device's reading when it gives one
 * (GPS chips measure it from Doppler shift, which is much steadier), else the
 * distance from the previous fix over the time between them, smoothed.
 */
export const speedFor = (point: Omit<TrackPoint, 'speed'> & { speed: number | null }, previous: TrackPoint | null) => {
  if (point.speed !== null && Number.isFinite(point.speed) && point.speed >= 0) return point.speed
  if (!previous) return null
  const dt = (point.t - previous.t) / 1000
  if (dt < 0.5 || dt > 30) return null
  const d = haversine(previous, point)
  // Movement within the fixes' own uncertainty is noise: standing still reads 0 at once.
  if (d < Math.min(point.acc, previous.acc) / 2) return 0
  const measured = d / dt
  if (measured > MAX_PLAUSIBLE_SPEED) return previous.speed
  return previous.speed ? previous.speed * 0.4 + measured * 0.6 : measured
}

/** Initial bearing from a to b, in degrees clockwise from north. */
export const bearing = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat))
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

/** The device's heading, else the direction of travel since the last fix (when it moved clearly). */
export const headingFor = (point: Omit<TrackPoint, 'speed'>, previous: TrackPoint | null) => {
  if (point.heading !== null) return point.heading
  if (!previous || haversine(previous, point) < Math.max(5, Math.min(point.acc, previous.acc))) return previous?.heading ?? null
  return bearing(previous, point)
}

export interface TrackStats {
  /** Metres. */
  distance: number
  /** Seconds spent moving. */
  movingTime: number
  /** m/s. */
  maxSpeed: number
  /** m/s over the moving time. */
  avgSpeed: number
  points: number
  minAlt: number | null
  maxAlt: number | null
}

export const computeStats = (segments: Segment[]): TrackStats => {
  let distance = 0
  let movingTime = 0
  let maxSpeed = 0
  let points = 0
  let minAlt: number | null = null
  let maxAlt: number | null = null
  for (const segment of segments) {
    points += segment.length
    let anchor: TrackPoint | null = null
    let previous: TrackPoint | null = null
    for (const point of segment) {
      if (point.speed !== null && point.acc <= 50) maxSpeed = Math.max(maxSpeed, point.speed)
      if (point.alt !== null) {
        minAlt = minAlt === null ? point.alt : Math.min(minAlt, point.alt)
        maxAlt = maxAlt === null ? point.alt : Math.max(maxAlt, point.alt)
      }
      if (previous) {
        const dt = (point.t - previous.t) / 1000
        // Gaps (no fix for a while) don't count as moving.
        if (dt > 0 && dt <= 15 && (point.speed ?? 0) >= MOVING_SPEED) movingTime += dt
      }
      previous = point
      // Distance only grows once you've left the last counted fix's noise
      // radius, so standing still doesn't add up jitter.
      if (!anchor) {
        anchor = point
        continue
      }
      const d = haversine(anchor, point)
      const dt = (point.t - anchor.t) / 1000
      if (dt <= 0 || d / dt > MAX_PLAUSIBLE_SPEED) continue
      if (d >= Math.max(3, Math.min(point.acc, anchor.acc) / 2)) {
        distance += d
        anchor = point
      }
    }
  }
  return { distance, movingTime, maxSpeed, avgSpeed: movingTime > 0 ? distance / movingTime : 0, points, minAlt, maxAlt }
}

/** 8-point compass index (0 = north) for a heading. */
export const compassIndex = (heading: number) => Math.round((((heading % 360) + 360) % 360) / 45) % 8

export const formatClock = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Storage (compact arrays, so long tracks fit in localStorage)

type PackedPoint = [number, number, number, number | null, number, number | null, number | null]

const round = (value: number | null, digits: number) => (value === null ? null : Number(value.toFixed(digits)))

export const packSegments = (segments: Segment[]): PackedPoint[][] =>
  segments.map((segment) =>
    segment.map((p) => [p.t, round(p.lat, 6)!, round(p.lon, 6)!, round(p.alt, 1), round(p.acc, 1)!, round(p.speed, 2), round(p.heading, 0)]),
  )

export const unpackSegments = (packed: unknown): Segment[] => {
  if (!Array.isArray(packed)) return []
  return packed
    .filter(Array.isArray)
    .map((segment: unknown[]) =>
      segment
        .filter((p): p is PackedPoint => Array.isArray(p) && p.length === 7 && typeof p[0] === 'number' && typeof p[1] === 'number')
        .map(([t, lat, lon, alt, acc, speed, heading]) => ({ t, lat, lon, alt, acc, speed, heading })),
    )
    .filter((segment) => segment.length > 0)
}

// ---------------------------------------------------------------------------
// Export

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const iso = (t: number) => new Date(t).toISOString()
const nonEmpty = (segments: Segment[]) => segments.filter((segment) => segment.length > 0)

/** GPX 1.1, with speed and course in Garmin's TrackPointExtension (read by Strava, Garmin, GPXSee…). */
export const toGpx = (segments: Segment[], name: string) => {
  const parts = nonEmpty(segments).map((segment) => {
    const points = segment.map((p) => {
      const children = [
        p.alt !== null ? `<ele>${p.alt.toFixed(1)}</ele>` : '',
        `<time>${iso(p.t)}</time>`,
        p.speed !== null || p.heading !== null
          ? `<extensions><gpxtpx:TrackPointExtension>${p.speed !== null ? `<gpxtpx:speed>${p.speed.toFixed(2)}</gpxtpx:speed>` : ''}${
              p.heading !== null ? `<gpxtpx:course>${p.heading.toFixed(0)}</gpxtpx:course>` : ''
            }</gpxtpx:TrackPointExtension></extensions>`
          : '',
      ].join('')
      return `      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${children}</trkpt>`
    })
    return `    <trkseg>\n${points.join('\n')}\n    </trkseg>`
  })
  const first = nonEmpty(segments)[0]?.[0]
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="alanyeung.co speedometer" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata><name>${xml(name)}</name>${first ? `<time>${iso(first.t)}</time>` : ''}</metadata>
  <trk>
    <name>${xml(name)}</name>
${parts.join('\n')}
  </trk>
</gpx>
`
}

/** KML for Google Earth and My Maps: the route as a line, plus start and end pins. */
export const toKml = (segments: Segment[], name: string) => {
  const lines = nonEmpty(segments).map(
    (segment) =>
      `        <LineString><tessellate>1</tessellate><coordinates>${segment
        .map((p) => `${p.lon.toFixed(7)},${p.lat.toFixed(7)}${p.alt !== null ? `,${p.alt.toFixed(1)}` : ''}`)
        .join(' ')}</coordinates></LineString>`,
  )
  const all = nonEmpty(segments).flat()
  const pin = (label: string, p: TrackPoint) =>
    `    <Placemark><name>${xml(label)}</name><TimeStamp><when>${iso(p.t)}</when></TimeStamp><Point><coordinates>${p.lon.toFixed(7)},${p.lat.toFixed(7)}</coordinates></Point></Placemark>`
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${xml(name)}</name>
    <Style id="track"><LineStyle><color>ffb8a633</color><width>4</width></LineStyle></Style>
    <Placemark>
      <name>${xml(name)}</name>
      <styleUrl>#track</styleUrl>
      <MultiGeometry>
${lines.join('\n')}
      </MultiGeometry>
    </Placemark>
${all.length ? `${pin('Start', all[0])}\n${pin('End', all[all.length - 1])}` : ''}
  </Document>
</kml>
`
}

/** GeoJSON: one MultiLineString, with per-point times and speeds as properties (the togeojson convention). */
export const toGeoJson = (segments: Segment[], name: string) => {
  const parts = nonEmpty(segments)
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            name,
            coordTimes: parts.map((segment) => segment.map((p) => iso(p.t))),
            speeds: parts.map((segment) => segment.map((p) => p.speed)),
            accuracies: parts.map((segment) => segment.map((p) => p.acc)),
          },
          geometry: {
            type: 'MultiLineString',
            coordinates: parts.map((segment) =>
              segment.map((p) => (p.alt !== null ? [Number(p.lon.toFixed(7)), Number(p.lat.toFixed(7)), p.alt] : [Number(p.lon.toFixed(7)), Number(p.lat.toFixed(7))])),
            ),
          },
        },
      ],
    },
    null,
    1,
  )
}

/** CSV with one fix per row, for spreadsheets. */
export const toCsv = (segments: Segment[]) => {
  const rows = ['time,latitude,longitude,altitude_m,accuracy_m,speed_kmh,heading_deg,segment']
  nonEmpty(segments).forEach((segment, index) => {
    for (const p of segment) {
      rows.push(
        [
          iso(p.t),
          p.lat.toFixed(7),
          p.lon.toFixed(7),
          p.alt?.toFixed(1) ?? '',
          p.acc.toFixed(1),
          p.speed !== null ? (p.speed * 3.6).toFixed(2) : '',
          p.heading?.toFixed(0) ?? '',
          index + 1,
        ].join(','),
      )
    }
  })
  return `${rows.join('\n')}\n`
}
