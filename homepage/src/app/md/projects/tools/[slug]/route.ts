import { markdownResponse } from '@/lib/markdown/document';
import { notFoundMarkdown, toolMarkdown } from '@/lib/markdown/pages';
import { TOOLS } from '@/data/tools';

/** Markdown version of `/projects/tools/[slug]`, built for every tool at build time. */
export const dynamic = 'force-static';

export function generateStaticParams() {
  return TOOLS.map((tool) => ({ slug: tool.slug }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = toolMarkdown(slug);
  return page ? markdownResponse(page) : markdownResponse(notFoundMarkdown(), 404);
}
