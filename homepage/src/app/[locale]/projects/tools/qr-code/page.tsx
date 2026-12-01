import { ToolPage } from '@/components/tools/ToolPage'
import { QrGenerator } from '@/components/tools/qr/QrGenerator'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('qr-code')

export default function Page() {
  return (
    <ToolPage slug="qr-code">
      <QrGenerator />
    </ToolPage>
  )
}
