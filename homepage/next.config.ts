import type { NextConfig } from "next";
import { ISOLATED_TOOL_PATHS } from "./src/data/tools";
import { MARKDOWN_PAGES } from "./src/lib/markdown/routes";

/**
 * Requests whose Accept header lists `text/markdown`, as AI agents and other
 * tools send it. Browsers never do, so they keep getting HTML. The pattern only
 * checks that the type is listed; it doesn't weigh q-values.
 */
const ACCEPTS_MARKDOWN = [{ type: 'header' as const, key: 'accept', value: '(.*)text/markdown(.*)' }];

/**
 * Cross-origin isolation, which SharedArrayBuffer (threaded WebAssembly) needs.
 * Only the tool pages that need it get it, since `require-corp` blocks
 * cross-origin resources that don't opt in. The RAW editor's worker files are
 * included so its nested workers inherit the same policy.
 */
const CROSS_ORIGIN_ISOLATION = [
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
];

const nextConfig: NextConfig = {
  /* config options here */
  env: {
    // Captured when `next build` (or `next dev`) runs, so the footer can show
    // the last build date. Inlined into the bundle for client components.
    NEXT_PUBLIC_BUILD_DATE: new Date().toISOString(),
    // Deployment stage (read from the `STAGE` env var), exposed to client
    // components so the footer can flag non-production builds. Empty when unset.
    NEXT_PUBLIC_STAGE: process.env.STAGE ?? '',
  },
  images: {
    remotePatterns: [new URL("https://avatar.iran.liara.run/**")]
  },
  async headers() {
    return [...ISOLATED_TOOL_PATHS, '/vendor/libraw-wasm/:file*'].map((source) => ({
      source,
      headers: CROSS_ORIGIN_ISOLATION,
    }));
  },
  async rewrites() {
    return {
      // Checked before the filesystem, so the pre-rendered HTML doesn't answer first.
      beforeFiles: MARKDOWN_PAGES.map((source) => ({
        source,
        destination: source === '/' ? '/md' : `/md${source}`,
        has: ACCEPTS_MARKDOWN,
      })),
      // Other paths get the Markdown 404 from src/proxy.ts: every path matches a
      // route now (app/[locale]), so a `fallback` rewrite would never run.
    };
  },
};

export default nextConfig;
