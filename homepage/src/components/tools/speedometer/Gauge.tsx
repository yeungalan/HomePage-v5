/**
 * A dial speedometer in SVG: a 240° scale with a needle, the reading in the
 * middle. The scale grows with the fastest speed seen, from 0–20 up.
 */

/** Scale maximum and label step, in the display unit. */
const SCALES: [number, number][] = [
  [20, 5],
  [40, 10],
  [60, 10],
  [100, 20],
  [160, 20],
  [200, 40],
  [300, 50],
  [500, 100],
  [1000, 200],
]

export const gaugeScale = (peak: number) => SCALES.find(([max]) => max >= peak * 1.05) ?? SCALES[SCALES.length - 1]

const START = 150 // degrees clockwise from east: bottom left
const SWEEP = 240
const C = 100

/** Rounded, so the server's and the browser's trigonometry render the same markup. */
const polar = (degrees: number, radius: number): [number, number] => {
  const a = (degrees * Math.PI) / 180
  return [Math.round((C + radius * Math.cos(a)) * 100) / 100, Math.round((C + radius * Math.sin(a)) * 100) / 100]
}

const arc = (radius: number, from: number, to: number) => {
  const [x1, y1] = polar(from, radius)
  const [x2, y2] = polar(to, radius)
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`
}

export const Gauge = ({
  value,
  peak,
  unit,
  label,
  dim,
}: {
  /** In the display unit; null when there's no reading. */
  value: number | null
  /** The fastest so far (display unit), which sets the scale and is marked on it. */
  peak: number
  unit: string
  label: string
  /** Grey the reading out (stale fix). */
  dim?: boolean
}) => {
  const [max, step] = gaugeScale(Math.max(value ?? 0, peak))
  const angleOf = (v: number) => START + (Math.min(Math.max(v, 0), max) / max) * SWEEP
  const needle = angleOf(value ?? 0)
  const ticks: { v: number; major: boolean }[] = []
  for (let v = 0; v <= max + 1e-9; v += step / 2) ticks.push({ v, major: Math.abs(v / step - Math.round(v / step)) < 1e-9 })
  const shown = value === null ? '–' : value >= 10 ? Math.round(value).toString() : value.toFixed(1)

  return (
    <svg viewBox="0 0 200 178" className="w-full max-w-xs" role="img" aria-label={`${label}: ${shown} ${unit}`}>
      <path d={arc(84, START, START + SWEEP)} fill="none" strokeWidth="10" strokeLinecap="round" className="stroke-gray-200 dark:stroke-zinc-800" />
      {value !== null && value > 0 && (
        <path d={arc(84, START, needle)} fill="none" strokeWidth="10" strokeLinecap="round" className="stroke-accent transition-all duration-500" />
      )}
      {ticks.map(({ v, major }) => {
        const a = angleOf(v)
        const [x1, y1] = polar(a, major ? 70 : 73)
        const [x2, y2] = polar(a, 77)
        const [lx, ly] = polar(a, 58)
        return (
          <g key={v}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={major ? 2 : 1} className="stroke-gray-400 dark:stroke-zinc-500" />
            {major && (
              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="central" className="fill-gray-500 text-[9px] tabular-nums dark:fill-zinc-400">
                {v}
              </text>
            )}
          </g>
        )
      })}
      {peak > 0 && (
        <circle cx={polar(angleOf(peak), 84)[0]} cy={polar(angleOf(peak), 84)[1]} r="3.5" className="fill-red-500" aria-hidden />
      )}
      <g style={{ transform: `rotate(${needle}deg)`, transformOrigin: `${C}px ${C}px` }} className="transition-transform duration-500 ease-out">
        <line x1={C - 10} y1={C} x2={C + 66} y2={C} strokeWidth="3" strokeLinecap="round" className="stroke-gray-800 dark:stroke-gray-100" />
      </g>
      <circle cx={C} cy={C} r="6" className="fill-gray-800 dark:fill-gray-100" />
      <text
        x={C}
        y={C + 40}
        textAnchor="middle"
        className={`text-[34px] font-semibold tabular-nums ${dim ? 'fill-gray-400 dark:fill-zinc-500' : 'fill-gray-900 dark:fill-gray-100'}`}
      >
        {shown}
      </text>
      <text x={C} y={C + 58} textAnchor="middle" className="fill-gray-500 text-[11px] dark:fill-zinc-400">
        {unit}
      </text>
    </svg>
  )
}
