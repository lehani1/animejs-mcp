const RAW_EXPR_PREFIXES = [
  'stagger(',
  'spring(',
  'cubicBezier(',
  'linear(',
  'steps(',
  'irregular(',
  'eases.',
  'utils.',
  'svg.',
  'text.',
  'onScroll(',
];

export function isRawJsExpression(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (RAW_EXPR_PREFIXES.some((p) => trimmed.startsWith(p))) return true;
  if (/^(\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>/.test(trimmed)) return true;
  if (/^function\s*\(/.test(trimmed)) return true;
  return false;
}

const SYMBOL_MATCHERS: Array<[RegExp, string]> = [
  [/\bstagger\(/, 'stagger'],
  [/\bspring\(/, 'spring'],
  [/\bcubicBezier\(/, 'cubicBezier'],
  [/\blinear\(/, 'linear'],
  [/\bsteps\(/, 'steps'],
  [/\birregular\(/, 'irregular'],
  [/\beases\./, 'eases'],
  [/\butils\./, 'utils'],
  [/\bonScroll\(/, 'onScroll'],
];

export function collectAnimeSymbols(value: unknown, into: Set<string>): void {
  if (typeof value === 'string') {
    for (const [pattern, sym] of SYMBOL_MATCHERS) {
      if (pattern.test(value)) into.add(sym);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectAnimeSymbols(item, into);
    return;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectAnimeSymbols(v, into);
  }
}

export function textResult(text: string) {
  return {
    content: [{ type: 'text' as const, text }],
  };
}

export function jsonResult(data: unknown, summary?: string) {
  const json = JSON.stringify(data, null, 2);
  const text = summary ? `${summary}\n\n\`\`\`json\n${json}\n\`\`\`` : json;
  return textResult(text);
}

export function codeResult(opts: {
  title: string;
  imports: string;
  code: string;
  html?: string;
  css?: string;
  notes?: string[];
  data?: unknown;
  docUrl?: string;
}) {
  const sections: string[] = [`# ${opts.title}`];
  if (opts.docUrl) {
    sections.push(`Docs: ${opts.docUrl}`);
  }
  sections.push(`\`\`\`js\n${opts.imports ? `${opts.imports}\n\n` : ''}${opts.code}\n\`\`\``);
  if (opts.html) {
    sections.push(`## HTML\n\`\`\`html\n${opts.html}\n\`\`\``);
  }
  if (opts.css) {
    sections.push(`## CSS\n\`\`\`css\n${opts.css}\n\`\`\``);
  }
  if (opts.notes && opts.notes.length > 0) {
    sections.push(`## Notes\n${opts.notes.map((n) => `- ${n}`).join('\n')}`);
  }
  if (opts.data !== undefined) {
    sections.push(`## Evaluated Output\n\`\`\`json\n${JSON.stringify(opts.data, null, 2)}\n\`\`\``);
  }
  return textResult(sections.join('\n\n'));
}

export function formatJsValue(value: unknown, indent = 0, detectRawExpressions = false): string {
  const pad = '  '.repeat(indent);
  const nextPad = '  '.repeat(indent + 1);

  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') {
    if (detectRawExpressions && isRawJsExpression(value)) return value.trim();
    return JSON.stringify(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every((v) => typeof v !== 'object' || v === null) && value.length <= 6) {
      return `[${value.map((v) => formatJsValue(v, 0, detectRawExpressions)).join(', ')}]`;
    }
    return `[\n${value.map((v) => `${nextPad}${formatJsValue(v, indent + 1, detectRawExpressions)}`).join(',\n')},\n${pad}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return '{}';
    const lines = entries.map(([k, v]) => {
      const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
      return `${nextPad}${key}: ${formatJsValue(v, indent + 1, detectRawExpressions)}`;
    });
    return `{\n${lines.join(',\n')},\n${pad}}`;
  }
  return String(value);
}

export function formatParamObject(
  params: Record<string, unknown>,
  rawExpressionKeys: Set<string> = new Set(),
  indent = 0,
  detectNestedExpressions = true
): string {
  const pad = '  '.repeat(indent);
  const nextPad = '  '.repeat(indent + 1);
  const entries = Object.entries(params).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return '{}';

  const lines = entries.map(([k, v]) => {
    const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
    if (rawExpressionKeys.has(k) && typeof v === 'string') {
      return `${nextPad}${key}: ${v}`;
    }
    return `${nextPad}${key}: ${formatJsValue(v, indent + 1, detectNestedExpressions)}`;
  });
  return `{\n${lines.join(',\n')},\n${pad}}`;
}

export function buildImportStatement(
  symbols: string[],
  subpath: string = 'animejs',
  useSubpath = false
): string {
  const pkg = useSubpath ? subpath : 'animejs';
  return `import { ${symbols.join(', ')} } from '${pkg}';`;
}
