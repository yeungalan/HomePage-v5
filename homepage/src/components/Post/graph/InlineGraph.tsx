import React from 'react'
import { arrowText, parseSentence, type GraphArrow, type NodeShape } from './parse'

const CHIP: Record<NodeShape, string> = {
  box: 'rounded-md border-zinc-300 bg-white text-zinc-800 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100',
  round: 'rounded-full px-2 border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-100',
  decision: 'rounded-md border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100',
}

function Head({ left, thick }: { left?: boolean; thick: boolean }) {
  return (
    <svg
      viewBox="0 0 8 8"
      fill="currentColor"
      className={`shrink-0 ${thick ? 'h-[0.7em] w-[0.7em]' : 'h-[0.55em] w-[0.55em]'} ${left ? '-mr-px' : '-ml-px'}`}
    >
      <path d={left ? 'M8 0L0 4L8 8Z' : 'M0 0L8 4L0 8Z'} />
    </svg>
  )
}

/** An arrow drawn at text size, with its label (if any) floating above it. */
function InlineArrow({ arrow }: { arrow: GraphArrow }) {
  const thick = arrow.style === 'thick'
  const line = [
    'h-0 flex-1 border-t-current',
    thick ? 'border-t-[2.5px]' : 'border-t-[1.5px]',
    arrow.style === 'dotted' ? 'border-dotted' : 'border-solid',
  ].join(' ')
  return (
    <span className="relative mr-1 inline-flex flex-col align-middle text-zinc-500 dark:text-zinc-400">
      <span className="sr-only">{arrowText(arrow)}</span>
      {arrow.label && (
        <>
          {/* Invisible copy: makes the arrow at least as wide as its label. */}
          <span aria-hidden className="invisible h-0 overflow-hidden whitespace-nowrap px-1 text-[0.72em]">
            {arrow.label}
          </span>
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-full whitespace-nowrap text-center text-[0.72em] leading-none"
          >
            {arrow.label}
          </span>
        </>
      )}
      <span aria-hidden className="flex h-[0.7em] min-w-[1.75em] items-center">
        {arrow.start && <Head left thick={thick} />}
        <span className={line} />
        {arrow.end && <Head thick={thick} />}
      </span>
    </span>
  )
}

/**
 * Inline code that starts with `graph:` (`graph: Haneda -> Shinagawa -> Shibuya`)
 * drawn inside its sentence: names become chips with real arrows between them.
 * Same arrows and node markers as a ```graph block (see ./parse.ts).
 */
export function InlineGraph({ source }: { source: string }) {
  const { groups, arrows } = parseSentence(source)

  const group = (nodes: (typeof groups)[number]) =>
    nodes.map((node, i) => (
      <React.Fragment key={i}>
        {i > 0 && <span className="mx-1 text-zinc-400">&amp;</span>}
        <span className={`inline-block border px-1.5 py-px text-[0.9em] font-medium leading-snug ${CHIP[node.shape]}`}>
          {node.label.replace(/\n/g, ' ')}
        </span>
      </React.Fragment>
    ))

  return (
    <span data-inline-graph="">
      {group(groups[0] ?? [])}
      {arrows.map((arrow, i) => (
        <React.Fragment key={i}>
          {/* Lines may wrap between steps, but never leave an arrow at the end of a line. */}{' '}
          <span className="whitespace-nowrap">
            <InlineArrow arrow={arrow} />
            {group(groups[i + 1] ?? [])}
          </span>
        </React.Fragment>
      ))}
    </span>
  )
}
