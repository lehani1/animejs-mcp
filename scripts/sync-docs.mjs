#!/usr/bin/env node
/**
 * Deterministic documentation and API surface sync script for Anime.js v4.
 * Fetches all documentation pages from https://animejs.com/documentation,
 * fetches https://animejs.com/assets/json/easings.json, and extracts subpath
 * exports from the locally installed animejs npm package.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'src', 'data');
const DOCS_INDEX_URL = 'https://animejs.com/documentation';
const EASINGS_URL = 'https://animejs.com/assets/json/easings.json';
const CONCURRENCY = 16;
const MAX_RETRIES = 3;

function decodeHtmlEntities(str) {
  return str
    .replace(/&#039;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function stripTags(html) {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

function convertTable(tableHtml) {
  const rows = [];
  const rowMatches = tableHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const rowHtml of rowMatches) {
    const cells = [];
    const cellMatches = rowHtml.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || [];
    for (const cell of cellMatches) {
      const inner = cell
        .replace(/<t[hd][^>]*>/i, '')
        .replace(/<\/t[hd]>/i, '')
        .replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, ' ($1)')
        .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
        .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2')
        .replace(/<br\s*\/?>/gi, ' ');
      cells.push(stripTags(inner).replace(/\|/g, '\\|'));
    }
    if (cells.length > 0) rows.push(cells);
  }
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const normalizeRow = (r) =>
    '| ' + Array.from({ length: colCount }, (_, i) => r[i] ?? '').join(' | ') + ' |';
  const lines = [normalizeRow(rows[0]), '| ' + Array(colCount).fill('---').join(' | ') + ' |'];
  for (const r of rows.slice(1)) lines.push(normalizeRow(r));
  return '\n' + lines.join('\n') + '\n';
}

function htmlToMarkdown(html) {
  let out = html;

  // Preserve code blocks first via placeholders
  const codeBlocks = [];
  out = out.replace(
    /<pre[^>]*>\s*<code(?:[^>]*class="[^"]*language-([^"\s]+)[^"]*")?[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_, lang, code) => {
      const idx = codeBlocks.length;
      const clean = decodeHtmlEntities(code.replace(/<[^>]+>/g, '')).trimEnd();
      codeBlocks.push(`\n\`\`\`${lang || 'js'}\n${clean}\n\`\`\`\n`);
      return `__CODE_BLOCK_${idx}__`;
    }
  );

  // Convert tables via placeholders
  const tables = [];
  out = out.replace(/<table[^>]*>[\s\S]*?<\/table>/gi, (tbl) => {
    const idx = tables.length;
    tables.push(convertTable(tbl));
    return `__TABLE_BLOCK_${idx}__`;
  });

  // Remove breadcrumb and h1 (stored in structured metadata)
  out = out.replace(/<div class="docs-breadcrumb[\s\S]*?<\/div>/i, '');
  out = out.replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, '');

  // Headings
  out = out.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, inner) => `\n## ${stripTags(inner)}\n`);
  out = out.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, inner) => `\n### ${stripTags(inner)}\n`);
  out = out.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_, inner) => `\n#### ${stripTags(inner)}\n`);

  // Inline code, links, emphasis, lists, paragraphs
  out = out.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, c) => `\`${decodeHtmlEntities(c.replace(/<[^>]+>/g, ''))}\``);
  out = out.replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => {
    const label = stripTags(text);
    if (!label) return '';
    if (href.startsWith('#')) return label;
    return `[${label}](${href})`;
  });
  out = out.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => `**${stripTags(t)}**`);
  out = out.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => `*${stripTags(t)}*`);
  out = out.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, t) => ` (${stripTags(t)})`);
  out = out.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `\n- ${stripTags(t)}`);
  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, t) => `\n${decodeHtmlEntities(t.replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim()}\n`);
  out = out.replace(/<[^>]+>/g, '');
  out = decodeHtmlEntities(out);

  // Restore placeholders
  out = out.replace(/__CODE_BLOCK_(\d+)__/g, (_, i) => codeBlocks[Number(i)]);
  out = out.replace(/__TABLE_BLOCK_(\d+)__/g, (_, i) => tables[Number(i)]);

  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function extractBalancedDiv(html, startPattern) {
  const m = startPattern.exec(html);
  if (!m) return null;
  const startIdx = m.index;
  let depth = 0;
  const tagRegex = /<\/?div\b[^>]*>/gi;
  tagRegex.lastIndex = startIdx;
  let match;
  while ((match = tagRegex.exec(html)) !== null) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) {
        return html.slice(startIdx, tagRegex.lastIndex);
      }
    } else {
      depth += 1;
    }
  }
  return null;
}

function parseDocPage(url, html) {
  const docsInfoMatch = /<div class="docs-info is-active"[^>]*data-id="([^"]+)"[^>]*>/i.exec(html);
  const id = docsInfoMatch ? docsInfoMatch[1] : url.replace(/^https:\/\/animejs\.com\/documentation\/?/, '').replace(/\//g, '-') || 'index';

  const contentDiv = extractBalancedDiv(html, /<div class="docs-info-content formatted-text"[^>]*>/i);
  if (!contentDiv) {
    throw new Error(`Missing .docs-info-content on ${url}`);
  }

  // Breadcrumbs & version
  const breadcrumbDiv = extractBalancedDiv(contentDiv, /<div class="docs-breadcrumb[^"]*"[^>]*>/i) || '';
  const breadcrumbs = [];
  const bcLinkRe = /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let bcMatch;
  let since = null;
  while ((bcMatch = bcLinkRe.exec(breadcrumbDiv)) !== null) {
    const href = bcMatch[1];
    const text = stripTags(bcMatch[2]);
    if (bcMatch[0].includes('docs-breadcrumb-version')) {
      since = text;
    } else if (href.startsWith('https://animejs.com/documentation')) {
      breadcrumbs.push({ title: text, url: href });
    }
  }

  const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(contentDiv);
  const title = h1Match ? stripTags(h1Match[1]) : id;

  const headings = [];
  const h2Re = /<h([23])[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hMatch;
  while ((hMatch = h2Re.exec(contentDiv)) !== null) {
    headings.push({ level: Number(hMatch[1]), id: hMatch[2], text: stripTags(hMatch[3]) });
  }

  const markdown = htmlToMarkdown(contentDiv);
  const firstParagraph = markdown
    .split('\n\n')
    .map((b) => b.trim())
    .find((b) => b && !b.startsWith('#') && !b.startsWith('```') && !b.startsWith('|'));
  const summary = headings[0]?.text || firstParagraph || title;

  // Code preview examples
  const examples = {};
  const previewSection = /<section class="code-preview"[\s\S]*?<\/section>/i.exec(html);
  if (previewSection) {
    const editorDiv = extractBalancedDiv(previewSection[0], /<div class="code-editor"[^>]*>/i) || previewSection[0];
    const preRe = /<pre[^>]*data-language="([^"]+)"[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi;
    let preMatch;
    while ((preMatch = preRe.exec(editorDiv)) !== null) {
      const lang = preMatch[1].toLowerCase();
      examples[lang] = decodeHtmlEntities(preMatch[2].replace(/<[^>]+>/g, '')).trim();
    }
  }

  const relPath = url.replace(/^https:\/\/animejs\.com\/documentation\/?/, '');
  const slug = relPath || 'index';
  const section = relPath ? relPath.split('/')[0] : 'index';

  return {
    id,
    slug,
    section,
    url,
    title,
    since,
    breadcrumbs,
    summary,
    headings,
    markdown,
    examples,
  };
}

async function fetchText(url) {
  let lastErr;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'animejs-mcp-doc-sync/1.0' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }
  throw lastErr;
}

async function extractPackageExports() {
  const pkgPath = path.join(ROOT, 'node_modules', 'animejs', 'package.json');
  const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8'));
  const exportsMap = {};

  for (const [subpath, target] of Object.entries(pkg.exports || {})) {
    if (subpath === './package.json') continue;
    const importName = subpath === '.' ? 'animejs' : `animejs/${subpath.slice(2)}`;
    const typesRel = typeof target === 'object' && target !== null ? target.types : null;
    let symbols = [];
    let dtsSample = '';
    if (typesRel) {
      const dtsPath = path.join(ROOT, 'node_modules', 'animejs', typesRel);
      try {
        const dts = await fs.readFile(dtsPath, 'utf8');
        dtsSample = dts.slice(0, 1200);
        const mod = await import(importName);
        symbols = Object.keys(mod).sort();
      } catch {
        // Fallback: parse export declarations from d.ts
        const dts = await fs.readFile(dtsPath, 'utf8');
        const names = new Set();
        for (const m of dts.matchAll(/export\s+(?:declare\s+)?(?:const|let|function|class|type|interface|enum)\s+([A-Za-z0-9_$]+)/g)) {
          names.add(m[1]);
        }
        for (const m of dts.matchAll(/export\s*\{([^}]+)\}/g)) {
          for (const part of m[1].split(',')) {
            const aliasMatch = /([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?/.exec(part.trim());
            if (aliasMatch) names.add(aliasMatch[2] || aliasMatch[1]);
          }
        }
        symbols = [...names].sort();
      }
    }
    exportsMap[importName] = {
      subpath,
      types: typesRel,
      symbols,
    };
  }

  return {
    version: pkg.version,
    exports: exportsMap,
  };
}

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  if (process.argv.includes('--exports-only')) {
    const pkgExports = await extractPackageExports();
    await fs.writeFile(path.join(DATA_DIR, 'exports.json'), JSON.stringify(pkgExports, null, 2));
    console.log(`Updated exports.json (${Object.keys(pkgExports.exports).length} subpaths).`);
    return;
  }

  console.log('Fetching documentation index and easings.json...');
  const [indexHtml, easingsRaw] = await Promise.all([
    fetchText(DOCS_INDEX_URL),
    fetchText(EASINGS_URL),
  ]);

  const easingsJson = JSON.parse(easingsRaw);
  await fs.writeFile(path.join(DATA_DIR, 'easings.json'), JSON.stringify(easingsJson, null, 2));

  // Extract unique doc URLs in sidebar order
  const hrefMatches = indexHtml.matchAll(/href="(https:\/\/animejs\.com\/documentation[^"#]*)"/g);
  const urls = [];
  const seen = new Set();
  for (const m of hrefMatches) {
    const u = m[1].replace(/\/+$/, '');
    if (!seen.has(u)) {
      seen.add(u);
      urls.push(u);
    }
  }
  console.log(`Discovered ${urls.length} documentation URLs.`);

  const pages = new Array(urls.length);
  const failures = [];
  let nextIdx = 0;

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= urls.length) break;
      const url = urls[idx];
      try {
        const html = idx === 0 && url === DOCS_INDEX_URL ? indexHtml : await fetchText(url);
        pages[idx] = parseDocPage(url, html);
      } catch (err) {
        failures.push({ url, error: String(err) });
      }
      if ((idx + 1) % 50 === 0) {
        console.log(`Processed ${idx + 1}/${urls.length} pages...`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  if (failures.length > 0) {
    console.error('Failures encountered:', failures);
    process.exitCode = 1;
    return;
  }

  const sectionCounts = {};
  for (const p of pages) {
    sectionCounts[p.section] = (sectionCounts[p.section] || 0) + 1;
  }

  const corpus = {
    source: DOCS_INDEX_URL,
    syncedAt: new Date().toISOString(),
    totalPages: pages.length,
    sectionCounts,
    pages,
  };

  await fs.writeFile(path.join(DATA_DIR, 'docs-corpus.json'), JSON.stringify(corpus, null, 2));

  const pkgExports = await extractPackageExports();
  await fs.writeFile(path.join(DATA_DIR, 'exports.json'), JSON.stringify(pkgExports, null, 2));

  console.log('Sync complete!');
  console.log('Pages per section:', sectionCounts);
  console.log(`animejs version: ${pkgExports.version}, subpath exports: ${Object.keys(pkgExports.exports).length}`);
}

main();
