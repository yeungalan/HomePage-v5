/**
 * The "Small tools" section of /projects: little utilities that run entirely in
 * the visitor's browser. Each one lives at /projects/tools/<slug> (see
 * src/app/projects/tools/) and its UI text under `tools.<key>` in the i18n
 * catalogues.
 */

export interface ToolEntry {
  /** URL segment under /projects/tools/. */
  slug: string;
  /** i18n key prefix: `tools.<key>.title`, `tools.<key>.description`, … */
  key: 'recorder' | 'raw' | 'converter' | 'pdf' | 'timer' | 'speedometer' | 'qr';
  /** MingCute icon shown on the card and page header. */
  icon: string;
  /** Accent colour of the icon tile. */
  color: string;
  /**
   * The page needs cross-origin isolation (SharedArrayBuffer for a threaded
   * WebAssembly build), which next.config.ts turns on with COOP/COEP headers.
   * Links to it must load a new document, so the headers apply.
   */
  isolated?: boolean;
}

export const TOOLS: ToolEntry[] = [
  {
    slug: 'screen-recorder',
    key: 'recorder',
    icon: 'mingcute:computer-camera-line',
    color: '#EF4444',
  },
  {
    slug: 'raw-editor',
    key: 'raw',
    icon: 'mingcute:exposure-line',
    color: '#F59E0B',
    isolated: true,
  },
  {
    slug: 'image-converter',
    key: 'converter',
    icon: 'mingcute:transfer-3-line',
    color: '#33A6B8',
  },
  {
    slug: 'pdf-merge',
    key: 'pdf',
    icon: 'mingcute:pdf-line',
    color: '#6366F1',
  },
  {
    slug: 'timer',
    key: 'timer',
    icon: 'mingcute:alarm-2-line',
    color: '#EC4899',
  },
  {
    slug: 'speedometer',
    key: 'speedometer',
    icon: 'mingcute:dashboard-3-line',
    color: '#10B981',
  },
  {
    slug: 'qr-code',
    key: 'qr',
    icon: 'mingcute:qrcode-line',
    color: '#8B5CF6',
  },
];

export const toolHref = (tool: ToolEntry) => `/projects/tools/${tool.slug}`;

export const getTool = (slug: string) => TOOLS.find((tool) => tool.slug === slug);

/** Paths of the pages that are served with cross-origin isolation headers. */
export const ISOLATED_TOOL_PATHS = TOOLS.filter((tool) => tool.isolated).map(toolHref);
