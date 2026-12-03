import { ToolPage } from '@/components/tools/ToolPage'
import { UnitConverter } from '@/components/tools/units/UnitConverter'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('unit-converter')

export default function Page() {
  return (
    <ToolPage slug="unit-converter">
      <UnitConverter />
    </ToolPage>
  )
}
