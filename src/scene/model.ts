import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const MAX_HISTORY = 64;
const MAX_PROJECT_BYTES = 7 * 1024 * 1024;

// CSS Color Level 4 named colors plus the transparent keyword.
const namedColors = new Set(`
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
  burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid
  darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
  deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro
  ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
  lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue
  mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise
  mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange
  orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
  powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell
  sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato
  transparent turquoise violet wheat white whitesmoke yellow yellowgreen
`.trim().split(/\s+/));
const hexColor = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\s\S])/i;

export const sceneIdSchema = z.string().min(1).max(128);
export const colorSchema = z.string().max(32).refine(
  (value) => hexColor.test(value) || namedColors.has(value.toLowerCase()),
  'Expected a hex color or a named CSS color',
);
export const canvasSizeSchema = z.number().int().positive().max(8192);
export const textSchema = z.string().max(4096);
export const positionSchema = z.number().min(-1_000_000).max(1_000_000);
export const lengthSchema = z.number().positive().max(1_000_000);
export const motionSchema = z.strictObject({
  durationMs: z.number().positive(),
  dx: positionSchema,
  dy: positionSchema,
});

export const appearanceSchema = z.strictObject({
  x: positionSchema,
  y: positionSchema,
  width: lengthSchema,
  height: lengthSchema,
  fill: colorSchema,
  opacity: z.number().min(0).max(1),
});

const layerSchema = appearanceSchema.extend({
  id: sceneIdSchema,
  fill: colorSchema.default('#000'),
  opacity: appearanceSchema.shape.opacity.default(1),
  motion: motionSchema.optional(),
});
export const pointsSchema = z.array(z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
})).min(3).max(256).describe('Polygon points in normalized coordinates relative to the layer bounds');
export const fontFamilySchema = z.enum(['sans-serif', 'serif', 'monospace', 'system-ui']);

export const sceneNodeSchema = z.discriminatedUnion('kind', [
  layerSchema.extend({ kind: z.literal('rect') }),
  layerSchema.extend({ kind: z.literal('ellipse') }),
  layerSchema.extend({ kind: z.literal('polygon'), points: pointsSchema }),
  layerSchema.extend({ kind: z.literal('image'), assetId: sceneIdSchema }),
  layerSchema.extend({
    kind: z.literal('text'),
    text: textSchema,
    fontSize: lengthSchema.default(16),
    fontFamily: fontFamilySchema.optional(),
    fontAssetId: sceneIdSchema.optional(),
  }),
]);

export type SceneNode = z.infer<typeof sceneNodeSchema>;

const assetFields = z.strictObject({
  id: sceneIdSchema,
  name: z.string().min(1).max(160),
  data: z.string().min(1).max(MAX_PROJECT_BYTES).regex(/^[a-z0-9+/]+={0,2}(?![\s\S])/i, 'Expected base64 asset data')
    .refine((data) => data.length % 4 === 0, 'Expected padded base64'),
});
const assetSchema = z.discriminatedUnion('kind', [
  assetFields.extend({ kind: z.literal('image'), mimeType: z.enum(['image/png', 'image/jpeg']) }),
  assetFields.extend({ kind: z.literal('font'), mimeType: z.enum(['font/ttf', 'font/otf']) }),
]);

export const sceneDocumentSchema = z.strictObject({
  id: sceneIdSchema,
  width: canvasSizeSchema,
  height: canvasSizeSchema,
  background: colorSchema,
  nodes: z.array(sceneNodeSchema).max(256),
  assets: z.record(sceneIdSchema, assetSchema),
}).superRefine((scene, ctx) => {
  const ids = new Set<string>();
  for (const [index, node] of scene.nodes.entries()) {
    if (ids.has(node.id)) {
      ctx.addIssue({ code: 'custom', path: ['nodes', index, 'id'], message: `Layer already exists: ${node.id}` });
    }
    ids.add(node.id);
    if (node.kind === 'image' && (!Object.hasOwn(scene.assets, node.assetId) || scene.assets[node.assetId]?.kind !== 'image')) {
      ctx.addIssue({ code: 'custom', path: ['nodes', index, 'assetId'], message: `Unknown image asset: ${node.assetId}` });
    }
    if (node.kind === 'text' && node.fontAssetId !== undefined &&
      (!Object.hasOwn(scene.assets, node.fontAssetId) || scene.assets[node.fontAssetId]?.kind !== 'font')) {
      ctx.addIssue({ code: 'custom', path: ['nodes', index, 'fontAssetId'], message: `Unknown font asset: ${node.fontAssetId}` });
    }
  }
  let assetBytes = 0;
  const assets = Object.fromEntries(Object.entries(scene.assets).map(([id, asset]) => {
    if (id !== asset.id) {
      ctx.addIssue({ code: 'custom', path: ['assets', id, 'id'], message: 'Asset ID must match its map key' });
    }
    assetBytes += asset.data.length;
    return [id, { ...asset, data: '' }];
  }));
  // Base64 characters occupy one byte each in JSON without escaping.
  if (assetBytes + Buffer.byteLength(JSON.stringify({ ...scene, assets })) > MAX_PROJECT_BYTES) {
    ctx.addIssue({ code: 'custom', message: 'The editable scene exceeds the 7 MiB project size limit' });
  }
});

export type SceneAsset = z.infer<typeof assetSchema>;
export type Scene = z.infer<typeof sceneDocumentSchema> & { revision: number };

interface SceneEntry {
  current: Scene;
  undo: Scene[];
  redo: Scene[];
  checkpoints: Map<string, Scene>;
}

function cloneScene(scene: Scene): Scene {
  return {
    ...scene,
    nodes: structuredClone(scene.nodes),
    assets: Object.fromEntries(Object.entries(scene.assets).map(([id, asset]) => [id, { ...asset }])),
  };
}

export class SceneStore {
  private readonly scenes = new Map<string, SceneEntry>();

  create({ id = randomUUID(), width, height, background }: Pick<Scene, 'width' | 'height' | 'background'> & { id?: string }): Scene {
    return this.open({ id, width, height, background, nodes: [], assets: {} });
  }

  open(draft: Omit<Scene, 'revision'>): Scene {
    if (this.scenes.has(draft.id)) throw new Error(`Scene already exists: ${draft.id}`);
    const current: Scene = { ...sceneDocumentSchema.parse(draft), revision: 0 };
    this.scenes.set(current.id, { current, undo: [], redo: [], checkpoints: new Map() });
    return cloneScene(current);
  }

  list() {
    return Array.from(this.scenes.values(), ({ current }) => ({
      id: current.id,
      width: current.width,
      height: current.height,
      revision: current.revision,
      nodeCount: current.nodes.length,
    }));
  }

  get(id: string): Scene {
    return cloneScene(this.entry(id).current);
  }

  edit(id: string, mutate: (draft: Scene) => void, expectedRevision?: number): Scene {
    const entry = this.entry(id, expectedRevision);
    const draft = cloneScene(entry.current);
    mutate(draft);
    const { revision, ...edited } = draft;
    const document = sceneDocumentSchema.parse(edited);
    saveUndo(entry);
    entry.redo.length = 0;
    return this.activate(entry, document);
  }

  history(id: string) {
    const { current, undo, redo, checkpoints } = this.entry(id);
    return {
      sceneId: id,
      revision: current.revision,
      undoCount: undo.length,
      redoCount: redo.length,
      checkpoints: Array.from(checkpoints, ([name, scene]) => ({ name, revision: scene.revision })),
    };
  }

  undo(id: string, expectedRevision?: number): Scene {
    const entry = this.entry(id, expectedRevision);
    const previous = entry.undo.pop();
    if (!previous) throw new Error(`No edits to undo in scene ${id}`);
    entry.redo.push(entry.current);
    return this.activate(entry, previous);
  }

  redo(id: string, expectedRevision?: number): Scene {
    const entry = this.entry(id, expectedRevision);
    const next = entry.redo.pop();
    if (!next) throw new Error(`No edits to redo in scene ${id}`);
    saveUndo(entry);
    return this.activate(entry, next);
  }

  checkpoint(id: string, name: string, expectedRevision?: number) {
    const entry = this.entry(id, expectedRevision);
    if (entry.checkpoints.has(name)) throw new Error(`Checkpoint already exists: ${name}`);
    entry.checkpoints.set(name, entry.current);
    return this.history(id);
  }

  restore(id: string, name: string, expectedRevision?: number): Scene {
    const entry = this.entry(id, expectedRevision);
    const saved = entry.checkpoints.get(name);
    if (!saved) throw new Error(`Unknown checkpoint: ${name}`);
    saveUndo(entry);
    entry.redo.length = 0;
    return this.activate(entry, saved);
  }

  private entry(id: string, expectedRevision?: number): SceneEntry {
    const entry = this.scenes.get(id);
    if (!entry) throw new Error(`Unknown scene: ${id}`);
    if (expectedRevision !== undefined && entry.current.revision !== expectedRevision) {
      throw new Error(`Scene ${id} is at revision ${entry.current.revision}, expected ${expectedRevision}`);
    }
    return entry;
  }

  private activate(entry: SceneEntry, scene: Omit<Scene, 'revision'>): Scene {
    entry.current = { ...scene, id: entry.current.id, revision: entry.current.revision + 1 };
    return cloneScene(entry.current);
  }
}

function saveUndo(entry: SceneEntry) {
  entry.undo.push(entry.current);
  if (entry.undo.length > MAX_HISTORY) entry.undo.shift();
}
