import { ToolPage } from '@/components/tools/ToolPage'
import { PdfMerger } from '@/components/tools/pdf/PdfMerger'
import { toolMetadata } from '../metadata'

export const metadata = toolMetadata('pdf-merge')

export default function Page() {
  return (
    <ToolPage slug="pdf-merge">
      <PdfMerger />
    </ToolPage>
  )
}
