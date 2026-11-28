import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { stagger } from 'animejs';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatJsValue, formatParamObject } from '../utils/format.js';

export function registerStaggerTools(server: McpServer): void {
  server.registerTool(
    'anime_stagger',
    {
      title: 'Anime.js Stagger Builder & Evaluator',
      description:
        'Generate stagger(value, params) code and evaluate exact per-target values using the real animejs stagger() engine (supports range [from, to], start, from, reversed, ease, grid [cols, rows], axis, total, jitter, seed).',
      inputSchema: {
        value: z
          .union([z.number(), z.string(), z.tuple([z.union([z.number(), z.string()]), z.union([z.number(), z.string()])])])
          .describe('Stagger step value (e.g. 100 or "10px") or range tuple (e.g. [0, 100] or ["-10deg", "10deg"])'),
        targetCount: z.number().int().min(1).max(100).default(5).describe('Number of targets to simulate values for'),
        start: z.union([z.number(), z.string()]).optional().describe('Initial offset added to staggered values'),
        from: z
          .union([z.number().int().nonnegative(), z.enum(['first', 'center', 'last', 'random']), z.array(z.number())])
          .optional(),
        reversed: z.boolean().optional(),
        ease: z.string().optional(),
        grid: z
          .union([
            z.tuple([z.number().int().positive(), z.number().int().positive()]),
            z.tuple([z.number().int().positive(), z.number().int().positive(), z.number().int().positive()]),
            z.boolean(),
          ])
          .optional(),
        axis: z.enum(['x', 'y', 'z']).optional(),
        total: z.number().positive().optional(),
        jitter: z.union([z.number(), z.tuple([z.number(), z.number()])]).optional(),
        seed: z.union([z.boolean(), z.number()]).optional(),
        applyToProperty: z.string().default('delay').describe('Example animation property to bind the stagger call to'),
        useSubpath: z.boolean().default(false),
      },
    },
    async (args) => {
      const params: Record<string, unknown> = {};
      if (args.start !== undefined) params.start = args.start;
      if (args.from !== undefined) params.from = args.from;
      if (args.reversed !== undefined) params.reversed = args.reversed;
      if (args.ease !== undefined) params.ease = args.ease;
      if (args.grid !== undefined) params.grid = args.grid;
      if (args.axis !== undefined) params.axis = args.axis;
      if (args.total !== undefined) params.total = args.total;
      if (args.jitter !== undefined) params.jitter = args.jitter;
      if (args.seed !== undefined) params.seed = args.seed;

      const hasParams = Object.keys(params).length > 0;
      const fn = hasParams ? stagger(args.value as never, params as never) : stagger(args.value as never);
      const dummyTargets = Array.from({ length: args.targetCount }, () => ({}));
      const computedValues = dummyTargets.map((t, i, arr) => fn(t, i, arr));

      const staggerExpr = hasParams
        ? `stagger(${formatJsValue(args.value)}, ${formatParamObject(params)})`
        : `stagger(${formatJsValue(args.value)})`;

      const imports = args.useSubpath
        ? `import { animate } from 'animejs';\nimport { stagger } from 'animejs/utils';`
        : buildImportStatement(['animate', 'stagger'], 'animejs', false);

      const code = `animate('.item', {\n  x: 200,\n  ${args.applyToProperty}: ${staggerExpr},\n});`;

      return codeResult({
        title: 'Anime.js Stagger (`stagger`)',
        docUrl: 'https://animejs.com/documentation/utilities/stagger',
        imports,
        code,
        data: {
          targetCount: args.targetCount,
          computedValues,
        },
      });
    }
  );
}
