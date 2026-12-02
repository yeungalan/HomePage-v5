import { ToolPage } from '@/components/tools/ToolPage'
import { CantoneseInput } from '@/components/tools/cantonese/CantoneseInput'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('cantonese-input')

export default function Page() {
  return (
    <ToolPage slug="cantonese-input">
      <CantoneseInput />
    </ToolPage>
  )
}
