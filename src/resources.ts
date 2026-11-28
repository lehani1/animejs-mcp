import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getDocPageBySlug, getDocsCorpus, getEasingsCatalog, getPackageExports } from './data/loader.js';

export function registerResources(server: McpServer): void {
  server.registerResource(
    'docs-index',
    'animejs://docs/index',
    {
      title: 'Anime.js v4 Documentation Index',
      description: 'Complete table of contents for all 419 Anime.js v4 documentation pages grouped by section.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const corpus = getDocsCorpus();
      const grouped = new Map<string, typeof corpus.pages>();
      for (const page of corpus.pages) {
        const list = grouped.get(page.section) ?? [];
        list.push(page);
        grouped.set(page.section, list);
      }

      const blocks: string[] = [
        `# Anime.js Documentation Index (${corpus.totalPages} pages)`,
        `Source: ${corpus.source} | Synced: ${corpus.syncedAt}`,
      ];
      for (const [section, pages] of grouped.entries()) {
        blocks.push(
          `## ${section} (${pages.length})\n` +
            pages.map((p) => `- \`${p.slug}\` — ${p.title}${p.since ? ` (${p.since})` : ''}`).join('\n')
        );
      }

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: blocks.join('\n\n'),
          },
        ],
      };
    }
  );

  server.registerResource(
    'docs-page',
    new ResourceTemplate('animejs://docs/{+slug}', {
      list: async () => {
        const corpus = getDocsCorpus();
        return {
          resources: corpus.pages.map((p) => ({
            uri: `animejs://docs/${p.slug}`,
            name: p.title,
            description: p.summary,
            mimeType: 'text/markdown',
          })),
        };
      },
      complete: {
        slug: async (value) => {
          const corpus = getDocsCorpus();
          const v = value.toLowerCase();
          return corpus.pages
            .filter((p) => p.slug.toLowerCase().includes(v))
            .slice(0, 25)
            .map((p) => p.slug);
        },
      },
    }),
    {
      title: 'Anime.js Documentation Page',
      description: 'Official Anime.js v4 documentation page converted to Markdown with code examples.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const rawSlug = Array.isArray(variables.slug) ? variables.slug.join('/') : (variables.slug ?? 'index');
      const page = getDocPageBySlug(rawSlug);
      if (!page) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'text/plain',
              text: `Documentation page not found for slug "${rawSlug}".`,
            },
          ],
        };
      }
      let text = `# ${page.title}\n\nURL: ${page.url}\n\n${page.markdown}`;
      for (const [lang, code] of Object.entries(page.examples)) {
        if (code) text += `\n\n## Example (${lang.toUpperCase()})\n\`\`\`${lang}\n${code}\n\`\`\``;
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text,
          },
        ],
      };
    }
  );

  server.registerResource(
    'easings-catalog',
    'animejs://easings',
    {
      title: 'Anime.js Built-in Easings & Spring Presets',
      description: 'Official easings.json metadata from animejs.com.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(getEasingsCatalog(), null, 2),
        },
      ],
    })
  );

  server.registerResource(
    'package-exports',
    'animejs://exports',
    {
      title: 'Anime.js Subpath Exports',
      description: 'All package exports and TypeScript symbol listings for the installed animejs version.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(getPackageExports(), null, 2),
        },
      ],
    })
  );
}
