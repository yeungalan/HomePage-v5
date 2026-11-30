import { ToolPage } from '@/components/tools/ToolPage'
import { ScreenRecorder } from '@/components/tools/recorder/ScreenRecorder'
import { toolMetadata } from '../metadata'

export const metadata = toolMetadata('screen-recorder')

export default function Page() {
  return (
    <ToolPage slug="screen-recorder">
      <ScreenRecorder />
    </ToolPage>
  )
}
