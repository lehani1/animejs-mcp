import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatParamObject } from '../utils/format.js';

const TIMER_METHODS = [
  'play',
  'reverse',
  'pause',
  'restart',
  'alternate',
  'resume',
  'complete',
  'reset',
  'cancel',
  'revert',
  'seek',
  'stretch',
] as const;

export function registerTimerTools(server: McpServer): void {
  server.registerTool(
    'anime_timer',
    {
      title: 'Anime.js Timer Builder & Simulator',
      description:
        'Generate createTimer() code covering playback settings (duration, delay, loop, loopDelay, alternate, reversed, autoplay, frameRate, playbackRate), callbacks, methods, and calculate exact total timing.',
      inputSchema: {
        variableName: z.string().default('timer').describe('JS variable name for the Timer instance'),
        duration: z.number().nonnegative().default(1000).describe('Duration of one iteration in ms (or engine.timeUnit)'),
        delay: z.number().nonnegative().default(0).describe('Initial delay before timer starts'),
        loop: z.union([z.number().int().nonnegative(), z.boolean()]).default(0).describe('Additional loop count or true for infinite'),
        loopDelay: z.number().nonnegative().default(0).describe('Pause duration between loops'),
        alternate: z.boolean().default(false).describe('Alternate direction on each loop'),
        reversed: z.boolean().default(false).describe('Start in reversed direction'),
        autoplay: z.union([z.boolean(), z.string()]).default(true).describe('Boolean or ScrollObserver expression'),
        frameRate: z.number().positive().optional().describe('Target FPS cap (e.g. 30, 60)'),
        playbackRate: z.number().positive().optional().describe('Playback speed multiplier (1 = normal)'),
        callbacks: z
          .object({
            onBegin: z.string().optional(),
            onUpdate: z.string().optional(),
            onLoop: z.string().optional(),
            onPause: z.string().optional(),
            onComplete: z.string().optional(),
          })
          .optional()
          .describe('JS callback expressions (e.g. "(self) => console.log(self.currentTime)")'),
        methodsToCall: z
          .array(
            z.object({
              method: z.enum(TIMER_METHODS),
              args: z.array(z.union([z.number(), z.boolean()])).optional(),
            })
          )
          .optional()
          .describe('Optional control method calls to append'),
        awaitCompletion: z.boolean().default(false).describe('Append timer.then(() => ...) promise chaining'),
        useSubpath: z.boolean().default(false).describe('Import from "animejs/timer" instead of "animejs"'),
      },
    },
    async (args) => {
      const params: Record<string, unknown> = {
        duration: args.duration,
      };
      const rawKeys = new Set<string>();

      if (args.delay !== 0) params.delay = args.delay;
      if (args.loop !== 0 && args.loop !== false) params.loop = args.loop;
      if (args.loopDelay !== 0) params.loopDelay = args.loopDelay;
      if (args.alternate) params.alternate = true;
      if (args.reversed) params.reversed = true;
      if (args.autoplay !== true) {
        params.autoplay = args.autoplay;
        if (typeof args.autoplay === 'string') rawKeys.add('autoplay');
      }
      if (args.frameRate !== undefined) params.frameRate = args.frameRate;
      if (args.playbackRate !== undefined) params.playbackRate = args.playbackRate;

      if (args.callbacks) {
        for (const [k, expr] of Object.entries(args.callbacks)) {
          if (expr) {
            params[k] = expr;
            rawKeys.add(k);
          }
        }
      }

      const imports = buildImportStatement(['createTimer'], 'animejs/timer', args.useSubpath);
      const lines = [`const ${args.variableName} = createTimer(${formatParamObject(params, rawKeys)});`];

      if (args.methodsToCall?.length) {
        lines.push('');
        for (const call of args.methodsToCall) {
          const formattedArgs = call.args?.map((a) => JSON.stringify(a)).join(', ') ?? '';
          lines.push(`${args.variableName}.${call.method}(${formattedArgs});`);
        }
      }

      if (args.awaitCompletion) {
        lines.push('');
        lines.push(`${args.variableName}.then(() => {\n  console.log('Timer completed');\n});`);
      }

      const rate = args.playbackRate ?? 1;
      const isInfinite = args.loop === true || args.loop === Infinity;
      const iterations = typeof args.loop === 'number' ? 1 + args.loop : isInfinite ? Infinity : args.loop ? Infinity : 1;
      const totalUnscaled = isInfinite
        ? null
        : args.delay + iterations * args.duration + Math.max(0, iterations - 1) * args.loopDelay;
      const effectiveDuration = totalUnscaled === null ? null : totalUnscaled / rate;

      return codeResult({
        title: 'Anime.js Timer (`createTimer`)',
        docUrl: 'https://animejs.com/documentation/timer',
        imports,
        code: lines.join('\n'),
        data: {
          iterations: isInfinite ? 'Infinity' : iterations,
          singleIterationDuration: args.duration,
          delay: args.delay,
          loopDelay: args.loopDelay,
          playbackRate: rate,
          totalDuration: effectiveDuration === null ? 'Infinity' : effectiveDuration,
        },
      });
    }
  );
}
