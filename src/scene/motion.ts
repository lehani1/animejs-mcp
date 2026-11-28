import type { Scene, SceneNode } from './model.js';

export function sampleScene(scene: Scene, timeMs: number): Scene {
  const nodes = scene.nodes.map(node => {
    const { motion, ...base } = node;
    if (!motion) return base;
    const progress = Math.min(1, Math.max(0, timeMs / motion.durationMs));
    return { ...base, x: base.x + motion.dx * progress, y: base.y + motion.dy * progress };
  });
  return { ...scene, nodes };
}

export function svgMotion(node: SceneNode): string {
  if (!node.motion) return '';
  const { durationMs, dx, dy } = node.motion;
  return `<animateTransform attributeName="transform" type="translate" from="0 0" to="${dx} ${dy}" dur="${durationMs}ms" fill="freeze"/>`;
}
