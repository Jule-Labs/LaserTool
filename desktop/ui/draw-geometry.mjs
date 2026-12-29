import { clip as C, parse, fonts, raw } from './draw-lib.mjs';
export const point = (x, y) => ({ x, y }),
  add = (a, b) => point(a.x + b.x, a.y + b.y),
  sub = (a, b) => point(a.x - b.x, a.y - b.y),
  mul = (a, n) => point(a.x * n, a.y * n),
  dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  lerp = (a, b, t) => add(a, mul(sub(b, a), t)),
  rad = Math.PI / 180,
  polar = (c, r, a) => add(c, point(r * Math.cos(a * rad), r * Math.sin(a * rad))),
  angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) / rad;
export const check = (v, m = 'Enter positive dimensions.') => {
  if (!v) throw Error(m);
};
export function project(p, a, b) {
  const d = sub(b, a),
    t = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / (d.x * d.x + d.y * d.y || 1)));
  return { t, p: lerp(a, b, t) };
}
export function cross(a, b, c, d, extend = false) {
  const u = sub(b, a),
    v = sub(d, c),
    w = sub(c, a),
    k = u.x * v.y - v.x * u.y;
  if (Math.abs(k) < 1e-10) return;
  const t = (w.x * v.y - w.y * v.x) / k,
    s = (w.x * u.y - w.y * u.x) / k;
  if ((extend || (t >= 0 && t <= 1)) && s >= 0 && s <= 1) return lerp(a, b, t);
}
export function line(points, closed = false) {
  const ps = points.map(({ x, y }) => point(x, y)).filter((p, i, a) => !i || dist(p, a[i - 1]) > 1e-8);
  if (closed && ps.length && dist(ps[0], ps.at(-1)) < 1e-8) ps.pop();
  check(ps.length >= (closed ? 3 : 2), 'Add more distinct points.');
  if (closed) {
    ps.push({ ...ps[0] });
    check(Math.abs(area(ps)) > 1e-9, 'A closed shape needs area.');
  }
  return { points: ps, closed };
}
export const area = (ps) => ps.slice(1).reduce((s, p, i) => s + ps[i].x * p.y - p.x * ps[i].y, 0) / 2;
export function simplify(ps, tol) {
  if (ps.length <= 2 || !tol) return ps;
  const keep = new Set([0, ps.length - 1]),
    stack = [[0, ps.length - 1]];
  while (stack.length) {
    let [a, b] = stack.pop(),
      best = tol,
      k;
    for (let i = a + 1; i < b; i++) {
      const d = dist(ps[i], project(ps[i], ps[a], ps[b]).p);
      if (d > best) {
        best = d;
        k = i;
      }
    }
    if (k) {
      keep.add(k);
      stack.push([a, k], [k, b]);
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => ps[i]);
}
export function arcThrough(a, b, c) {
  const u = sub(b, a),
    v = sub(c, a),
    k = 2 * (u.x * v.y - u.y * v.x);
  check(Math.abs(k) > 1e-7, 'Arc points must not be collinear.');
  const m = u.x * u.x + u.y * u.y,
    n = v.x * v.x + v.y * v.y,
    o = add(a, point((m * v.y - n * u.y) / k, (n * u.x - m * v.x) / k));
  const start = angle(o, a),
    s = (angle(o, c) - start + 360) % 360;
  return { kind: 'Arc', ...o, radius: dist(a, o), start, sweep: k > 0 ? s : s - 360, closure: 'Open' };
}
function circular(o, rx, ry, start, sweep) {
  check(
    rx > 0 && ry > 0 && Math.abs(sweep) > 0 && Math.abs(sweep) <= 360,
    'Check radii and sweep (up to 360°).',
  );
  const count = Math.max(
    3,
    Math.min(4096, Math.ceil((Math.abs(sweep) / 90) * Math.max(10, Math.sqrt(Math.max(rx, ry) / 0.03)))),
  );
  // Include all four axis extrema so complete ellipses retain exact spans.
  const n = Math.abs(sweep) === 360 ? 4 * Math.ceil(count / 4) : count;
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (start + (sweep * i) / n) * rad;
    return add(o, point(rx * Math.cos(a), ry * Math.sin(a)));
  });
}
export function corners(ps, radii, style) {
  const out = [];
  ps.forEach((b, i) => {
    const a = ps[(i - 1 + ps.length) % ps.length],
      c = ps[(i + 1) % ps.length];
    const u = mul(sub(a, b), 1 / dist(a, b)),
      v = mul(sub(c, b), 1 / dist(c, b));
    const half = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) / 2;
    const r = radii[i] || 0;
    if (!r || Math.abs(half - Math.PI / 2) < 1e-6) return out.push(b);
    const d = style === 'Round' ? r / Math.tan(half) : r;
    check(d > 0 && d <= Math.min(dist(a, b), dist(c, b)) / 2 + 1e-7, 'Radius exceeds the available edge.');
    const p = add(b, mul(u, d)),
      q = add(b, mul(v, d));
    if (style === 'Chamfer') return out.push(p, q);
    const o = style === 'Inset' ? b : add(b, mul(add(u, v), d / (1 + Math.cos(2 * half))));
    const sweep = ((angle(o, q) - angle(o, p) + 540) % 360) - 180;
    out.push(...circular(o, r, r, angle(o, p), sweep));
  });
  return out;
}
export function splitCubic(a, b, t) {
  const c = lerp(a, a.out || a, t),
    d = lerp(a.out || a, b.in || b, t),
    e = lerp(b.in || b, b, t),
    f = lerp(c, d, t),
    g = lerp(d, e, t);
  return [
    { ...a, out: c },
    { ...lerp(f, g, t), in: f, out: g },
    { ...b, in: e },
  ];
}
function flatten(a, b, ps, depth = 0) {
  const off = (p) => dist(p, project(p, a, b).p);
  if (depth >= 13 || Math.max(off(a.out || a), off(b.in || b)) < 0.015) {
    ps.push(b);
    return;
  }
  const [x, y, z] = splitCubic(a, b, 0.5);
  flatten(x, y, ps, depth + 1);
  flatten(y, z, ps, depth + 1);
}
// Interpolate every click. Adjacent spans share the tangent bisector,
// but use their own chord lengths so a long span cannot pull a short one away.
export function spline(points, closed = false) {
  check(points.length >= (closed ? 3 : 2), 'Add another point.');
  const count = points.length;
  return points.map((p, i) => {
    const prev = i || closed ? points[(i + count - 1) % count] : null;
    const next = i < count - 1 || closed ? points[(i + 1) % count] : null;
    const before = prev && dist(prev,p), after = next && dist(p,next);
    check((!prev || before > 1e-6) && (!next || after > 1e-6), 'Separate coincident anchors.');
    const zero = point(0,0);
    const incoming = prev ? mul(sub(p,prev),1/before) : zero;
    const outgoing = next ? mul(sub(next,p),1/after) : zero;
    const tangent = mul(add(incoming,outgoing),prev && next ? 1/6 : 1/3);
    const node = point(p.x,p.y);
    if (dist(tangent,zero) > 1e-9) {
      if (prev) node.in = sub(p,mul(tangent,before));
      if (next) node.out = add(p,mul(tangent,after));
    }
    return node;
  });
}

// Keep the other handle's reach when rotating a smooth tangent.
export function moveHandle(node, key, q, independent, symmetric) {
  const opposite = key === 'in' ? 'out' : 'in';
  const length = dist(node,q);
  if (length < 1e-8) { delete node[key]; return; }
  node[key] = point(q.x,q.y);
  if (independent || !node[opposite]) return;
  const reach = symmetric ? length : dist(node,node[opposite]);
  node[opposite] = add(node,mul(sub(node,q),reach/length));
}

export function curve(nodes, closed) {
  const ps = [nodes[0]];
  for (let i = 1; i < nodes.length + (closed ? 1 : 0); i++) {
    flatten(nodes[i - 1], nodes[i % nodes.length], ps);
    check(ps.length < 250000, 'Curve is too complex.');
  }
  return line(ps, closed);
}
export function sample(ps) {
  let len = 0;
  const segments = ps
    .slice(1)
    .map((b, i) => {
      const a = ps[i],
        l = dist(a, b);
      len += l;
      return { a, b, l, end: len };
    })
    .filter((s) => s.l);
  check(len > 0, 'Choose a guide with length.');
  return {
    len,
    at(d) {
      const s = segments.find((v) => v.end >= d) || segments.at(-1);
      return { ...lerp(s.a, s.b, 1 + (d - s.end) / s.l), angle: angle(s.a, s.b) };
    },
  };
}
const cache = new Map();
function fontFor(s) {
  const key = s.font + '-' + (s.bold ? 700 : 400) + '-' + (s.italic ? 'italic' : 'normal');
  if (!Object.hasOwn(fonts, key)) return null;
  if (!cache.has(key))
    cache.set(key, parse(Uint8Array.from(atob(fonts[key]), (c) => c.charCodeAt(0)).buffer));
  return cache.get(key);
}
export function coverage(s, text) {
  check(text.length <= 500, 'Use up to 500 characters.');
  const chars = [...new Set(text.replaceAll('\n', ''))];
  const font = fontFor(s);
  const missing = font ? chars.filter(c => !font.charToGlyph(c).index) : chars;
  const alternatives = [];
  if (!font || missing.length) {
    for (const family of new Set([s.font, 'inter', 'ibm-plex-mono', 'roboto-slab'])) {
      for (const italic of s.italic ? [true, false] : [false]) {
        const option = fontFor({ ...s, font: family, italic });
        if (option && chars.every(c => option.charToGlyph(c).index)) {
          alternatives.push({font: family, italic});
          break;
        }
      }
    }
  }
  return {available: !!font, missing, count: chars.length, alternatives};
}
export function detachText(s) {
  const {guide, reverse, ...plain} = s;
  const anchor = reverse ? guide.at(-1) : guide[0];
  return {...plain, x: anchor.x, y: anchor.y, align:'Left', baseline:0, offset:0, boxWidth:0};
}
function lettering(s, text) {
  const face = fontFor(s);
  check(face, 'This font style is unavailable. Choose a replacement.');
  const font = face,
    size = (s.height * font.unitsPerEm) / font.charToGlyph('H').yMax,
    paths = [];
  const route = s.guide && sample(s.reverse ? [...s.guide].reverse() : s.guide);
  check(
    text.length <= 500 && s.height > 0 && s.spacing > 0,
    'Use up to 500 characters and positive height and spacing.',
  );
  text.split('\n').forEach((row, n) => {
    const glyphs = Array.from(row, (c) => {
      const g = font.charToGlyph(c);
      check(g.index, 'Missing glyph ' + c);
      return g;
    });
    const widths = glyphs.map((g) => (g.advanceWidth * size) / font.unitsPerEm + s.tracking);
    const length = widths.reduce((a, b) => a + b, 0) - s.tracking;
    check(
      !s.boxWidth || route || length <= s.boxWidth + 0.00001,
      'Text overflows the box. Increase its width or reduce the height.',
    );
    let x =
      (s.offset || 0) +
      { Left: 0, Center: 0.5, Right: 1 }[s.align] * ((route?.len || s.boxWidth || 0) - length);
    if (route) check(x >= 0 && x + length <= route.len, 'Text overflows the guide.');
    glyphs.forEach((g, i) => {
      const start = route ? route.at(x) : point(s.x + x, s.y),
        a = (start.angle || 0) * rad;
      const map = (x, y) => {
        const dy = (s.baseline || 0) - n * s.spacing * s.height - y;
        return point(
          start.x + x * Math.cos(a) - dy * Math.sin(a),
          start.y + x * Math.sin(a) + dy * Math.cos(a),
        );
      };
      let ps = [];
      for (const c of g.getPath(0, 0, size).commands) {
        if (c.type === 'Z') {
          if (ps.length >= 3) paths.push(line(ps, true));
          ps = [];
          continue;
        }
        const p = map(c.x, c.y);
        if (c.type === 'M' || c.type === 'L') ps.push(p);
        else {
          const b = ps.at(-1),
            q = map(c.x1, c.y1),
            quad = c.type === 'Q';
          flatten(
            { ...b, out: quad ? lerp(b, q, 2 / 3) : q },
            { ...p, in: quad ? lerp(p, q, 2 / 3) : map(c.x2, c.y2) },
            ps,
          );
        }
      }
      x += widths[i];
    });
  });
  check(paths.length, 'Enter visible text.');
  return paths;
}
export function payload(s) {
  const record = (s.records || '').split('\n')[s.row - 1];
  if (s.text.includes('{value}')) check(record, 'Missing value for this row.');
  return s.text.replaceAll('{n}', String(s.counter)).replaceAll('{value}', () => record);
}
function code(s, text) {
  check(
    text.length && text.length <= 256 && s.width > 0,
    'Enter a payload of 1–256 characters and a positive width.',
  );
  const qr = s.kind === 'QR' || s.kind === 'Data Matrix',
    m = s.margin;
  check(Number.isInteger(m) && m >= (qr ? 4 : 10), 'Quiet margin too small.');
  const data = raw({ bcid: s.kind === 'Data Matrix' ? 'datamatrix' : qr ? 'qrcode' : 'code128', text })[0],
    paths = [];
  const unit = s.width / ((qr ? data.pixx : data.sbs.reduce((a, b) => a + b, 0)) + 2 * m);
  function bar(x, y, w, h) {
    const a = s.x + (x + m) * unit,
      b = s.y + (y + (qr ? m : 0)) * unit;
    paths.push(
      line([point(a, b), point(a + w * unit, b), point(a + w * unit, b + h * unit), point(a, b + h * unit)], true),
    );
  }
  if (qr) {
    for (let y = 0; y < data.pixy; y++)
      for (let x = 0; x < data.pixx; x++)
        if (data.pixs[y * data.pixx + x]) {
          let a = x;
          while (x + 1 < data.pixx && data.pixs[y * data.pixx + x + 1]) x++;
          bar(a, data.pixy - y - 1, x - a + 1, 1);
        }
  } else {
    let x = 0;
    check(s.height > 0);
    data.sbs.forEach((w, i) => {
      if (!(i % 2)) bar(x, 0, w, s.height / unit);
      x += w;
    });
  }
  return paths;
}
export function geometry(s) {
  const { x, y, width: w, height: h, radius: r, kind } = s,
    o = point(x, y);
  if (kind === 'Text') return lettering(s, payload(s));
  if (['QR', 'Barcode', 'Data Matrix'].includes(kind)) return code(s, payload(s));
  if (kind === 'Rectangle') {
    check(w > 0 && h > 0);
    const rs = [s.bl, s.br, s.tr, s.tl].map((v) => Math.max(0, Math.min(v || 0, w / 2, h / 2)));
    return [line(corners([o, point(x + w, y), point(x + w, y + h), point(x, y + h)], rs, s.style), true)];
  }
  if (kind === 'Ellipse') return [line(circular(o, w / 2, h / 2, 0, 360), true)];
  if (kind === 'Arc') {
    const ps = circular(o, r, r, s.start, s.sweep);
    if (s.closure === 'Sector' && Math.abs(s.sweep) < 360) ps.push(o);
    return [line(ps, s.closure !== 'Open' || Math.abs(s.sweep) === 360)];
  }
  if (kind === 'Line') {
    check(s.length > 0);
    return [line([o, polar(o, s.length, s.angle)])];
  }
  if (kind === 'Path') return [curve(s.nodes, s.closed)];
  if (kind === 'Freehand') return [line(simplify(s.nodes, s.tolerance), s.closed)];
  const star = kind === 'Star',
    count = s.sides * (star ? 2 : 1);
  check(
    ['Polygon', 'Star'].includes(kind) &&
      Number.isInteger(s.sides) &&
      s.sides >= 3 &&
      s.sides <= 256 &&
      r > 0 &&
      (!star || (s.inner > 0 && s.inner < r)),
    'Use 3–256 points and positive radii with the inner radius smaller.',
  );
  return [
    line(
      Array.from({ length: count }, (_, i) =>
        polar(o, star && i % 2 ? s.inner : r, s.angle + (360 * i) / count),
      ),
      true,
    ),
  ];
}
const scale = 10000,
  toInt = (p) => ({ X: Math.round(p.x * scale), Y: Math.round(p.y * scale) });
function decode(paths) {
  check(paths.length, 'No contours remain. Reduce the distance or check overlaps.');
  return paths.map((ps) =>
    line(
      ps.map((p) => point(p.X / scale, p.Y / scale)),
      true,
    ),
  );
}
function closed(ps) {
  return ps.map((p) => {
    check(p.closed, 'Select closed contours.');
    return p.points.slice(0, -1).map(toInt);
  });
}
export function boolean(a, b, op) {
  const c = new C.Clipper(),
    out = [];
  c.AddPaths(closed(a), C.PolyType.ptSubject, true);
  c.AddPaths(closed(b), C.PolyType.ptClip, true);
  check(
    c.Execute(C.ClipType['ct' + op], out, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd),
    'Boolean failed.',
  );
  return decode(out);
}
export function offsetPaths(ps, d, join, cap, limit) {
  check(d !== 0 && limit >= 1, 'Enter a nonzero offset and a valid miter limit.');
  const c = new C.ClipperOffset(limit, 100),
    out = [];
  const rings = ps.filter((p) => p.closed);
  if (rings.length) {
    const normalized = closed(boolean(rings, [], 'Union'));
    c.AddPaths(normalized, C.JoinType['jt' + join], C.EndType.etClosedPolygon);
  }
  for (const p of ps.filter((p) => !p.closed)) {
    check(d > 0, 'Use positive offset for open paths.');
    c.AddPath(p.points.map(toInt), C.JoinType['jt' + join], C.EndType['etOpen' + cap]);
  }
  c.Execute(out, d * scale);
  check(out.length >= rings.length, 'A contour collapsed or merged. Reduce the offset.');
  return decode(out);
}

// Recompute every inset from the original even-odd region so rounding errors
// do not accumulate. Contours can split or disappear as the offset increases.
export function contourFill(paths,spacing,edge,insideFirst=false) {
  check(Number.isFinite(spacing)&&spacing>=.01&&Number.isFinite(edge)&&edge>=0,
    'Use spacing of at least 0.01 mm and a nonnegative edge offset.');
  const source=closed(boolean(paths,[],'Union'));
  const vertices=source.reduce((n,p)=>n+p.length,0);
  const rings=[];
  let points=0;
  for(let i=0;;i++){
    check(i<2000&&(i+1)*vertices<=2000000,'Too many contour offsets. Increase spacing or simplify.');
    const d=Math.round((edge+i*spacing)*scale),out=[];
    if(d===0)out.push(...source);
    else {
      const offset=new C.ClipperOffset(2,Math.min(50,spacing*scale/10));
      offset.AddPaths(source,C.JoinType.jtRound,C.EndType.etClosedPolygon);
      offset.Execute(out,-d);
    }
    if(!out.length)break;
    for(const ring of decode(out)){
      points+=ring.points.length;
      check(points<=250000&&rings.length<10000,'Contour fill exceeds the study limit.');
      rings.push(ring);
    }
  }
  check(rings.length,'No contours remain. Reduce edge offset.');
  return insideFirst?rings.reverse():rings;
}

// Archimedean spiral with linear interpolation error <= max|r''| * step² / 8.
export function spiral({x,y,radius,spacing,tolerance,inward},bed) {
  check([x,y,radius,spacing,tolerance].every(Number.isFinite)&&radius>0&&spacing>=.01&&
    tolerance>=.0001&&tolerance<=.1&&x>=radius&&y>=radius&&x+radius<=bed.width&&y+radius<=bed.height,
    'Keep the disk inside the field. Use spacing ≥ 0.01 mm and tolerance 0.0001–0.1 mm.');
  const b=spacing/(2*Math.PI),end=radius/b,points=[point(x,y)];
  let a=0;
  while(a<end){
    check(points.length<250000,'Spiral exceeds the point limit. Increase spacing or tolerance.');
    const maxStep=Math.PI/8;
    const bound=Math.hypot(b*Math.min(end,a+maxStep),2*b);
    a=Math.min(end,a+Math.min(maxStep,Math.sqrt(8*tolerance/bound)));
    points.push(point(x+b*a*Math.cos(a),y+b*a*Math.sin(a)));
  }
  return line(inward?points.reverse():points);
}
