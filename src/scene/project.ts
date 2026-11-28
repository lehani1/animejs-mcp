import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { normalizeAsset } from './assets.js';
import { sceneDocumentSchema, sceneIdSchema, type SceneStore } from './model.js';

const projectSchema = z.strictObject({
  version: z.literal(1),
  scene: sceneDocumentSchema,
});

export function registerProjectTools(server: McpServer, store: SceneStore) {
  server.registerTool('design_project', {
    title: 'Save or reopen an editable design',
    description: 'Save returns portable JSON with layer geometry, motion and embedded assets. Keep the returned text to reopen in another session. Open creates a scene with fresh history. Supply a new sceneId to open a copy.',
    inputSchema: {
      action: z.enum(['save', 'open']),
      sceneId: sceneIdSchema.optional(),
      document: z.string().max(8 * 1024 * 1024).optional().describe('Complete JSON text returned by save'),
    },
  }, async ({ action, sceneId, document }) => {
    if (action === 'save') {
      if (!sceneId) throw new Error('Choose a sceneId to save.');
      const { revision, ...scene } = store.get(sceneId);
      return {
        content: [{ type: 'text', text: JSON.stringify({ version: 1, scene }) }],
        structuredContent: { sceneId, revision, mimeType: 'application/json' },
      };
    }
    if (!document) throw new Error('Supply the saved document to open.');
    const { scene } = projectSchema.parse(JSON.parse(document));
    for (const [id, source] of Object.entries(scene.assets)) {
      const { asset } = await normalizeAsset({ name: source.name, mimeType: source.mimeType, data: source.data });
      if (asset.mimeType !== source.mimeType || asset.kind !== source.kind || source.id !== id) {
        throw new Error(`Invalid asset metadata for ${id}`);
      }
      scene.assets[id] = { ...asset, id };
    }
    const opened = store.open({ ...scene, id: sceneId ?? scene.id });
    const metadata = { sceneId: opened.id, revision: opened.revision };
    return { content: [{ type: 'text', text: JSON.stringify(metadata) }], structuredContent: metadata };
  });
}
