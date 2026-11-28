import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  buildImportStatement,
  codeResult,
  collectAnimeSymbols,
  formatJsValue,
  formatParamObject,
  isRawJsExpression,
} from '../utils/format.js';

const RawOrValueSchema = z.union([
  z.number(),
  z.string(),
  z.boolean(),
  z.array(z.union([z.number(), z.string(), z.record(z.string(), z.unknown())])),
  z.record(z.string(), z.unknown()),
]);

export function registerAnimationTools(server: McpServer): void {
  server.registerTool(
    'anime_animate',
    {
      title: 'Anime.js Animation Builder (animate)',
      description:
        'Generate Anime.js v4 animate(targets, parameters) code supporting CSS properties, CSS transforms, CSS variables, JS objects, HTML/SVG attributes, tween value types (from/to/fromTo, relative +=/-=/*=, unit conversion, colors, function-based/stagger), keyframes (tween, duration, percentage), playback settings, composition, modifiers, callbacks, and control methods.',
      inputSchema: {
        targets: z
          .union([z.string(), z.array(z.string())])
          .describe('CSS selector, target variable expression (when isExpression=true), or array of selectors'),
        targetsIsExpression: z
          .boolean()
          .default(false)
          .describe('Treat targets as a raw JS expression (e.g. "stateObj" or "[el1, el2]") instead of string literal'),
        properties: z
          .record(z.string(), RawOrValueSchema)
          .default({})
          .describe(
            'Animatable properties map: e.g. { x: 250, rotate: "1turn", opacity: [0, 1], backgroundColor: "#FF4B4B", "--scale": 1.2 }'
          ),
        keyframes: z
          .union([
            z.array(z.record(z.string(), RawOrValueSchema)),
            z.record(z.string(), z.record(z.string(), RawOrValueSchema)),
          ])
          .optional()
          .describe('Duration-based array keyframes OR percentage-based object keyframes (e.g. { "0%": {...}, "100%": {...} })'),
        duration: z.union([z.number(), z.string()]).optional().describe('Duration in ms or function expression'),
        delay: z.union([z.number(), z.string()]).optional().describe('Delay in ms or stagger(...) / function expression'),
        ease: z.string().optional().describe('Easing name (e.g. "outExpo", "inOutQuad") or expression (e.g. "spring({ bounce: 0.4 })")'),
        playbackEase: z.string().optional().describe('Overall playback easing applied across keyframes/loops'),
        composition: z.enum(['none', 'replace', 'blend']).optional().describe('Tween composition mode when overlapping'),
        modifier: z.string().optional().describe('JS modifier function expression, e.g. "utils.round(0)" or "(v) => Math.round(v)"'),
        loop: z.union([z.number().int().nonnegative(), z.boolean()]).optional(),
        loopDelay: z.number().nonnegative().optional(),
        alternate: z.boolean().optional(),
        reversed: z.boolean().optional(),
        autoplay: z.union([z.boolean(), z.string()]).optional(),
        frameRate: z.number().positive().optional(),
        playbackRate: z.number().positive().optional(),
        persist: z.boolean().optional().describe('Keep animation active in WAAPI/cache after completion'),
        callbacks: z
          .object({
            onBegin: z.string().optional(),
            onBeforeUpdate: z.string().optional(),
            onUpdate: z.string().optional(),
            onRender: z.string().optional(),
            onLoop: z.string().optional(),
            onPause: z.string().optional(),
            onComplete: z.string().optional(),
          })
          .optional(),
        assignToVar: z.string().optional().describe('Optional variable name to assign the JSAnimation instance'),
        useSubpath: z.boolean().default(false).describe('Import from "animejs/animation" instead of "animejs"'),
      },
    },
    async (args) => {
      const params: Record<string, unknown> = { ...args.properties };
      const rawKeys = new Set<string>();
      const importedSymbols = new Set<string>(['animate']);

      collectAnimeSymbols(args.properties, importedSymbols);

      for (const [k, v] of Object.entries(args.properties)) {
        if (isRawJsExpression(v)) {
          rawKeys.add(k);
        }
      }

      if (args.keyframes !== undefined) {
        params.keyframes = args.keyframes;
        collectAnimeSymbols(args.keyframes, importedSymbols);
      }
      if (args.duration !== undefined) {
        params.duration = args.duration;
        collectAnimeSymbols(args.duration, importedSymbols);
        if (typeof args.duration === 'string') rawKeys.add('duration');
      }
      if (args.delay !== undefined) {
        params.delay = args.delay;
        collectAnimeSymbols(args.delay, importedSymbols);
        if (typeof args.delay === 'string') rawKeys.add('delay');
      }
      if (args.ease !== undefined) {
        params.ease = args.ease;
        collectAnimeSymbols(args.ease, importedSymbols);
        if (isRawJsExpression(args.ease)) {
          rawKeys.add('ease');
        }
      }
      if (args.playbackEase !== undefined) {
        params.playbackEase = args.playbackEase;
        collectAnimeSymbols(args.playbackEase, importedSymbols);
        if (isRawJsExpression(args.playbackEase)) {
          rawKeys.add('playbackEase');
        }
      }
      if (args.composition !== undefined) params.composition = args.composition;
      if (args.modifier !== undefined) {
        params.modifier = args.modifier;
        collectAnimeSymbols(args.modifier, importedSymbols);
        rawKeys.add('modifier');
      }
      if (args.loop !== undefined) params.loop = args.loop;
      if (args.loopDelay !== undefined) params.loopDelay = args.loopDelay;
      if (args.alternate !== undefined) params.alternate = args.alternate;
      if (args.reversed !== undefined) params.reversed = args.reversed;
      if (args.autoplay !== undefined) {
        params.autoplay = args.autoplay;
        if (typeof args.autoplay === 'string') rawKeys.add('autoplay');
      }
      if (args.frameRate !== undefined) params.frameRate = args.frameRate;
      if (args.playbackRate !== undefined) params.playbackRate = args.playbackRate;
      if (args.persist !== undefined) params.persist = args.persist;

      if (args.callbacks) {
        for (const [k, expr] of Object.entries(args.callbacks)) {
          if (expr) {
            params[k] = expr;
            rawKeys.add(k);
          }
        }
      }

      const targetLiteral = args.targetsIsExpression && typeof args.targets === 'string'
        ? args.targets
        : formatJsValue(args.targets);

      const imports = args.useSubpath && importedSymbols.size === 1
        ? buildImportStatement(['animate'], 'animejs/animation', true)
        : buildImportStatement([...importedSymbols], 'animejs', false);

      const call = `animate(${targetLiteral}, ${formatParamObject(params, rawKeys)});`;
      const code = args.assignToVar ? `const ${args.assignToVar} = ${call}` : call;

      return codeResult({
        title: 'Anime.js Animation (`animate`)',
        docUrl: 'https://animejs.com/documentation/animation',
        imports,
        code,
        notes: [
          'In Anime.js v4, targets are the first positional argument: animate(targets, parameters).',
          'Use "ease" (not v3 "easing"), "loopDelay" (not "endDelay"), and "alternate: true" / "reversed: true".',
        ],
      });
    }
  );
}
