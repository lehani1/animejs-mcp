import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildImportStatement, codeResult, formatParamObject } from '../utils/format.js';

export function registerScopeTools(server: McpServer): void {
  server.registerTool(
    'anime_scope',
    {
      title: 'Anime.js Scope Builder (createScope)',
      description:
        'Generate createScope({ root, defaults, mediaQueries }) code for isolated DOM scoping, responsive animations, prefers-reduced-motion media queries, registerMethod(), addOnce(), keepTime(), and React cleanup.',
      inputSchema: {
        variableName: z.string().default('scope'),
        root: z.string().optional().describe('Root CSS selector or React ref expression (e.g. ".card" or "rootRef")'),
        rootIsExpression: z.boolean().default(false),
        defaults: z.record(z.string(), z.unknown()).optional().describe('Scoped default animation parameters'),
        mediaQueries: z
          .record(z.string(), z.string())
          .optional()
          .describe('Named media queries, e.g. { isSmall: "(max-width: 600px)", reduceMotion: "(prefers-reduced-motion: reduce)" }'),
        registeredMethods: z
          .array(
            z.object({
              name: z.string().min(1),
              body: z.string().describe('Method body inside register(name, fn), e.g. "(i) => { animate(...); }"'),
            })
          )
          .optional(),
        bodyCode: z
          .string()
          .default("animate('.box', { x: 150, duration: 800 });")
          .describe('Animation setup code run inside scope.add((self) => { ... })'),
        includeReactEffect: z.boolean().default(false).describe('Wrap in a React useEffect + useRef hook'),
        useSubpath: z.boolean().default(false),
      },
    },
    async (args) => {
      const scopeParams: Record<string, unknown> = {};
      const rawKeys = new Set<string>();
      if (args.root !== undefined) {
        scopeParams.root = args.root;
        if (args.rootIsExpression) rawKeys.add('root');
      } else if (args.includeReactEffect) {
        scopeParams.root = 'rootRef';
        rawKeys.add('root');
      }
      if (args.defaults !== undefined) scopeParams.defaults = args.defaults;
      if (args.mediaQueries !== undefined) scopeParams.mediaQueries = args.mediaQueries;

      const bodyLines: string[] = ['  if (!self) return;'];
      if (args.mediaQueries && Object.keys(args.mediaQueries).length > 0) {
        bodyLines.push('  const { matches } = self;');
      }
      bodyLines.push(
        ...args.bodyCode
          .split('\n')
          .map((l) => `  ${l}`)
      );
      if (args.registeredMethods?.length) {
        for (const m of args.registeredMethods) {
          bodyLines.push(`  self.add(${JSON.stringify(m.name)}, ${m.body});`);
        }
      }

      const paramsLiteral = Object.keys(scopeParams).length > 0 ? formatParamObject(scopeParams, rawKeys) : '{}';
      const scopeBlock = `const ${args.variableName} = createScope(${paramsLiteral}).add((self) => {\n${bodyLines.join('\n')}\n});`;

      const importsList = ['createScope'];
      if (args.bodyCode.includes('animate(')) importsList.push('animate');

      if (args.includeReactEffect) {
        const reactCode = [
          `import { useEffect, useRef } from 'react';`,
          buildImportStatement(importsList, 'animejs/scope', false),
          '',
          `export function AnimatedScope() {`,
          `  const rootRef = useRef(null);`,
          `  const scopeRef = useRef(null);`,
          '',
          `  useEffect(() => {`,
          `    const scope = ${scopeBlock.replace(`const ${args.variableName} = `, '')}`,
          `    scopeRef.current = scope;`,
          `    return () => scope.revert();`,
          `  }, []);`,
          '',
          `  return <div ref={rootRef}>{/* scoped children */}</div>;`,
          `}`,
        ].join('\n');

        return codeResult({
          title: 'Anime.js Scope in React (`createScope`)',
          docUrl: 'https://animejs.com/documentation/scope',
          imports: '',
          code: reactCode,
          notes: [
            'Call scope.revert() on unmount to clean up all animations, timers, and listeners created inside the scope.',
            'Use self.addOnce(() => ...) for one-time setup across media query changes, or self.keepTime(() => ...) to preserve playback position.',
          ],
        });
      }

      return codeResult({
        title: 'Anime.js Scope (`createScope`)',
        docUrl: 'https://animejs.com/documentation/scope',
        imports: buildImportStatement(importsList, 'animejs/scope', args.useSubpath && importsList.length === 1),
        code: `${scopeBlock}\n\n// Cleanup when unmounting or tearing down:\n// ${args.variableName}.revert();`,
      });
    }
  );
}
