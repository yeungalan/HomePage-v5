import Link from 'next/link'
import { BottomToUpTransitionView } from '@/components/BottomToUpTransitionView'
import { Icon } from '@/components/tools/Icon'
import { T } from '@/i18n/T'
import { TOOLS, toolHref, type ToolEntry } from '@/data/tools'

const CARD_CLASS =
  'group flex h-full items-start gap-4 rounded-2xl border border-gray-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700'

const ToolCard = ({ tool }: { tool: ToolEntry }) => {
  const content = (
    <>
      <span
        className="flex size-11 shrink-0 items-center justify-center rounded-xl text-xl text-white shadow-sm"
        style={{ backgroundColor: tool.color }}
      >
        <Icon icon={tool.icon} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-1 font-medium text-gray-900 dark:text-gray-100">
          <T k={`tools.${tool.key}.title`} />
          <Icon
            icon="mingcute:arrow-right-line"
            className="text-sm opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-70"
            aria-hidden
          />
        </span>
        <span className="text-sm text-gray-600 dark:text-gray-400">
          <T k={`tools.${tool.key}.summary`} />
        </span>
      </span>
    </>
  )

  // A page served with cross-origin isolation headers only gets them on a
  // document load, so link to it with a plain anchor.
  return tool.isolated ? (
    <a href={toolHref(tool)} className={CARD_CLASS}>
      {content}
    </a>
  ) : (
    <Link href={toolHref(tool)} className={CARD_CLASS}>
      {content}
    </Link>
  )
}

/** The "Small tools" section on /projects. A Server Component, like ToolPage. */
export const ToolCardGrid = () => (
  <section id="small-tools" className="mt-16 scroll-mt-24">
    <h2 className="mb-2 text-2xl font-bold dark:text-white">
      <T k="tools.sectionTitle" />
    </h2>
    <p className="mb-6 text-gray-600 dark:text-gray-400">
      <T k="tools.sectionSubtitle" />
    </p>
    <div className="grid gap-4 sm:grid-cols-2">
      {TOOLS.map((tool) => (
        <BottomToUpTransitionView key={tool.slug} duration={50} className="h-full">
          <ToolCard tool={tool} />
        </BottomToUpTransitionView>
      ))}
    </div>
  </section>
)
