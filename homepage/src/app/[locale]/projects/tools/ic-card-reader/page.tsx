import { ToolPage } from '@/components/tools/ToolPage'
import { IcCardReader } from '@/components/tools/ic/IcCardReader'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('ic-card-reader')

export default function Page() {
  return (
    <ToolPage slug="ic-card-reader">
      <IcCardReader />
    </ToolPage>
  )
}
