import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { create as createFont } from 'fontkit';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { z } from 'zod';
import { sceneIdSchema } from './model.js';
import { fallbackFontPath } from './font.js';
import type { SceneAsset, SceneStore } from './model.js';

const MAX_ASSET_BYTES = 4 * 1024 * 1024;
const MAX_SVG_BYTES = 1024 * 1024;
const MAX_IMAGE_SIDE = 4096;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const resolve = createRequire(import.meta.url).resolve;

const AssetFields = z.object({
  name: z.string().trim().min(1).max(160).describe('A display name for the asset.'),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/svg+xml', 'font/ttf', 'font/otf']),
  data: z.string().min(1).max(4 * Math.ceil(MAX_ASSET_BYTES / 3)).describe('Base64 file content. SVG may also be supplied as UTF-8 XML text.'),
});

const AssetInput = AssetFields.extend({
  sceneId: sceneIdSchema,
  expectedRevision: z.number().int().nonnegative().optional().describe('Require this revision before adding the asset.'),
});

type Dimensions = { width: number; height: number };
type PreparedAsset = { asset: SceneAsset; dimensions?: Dimensions };

let rendererReady: Promise<[void, Buffer]> | undefined;

function assetBytes(data: string, svg: boolean): Buffer {
  const isXml = svg && data.trimStart().startsWith('<');
  const input = Buffer.from(data, isXml ? 'utf8' : 'base64');
  if (!isXml && input.toString('base64') !== data) {
    throw new Error('Provide standard padded base64, or UTF-8 XML text for SVG.');
  }
  const limit = svg ? MAX_SVG_BYTES : MAX_ASSET_BYTES;
  if (input.length > limit) throw new Error(`Asset exceeds the ${limit / (1024 * 1024)} MiB limit.`);
  return input;
}

function checkDimensions({ width, height }: Dimensions): Dimensions {
  if (width < 1 || height < 1 || width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) {
    throw new Error(`Image width and height must each be between 1 and ${MAX_IMAGE_SIDE} pixels.`);
  }
  return { width, height };
}

function pngDimensions(input: Buffer): Dimensions {
  if (input.length < 33 || !input.subarray(0, 8).equals(PNG_SIGNATURE)
    || input.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Invalid PNG header.');
  }
  checkDimensions({ width: input.readUInt32BE(16), height: input.readUInt32BE(20) });
  return checkDimensions(PNG.sync.read(input));
}

function jpegDimensions(input: Buffer): Dimensions {
  const pixels = jpeg.decode(input, {
    useTArray: true, tolerantDecoding: false, maxResolutionInMP: 17, maxMemoryUsageInMB: 256,
  });
  return checkDimensions(pixels);
}

function validateFont(input: Buffer, mimeType: 'font/ttf' | 'font/otf'): void {
  const signature = mimeType === 'font/ttf' ? 0x00010000 : 0x4f54544f;
  if (input.length < 12 || input.readUInt32BE(0) !== signature) {
    throw new Error('Font does not match the requested TrueType or OpenType format.');
  }
  const tableCount = input.readUInt16BE(4);
  const tableEnd = 12 + 16 * tableCount;
  if (!tableCount || tableEnd > input.length) throw new Error('Invalid font table directory.');
  const tables = new Set<string>();
  for (let entry = 12; entry < tableEnd; entry += 16) {
    const offset = input.readUInt32BE(entry + 8);
    const length = input.readUInt32BE(entry + 12);
    if (offset < tableEnd || offset + length > input.length) throw new Error('Invalid font table bounds.');
    tables.add(input.toString('ascii', entry, entry + 4));
  }
  if (!tables.has('head') || !tables.has('maxp') || !tables.has('cmap')
    || (mimeType === 'font/ttf' ? !tables.has('glyf') : !tables.has('CFF ') && !tables.has('CFF2'))) {
    throw new Error('Font is missing its glyph or character mapping tables.');
  }
  const face = createFont(input);
  if (!('layout' in face) || !face.unitsPerEm || !face.numGlyphs) throw new Error('Invalid font face.');
  face.layout('A').glyphs.forEach(glyph => glyph.path.toSVG());
}

async function rasterizeSvg(input: Buffer, fonts: Buffer[]): Promise<{ png: Buffer; dimensions: Dimensions }> {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(input);
  if (/<!DOCTYPE/i.test(source)) throw new Error('SVG document type declarations are unsupported.');

  // The WASM renderer has no filesystem or network imports.
  rendererReady ??= Promise.all([
    readFile(resolve('@resvg/resvg-wasm/index_bg.wasm')).then((wasm) => initWasm(wasm)),
    readFile(fallbackFontPath),
  ]);
  const [, fallback] = await rendererReady;
  const svg = new Resvg(source, { font: { fontBuffers: [fallback, ...fonts], defaultFontFamily: 'Liberation Sans', sansSerifFamily: 'Liberation Sans' } });
  try {
    if (svg.imagesToResolve().length) throw new Error('Embed referenced SVG images before importing.');
    checkDimensions(svg);
    const image = svg.render();
    try {
      const png = Buffer.from(image.asPng());
      if (png.length > MAX_ASSET_BYTES) throw new Error('Rasterized SVG exceeds the 4 MiB asset limit.');
      return { png, dimensions: { width: image.width, height: image.height } };
    } finally {
      image.free();
    }
  } finally {
    svg.free();
  }
}

async function prepareAsset({ name, mimeType, data }: z.infer<typeof AssetFields>, fonts: Buffer[] = []): Promise<PreparedAsset> {
  const id = randomUUID();
  const input = assetBytes(data, mimeType === 'image/svg+xml');
  switch (mimeType) {
    case 'image/svg+xml': {
      const { png, dimensions } = await rasterizeSvg(input, fonts);
      return { asset: { id, name, kind: 'image', mimeType: 'image/png', data: png.toString('base64') }, dimensions };
    }
    case 'image/png':
    case 'image/jpeg': {
      const dimensions = mimeType === 'image/png' ? pngDimensions(input) : jpegDimensions(input);
      return { asset: { id, name, kind: 'image', mimeType, data }, dimensions };
    }
    case 'font/ttf':
    case 'font/otf':
      validateFont(input, mimeType);
      return { asset: { id, name, kind: 'font', mimeType, data } };
  }
}

export async function normalizeAsset(input: unknown): Promise<PreparedAsset> {
  return prepareAsset(AssetFields.parse(input));
}

export function registerAssetTools(server: McpServer, store: SceneStore): void {
  server.registerTool('design_asset', {
    title: 'Import an image, font, or SVG design',
    description: 'Add a PNG or JPEG reference image, a TTF or OTF font, or a self-contained SVG design to a scene. SVG imports become PNG images. SVG text uses previously imported scene fonts or the bundled fallback.',
    inputSchema: AssetInput.shape,
  }, async (input) => {
    const existing = store.get(input.sceneId);
    const fonts = input.mimeType === 'image/svg+xml'
      ? Object.values(existing.assets).filter(asset => asset.kind === 'font').map(asset => Buffer.from(asset.data, 'base64'))
      : [];
    const { asset, dimensions } = await prepareAsset(input, fonts);
    const scene = store.edit(input.sceneId, (draft) => {
      draft.assets[asset.id] = asset;
    }, input.expectedRevision);
    const metadata = {
      sceneId: input.sceneId,
      revision: scene.revision,
      asset: { id: asset.id, name: asset.name, kind: asset.kind, mimeType: asset.mimeType, dimensions },
    };
    return { content: [{ type: 'text', text: JSON.stringify(metadata) }], structuredContent: metadata };
  });
}
