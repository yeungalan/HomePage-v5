# HomePage-v5

## No emojis — use MingCute glyph icons

Never use emoji characters (🔗 ⚠️ 💡 ✈️ 👋 …) anywhere in the site: code, i18n strings or posts. Use MingCute icons via Iconify instead (names: `node_modules/@iconify-json/mingcute/icons.json`). Plain text symbols such as → ↔ ♪ ✕ are fine.

- **React components:** `<Icon icon="mingcute:link-line" />` from `@/components/Icon` (not `@iconify/react`); in Server Components `<ServerIcon>` from `@/components/ServerIcon`. Write the name out in full: `scripts/icon-subset.mjs` bundles only the icons whose names appear in the source, and one it can't find doesn't show.
- **Raw HTML strings** (e.g. globe tooltips in `homepage/src/components/World.tsx`): use the `tooltipIcon('mingcute:…')` helper there (it calls `iconMarkup()` from `src/lib/icons.ts`).
- **Posts** (`homepage/public/posts_md/*.md`): write `<span data-icon="mingcute:link-line"></span>`; `SimpleMarkdown.tsx` renders it as an icon.
- **alert() / Notification text:** icons can't render there, so just leave the emoji out.

Icons used so far: 🔗 `link-line`, 📄 `file-line`, 📋 `clipboard-line`, 📝 `notebook-line`, 🌍 `earth-line`, ⚠️ `warning-line`, 💡 `bulb-line`, 👋 `wave-hand-line`, 🚀 `rocket-line`, ✈️ `airplane-line`, 🚂 `train-line`, 📍 `location-line`.

When adding or editing a post, check for emojis before committing (the existing ♪ and ✕ also match; leave them):

```sh
grep -nP '[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}\x{FE0F}]' homepage/public/posts_md/*.md
```

## AI summary on posts

Every post's `### AUTOMATE FIELD` block carries an `AI_SUMMARY=` line: a 100–150 word summary of the post (one line, written in the post's own language). `NoteAiSummary.tsx` shows it under the title, date and tags on `/posts/[slug]`. When adding or substantially editing a post, write or update this line.

### Write the summary in the third person

Describe the post from the outside, as a reader would: refer to the author as "Alan", "he" or 作者/他 (Japanese: 筆者 or the name), never "I", "my", 我 or 私. For guides and notes, describe what the post covers ("This post explains…", 文章介紹…), not what "we" will do.

## Interface languages

Every page is pre-rendered once per language under `homepage/src/app/[locale]/`, and `homepage/src/proxy.ts` serves the visitor's language (the `locale` cookie, else `Accept-Language`) under the normal URL, so pages arrive already translated. Put new pages under `app/[locale]/`. In Server Components translate with `getTranslator()` from `@/i18n/server`; in client components with `useTranslation()`. Use `useSitePathname()` from `@/hooks/use-site-pathname`, never `usePathname()`, which includes the locale while pre-rendering and breaks hydration.

## Markdown versions of pages

Agents that send `Accept: text/markdown` get every page as Markdown instead of HTML: `homepage/next.config.ts` rewrites them to the route handlers in `homepage/src/app/md/`, which render the page with `homepage/src/lib/markdown/`. The Markdown reads the same data as the page, but its layout is written separately, so when you add a page or change what a page shows (not just its data), update its Markdown version too, and list a new page in `MARKDOWN_PAGES` in `homepage/src/lib/markdown/routes.ts`. The no-emoji rule applies to it as well.

## Publishing

Work on `main` and push to `origin main` when done — Vercel deploys from `main`, and the Cypress E2E workflow runs on every push.

## Post languages

A post can have translations next to it: `slug.md` (primary version) plus `slug_en.md`, `slug_ja.md`, …. Every file's `### AUTOMATE FIELD` block carries `PRIMARY_LANGUAGE=` — the language of the unsuffixed `slug.md`, i.e. the source of truth (`zh` for Chinese-sourced posts, `en` for posts written only in English; it defaults to `zh` when missing). The `/posts` list shows one title per post: the variant matching the visitor's site language (browser language unless they picked one in the footer), falling back to the primary version when no translation exists. Add the line to new posts. Every real post is published in zh, en and ja (`sample.md` and `test.md` are test fixtures and stay single-language); when adding or substantially editing a post, add or update the other two languages too, each with its own `Topic=`, `AI_SUMMARY=` (in that language, third person) and the same `PRIMARY_LANGUAGE=`, `ID=`, dates and `TAG=` as the primary file.
