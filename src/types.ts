export const DOC_SECTIONS = [
  'index',
  'getting-started',
  'timer',
  'animation',
  'timeline',
  'animatable',
  'draggable',
  'layout',
  'scope',
  'events',
  'svg',
  'text',
  'utilities',
  'easings',
  'web-animation-api',
  'engine',
  'adapters',
] as const;

export type DocSection = (typeof DOC_SECTIONS)[number];

export interface DocBreadcrumb {
  title: string;
  url: string;
}

export interface DocHeading {
  level: number;
  id: string;
  text: string;
}

export interface DocExamples {
  js?: string;
  html?: string;
  css?: string;
  [lang: string]: string | undefined;
}

export interface DocPage {
  id: string;
  slug: string;
  section: DocSection;
  url: string;
  title: string;
  since: string | null;
  breadcrumbs: DocBreadcrumb[];
  summary: string;
  headings: DocHeading[];
  markdown: string;
  examples: DocExamples;
}

export interface DocsCorpus {
  source: string;
  syncedAt: string;
  totalPages: number;
  sectionCounts: Record<string, number>;
  pages: DocPage[];
}

export interface SubpathExport {
  subpath: string;
  types: string | null;
  symbols: string[];
}

export interface PackageExports {
  version: string;
  exports: Record<string, SubpathExport>;
}

export type EasingsCatalog = Record<string, unknown>;
