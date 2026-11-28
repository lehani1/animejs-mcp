import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  buildImportStatement,
  codeResult,
  collectAnimeSymbols,
  formatJsValue,
  formatParamObject,
} from '../utils/format.js';

const AxisSchema = z.union([
  z.boolean(),
  z.object({
    mapTo: z.string().optional().describe('Map axis drag value to another CSS/transform property'),
    modifier: z.string().optional().describe('Value modifier expression, e.g. "utils.snap(20)"'),
    composition: z.enum(['none', 'replace', 'blend']).optional(),
    snap: z.union([z.number(), z.array(z.number()), z.string()]).optional(),
  }),
]);

export function registerDraggableTools(server: McpServer): void {
  server.registerTool(
    'anime_draggable',
    {
      title: 'Anime.js Draggable Builder (createDraggable)',
      description:
        'Generate createDraggable(target, parameters) code with x/y axis mapping, snap, modifier, container bounds, containerPadding, friction, release physics (mass, stiffness, damping, releaseEase), velocity limits, thresholds, cursor, callbacks, and methods.',
      inputSchema: {
        variableName: z.string().default('draggable'),
        target: z.string().describe('CSS selector or DOM element expression'),
        targetIsExpression: z.boolean().default(false),
        trigger: z.string().optional().describe('Optional drag handle selector if different from target'),
        container: z
          .union([z.string(), z.tuple([z.number(), z.number(), z.number(), z.number()])])
          .optional()
          .describe('Container selector or [top, right, bottom, left] bounds'),
        containerPadding: z.union([z.number(), z.array(z.number())]).optional(),
        containerFriction: z.number().min(0).max(1).optional(),
        releaseContainerFriction: z.number().min(0).max(1).optional(),
        x: AxisSchema.optional(),
        y: AxisSchema.optional(),
        snap: z.union([z.number(), z.array(z.number()), z.string()]).optional(),
        modifier: z.string().optional(),
        dragSpeed: z.number().positive().optional(),
        dragThreshold: z
          .union([z.number(), z.object({ mouse: z.number(), touch: z.number() })])
          .optional(),
        scrollSpeed: z.number().positive().optional(),
        scrollThreshold: z.number().nonnegative().optional(),
        minVelocity: z.number().nonnegative().optional(),
        maxVelocity: z.number().positive().optional(),
        velocityMultiplier: z.number().positive().optional(),
        releaseMass: z.number().positive().optional(),
        releaseStiffness: z.number().nonnegative().optional(),
        releaseDamping: z.number().nonnegative().optional(),
        releaseEase: z.string().optional(),
        cursor: z
          .union([z.boolean(), z.object({ onHover: z.string().optional(), onGrab: z.string().optional() })])
          .optional(),
        callbacks: z
          .object({
            onGrab: z.string().optional(),
            onDrag: z.string().optional(),
            onUpdate: z.string().optional(),
            onRelease: z.string().optional(),
            onSnap: z.string().optional(),
            onSettle: z.string().optional(),
            onResize: z.string().optional(),
            onAfterResize: z.string().optional(),
          })
          .optional(),
        useSubpath: z.boolean().default(false),
      },
    },
    async (args) => {
      const params: Record<string, unknown> = {};
      const rawKeys = new Set<string>();

      const assignAxis = (key: 'x' | 'y', val: z.infer<typeof AxisSchema> | undefined) => {
        if (val === undefined) return;
        if (typeof val === 'boolean') {
          params[key] = val;
        } else {
          const axisObj: Record<string, unknown> = { ...val };
          params[key] = axisObj;
        }
      };

      assignAxis('x', args.x);
      assignAxis('y', args.y);
      if (args.trigger !== undefined) params.trigger = args.trigger;
      if (args.container !== undefined) params.container = args.container;
      if (args.containerPadding !== undefined) params.containerPadding = args.containerPadding;
      if (args.containerFriction !== undefined) params.containerFriction = args.containerFriction;
      if (args.releaseContainerFriction !== undefined) params.releaseContainerFriction = args.releaseContainerFriction;
      if (args.snap !== undefined) {
        params.snap = args.snap;
        if (typeof args.snap === 'string') rawKeys.add('snap');
      }
      if (args.modifier !== undefined) {
        params.modifier = args.modifier;
        rawKeys.add('modifier');
      }
      if (args.dragSpeed !== undefined) params.dragSpeed = args.dragSpeed;
      if (args.dragThreshold !== undefined) params.dragThreshold = args.dragThreshold;
      if (args.scrollSpeed !== undefined) params.scrollSpeed = args.scrollSpeed;
      if (args.scrollThreshold !== undefined) params.scrollThreshold = args.scrollThreshold;
      if (args.minVelocity !== undefined) params.minVelocity = args.minVelocity;
      if (args.maxVelocity !== undefined) params.maxVelocity = args.maxVelocity;
      if (args.velocityMultiplier !== undefined) params.velocityMultiplier = args.velocityMultiplier;
      if (args.releaseMass !== undefined) params.releaseMass = args.releaseMass;
      if (args.releaseStiffness !== undefined) params.releaseStiffness = args.releaseStiffness;
      if (args.releaseDamping !== undefined) params.releaseDamping = args.releaseDamping;
      if (args.releaseEase !== undefined) params.releaseEase = args.releaseEase;
      if (args.cursor !== undefined) params.cursor = args.cursor;

      if (args.callbacks) {
        for (const [k, expr] of Object.entries(args.callbacks)) {
          if (expr) {
            params[k] = expr;
            rawKeys.add(k);
          }
        }
      }

      const targetExpr = args.targetIsExpression ? args.target : formatJsValue(args.target);
      const importedSymbols = new Set<string>(['createDraggable']);
      collectAnimeSymbols(params, importedSymbols);
      const imports =
        args.useSubpath && importedSymbols.size === 1
          ? buildImportStatement(['createDraggable'], 'animejs/draggable', true)
          : buildImportStatement([...importedSymbols], 'animejs', false);
      const code = `const ${args.variableName} = createDraggable(${targetExpr}, ${formatParamObject(params, rawKeys)});`;

      return codeResult({
        title: 'Anime.js Draggable (`createDraggable`)',
        docUrl: 'https://animejs.com/documentation/draggable',
        imports,
        code,
        notes: [
          'Available methods: disable(), enable(), setX(x, mute), setY(y, mute), animateInView(duration, gap), scrollInView(duration, gap), stop(), reset(), revert(), refresh().',
        ],
      });
    }
  );
}
