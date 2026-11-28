import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatParamObject } from '../utils/format.js';

const ThresholdSchema = z.union([
  z.string().describe('e.g. "bottom top", "center", "top+=100 bottom"'),
  z.number(),
  z.object({
    target: z.union([z.string(), z.number()]).optional(),
    container: z.union([z.string(), z.number()]).optional(),
  }),
]);

export function registerScrollTools(server: McpServer): void {
  server.registerTool(
    'anime_scroll',
    {
      title: 'Anime.js Scroll Observer Builder (onScroll)',
      description:
        'Generate onScroll(parameters) configurations for scroll-triggered or scroll-scrubbed animations (container, target, axis, repeat, debug, enter/leave thresholds, sync modes: method-names, playback progress, smooth/eased scrub, callbacks, link()).',
      inputSchema: {
        target: z.string().optional().describe('Observed element CSS selector (defaults to animation targets when used in autoplay)'),
        container: z.string().optional().describe('Scroll container selector (defaults to viewport/window)'),
        axis: z.enum(['x', 'y']).default('y'),
        enter: ThresholdSchema.optional().describe('Enter threshold (e.g. "bottom top", { target: "top", container: "bottom" })'),
        leave: ThresholdSchema.optional().describe('Leave threshold (e.g. "top bottom", { target: "bottom", container: "top" })'),
        sync: z
          .union([
            z.boolean(),
            z.number().min(0).max(1),
            z.string(),
          ])
          .optional()
          .describe('true (scrub 1:1), number (smooth factor 0-1), ease string (eased scrub), or method names like "play pause" / "play reverse"'),
        repeat: z.boolean().optional(),
        debug: z.boolean().optional(),
        callbacks: z
          .object({
            onEnter: z.string().optional(),
            onEnterForward: z.string().optional(),
            onEnterBackward: z.string().optional(),
            onLeave: z.string().optional(),
            onLeaveForward: z.string().optional(),
            onLeaveBackward: z.string().optional(),
            onUpdate: z.string().optional(),
            onSyncComplete: z.string().optional(),
            onResize: z.string().optional(),
          })
          .optional(),
        attachToAnimation: z
          .object({
            targets: z.string(),
            properties: z.record(z.string(), z.unknown()),
          })
          .optional()
          .describe('Attach directly via animate(targets, { ..., autoplay: onScroll(...) })'),
        useSubpath: z.boolean().default(false),
      },
    },
    async (args) => {
      const scrollParams: Record<string, unknown> = {};
      const rawKeys = new Set<string>();

      if (args.target !== undefined) scrollParams.target = args.target;
      if (args.container !== undefined) scrollParams.container = args.container;
      if (args.axis !== 'y') scrollParams.axis = args.axis;
      if (args.enter !== undefined) scrollParams.enter = args.enter;
      if (args.leave !== undefined) scrollParams.leave = args.leave;
      if (args.sync !== undefined) scrollParams.sync = args.sync;
      if (args.repeat !== undefined) scrollParams.repeat = args.repeat;
      if (args.debug !== undefined) scrollParams.debug = args.debug;

      if (args.callbacks) {
        for (const [k, expr] of Object.entries(args.callbacks)) {
          if (expr) {
            scrollParams[k] = expr;
            rawKeys.add(k);
          }
        }
      }

      const scrollCall = `onScroll(${formatParamObject(scrollParams, rawKeys)})`;
      if (args.attachToAnimation) {
        const animParams = {
          ...args.attachToAnimation.properties,
          autoplay: scrollCall,
        };
        const animRaw = new Set(['autoplay']);
        return codeResult({
          title: 'Anime.js Scroll-Synced Animation (`onScroll`)',
          docUrl: 'https://animejs.com/documentation/events/onscroll',
          imports: buildImportStatement(['animate', 'onScroll'], 'animejs', false),
          code: `animate(${JSON.stringify(args.attachToAnimation.targets)}, ${formatParamObject(animParams, animRaw)});`,
        });
      }

      return codeResult({
        title: 'Anime.js ScrollObserver (`onScroll`)',
        docUrl: 'https://animejs.com/documentation/events/onscroll',
        imports: buildImportStatement(['onScroll'], 'animejs/events', args.useSubpath),
        code: `const observer = ${scrollCall};\n// Link later: observer.link(animationOrTimeline);\n// Refresh on DOM changes: observer.refresh();\n// Cleanup: observer.revert();`,
      });
    }
  );
}
