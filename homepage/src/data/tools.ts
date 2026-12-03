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
  key: 'recorder' | 'raw' | 'converter' | 'pdf' | 'timer' | 'speedometer' | 'qr' | 'ic' | 'cantonese' | 'units' | 'timezone';
  /** MingCute icon shown on the card and page header. */
  icon: string;
  /** Accent colour of the icon tile. */
  color: string;
  /** schema.org `applicationCategory` for the page's structured data. */
  category: 'MultimediaApplication' | 'UtilitiesApplication' | 'TravelApplication' | 'DesignApplication';
  /** schema.org `browserRequirements`: what the browser needs besides JavaScript. */
  requirements: string;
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
    category: 'MultimediaApplication',
    requirements: 'Requires JavaScript and the Screen Capture API (a desktop browser).',
  },
  {
    slug: 'raw-editor',
    key: 'raw',
    icon: 'mingcute:exposure-line',
    color: '#F59E0B',
    category: 'DesignApplication',
    requirements: 'Requires JavaScript, WebAssembly threads and WebGL 2.',
    isolated: true,
  },
  {
    slug: 'image-converter',
    key: 'converter',
    icon: 'mingcute:transfer-3-line',
    color: '#33A6B8',
    category: 'MultimediaApplication',
    requirements: 'Requires JavaScript and WebAssembly; WebCodecs for fast video conversion.',
  },
  {
    slug: 'pdf-merge',
    key: 'pdf',
    icon: 'mingcute:pdf-line',
    color: '#6366F1',
    category: 'UtilitiesApplication',
    requirements: 'Requires JavaScript.',
  },
  {
    slug: 'timer',
    key: 'timer',
    icon: 'mingcute:alarm-2-line',
    color: '#EC4899',
    category: 'UtilitiesApplication',
    requirements: 'Requires JavaScript; notifications are optional.',
  },
  {
    slug: 'speedometer',
    key: 'speedometer',
    icon: 'mingcute:dashboard-3-line',
    color: '#10B981',
    category: 'TravelApplication',
    requirements: 'Requires JavaScript and the Geolocation API (a device with GPS works best).',
  },
  {
    slug: 'qr-code',
    key: 'qr',
    icon: 'mingcute:qrcode-line',
    color: '#8B5CF6',
    category: 'UtilitiesApplication',
    requirements: 'Requires JavaScript.',
  },
  {
    slug: 'ic-card-reader',
    key: 'ic',
    icon: 'mingcute:nfc-line',
    color: '#0EA5E9',
    category: 'TravelApplication',
    requirements: 'Requires JavaScript, WebUSB (Chrome or Edge on a computer) and a Sony PaSoRi RC-S300 or RC-S380 USB reader.',
  },
  {
    slug: 'cantonese-input',
    key: 'cantonese',
    icon: 'mingcute:keyboard-line',
    color: '#F97316',
    category: 'UtilitiesApplication',
    requirements: 'Requires JavaScript.',
  },
  {
    slug: 'unit-converter',
    key: 'units',
    icon: 'mingcute:ruler-line',
    color: '#65A30D',
    category: 'UtilitiesApplication',
    requirements: 'Requires JavaScript.',
  },
  {
    slug: 'time-zone-converter',
    key: 'timezone',
    icon: 'mingcute:world-2-line',
    color: '#3B82F6',
    category: 'UtilitiesApplication',
    requirements: 'Requires JavaScript and the time zone data of the Internationalization API (any current browser).',
  },
];

export const toolHref = (tool: ToolEntry) => `/projects/tools/${tool.slug}`;

/** The tool's share image (Open Graph and Twitter cards), drawn by src/app/og/tools/[image]/route.tsx. */
export const toolOgImage = (tool: ToolEntry) => `/og/tools/${tool.slug}.png`;

/** A tool's `keywords` message (comma-separated) as a list. */
export const toolKeywords = (keywords: string) =>
  keywords
    .split(',')
    .map((keyword) => keyword.trim())
    .filter(Boolean);

export const getTool = (slug: string) => TOOLS.find((tool) => tool.slug === slug);

/** Paths of the pages that are served with cross-origin isolation headers. */
export const ISOLATED_TOOL_PATHS = TOOLS.filter((tool) => tool.isolated).map(toolHref);
