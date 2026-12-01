import type { MetadataRoute } from 'next';
import { getAllTags, getPosts } from '@/lib/posts';
import { tagHref } from '@/lib/tags';
import { SITE_CONFIG } from '@/constants/site';
import { TOOLS, toolHref, toolOgImage } from '@/data/tools';

const BASE_URL = SITE_CONFIG.url;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await getPosts();

  // Emit an entry for every language variant of each post, not just the
  // default one, so translated pages get indexed too.
  const postEntries: MetadataRoute.Sitemap = posts.flatMap((post) => {
    const parsed = post.created ? new Date(post.created) : null;
    const lastModified = parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
    return post.availableLanguages.map((lang) => {
      const slug = lang === 'default' ? post.baseSlug : `${post.baseSlug}_${lang}`;
      return {
        url: `${BASE_URL}/posts/${slug}`,
        lastModified,
        changeFrequency: 'monthly' as const,
        priority: 0.7,
      };
    });
  });

  const tagEntries: MetadataRoute.Sitemap = (await getAllTags()).map((tag) => ({
    url: `${BASE_URL}${tagHref(tag)}`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: 0.5,
  }));

  const staticPages = ['projects', 'goals', 'friends', 'world', 'arch'].map((page) => ({
    url: `${BASE_URL}/${page}`,
    lastModified: new Date(),
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  // The tools are pages people land on from search, so they rank above tags.
  const toolPages = TOOLS.map((tool) => ({
    url: `${BASE_URL}${toolHref(tool)}`,
    lastModified: new Date(),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
    images: [`${BASE_URL}${toolOgImage(tool)}`],
  }));

  return [
    {
      url: BASE_URL,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${BASE_URL}/posts`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    ...staticPages,
    ...toolPages,
    ...postEntries,
    ...tagEntries,
  ];
}
