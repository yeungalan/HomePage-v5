/**
 * English (en-US) message catalogue. This is the source of truth: its shape
 * defines the `Messages` type, and any key missing from another locale falls
 * back to the string defined here.
 *
 * Interpolation uses `{{name}}` placeholders, filled in by `t(key, vars)`.
 */
export const enUS = {
  nav: {
    home: 'Home',
    world: 'Places I visited',
    goals: 'Goals',
    posts: 'Posts',
    more: 'More',
    projects: 'Projects',
    friends: 'Friends Link',
    arch: 'Architecture',
  },
  hotkeys: {
    switchSection: 'switch section',
    pressToClick: 'press a key to click',
    exit: 'to exit',
  },
  footer: {
    quickLinksTitle: 'Quick links',
    quickLinksSubtitle: 'Want to go somewhere else?',
    linkPost: 'Post',
    linkFriends: 'Friends link',
    sectionAbout: 'About',
    sectionSocials: 'Socials',
    sectionMore: 'More',
    moreFriends: 'Friends',
    moreProjects: 'Projects',
    moreStatusMonitor: 'Status monitor',
    poweredBy: 'Powered by Vercel and Next.js.',
    copyright: 'Alan Yeung & alanyeung.co and its affiliates',
    initiative: 'Project Atlas: Global Infrastructure Modernization Initiative 2025',
    production: 'Production',
    nonProduction: 'Non Production',
    language: 'Language',
  },
  hero: {
    tagline: 'Protecting What Matters Most, One Identity at a Time, with Love in AWS',
    changeSentence: 'Change a new sentence',
  },
  home: {
    awards: 'Awards and Certifications',
    experience: 'Experience',
  },
  goals: {
    titleYear: '{{year}} Goals',
    daysLeft: '{{days}} days left until {{year}}',
    dayOfYear: 'Day of the Year',
    yearProgress: 'Year Progress',
    todayProgress: 'Today Progress',
    statusCompleted: 'Completed',
    statusInProgress: 'In progress',
    statusNotStarted: 'Not started',
  },
  projects: {
    title: 'Projects',
    subtitle: 'Project Links',
    metaDescription:
      'Projects Alan Yeung has built and runs, and small tools that work right in your browser: a screen recorder, a RAW photo editor, an image and video converter, a PDF merger, a countdown timer, a GPS speedometer, a QR code generator and a Japan IC card reader.',
  },
  friends: {
    title: 'Friends',
    subtitle: 'Friend Links',
  },
  posts: {
    title: 'Posts',
    subtitle: 'Post Links',
  },
  tags: {
    subtitle: 'Posts tagged with this topic ({{count}})',
  },
  notFound: {
    /** Small label above the 404 page title. */
    eyebrow: 'Error 404',
    title: 'Page not found',
    description: "Sorry, the page you're looking for doesn't exist. It may have been moved, renamed or removed.",
    /** Screen-reader label for the chip showing the address that was asked for. */
    requestedPath: 'Requested address',
    home: 'Back to home',
    back: 'Go back',
    /** Heading above the links to the site's sections. */
    suggestions: 'Or try one of these',
  },
  arch: {
    title: 'Architecture',
    subtitle: 'Infrastructure Overview',
    summary: {
      operational: 'All systems operational',
      partial: 'Partially operational',
      down: 'All systems down',
      unavailable: 'Live status is unavailable right now.',
      uptime30d: '30-day uptime: {{ratio}}',
      slaMet: 'Meets {{target}} SLA',
      slaMissed: 'Below {{target}} SLA',
    },
    uptime: {
      title: 'Uptime',
      nodeSummary: '{{ratio}} uptime (30d)',
      viewStatusPage: 'View on status page',
      last30Days: 'Last 30 days',
      last90Days: 'Last 90 days',
      daysAgo: '{{count}} days ago',
      today: 'Today',
      lastDowntime: 'Last downtime',
      lastDowntimeValue: '{{date}}, lasted {{duration}}',
      noDowntime: 'No downtime recorded',
      recentEvents: 'Recent events',
      noEvents: 'No events recorded',
      ongoing: 'ongoing',
      loading: 'Loading…',
      eventsUnavailable: 'Could not load recent events.',
      paused: 'Monitoring is paused, so there is no current uptime data.',
      notMonitored: 'This service has no uptime monitor.',
      officialSource: 'Status from the {{source}}.',
      downstream: 'Combines the status of the services behind it; paused or unknown ones count as healthy.',
      updatedAt: 'Live status from UptimeRobot, updated {{time}}',
      unavailable: 'Live status is unavailable right now.',
      checking: 'Checking live status…',
      status: {
        up: 'Up',
        down: 'Down',
        warning: 'Degraded',
        paused: 'Paused',
        unknown: 'Unknown',
      },
    },
  },
  world: {
    legendAirports: 'Airports',
    legendTrainStations: 'Train Stations',
    legendBoth: 'Both (Airport & Train/Car)',
    legendClustered: 'Clustered Locations',
    legendFlightRoutes: 'Flight Routes',
    legendTrainRoutes: 'Train/Car Routes',
    altitudeLabel: 'Altitude: {{value}}',
    clusterNone: 'Individual points',
    clusterLight: 'Light clustering (50km)',
    clusterMedium: 'Medium clustering (100km)',
    clusterHeavy: 'Heavy clustering (200km)',
    clusterMax: 'Max clustering (300km+)',
    toggleFlightRoutes: 'Flight Routes',
    toggleTrainRoutes: 'Train/Car Routes',
    timeModeFlat: 'No daylight',
    timeModePaused: 'Pause time',
    timeModeRealtime: 'Real time',
    timeModeAnimated: 'Animated time',
    tooltipAirportAndTrain: 'Airport & Train Station',
    tooltipTrainStation: 'Train Station',
    tooltipRoutes: '{{count}} route(s)',
    tooltipFlightDest: '{{count}} flight destination(s)',
    tooltipTrainRoutes: '{{count}} train/car route(s)',
    tooltipLocations: '{{count}} Locations',
    tooltipAirports: '{{count}} Airport(s)',
    tooltipTrainStops: '{{count}} Train/Car Stop(s)',
    tooltipAirportsAndTrains: '{{airportCount}} Airport(s) & {{trainCount}} Train/Car Stop(s)',
    tooltipMore: '+{{count}} more',
  },
  flightCalculator: {
    title: 'Flight Distance',
    subtitle: 'This widget calculates how far you can travel while staying on this page.',
    from: 'From (IATA Code)',
    to: 'To (IATA Code)',
    distance: 'Distance',
    distanceValue: '{{value}} km',
    duration: 'Duration',
    durationValue: '{{value}} hrs',
    flightProgress: 'Flight Progress',
    placeholder: 'Enter both airport codes to calculate flight distance',
    completed: 'Flight completed! You\'ve arrived at {{city}}!',
  },
  activity: {
    /** Shown in the date range of an ongoing experience, e.g. "Sept 2024 - Present". */
    present: 'Present',
    /** Badge label for the currently active experience. */
    current: 'Current',
  },
  author: {
    /** Sidebar/section heading when a post has no category defined. */
    fallbackTitle: 'About the Author',
    /** Generic bio shown when a post category provides no caption. */
    fallbackCaption: "Hi! I'm a passionate developer and writer sharing my thoughts and experiences. I love exploring new technologies, building creative projects, and documenting my journey.",
    /** Second paragraph shown alongside the generic bio. */
    fallbackHobby: "When I'm not coding, you can find me reading, experimenting with new ideas, or contributing to open-source projects. Feel free to connect with me!",
  },
  post: {
    /** Heading of the auto-generated summary shown above a post. */
    aiSummary: 'AI Summary',
    noteInfo: 'Note Info',
    category: 'Category',
    topic: 'Topic',
    tags: 'Tags',
    id: 'ID:',
    tableOfContents: 'Table of Contents',
  },
  time: {
    justNow: 'Just now',
    secondAgo: '{{count}} second ago',
    secondsAgo: '{{count}} seconds ago',
    minuteAgo: '{{count}} minute ago',
    minutesAgo: '{{count}} minutes ago',
    hourAgo: '{{count}} hour ago',
    hoursAgo: '{{count}} hours ago',
    dayAgo: '{{count}} day ago',
    daysAgo: '{{count}} days ago',
    monthAgo: '{{count}} month ago',
    monthsAgo: '{{count}} months ago',
    yearAgo: '{{count}} year ago',
    yearsAgo: '{{count}} years ago',
  },
}

/**
 * Shape shared by every locale. Derived from {@link enUS} but with values
 * widened to `string` (no `as const`), so other catalogues can supply their
 * own translations while still being checked for completeness.
 */
export type Messages = typeof enUS
