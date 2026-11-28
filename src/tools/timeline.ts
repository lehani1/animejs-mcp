import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  buildImportStatement,
  codeResult,
  collectAnimeSymbols,
  formatJsValue,
  formatParamObject,
} from '../utils/format.js';

const TimelineStepSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('animation'),
    targets: z.string().describe('CSS selector or JS expression'),
    targetsIsExpression: z.boolean().default(false),
    params: z.record(z.string(), z.unknown()).describe('Animation parameters (properties, duration, ease, etc.)'),
    position: z.union([z.number(), z.string()]).optional().describe('Time position: number, "+=100", "-=50", "<", "<<", "*=.5", label, or stagger(...)'),
  }),
  z.object({
    kind: z.literal('timer'),
    params: z.record(z.string(), z.unknown()).describe('Timer parameters (duration, onUpdate, etc.)'),
    position: z.union([z.number(), z.string()]).optional(),
  }),
  z.object({
    kind: z.literal('set'),
    targets: z.string(),
    targetsIsExpression: z.boolean().default(false),
    params: z.record(z.string(), z.unknown()),
    position: z.union([z.number(), z.string()]).optional(),
  }),
  z.object({
    kind: z.literal('label'),
    name: z.string().min(1),
    position: z.union([z.number(), z.string()]).optional(),
  }),
  z.object({
    kind: z.literal('call'),
    callbackExpr: z.string().describe('Function expression, e.g. "() => console.log(\'cue\')"'),
    position: z.union([z.number(), z.string()]).optional(),
  }),
  z.object({
    kind: z.literal('sync'),
    instanceExpr: z.string().describe('WAAPIAnimation or Timeline expression to synchronize'),
    position: z.union([z.number(), z.string()]).optional(),
  }),
]);

interface ScheduledEntry {
  index: number;
  kind: string;
  label: string;
  startMs: number;
  durationMs: number;
  endMs: number;
  positionExpr: string | number;
}

function resolvePosition(
  pos: string | number | undefined,
  prevStart: number,
  prevEnd: number,
  totalEnd: number,
  labels: Map<string, number>
): number {
  if (pos === undefined) return totalEnd;
  if (typeof pos === 'number') return pos;
  const s = pos.trim();
  if (s === '<') return prevEnd;
  if (s === '<<') return prevStart;
  if (s.startsWith('<<+=')) return prevStart + Number(s.slice(4));
  if (s.startsWith('<<-=')) return prevStart - Number(s.slice(4));
  if (s.startsWith('<+=')) return prevEnd + Number(s.slice(3));
  if (s.startsWith('<-=')) return prevEnd - Number(s.slice(3));
  if (s.startsWith('+=')) return totalEnd + Number(s.slice(2));
  if (s.startsWith('-=')) return totalEnd - Number(s.slice(2));
  if (s.startsWith('*=')) return totalEnd * Number(s.slice(2));
  if (labels.has(s)) return labels.get(s)!;
  const labelOffset = /^(.*?)([+-])=(\d+(?:\.\d+)?)$/.exec(s);
  if (labelOffset && labelOffset[1] && labels.has(labelOffset[1])) {
    const base = labels.get(labelOffset[1])!;
    const delta = Number(labelOffset[3]);
    return labelOffset[2] === '+' ? base + delta : base - delta;
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : totalEnd;
}

export function registerTimelineTools(server: McpServer): void {
  server.registerTool(
    'anime_timeline',
    {
      title: 'Anime.js Timeline Builder & Schedule Resolver',
      description:
        'Generate createTimeline() sequences with add(), set(), label(), call(), sync(), defaults, playback settings, and resolve exact start/end timestamps for Anime.js v4 time positions (+=, -=, *=, <, <<, <<+=, labels).',
      inputSchema: {
        variableName: z.string().default('tl').describe('Variable name for the Timeline'),
        defaults: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Default parameters shared by timeline children (duration, ease, delay, etc.)'),
        playbackEase: z.string().optional(),
        loop: z.union([z.number().int().nonnegative(), z.boolean()]).optional(),
        loopDelay: z.number().nonnegative().optional(),
        alternate: z.boolean().optional(),
        reversed: z.boolean().optional(),
        autoplay: z.union([z.boolean(), z.string()]).optional(),
        frameRate: z.number().positive().optional(),
        playbackRate: z.number().positive().optional(),
        steps: z.array(TimelineStepSchema).min(1).describe('Ordered timeline operations'),
        useSubpath: z.boolean().default(false).describe('Import from "animejs/timeline" instead of "animejs"'),
      },
    },
    async (args) => {
      const tlParams: Record<string, unknown> = {};
      const tlRawKeys = new Set<string>();
      if (args.defaults) tlParams.defaults = args.defaults;
      if (args.playbackEase !== undefined) tlParams.playbackEase = args.playbackEase;
      if (args.loop !== undefined) tlParams.loop = args.loop;
      if (args.loopDelay !== undefined) tlParams.loopDelay = args.loopDelay;
      if (args.alternate !== undefined) tlParams.alternate = args.alternate;
      if (args.reversed !== undefined) tlParams.reversed = args.reversed;
      if (args.autoplay !== undefined) {
        tlParams.autoplay = args.autoplay;
        if (typeof args.autoplay === 'string') tlRawKeys.add('autoplay');
      }
      if (args.frameRate !== undefined) tlParams.frameRate = args.frameRate;
      if (args.playbackRate !== undefined) tlParams.playbackRate = args.playbackRate;

      const defaultDuration =
        typeof args.defaults?.duration === 'number' ? args.defaults.duration : 1000;

      const labels = new Map<string, number>();
      const schedule: ScheduledEntry[] = [];
      let prevStart = 0;
      let prevEnd = 0;
      let totalEnd = 0;

      const chainedLines: string[] = [];
      const importedSymbols = new Set<string>(['createTimeline']);
      collectAnimeSymbols(tlParams, importedSymbols);

      const ctorArg = Object.keys(tlParams).length > 0 ? formatParamObject(tlParams, tlRawKeys) : '';
      chainedLines.push(`const ${args.variableName} = createTimeline(${ctorArg})`);

      args.steps.forEach((step, idx) => {
        collectAnimeSymbols(step.position, importedSymbols);
        const posArg =
          step.position === undefined
            ? ''
            : typeof step.position === 'string' && step.position.includes('stagger(')
              ? `, ${step.position}`
              : `, ${formatJsValue(step.position)}`;

        const startMs = resolvePosition(step.position, prevStart, prevEnd, totalEnd, labels);
        let durationMs = 0;
        let labelStr: string = step.kind;

        switch (step.kind) {
          case 'animation': {
            collectAnimeSymbols(step.params, importedSymbols);
            const targetExpr = step.targetsIsExpression ? step.targets : formatJsValue(step.targets);
            chainedLines.push(`  .add(${targetExpr}, ${formatJsValue(step.params, 1, true)}${posArg})`);
            const d = typeof step.params.duration === 'number' ? step.params.duration : defaultDuration;
            const delay = typeof step.params.delay === 'number' ? step.params.delay : 0;
            durationMs = delay + d;
            labelStr = `animate(${step.targets})`;
            break;
          }
          case 'timer': {
            collectAnimeSymbols(step.params, importedSymbols);
            chainedLines.push(`  .add(${formatJsValue(step.params, 1, true)}${posArg})`);
            const d = typeof step.params.duration === 'number' ? step.params.duration : defaultDuration;
            const delay = typeof step.params.delay === 'number' ? step.params.delay : 0;
            durationMs = delay + d;
            labelStr = 'timer';
            break;
          }
          case 'set': {
            collectAnimeSymbols(step.params, importedSymbols);
            const targetExpr = step.targetsIsExpression ? step.targets : formatJsValue(step.targets);
            chainedLines.push(`  .set(${targetExpr}, ${formatJsValue(step.params, 1, true)}${posArg})`);
            labelStr = `set(${step.targets})`;
            break;
          }
          case 'label': {
            chainedLines.push(`  .label(${formatJsValue(step.name)}${posArg})`);
            labels.set(step.name, startMs);
            labelStr = `label("${step.name}")`;
            break;
          }
          case 'call': {
            chainedLines.push(`  .call(${step.callbackExpr}${posArg})`);
            labelStr = 'call()';
            break;
          }
          case 'sync': {
            chainedLines.push(`  .sync(${step.instanceExpr}${posArg})`);
            labelStr = `sync(${step.instanceExpr})`;
            break;
          }
        }

        const endMs = Math.max(startMs, startMs + durationMs);
        schedule.push({
          index: idx,
          kind: step.kind,
          label: labelStr,
          startMs,
          durationMs,
          endMs,
          positionExpr: step.position ?? 'end',
        });

        if (step.kind !== 'label') {
          prevStart = startMs;
          prevEnd = endMs;
        }
        totalEnd = Math.max(totalEnd, endMs);
      });

      chainedLines[chainedLines.length - 1] += ';';

      const rate = args.playbackRate ?? 1;
      const isInfinite = args.loop === true || args.loop === Infinity;
      const iterations = typeof args.loop === 'number' ? 1 + args.loop : isInfinite ? Infinity : 1;
      const loopDelay = args.loopDelay ?? 0;
      const effectiveTotal = isInfinite
        ? 'Infinity'
        : (iterations * totalEnd + Math.max(0, iterations - 1) * loopDelay) / rate;

      const imports =
        args.useSubpath && importedSymbols.size === 1
          ? buildImportStatement(['createTimeline'], 'animejs/timeline', true)
          : buildImportStatement([...importedSymbols], 'animejs', false);
      return codeResult({
        title: 'Anime.js Timeline (`createTimeline`)',
        docUrl: 'https://animejs.com/documentation/timeline',
        imports,
        code: chainedLines.join('\n'),
        data: {
          singleIterationDurationMs: totalEnd,
          estimatedTotalDurationMs: effectiveTotal,
          labels: Object.fromEntries(labels),
          schedule,
        },
      });
    }
  );
}
