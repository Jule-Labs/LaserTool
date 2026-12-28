import { worldPoint } from './project.mjs';
// Display/layout geometry only; these helpers never generate manufacturing output.
export function groupBounds(doc, groups) {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const g of groups) for (const item of g.items) for (const p of (item.draw||doc.paths[item.index]).points) {
    const {x,y} = worldPoint(p,g,item);
    b.minX = Math.min(b.minX, x); b.minY = Math.min(b.minY, y);
    b.maxX = Math.max(b.maxX, x); b.maxY = Math.max(b.maxY, y);
  }
  return b;
}
export function contains(outer, inner) {
  return inner.minX >= outer.minX && inner.minY >= outer.minY && inner.maxX <= outer.maxX && inner.maxY <= outer.maxY;
}
export function outsideBed(b, bed) {
  const epsilon = 1e-7; // Floating-point translations onto an edge are not overflows.
  return !contains({ minX: -epsilon, minY: -epsilon, maxX: bed.width + epsilon, maxY: bed.height + epsilon }, b);
}
export function placement(b, bed, mode, margin) {
  if (!Number.isFinite(margin) || margin < 0 || margin >= Math.min(bed.width, bed.height) / 2) throw new Error('Margin must be at least 0 and less than half the bed size.');
  if (![b.minX,b.minY,b.maxX,b.maxY].every(Number.isFinite)) throw new Error('Select artwork to place.');
  const width = b.maxX - b.minX, height = b.maxY - b.minY;
  if (!['corner', 'center'].includes(mode)) throw new Error('Unknown placement mode.');
  const x = mode === 'center' ? (bed.width - width) / 2 : margin;
  const y = mode === 'center' ? (bed.height - height) / 2 : margin;
  return { dx: x - b.minX, dy: y - b.minY, fits: width <= bed.width - 2 * margin + 1e-7 && height <= bed.height - 2 * margin + 1e-7 };
}
export function translate(groups, dx, dy) {
  if (![dx,dy].every(Number.isFinite) || groups.some(g => Math.abs(g.dx + dx) > 1e7 || Math.abs(g.dy + dy) > 1e7)) throw new Error('Placement exceeds the study coordinate limit.');
  // Validate the entire edit before mutating any group.
  for (const g of groups) { g.dx += dx; g.dy += dy; }
}
