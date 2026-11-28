import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { renderAsync } from '@resvg/resvg-js';
import { create, type Font } from 'fontkit';
import { z } from 'zod';
import { sceneIdSchema, type Scene, type SceneNode, type SceneStore } from './model.js';
import { fallbackFontPath } from './font.js';
import { sampleScene, svgMotion } from './motion.js';

const MAX_SVG_BYTES = 6 * 1024 * 1024;
const MAX_PNG_BYTES = 6 * 1024 * 1024;
const MAX_SVG_JSON_BYTES = 8 * 1024 * 1024;
const MAX_PNG_DIMENSION = 4096;

const xmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function escapeXml(value: string): string {
  return value
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '�')
    .replace(/[&<>"']/g, (character) => xmlEntities[character] ?? character);
}

function rectangle({ x, y, width, height }: Pick<SceneNode, 'x' | 'y' | 'width' | 'height'>): string {
  return `x="${x}" y="${y}" width="${width}" height="${height}"`;
}

function readFont(scene: Scene, fontAssetId: string): Font {
  const asset = scene.assets[fontAssetId];
  if (asset?.kind !== 'font') throw new Error(`Font "${fontAssetId}" is missing from the scene.`);
  const font = create(Buffer.from(asset.data, 'base64'));
  if (!('layout' in font)) throw new Error(`Font "${fontAssetId}" must contain a single font face.`);
  return font;
}

function textLines(node: Extract<SceneNode, { kind: 'text' }>): string[] {
  return node.text.split(/\r\n|\r|\n/);
}

function outlineText(node: Extract<SceneNode, { kind: 'text' }>, font: Font): string {
  const scale = node.fontSize / font.unitsPerEm;
  const lines = textLines(node);
  const fragments: string[] = [];
  let length = 0;
  for (const [index, text] of lines.entries()) {
    const run = font.layout(text);
    let x = node.x;
    let y = node.y + node.fontSize * (1 + 1.2 * index);
    for (const [glyphIndex, glyph] of run.glyphs.entries()) {
      const position = run.positions[glyphIndex];
      if (!position) continue;
      const path = glyph.path.toSVG();
      if (path) {
        const fragment = `<path transform="translate(${x + position.xOffset * scale} ${y - position.yOffset * scale}) scale(${scale} ${-scale})" d="${escapeXml(path)}"/>`;
        length += fragment.length;
        if (length > MAX_SVG_BYTES) throw new Error('The outlined text exceeds the SVG size limit.');
        fragments.push(fragment);
      }
      x += position.xAdvance * scale;
      y -= position.yAdvance * scale;
    }
  }
  return `<title>${escapeXml(node.text)}</title>${fragments.join('')}`;
}

function renderNode(
  scene: Scene,
  node: SceneNode,
  index: number,
  resources: { fonts: Map<string, Font>; images: Map<string, string> },
): string {
  const { x, y, width, height } = node;
  const attributes = `data-node-id="${escapeXml(node.id)}" opacity="${node.opacity}"`;
  const paint = `${attributes} fill="${escapeXml(node.fill)}"`;
  switch (node.kind) {
    case 'rect':
      return `<rect ${paint} ${rectangle(node)}/>`;
    case 'ellipse':
      return `<ellipse ${paint} cx="${x + width / 2}" cy="${y + height / 2}" rx="${width / 2}" ry="${height / 2}"/>`;
    case 'polygon': {
      const points = node.points.map((point) => `${x + point.x * width},${y + point.y * height}`).join(' ');
      return `<polygon ${paint} points="${points}"/>`;
    }
    case 'image': {
      let imageId = resources.images.get(node.assetId);
      let definition = '';
      if (!imageId) {
        const asset = scene.assets[node.assetId];
        if (asset?.kind !== 'image') throw new Error(`Image "${node.assetId}" is missing from the scene.`);
        imageId = `design-image-${index}`;
        resources.images.set(node.assetId, imageId);
        definition = `<defs><svg id="${imageId}"><image width="100%" height="100%" xlink:href="data:${escapeXml(asset.mimeType)};base64,${asset.data}"/></svg></defs>`;
      }
      return `${definition}<use ${attributes} ${rectangle(node)} xlink:href="#${imageId}"/>`;
    }
    case 'text': {
      const clipId = `design-text-clip-${index}`;
      const clip = `<clipPath id="${clipId}"><rect ${rectangle(node)}/></clipPath>`;
      let content: string;
      if (node.fontAssetId) {
        let font = resources.fonts.get(node.fontAssetId);
        if (!font) {
          font = readFont(scene, node.fontAssetId);
          resources.fonts.set(node.fontAssetId, font);
        }
        content = outlineText(node, font);
      } else {
        const lines = textLines(node).map((line, lineIndex) =>
          `<tspan x="${x}" y="${y + node.fontSize * (1 + 1.2 * lineIndex)}">${escapeXml(line)}</tspan>`,
        );
        const family = node.fontFamily === 'system-ui' ? 'sans-serif' : (node.fontFamily ?? 'sans-serif');
        content = `<text font-size="${node.fontSize}" font-family="${escapeXml(family)}" xml:space="preserve">${lines.join('')}</text>`;
      }
      return `${clip}<g ${paint} clip-path="url(#${clipId})">${content}</g>`;
    }
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
}

function renderSvg(scene: Scene, viewport: Pick<Scene, 'width' | 'height'> = scene): string {
  const { width, height } = scene;
  const fragments = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${viewport.width}" height="${viewport.height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">`,
    `<rect width="${width}" height="${height}" fill="${escapeXml(scene.background)}"/>`,
  ];
  let size = fragments.reduce((bytes, fragment) => bytes + Buffer.byteLength(fragment), 0);
  const resources = { fonts: new Map<string, Font>(), images: new Map<string, string>() };
  for (const [index, node] of scene.nodes.entries()) {
    const markup = renderNode(scene, node, index, resources);
    const motion = svgMotion(node);
    const fragment = motion ? `<g>${motion}${markup}</g>` : markup;
    size += Buffer.byteLength(fragment);
    if (size > MAX_SVG_BYTES) throw new Error('The scene exceeds the inline SVG size limit.');
    fragments.push(fragment);
  }
  fragments.push('</svg>');
  return fragments.join('\n');
}

async function renderPng(scene: Scene, scale: number, signal: AbortSignal) {
  const width = Math.max(1, Math.round(scene.width * scale));
  const height = Math.max(1, Math.round(scene.height * scale));
  if (Math.max(width, height) > MAX_PNG_DIMENSION) {
    throw new Error(`PNG exports must fit within ${MAX_PNG_DIMENSION} pixels on each side. Reduce scale to export this scene.`);
  }
  const svg = renderSvg(scene, { width, height });
  const png = await renderAsync(svg, {
    logLevel: 'off',
    font: { fontFiles: [fallbackFontPath], defaultFontFamily: 'Liberation Sans', sansSerifFamily: 'Liberation Sans' },
  }, signal);
  const data = png.asPng();
  if (data.length > MAX_PNG_BYTES) throw new Error('The PNG exceeds the inline image size limit. Reduce scale to export this scene.');
  return { data: data.toString('base64'), width: png.width, height: png.height };
}

const timeMsSchema = z.number().nonnegative().default(0)
  .describe('Time in milliseconds at which to sample scene motion for PNG');

export function registerRenderTools(server: McpServer, store: SceneStore): void {
  server.registerTool(
    'design_preview',
    {
      title: 'Preview a design scene',
      description: 'Render the current scene and return an inline PNG preview with its dimensions and scene revision.',
      inputSchema: {
        sceneId: sceneIdSchema,
        maxDimension: z.number().int().min(1).max(2048).default(1024)
          .describe('Maximum width and height in pixels. Smaller scenes keep their original size.'),
        timeMs: timeMsSchema,
      },
    },
    async ({ sceneId, maxDimension, timeMs }, { signal }) => {
      const scene = store.get(sceneId);
      const scale = Math.min(1, maxDimension / Math.max(scene.width, scene.height));
      const { data, width, height } = await renderPng(sampleScene(scene, timeMs), scale, signal);
      return {
        content: [{ type: 'image', mimeType: 'image/png', data }],
        structuredContent: { sceneId, revision: scene.revision, width, height, format: 'png', timeMs },
      };
    },
  );

  server.registerTool(
    'design_export',
    {
      title: 'Export a design scene',
      description: 'Export the scene as SVG text with motion or as an inline PNG sampled at a specific time.',
      inputSchema: {
        sceneId: sceneIdSchema,
        format: z.enum(['svg', 'png']),
        scale: z.number().positive().max(4).default(1)
          .describe('Multiplier for the original scene dimensions when exporting PNG'),
        timeMs: timeMsSchema,
      },
    },
    async ({ sceneId, format, scale, timeMs }, { signal }) => {
      const scene = store.get(sceneId);
      const metadata = { sceneId, revision: scene.revision, format, mimeType: format === 'svg' ? 'image/svg+xml' : 'image/png' };
      if (format === 'svg') {
        const text = renderSvg(scene);
        if (Buffer.byteLength(JSON.stringify(text)) > MAX_SVG_JSON_BYTES) {
          throw new Error('The scene exceeds the inline SVG size limit.');
        }
        return {
          content: [{ type: 'text', text }],
          structuredContent: { ...metadata, width: scene.width, height: scene.height },
        };
      }
      const { data, width, height } = await renderPng(sampleScene(scene, timeMs), scale, signal);
      return {
        content: [{ type: 'image', mimeType: 'image/png', data }],
        structuredContent: { ...metadata, width, height, timeMs },
      };
    },
  );
}
