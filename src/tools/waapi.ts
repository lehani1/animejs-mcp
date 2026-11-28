import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { waapi } from 'animejs';
import { z } from 'zod';
import { resolveEaseFunction } from '../utils/eases.js';
import { buildImportStatement, codeResult, formatParamObject } from '../utils/format.js';

export function registerWaapiTools(server: McpServer): void {
  server.registerTool(
    'anime_waapi',
    {
      title: 'Anime.js WAAPI Builder (waapi.animate & convertEase)',
      description:
        'Generate hardware-accelerated waapi.animate(targets, parameters) code (~3KB) or convert Anime.js easings/springs to CSS linear() via waapi.convertEase(). Highlights API differences with native WAAPI.',
      inputSchema: {
        targets: z.string().default('.box'),
        properties: z.record(z.string(), z.unknown()).default({ x: 200, opacity: [0, 1] }),
        duration: z.number().nonnegative().optional(),
        delay: z.union([z.number(), z.string()]).optional(),
        ease: z.string().optional().describe('Built-in ease name, spring(), or CSS easing'),
        loop: z.union([z.number().int().nonnegative(), z.boolean()]).optional(),
        alternate: z.boolean().optional(),
        reversed: z.boolean().optional(),
        autoplay: z.union([z.boolean(), z.string()]).optional(),
        playbackRate: z.number().positive().optional(),
        persist: z.boolean().optional(),
        composition: z.enum(['replace', 'add', 'accumulate']).optional(),
        convertEaseExpr: z
          .string()
          .optional()
          .describe('Optional easing name to convert to CSS linear() with waapi.convertEase()'),
        useSubpath: z.boolean().default(true).describe('Import from "animejs/waapi" (default true for minimal bundle size)'),
      },
    },
    async (args) => {
      const params: Record<string, unknown> = { ...args.properties };
      const rawKeys = new Set<string>();
      const symbols = new Set<string>(['waapi']);

      if (args.duration !== undefined) params.duration = args.duration;
      if (args.delay !== undefined) {
        params.delay = args.delay;
        if (typeof args.delay === 'string') {
          rawKeys.add('delay');
          if (args.delay.includes('stagger(')) symbols.add('stagger');
        }
      }
      if (args.ease !== undefined) {
        params.ease = args.ease;
        if (args.ease.includes('spring(')) {
          rawKeys.add('ease');
          symbols.add('spring');
        }
      }
      if (args.loop !== undefined) params.loop = args.loop;
      if (args.alternate !== undefined) params.alternate = args.alternate;
      if (args.reversed !== undefined) params.reversed = args.reversed;
      if (args.autoplay !== undefined) {
        params.autoplay = args.autoplay;
        if (typeof args.autoplay === 'string') rawKeys.add('autoplay');
      }
      if (args.playbackRate !== undefined) params.playbackRate = args.playbackRate;
      if (args.persist !== undefined) params.persist = args.persist;
      if (args.composition !== undefined) params.composition = args.composition;

      let convertedEase: string | undefined;
      if (args.convertEaseExpr) {
        const fn = resolveEaseFunction(args.convertEaseExpr);
        if (fn) {
          convertedEase = waapi.convertEase(fn);
        }
      }

      const imports = args.useSubpath && symbols.size === 1
        ? buildImportStatement(['waapi'], 'animejs/waapi', true)
        : buildImportStatement([...symbols], 'animejs', false);

      const code = `const anim = waapi.animate(${JSON.stringify(args.targets)}, ${formatParamObject(params, rawKeys)});`;

      return codeResult({
        title: 'Anime.js WAAPI Animation (`waapi.animate`)',
        docUrl: 'https://animejs.com/documentation/web-animation-api',
        imports,
        code,
        data: convertedEase ? { convertEase: { input: args.convertEaseExpr, linearCss: convertedEase } } : undefined,
        notes: [
          'waapi.animate() supports individual CSS transform shorthands (x, y, z, rotate, scale) and hardware-accelerated compositor animations.',
          'Unlike native element.animate(), loop accepts extra repeats (0 = once, Infinity or true = forever) and "ease" accepts Anime.js ease names and springs.',
        ],
      });
    }
  );
}
