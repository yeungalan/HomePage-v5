import { ToolPage } from '@/components/tools/ToolPage'
import { ScreenRecorder } from '@/components/tools/recorder/ScreenRecorder'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('screen-recorder')

export default function Page() {
  return (
    <ToolPage slug="screen-recorder">
      <ScreenRecorder />
    </ToolPage>
  )
}
