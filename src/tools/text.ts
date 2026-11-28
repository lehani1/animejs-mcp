import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatParamObject } from '../utils/format.js';

const TextActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('splitText'),
    target: z.string().default('p').describe('Text element selector or expression'),
    lines: z.union([z.boolean(), z.string(), z.record(z.string(), z.unknown())]).optional(),
    words: z.union([z.boolean(), z.string(), z.record(z.string(), z.unknown())]).optional(),
    chars: z.union([z.boolean(), z.string(), z.record(z.string(), z.unknown())]).optional(),
    accessible: z.boolean().optional(),
    includeSpaces: z.boolean().optional(),
    debug: z.boolean().optional(),
    animatePart: z.enum(['lines', 'words', 'chars']).default('chars'),
    animationProps: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    kind: z.literal('scrambleText'),
    target: z.string().default('.title'),
    text: z.string().optional().describe('Target final text (defaults to element textContent)'),
    chars: z
      .string()
      .optional()
      .describe('Named set ("lowercase","uppercase","numbers","symbols","braille","blocks","shades") or range ("A-Z")'),
    override: z.union([z.boolean(), z.string()]).optional(),
    ease: z.string().optional(),
    cursor: z.union([z.boolean(), z.number(), z.string()]).optional(),
    revealRate: z.number().positive().optional(),
    revealDelay: z.number().nonnegative().optional(),
    settleRate: z.number().positive().optional(),
    settleDuration: z.number().nonnegative().optional(),
    delay: z.number().nonnegative().optional(),
    duration: z.number().nonnegative().optional(),
    perturbation: z.number().nonnegative().optional(),
    from: z.union([z.number(), z.enum(['left', 'center', 'right', 'random', 'auto'])]).optional(),
    reversed: z.boolean().optional(),
    seed: z.number().optional(),
    onChange: z.string().optional(),
  }),
]);

export function registerTextTools(server: McpServer): void {
  server.registerTool(
    'anime_text',
    {
      title: 'Anime.js Text Tools (splitText & scrambleText)',
      description:
        'Generate splitText() (lines/words/chars splitting, wrap/clone/class templates, accessibility, addEffect()) or scrambleText() (cipher reveal with charsets, revealRate, settleDuration, perturbation, seed, cursor) code.',
      inputSchema: {
        action: TextActionSchema,
        useSubpath: z.boolean().default(false),
      },
    },
    async ({ action, useSubpath }) => {
      if (action.kind === 'splitText') {
        const params: Record<string, unknown> = {};
        if (action.lines !== undefined) params.lines = action.lines;
        if (action.words !== undefined) params.words = action.words;
        if (action.chars !== undefined) params.chars = action.chars;
        if (action.accessible !== undefined) params.accessible = action.accessible;
        if (action.includeSpaces !== undefined) params.includeSpaces = action.includeSpaces;
        if (action.debug !== undefined) params.debug = action.debug;

        const animProps = action.animationProps ?? {
          y: ['100%', '0%'],
          opacity: [0, 1],
          duration: 600,
          delay: 'stagger(30)',
        };
        const rawAnim = new Set<string>();
        if (typeof animProps.delay === 'string' && animProps.delay.includes('stagger(')) {
          rawAnim.add('delay');
        }

        const imports = useSubpath
          ? `${buildImportStatement(['splitText'], 'animejs/text', true)}\nimport { animate, stagger } from 'animejs';`
          : buildImportStatement(['animate', 'splitText', 'stagger'], 'animejs', false);

        const code = [
          `const splitter = splitText(${JSON.stringify(action.target)}, ${formatParamObject(params)});`,
          '',
          `splitter.addEffect(({ ${action.animatePart} }) => animate(${action.animatePart}, ${formatParamObject(animProps, rawAnim)}));`,
          `// Cleanup: splitter.revert();`,
        ].join('\n');

        return codeResult({
          title: 'Anime.js Split Text (`splitText`)',
          docUrl: 'https://animejs.com/documentation/text/splittext',
          imports,
          code,
        });
      }

      // scrambleText
      const params: Record<string, unknown> = {};
      const rawKeys = new Set<string>();
      const copyKeys = [
        'text',
        'chars',
        'override',
        'ease',
        'cursor',
        'revealRate',
        'revealDelay',
        'settleRate',
        'settleDuration',
        'delay',
        'duration',
        'perturbation',
        'from',
        'reversed',
        'seed',
      ] as const;
      for (const k of copyKeys) {
        if (action[k] !== undefined) params[k] = action[k];
      }
      if (action.onChange !== undefined) {
        params.onChange = action.onChange;
        rawKeys.add('onChange');
      }

      const imports = useSubpath
        ? `import { animate } from 'animejs/animation';\n${buildImportStatement(['scrambleText'], 'animejs/text', true)}`
        : buildImportStatement(['animate', 'scrambleText'], 'animejs', false);

      return codeResult({
        title: 'Anime.js Scramble Text (`scrambleText`)',
        docUrl: 'https://animejs.com/documentation/text/scrambletext',
        imports,
        code: `const anim = animate(${JSON.stringify(action.target)}, {\n  innerHTML: scrambleText(${formatParamObject(params, rawKeys, 1)}),\n});`,
        notes: [
          'In Anime.js v4, scrambleText(params) returns a function-based tween value and must be assigned to the innerHTML property inside animate().',
        ],
      });
    }
  );
}
