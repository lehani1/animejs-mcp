import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatParamObject } from '../utils/format.js';

export function registerLayoutTools(server: McpServer): void {
  server.registerTool(
    'anime_layout',
    {
      title: 'Anime.js Auto-Layout Builder (createLayout)',
      description:
        'Generate createLayout(root, params) FLIP auto-layout animations (display changes, DOM order changes, enter/leave states, swap-parent transitions, modal dialogs, data-layout-id, properties, stagger, and common auto-layout gotcha checks).',
      inputSchema: {
        variableName: z.string().default('layout'),
        root: z.string().default('#layout-root').describe('Root container selector'),
        children: z.union([z.string(), z.array(z.string())]).optional().describe('Child selectors to animate'),
        properties: z
          .array(z.string())
          .optional()
          .describe('Extra CSS properties to record and animate (e.g. ["backgroundColor", "borderRadius"])'),
        duration: z.number().nonnegative().optional(),
        delay: z.union([z.number(), z.string()]).optional(),
        ease: z.string().optional(),
        enterFrom: z.record(z.string(), z.unknown()).optional().describe('Initial state for entering elements'),
        leaveTo: z.record(z.string(), z.unknown()).optional().describe('Target state for leaving elements'),
        swapAt: z.record(z.string(), z.unknown()).optional().describe('Mid-transition state for non-targeted descendants'),
        pattern: z
          .enum(['update-callback', 'record-animate', 'enter-exit', 'swap-parent', 'modal-dialog'])
          .default('update-callback')
          .describe('Layout usage pattern'),
        domMutationSnippet: z
          .string()
          .default("root.classList.toggle('is-expanded');")
          .describe('DOM change performed between snapshots'),
        useSubpath: z.boolean().default(false),
      },
    },
    async (args) => {
      const params: Record<string, unknown> = {};
      const rawKeys = new Set<string>();
      const symbols = new Set<string>(['createLayout']);

      if (args.children !== undefined) params.children = args.children;
      if (args.properties !== undefined) params.properties = args.properties;
      if (args.duration !== undefined) params.duration = args.duration;
      if (args.delay !== undefined) {
        params.delay = args.delay;
        if (typeof args.delay === 'string') {
          rawKeys.add('delay');
          if (args.delay.includes('stagger(')) symbols.add('stagger');
        }
      }
      if (args.ease !== undefined) params.ease = args.ease;
      if (args.enterFrom !== undefined) params.enterFrom = args.enterFrom;
      if (args.leaveTo !== undefined) params.leaveTo = args.leaveTo;
      if (args.swapAt !== undefined) params.swapAt = args.swapAt;

      const ctor = `const ${args.variableName} = createLayout(${JSON.stringify(args.root)}, ${formatParamObject(params, rawKeys)});`;
      const lines: string[] = [ctor, ''];

      switch (args.pattern) {
        case 'update-callback':
          lines.push(`${args.variableName}.update(({ root }) => {\n  ${args.domMutationSnippet}\n});`);
          break;
        case 'record-animate':
          lines.push(`const root = ${args.variableName}.root;`);
          lines.push(`${args.variableName}.record();`);
          lines.push(args.domMutationSnippet);
          lines.push(`${args.variableName}.animate();`);
          break;
        case 'enter-exit':
          lines.push(
            `${args.variableName}.update(({ root }) => {\n  // Insert elements (animated from enterFrom) or remove elements (animated to leaveTo)\n  ${args.domMutationSnippet}\n});`
          );
          break;
        case 'swap-parent':
          lines.push(
            `// Give matching elements identical data-layout-id attributes or move the same node across containers:\n${args.variableName}.update(({ root }) => {\n  ${args.domMutationSnippet}\n});`
          );
          break;
        case 'modal-dialog':
          lines.push(
            `// Works seamlessly with native <dialog>.showModal() / close():\n${args.variableName}.update(({ root }) => {\n  ${args.domMutationSnippet}\n});`
          );
          break;
      }

      const notes = [
        'Use data-layout-id="..." on elements that are replaced or moved between separate DOM nodes so createLayout matches them across snapshots.',
      ];
      if (args.children && !args.swapAt) {
        notes.push(
          'Gotcha check: Non-targeted descendants whose parent changes size fade to opacity 0 at 50% progress by default. Add them to "children" or pass swapAt: { opacity: 1 } to keep them visible.'
        );
      }

      return codeResult({
        title: `Anime.js Auto-Layout (${args.pattern})`,
        docUrl: 'https://animejs.com/documentation/layout',
        imports: buildImportStatement([...symbols], 'animejs/layout', args.useSubpath && symbols.size === 1),
        code: lines.join('\n'),
        notes,
      });
    }
  );
}
