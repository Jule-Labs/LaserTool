// Adapt resolved study paths to the existing SVG import and job planner.
function polyline(points, closed, height) {
  const tag = closed ? 'polygon' : 'polyline';
  return (
    '<' +
    tag +
    ' points="' +
    points
      .slice(0, closed ? -1 : undefined)
      .map((p) => p.x + ',' + (height - p.y))
      .join(' ') +
    '"/>'
  );
}
function svg(w, h, body) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    'mm" height="' +
    h +
    'mm" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" fill="none" stroke="#111111" stroke-width="0.1">' +
    body +
    '</svg>'
  );
}
function prepare(request, doc) {
  const { layout, sources } = request;
  if (
    !layout.groups.some(
      (g) => g.construction || g.hidden || g.locked || g.children || g.shape || g.items.some((i) => i.draw),
    )
  )
    return request;
  const paths = [];
  const groups = layout.groups
    .filter((g) => !g.construction)
    .map(({ shape, children, locked, hidden, ...g }) => ({
      ...g,
      items: g.items.map(({ draw, ...item }) => {
        if (draw) {
          item.index = doc.paths.length + paths.length;
          paths.push(polyline(draw.points, draw.closed, 1));
        }
        return item;
      }),
    }));
  if (!groups.length) throw Error('Draw or include production artwork first.');
  return {
    ...request,
    layout: { ...layout, groups },
    sources: paths.length
      ? [...sources, { name: 'Drawing.svg', format: 'svg', text: svg(1, 1, paths.join('')) }]
      : sources,
  };
}
async function artwork(doc, layout, bed) {
  const { worldPoint } = await import('./ui/project.mjs');
  let body = '';
  for (const layer of layout.layers)
    if (layer.visible)
      for (const g of layout.groups)
        if (g.layerId === layer.id && !g.construction && !g.hidden) {
          body += '<g stroke="' + layer.color + '">';
          for (const item of g.items) {
            const path = item.draw || doc.paths[item.index];
            body += polyline(
              path.points.map((p) => worldPoint(p, g, item)),
              path.closed,
              bed.height,
            );
          }
          body += '</g>';
        }
  if (!body) throw Error('No visible artwork to export.');
  return svg(bed.width, bed.height, body);
}
module.exports = { prepare, artwork };
