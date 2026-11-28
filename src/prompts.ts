import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'create-animation',
    {
      title: 'Design an Anime.js v4 Animation',
      description: 'Guide for choosing between animate(), waapi.animate(), createTimeline(), createLayout(), or onScroll().',
      argsSchema: {
        goal: z.string().describe('What visual effect or interaction you want to animate'),
        framework: z.enum(['vanilla', 'react', 'threejs']).default('vanilla').describe('Target environment'),
      },
    },
    async ({ goal, framework }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Help me build an Anime.js v4 animation in ${framework} for: "${goal}".\n\nFollow these steps using the animejs-mcp tools:\n1. Call \`docs_search\` to check relevant Anime.js v4 features and constraints.\n2. Choose the right primitive (\`anime_animate\`, \`anime_waapi\`, \`anime_timeline\`, \`anime_layout\`, \`anime_scroll\`, \`anime_draggable\`, \`anime_svg\`, \`anime_text\`, or \`anime_threejs_adapter\`).\n3. If React, wrap setup in \`anime_scope\` (\`createScope\`) for automatic cleanup and reduced-motion media queries.\n4. Call \`anime_verify_snippet\` on the final TypeScript/JS code so it compiles cleanly against animejs@4.5.0.`,
          },
        },
      ],
    })
  );

  server.registerPrompt(
    'migrate-v3-to-v4',
    {
      title: 'Migrate Anime.js v3 Code to v4',
      description: 'Checklist and workflow to migrate legacy anime({...}) v3 snippets to v4 modular APIs.',
      argsSchema: {
        code: z.string().describe('Existing Anime.js v3 snippet to migrate'),
      },
    },
    async ({ code }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Migrate this Anime.js v3 snippet to Anime.js v4:\n\`\`\`js\n${code}\n\`\`\`\n\nKey v4 changes to verify with \`docs_search\` and \`anime_verify_snippet\`:\n- Replace default \`anime({ targets, ... })\` with \`import { animate, createTimeline, stagger } from 'animejs'\` and \`animate(targets, { ... })\`.\n- Replace \`easing\` with \`ease\`.\n- Replace \`direction: 'alternate' | 'reverse'\` with \`alternate: true\` / \`reversed: true\`.\n- Replace \`endDelay\` with \`loopDelay\`.\n- Replace \`anime.timeline()\` with \`createTimeline()\`, and \`anime.stagger()\` with \`stagger()\`.\n- Replace \`anime.setDashoffset\` / \`anime.path\` with \`svg.createDrawable()\` / \`svg.createMotionPath()\`.`,
          },
        },
      ],
    })
  );
}
