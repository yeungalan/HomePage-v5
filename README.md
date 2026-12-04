# HomePage-v5

Source for Alan Yeung's personal website, [alanyeung.co](https://alanyeung.co): a home page, a multilingual blog, a globe of places visited, yearly goals, an infrastructure diagram, and project and friend links.

It is a [Next.js](https://nextjs.org) 16 app (App Router, React 19, Tailwind CSS 4, TypeScript), deployed on Vercel.

## Repository layout

```
.
├── homepage/                 The Next.js app (this is what Vercel deploys)
│   ├── public/
│   │   ├── posts_md/         Blog posts, one Markdown file per language
│   │   ├── assets/images/    Images used by pages and posts
│   │   ├── icons/            Home-screen icons listed in the web app manifest
│   │   └── vendor/           Generated: WebAssembly worker files for the small tools (git-ignored)
│   ├── scripts/              generate-icons.mjs (favicon and app icons), copy-vendor.mjs (public/vendor), icon-subset.mjs (icons.json)
│   └── src/
│       ├── app/              Routes (App Router): pages under [locale]/, sitemap.ts, robots.ts, manifest.ts, site icons
│       ├── components/       UI components (Post/ renders blog posts, tools/ the small tools)
│       ├── constants/        Site config, animation presets, globe settings
│       ├── data/             Page content kept as TypeScript (projects, friends, goals, …)
│       ├── i18n/             UI translations (en-US, zh-HK, ja-JP)
│       └── lib/              Post loading, tags, dates, globe helpers, Markdown for agents
├── test/                     Cypress end-to-end tests (a separate npm package)
├── .github/workflows/        CI: build the app and run Cypress on every push and PR
└── CLAUDE.md                 Writing rules for the site (no emoji, AI summaries)
```

The tests live in their own package so their dependencies never touch the app.

## Running locally

Requires Node.js 22.12 or newer.

```sh
cd homepage
npm ci
npm run dev        # http://localhost:3000
```

| Script | What it does |
|---|---|
| `npm run dev` | Development server with Turbopack |
| `npm run build` | Production build (pages are pre-rendered at build time) |

`dev` and `build` first run `scripts/copy-vendor.mjs`, which copies the small tools' worker files into `public/vendor/` (see [Small tools](#small-tools)).
| `npm run start` | Serve the production build on port 3000 |
| `npm run lint` | ESLint (Next.js core-web-vitals and TypeScript rules) |
| `npm run icons` | Regenerate the favicon and app icons (see [Site icon](#site-icon)) |

A plain `npm ci` / `npm install` works. Don't add `--legacy-peer-deps`; if an install hits a peer-dependency conflict, fix the dependency instead.

## Pages

| Route | Content |
|---|---|
| `/` | Home: greeting, social links, avatar, recent activity |
| `/posts` | All posts, newest first |
| `/posts/[slug]` | A single post, with a language switcher when translations exist |
| `/tags/[slug]` | Posts with a given tag |
| `/world` | 3D globe of flights, train routes and visited places |
| `/goals` | This year's goals, stats and a flight-distance widget |
| `/arch` | Diagram of the infrastructure behind the site |
| `/projects`, `/friends` | Project and friend links; `/projects` also lists the small tools |
| `/projects/tools/screen-recorder` | Screen recorder (Screen Capture + MediaRecorder APIs) |
| `/projects/tools/raw-editor` | RAW viewer and editor (LibRaw-Wasm, WebGL 2), with XMP presets |
| `/projects/tools/image-converter` | Drag-and-drop image and video converter (ffmpeg.wasm, WebCodecs) |
| `/projects/tools/pdf-merge` | Merge PDFs and reorder, rotate or remove pages (pdf-lib, pdf.js) |
| `/projects/tools/timer` | Countdown timers that ring and send notifications |
| `/projects/tools/speedometer` | GPS speedometer with the route on a map, exportable as GPX, KML, GeoJSON or CSV |
| `/projects/tools/qr-code` | QR code generator for links, Wi-Fi, contacts, events and more, saved as PNG or SVG |
| `/projects/tools/ic-card-reader` | Japan transit IC card reader (Suica, PASMO, ICOCA…): balance, last 20 uses and commuter passes, through a Sony PaSoRi USB reader |
| `/projects/tools/cantonese-input` | Cantonese input method for Jyutping, Yale and Hong Kong spellings |
| `/projects/tools/unit-converter` | Unit converter: 14 categories, metric, imperial and US, Hong Kong, Chinese and Japanese units, plus mAh to Wh, watts to amps, cups to grams and pixels to cm |
| `/projects/tools/time-zone-converter` | Time zone converter with 24-hour tracks to drag, the best time to meet, time differences and an hour-by-hour table |
| `/api/posts` | All post metadata as JSON |
| `/testComponent/*` | Component playgrounds used during development |

## Markdown for agents

Every page above (except `/api/posts` and `/testComponent/*`) also comes as Markdown, for AI agents and other tools that ask for it with an `Accept: text/markdown` header:

```sh
curl -H 'Accept: text/markdown' https://alanyeung.co/posts/cissp
```

The response has `Content-Type: text/markdown; charset=utf-8`, `Vary: Accept` and a `Link` header naming the canonical page. It starts with YAML front matter (title, URL and language; for a post also its summary, dates, category, tags and translations), then the whole page, then the site's navigation and footer.

- Posts come as written, minus icons, with embedded maps and videos turned into links and site-relative links made absolute.
- Pages drawn in the browser get their data written out: the airports and routes behind the `/world` globe, the `/goals` clocks and progress (at request time, in UTC), and the live status of every `/arch` service (re-read at most once a minute).
- Unknown URLs, posts and tags get a Markdown 404.

Browsers never send `text/markdown`, so they get HTML as before. The check doesn't weigh q-values: any `Accept` header that lists `text/markdown` gets Markdown.

`next.config.ts` rewrites those requests to the route handlers under `src/app/md/` (`/posts/cissp` → `/md/posts/cissp`), which build each page with `src/lib/markdown/` from the same data the HTML page renders. The `/md/` paths are kept out of search engines in `robots.txt`.

## Writing a post

Each post is a Markdown file in `homepage/public/posts_md/`. The file name is the URL slug, so `cissp.md` becomes `/posts/cissp`.

### Languages

Translations of one post share a base name:

- `aboutme.md` is the default-language version (usually Traditional Chinese)
- `aboutme_en.md` is English
- `aboutme_ja.md` is Japanese

Files with the same base name are grouped into one entry in the post list, and the post page shows a switcher between them. The suffix is any two-letter language code after an underscore.

### Metadata block

Every post starts with an `AUTOMATE FIELD` block, which the site reads to build lists, tags, SEO tags and the summary:

```
### AUTOMATE FIELD
Topic=My 10,000 Yen Homelab: It Is Not a Raspberry Pi
ID=homelab-10k-yen-server
CREATED_DATE=2026-09-28T00:00:00Z
EDITED_DATE=2026-09-28T00:00:00Z
TAG=homelab,NEC Mate,Debian,Docker,Frigate
CATEGORY=Homelab
CATEGORY_CAPTION=Homelab
AI_SUMMARY=Alan introduces his homelab server in Japan, ...
### AUTOMATE FIELD END
```

| Field | Use |
|---|---|
| `Topic` | Post title |
| `ID` | Post identifier (same as the base slug) |
| `CREATED_DATE` / `EDITED_DATE` | ISO dates; the list is sorted by `CREATED_DATE` |
| `TAG` | Comma-separated tags; each one gets a `/tags/...` page |
| `CATEGORY` / `CATEGORY_CAPTION` | Category and its display caption |
| `AI_SUMMARY` | A 100–150 word, one-line, third-person summary shown under the title (see `CLAUDE.md`) |

### What Markdown supports

- GitHub-flavoured Markdown: tables, task lists, strikethrough, autolinked headings
- Code blocks with syntax highlighting
- LaTeX: `$inline$`, `$$display$$` and fenced `math` blocks, rendered with KaTeX
- Charts: a fenced `chart` block with a JSON body (`"type"` of `line`, `pie` or `map`)
- Icons: `<span data-icon="mingcute:link-line"></span>` renders a MingCute icon
- Raw HTML

```chart
{
  "type": "line",
  "title": "Daily Study Minutes",
  "labels": ["Mon", "Tue", "Wed"],
  "series": [{ "name": "Minutes", "values": [45, 60, 30] }]
}
```

`public/posts_md/test.md` (`/posts/test`) shows working examples of every chart type and the LaTeX features.

The site never uses emoji; use MingCute icons instead. `CLAUDE.md` has the full rules and a command that finds emoji in posts.

Posts are read when the site is built, so a new or edited post goes live on the next deploy.

## Other content

Most non-post content is plain TypeScript data, so updating the site usually means editing a file in `homepage/src/data/`:

| File | Drives |
|---|---|
| `projects.ts`, `friends.ts` | `/projects` and `/friends` |
| `tools.ts` | The "Small tools" section of `/projects` and the pages under `/projects/tools` |
| `goals.ts` | `/goals` |
| `routes.ts`, `train.ts`, `airports.ts`, `worldAirports.ts` | Flights and train routes on the `/world` globe |
| `infrastructure.ts` | The `/arch` diagram |
| `experiences.ts`, `awards.ts` | Experience timeline and awards on the home page |
| `quotes.ts` | Quotes in the home page hero, one list per interface language |
| `social.ts`, `navigation.ts`, `footer.ts` | Social links, header menu, footer links |

Site-wide settings (URL, author, Google Analytics ID) are in `homepage/src/constants/site.ts`.

## Interface languages

The interface (menus, headings, buttons) is translated into English, Traditional Chinese (Hong Kong) and Japanese. Translations live in `homepage/src/i18n/messages/` (the small tools' under `messages/tools/`).

The server renders each page in the visitor's language, so the HTML arrives translated and nothing switches language after it loads. Every page lives under `src/app/[locale]/` and is pre-rendered once per language. `src/proxy.ts` serves the right copy under the page's normal URL (there are no per-locale URLs): the language picked in the footer switcher, kept in a `locale` cookie, wins; otherwise the first language in the browser's `Accept-Language` that the site has; otherwise English. Switching language sets the cookie and reloads the page. A choice saved by the old client-side switcher (localStorage only) is moved into the cookie on the next visit.

- Server Components translate with `getTranslator()` from `src/i18n/server.ts`, which reads the locale with `next/root-params`.
- Client components use `useTranslation()`. The root layout hands the browser only the page's language (`src/i18n/providers.tsx`), and a tool page adds only that tool's `tools.*` messages (`toolMessages` and `MessagesScope`), so no catalogue is part of the JavaScript.
- Use `useSitePathname()` (`src/hooks/use-site-pathname.ts`) instead of `usePathname()`: while pre-rendering, the path includes the locale (`/zh-HK/posts`), but in the browser it doesn't, so anything rendered from `usePathname()` would not hydrate.

This is separate from post translations, which are separate Markdown files as described above.

## Icons

Icons come from [MingCute](https://www.mingcute.com) through Iconify: `<Icon icon="mingcute:link-line" />` from `@/components/Icon` (not from `@iconify/react`). Icon names are listed in `homepage/node_modules/@iconify-json/mingcute/icons.json`. A few icons use other Iconify sets (`mdi:`, `mage:`, `cbi:`).

The site ships only the icons it uses. `scripts/icon-subset.mjs` collects every `mingcute:`, `mdi:`, `mage:` and `cbi:` name written in `src/` and in the posts, and writes their data to `src/components/icons.json` (it runs before `dev` and `build`; the output is committed). `Icon` is @iconify/react's offline build with that subset registered when its module loads, so icons are drawn into the pre-rendered HTML and the browser downloads no icon set and never calls the Iconify API. Write icon names out in full: a name built from pieces isn't found, and an icon missing from the subset doesn't show. Server Components can use `<ServerIcon>`, plain SVG with no client component; raw HTML strings (the globe's tooltips) use `iconMarkup()` from `src/lib/icons.ts`.

## Site icon

The favicon is a white "A" in Geist (the site's typeface) on a rounded square of the accent colour, Asagi teal `#33A6B8`. `homepage/scripts/generate-icons.mjs` holds the design and writes every size from it; run `npm run icons` in `homepage/` after changing it:

| File | Used for |
|---|---|
| `src/app/icon.svg` | Browser tabs and bookmarks in current browsers |
| `src/app/favicon.ico` | 16, 32 and 48 px fallback for older browsers, Windows and crawlers |
| `src/app/apple-icon.png` | iOS home screen (180 px, opaque) |
| `public/icons/icon-192.png`, `icon-512.png` | Android and installed-app icons, listed in `src/app/manifest.ts` |
| `public/icons/icon-maskable-512.png` | Android adaptive icon, cropped to the launcher's shape |

Next.js adds the `<link>` tags for the files in `src/app` by itself, so the root layout's metadata has no `icons` field; setting one would stop Next.js linking `icon.svg` and `apple-icon.png`.

## Small tools

The pages under `/projects/tools` run entirely in the browser; nothing is uploaded. Their code is in `homepage/src/components/tools/`, their list in `homepage/src/data/tools.ts` and their UI text under `tools` in the i18n catalogues.

- **Screen recorder** (`recorder/`): `getDisplayMedia` and `MediaRecorder`, with microphone and tab/system audio mixed through Web Audio. WebM recordings get their duration written in afterwards (`src/lib/tools/webm-duration.ts`), since MediaRecorder leaves it out.
- **RAW editor** (`raw/`): [LibRaw-Wasm](https://github.com/ybouane/LibRaw-Wasm) decodes the file to 16-bit linear RGB in a worker; a WebGL 2 shader (`raw/shaders.ts`) develops it live. Settings follow the XMP develop settings (`crs:`), so `.xmp` presets and sidecars import (`raw/xmp.ts`) and export. Imported presets are kept in `localStorage`. Profile and look XMPs carry colour tables (`crs:Table_<fingerprint>`, referenced by `crs:LookTable` or `crs:RGBTable`); `raw/lookTables.ts` decodes them (base-85 text, zlib, the DNG reference code's binary layout) and the shader applies HSV look tables before the tone curve and RGB tables after it, as DNG processing does. Imported profiles form a library: a sidecar whose `crs:Look` only names a profile (built-in profiles carry no table data in sidecars) is matched to a library profile by table fingerprint, UUID or name, and the profile's own settings and curve are stacked under the photo's sliders (`withLook` in `raw/develop.ts`).
- **Image converter** (`converter/`): ffmpeg.wasm, one file at a time in a worker. The ffmpeg core (about 32 MB) is fetched from jsDelivr on first use, pinned to a version in `converter/ffmpeg.ts`. Videos (`converter/video.ts`) go through [Mediabunny](https://mediabunny.dev), which reads and writes MP4, MOV, WebM and MKV and drives the browser's WebCodecs encoders, so conversions use the GPU and streams that need no change are copied. GIF, WebP and MP3 output, and videos WebCodecs can't decode (AVI, ProRes…), fall back to ffmpeg with the file mounted through WORKERFS instead of copied into memory. ffmpeg.wasm's single-threaded build has no AV1 encoder and its libx265 hangs without threads, so AV1 and HEVC are only offered where the browser encodes them.
- **PDF merge and reorder** (`pdf/`): plain JavaScript. [pdf-lib](https://pdf-lib.js.org) copies the chosen pages, in order and with any rotation, into a new PDF (`pdf/merge.ts`); pdf.js only draws the thumbnails (`pdf/pdfjs.ts`). Encrypted PDFs are refused, since their pages would be copied still encrypted.
- **Countdown timer** (`timer/`): each timer stores when it ends, so background-tab throttling can't make it late, and one plain `setTimeout` per timer fires at that moment (a chained timer would be throttled to once a minute in a hidden tab). Notifications go through `public/timer-sw.js`, a service worker registered with the timer page as its scope (Chrome on Android only shows notifications from one); it has no fetch handler, so it caches nothing.
- **GPS speedometer** (`speedometer/`): `watchPosition` with high accuracy; `speedometer/track.ts` turns fixes into speeds, distance (ignoring movement inside the fixes' accuracy radius) and statistics, and writes GPX, KML, GeoJSON and CSV. The map is [Leaflet](https://leafletjs.com) with OpenStreetMap tiles, loaded only in the browser; in dark mode a CSS filter inverts the tiles (`globals.css`). A Screen Wake Lock keeps the screen on while tracking, and the track is saved to `localStorage` in a compact form.
- **QR code generator** (`qr/`): [uqr](https://github.com/unjs/uqr) encodes the text (`qr/payload.ts` builds it for Wi-Fi, vCard, mailto:, SMSTO:, tel:, map links and VEVENT) into a grid of modules; `qr/render.ts` turns the grid into SVG path data in the chosen style, which fills the preview, the SVG file and, through `Path2D`, the PNG canvas. Where the browser has a `BarcodeDetector`, the drawn code is read back to check that it scans. Only the style is kept in `localStorage`.
- **Japan IC card reader** (`ic/`): WebUSB, through Sony's NFC Port Library for WebClient (`ic/vendor/NFCPortLib.js`, from the SDK for NFC Web Client), which drives PaSoRi readers (RC-S300, RC-S380). `ic/reader.ts` polls for a card with the transit system code (0x0003) and sends FeliCa Read Without Encryption for the 20 history blocks (service 0x090F) and three commuter-pass blocks (0x108F); `ic/card.ts` decodes them (date, terminal and process types, station codes, balance). The station names (about 6,000) are `ic/stations.ts`, generated by `scripts/ic-stations.mjs` from the station code list of [Japan_Transit_IC_Reader](https://github.com/yeungalan/Japan_Transit_IC_Reader), and imported only when a card is first shown, so they're a separate cached chunk. The library is loaded when the page opens, so pressing Read can show the USB chooser while the click still counts as a user gesture.
- **Unit converter** (`units/`): `units/units.ts` holds the units of each category with their factor to the category's base unit (exact by definition where there is one), or conversion functions for temperatures and fuel economy per 100 km; names are in the i18n catalogues (`tools.units.unit.<id>`), symbols in the data. Linear units convert in one step (`value × from ÷ to`), so 12 in comes out as 1 ft. Either box takes a number or a sum, read by a small recursive-descent parser (`evaluate`), and the search box reads "5 ft to cm" (`parseQuery`). The extras (battery, watts and amps, cooking, pixels) have a `condition` (a voltage, a density or a resolution, with presets) that multiplies their `scaled` units; the battery view also checks the result against IATA's 100 Wh and 160 Wh limits (`flightRule`). The category, units, value, precision and conditions are kept in `localStorage`.
- **Time zone converter** (`timezone/`): `timezone/zones.ts` works out offsets from the browser's IANA data (`Intl.DateTimeFormat` with `formatToParts`), so a zone's clock is the instant plus its offset read in UTC; `instantAt` goes the other way (local date and time to an instant, handling the hour skipped or repeated by daylight saving time) and `nextTransition` finds the next clock change by stepping a week at a time and bisecting to the minute. Zone names come from Intl in the page's language; abbreviations (PT, JST…) and the city list (`timezone/cities.ts`, names in English, Hong Kong Chinese and Japanese) are in the code, and `timezone/search.ts` matches places and reads typed times ("3pm", "下午3點", "午後3時半"). The rows wait for the browser (it alone knows the visitor's zone and the time); the places and clock format are kept in `localStorage`, and Copy link puts them (and the time) in the URL.

These libraries start Web Workers that load their other files from next to their own URL (or, for pdf.js, from URLs it is given), so those files are served as they are from `public/vendor/` rather than bundled. `scripts/copy-vendor.mjs` copies them from `node_modules` before `dev` and `build`; on Vercel this relies on the build running `npm run build` (the default), which runs the `prebuild` script.

The tool pages are pre-rendered in the visitor's language with everything that doesn't need the browser in the HTML. `ToolPage` (each page's header, `src/components/tools/ToolPage.tsx`) and the cards on `/projects` are Server Components. Each tool is a client component, rendered on the server too; `ToolPage` passes it just its own messages in the page's language. Only what the browser alone can know waits for it: which formats it can record or encode, notification permission, saved timers and settings, the map. Libraries a tool needs only once it is used (LibRaw, ffmpeg, pdf.js, Leaflet) load on first use.

LibRaw-Wasm is a threaded WebAssembly build, which needs `SharedArrayBuffer` and so a cross-origin isolated page. `next.config.ts` sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` for the RAW editor and its worker files only. Headers only apply to a page load, so links to the editor are plain `<a>` tags, and `src/hooks/use-cross-origin-isolation.ts` reloads the page once if it was reached client-side and turns in-site links on it into full page loads.

## Tests

The Cypress suite in `test/` checks that the site renders in every interface language and that its interactive controls work. The specs cover the page background, buttons, keyboard navigation, language switching, LaTeX rendering, tag pages, the small tools and the Markdown versions of pages.

```sh
cd homepage && npm ci && npm run build
cd ../test && npm ci && npm run e2e     # starts the app, then runs Cypress headless
```

Use `npm run cypress:open` in `test/` (with the app running) to debug tests interactively.

## CI and deployment

- **GitHub Actions** (`.github/workflows/cypress.yml`) runs on every push to `main` and on every pull request. It runs `npm ci`, builds the app, then runs the Cypress suite in Chrome. Failure screenshots are uploaded as an artifact.
- **Vercel** deploys `main` to production at alanyeung.co, and other branches as preview deployments.

Environment variables:

| Variable | Effect |
|---|---|
| `STAGE` | Set to `dev` or `nonprod` to flag a non-production build in the footer |
| `NEXT_PUBLIC_BUILD_DATE` | Set automatically at build time; shown in the footer |

Analytics: Vercel Analytics, Vercel Speed Insights and Google Analytics.

## Dependency notes

Dependencies are on their latest majors except these, which can't move yet:

- **ESLint 9**: `eslint-config-next` depends on `eslint-plugin-react`, `eslint-plugin-import` and `eslint-plugin-jsx-a11y`, which don't support ESLint 10 yet.
- **TypeScript 6**: `typescript-eslint` requires TypeScript below 6.1, and Next.js type-checks with the JavaScript compiler API that TypeScript 7 removed.
- **`@types/node` 22**: kept in line with the Node.js 22 runtime.

`eslint.config.mjs` reports the React Compiler lint rules (`react-hooks/set-state-in-effect`, `refs`, `immutability`, `purity`) as warnings, because the site doesn't use the React Compiler.
