import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  buildImportStatement,
  codeResult,
  collectAnimeSymbols,
  formatJsValue,
  formatParamObject,
} from '../utils/format.js';

export function registerAnimatableTools(server: McpServer): void {
  server.registerTool(
    'anime_animatable',
    {
      title: 'Anime.js Animatable Builder (createAnimatable)',
      description:
        'Generate createAnimatable(targets, parameters) code for high-frequency interactive property updates (mouse follow, pointer tracking) with getters, setters, per-property unit/duration/ease/modifier, and revert().',
      inputSchema: {
        variableName: z.string().default('animatable').describe('Variable name for the Animatable instance'),
        targets: z.string().describe('CSS selector or DOM/JS target expression'),
        targetsIsExpression: z.boolean().default(false),
        properties: z
          .record(
            z.string(),
            z.union([
              z.number(),
              z.object({
                unit: z.string().optional(),
                duration: z.number().nonnegative().optional(),
                ease: z.string().optional(),
                modifier: z.string().optional(),
              }),
            ])
          )
          .describe('Properties with duration (number) or { unit, duration, ease, modifier } config'),
        defaultDuration: z.number().nonnegative().optional(),
        defaultEase: z.string().optional(),
        setterCalls: z
          .array(
            z.object({
              property: z.string(),
              value: z.union([z.number(), z.array(z.number()), z.string()]),
              duration: z.number().nonnegative().optional(),
              ease: z.string().optional(),
            })
          )
          .optional()
          .describe('Example setter invocations such as animatable.x(100)'),
        useSubpath: z.boolean().default(false),
      },
    },
    async (args) => {
      const params: Record<string, unknown> = {};
      const rawKeys = new Set<string>();

      for (const [prop, cfg] of Object.entries(args.properties)) {
        if (typeof cfg === 'number') {
          params[prop] = cfg;
        } else {
          const obj: Record<string, unknown> = {};
          if (cfg.unit !== undefined) obj.unit = cfg.unit;
          if (cfg.duration !== undefined) obj.duration = cfg.duration;
          if (cfg.ease !== undefined) obj.ease = cfg.ease;
          if (cfg.modifier !== undefined) obj.modifier = cfg.modifier;
          params[prop] = obj;
        }
      }
      if (args.defaultDuration !== undefined) params.duration = args.defaultDuration;
      if (args.defaultEase !== undefined) params.ease = args.defaultEase;

      const targetExpr = args.targetsIsExpression ? args.targets : formatJsValue(args.targets);
      const lines = [
        `const ${args.variableName} = createAnimatable(${targetExpr}, ${formatParamObject(params, rawKeys)});`,
      ];

      if (args.setterCalls?.length) {
        lines.push('');
        for (const call of args.setterCalls) {
          const setterArgs: string[] = [
            typeof call.value === 'string' ? call.value : formatJsValue(call.value),
          ];
          if (call.duration !== undefined) setterArgs.push(String(call.duration));
          if (call.ease !== undefined) setterArgs.push(JSON.stringify(call.ease));
          lines.push(`${args.variableName}.${call.property}(${setterArgs.join(', ')});`);
        }
      }

      const firstProp = Object.keys(args.properties)[0];
      if (firstProp) {
        lines.push(`// Getter: const current = ${args.variableName}.${firstProp}();`);
      }
      lines.push(`// Cleanup: ${args.variableName}.revert();`);

      const importedSymbols = new Set<string>(['createAnimatable']);
      collectAnimeSymbols(params, importedSymbols);
      const imports =
        args.useSubpath && importedSymbols.size === 1
          ? buildImportStatement(['createAnimatable'], 'animejs/animatable', true)
          : buildImportStatement([...importedSymbols], 'animejs', false);

      return codeResult({
        title: 'Anime.js Animatable (`createAnimatable`)',
        docUrl: 'https://animejs.com/documentation/animatable',
        imports,
        code: lines.join('\n'),
        notes: [
          'createAnimatable() reuses one internal animation for smooth 60fps+ pointer/input tracking without allocating new animations per event.',
        ],
      });
    }
  );
}
