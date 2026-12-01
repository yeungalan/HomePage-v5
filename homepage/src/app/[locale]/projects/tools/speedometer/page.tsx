import { ToolPage } from '@/components/tools/ToolPage'
import { Speedometer } from '@/components/tools/speedometer/Speedometer'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('speedometer')

export default function Page() {
  return (
    <ToolPage slug="speedometer">
      <Speedometer />
    </ToolPage>
  )
}
