import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { codeResult, formatParamObject } from '../utils/format.js';

export function registerAdaptersTools(server: McpServer): void {
  server.registerTool(
    'anime_threejs_adapter',
    {
      title: 'Anime.js Three.js Adapter Generator',
      description:
        'Generate Anime.js v4 Three.js adapter code for animating Object3D properties, transforms (x/y/z, rotateX/Y/Z in degrees, scaleX/Y/Z), materials & shader uniforms, and InstancedMesh/BatchedMesh via "animejs/adapters/three".',
      inputSchema: {
        mode: z
          .enum(['object-transforms', 'materials-uniforms', 'instanced-mesh', 'timeline'])
          .default('object-transforms')
          .describe('Three.js animation pattern'),
        targetVar: z.string().default('mesh').describe('Three.js Object3D / Mesh / InstancedMesh variable name'),
        properties: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Properties to animate (e.g. { x: 100, rotateY: 360, opacity: 0.5, uTint: "#0080ff" })'),
        duration: z.number().nonnegative().default(500),
        ease: z.string().default('inOutSine'),
      },
    },
    async (args) => {
      const importLines = [
        `import { animate${args.mode === 'timeline' ? ', createTimeline' : ''}${args.mode === 'instanced-mesh' ? ', stagger' : ''} } from 'animejs';`,
      ];
      if (args.mode === 'instanced-mesh') {
        importLines.push(`import { getInstances } from 'animejs/adapters/three';`);
      } else {
        importLines.push(`import 'animejs/adapters/three';`);
      }

      const props = args.properties ?? {
        x: 100,
        y: 50,
        rotateY: 60,
        opacity: 0.5,
      };

      let code = '';
      if (args.mode === 'object-transforms' || args.mode === 'materials-uniforms') {
        code = `animate(${args.targetVar}, ${formatParamObject({
          ...props,
          duration: args.duration,
          ease: args.ease,
        })});`;
      } else if (args.mode === 'instanced-mesh') {
        const instanceProps = args.properties ?? {
          x: 100,
          scale: 2,
          delay: 'stagger(20)',
        };
        code = [
          `const instances = getInstances(${args.targetVar});`,
          `animate(instances, ${formatParamObject({
            ...instanceProps,
            duration: args.duration,
            ease: args.ease,
          })});`,
        ].join('\n');
      } else {
        code = [
          `const tl = createTimeline({ defaults: { duration: ${args.duration}, ease: ${JSON.stringify(args.ease)} } })`,
          `  .add(${args.targetVar}, ${formatParamObject(props)});`,
        ].join('\n');
      }

      return codeResult({
        title: `Anime.js Three.js Adapter (${args.mode})`,
        docUrl: 'https://animejs.com/documentation/adapters/threejs-adapter',
        imports: importLines.join('\n'),
        code,
        notes: [
          'Load the adapter via side-effect import "import \'animejs/adapters/three\';" (requires peer dependency three >= 0.150.0).',
          'Angle properties like rotateX/rotateY/rotateZ are specified in degrees and auto-converted to radians.',
          'For InstancedMesh/BatchedMesh, commitChanges(mesh) runs automatically before render; call it manually only if reading instanceMatrix mid-tick.',
        ],
      });
    }
  );
}
