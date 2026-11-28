import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { cubicBezier, eases, irregular, linear, spring, steps, waapi } from 'animejs';
import { z } from 'zod';
import { getEasingsCatalog } from '../data/loader.js';
import { PARAMETERIZED_EASE_FACTORIES, resolveEaseFunction } from '../utils/eases.js';
import { buildImportStatement, codeResult, textResult } from '../utils/format.js';

function sampleCurve(fn: (t: number) => number, samples: number): Array<{ t: number; y: number }> {
  const out: Array<{ t: number; y: number }> = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    out.push({ t: Number(t.toFixed(4)), y: Number(fn(t).toFixed(6)) });
  }
  return out;
}

const EasingActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('list'),
  }),
  z.object({
    kind: z.literal('builtin'),
    name: z.string().default('outExpo').describe('Built-in ease name, e.g. "outExpo", "inOutQuad", "out(3)", "outBack(1.7)"'),
    samples: z.number().int().min(2).max(50).default(10),
  }),
  z.object({
    kind: z.literal('cubicBezier'),
    x1: z.number().default(0.25),
    y1: z.number().default(0.1),
    x2: z.number().default(0.25),
    y2: z.number().default(1.0),
    samples: z.number().int().min(2).max(50).default(10),
  }),
  z.object({
    kind: z.literal('linear'),
    stops: z.array(z.union([z.number(), z.string()])).min(2).describe('Stops such as [0, "0.25 75%", 1]'),
    samples: z.number().int().min(2).max(50).default(10),
  }),
  z.object({
    kind: z.literal('steps'),
    count: z.number().int().min(1).default(5),
    fromStart: z.boolean().default(false),
    samples: z.number().int().min(2).max(50).default(10),
  }),
  z.object({
    kind: z.literal('irregular'),
    length: z.number().int().min(2).default(10),
    randomness: z.number().min(0).max(4).default(1),
    samples: z.number().int().min(2).max(50).default(10),
  }),
  z.object({
    kind: z.literal('spring'),
    mass: z.number().positive().optional(),
    stiffness: z.number().nonnegative().optional(),
    damping: z.number().nonnegative().optional(),
    velocity: z.number().optional(),
    bounce: z.number().min(-1).max(1).optional(),
    duration: z.number().positive().optional(),
    samples: z.number().int().min(2).max(50).default(12),
    convertToWaapi: z.boolean().default(true).describe('Also compute CSS linear() string via waapi.convertEase()'),
  }),
]);

function formatAnimatePlusEaseImports(easeSymbol: string, easeSubpath: string, useSubpath: boolean): string {
  if (!useSubpath) {
    return buildImportStatement(['animate', easeSymbol], 'animejs', false);
  }
  return `import { animate } from 'animejs/animation';\nimport { ${easeSymbol} } from '${easeSubpath}';`;
}

export function registerEasingsTools(server: McpServer): void {
  server.registerTool(
    'anime_easing',
    {
      title: 'Anime.js Easings & Spring Physics Lab',
      description:
        'List all built-in Anime.js v4 easings and spring presets, or evaluate/sample cubicBezier(), linear(), steps(), irregular(), built-in eases, and spring() physics using the real animejs runtime (including waapi.convertEase output).',
      inputSchema: {
        action: EasingActionSchema,
        useSubpath: z.boolean().default(false),
      },
    },
    async ({ action, useSubpath }) => {
      if (action.kind === 'list') {
        const catalog = getEasingsCatalog();
        const easeNames = Object.keys(eases);
        return textResult(
          `# Anime.js v4 Built-in Easings (${easeNames.length} functions)\n\nFunctions on \`eases\`:\n${easeNames.map((n) => `- \`${n}\``).join('\n')}\n\n## Official easings.json Categories\n\`\`\`json\n${JSON.stringify(Object.keys(catalog), null, 2)}\n\`\`\``
        );
      }

      if (action.kind === 'builtin') {
        const match = /^([A-Za-z]+)(?:\(([^)]*)\))?$/.exec(action.name.trim());
        const fnName = match?.[1] ?? action.name;
        const rawArgs = match?.[2]?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
        const fn = resolveEaseFunction(action.name);
        if (!fn) {
          return textResult(`Unknown built-in ease "${action.name}". Run action.kind="list" to see valid names.`);
        }
        const curve = sampleCurve(fn, action.samples);
        const waapiCss = waapi.convertEase(fn);
        const isFactory = PARAMETERIZED_EASE_FACTORIES.has(fnName);
        return codeResult({
          title: `Built-in Ease: ${action.name}`,
          docUrl: 'https://animejs.com/documentation/easings/built-in-eases',
          imports: buildImportStatement(['animate', 'eases'], 'animejs', false),
          code: `animate('.box', {\n  x: 250,\n  ease: ${JSON.stringify(action.name)},\n  // or: ease: eases.${fnName}${isFactory ? `(${rawArgs.join(', ')})` : ''},\n});`,
          data: {
            waapiLinearCss: waapiCss,
            curveSamples: curve,
          },
        });
      }

      if (action.kind === 'cubicBezier') {
        const fn = cubicBezier(action.x1, action.y1, action.x2, action.y2);
        return codeResult({
          title: 'Cubic Bezier Easing',
          docUrl: 'https://animejs.com/documentation/easings/cubic-bezier-easing',
          imports: formatAnimatePlusEaseImports('cubicBezier', 'animejs/easings/cubic-bezier', useSubpath),
          code: `const ease = cubicBezier(${action.x1}, ${action.y1}, ${action.x2}, ${action.y2});\nanimate('.box', { x: 250, ease });`,
          data: {
            curveSamples: sampleCurve(fn, action.samples),
          },
        });
      }

      if (action.kind === 'linear') {
        const fn = linear(...action.stops);
        return codeResult({
          title: 'Linear Piecewise Easing',
          docUrl: 'https://animejs.com/documentation/easings/linear-easing',
          imports: formatAnimatePlusEaseImports('linear', 'animejs/easings/linear', useSubpath),
          code: `const ease = linear(${action.stops.map((s) => JSON.stringify(s)).join(', ')});\nanimate('.box', { x: 250, ease });`,
          data: {
            curveSamples: sampleCurve(fn, action.samples),
          },
        });
      }

      if (action.kind === 'steps') {
        const fn = steps(action.count, action.fromStart);
        return codeResult({
          title: 'Steps Easing',
          docUrl: 'https://animejs.com/documentation/easings/steps-easing',
          imports: formatAnimatePlusEaseImports('steps', 'animejs/easings/steps', useSubpath),
          code: `const ease = steps(${action.count}, ${action.fromStart});\nanimate('.box', { x: 250, ease });`,
          data: {
            curveSamples: sampleCurve(fn, action.samples),
          },
        });
      }

      if (action.kind === 'irregular') {
        const fn = irregular(action.length, action.randomness);
        return codeResult({
          title: 'Irregular Easing',
          docUrl: 'https://animejs.com/documentation/easings/irregular-easing',
          imports: formatAnimatePlusEaseImports('irregular', 'animejs/easings/irregular', useSubpath),
          code: `const ease = irregular(${action.length}, ${action.randomness});\nanimate('.box', { x: 250, ease });`,
          data: {
            curveSamples: sampleCurve(fn, action.samples),
          },
        });
      }

      // spring
      const springParams: Record<string, number> = {};
      if (action.mass !== undefined) springParams.mass = action.mass;
      if (action.stiffness !== undefined) springParams.stiffness = action.stiffness;
      if (action.damping !== undefined) springParams.damping = action.damping;
      if (action.velocity !== undefined) springParams.velocity = action.velocity;
      if (action.bounce !== undefined) springParams.bounce = action.bounce;
      if (action.duration !== undefined) springParams.duration = action.duration;

      const s = spring(springParams);
      const curve = sampleCurve((t) => s.ease(t), action.samples);
      const waapiCss = action.convertToWaapi ? waapi.convertEase((t) => s.ease(t)) : undefined;

      return codeResult({
        title: 'Spring Physics Easing',
        docUrl: 'https://animejs.com/documentation/easings/spring',
        imports: formatAnimatePlusEaseImports('spring', 'animejs/easings/spring', useSubpath),
        code: `const ease = spring(${JSON.stringify(springParams, null, 2)});\nanimate('.box', { x: 250, ease });`,
        data: {
          computedPhysics: {
            mass: s.mass,
            stiffness: s.stiffness,
            damping: s.damping,
            velocity: s.velocity,
            bounce: s.bounce,
            perceivedDuration: s.duration,
            solverDurationMs: s.solverDuration,
            settlingDurationMs: s.settlingDuration,
          },
          waapiCssEasing: waapiCss,
          curveSamples: curve,
        },
      });
    }
  );
}
