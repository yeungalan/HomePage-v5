import { ToolPage } from '@/components/tools/ToolPage'
import { TimeZoneConverter } from '@/components/tools/timezone/TimeZoneConverter'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('time-zone-converter')

export default function Page() {
  return (
    <ToolPage slug="time-zone-converter">
      <TimeZoneConverter />
    </ToolPage>
  )
}
