'use client'

import React, { useId, useMemo, useState } from 'react'
import { ChartError } from '../charts/MarkdownChart'
import { arrowText, parseGraph, type GraphSpec, type NodeShape } from './parse'
import {
  layoutGraph,
  LABEL_FONT_SIZE,
  LABEL_LINE_HEIGHT,
  NODE_FONT_SIZE,
  NODE_LINE_HEIGHT,
  type GraphLayout,
  type PositionedNode,
} from './layout'

/** Plain steps are neutral, starts and ends (`(…)`) blue, decisions (`{…}`) amber. */
const NODE_STYLE: Record<NodeShape, { fill: string; stroke: string; text: string }> = {
  box: {
    fill: 'fill-white dark:fill-zinc-800',
    stroke: 'stroke-zinc-300 dark:stroke-zinc-600',
    text: 'fill-zinc-800 dark:fill-zinc-100',
  },
  round: {
    fill: 'fill-blue-50 dark:fill-blue-950',
    stroke: 'stroke-blue-300 dark:stroke-blue-700',
    text: 'fill-blue-900 dark:fill-blue-100',
  },
  decision: {
    fill: 'fill-amber-50 dark:fill-amber-950',
    stroke: 'stroke-amber-300 dark:stroke-amber-700',
    text: 'fill-amber-900 dark:fill-amber-100',
  },
}

/** What a screen reader hears instead of the drawing: `Apply → Interview; …`. */
function describe(spec: GraphSpec): string {
  const label = new Map(spec.nodes.map((node) => [node.id, node.label.replace(/\n/g, ' ')]))
  const linked = new Set(spec.edges.flatMap((edge) => [edge.from, edge.to]))
  const parts = [
    ...spec.edges.map((edge) => `${label.get(edge.from)} ${arrowText(edge)} ${label.get(edge.to)}`),
    ...spec.nodes.filter((node) => !linked.has(node.id)).map((node) => label.get(node.id)),
  ]
  const text = parts.join('; ')
  const summary = text.length > 400 ? `${text.slice(0, 400)}…` : text
  return spec.title ? `${spec.title}: ${summary}` : summary
}

function NodeShapeSvg({ node, className, strokeWidth }: { node: PositionedNode; className: string; strokeWidth: number }) {
  const left = node.x - node.width / 2
  const top = node.y - node.height / 2
  if (node.shape === 'decision') {
    const points = [
      `${node.x},${top}`,
      `${left + node.width},${node.y}`,
      `${node.x},${top + node.height}`,
      `${left},${node.y}`,
    ].join(' ')
    return <polygon points={points} strokeLinejoin="round" strokeWidth={strokeWidth} className={className} />
  }
  return (
    <rect
      x={left}
      y={top}
      width={node.width}
      height={node.height}
      rx={node.shape === 'round' ? node.height / 2 : 8}
      strokeWidth={strokeWidth}
      className={className}
    />
  )
}

interface GraphSvgProps {
  layout: GraphLayout
  description: string
  active: string | null
  onActivate: (id: string | null) => void
  className?: string
}

function GraphSvg({ layout, description, active, onActivate, className }: GraphSvgProps) {
  // Hovering a node lights it, its links and its neighbours, and dims the rest.
  const lit = useMemo(() => {
    if (!active) return null
    const nodes = new Set([active])
    for (const edge of layout.edges) {
      if (edge.from === active) nodes.add(edge.to)
      if (edge.to === active) nodes.add(edge.from)
    }
    return nodes
  }, [active, layout])

  return (
    <svg
      width={layout.width}
      height={layout.height}
      viewBox={`${layout.x} ${layout.y} ${layout.width} ${layout.height}`}
      role="img"
      aria-label={description}
      className={`mx-auto max-w-none ${className ?? 'block'}`}
      onMouseLeave={() => onActivate(null)}
    >
      <g>
        {layout.edges.map((edge) => {
          const hot = active !== null && (edge.from === active || edge.to === active)
          const dim = lit !== null && !hot
          return (
            <g key={edge.key} className="transition-opacity duration-150" opacity={dim ? 0.2 : 1}>
              <path
                d={edge.path}
                fill="none"
                strokeWidth={edge.style === 'thick' ? 2.5 : 1.5}
                strokeDasharray={edge.style === 'dotted' ? '4 4' : undefined}
                strokeLinecap={edge.style === 'dotted' ? 'butt' : 'round'}
                className={hot ? 'stroke-blue-500' : 'stroke-zinc-400 dark:stroke-zinc-500'}
              />
              {edge.heads.map((points, i) => (
                <polygon
                  key={i}
                  points={points}
                  strokeLinejoin="round"
                  strokeWidth={1}
                  className={
                    hot
                      ? 'fill-blue-500 stroke-blue-500'
                      : 'fill-zinc-400 stroke-zinc-400 dark:fill-zinc-500 dark:stroke-zinc-500'
                  }
                />
              ))}
            </g>
          )
        })}
      </g>

      <g>
        {layout.edges.map((edge) => {
          if (!edge.label) return null
          const { x, y, width, height, lines } = edge.label
          const hot = active !== null && (edge.from === active || edge.to === active)
          const dim = lit !== null && !hot
          return (
            <g key={edge.key} className="transition-opacity duration-150" opacity={dim ? 0.3 : 1}>
              <rect
                x={x - width / 2}
                y={y - height / 2}
                width={width}
                height={height}
                rx={4}
                className="fill-white dark:fill-zinc-900"
              />
              <text
                textAnchor="middle"
                fontSize={LABEL_FONT_SIZE}
                className={hot ? 'fill-blue-600 dark:fill-blue-400' : 'fill-zinc-500 dark:fill-zinc-400'}
              >
                {lines.map((line, i) => (
                  <tspan key={i} x={x} y={y + (i - (lines.length - 1) / 2) * LABEL_LINE_HEIGHT} dy="0.35em">
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          )
        })}
      </g>

      <g>
        {layout.nodes.map((node) => {
          const style = NODE_STYLE[node.shape]
          const isActive = node.id === active
          const dim = lit !== null && !lit.has(node.id)
          return (
            <g
              key={node.id}
              className="transition-opacity duration-150"
              opacity={dim ? 0.35 : 1}
              onMouseEnter={() => onActivate(node.id)}
            >
              <NodeShapeSvg
                node={node}
                strokeWidth={isActive ? 2 : 1.25}
                className={`${style.fill} ${isActive ? 'stroke-blue-500' : style.stroke}`}
              />
              <text textAnchor="middle" fontSize={NODE_FONT_SIZE} className={`font-medium ${style.text}`}>
                {node.lines.map((line, i) => (
                  <tspan
                    key={i}
                    x={node.x}
                    y={node.y + (i - (node.lines.length - 1) / 2) * NODE_LINE_HEIGHT}
                    dy="0.35em"
                  >
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          )
        })}
      </g>
    </svg>
  )
}

interface GraphBlockProps {
  /** Body of the ```graph fenced block. */
  source: string
}

/**
 * A ```graph block: sentences such as `A -> B -[label]-> C`, one per line,
 * drawn as a diagram (syntax in ./parse.ts).
 *
 * Without a `direction:` line the graph reads left to right, and switches to
 * top to bottom when the post column is too narrow for that (phones), using a
 * container query so the pre-rendered HTML is already right.
 */
export const GraphBlock: React.FC<GraphBlockProps> = ({ source }) => {
  const spec = useMemo(() => parseGraph(source), [source])
  const layouts = useMemo(() => {
    if (spec.nodes.length === 0) return []
    if (spec.direction) return [layoutGraph(spec, spec.direction)]
    const wide = layoutGraph(spec, 'LR')
    const tall = layoutGraph(spec, 'TB')
    return tall.width < wide.width ? [wide, tall] : [wide]
  }, [spec])
  const description = useMemo(() => describe(spec), [spec])
  const [active, setActive] = useState<string | null>(null)
  // useId() can contain characters that are not valid in a class name.
  const scope = `graph-${useId().replace(/[^a-zA-Z0-9]/g, '')}`

  if (layouts.length === 0) {
    return (
      <ChartError
        title="Graph could not be drawn"
        message="Write one sentence per line with arrows between the names, for example: Apply -> Review -> Done"
        source={source}
      />
    )
  }

  const [wide, tall] = layouts

  return (
    <figure className="not-prose my-6">
      {spec.title && (
        <figcaption className="mb-2 text-center text-sm font-semibold text-zinc-700 dark:text-zinc-200">
          {spec.title}
        </figcaption>
      )}
      <div className="@container overflow-x-auto rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-900/40">
        {tall && (
          <style>
            {`.${scope}-tall{display:none}@container (max-width:${(wide.width - 0.01).toFixed(2)}px){.${scope}-wide{display:none}.${scope}-tall{display:block}}`}
          </style>
        )}
        <GraphSvg
          layout={wide}
          description={description}
          active={active}
          onActivate={setActive}
          className={tall ? `block ${scope}-wide` : 'block'}
        />
        {tall && (
          <GraphSvg
            layout={tall}
            description={description}
            active={active}
            onActivate={setActive}
            className={`${scope}-tall`}
          />
        )}
      </div>
    </figure>
  )
}
