import { eases, spring } from 'animejs';

export type EaseFn = (t: number) => number;

export const PARAMETERIZED_EASE_FACTORIES = new Set([
  'in',
  'out',
  'inOut',
  'outIn',
  'inBack',
  'outBack',
  'inOutBack',
  'outInBack',
  'inElastic',
  'outElastic',
  'inOutElastic',
  'outInElastic',
]);

export function resolveEaseFunction(expr: string): EaseFn | null {
  const trimmed = expr.trim();
  if (trimmed === 'linear' || trimmed === 'none') {
    return eases.linear;
  }

  if (trimmed.startsWith('spring(')) {
    const inner = trimmed.slice(7, -1).trim();
    if (!inner) {
      const s = spring();
      return (t: number) => s.ease(t);
    }
    try {
      const normalized = inner
        .replace(/([a-zA-Z_$][\w$]*)\s*:/g, '"$1":')
        .replace(/:\s*(-?)\.(\d+)/g, ': $10.$2')
        .replace(/,\s*([}\]])/g, '$1');
      const parsed = JSON.parse(normalized) as Record<string, number>;
      const s = spring(parsed);
      return (t: number) => s.ease(t);
    } catch {
      return null;
    }
  }

  const match = /^([A-Za-z]+)(?:\(([^)]*)\))?$/.exec(trimmed);
  if (!match) return null;
  const fnName = match[1] ?? '';
  const rawArgs = match[2]
    ? match[2]
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n))
    : [];

  const entry = (eases as Record<string, unknown>)[fnName];
  if (typeof entry !== 'function') return null;

  if (PARAMETERIZED_EASE_FACTORIES.has(fnName)) {
    return (entry as (...args: number[]) => EaseFn)(...rawArgs);
  }
  return entry as EaseFn;
}
