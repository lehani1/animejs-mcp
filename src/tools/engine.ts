import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatJsValue } from '../utils/format.js';

export function registerEngineTools(server: McpServer): void {
  server.registerTool(
    'anime_engine',
    {
      title: 'Anime.js Global Engine Configuration',
      description:
        'Generate global engine configuration code (timeUnit: "ms"|"s", speed, fps, precision, pauseOnDocumentHidden, defaults, update/pause/resume, and manual rAF loop integration).',
      inputSchema: {
        timeUnit: z.enum(['ms', 's']).optional().describe('Global time unit ("ms" default or "s")'),
        speed: z.number().positive().optional().describe('Global playback speed multiplier'),
        fps: z.number().positive().optional().describe('Global frame rate cap'),
        precision: z.number().int().min(0).max(10).optional().describe('Decimal precision for rendered numbers (default 4)'),
        pauseOnDocumentHidden: z.boolean().optional().describe('Pause engine when browser tab loses visibility'),
        defaults: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Mutate engine.defaults (duration, ease, delay, loop, etc.)'),
        manualLoop: z.boolean().default(false).describe('Disable default main loop and drive engine.update() manually'),
        useSubpath: z.boolean().default(false),
      },
    },
    async (args) => {
      const lines: string[] = [];
      if (args.timeUnit !== undefined) lines.push(`engine.timeUnit = ${JSON.stringify(args.timeUnit)};`);
      if (args.speed !== undefined) lines.push(`engine.speed = ${args.speed};`);
      if (args.fps !== undefined) lines.push(`engine.fps = ${args.fps};`);
      if (args.precision !== undefined) lines.push(`engine.precision = ${args.precision};`);
      if (args.pauseOnDocumentHidden !== undefined) {
        lines.push(`engine.pauseOnDocumentHidden = ${args.pauseOnDocumentHidden};`);
      }
      if (args.defaults) {
        for (const [k, v] of Object.entries(args.defaults)) {
          lines.push(`engine.defaults.${k} = ${formatJsValue(v)};`);
        }
      }
      if (args.manualLoop) {
        lines.push('');
        lines.push('engine.useDefaultMainLoop = false;');
        lines.push('function tick() {');
        lines.push('  engine.update();');
        lines.push('  requestAnimationFrame(tick);');
        lines.push('}');
        lines.push('requestAnimationFrame(tick);');
      }
      if (lines.length === 0) {
        lines.push('// Inspect or control global engine:');
        lines.push('console.log(engine.timeUnit, engine.speed, engine.fps, engine.precision);');
        lines.push('// engine.pause(); engine.resume();');
      }

      return codeResult({
        title: 'Anime.js Engine Configuration (`engine`)',
        docUrl: 'https://animejs.com/documentation/engine',
        imports: buildImportStatement(['engine'], 'animejs/engine', args.useSubpath),
        code: lines.join('\n'),
      });
    }
  );
}
