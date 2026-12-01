import { ToolPage } from '@/components/tools/ToolPage'
import { RawEditor } from '@/components/tools/raw/RawEditor'
import { toolMetadata } from '../metadata'

export const generateMetadata = toolMetadata('raw-editor')

export default function Page() {
  return (
    <ToolPage slug="raw-editor" wide>
      <RawEditor />
    </ToolPage>
  )
}
