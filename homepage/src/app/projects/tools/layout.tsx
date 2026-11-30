import type { PropsWithChildren } from 'react'

import { RealFooter } from '@/components/FooterLinks'

/** Wider than the other pages' NormalContainer: the tools need the room. */
export default function ToolsLayout(props: PropsWithChildren) {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="mt-14 flex-1 px-4 lg:mt-20 lg:px-8">{props.children}</div>
      <RealFooter />
    </div>
  )
}
