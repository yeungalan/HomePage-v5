/**
 * Markdown for the home page and the other pages that aren't posts. Each one
 * renders the same data as its HTML page; for client-only widgets (the globe,
 * the clocks, the live status diagram) that means the data behind them.
 */

import type { Service, ServiceStatus } from '@/components/FlowGraph';
import { SITE_CONFIG } from '@/constants/site';
import { TIMEZONES, getDaylightInfo } from '@/constants/timezones';
import { AWARDS } from '@/data/awards';
import { EXPERIENCES, sortExperiencesByDate, type Experience } from '@/data/experiences';
import { FRIENDS_DATA, type LinkEntry } from '@/data/friends';
import { GOALS_2026, GOAL_STATUS_LABELS } from '@/data/goals';
import { INFRASTRUCTURE_CONFIG, UPTIME_SLA, UPTIME_STATUS_PAGE_URL } from '@/data/infrastructure';
import { FOOTER_LINKS, HEADER_MENU_CONFIG } from '@/data/navigation';
import { PROJECTS_DATA } from '@/data/projects';
import { TOOLS, getTool, toolHref } from '@/data/tools';
import { ALL_UNITS, CATEGORIES } from '@/components/tools/units/units';
import { QUOTES_BY_LOCALE } from '@/data/quotes';
import { FLIGHT_ROUTES } from '@/data/routes';
import { getSocialLinksArray, type SocialPlatform } from '@/data/social';
import { TRAIN_DATA } from '@/data/train';
import { WORLD_AIRPORTS } from '@/data/worldAirports';
import { DEFAULT_LOCALE } from '@/i18n/config';
import { STATUS_LABEL_KEY, averageUptime, overallStatus, withLiveStatus } from '@/lib/arch-status';
import { OFFICIAL_STATUS_PAGES, type OfficialStatuses } from '@/lib/official-status';
import { formatDuration, formatRatio, type UptimeMonitor } from '@/lib/uptime';
import type { TrainPath } from '@/types/world';
import { absoluteUrl, bulletList, isoDate, link, t, table, utcMinute, type MarkdownPage } from './document';

/** Keep a trailing full stop single when a message already ends a sentence. */
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

// ---------------------------------------------------------------------------
// Home (/)

/** The roles the greeting in components/greet-text/GreetText.tsx cycles through after "I'm a". */
const HERO_ROLES = ['Traveller', 'Software Engineer', 'Photographer', 'Adventurer', 'Security Researcher'];

/** Profile URLs for the icons under the greeting (components/SocialIcon.tsx). */
const SOCIAL_PROFILES: Record<SocialPlatform, { name: string; url: (id: string) => string }> = {
  github: { name: 'GitHub', url: (id) => `https://github.com/${id}` },
  linkedin: { name: 'LinkedIn', url: (id) => `https://linkedin.com/in/${id}` },
  instagram: { name: 'Instagram', url: (id) => `https://instagram.com/${id}` },
  twitter: { name: 'Twitter', url: (id) => `https://twitter.com/${id}` },
};

/** The date range on an experience card (components/ActivityCard.tsx). */
const experienceDates = ({ startDate, endDate, isOngoing }: Experience) => {
  if (isOngoing) return `${startDate} - ${t('activity.present')}`;
  return startDate === endDate ? startDate : `${startDate} - ${endDate}`;
};

export const homeMarkdown = (): MarkdownPage => ({
  path: '/',
  title: SITE_CONFIG.title,
  meta: { description: SITE_CONFIG.description },
  body: [
    '# Hi, This is Alan.',
    `I'm a ${new Intl.ListFormat('en', { type: 'conjunction' }).format(HERO_ROLES)}.`,
    t('hero.tagline'),
    `![${SITE_CONFIG.author.name}](${absoluteUrl(SITE_CONFIG.ogImage)})`,
    bulletList(
      getSocialLinksArray().map(([platform, id]) =>
        link(SOCIAL_PROFILES[platform].name, SOCIAL_PROFILES[platform].url(id)),
      ),
    ),
    `## ${t('home.awards')}`,
    bulletList(AWARDS.map((award) => `${award.title} (${isoDate(award.created)})`)),
    `## ${t('home.experience')}`,
    bulletList(
      sortExperiencesByDate(EXPERIENCES).map(
        (item) =>
          `**${item.title}**${item.organization ? `, ${item.organization}` : ''} (${experienceDates(item)})`,
      ),
    ),
    '## Quotes',
    'The page shows one of these at random:',
    bulletList([...QUOTES_BY_LOCALE[DEFAULT_LOCALE]]),
    `## ${t('footer.quickLinksTitle')}`,
    t('footer.quickLinksSubtitle'),
    bulletList(FOOTER_LINKS.map((item) => link(item.titleKey ? t(item.titleKey) : item.title, item.path))),
  ].join('\n\n'),
});

// ---------------------------------------------------------------------------
// Projects (/projects) and friends (/friends)

const linkCards = (entries: LinkEntry[]) =>
  bulletList(entries.map((entry) => `${link(entry.name, entry.url)}: ${entry.description}`));

export const projectsMarkdown = (): MarkdownPage => ({
  path: '/projects',
  title: t('projects.title'),
  body: [
    `# ${t('projects.title')}`,
    t('projects.subtitle'),
    linkCards(PROJECTS_DATA),
    `## ${t('tools.sectionTitle')}`,
    t('tools.sectionSubtitle'),
    bulletList(
      TOOLS.map((tool) => `${link(t(`tools.${tool.key}.title`), toolHref(tool))}: ${t(`tools.${tool.key}.summary`)}`),
    ),
  ].join('\n\n'),
});

// ---------------------------------------------------------------------------
// Small tools (/projects/tools/:slug)

/**
 * What each tool page offers. The pages are interactive, so this describes
 * them rather than rendering their controls.
 */
const TOOL_DETAILS: Record<string, string[]> = {
  'screen-recorder': [
    'Records the entire screen, a window or a browser tab through the Screen Capture API (`getDisplayMedia`) and encodes it with `MediaRecorder`.',
    'Formats: MP4 (H.264) or WebM (VP9 / VP8), whichever the browser can encode.',
    'Options: quality (2.5, 8 or 16 Mbps), resolution (as captured, 4K, 1080p, 720p), 15/30/60 fps, a 3 or 5 second countdown, and a hint for which surface the picker suggests.',
    'Audio: tab or system audio and the microphone, mixed into one track with Web Audio.',
    'Pause and resume while recording; stopping sharing from the browser ends the recording.',
    'Recordings stay in the tab until downloaded. WebM files get their duration written in, so players can seek in them.',
    'Needs a desktop browser; phones and tablets cannot capture the screen from a web page.',
  ],
  'raw-editor': [
    'Opens camera RAW files (CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2, PEF and more), decoded by LibRaw compiled to WebAssembly (LibRaw-Wasm) to 16-bit linear RGB.',
    'Develops the image live on the GPU (WebGL 2) with the usual RAW development controls: white balance (as shot, auto, presets, temperature and tint), exposure, contrast, highlights, shadows, whites, blacks, clarity, dehaze, vibrance, saturation, a point and parametric tone curve, an eight-band colour mixer (hue, saturation, luminance), post-crop vignette, and crop with straighten.',
    'Histogram with highlight and shadow clipping warnings, and a before view. Zoom with the scroll wheel, a pinch or the buttons (fit up to 1600 %), centred on the pointer; drag to look around, and double-click for 100 %.',
    'Imports XMP presets and sidecars (their crs: develop settings). They are kept in the browser (localStorage) as a preset library; settings the editor does not model are listed as ignored.',
    "Applies the colour tables of profile and look XMPs (crs:LookTable / crs:RGBTable with their crs:Table_ data): HSV look tables before the tone curve and 1D/3D RGB tables after it, as DNG processing does, together with the profile's own settings and tone curve, with an amount from 0 to 200 %.",
    'Imported profile XMPs form a profile library, chosen from the Profile menu. A sidecar or preset that only names a profile (crs:Look with a name, UUID and table fingerprint, as sidecars refer to built-in profiles) uses the matching profile from the library, found by fingerprint, UUID or name; if it is not there yet, importing that profile later applies it.',
    'Exports a JPEG, PNG or WebP at full size or a chosen long edge, and an XMP sidecar with the edits that other RAW editors can read.',
    'The page is served cross-origin isolated (COOP/COEP headers) because the WebAssembly build uses threads.',
  ],
  'image-converter': [
    'Converts images with ffmpeg compiled to WebAssembly (ffmpeg.wasm), loaded on first use from jsDelivr, and videos with the browser\'s own video decoders and encoders (WebCodecs, through Mediabunny).',
    'Add images or videos by drag and drop or the file picker (images also by pasting); any number at once, converted one at a time.',
    'Image outputs: PNG, JPEG, WebP, GIF, BMP, TIFF, ICO, TGA, QOI and JPEG 2000. Options: quality for JPEG and WebP, lossless WebP, a background colour for JPEG (which has no transparency), fit within a maximum width and height (never upscaling), and keeping the frames of animated GIFs as animated GIF or WebP.',
    'Inputs ffmpeg cannot decode (AVIF, SVG, HEIC) are decoded by the browser first. HEIC and HEIF photos (iPhone, and .HIF from cameras), which only Safari reads, are otherwise decoded by libheif compiled to WebAssembly (libheif-js), loaded in a Web Worker the first time one is added, in any browser; it also draws their thumbnails, and a HEIC photo with another file extension is recognised by its contents.',
    'Video outputs: MP4, WebM, MOV and MKV (H.264, HEVC, VP9, AV1 or VP8, as the browser can encode them), animated GIF or WebP, and audio only as MP3 or M4A (AAC). MP4 and MOV always get AAC audio (copied when the source already has it), since many players, QuickTime and video editors among them, play Opus or PCM in those containers silent; browsers without an AAC encoder of their own (Firefox, Chrome on Linux) load Mediabunny\'s WebAssembly build of FFmpeg\'s AAC encoder for it.',
    'Video options: codec, quality (original copies the streams when nothing about them changes, for example a MOV to MP4 remux), resolution by the shorter side (never upscaling), maximum frame rate, keep or drop the audio, and a per-file trim in the style of the iOS Photos trimmer: a strip of frames with a handle at each end to drag (the preview shows the frame under the handle), a playhead to play or scrub the part kept, finer control by sliding away from the strip while dragging, and arrow keys on each handle.',
    'Videos the browser cannot decode (AVI, WMV, FLV, ProRes in most browsers), and GIF, WebP and MP3 output, go through ffmpeg.wasm instead; it is slower, and the file is mounted rather than copied into its memory.',
    'Shows each video\'s size, length, codec and frame rate, a progress bar while converting, and a Stop button.',
    'Each converted file downloads on its own, or all of them as one ZIP.',
  ],
  'pdf-merge': [
    'Merges PDFs and reorders, rotates or removes their pages, in plain JavaScript: pdf-lib builds the output and pdf.js draws the page thumbnails.',
    'Add PDFs by drag and drop or the file picker; their pages appear as thumbnails, colour-coded by file.',
    'Every page is shown as a thumbnail (small, medium or large). Drag pages to reorder them, with a mouse or on a touch screen (press and hold, or use the grip), several at once when selected; or use the move, rotate and delete buttons on each page, or the keyboard.',
    'Select pages with click and shift-click to rotate, delete or download just those; reverse the order, restore the original order, or move a whole file up or down.',
    'Downloads one PDF with the pages in the chosen order. Pages are copied as they are, so text, fonts and images keep their quality.',
    'Encrypted PDFs cannot be merged.',
  ],
  timer: [
    'Countdown timers: set hours, minutes and seconds (up to 99 hours) with an optional name, or use a quick start from 1 minute to 1 hour.',
    'Run several at once; each can be paused, resumed, given another minute, restarted or deleted, and shows when it ends.',
    'When one finishes it plays a short alarm (Web Audio), vibrates on phones, shows "Time\'s up" in the tab title and sends a notification, through a service worker where the browser requires one (Chrome on Android).',
    'Each timer stores the moment it ends, so it stays accurate in a background tab and keeps running across reloads; one that ran out while the page was closed shows when it finished.',
  ],
  speedometer: [
    'Reads your position with the Geolocation API (high accuracy, so GPS where the device has it) and shows your speed on a dial, in km/h, mph, knots or m/s.',
    'Uses the device\'s own speed reading when it gives one, else works it out from successive fixes; movement within the fixes\' uncertainty reads as standing still.',
    'Records the track: top and average speed (over the time spent moving), distance, total and moving time, altitude, heading and accuracy. Fixes less accurate than a chosen limit are shown but not recorded.',
    'Draws the route on a Leaflet map with OpenStreetMap tiles, coloured from blue (slow) to red (fast), with your position and its accuracy circle; it follows you, or fits the whole track.',
    'Exports the track as GPX 1.1 (with speed and course), KML, GeoJSON or CSV.',
    'Keeps the screen awake while tracking (Screen Wake Lock API), since browsers stop location updates on a locked screen. The track stays in the browser and is restored on the next visit.',
  ],
  'qr-code': [
    "Makes QR codes for text and links, Wi-Fi networks (WIFI: format, WPA/WEP/open, hidden networks), contact cards (vCard 3.0), email (mailto: with subject and message), text messages (SMSTO:), phone numbers (tel:), places (a Google Maps or Apple Maps link, or a geo: URI, from typed coordinates or the device's location) and calendar events (VEVENT, timed or all day).",
    'Style: error correction level L, M, Q or H; square, rounded or dot modules; square, rounded or circular corner squares; code, background and corner colours, or a transparent background; a margin of 0 to 8 modules.',
    'An optional logo (PNG, JPEG, SVG or WebP) in the middle, 10 to 30 % of the width, with the modules behind it cleared; a logo switches error correction to H.',
    'Warns about low contrast or light-on-dark colours, and where the browser has the Shape Detection API (BarcodeDetector) reads the result back to check that it scans.',
    'Saves a PNG from 256 to 4096 pixels wide or an SVG (SVG logos stay vector), copies the image to the clipboard or shares it. The encoded text can be viewed.',
    'Encoded in the browser with uqr; the style is remembered in the browser, the content is not stored.',
  ],
  'ic-card-reader': [
    'Reads Japanese transit IC cards (Suica, PASMO, ICOCA, TOICA, manaca, Kitaca, SUGOCA, nimoca and the other cards of the nationwide interoperable group) through a Sony PaSoRi USB reader (RC-S300 or RC-S380) with WebUSB, using Sony\'s NFC Port Library. Needs a Chromium-based browser (Chrome, Edge) on a computer.',
    'Shows the balance, the card ID (IDm) and the last 20 uses (FeliCa service 0x090F): date, what happened (train fare, charge, auto-charge, purchase, bus, Shinkansen and about 20 other kinds) and on which terminal (ticket gate, ticket machine, shop terminal, vending machine…), the entry and exit stations with their line and operator, the amount and the balance after it. Purchases also show the time.',
    'Amounts are the change in balance from the use before, so the oldest record has none. Station names come from a list of about 6,000 stations, keyed by the area, line and station codes the card stores.',
    'Shows any commuter pass on the card (service 0x108F): its type, the two stations, the period it is valid and whether it still is.',
    'Saves the history as CSV (UTF-8 with a byte order mark, so spreadsheet apps read the Japanese names).',
    'An example card shows what a read looks like without a reader. Nothing is uploaded; the card is read in the browser.',
  ],
  'cantonese-input': [
    'An input method for Cantonese in the browser, used like the ones in Windows and macOS: type romanized Cantonese straight into a large text box, and a candidate window opens at the letters (underlined while they are being typed) with words and characters in Traditional Chinese. Space or Enter (the return key on a phone) picks the highlighted candidate and 1–9 pick by number, the arrow keys move, - and = (or Page Up and Page Down) turn the page, Shift+Enter keeps the letters as typed and Esc drops them. A tap of Shift, or the 中/英 button, switches between Chinese and English; , . ? and other punctuation go in as full-width marks. Copy the text with one button.',
    "Reads Jyutping, Yale (with tone marks, tone numbers or the low-tone h), Cantonese Pinyin (教院式, entering tones 7, 8, 9), Sidney Lau, and Hong Kong spelling: the government's romanisation of places and family names (Tsim Sha Tsui, Cheung, Kwu Tung, Hong Kong) and the way people write Cantonese in chat (nei gum yat dim ar, m goi, jor, mar), all at once. Tones are optional; syllables can run together (ngodeiheoisikfaan) or be split with apostrophes, and the last syllable can be left unfinished.",
    'Offers the whole input as a sentence: the most likely chain of words, each weighed by its frequency and by how likely it is after the word before it (a bigram model), starting from the last word already in the text, so 我 + seung gives 想. Candidates for the start of the input are ranked the same way, and words picked before come first (remembered in the browser).',
    'Fuzzy matching: the lazy sounds of Hong Kong Cantonese (n and l, ng and no initial, ng for 唔, gw/kw and g/k, -ng and -n, -k and -t), similar vowels (aa and a, ou and o, eo and oe), similar tones (2 and 5, 3 and 6, 4 and 6) and wrong tone numbers, and typos (a letter missing, doubled, swapped or wrong). Exact matches rank first.',
    'Place names: Hong Kong districts, areas and every MTR and Light Rail station, about 4,400 Hong Kong streets, all countries and common cities, by their Cantonese reading or by typing the English name (mongkok → 旺角, causewaybay → 銅鑼灣, tokyo → 東京, japan → 日本).',
    'The dictionary (about 27,000 characters and 110,000 words) comes from Rime Cantonese by CanCLID (CC BY 4.0). Word frequencies mix its frequency list with the Hong Kong Cantonese Corpus (HKCanCor, CC BY 4.0, spoken) and the Cantonese-Traditional Chinese Parallel Corpus (CTCPC, CC0, written colloquial), which also give the word pairs. Station names are MTR open data; street names are © OpenStreetMap contributors (ODbL). The files are fetched once, about 1.2 MB compressed. Everything runs in the browser and the text is not stored.',
  ],
  'unit-converter': [
    `Converts between ${ALL_UNITS.length} units in ${CATEGORIES.length} categories: length, area, volume, weight, temperature, speed, time, data size, data rate, pressure, energy, power, angle and fuel economy, plus four extras. In each of the first 14 the units are grouped as metric, imperial and US, Hong Kong, Chinese and Japanese, and other.`,
    'The extras convert between kinds of quantity that need one more number, picked from typical values or typed: battery charge to energy at a voltage (mAh to Wh: Wh = mAh × V ÷ 1000), power to current at a voltage (W = V × A), cooking volumes to weights at an ingredient\'s density (g = mL × density) and pixels to print sizes at a resolution (px = in × dpi). For batteries it also says whether one can fly under IATA\'s limits for lithium-ion batteries: up to 100 Wh in cabin baggage, 100 to 160 Wh only with the airline\'s approval, nothing larger; spare batteries and power banks never in checked bags.',
    'Type in either box, a number or a sum (5*12, 1/3, (2+3)^2; full-width digits work too), and the other box shows the conversion. Every unit of the category is listed with the value, to copy or to pick as the unit to convert to; feet and inches, stone and pounds, and pounds and ounces are also shown combined. A button swaps the two units.',
    'The search box finds a unit by its symbol, name or a common spelling in any category (mph, 坪, catty), or reads a whole conversion such as "5 ft to cm", "100 km/h in mph" or "3.5 坪 m2".',
    'Results are shown to 4, 6, 8 or 12 significant digits; whole numbers keep all their digits and very large or small values use an exponent. Factors are exact where a definition exists (the international yard and pound, US and imperial gallons, the Hong Kong catty and chek, the Japanese shaku of 10/33 m); temperatures convert with their offsets, and litres per 100 km as the inverse of km/L.',
    'The category, units, value and precision are remembered in the browser.',
    ...CATEGORIES.map(
      (category) =>
        `${t(`tools.units.cat.${category.id}`)}: ${category.units.map((unit) => `${t(`tools.units.unit.${unit.id}`)} (${unit.symbol})`).join(', ')}.`,
    ),
    ...CATEGORIES.flatMap(({ id, condition }) =>
      condition
        ? [
            `${t(`tools.units.cat.${id}`)}, ${t(`tools.units.presetLabel.${id}`).toLowerCase()}: ${condition.presets.map((preset) => `${t(`tools.units.presets.${preset.id}`)} (${preset.value} ${condition.symbol})`).join(', ')}.`,
          ]
        : [],
    ),
  ],
  'time-zone-converter': [
    'Shows the time in up to 12 places side by side: cities by their English, Chinese or Japanese names (about 120, plus every IANA time zone by its city), abbreviations such as PT, ET, GMT, CET, JST, HKT or AEST, and UTC offsets such as UTC+5:30. Each row has the local time, the zone\'s name, abbreviation and UTC offset, the difference from the first place and the date, highlighted when it is a different day.',
    'Each place has a 24-hour track shaded from night to day. Drag any handle (in 15-minute steps) or use the arrow keys, Page Up and Down, Home and End on it, and every place follows. The first place is the reference, whose date can be picked; Now returns to the current time, which then keeps ticking.',
    'Typing a time in the search box (3pm, 15:30, noon, 下午3點, 午後3時半) shows it in the reference place; a time with a place (3pm tokyo, 15:00 in PT) shows it there.',
    'Suggests the best time to meet: the longest stretch of the reference day that is within office hours (9:00 to 18:00) everywhere, else within waking hours (8:00 to 22:00). From there it can show that time, copy the times in every place, download a calendar event (.ics) or open Google Calendar.',
    'The time difference view says how far each place is ahead of or behind the reference and when that difference next changes, gives a table of every pair, and lists each zone\'s next daylight saving time change (date, local time, how far the clocks move and the new offset). The table view lists the reference day hour by hour in every place, coloured by office hours, waking hours and night; picking a row shows that time.',
    'Also: a 24-hour clock setting, a link that opens the same places (and time), copying the times as text, an .ics for the selected hour, and an edit mode to reorder places, remove them or choose the reference. Time zone data and names come from the browser (Intl), so daylight saving time follows the IANA time zone database. The places are remembered in the browser.',
  ],
};

export const toolMarkdown = (slug: string): MarkdownPage | null => {
  const tool = getTool(slug);
  if (!tool) return null;
  const title = t(`tools.${tool.key}.title`);
  return {
    path: toolHref(tool),
    title,
    meta: { description: t(`tools.${tool.key}.description`) },
    body: [
      `# ${title}`,
      t(`tools.${tool.key}.description`),
      '## What it does',
      bulletList(TOOL_DETAILS[tool.slug] ?? []),
      `Open ${link(toolHref(tool), toolHref(tool))} in a browser to use it. ${link(t('tools.back'), '/projects')}`,
    ].join('\n\n'),
  };
};

export const friendsMarkdown = (): MarkdownPage => ({
  path: '/friends',
  title: t('friends.title'),
  body: [`# ${t('friends.title')}`, t('friends.subtitle'), linkCards(FRIENDS_DATA)].join('\n\n'),
});

// ---------------------------------------------------------------------------
// Goals (/goals)

const DAY_MS = 86_400_000;

/**
 * The goals page at `now`. The page works out its clocks and progress bars in
 * the reader's time zone; this uses UTC and lists the page's city clocks.
 */
export const goalsMarkdown = (now: Date): MarkdownPage => {
  const year = now.getUTCFullYear();
  const yearStart = Date.UTC(year, 0, 1);
  const nextYearStart = Date.UTC(year + 1, 0, 1);
  const dayStart = Date.UTC(year, now.getUTCMonth(), now.getUTCDate());
  const percent = (value: number) => `${value.toFixed(2)}%`;
  const cityTime = (timeZone: string) =>
    now.toLocaleString('en-US', {
      timeZone,
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });

  return {
    path: '/goals',
    title: t('nav.goals'),
    body: [
      `# ${t('goals.titleYear', { year })}`,
      t('goals.daysLeft', { days: Math.floor((nextYearStart - 1 - now.getTime()) / DAY_MS), year: year + 1 }),
      `As of ${utcMinute(now)}:`,
      bulletList([
        `UTC: ${now.toISOString().slice(11, 19)}`,
        `${t('goals.dayOfYear')}: ${(dayStart - yearStart) / DAY_MS + 1}`,
        `${t('goals.yearProgress')}: ${percent(((now.getTime() - yearStart) / (nextYearStart - yearStart)) * 100)}`,
        `${t('goals.todayProgress')}: ${percent(((now.getTime() - dayStart) / DAY_MS) * 100)}`,
        ...TIMEZONES.map(
          ({ label, tz, lat, lng }) => `${label}: ${cityTime(tz)} (${getDaylightInfo(now, lat, lng).phase})`,
        ),
      ]),
      `## ${t('flightCalculator.title')}`,
      `${t('flightCalculator.subtitle')} On the web page, enter two IATA airport codes to use it.`,
      `## ${t('goals.titleYear', { year })}`,
      bulletList(
        GOALS_2026.map(
          (goal) =>
            `**${goal.title}** (${GOAL_STATUS_LABELS[goal.status]})${goal.description ? `: ${goal.description}` : ''}`,
        ),
      ),
    ].join('\n\n'),
  };
};

// ---------------------------------------------------------------------------
// World map (/world)

/** "Kaohsiung ↔ Taichung", from the stops' cities (some route names in data/train.ts are stale). */
const tripName = (route: TrainPath) => {
  const cities = route.coords.map((point) => (Array.isArray(point) ? undefined : point.city));
  return cities.every(Boolean) ? cities.join(' ↔ ') : route.properties.name;
};

export const worldMarkdown = (): MarkdownPage => {
  const airportByIata = new Map(WORLD_AIRPORTS.map((airport) => [airport.iata, airport]));
  const visited = new Set(FLIGHT_ROUTES.flatMap((route) => [route.srcIata, route.dstIata]));
  const airports = WORLD_AIRPORTS.filter((airport) => visited.has(airport.iata)).sort(
    (a, b) => a.country.localeCompare(b.country) || a.city.localeCompare(b.city) || a.name.localeCompare(b.name),
  );
  const place = (iata: string) => {
    const city = airportByIata.get(iata)?.city;
    return city ? `${iata} (${city})` : iata;
  };
  const flights = FLIGHT_ROUTES.map((route) => `${place(route.srcIata)} ↔ ${place(route.dstIata)}`);
  const trips = [...new Set(TRAIN_DATA.map(tripName))];

  return {
    path: '/world',
    title: t('nav.world'),
    body: [
      `# ${t('nav.world')}`,
      'The airports, flights and train or car trips on the interactive 3D globe of the web page.',
      `## ${t('world.legendAirports')} (${airports.length})`,
      table(
        ['IATA', 'Airport', 'City', 'Country'],
        airports.map((airport) => [airport.iata, airport.name, airport.city, airport.country]),
      ),
      `## ${t('world.legendFlightRoutes')} (${flights.length})`,
      bulletList(flights),
      `## ${t('world.legendTrainRoutes')} (${trips.length})`,
      bulletList(trips),
    ].join('\n\n'),
  };
};

// ---------------------------------------------------------------------------
// Architecture (/arch)

export interface ArchLiveStatus {
  /** UptimeRobot monitors by ID, or null if they couldn't be loaded. */
  monitors: Map<number, UptimeMonitor> | null;
  /** Providers' official statuses, or null if they couldn't be loaded. */
  officials: OfficialStatuses | null;
  /** When the live status was read. */
  checkedAt: Date;
}

const statusLabel = (status: ServiceStatus) => t(`arch.uptime.status.${STATUS_LABEL_KEY[status]}`);

/** What a service's detail panel says about its status (components/arch/ServiceUptime.tsx). */
const serviceDetails = (
  service: Service,
  monitor: UptimeMonitor | undefined,
  officials: OfficialStatuses | null,
): string[] => {
  if (service.statusSource) {
    const official = officials?.[service.statusSource];
    if (!official) return [t('arch.uptime.unavailable')];
    const source = t('arch.uptime.officialSource', { source: OFFICIAL_STATUS_PAGES[service.statusSource].name });
    return official.summary ? [source, official.summary] : [source];
  }
  if (service.statusFromDownstream) return [t('arch.uptime.downstream')];
  if (service.uptimeMonitorId === undefined) return [t('arch.uptime.notMonitored')];
  if (!monitor) return [t('arch.uptime.unavailable')];
  if (monitor.status === 'paused') return [t('arch.uptime.paused')];

  const details: string[] = [];
  if (monitor.ratio30d !== null) details.push(`${t('arch.uptime.last30Days')}: ${formatRatio(monitor.ratio30d)}`);
  if (monitor.ratio90d !== null) details.push(`${t('arch.uptime.last90Days')}: ${formatRatio(monitor.ratio90d)}`);
  const { lastDowntime } = monitor;
  details.push(
    `${t('arch.uptime.lastDowntime')}: ${
      lastDowntime
        ? t('arch.uptime.lastDowntimeValue', {
            date: utcMinute(lastDowntime.at),
            duration: formatDuration(lastDowntime.seconds, DEFAULT_LOCALE),
          })
        : t('arch.uptime.noDowntime')
    }`,
  );
  return details;
};

export const archMarkdown = ({ monitors, officials, checkedAt }: ArchLiveStatus): MarkdownPage => {
  const config = withLiveStatus(INFRASTRUCTURE_CONFIG, monitors, officials, t);
  const overall = overallStatus(config.services);
  const uptime = averageUptime(config.services, monitors);
  const nameOf = new Map(config.services.map((service) => [service.serviceId, service.serviceName]));

  const summary = [sentence(overall ? t(`arch.summary.${overall}`) : t('arch.summary.unavailable'))];
  if (uptime !== null) {
    const sla = t(uptime >= UPTIME_SLA ? 'arch.summary.slaMet' : 'arch.summary.slaMissed', { target: `${UPTIME_SLA}%` });
    summary.push(`${t('arch.summary.uptime30d', { ratio: formatRatio(uptime) })} (${sla}).`);
  }
  const caption = monitors
    ? t('arch.uptime.updatedAt', { time: utcMinute(checkedAt) })
    : t('arch.uptime.unavailable');

  // The diagram's columns in order, then any tier only a service names, so no service is left out.
  const tierNames = [...new Set([...(config.tiers ?? []), ...config.services.map((service) => service.tier ?? '')])];
  const tiers = tierNames.flatMap((tier) => {
    const services = config.services.filter((service) => (service.tier ?? '') === tier);
    if (services.length === 0) return [];
    const items = services.map((service) => {
      const monitor = service.uptimeMonitorId === undefined ? undefined : monitors?.get(service.uptimeMonitorId);
      const description = service.serviceDescription ? ` (${service.serviceDescription})` : '';
      return [
        `- **${service.serviceName}**${description}: ${statusLabel(service.status ?? 'unknown')}`,
        ...serviceDetails(service, monitor, officials).map((detail) => `  - ${detail}`),
      ].join('\n');
    });
    return [`### ${tier || 'Other'}`, items.join('\n')];
  });

  const connections = config.connections.map(([from, to, latency]) => {
    const label = latency && latency !== '-' ? ` (${latency})` : '';
    return `${nameOf.get(from) ?? from} → ${nameOf.get(to) ?? to}${label}`;
  });

  return {
    path: '/arch',
    title: t('arch.title'),
    body: [
      `# ${t('arch.title')}`,
      t('arch.subtitle'),
      '## Status',
      summary.join(' '),
      `${sentence(caption)} ${link(t('arch.uptime.viewStatusPage'), UPTIME_STATUS_PAGE_URL)}`,
      '## Services',
      ...tiers,
      '## Connections',
      bulletList(connections),
    ].join('\n\n'),
  };
};

// ---------------------------------------------------------------------------
// 404

export const notFoundMarkdown = (): MarkdownPage => ({
  title: t('notFound.title'),
  body: [
    `# ${t('notFound.title')}`,
    `${t('notFound.eyebrow')}. ${t('notFound.description')}`,
    link(t('notFound.home'), '/'),
    `## ${t('notFound.suggestions')}`,
    bulletList(
      HEADER_MENU_CONFIG.flatMap((item) => item.subMenu ?? [item])
        .filter((item) => item.path !== '/')
        .map((item) => link(item.titleKey ? t(item.titleKey) : item.title, item.path)),
    ),
  ].join('\n\n'),
});
