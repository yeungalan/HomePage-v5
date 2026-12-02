/**
 * Parser for the arrow graphs posts can draw. A graph is written as plain
 * sentences of node names joined by arrows:
 *
 *     Apply -> Interview -[two weeks]-> (Visa issued)
 *
 * Arrows (the left side of a sentence is drawn first, so writing order is also
 * the drawing order; only the arrowheads say which way a link points):
 *
 *     A -> B     A --> B    A → B        arrow to B
 *     A <- B     A ← B                   arrow to A
 *     A <-> B    A ↔ B                   arrows both ways
 *     A -- B                             plain line
 *     A ==> B    A ⇒ B      A <=> B      thick
 *     A ..> B    A -.-> B   A ⇢ B        dotted
 *     A -[text]-> B         A -->|text| B   label on the arrow
 *
 * Nodes: `Name` (box), `(Name)` (rounded, for a start or an end) and
 * `{Name?}` (diamond, for a decision). `A & B` stands for both nodes, so
 * `A -> B & C` fans out. Wrap a name in "double quotes" when it contains an
 * arrow, and write `\n` for a line break inside a node.
 *
 * A ```graph block takes one sentence per line plus `title: …`,
 * `direction: LR | RL | TB | BT` and comment lines starting with `%%` or `//`.
 * Inline code that starts with `graph:` draws one sentence inside a paragraph.
 *
 * This module is plain TypeScript with no React, so the Markdown versions of
 * posts (src/lib/markdown/posts.ts) can read the same syntax.
 */

export type NodeShape = 'box' | 'round' | 'decision'
export type LineStyle = 'solid' | 'thick' | 'dotted'
export type GraphDirection = 'LR' | 'RL' | 'TB' | 'BT'

export interface GraphNode {
  /** Stable id within one graph: `n0`, `n1`, … in order of first mention. */
  id: string
  label: string
  shape: NodeShape
}

export interface GraphArrow {
  style: LineStyle
  /** Arrowhead on the left node (the one written first). */
  start: boolean
  /** Arrowhead on the right node (the one written second). */
  end: boolean
  label?: string
}

export interface GraphEdge extends GraphArrow {
  /** Node written on the left of the arrow. */
  from: string
  /** Node written on the right of the arrow. */
  to: string
}

/** One sentence: node groups (`A & B` is a group of two) joined by arrows. */
export interface GraphSentence {
  groups: { label: string; shape: NodeShape }[][]
  /** `arrows[i]` joins `groups[i]` and `groups[i + 1]`. */
  arrows: GraphArrow[]
}

export interface GraphSpec {
  title?: string
  /** Only set when the block names one; otherwise the renderer picks. */
  direction?: GraphDirection
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/** Prefix that turns inline code into an inline graph: `graph: A -> B`. */
export const INLINE_GRAPH_PREFIX = /^\s*graph\s*:\s*/i

/** Keeps a careless block from building a graph too big to lay out. */
const MAX_NODES = 120
const MAX_EDGES = 240

/**
 * `<` · body of `-`, `=` or `.` · optional `[label]` and more body · `>`,
 * optionally followed by a Mermaid-style `|label|`; or a single arrow glyph.
 */
const ARROW = /(<?)([-=.]+)(?:\[([^\]\n]*)\]([-=.]*))?(>?)(?:\|([^|\n]*)\|)?|([→←↔⇒⇐⇔⇢⇠⟶⟵⟷])/y

const GLYPHS: Record<string, Omit<GraphArrow, 'label'>> = {
  '→': { style: 'solid', start: false, end: true },
  '⟶': { style: 'solid', start: false, end: true },
  '←': { style: 'solid', start: true, end: false },
  '⟵': { style: 'solid', start: true, end: false },
  '↔': { style: 'solid', start: true, end: true },
  '⟷': { style: 'solid', start: true, end: true },
  '⇒': { style: 'thick', start: false, end: true },
  '⇐': { style: 'thick', start: true, end: false },
  '⇔': { style: 'thick', start: true, end: true },
  '⇢': { style: 'dotted', start: false, end: true },
  '⇠': { style: 'dotted', start: true, end: false },
}

const cleanLabel = (text: string | undefined) => {
  const label = text?.replace(/\s+/g, ' ').trim()
  return label ? label : undefined
}

/** The arrow an ARROW match spells, or null when it is ordinary text (`Wi-Fi`, `...`). */
function arrowFrom(match: RegExpExecArray): GraphArrow | null {
  if (match[7]) return { ...GLYPHS[match[7]] }
  const start = match[1] === '<'
  const end = match[5] === '>'
  const hasLabel = match[3] !== undefined
  const body = match[2] + (match[4] ?? '')
  if (!start && !end) {
    // Undirected lines need `--`, `==` or a label: a lone `-` is a hyphen, dots are an ellipsis.
    if (!hasLabel && (body.length < 2 || /^\.+$/.test(body))) return null
  }
  const style: LineStyle = body.includes('=') ? 'thick' : body.includes('.') ? 'dotted' : 'solid'
  return { style, start, end, label: cleanLabel(match[3] ?? match[6]) }
}

/** Splits a sentence into the text between arrows and the arrows, skipping "quoted" text. */
function tokenize(line: string): { texts: string[]; arrows: GraphArrow[] } {
  const texts: string[] = []
  const arrows: GraphArrow[] = []
  let buffer = ''
  let i = 0
  while (i < line.length) {
    if (line[i] === '"') {
      const close = line.indexOf('"', i + 1)
      if (close > i) {
        buffer += line.slice(i, close + 1)
        i = close + 1
        continue
      }
    }
    ARROW.lastIndex = i
    const match = ARROW.exec(line)
    if (match) {
      const arrow = arrowFrom(match)
      if (arrow) {
        texts.push(buffer)
        arrows.push(arrow)
        buffer = ''
      } else {
        buffer += match[0]
      }
      i += match[0].length
      continue
    }
    buffer += line[i]
    i += 1
  }
  texts.push(buffer)
  return { texts, arrows }
}

/** `A & B & C` → three names, leaving `R&D` and "quoted & text" alone. */
function splitGroup(text: string): string[] {
  const parts: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '"') quoted = !quoted
    if (!quoted && ch === '&' && /\s/.test(text[i - 1] ?? '') && /\s/.test(text[i + 1] ?? '')) {
      parts.push(current)
      current = ''
      continue
    }
    current += ch
  }
  parts.push(current)
  return parts.map((part) => part.trim()).filter(Boolean)
}

/** Reads the shape markers and quotes around one node name. */
function parseNode(raw: string): { label: string; shape: NodeShape } {
  let text = raw.trim()
  let shape: NodeShape = 'box'
  const round = /^\(([^()]*)\)$/.exec(text)
  const decision = /^\{([^{}]*)\}$/.exec(text)
  if (round) {
    shape = 'round'
    text = round[1].trim()
  } else if (decision) {
    shape = 'decision'
    text = decision[1].trim()
  }
  const quoted = /^"(.*)"$/.exec(text)
  if (quoted) text = quoted[1]
  // `\n` and `<br>` break a node's label onto a new line.
  const label = text
    .replace(/\\n|<br\s*\/?>/gi, '\n')
    .split('\n')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .join('\n')
    .trim()
  return { label, shape }
}

/** One sentence of nodes and arrows, as written. Groups can be empty (`-> B`). */
export function parseSentence(line: string): GraphSentence {
  const { texts, arrows } = tokenize(line)
  return {
    groups: texts.map((text) => splitGroup(text).map(parseNode).filter((node) => node.label)),
    arrows,
  }
}

const DIRECTIONS: Record<string, GraphDirection> = {
  lr: 'LR',
  right: 'LR',
  horizontal: 'LR',
  rl: 'RL',
  left: 'RL',
  tb: 'TB',
  td: 'TB',
  down: 'TB',
  vertical: 'TB',
  bt: 'BT',
  up: 'BT',
}

/** Parses the body of a ```graph block. Never throws: unreadable lines are skipped. */
export function parseGraph(source: string): GraphSpec {
  const spec: GraphSpec = { nodes: [], edges: [] }
  const byLabel = new Map<string, GraphNode>()

  const nodeFor = ({ label, shape }: { label: string; shape: NodeShape }): GraphNode | null => {
    const existing = byLabel.get(label)
    if (existing) {
      // A later `(Name)` or `{Name}` gives a plain mention its shape.
      if (existing.shape === 'box' && shape !== 'box') existing.shape = shape
      return existing
    }
    if (spec.nodes.length >= MAX_NODES) return null
    const node: GraphNode = { id: `n${spec.nodes.length}`, label, shape }
    spec.nodes.push(node)
    byLabel.set(label, node)
    return node
  }

  for (const rawLine of source.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('%%') || line.startsWith('//')) continue

    const directive = /^(title|direction|dir)\s*:\s*(.*)$/i.exec(line)
    if (directive) {
      const key = directive[1].toLowerCase()
      const value = directive[2].trim()
      if (key === 'title') {
        spec.title = value || undefined
        continue
      }
      const direction = DIRECTIONS[value.toLowerCase()]
      if (direction) {
        spec.direction = direction
        continue
      }
      // `Direction: North -> South` is a sentence, not a setting.
    }

    const sentence = parseSentence(line)
    const groups = sentence.groups.map((group) =>
      group.map(nodeFor).filter((node): node is GraphNode => node !== null),
    )
    sentence.arrows.forEach((arrow, i) => {
      for (const from of groups[i]) {
        for (const to of groups[i + 1]) {
          if (spec.edges.length < MAX_EDGES) spec.edges.push({ ...arrow, from: from.id, to: to.id })
        }
      }
    })
  }

  return spec
}

/** The text arrow for an arrow, for screen readers and plain-text output: `→`, `—label→`. */
export function arrowText(arrow: GraphArrow): string {
  const head = arrow.style === 'thick' ? ['⇐', '⇒'] : ['←', '→']
  const left = arrow.start ? head[0] : '—'
  const right = arrow.end ? head[1] : '—'
  if (arrow.label) return `${left}${arrow.label}${right}`
  if (arrow.start && arrow.end) return arrow.style === 'thick' ? '⇔' : '↔'
  if (arrow.start) return left
  if (arrow.end) return right
  return '—'
}

/** A sentence as plain text: `Apply → Interview —two weeks→ Visa issued`. */
export function sentenceText(sentence: GraphSentence): string {
  const groupText = (group: GraphSentence['groups'][number]) =>
    group.map((node) => node.label.replace(/\n/g, ' ')).join(' & ')
  return sentence.groups
    .map((group, i) => {
      const text = groupText(group)
      const arrow = sentence.arrows[i]
      return arrow ? `${text} ${arrowText(arrow)} ` : text
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}
