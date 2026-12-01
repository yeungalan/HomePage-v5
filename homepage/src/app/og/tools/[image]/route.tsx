import { ImageResponse } from 'next/og'
import { SITE_CONFIG } from '@/constants/site'
import { TOOLS } from '@/data/tools'
import { translate } from '@/i18n/translate'
import { iconSvg } from '@/lib/icons'

/**
 * Share image of each tool page (`/og/tools/<slug>.png`, 1200 × 630), named in
 * the tools' metadata (`toolOgImage`): the tool's icon tile, name and summary.
 * Drawn once at build time. The name ends in `.png`, so src/proxy.ts serves it
 * like a file instead of looking for a page in the visitor's language; the
 * text is English, since one image serves every language.
 */
export const dynamic = 'force-static'
export const dynamicParams = false

export function generateStaticParams() {
  return TOOLS.map((tool) => ({ image: `${tool.slug}.png` }))
}

const ACCENT = '#33A6B8'

/** The tool's MingCute icon as a white SVG, for an <img>. */
const iconDataUri = (name: string) => {
  const icon = iconSvg(name)
  if (!icon) return null
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.viewBox}" width="96" height="96">${icon.body.replace(/currentColor/g, '#ffffff')}</svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

export async function GET(_request: Request, { params }: { params: Promise<{ image: string }> }) {
  const { image } = await params
  const tool = TOOLS.find((entry) => `${entry.slug}.png` === image)
  if (!tool) return new Response('Not found', { status: 404 })
  const t = (key: string) => translate('en-US', key)
  const icon = iconDataUri(tool.icon)

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '72px 80px',
          backgroundColor: '#ffffff',
          backgroundImage: `radial-gradient(circle at 100% 0%, ${tool.color}33 0%, #ffffff00 55%)`,
        }}
      >
        <div
          style={{
            width: 160,
            height: 160,
            borderRadius: 40,
            backgroundColor: tool.color,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn by ImageResponse, not a page */}
          {icon && <img src={icon} width={96} height={96} alt="" />}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 80, color: '#111827', letterSpacing: -2, lineHeight: 1.1 }}>
            {t(`tools.${tool.key}.title`)}
          </div>
          <div style={{ marginTop: 24, fontSize: 36, color: '#4b5563', lineHeight: 1.35, maxWidth: 1000 }}>
            {t(`tools.${tool.key}.summary`)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 30, color: '#6b7280' }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              backgroundColor: ACCENT,
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 28,
              marginRight: 16,
            }}
          >
            A
          </div>
          {new URL(SITE_CONFIG.url).host}
          <span style={{ margin: '0 14px' }}>·</span>
          {t('tools.sectionTitle')}
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  )
}
