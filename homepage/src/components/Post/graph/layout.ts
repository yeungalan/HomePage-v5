/**
 * Lays a parsed graph out with dagre and turns it into SVG geometry.
 *
 * Posts are pre-rendered, so the layout has to come out the same on the server
 * and in the browser. Text is therefore never measured: node widths come from a
 * per-character estimate (CJK characters are 1em wide, Latin letters about
 * half that), and every coordinate is rounded to a tenth of a unit.
 */

import * as dagre from 'dagre'
import type { GraphDirection, GraphEdge, GraphNode, GraphSpec, LineStyle } from './parse'

export const NODE_FONT_SIZE = 14
export const NODE_LINE_HEIGHT = 19
export const LABEL_FONT_SIZE = 12
export const LABEL_LINE_HEIGHT = 15

const PAD_X = 14
const PAD_Y = 9
const MAX_TEXT_WIDTH = { box: 168, round: 168, decision: 132 }
const MAX_LABEL_WIDTH = 120
const LABEL_PAD_X = 5
const LABEL_PAD_Y = 2
/** Space left between an arrow tip and the node outline. */
const TIP_GAP = 1.5
const MARGIN = 6

const HEAD: Record<LineStyle, { length: number; width: number }> = {
  solid: { length: 9, width: 8 },
  dotted: { length: 9, width: 8 },
  thick: { length: 11, width: 11 },
}

export interface PositionedNode extends GraphNode {
  /** Centre of the node. */
  x: number
  y: number
  width: number
  height: number
  lines: string[]
}

export interface PositionedEdge {
  key: string
  from: string
  to: string
  style: LineStyle
  /** SVG path of the line, stopping where the arrowheads begin. */
  path: string
  /** SVG polygon `points` for each arrowhead. */
  heads: string[]
  label?: { x: number; y: number; width: number; height: number; lines: string[] }
}

export interface GraphLayout {
  direction: GraphDirection
  /** SVG viewBox origin and size; the drawing is shown at 1 unit = 1px. */
  x: number
  y: number
  width: number
  height: number
  nodes: PositionedNode[]
  edges: PositionedEdge[]
}

type Point = { x: number; y: number }

const round = (n: number) => Math.round(n * 10) / 10

/* ------------------------------------------------------------------ */
/* Text size estimate                                                  */
/* ------------------------------------------------------------------ */

/** CJK, kana, hangul and full-width forms: one em wide. */
const WIDE_CLASS = '\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Hangul}\\u3000-\\u303f\\u30fc\\uff01-\\uff60\\uffe0-\\uffe6'
const WIDE = new RegExp(`[${WIDE_CLASS}]`, 'u')
/** A run of spaces, one wide character, or a run of anything else (a Latin word). */
const TOKEN = new RegExp(`\\s+|[${WIDE_CLASS}]|[^\\s${WIDE_CLASS}]+`, 'gu')

function charWidth(ch: string): number {
  if (WIDE.test(ch)) return 1
  if (/[ilj.,:;'!|`]/.test(ch)) return 0.3
  if (/[ frtI()[\]{}"\-/\\]/.test(ch)) return 0.38
  if (/[mwMW@%]/.test(ch)) return 0.88
  if (/[A-Z&]/.test(ch)) return 0.68
  if (/[0-9]/.test(ch)) return 0.58
  return 0.56
}

/** Estimated width of `text` in px at `fontSize` (font-medium sans-serif). */
export function textWidth(text: string, fontSize: number): number {
  let em = 0
  for (const ch of text) em += charWidth(ch)
  return em * fontSize
}

/** Characters a line should not start with (Chinese/Japanese punctuation). */
const NO_LINE_START = /^[，。、．,.!?！？：；:;）」』】〕》〉)\]’”ー〜…ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/

/**
 * Greedy line wrapping on the estimate. Latin words stay whole (one that is
 * longer than the line gets a line of its own); CJK text breaks anywhere.
 */
export function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    const tokens = paragraph.match(TOKEN) ?? []
    let line = ''
    for (const token of tokens) {
      if (/^\s+$/.test(token)) {
        if (line) line += ' '
        continue
      }
      const candidate = line + token
      if (line.trim() && textWidth(candidate.trimEnd(), fontSize) > maxWidth && !NO_LINE_START.test(token)) {
        lines.push(line.trimEnd())
        line = token
      } else {
        line = candidate
      }
    }
    lines.push(line.trimEnd())
  }
  return lines.filter((line, i) => line || i < lines.length - 1)
}

/* ------------------------------------------------------------------ */
/* Node shapes                                                         */
/* ------------------------------------------------------------------ */

function nodeSize(node: GraphNode): { width: number; height: number; lines: string[] } {
  const lines = wrapText(node.label, MAX_TEXT_WIDTH[node.shape], NODE_FONT_SIZE)
  const textW = Math.max(0, ...lines.map((line) => textWidth(line, NODE_FONT_SIZE)))
  const textH = lines.length * NODE_LINE_HEIGHT
  switch (node.shape) {
    case 'decision': {
      // Big enough that the text's bounding box sits inside the diamond.
      const height = textH * 2 + 22
      return { width: Math.ceil(Math.max(textW * 1.6 + 28, height * 1.3)), height, lines }
    }
    case 'round':
      return { width: Math.ceil(Math.max(textW + PAD_X * 2 + 10, 64)), height: textH + PAD_Y * 2, lines }
    default:
      return { width: Math.ceil(Math.max(textW + PAD_X * 2, 56)), height: textH + PAD_Y * 2, lines }
  }
}

/**
 * Where the ray from the node's centre towards `toward` leaves the node's
 * outline, pushed out by `gap`.
 */
function intersect(node: PositionedNode, toward: Point, gap: number): Point {
  const dx = toward.x - node.x
  const dy = toward.y - node.y
  const len = Math.hypot(dx, dy)
  if (len === 0) return { x: node.x, y: node.y }
  const ux = dx / len
  const uy = dy / len
  const hw = node.width / 2
  const hh = node.height / 2

  let t: number
  if (node.shape === 'decision') {
    // |x|/hw + |y|/hh = 1
    t = 1 / (Math.abs(ux) / hw + Math.abs(uy) / hh)
  } else {
    t = Math.min(ux === 0 ? Infinity : hw / Math.abs(ux), uy === 0 ? Infinity : hh / Math.abs(uy))
    const r = node.shape === 'round' ? hh : 0
    const hitX = ux * t
    if (r > 0 && Math.abs(hitX) > hw - r) {
      // The pill's semicircular end: solve |c + t·u − centre| = r.
      const cx = Math.sign(hitX) * (hw - r)
      const b = ux * cx
      const disc = b * b - (cx * cx - r * r)
      if (disc >= 0) t = b + Math.sqrt(disc)
    }
  }
  return { x: node.x + ux * (t + gap), y: node.y + uy * (t + gap) }
}

/* ------------------------------------------------------------------ */
/* Edges                                                               */
/* ------------------------------------------------------------------ */

const fmt = (p: Point) => `${round(p.x)},${round(p.y)}`
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** Smooth path through dagre's bend points: straight ends, quadratic bends. */
function smoothPath(points: Point[]): string {
  if (points.length < 2) return ''
  let d = `M${fmt(points[0])}`
  for (let i = 1; i < points.length - 1; i += 1) {
    d += ` Q${fmt(points[i])} ${fmt(mid(points[i], points[i + 1]))}`
  }
  return `${d} L${fmt(points[points.length - 1])}`
}

/**
 * Arrowhead whose tip is `tip`, pointing away from `from`. Returns the polygon
 * and the point where the line should stop so it does not poke through the tip.
 */
function arrowhead(tip: Point, from: Point, style: LineStyle): { polygon: string; base: Point } {
  const { length, width } = HEAD[style]
  const dx = tip.x - from.x
  const dy = tip.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const base = { x: tip.x - ux * length, y: tip.y - uy * length }
  const left = { x: base.x - uy * (width / 2), y: base.y + ux * (width / 2) }
  const right = { x: base.x + uy * (width / 2), y: base.y - ux * (width / 2) }
  // Stop the line a little inside the head so the joint has no gap.
  const stop = { x: tip.x - ux * (length - 1), y: tip.y - uy * (length - 1) }
  return { polygon: `${fmt(tip)} ${fmt(left)} ${fmt(right)}`, base: stop }
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

export function layoutGraph(spec: GraphSpec, direction: GraphDirection): GraphLayout {
  const g = new dagre.graphlib.Graph({ multigraph: true })
  g.setGraph({ rankdir: direction, ranksep: 44, nodesep: 26, edgesep: 14, marginx: 0, marginy: 0 })
  g.setDefaultEdgeLabel(() => ({}))

  const sized = spec.nodes.map((node) => ({ node, ...nodeSize(node) }))
  for (const { node, width, height } of sized) g.setNode(node.id, { width, height })

  const labels = spec.edges.map((edge) =>
    edge.label ? wrapText(edge.label, MAX_LABEL_WIDTH, LABEL_FONT_SIZE) : null,
  )
  spec.edges.forEach((edge, i) => {
    const lines = labels[i]
    const label = lines
      ? {
          width: Math.ceil(Math.max(0, ...lines.map((l) => textWidth(l, LABEL_FONT_SIZE))) + LABEL_PAD_X * 2),
          height: lines.length * LABEL_LINE_HEIGHT + LABEL_PAD_Y * 2,
          labelpos: 'c',
        }
      : { width: 0, height: 0 }
    // Writing order decides placement: `A <- B` still draws A first.
    g.setEdge(edge.from, edge.to, label, `e${i}`)
  })

  dagre.layout(g)

  const nodes: PositionedNode[] = sized.map(({ node, width, height, lines }) => {
    const { x, y } = g.node(node.id)
    return { ...node, x: round(x), y: round(y), width, height, lines }
  })
  const byId = new Map(nodes.map((node) => [node.id, node]))

  // Bounding box of everything drawn, including bends, self-loops and labels.
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const grow = (cx: number, cy: number, halfW: number, halfH: number) => {
    minX = Math.min(minX, cx - halfW)
    minY = Math.min(minY, cy - halfH)
    maxX = Math.max(maxX, cx + halfW)
    maxY = Math.max(maxY, cy + halfH)
  }
  for (const n of nodes) grow(n.x, n.y, n.width / 2, n.height / 2)

  const edges = spec.edges.map((edge: GraphEdge, i): PositionedEdge => {
    const laid = g.edge({ v: edge.from, w: edge.to, name: `e${i}` }) as {
      points?: Point[]
      x?: number
      y?: number
      width?: number
      height?: number
    }
    const source = byId.get(edge.from)!
    const target = byId.get(edge.to)!
    let points = (laid.points ?? []).map((p) => ({ x: p.x, y: p.y }))

    if (edge.from !== edge.to) {
      if (points.length < 3) points = [source, mid(source, target), target]
      // Re-clip both ends against the real outline (dagre assumes rectangles).
      points[0] = intersect(source, points[1], TIP_GAP)
      points[points.length - 1] = intersect(target, points[points.length - 2], TIP_GAP)
    }
    for (const p of points) grow(p.x, p.y, 6, 6)

    const heads: string[] = []
    if (edge.end && points.length >= 2) {
      const n = points.length
      const head = arrowhead(points[n - 1], points[n - 2], edge.style)
      heads.push(head.polygon)
      points[n - 1] = head.base
    }
    if (edge.start && points.length >= 2) {
      const head = arrowhead(points[0], points[1], edge.style)
      heads.push(head.polygon)
      points[0] = head.base
    }

    const lines = labels[i]
    let label: PositionedEdge['label']
    if (lines && laid.x !== undefined && laid.y !== undefined) {
      label = { x: round(laid.x), y: round(laid.y), width: laid.width ?? 0, height: laid.height ?? 0, lines }
      grow(label.x, label.y, label.width / 2, label.height / 2)
    }

    return { key: `e${i}`, from: edge.from, to: edge.to, style: edge.style, path: smoothPath(points), heads, label }
  })

  if (!Number.isFinite(minX)) minX = minY = maxX = maxY = 0

  return {
    direction,
    x: round(minX - MARGIN),
    y: round(minY - MARGIN),
    width: Math.ceil(maxX - minX + MARGIN * 2),
    height: Math.ceil(maxY - minY + MARGIN * 2),
    nodes,
    edges,
  }
}
