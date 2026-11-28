import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getDocPageBySlug, getDocsCorpus, getPackageExports } from '../data/loader.js';
import { DOC_SECTIONS, type DocPage } from '../types.js';
import { textResult } from '../utils/format.js';

function scoreDocPage(page: DocPage, terms: string[]): number {
  let score = 0;
  const titleLower = page.title.toLowerCase();
  const slugLower = page.slug.toLowerCase();
  const summaryLower = page.summary.toLowerCase();
  const bodyLower = page.markdown.toLowerCase();

  for (const term of terms) {
    if (titleLower === term) score += 40;
    else if (titleLower.includes(term)) score += 20;

    if (slugLower.endsWith(`/${term}`) || slugLower === term) score += 25;
    else if (slugLower.includes(term)) score += 10;

    if (summaryLower.includes(term)) score += 8;
    if (bodyLower.includes(term)) score += 3;
  }
  return score;
}

const FEATURE_TO_SUBPATH: Record<string, string> = {
  createTimer: 'animejs/timer',
  Timer: 'animejs/timer',
  animate: 'animejs/animation',
  JSAnimation: 'animejs/animation',
  createTimeline: 'animejs/timeline',
  Timeline: 'animejs/timeline',
  createAnimatable: 'animejs/animatable',
  Animatable: 'animejs/animatable',
  createDraggable: 'animejs/draggable',
  Draggable: 'animejs/draggable',
  createScope: 'animejs/scope',
  Scope: 'animejs/scope',
  engine: 'animejs/engine',
  onScroll: 'animejs/events',
  ScrollObserver: 'animejs/events',
  scrollContainers: 'animejs/events',
  createLayout: 'animejs/layout',
  AutoLayout: 'animejs/layout',
  eases: 'animejs/easings/eases',
  linear: 'animejs/easings/linear',
  steps: 'animejs/easings/steps',
  irregular: 'animejs/easings/irregular',
  cubicBezier: 'animejs/easings/cubic-bezier',
  spring: 'animejs/easings/spring',
  createSpring: 'animejs/easings/spring',
  Spring: 'animejs/easings/spring',
  stagger: 'animejs/utils',
  utils: 'animejs',
  $: 'animejs/utils',
  get: 'animejs/utils',
  set: 'animejs/utils',
  remove: 'animejs/utils',
  cleanInlineStyles: 'animejs/utils',
  sync: 'animejs/utils',
  keepTime: 'animejs/utils',
  random: 'animejs/utils',
  createSeededRandom: 'animejs/utils',
  randomPick: 'animejs/utils',
  shuffle: 'animejs/utils',
  round: 'animejs/utils',
  clamp: 'animejs/utils',
  snap: 'animejs/utils',
  wrap: 'animejs/utils',
  mapRange: 'animejs/utils',
  lerp: 'animejs/utils',
  damp: 'animejs/utils',
  roundPad: 'animejs/utils',
  padStart: 'animejs/utils',
  padEnd: 'animejs/utils',
  degToRad: 'animejs/utils',
  radToDeg: 'animejs/utils',
  addChild: 'animejs/utils',
  forEachChildren: 'animejs/utils',
  removeChild: 'animejs/utils',
  morphTo: 'animejs/svg',
  createDrawable: 'animejs/svg',
  createMotionPath: 'animejs/svg',
  svg: 'animejs',
  split: 'animejs/text',
  splitText: 'animejs/text',
  scrambleText: 'animejs/text',
  TextSplitter: 'animejs/text',
  text: 'animejs',
  waapi: 'animejs/waapi',
  WAAPIAnimation: 'animejs/waapi',
  registerAdapter: 'animejs/adapters',
  threeAdapter: 'animejs/adapters/three',
  getInstances: 'animejs/adapters/three',
  commitChanges: 'animejs/adapters/three',
};

export function registerDocsTools(server: McpServer): void {
  server.registerTool(
    'docs_search',
    {
      title: 'Search Anime.js v4 Documentation',
      description:
        'Search across all 419 official Anime.js v4 documentation pages by keyword and optional section filter.',
      inputSchema: {
        query: z.string().min(1).describe('Search keywords (e.g. "stagger grid", "morphTo", "onScroll threshold")'),
        section: z
          .enum(DOC_SECTIONS)
          .optional()
          .describe('Optional top-level documentation section filter'),
        limit: z.number().int().min(1).max(30).default(10).describe('Maximum results to return'),
      },
    },
    async ({ query, section, limit }) => {
      const corpus = getDocsCorpus();
      const terms = query
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean);

      const pool = section ? corpus.pages.filter((p) => p.section === section) : corpus.pages;
      const ranked = pool
        .map((page) => ({ page, score: scoreDocPage(page, terms) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

      if (ranked.length === 0) {
        return textResult(
          `No documentation pages matched "${query}"${section ? ` in section "${section}"` : ''}. Try broader terms or read resource animejs://docs/index.`
        );
      }

      const lines = ranked.map(
        ({ page, score }, idx) =>
          `${idx + 1}. **${page.title}** (\`${page.slug}\`${page.since ? `, ${page.since}` : ''}) — score ${score}\n   ${page.summary}\n   URL: ${page.url}`
      );
      return textResult(
        `Found ${ranked.length} matches for "${query}":\n\n${lines.join('\n\n')}\n\nCall \`docs_get\` with a \`slug\` to read the full page and code examples.`
      );
    }
  );

  server.registerTool(
    'docs_get',
    {
      title: 'Get Anime.js v4 Documentation Page',
      description:
        'Retrieve the full markdown content, parameters, headings, version badge, and interactive JS/HTML/CSS code examples for a specific Anime.js documentation slug.',
      inputSchema: {
        slug: z
          .string()
          .min(1)
          .describe('Documentation slug (e.g. "animation", "utilities/stagger", "easings/spring", "svg/morphto")'),
        includeExamples: z.boolean().default(true).describe('Include code preview JS/HTML/CSS blocks'),
      },
    },
    async ({ slug, includeExamples }) => {
      const page = getDocPageBySlug(slug);
      if (!page) {
        const corpus = getDocsCorpus();
        const suggestions = corpus.pages
          .filter((p) => p.slug.includes(slug.toLowerCase()))
          .slice(0, 8)
          .map((p) => `- \`${p.slug}\` (${p.title})`);
        return textResult(
          `Documentation page "${slug}" was not found.${
            suggestions.length ? `\n\nDid you mean:\n${suggestions.join('\n')}` : ''
          }`
        );
      }

      const parts: string[] = [
        `# ${page.title}`,
        `Slug: \`${page.slug}\` | Section: \`${page.section}\`${page.since ? ` | ${page.since}` : ''}`,
        `URL: ${page.url}`,
        page.markdown,
      ];

      if (includeExamples) {
        for (const [lang, code] of Object.entries(page.examples)) {
          if (code) {
            parts.push(`## Code Example (${lang.toUpperCase()})\n\`\`\`${lang}\n${code}\n\`\`\``);
          }
        }
      }

      return textResult(parts.join('\n\n'));
    }
  );

  server.registerTool(
    'anime_generate_imports',
    {
      title: 'Generate Anime.js v4 Imports & Setup',
      description:
        'Generate exact ES module, subpath, CommonJS, CDN importmap, or React setup imports for requested Anime.js v4 symbols, verified against animejs@4.5.0 exports.',
      inputSchema: {
        symbols: z
          .array(z.string().min(1))
          .min(1)
          .describe('Symbols to import (e.g. ["animate", "stagger", "createTimeline", "spring"])'),
        mode: z
          .enum(['main', 'subpath', 'cjs', 'importmap', 'cdn-esm'])
          .default('main')
          .describe('Import style: main ("animejs"), subpath ("animejs/animation"), cjs, importmap, or cdn-esm'),
        framework: z
          .enum(['vanilla', 'react'])
          .default('vanilla')
          .describe('Optional framework boilerplate'),
      },
    },
    async ({ symbols, mode, framework }) => {
      const pkgExports = getPackageExports();
      const mainSymbols = new Set(pkgExports.exports['animejs']?.symbols ?? []);
      const unknown: string[] = [];
      const resolvedSubpaths = new Map<string, string[]>();

      for (const sym of symbols) {
        const sub = FEATURE_TO_SUBPATH[sym];
        if (!mainSymbols.has(sym) && !sub) {
          unknown.push(sym);
          continue;
        }
        const targetPkg = sub ?? 'animejs';
        const list = resolvedSubpaths.get(targetPkg) ?? [];
        list.push(sym);
        resolvedSubpaths.set(targetPkg, list);
      }

      const lines: string[] = [`# Anime.js v${pkgExports.version} Imports (${mode})`];
      if (unknown.length > 0) {
        lines.push(`Warning: Unrecognized symbols for v${pkgExports.version}: ${unknown.join(', ')}`);
      }

      const validSymbols = symbols.filter((s) => !unknown.includes(s));
      const threeSymbols = validSymbols.filter((s) => FEATURE_TO_SUBPATH[s] === 'animejs/adapters/three');
      const coreSymbols = validSymbols.filter((s) => FEATURE_TO_SUBPATH[s] !== 'animejs/adapters/three');

      if (validSymbols.length > 0) {
        if (mode === 'main') {
          const stmts: string[] = [];
          if (coreSymbols.length > 0) stmts.push(`import { ${coreSymbols.join(', ')} } from 'animejs';`);
          if (threeSymbols.length > 0) stmts.push(`import { ${threeSymbols.join(', ')} } from 'animejs/adapters/three';`);
          lines.push(`\`\`\`js\n${stmts.join('\n')}\n\`\`\``);
        } else if (mode === 'subpath') {
          const stmts = [...resolvedSubpaths.entries()].map(
            ([pkg, syms]) => `import { ${syms.join(', ')} } from '${pkg}';`
          );
          lines.push(`\`\`\`js\n${stmts.join('\n')}\n\`\`\``);
        } else if (mode === 'cjs') {
          const stmts: string[] = [];
          if (coreSymbols.length > 0) stmts.push(`const { ${coreSymbols.join(', ')} } = require('animejs');`);
          if (threeSymbols.length > 0) stmts.push(`const { ${threeSymbols.join(', ')} } = require('animejs/adapters/three');`);
          lines.push(`\`\`\`js\n${stmts.join('\n')}\n\`\`\``);
        } else if (mode === 'cdn-esm') {
          const stmts: string[] = [];
          if (coreSymbols.length > 0) {
            stmts.push(`import { ${coreSymbols.join(', ')} } from 'https://esm.sh/animejs';`);
          }
          if (threeSymbols.length > 0) {
            stmts.push(`import { ${threeSymbols.join(', ')} } from 'https://esm.sh/animejs/adapters/three';`);
          }
          lines.push(`\`\`\`js\n${stmts.join('\n')}\n// or: https://cdn.jsdelivr.net/npm/animejs/+esm\n\`\`\``);
        } else if (mode === 'importmap') {
          const importsObj: Record<string, string> = {
            animejs: 'https://cdn.jsdelivr.net/npm/animejs/dist/modules/index.js',
          };
          for (const pkg of resolvedSubpaths.keys()) {
            if (pkg !== 'animejs') {
              const rel = pkg.replace(/^animejs\//, '');
              importsObj[pkg] = `https://cdn.jsdelivr.net/npm/animejs/dist/modules/${rel}/index.js`;
            }
          }
          const stmts: string[] = [];
          if (coreSymbols.length > 0) stmts.push(`import { ${coreSymbols.join(', ')} } from 'animejs';`);
          if (threeSymbols.length > 0) stmts.push(`import { ${threeSymbols.join(', ')} } from 'animejs/adapters/three';`);
          lines.push(
            `\`\`\`html\n<script type="importmap">\n${JSON.stringify({ imports: importsObj }, null, 2)}\n</script>\n<script type="module">\n${stmts.join('\n')}\n</script>\n\`\`\``
          );
        }
      }

      if (framework === 'react') {
        lines.push(
          `## React Integration Pattern\n\`\`\`jsx\nimport { useEffect, useRef } from 'react';\nimport { animate, createScope } from 'animejs';\n\nexport function AnimatedComponent() {\n  const root = useRef(null);\n  const scope = useRef(null);\n\n  useEffect(() => {\n    scope.current = createScope({ root }).add(() => {\n      animate('.box', { x: 100, duration: 800 });\n    });\n    return () => scope.current?.revert();\n  }, []);\n\n  return <div ref={root}><div className="box" /></div>;\n}\n\`\`\``
        );
      }

      return textResult(lines.join('\n\n'));
    }
  );
}
