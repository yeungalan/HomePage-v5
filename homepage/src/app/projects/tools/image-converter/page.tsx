import { ToolPage } from '@/components/tools/ToolPage'
import { ImageConverter } from '@/components/tools/converter/ImageConverter'
import { toolMetadata } from '../metadata'

export const metadata = toolMetadata('image-converter')

export default function Page() {
  return (
    <ToolPage slug="image-converter">
      <ImageConverter />
    </ToolPage>
  )
}
