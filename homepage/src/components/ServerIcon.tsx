import type { SVGProps } from 'react'
import { iconSvg } from '@/lib/icons'

/**
 * An icon for Server Components: plain `<svg>` markup, with no client component
 * behind it, so nothing about it is sent to or hydrated in the browser. Looks
 * the same as <Icon> (1em, currentColor). Client components use <Icon>.
 */
export const ServerIcon = ({ icon, ...props }: { icon: string } & Omit<SVGProps<SVGSVGElement>, 'dangerouslySetInnerHTML'>) => {
  const data = iconSvg(icon)
  if (!data) return null
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox={data.viewBox}
      {...props}
      dangerouslySetInnerHTML={{ __html: data.body }}
    />
  )
}
