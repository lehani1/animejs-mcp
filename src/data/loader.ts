import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DocPage, DocsCorpus, EasingsCatalog, PackageExports } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works from both src/data (tsx/vitest) and dist/data (compiled)
const DATA_CANDIDATES = [
  path.resolve(__dirname),
  path.resolve(__dirname, '../../src/data'),
];

function resolveDataFile(filename: string): string {
  for (const dir of DATA_CANDIDATES) {
    const candidate = path.join(dir, filename);
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Data file not found: ${filename}. Run "npm run sync-docs" first.`);
}

let cachedCorpus: DocsCorpus | null = null;
let cachedPagesBySlug: Map<string, DocPage> | null = null;
let cachedExports: PackageExports | null = null;
let cachedEasings: EasingsCatalog | null = null;

export function getDocsCorpus(): DocsCorpus {
  if (!cachedCorpus) {
    const raw = fs.readFileSync(resolveDataFile('docs-corpus.json'), 'utf8');
    cachedCorpus = JSON.parse(raw) as DocsCorpus;
    cachedPagesBySlug = new Map(cachedCorpus.pages.map((p) => [p.slug, p]));
  }
  return cachedCorpus;
}

export function getDocPageBySlug(slug: string): DocPage | undefined {
  getDocsCorpus();
  const normalized = slug.replace(/^\/+|\/+$/g, '').replace(/^documentation\/?/, '') || 'index';
  return cachedPagesBySlug?.get(normalized);
}

export function getPackageExports(): PackageExports {
  if (!cachedExports) {
    const raw = fs.readFileSync(resolveDataFile('exports.json'), 'utf8');
    cachedExports = JSON.parse(raw) as PackageExports;
  }
  return cachedExports;
}

export function getEasingsCatalog(): EasingsCatalog {
  if (!cachedEasings) {
    const raw = fs.readFileSync(resolveDataFile('easings.json'), 'utf8');
    cachedEasings = JSON.parse(raw) as EasingsCatalog;
  }
  return cachedEasings;
}
