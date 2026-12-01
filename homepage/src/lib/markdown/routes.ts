/**
 * Pages with a Markdown version, for agents that ask for `text/markdown`.
 * next.config.ts rewrites each to the route handler at the same path under /md
 * (src/app/md/), built from the data the page renders; src/proxy.ts sends any
 * other path to the Markdown 404. Patterns use `:name` for one path segment.
 */
export const MARKDOWN_PAGES = [
  '/',
  '/posts',
  '/posts/:slug',
  '/tags/:slug',
  '/projects',
  '/projects/tools/:slug',
  '/friends',
  '/goals',
  '/world',
  '/arch',
];

const PATTERNS = MARKDOWN_PAGES.map(
  (page) => new RegExp(`^${page.replace(/:[a-z]+/gi, '[^/]+')}/?$`),
);

/** Whether `pathname` is one of the pages with a Markdown version. */
export const isMarkdownPage = (pathname: string) => PATTERNS.some((pattern) => pattern.test(pathname));
