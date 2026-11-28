import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { utils } from 'animejs';
import { z } from 'zod';
import { buildImportStatement, codeResult, textResult } from '../utils/format.js';

const UtilityActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('math'),
    fn: z.enum([
      'random',
      'seededRandom',
      'round',
      'clamp',
      'snap',
      'wrap',
      'mapRange',
      'lerp',
      'damp',
      'roundPad',
      'padStart',
      'padEnd',
      'degToRad',
      'radToDeg',
    ]),
    args: z.array(z.union([z.number(), z.string()])).min(1).describe('Arguments matching the Anime.js utility signature'),
    seed: z.number().optional().describe('Required when fn = "seededRandom"'),
  }),
  z.object({
    kind: z.literal('array'),
    fn: z.enum(['randomPick', 'shuffle']),
    items: z.array(z.unknown()).min(1),
  }),
  z.object({
    kind: z.literal('chain'),
    steps: z
      .array(
        z.object({
          fn: z.enum(['round', 'clamp', 'snap', 'wrap', 'mapRange', 'lerp', 'damp', 'roundPad', 'degToRad', 'radToDeg']),
          args: z.array(z.number()),
        })
      )
      .min(1)
      .describe('Chained utility steps, e.g. [{ fn: "clamp", args: [0, 100] }, { fn: "round", args: [2] }]'),
    inputValue: z.number().describe('Input number to evaluate through the chain'),
  }),
  z.object({
    kind: z.literal('dom'),
    fn: z.enum(['$', 'get', 'set', 'cleanInlineStyles', 'remove', 'sync', 'keepTime']),
    target: z.string().default('.box'),
    property: z.string().optional().describe('Property name for get()'),
    unit: z.union([z.string(), z.boolean()]).optional().describe('Optional unit for get(target, prop, unit)'),
    setProperties: z.record(z.string(), z.unknown()).optional().describe('Properties map for set(target, props)'),
    callbackExpr: z.string().optional().describe('Callback for sync() or constructor for keepTime()'),
  }),
]);

export function registerUtilitiesTools(server: McpServer): void {
  server.registerTool(
    'anime_utilities',
    {
      title: 'Anime.js Utilities Runner & Generator',
      description:
        'Execute live Anime.js v4 math/random/array/chainable utility functions (random, createSeededRandom, randomPick, shuffle, round, clamp, snap, wrap, mapRange, lerp, damp, roundPad, padStart, padEnd, degToRad, radToDeg) OR generate DOM/runtime utility snippets ($, get, set, cleanInlineStyles, remove, sync, keepTime).',
      inputSchema: {
        action: UtilityActionSchema,
        useSubpath: z.boolean().default(false),
      },
    },
    async ({ action, useSubpath }) => {
      if (action.kind === 'math') {
        let output: unknown;
        let callExpr = '';

        switch (action.fn) {
          case 'random': {
            const [min = 0, max = 1, dec] = action.args.map(Number);
            output = utils.random(min, max, dec);
            callExpr = `utils.random(${action.args.join(', ')})`;
            break;
          }
          case 'seededRandom': {
            const seed = action.seed ?? 0;
            const seeded = utils.createSeededRandom(seed);
            const [min = 0, max = 1, dec] = action.args.map(Number);
            output = seeded(min, max, dec);
            callExpr = `const rng = utils.createSeededRandom(${seed}); rng(${action.args.join(', ')})`;
            break;
          }
          case 'round': {
            const [val = 0, dec = 0] = action.args.map(Number);
            output = utils.round(val, dec);
            callExpr = `utils.round(${val}, ${dec})`;
            break;
          }
          case 'clamp': {
            const [val = 0, min = 0, max = 1] = action.args.map(Number);
            output = utils.clamp(val, min, max);
            callExpr = `utils.clamp(${val}, ${min}, ${max})`;
            break;
          }
          case 'snap': {
            const [val = 0, inc = 1] = action.args.map(Number);
            output = utils.snap(val, inc);
            callExpr = `utils.snap(${val}, ${inc})`;
            break;
          }
          case 'wrap': {
            const [val = 0, min = 0, max = 1] = action.args.map(Number);
            output = utils.wrap(val, min, max);
            callExpr = `utils.wrap(${val}, ${min}, ${max})`;
            break;
          }
          case 'mapRange': {
            const [val = 0, inLow = 0, inHigh = 1, outLow = 0, outHigh = 100] = action.args.map(Number);
            output = utils.mapRange(val, inLow, inHigh, outLow, outHigh);
            callExpr = `utils.mapRange(${val}, ${inLow}, ${inHigh}, ${outLow}, ${outHigh})`;
            break;
          }
          case 'lerp': {
            const [start = 0, end = 1, amount = 0.5] = action.args.map(Number);
            output = utils.lerp(start, end, amount);
            callExpr = `utils.lerp(${start}, ${end}, ${amount})`;
            break;
          }
          case 'damp': {
            const [start = 0, end = 1, delta = 16, amount = 0.1] = action.args.map(Number);
            output = utils.damp(start, end, delta, amount);
            callExpr = `utils.damp(${start}, ${end}, ${delta}, ${amount})`;
            break;
          }
          case 'roundPad': {
            const [val = 0, dec = 2] = action.args.map(Number);
            output = utils.roundPad(val, dec);
            callExpr = `utils.roundPad(${val}, ${dec})`;
            break;
          }
          case 'padStart': {
            const [val = 0, total = 4, pad = '0'] = action.args;
            const numVal = Number(val);
            output = utils.padStart(Number.isFinite(numVal) ? numVal : 0, Number(total), String(pad));
            callExpr = `utils.padStart(${Number.isFinite(numVal) ? numVal : 0}, ${total}, ${JSON.stringify(String(pad))})`;
            break;
          }
          case 'padEnd': {
            const [val = 0, total = 4, pad = '0'] = action.args;
            const numVal = Number(val);
            output = utils.padEnd(Number.isFinite(numVal) ? numVal : 0, Number(total), String(pad));
            callExpr = `utils.padEnd(${Number.isFinite(numVal) ? numVal : 0}, ${total}, ${JSON.stringify(String(pad))})`;
            break;
          }
          case 'degToRad': {
            const [deg = 0] = action.args.map(Number);
            output = utils.degToRad(deg);
            callExpr = `utils.degToRad(${deg})`;
            break;
          }
          case 'radToDeg': {
            const [rad = 0] = action.args.map(Number);
            output = utils.radToDeg(rad);
            callExpr = `utils.radToDeg(${rad})`;
            break;
          }
        }

        return codeResult({
          title: `Anime.js Utility: ${action.fn}`,
          docUrl: 'https://animejs.com/documentation/utilities',
          imports: buildImportStatement(['utils'], 'animejs', false),
          code: `const result = ${callExpr};`,
          data: { result: output },
        });
      }

      if (action.kind === 'array') {
        const output =
          action.fn === 'randomPick'
            ? utils.randomPick(action.items)
            : utils.shuffle([...action.items]);
        return codeResult({
          title: `Anime.js Array Utility: ${action.fn}`,
          docUrl: `https://animejs.com/documentation/utilities/${action.fn === 'randomPick' ? 'random-pick' : 'shuffle'}`,
          imports: buildImportStatement([action.fn], 'animejs/utils', useSubpath),
          code: `const result = ${action.fn}(${JSON.stringify(action.items)});`,
          data: { result: output },
        });
      }

      if (action.kind === 'chain') {
        let chain: unknown = utils;
        const exprParts: string[] = ['utils'];
        for (const step of action.steps) {
          const fn = (chain as Record<string, (...a: number[]) => unknown>)[step.fn];
          if (typeof fn !== 'function') {
            return textResult(`Utility "${step.fn}" is not chainable in this sequence.`);
          }
          chain = fn(...step.args);
          exprParts.push(`${step.fn}(${step.args.join(', ')})`);
        }
        const evaluator = chain as (v: number) => unknown;
        const output = evaluator(action.inputValue);
        const chainExpr = exprParts.join('.');
        return codeResult({
          title: 'Anime.js Chainable Utility Function',
          docUrl: 'https://animejs.com/documentation/utilities/chain-able-utility-functions',
          imports: buildImportStatement(['utils'], 'animejs', false),
          code: `const transform = ${chainExpr};\nconst result = transform(${action.inputValue});`,
          data: { input: action.inputValue, result: output },
        });
      }

      // DOM & runtime utilities
      const fnName = action.fn;
      let imports: string;
      if (fnName === 'keepTime') {
        const needsAnimate = !action.callbackExpr || action.callbackExpr.includes('animate(');
        imports = buildImportStatement(needsAnimate ? ['animate', 'utils'] : ['utils'], 'animejs', false);
      } else {
        imports = buildImportStatement([fnName], 'animejs/utils', useSubpath);
      }

      let code = '';
      let docSlug = fnName.toLowerCase();
      switch (fnName) {
        case '$':
          docSlug = 'dollar-sign';
          code = `const elements = $(${JSON.stringify(action.target)});`;
          break;
        case 'get': {
          const prop = action.property ?? 'translateX';
          const unitArg = action.unit !== undefined ? `, ${JSON.stringify(action.unit)}` : '';
          code = `const value = get(${JSON.stringify(action.target)}, ${JSON.stringify(prop)}${unitArg});`;
          break;
        }
        case 'set':
          code = `set(${JSON.stringify(action.target)}, ${JSON.stringify(action.setProperties ?? { x: 100, opacity: 0.5 }, null, 2)});`;
          break;
        case 'cleanInlineStyles':
          docSlug = 'clean-inline-styles';
          code = `cleanInlineStyles(${JSON.stringify(action.target)});`;
          break;
        case 'remove':
          code = `remove(${JSON.stringify(action.target)});`;
          break;
        case 'sync':
          code = `sync(${action.callbackExpr ?? '() => {\n  // Synced with engine tick\n}'});`;
          break;
        case 'keepTime':
          docSlug = 'createtimekeeper';
          code = `const tracked = utils.keepTime(${action.callbackExpr ?? `() => animate(${JSON.stringify(action.target)}, { x: 200 })`});\nconst anim = tracked();`;
          break;
      }

      return codeResult({
        title: `Anime.js DOM/Runtime Utility: ${fnName}`,
        docUrl: `https://animejs.com/documentation/utilities/${docSlug}`,
        imports,
        code,
      });
    }
  );
}
