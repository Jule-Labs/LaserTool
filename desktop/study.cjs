// Offline layout schema. Geometry is always rebuilt from the retained DXF.
const MAX_COORD = 1e7;
function validateLayout(layout, count) {
  if (!layout || !Array.isArray(layout.groups) || layout.groups.length < 1 || layout.groups.length > count) throw new Error('Invalid study groups');
  const seen = new Set();
  const groups = layout.groups.map(g => {
    if (!g || !Number.isFinite(g.dx) || !Number.isFinite(g.dy) || Math.abs(g.dx) > MAX_COORD || Math.abs(g.dy) > MAX_COORD || !Array.isArray(g.items) || !g.items.length) throw new Error('Invalid placement');
    for (const { index: i, dx, dy } of g.items) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) > MAX_COORD || Math.abs(dy) > MAX_COORD) throw new Error('Invalid outline offset');
      if (!Number.isInteger(i) || i < 0 || i >= count || seen.has(i)) throw new Error('Invalid or duplicate outline reference');
      seen.add(i);
    }
    return { items: g.items.map(({ index, dx, dy }) => ({ index, dx, dy })), dx: g.dx, dy: g.dy };
  });
  if (seen.size !== count) throw new Error('Study must retain every imported outline');
  return { groups };
}
function initialLayout(doc) {
  // Connect only endpoints within 1e-6 mm; no healing or geometry modification.
  // Check adjacent spatial buckets and real distance (agie uses one rounded bucket).
  const parent = doc.paths.map((_, i) => i), cells = new Map(), tolerance = 1e-6;
  const root = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  doc.paths.forEach((p, i) => {
    if (p.closed) return;
    for (const point of [p.points[0], p.points.at(-1)]) {
      const x = Math.floor(point.x / tolerance), y = Math.floor(point.y / tolerance);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const entry of cells.get(`${x + dx},${y + dy}`) || []) {
          if (Math.hypot(entry.point.x - point.x, entry.point.y - point.y) <= tolerance) parent[root(i)] = root(entry.i);
        }
      }
      const key = `${x},${y}`; if (!cells.has(key)) cells.set(key, []); cells.get(key).push({ point, i });
    }
  });
  const sourceGroups=new Map();doc.paths.forEach((p,i)=>{if(p.group){if(sourceGroups.has(p.group))parent[root(i)]=root(sourceGroups.get(p.group));else sourceGroups.set(p.group,i);}});
  const groups = new Map();
  doc.paths.forEach((_, i) => { const key = root(i); if (!groups.has(key)) groups.set(key, { items: [], dx: 0, dy: 0 }); groups.get(key).items.push({ index: i, dx: 0, dy: 0 }); });
  return { groups: [...groups.values()] };
}
module.exports = { validateLayout, initialLayout };
