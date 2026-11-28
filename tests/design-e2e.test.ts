import { readFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

async function connect() {
  const client = new Client({ name: 'design-test', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['dist/index.js'],
  }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(JSON.stringify(result.content));
  return result;
}

type Result = Awaited<ReturnType<typeof call>>;

function text(result: Result) {
  const content = result.content[0];
  if (content?.type !== 'text') throw new Error('Expected text');
  return content.text;
}

function image(result: Result) {
  const content = result.content[0];
  if (content?.type !== 'image') throw new Error('Expected image');
  expect(content.mimeType).toBe('image/png');
  const bytes = Buffer.from(content.data, 'base64');
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  const { width, height, data: pixels } = PNG.sync.read(bytes);
  return { width, height, pixel(x: number, y: number) {
    const offset = 4 * (width * y + x);
    return [...pixels.subarray(offset, offset + 4)];
  } };
}

describe('editable design workflow over stdio', () => {
  let client: Client;
  beforeAll(async () => { client = await connect(); });
  afterAll(async () => { await client?.close(); });

  it('edits atomically, inspects layer order and geometry, and recovers named revisions', async () => {
    const sceneId = 'layout';
    const invoke = (tool: string, values: Record<string, unknown>) => call(client, tool, { sceneId, ...values });
    const edit = (operations: unknown[], expectedRevision?: number) => invoke('design_edit', { operations, expectedRevision });
    await invoke('design_scene', { action: 'create', width: 80, height: 60 });
    const nodes = ['a', 'b', 'c'].map((id, index) => ({
      id, kind: 'rect', x: [0, 5, 30][index], y: index, width: 10, height: 8,
    }));
    await edit(nodes.map(node => ({ op: 'add', node })), 0);
    await invoke('design_history', { action: 'checkpoint', name: 'original' });
    const edited = await edit([
      { op: 'align', ids: ['a', 'b', 'c'], edge: 'bottom', target: 'canvas' },
      { op: 'distribute', ids: ['a', 'b', 'c'], axis: 'horizontal' },
      { op: 'reorder', id: 'a', index: 2 },
    ], 1);
    expect(edited.structuredContent).toMatchObject({
      revision: 2, nodes: [{ id: 'b', x: 15, y: 52 }, { id: 'c', x: 30, y: 52 }, { id: 'a', x: 0, y: 52 }],
    });
    const move = { op: 'move', id: 'b', dx: 6, dy: 4 };
    await expect(edit([move], 1)).rejects.toThrow();
    await expect(edit([move, { op: 'remove', id: 'missing' }], 2)).rejects.toThrow();
    expect((await invoke('design_scene', { action: 'inspect' })).structuredContent).toEqual(edited.structuredContent);
    const undo = await invoke('design_history', { action: 'undo' });
    expect(undo.structuredContent).toMatchObject({ revision: 3, nodes });
    const redo = await invoke('design_history', { action: 'redo' });
    expect(redo.structuredContent?.nodes).toEqual(edited.structuredContent?.nodes);
    const restored = await invoke('design_history', { action: 'restore', name: 'original' });
    expect(restored.structuredContent).toMatchObject({ revision: 5, nodes });
    await invoke('design_history', { action: 'undo' });
    await edit([move]);
    await expect(invoke('design_history', { action: 'redo' })).rejects.toThrow();
  });

  it('places raster references, rejects unreadable image data and exports escaped labels', async () => {
    const sceneId = 'poster';
    const invoke = (name: string, values: Record<string, unknown>) => call(client, name, { sceneId, ...values });
    await invoke('design_scene', { action: 'create', width: 40, height: 40 });
    const patch = new PNG({ width: 2, height: 2 });
    patch.data.fill(255);
    const png = PNG.sync.write(patch);
    const jpegBytes = jpeg.encode(patch).data;
    const put = (mimeType: string, bytes: Buffer) =>
      invoke('design_asset', { name: 'swatch', mimeType, data: bytes.toString('base64') });
    const imported = await put('image/png', png);
    const photo = await put('image/jpeg', jpegBytes);
    const damaged = Buffer.from(png);
    damaged[damaged.indexOf('IDAT') + 4] ^= 1;
    await expect(put('image/png', damaged)).rejects.toThrow();
    await invoke('design_edit', { expectedRevision: 2, operations: [
      { op: 'add', node: { id: 'photo', kind: 'image', assetId: JSON.parse(text(photo)).asset.id, x: 0, y: 0, width: 20, height: 20 } },
      { op: 'add', node: { id: 'star', kind: 'polygon', x: 20, y: 0, width: 20, height: 20, fill: '#00ff00',
        points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] } },
      { op: 'add', node: { id: 'caption', kind: 'text', x: 0, y: 20, width: 40, height: 20, text: 'A&B<', fontSize: 14 } },
    ] });
    expect(JSON.parse(text(imported)).asset.dimensions).toEqual({ width: 2, height: 2 });
    const rendered = image(await invoke('design_preview', {}));
    expect(rendered.pixel(5, 5)).toEqual([255, 255, 255, 255]);
    expect(rendered.pixel(22, 2)).toEqual([0, 255, 0, 255]);
    const svg = text(await invoke('design_export', { format: 'svg' }));
    expect(svg).toContain('A&amp;B&lt;');
  });

  it('renders imported fonts and keeps lettering in imported SVG designs', async () => {
    const sceneId = 'lettering';
    const invoke = (name: string, values: Record<string, unknown>) => call(client, name, { sceneId, ...values });
    await invoke('design_scene', { action: 'create', width: 80, height: 40 });
    const bytes = await readFile(new URL('../fonts/LiberationSans-Regular.ttf', import.meta.url));
    const font = JSON.parse(text(await invoke('design_asset', {
      mimeType: 'font/ttf', name: 'Liberation Sans', data: bytes.toString('base64'),
    }))).asset;
    const lettering = JSON.parse(text(await invoke('design_asset', {
      mimeType: 'image/svg+xml', name: 'wordmark',
      data: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><text y="25" font-size="25">Aa</text></svg>',
    }))).asset;
    await invoke('design_edit', { operations: [
      { op: 'add', node: { id: 'title', kind: 'text', fontAssetId: font.id, text: 'Aa', fontSize: 25, x: 0, y: 0, width: 40, height: 40 } },
      { op: 'add', node: { id: 'wordmark', kind: 'image', assetId: lettering.id, x: 40, y: 0, width: 40, height: 40 } },
    ] });
    const preview = image(await invoke('design_preview', {}));
    const painted = [0, 0];
    for (let y = 0; y < preview.height; y++) {
      for (let x = 0; x < preview.width; x++) {
        if (preview.pixel(x, y)[3]) painted[x < 40 ? 0 : 1]++;
      }
    }
    expect(Math.min(...painted)).toBeGreaterThan(30);
    expect(text(await invoke('design_export', { format: 'svg' }))).toContain('<path');
  });

  it('imports an external design, renders timed frames and reopens the editable export in a fresh server', async () => {
    const sceneId = 'art';
    const invoke = (name: string, values: Record<string, unknown>) => call(client, name, { sceneId, ...values });
    await invoke('design_scene', { action: 'create', width: 40, height: 20, background: '#ffffff' });
    const imported = await invoke('design_asset', {
      name: 'blue tile', mimeType: 'image/svg+xml',
      data: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="blue"/></svg>',
    });
    const { asset } = JSON.parse(text(imported));
    expect(asset.mimeType).toBe('image/png');
    await invoke('design_edit', { operations: [
      { op: 'add', node: { kind: 'image', id: 'tile', assetId: asset.id, x: 0, y: 0, width: 10, height: 10 } },
      { op: 'add', node: { kind: 'ellipse', id: 'ball', fill: '#ff0000', x: 0, y: 0, width: 10, height: 10, motion: { dx: 20, dy: 0, durationMs: 1000 } } },
    ] });
    const first = image(await invoke('design_preview', {}));
    const middle = image(await invoke('design_preview', { timeMs: 500 }));
    expect(first.pixel(5, 5)).toEqual([255, 0, 0, 255]);
    expect(middle.pixel(5, 5)).toEqual([0, 0, 255, 255]);
    expect(middle.pixel(15, 5)).toEqual([255, 0, 0, 255]);
    const finalFrame = await invoke('design_export', { format: 'png', timeMs: 2000 });
    expect(image(finalFrame).pixel(25, 5)).toEqual([255, 0, 0, 255]);
    const svg = text(await invoke('design_export', { format: 'svg' }));
    expect(svg).toContain('<animateTransform');
    expect(svg).toContain('data:image/png;base64,');
    const document = text(await invoke('design_project', { action: 'save' }));
    const other = await connect();
    try {
      const broken = JSON.parse(document);
      broken.scene.assets[asset.id].data = 'AAAA';
      await expect(call(other, 'design_project', { action: 'open', document: JSON.stringify(broken) })).rejects.toThrow();
      await call(other, 'design_project', { action: 'open', document });
      const reopened = await call(other, 'design_export', { sceneId, format: 'png', timeMs: 2000 });
      expect(reopened.content).toEqual(finalFrame.content);
      expect(text(await call(other, 'design_project', { sceneId, action: 'save' }))).toBe(document);
    } finally {
      await other.close();
    }
  }, 20000);
});
