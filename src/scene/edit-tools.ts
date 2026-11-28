import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult } from '../utils/format.js';
import {
  appearanceSchema,
  canvasSizeSchema,
  colorSchema,
  fontFamilySchema,
  lengthSchema,
  motionSchema,
  pointsSchema,
  positionSchema,
  sceneIdSchema,
  sceneNodeSchema,
  textSchema,
  type Scene,
  type SceneNode,
  type SceneStore,
} from './model.js';

const canvasSchema = z.strictObject({
  width: canvasSizeSchema,
  height: canvasSizeSchema,
  background: colorSchema,
});
const layerChangesSchema = appearanceSchema.extend({
  points: pointsSchema,
  assetId: sceneIdSchema,
  text: textSchema,
  fontSize: lengthSchema,
  fontFamily: fontFamilySchema.nullable(),
  fontAssetId: sceneIdSchema.nullable(),
  motion: motionSchema.nullable(),
}).partial();
const selectedLayersSchema = z.array(sceneIdSchema).min(1);
const operationSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), node: sceneNodeSchema }),
  z.strictObject({ op: z.literal('update'), id: sceneIdSchema, changes: layerChangesSchema }),
  z.strictObject({ op: z.literal('remove'), id: sceneIdSchema }),
  z.strictObject({ op: z.literal('reorder'), id: sceneIdSchema, index: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal('canvas'), ...canvasSchema.partial().shape }),
  z.strictObject({ op: z.literal('move'), id: sceneIdSchema, dx: positionSchema, dy: positionSchema }),
  z.strictObject({
    op: z.literal('align'),
    ids: selectedLayersSchema,
    edge: z.enum(['left', 'center', 'right', 'top', 'middle', 'bottom']),
    target: z.enum(['selection', 'canvas']).default('selection'),
  }),
  z.strictObject({
    op: z.literal('distribute'),
    ids: selectedLayersSchema.min(3),
    axis: z.enum(['horizontal', 'vertical']),
  }),
]);
type Operation = z.infer<typeof operationSchema>;
type Bounds = Pick<SceneNode, 'x' | 'y' | 'width' | 'height'>;

function layerIndex(scene: Scene, id: string): number {
  const index = scene.nodes.findIndex((node) => node.id === id);
  if (index < 0) throw new Error(`Unknown layer: ${id}`);
  return index;
}

function layer(scene: Scene, id: string): SceneNode {
  const node = scene.nodes.find((item) => item.id === id);
  if (!node) throw new Error(`Unknown layer: ${id}`);
  return node;
}

function selectedLayers(scene: Scene, ids: string[]): SceneNode[] {
  if (new Set(ids).size !== ids.length) throw new Error('Layer selection contains duplicate IDs');
  return ids.map((id) => layer(scene, id));
}

function boundsOf(nodes: SceneNode[]): Bounds | null {
  const first = nodes[0];
  if (!first) return null;
  let left = first.x;
  let top = first.y;
  let right = first.x + first.width;
  let bottom = first.y + first.height;
  for (const node of nodes.slice(1)) {
    left = Math.min(left, node.x);
    top = Math.min(top, node.y);
    right = Math.max(right, node.x + node.width);
    bottom = Math.max(bottom, node.y + node.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function move(node: SceneNode, x: number, y: number) {
  node.x = x;
  node.y = y;
}

function align(scene: Scene, operation: Extract<Operation, { op: 'align' }>) {
  const nodes = selectedLayers(scene, operation.ids);
  const bounds = operation.target === 'canvas'
    ? { x: 0, y: 0, width: scene.width, height: scene.height }
    : boundsOf(nodes);
  if (!bounds) return;
  for (const node of nodes) {
    switch (operation.edge) {
      case 'left': move(node, bounds.x, node.y); break;
      case 'center': move(node, bounds.x + (bounds.width - node.width) / 2, node.y); break;
      case 'right': move(node, bounds.x + bounds.width - node.width, node.y); break;
      case 'top': move(node, node.x, bounds.y); break;
      case 'middle': move(node, node.x, bounds.y + (bounds.height - node.height) / 2); break;
      case 'bottom': move(node, node.x, bounds.y + bounds.height - node.height); break;
    }
  }
}

function distribute(scene: Scene, operation: Extract<Operation, { op: 'distribute' }>) {
  const horizontal = operation.axis === 'horizontal';
  const position = horizontal ? 'x' : 'y';
  const size = horizontal ? 'width' : 'height';
  const nodes = selectedLayers(scene, operation.ids).sort((a, b) => a[position] - b[position]);
  const first = nodes[0];
  const last = nodes.at(-1);
  if (!first || !last) return;
  const span = last[position] + last[size] - first[position];
  const total = nodes.reduce((length, node) => length + node[size], 0);
  const gap = (span - total) / (nodes.length - 1);
  let cursor = first[position] + first[size] + gap;
  for (const node of nodes.slice(1, -1)) {
    move(node, horizontal ? cursor : node.x, horizontal ? node.y : cursor);
    cursor += node[size] + gap;
  }
}

function applyOperation(scene: Scene, operation: Operation) {
  switch (operation.op) {
    case 'add':
      if (scene.nodes.some((node) => node.id === operation.node.id)) {
        throw new Error(`Layer already exists: ${operation.node.id}`);
      }
      scene.nodes.push(operation.node);
      break;
    case 'update': {
      const index = layerIndex(scene, operation.id);
      const changes = Object.fromEntries(
        Object.entries(operation.changes).map(([key, value]) => [key, value ?? undefined]),
      );
      const updated = sceneNodeSchema.parse({ ...scene.nodes[index], ...changes });
      scene.nodes[index] = updated;
      break;
    }
    case 'remove':
      scene.nodes.splice(layerIndex(scene, operation.id), 1);
      break;
    case 'reorder': {
      if (operation.index >= scene.nodes.length) throw new Error('Layer index is outside the layer stack');
      const [removed] = scene.nodes.splice(layerIndex(scene, operation.id), 1);
      if (removed) scene.nodes.splice(operation.index, 0, removed);
      break;
    }
    case 'canvas':
      scene.width = operation.width ?? scene.width;
      scene.height = operation.height ?? scene.height;
      scene.background = operation.background ?? scene.background;
      break;
    case 'move': {
      const node = layer(scene, operation.id);
      move(node, node.x + operation.dx, node.y + operation.dy);
      break;
    }
    case 'align':
      align(scene, operation);
      break;
    case 'distribute':
      distribute(scene, operation);
      break;
    default: {
      const exhaustive: never = operation;
      return exhaustive;
    }
  }
}

function result(data: Record<string, unknown>) {
  const json = JSON.stringify(data);
  // Large inspections fit the stdio frame once, but can exceed it if duplicated as text.
  const summary = Buffer.byteLength(json) > 1024 * 1024 ? 'See structuredContent for the complete result.' : json;
  return { ...textResult(summary), structuredContent: data };
}

function sceneResult(scene: Scene) {
  return result({
    ...scene,
    assets: Object.fromEntries(Object.entries(scene.assets).map(([id, { data, ...asset }]) => [id, asset])),
    bounds: boundsOf(scene.nodes),
  });
}

function required<T>(value: T | undefined, field: string): T {
  if (value === undefined) throw new Error(`${field} is required for this action`);
  return value;
}

export function registerEditTools(server: McpServer, store: SceneStore): void {
  server.registerTool('design_scene', {
    description: 'Create or inspect a graphic design scene. Inspect returns the canvas, layer stack from back to front, layer bounds at rest, and asset metadata.',
    inputSchema: {
      action: z.enum(['create', 'list', 'inspect']),
      sceneId: sceneIdSchema.optional().describe('Optional ID for create. Required for inspect.'),
      width: canvasSizeSchema.optional().describe('Canvas pixel width, required for create'),
      height: canvasSizeSchema.optional().describe('Canvas pixel height, required for create'),
      background: colorSchema.optional().describe('Canvas background for create. Defaults to transparent.'),
    },
  }, ({ action, sceneId, width, height, background }) => {
    switch (action) {
      case 'create':
        return sceneResult(store.create({
          id: sceneId,
          width: required(width, 'width'),
          height: required(height, 'height'),
          background: background ?? 'transparent',
        }));
      case 'list':
        return result({ scenes: store.list() });
      case 'inspect':
        return sceneResult(store.get(required(sceneId, 'sceneId')));
    }
  });

  server.registerTool('design_edit', {
    description: 'Apply an atomic batch of layer and canvas edits. Choose add, update (including resize), remove, reorder, canvas, move, align, or distribute. Layer index 0 is at the back. Set motion, fontFamily, or fontAssetId to null in an update to clear the corresponding optional property.',
    inputSchema: {
      sceneId: sceneIdSchema,
      expectedRevision: z.number().int().nonnegative().optional(),
      operations: z.array(operationSchema).min(1),
    },
  }, ({ sceneId, expectedRevision, operations }) => sceneResult(store.edit(sceneId, (draft) => {
    for (const operation of operations) applyOperation(draft, operation);
  }, expectedRevision)));

  server.registerTool('design_history', {
    description: 'Inspect history, undo and redo a whole edit batch, save a named checkpoint, or restore a named checkpoint.',
    inputSchema: {
      action: z.enum(['inspect', 'undo', 'redo', 'checkpoint', 'restore']),
      sceneId: sceneIdSchema,
      name: sceneIdSchema.optional().describe('Required for checkpoint and restore'),
      expectedRevision: z.number().int().nonnegative().optional(),
    },
  }, ({ action, sceneId, name, expectedRevision }) => {
    switch (action) {
      case 'inspect':
        return result(store.history(sceneId));
      case 'undo':
        return sceneResult(store.undo(sceneId, expectedRevision));
      case 'redo':
        return sceneResult(store.redo(sceneId, expectedRevision));
      case 'checkpoint':
        return result(store.checkpoint(sceneId, required(name, 'name'), expectedRevision));
      case 'restore':
        return sceneResult(store.restore(sceneId, required(name, 'name'), expectedRevision));
    }
  });
}
