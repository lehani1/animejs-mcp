import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatParamObject } from '../utils/format.js';

const SvgActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('morphTo'),
    fromSelector: z.string().default('.shape-a').describe('Source SVG path/polygon/polyline selector'),
    toSelector: z.string().default('.shape-b').describe('Target shape selector passed to svg.morphTo()'),
    attribute: z.enum(['d', 'points']).default('d'),
    precision: z.number().min(0).max(1).default(0.33),
    duration: z.number().nonnegative().default(1000),
    ease: z.string().default('inOutQuad'),
  }),
  z.object({
    kind: z.literal('createDrawable'),
    selector: z.string().default('.line').describe('SVG line/path/polygon/polyline/rect selector'),
    fromDraw: z.string().default('0 0').describe('Initial draw range, e.g. "0 0" or "0.5 0.5"'),
    toDraw: z.string().default('0 1').describe('Target draw range, e.g. "0 1" or "0.25 0.75"'),
    duration: z.number().nonnegative().default(1500),
    delay: z.string().optional().describe('Optional stagger expression, e.g. "stagger(100)"'),
    ease: z.string().default('inOutSine'),
  }),
  z.object({
    kind: z.literal('createMotionPath'),
    moverSelector: z.string().default('.car').describe('Element moving along the path'),
    pathSelector: z.string().default('.motion-path').describe('SVGPathElement selector'),
    offset: z.number().min(0).max(1).default(0),
    duration: z.number().nonnegative().default(3000),
    loop: z.union([z.number().int().nonnegative(), z.boolean()]).default(true),
    ease: z.string().default('linear'),
    includeRotate: z.boolean().default(true),
  }),
]);

export function registerSvgTools(server: McpServer): void {
  server.registerTool(
    'anime_svg',
    {
      title: 'Anime.js SVG Helpers (morphTo, createDrawable, createMotionPath)',
      description:
        'Generate Anime.js v4 SVG animation code for shape morphing (svg.morphTo), line drawing (svg.createDrawable), and motion paths (svg.createMotionPath).',
      inputSchema: {
        action: SvgActionSchema,
        useSubpath: z.boolean().default(false).describe('Import directly from "animejs/svg" instead of svg namespace'),
      },
    },
    async ({ action, useSubpath }) => {
      if (action.kind === 'morphTo') {
        const imports = useSubpath
          ? `import { animate } from 'animejs';\nimport { morphTo } from 'animejs/svg';`
          : buildImportStatement(['animate', 'svg'], 'animejs', false);
        const fn = useSubpath ? 'morphTo' : 'svg.morphTo';
        const code = [
          `animate(${JSON.stringify(action.fromSelector)}, {`,
          `  ${action.attribute}: ${fn}(${JSON.stringify(action.toSelector)}, ${action.precision}),`,
          `  duration: ${action.duration},`,
          `  ease: ${JSON.stringify(action.ease)},`,
          `});`,
        ].join('\n');

        return codeResult({
          title: 'Anime.js SVG Morphing (`morphTo`)',
          docUrl: 'https://animejs.com/documentation/svg/morphto',
          imports,
          code,
          notes: ['Pass precision = 0 to disable point extrapolation when point counts already match.'],
        });
      }

      if (action.kind === 'createDrawable') {
        const syms = ['animate', 'svg'];
        if (action.delay?.includes('stagger(')) syms.push('stagger');
        const imports = useSubpath
          ? `import { animate${action.delay?.includes('stagger(') ? ', stagger' : ''} } from 'animejs';\nimport { createDrawable } from 'animejs/svg';`
          : buildImportStatement(syms, 'animejs', false);
        const fn = useSubpath ? 'createDrawable' : 'svg.createDrawable';
        const params: Record<string, unknown> = {
          draw: [action.fromDraw, action.toDraw],
          duration: action.duration,
          ease: action.ease,
        };
        const rawKeys = new Set<string>();
        if (action.delay) {
          params.delay = action.delay;
          rawKeys.add('delay');
        }
        const code = [
          `animate(${fn}(${JSON.stringify(action.selector)}), ${formatParamObject(params, rawKeys)});`,
        ].join('\n');

        return codeResult({
          title: 'Anime.js SVG Line Drawing (`createDrawable`)',
          docUrl: 'https://animejs.com/documentation/svg/createdrawable',
          imports,
          code,
          notes: [
            'createDrawable() returns an array of Proxy SVGElements exposing the "draw" property formatted as "<start> <end>" in [0, 1].',
          ],
        });
      }

      // createMotionPath
      const imports = useSubpath
        ? `import { animate } from 'animejs';\nimport { createMotionPath } from 'animejs/svg';`
        : buildImportStatement(['animate', 'svg'], 'animejs', false);
      const fn = useSubpath ? 'createMotionPath' : 'svg.createMotionPath';
      const destructure = action.includeRotate ? '{ translateX, translateY, rotate }' : '{ translateX, translateY }';
      const spread = action.includeRotate ? '...createMotionPath' : 'translateX, translateY';
      const offsetArg = action.offset !== 0 ? `, ${action.offset}` : '';

      const code = [
        `const ${destructure} = ${fn}(${JSON.stringify(action.pathSelector)}${offsetArg});`,
        '',
        `animate(${JSON.stringify(action.moverSelector)}, {`,
        `  ${spread === '...createMotionPath' ? 'translateX,\n  translateY,\n  rotate,' : 'translateX,\n  translateY,'}`,
        `  duration: ${action.duration},`,
        `  loop: ${JSON.stringify(action.loop)},`,
        `  ease: ${JSON.stringify(action.ease)},`,
        `});`,
      ].join('\n');

      return codeResult({
        title: 'Anime.js SVG Motion Path (`createMotionPath`)',
        docUrl: 'https://animejs.com/documentation/svg/createmotionpath',
        imports,
        code,
      });
    }
  );
}
