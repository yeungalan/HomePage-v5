import { ToolPage } from '@/components/tools/ToolPage'
import { CountdownTimer } from '@/components/tools/timer/CountdownTimer'
import { toolMetadata } from '../metadata'

export const metadata = toolMetadata('timer')

export default function Page() {
  return (
    <ToolPage slug="timer">
      <CountdownTimer />
    </ToolPage>
  )
}
