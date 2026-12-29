import {
  add,
  sub,
  mul,
  point,
  lerp,
  angle,
  dist,
  project,
  cross,
  check,
  line,
  arcThrough,
  polar,
  geometry,
  curve,
  splitCubic, spline, moveHandle,
  rad,
} from './draw-geometry.mjs';
import { rail, tools, menu, panel, shapeDefaults, shapePanel } from './draw-panel.mjs';
import { worldPoint, scaleGroups, freshId } from './project.mjs';
import { commands, traceFile } from './draw-actions.mjs';
const $ = (id) => document.getElementById(id);
const shapes = ['Line', 'Rectangle', 'Ellipse', 'Polygon', 'Star', 'Arc', 'Text', 'QR', 'Barcode'];
const chain = ['Pen', 'Spline', 'Polyline', 'Arc'];
const round = (n) => +n.toFixed(3);
const safeGeom = (s) => {
  try {
    return geometry(s);
  } catch {
    return [];
  }
};
const copy = structuredClone;
export function drawing(api) {
  rail();
  const {
    canvas,
    ctx,
    draw,
    refresh,
    edit,
    select,
    selection,
    layout,
    paths,
    bounds,
    bed,
    camera,
    fitBounds,
    editable,
    active,
    blocked,
  } = api;
  let reference = null;
  let tool = 'Select',
    draft = [],
    pointer,
    gesture,
    hover,
    space = false,
    ghost = [],
    measure = '',
    nodes = new Set(),
    target,
    focusNode,
    priorId;
  let snap = {
    enabled: true,
    grid: false,
    step: 1,
    endpoints: true,
    midpoints: true,
    centers: true,
    guides: true,
    intersections: false,
    tangents: false,
    increment: 15,
  };
  const range = () => 7 / camera().scale;
  function world(e) {
    const { offset, scale } = camera(),
      r = canvas.getBoundingClientRect();
    return point((e.clientX - r.left - offset.x) / scale, (offset.y - e.clientY + r.top) / scale);
  }
  function hint(text, error = false) {
    $('toolHint').textContent = text;
    $('toolHint').title = text;
    $('toolHint').classList.toggle('error', error);
  }
  function guard(fn) {
    try {
      return fn();
    } catch (err) {
      hint(err.message || String(err), true);
      $('artworkError').textContent = err.message || String(err);
      draw();
      return false;
    }
  }
  function status() {
    const chosen = selection(),
      single = chosen.length === 1 && chosen[0];
    if (priorId !== single?.id) {
      nodes.clear();
      priorId = single?.id;
    }
    $('activeTool').textContent = tool;
    $('drawProps').textContent = shapes.includes(tool)
      ? 'Dimensions…'
      : tool === 'Nodes'
        ? 'Node tools…'
        : 'Properties…';
    $('drawProps').disabled = blocked() || (!shapes.includes(tool) && tool !== 'Nodes' && !chosen.length);
    $('finishPath').hidden = !draft.length || tool === 'Arc';
    $('drawCancel').hidden = !draft.length && !gesture;
    $('toggleSnap').setAttribute('aria-pressed', String(snap.enabled));
    for (const b of $('drawRail').children) {
      b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
      b.disabled = blocked();
    }
    $('drawReadout').title = '';
    if (chosen.length) {
      const b = bounds(chosen);
      $('drawReadout').textContent =
        chosen.length + ' selected · ' + round(b.maxX - b.minX) + ' × ' + round(b.maxY - b.minY) + ' mm';
    } else $('drawReadout').textContent = active()?.name || '';
  }
  function cancel() {
    gesture = null;
    draft = [];
    hover = null;
    target = null;
    ghost = [];
    nodes.clear();
    measure = '';
    status();
    hint(tools[tool][2] + (api.pristine() && shapes.includes(tool) ? ' · Replaces example' : ''));
    draw();
  }
  function activate(name) {
    if (blocked()) return;
    if (name === 'Text on path') {
      cancel();
      return commands(actions).find(([label]) => label === name)[1]();
    }
    if (name === 'More') return showMenu();
    if (name === 'Trace') return $('drawImage').click();
    tool = name;
    lastClick = null;
    cancel();
    $('artworkError').textContent = '';
    canvas.style.cursor =
      name === 'Select' ? 'default' : name === 'Pan' ? 'grab' : name === 'Zoom' ? 'zoom-in' : 'crosshair';
    canvas.focus({ preventScroll: true });
  }
  function setGhost(ps) {
    ghost = ps;
    draw();
  }
  function commit(fn) {
    edit(fn);
    check(!$('artworkError').textContent, $('artworkError').textContent);
    return true;
  }
  function create(ps, shape, name, opts = {}) {
    const layer = opts.layer || active();
    check(layer && !layer.locked && layer.visible, 'Select a visible, unlocked destination layer.');
    check(ps?.length, 'No paths to add.');
    const transform = opts.original?.items[0];
    const g = {
      id: freshId(),
      name: name || shape?.kind || 'Path',
      layerId: layer.id,
      dx: 0,
      dy: 0,
      repairTolerance: 0,
      shape,
      construction: opts.construction,
      items: ps.map((draw) => ({
        draw,
        index: -1,
        dx: transform?.dx || 0,
        dy: transform?.dy || 0,
        matrix: transform?.matrix || [1, 0, 0, 1],
      })),
    };
    return commit(() => {
      const groups = layout().groups;
      if (opts.original) {
        const old = opts.original;
        Object.assign(old, { items: g.items, shape });
        select([old]);
      } else {
        if (api.pristine() && !opts.remove && !opts.guide && !opts.construction && !name) {
          layout().groups = [];
          if(layer.name==='Square'){
            layer.name='Artwork';
            layer.operation.kind='unassigned';
          }
        }
        if (opts.remove) layout().groups = groups.filter((g) => !opts.remove.includes(g));
        if (opts.guide) opts.guide.construction = true;
        layout().groups.push(g);
        select([g]);
      }
    });
  }
  function finishShape(s) {
    create(geometry(s), s);
    activate('Select');
  }
  function properties(s, old) {
    // Show the physical origin and axis lengths while retaining the local transform.
    let display = s,
      local = (v) => v;
    if (old && s.x !== undefined && !s.guide) {
      const it = old.items[0],
        m = it.matrix,
        det = m[0] * m[3] - m[1] * m[2],
        origin = worldPoint(s, old, it);
      const sx = Math.hypot(m[0], m[1]),
        sy = Math.hypot(m[2], m[3]);
      const scales = { width: sx, height: sy };
      if (s.kind === 'Line') scales.length = 1;
      if (Math.abs(sx - sy) < 1e-8)
        Object.assign(scales, { radius: sx, inner: sx, tl: sx, tr: sx, bl: sx, br: sx });
      display = { ...s, ...origin };
      for (const [k, f] of Object.entries(scales)) if (s[k] !== undefined) display[k] = s[k] * f;
      if (s.kind === 'Line') {
        const end = worldPoint(polar(s, s.length, s.angle), old, it);
        display.length = dist(origin, end);
        display.angle = angle(origin, end);
      }
      const invert = (p) => point((p.x * m[3] - p.y * m[2]) / det, (p.y * m[0] - p.x * m[1]) / det);
      local = (v) => {
        const next = { ...v, ...add(s, invert(sub(v, origin))) };
        for (const [k, f] of Object.entries(scales)) if (v[k] !== undefined) next[k] = v[k] / f;
        if (s.kind === 'Line') {
          const zero = point(0, 0),
            d = invert(polar(zero, v.length, v.angle));
          next.length = dist(zero, d);
          next.angle = angle(zero, d);
        }
        return next;
      };
    }
    const transform = (ps) =>
      old ? ps.map((p) => ({ ...p, points: p.points.map((q) => worldPoint(q, old, old.items[0])) })) : ps;
    shapePanel(
      display,
      (next, ps) => {
        create(ps, next, null, {
          original: old,
          layer: old ? layout().layers.find((l) => l.id === old.layerId) : active(),
        });
        activate('Select');
      },
      (_, ps) => setGhost(transform(ps)),
      local,
      !!old,
    );
  }
  function parameters() {
    if (tool === 'Nodes') return nodeMenu();
    if (shapes.includes(tool)) return properties(shapeDefaults(tool, point(bed.width / 4, bed.height / 4)));
    const g = selection()[0];
    if (selection().length === 1 && g?.shape?.kind === 'Trace')
      return traceFile(null, actions, g).catch((e) => hint(e.message, true));
    if (selection().length === 1 && g.shape && g.shape.kind !== 'Path') properties(g.shape, g);
    else if (g?.shape?.kind === 'Path' && selection().length === 1) activate('Nodes');
    else $('openTransformDialog').click();
  }
  function snapPoint(p, e) {
    target = null;
    const first = draft.at(-1) || gesture?.a;
    if (e.shiftKey && first && ['Polyline', 'Spline', 'Line', 'Pen', 'Polygon', 'Star', 'Measure'].includes(tool)) {
      return polar(first, dist(first, p), Math.round(angle(first, p) / snap.increment) * snap.increment);
    }
    if (!snap.enabled || e.ctrlKey || e.metaKey || ['Pan', 'Zoom', 'Freehand'].includes(tool)) return p;
    let best = range(),
      priority = 10;
    function test(q, label, rank = 1) {
      const d = dist(q, p);
      if (d <= range() && (rank < priority || (rank === priority && d < best))) {
        target = { p: q, label };
        best = d;
        priority = rank;
      }
    }
    const seg = [];
    for (const g of layout().groups) {
      if (g.hidden || !layout().layers.find((l) => l.id === g.layerId).visible || g === gesture?.original)
        continue;
      const b = bounds([g]);
      if (snap.centers) test(point((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2), 'Center', 2);
      if (
        p.x < b.minX - range() ||
        p.x > b.maxX + range() ||
        p.y < b.minY - range() ||
        p.y > b.maxY + range()
      )
        continue;
      for (const { points: ps } of paths(g))
        for (let i = 1; i < ps.length; i++) {
          const a = ps[i - 1],
            b = ps[i];
          if (snap.endpoints) {
            test(a, 'Node');
            test(b, 'Node');
          }
          if (snap.midpoints) test(lerp(a, b, 0.5), 'Midpoint', 2);
          if (g.construction && snap.guides) test(project(p, a, b).p, 'Guide', 2);
          if (snap.intersections && seg.length < 120 && dist(project(p, a, b).p, p) < range())
            seg.push([a, b]);
          if (snap.tangents && first && i + 1 < ps.length) {
            const side = (q) => (b.x - first.x) * (q.y - first.y) - (b.y - first.y) * (q.x - first.x);
            if (side(a) * side(ps[i + 1]) > 0) test(b, 'Tangent', 0);
          }
        }
    }
    for (let i = 0; i < seg.length; i++)
      for (let j = 0; j < i; j++) {
        const v = cross(...seg[i], ...seg[j]);
        if (v) test(v, 'Crossing', 1);
      }
    if (snap.grid)
      test(
        point(Math.round(p.x / snap.step) * snap.step, Math.round(p.y / snap.step) * snap.step),
        'Grid',
        3,
      );
    if (draft.length > 2) test(draft[0], 'Close', 0);
    return target?.p || p;
  }
  function shape(a, b, e) {
    let dx = b.x - a.x,
      dy = b.y - a.y;
    const s = shapeDefaults(tool, a);
    if (tool === 'Line') return { ...s, length: dist(a, b), angle: angle(a, b) };
    if (['Polygon', 'Star'].includes(tool))
      return { ...s, radius: dist(a, b), inner: dist(a, b) * 0.5, angle: angle(a, b) };
    if (e.shiftKey) {
      const len = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * len;
      dy = Math.sign(dy || 1) * len;
    }
    const c = e.altKey ? sub(a, point(dx, dy)) : a,
      d = add(a, point(dx, dy)),
      o = tool === 'Ellipse' ? lerp(c, d, 0.5) : point(Math.min(c.x, d.x), Math.min(c.y, d.y));
    return { ...s, ...o, width: Math.abs(c.x - d.x), height: Math.abs(c.y - d.y) };
  }
  function finish(closed = false) {
    if (tool === 'Arc') {
      check(draft.length === 3, 'Pick three arc points.');
      return finishShape(arcThrough(...draft));
    }
    check(draft.length >= 2, 'Add another point.');
    if (tool === 'Spline') {
      const shape = { kind: 'Path', nodes: spline(draft,closed), closed };
      create(geometry(shape),shape);
      return activate('Nodes');
    }
    return finishShape({ kind: 'Path', nodes: draft, closed });
  }
  function nodeShape(g) {
    check(g && g.items.length === 1, 'Select one contour. Ungroup multi-contour artwork first.');
    const item = g.items[0],
      map = (p) => worldPoint(p, g, item);
    if (g.shape?.kind === 'Path')
      return {
        kind: 'Path',
        closed: g.shape.closed,
        nodes: g.shape.nodes.map((n) => ({
          ...map(n),
          ...(n.in ? { in: map(n.in) } : {}),
          ...(n.out ? { out: map(n.out) } : {}),
        })),
      };
    const [{ path, points }] = paths(g);
    return { kind: 'Path', closed: path.closed, nodes: points.slice(0, path.closed ? -1 : undefined) };
  }
  function nodeCommit(g, s, second) {
    if (
      g.shape &&
      g.shape.kind !== 'Path' &&
      !window.confirm(
        'Convert ' + g.name + ' to an editable path? This replaces its shape parameters. Undo restores them.',
      )
    )
      return;

    const ps = geometry(s),
      others = second && geometry(second);
    commit(() => {
      const update = (obj, shape, draw) =>
        Object.assign(obj, {
          shape,
          dx: 0,
          dy: 0,
          items: [{ index: -1, draw, dx: 0, dy: 0, matrix: [1, 0, 0, 1] }],
        });
      update(g, s, ps[0]);
      if (second) {
        const other = copy(g);
        other.id = freshId();
        update(other, second, others[0]);
        layout().groups.push(other);
      }
    });
  }
  function nodeDown(p, e, double) {
    let g = selection().length === 1 ? selection()[0] : null;
    if (
      !g ||
      g.items.length !== 1 ||
      (!paths(g).some((a) =>
        a.points.some((q, i, ps) => i && dist(project(p, ps[i - 1], q).p, p) <= range()),
      ) &&
        !g.shape?.nodes)
    ) {
      const hit = hits(p)[0];
      if (hit) {
        g = hit;
        select([g]);
        refresh();
      }
    }
    const s = nodeShape(g),
      ns = s.nodes;
    let index = -1,
      handle,
      best = range();
    ns.forEach((v, i) => {
      for (const k of ['in', 'out', 'anchor']) {
        const q = k === 'anchor' ? v : v[k];
        if (q && dist(p, q) < best) {
          index = i;
          handle = k;
          best = dist(p, q);
        }
      }
    });
    if (index < 0) {
      if (!double) {
        nodes.clear();
        draw();
        return;
      }
      let t,
        nearest = range();
      for (let i = 0; i < ns.length - (s.closed ? 0 : 1); i++) {
        const a = ns[i],
          b = ns[(i + 1) % ns.length],
          count = a.out || b.in ? 80 : 1;
        let prev = a;
        for (let j = 1; j <= count; j++) {
          const q = count === 1 ? b : splitCubic(a, b, j / count)[1],
            v = project(p, prev, q),
            d = dist(v.p, p);
          if (d < nearest) {
            nearest = d;
            index = i;
            t = (j - 1 + v.t) / count;
          }
          prev = q;
        }
      }
      check(index >= 0, 'Double-click a segment.');
      const j = (index + 1) % ns.length;
      if (ns[index].out || ns[j].in) {
        const [a, m, b] = splitCubic(ns[index], ns[j], t);
        ns[index] = a;
        ns[j] = b;
        ns.splice(index + 1, 0, m);
      } else ns.splice(index + 1, 0, lerp(ns[index], ns[j], t));
      nodes = new Set([index + 1]);
      return nodeCommit(g, s);
    }
    if (e.shiftKey && nodes.has(index)) {
      nodes.delete(index);
      draw();
      return;
    }
    if (!e.shiftKey && !nodes.has(index)) nodes.clear();
    nodes.add(index);
    focusNode = index;
    gesture = { mode: 'node', a: p, original: g, s, index, handle };
    draw();
  }
  function nodeAction(action) {
    const [g] = selection(),
      s = nodeShape(g),
      ns = s.nodes;
    let i = [...nodes][0],
      second;
    if (action === 'Reverse') {
      ns.reverse();
      for (const n of ns) [n.in, n.out] = [n.out, n.in];
    } else if (action === 'Toggle closure') s.closed = !s.closed;
    else {
      check(ns[i], 'Select an anchor first.');
      if (action === 'Delete') s.nodes = ns.filter((_, k) => !nodes.has(k));
      else if (action === 'Start here') {
        check(s.closed, 'Choose a closed path.');
        s.nodes = ns.slice(i).concat(ns.slice(0, i));
      } else if (action === 'Split') {
        if (s.closed) {
          s.nodes = ns.slice(i).concat(ns.slice(0, i + 1));
          s.closed = false;
        } else {
          check(i > 0 && i < ns.length - 1, 'Select an interior anchor.');
          second = { kind: 'Path', closed: false, nodes: ns.slice(i) };
          s.nodes = ns.slice(0, i + 1);
        }
      } else if (action === 'Handle coordinates') {
        check(nodes.size === 1,'Select one anchor.');
        const anchor = ns[i];
        const keys = ['in','out'].filter(key=>anchor[key]);
        check(keys.length,'Use Smooth or Curve segment to create handles first.');
        const update = values => {
          const next = copy(s);
          for (const key of keys) next.nodes[i][key] = point(values[key+'X'],values[key+'Y']);
          return next;
        };
        return panel('Handle coordinates',keys.flatMap(key=>[
          [key+'X',anchor[key].x,key+' X (mm)'],
          [key+'Y',anchor[key].y,key+' Y (mm)'],
        ]), values=>nodeCommit(g,update(values)), values=>setGhost(geometry(update(values))),
        'Absolute artwork coordinates. Each handle is independent.');
      } else if (action === 'Position') {
        const p = ns[i];
        return panel(
          'Move node',
          [
            ['x', p.x],
            ['y', p.y],
          ],
          (q) => {
            ns[i] = shiftNode(p, sub(q, p));
            nodeCommit(g, s);
          },
        );
      } else
        for (const k of nodes) {
          const p = ns[k],
            a = ns[(k + ns.length - 1) % ns.length],
            b = ns[(k + 1) % ns.length];
          if (action === 'Corner') {
            delete p.in;
            delete p.out;
          }
          if (action === 'Straight segment') {
            delete p.out;
            delete b.in;
          }
          if (action === 'Curve segment') {
            p.out = lerp(p, b, 1 / 3);
            b.in = lerp(p, b, 2 / 3);
          }
          if (['Smooth', 'Symmetric'].includes(action)) {
            const d = angle(a, b),
              len = dist(p, a) / 3;
            p.in = polar(p, len, d + 180);
            p.out = polar(p, action === 'Smooth' ? dist(p, b) / 3 : len, d);
          }
        }
    }
    nodeCommit(g, s, second);
    nodes.clear();
    draw();
  }
  function nodeMenu() {
    menu(
      [
        'Position',
        'Handle coordinates',
        'Smooth',
        'Symmetric',
        'Corner',
        'Straight segment',
        'Curve segment',
        'Delete',
        'Split',
        'Start here',
        'Reverse',
        'Toggle closure',
      ].map((k) => [
        k,
        () => guard(() => nodeAction(k)),
        !nodes.size && !['Reverse', 'Toggle closure'].includes(k) ? 'Select an anchor' : '',
      ]),
      activate,
      'Node tools',
    );
  }
  function shiftNode(n, d) {
    return { ...add(n, d), ...(n.in ? { in: add(n.in, d) } : {}), ...(n.out ? { out: add(n.out, d) } : {}) };
  }
  function hits(p) {
    return layout()
      .groups.filter(editable)
      .reverse()
      .map((g) => {
        let d = Infinity;
        for (const { points: ps } of paths(g))
          for (let i = 1; i < ps.length; i++) d = Math.min(d, dist(project(p, ps[i - 1], ps[i]).p, p));
        return { g, d };
      })
      .filter((h) => h.d <= range())
      .sort((a, b) => a.d - b.d)
      .map((h) => h.g);
  }
  function handles() {
    if (!selection().length) return [];
    const b = bounds(selection());
    return [point(b.minX, b.minY), point(b.maxX, b.minY), point(b.maxX, b.maxY), point(b.minX, b.maxY)];
  }
  let lastClick;
  function down(e) {
    if (blocked() || e.button > 1) return;
    const double =
      lastClick?.tool === tool &&
      e.timeStamp - lastClick.time < 420 &&
      Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < 5;
    lastClick = double ? null : { time: e.timeStamp, x: e.clientX, y: e.clientY, tool };
    const p = world(e),
      pan = e.button === 1 || space || tool === 'Pan';
    const local = api.point(e);
    if (!pan && tool === 'Select' && (local.x < 16 || local.y < 16)) {
      e.stopImmediatePropagation();
      e.preventDefault();
      gesture = { mode: 'ruler', vertical: local.x < 16, a: p };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    const handle =
      tool === 'Select' && !pan && !e.shiftKey && !e.altKey
        ? handles().findIndex((q) => dist(p, q) < 5 / camera().scale)
        : -1;
    if (tool === 'Select' && !pan && handle < 0) {
      const all = hits(p);
      if (!all.length) return;
      if (!e.altKey && !e.shiftKey && !double) return;
      if (e.altKey || e.shiftKey) {
        const prior = selection(),
          g = e.altKey ? all[(all.indexOf(prior[0]) + 1) % all.length] : all[0];
        select(e.altKey ? [g] : prior.includes(g) ? prior.filter((v) => v !== g) : [...prior, g]);
        refresh();
      } else if (all[0]) {
        select([all[0]]);
        refresh();
        guard(parameters);
      }
    } else {
      guard(() => {
        const a = pan || tool === 'Nodes' || handle >= 0 ? p : snapPoint(p, e);
        if (pan) gesture = { mode: 'pan', e, offset: { ...camera().offset } };
        else if (handle >= 0)
          gesture = { mode: 'resize', a: handles()[handle], base: handles()[(handle + 2) % 4] };
        else if (tool === 'Nodes') nodeDown(p, e, double);
        else if (tool === 'Guide') {
          const ps = e.shiftKey
            ? [point(a.x, 0), point(a.x, bed.height)]
            : [point(0, a.y), point(bed.width, a.y)];
          create([line(ps)], null, 'Guide', { construction: true });
        } else if (chain.includes(tool)) {
          if (tool !== 'Arc' && draft.length >= 3 && dist(a, draft[0]) <= range()) {
            finish(true);
            return;
          }
          if (double && draft.length > 1 && tool !== 'Arc') {
            finish();
            return;
          }
          if (!draft.length || dist(a, draft.at(-1)) > 1e-6) draft.push(point(a.x, a.y));
          if (tool === 'Arc' && draft.length === 3) {
            try {
              finish();
            } catch (err) {
              draft.pop();
              throw err;
            }
            return;
          }
          gesture = { mode: 'chain', a };
        } else gesture = { mode: tool, a, points: [a] };
      });
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    canvas.focus({ preventScroll: true });
    if (gesture) canvas.setPointerCapture(e.pointerId);
    status();
    draw();
  }
  function move(e) {
    if (blocked()) return;
    pointer = world(e);
    const g = gesture;
    if (!g && tool === 'Select') {
      const pixel = api.point(e);
      canvas.style.cursor = pixel.x < 16 ? 'ew-resize' : pixel.y < 16 ? 'ns-resize' : 'default';
      const q = reference ? sub(pointer, reference) : pointer;
      $('position').textContent = (reference ? 'Δ ' : '') + 'X ' + round(q.x) + ' · Y ' + round(q.y) + ' mm';
      return;
    }
    e.stopImmediatePropagation();
    const p = world(e);
    if (g?.mode === 'pan') {
      api.pan(add(g.offset, point(e.clientX - g.e.clientX, e.clientY - g.e.clientY)));
      return;
    }
    const q = snapPoint(p, e);
    hover = q;
    $('position').textContent = 'X ' + round(q.x) + ' · Y ' + round(q.y) + ' mm';
    if (g) {
      g.b = q;
      if (g.mode === 'ruler') {
        ghost = [
          {
            points: g.vertical
              ? [point(q.x, 0), point(q.x, bed.height)]
              : [point(0, q.y), point(bed.width, q.y)],
          },
        ];
      } else if (g.mode === 'node') {
        const s = copy(g.s),
          d = sub(q, g.a),
          n = s.nodes[g.index];
        if (g.handle === 'anchor') for (const i of nodes) s.nodes[i] = shiftNode(s.nodes[i], d);
        else {
          moveHandle(n,g.handle,q,e.altKey,e.shiftKey);
        }
        g.next = s;
        ghost = safeGeom(s);
      } else if (g.mode === 'resize') {
        const a = sub(g.a, g.base),
          b = sub(p, g.base);
        let x = a.x ? b.x / a.x : 1,
          y = a.y ? b.y / a.y : 1;
        if (e.shiftKey) x = y = Math.abs(x) > Math.abs(y) ? x : y;
        g.factors = [x, y];
        ghost = selection()
          .flatMap(paths)
          .map((v) => ({
            points: v.points.map((t) => add(g.base, point((t.x - g.base.x) * x, (t.y - g.base.y) * y))),
          }));
      } else if (g.mode === 'chain' && tool === 'Pen' && dist(g.a, q) > 1 / camera().scale) {
        const n = draft.at(-1);
        n.out = q;
        if (!e.altKey) n.in = sub(n, sub(q, n));
        else delete n.in;
      } else if (tool === 'Freehand') {
        if (dist(g.points.at(-1), q) > 1 / camera().scale) g.points.push(q);
        ghost = [{ points: g.points }];
      } else if (['Measure', 'Zoom', 'Text'].includes(tool)) {
        const d = sub(q, g.a);
        measure =
          round(dist(q, g.a)) + ' mm · ' + round(angle(g.a, q)) + '° · Δ ' + round(d.x) + ' × ' + round(d.y);
        ghost = [
          { points: tool !== 'Measure' ? [g.a, point(g.a.x, q.y), q, point(q.x, g.a.y), g.a] : [g.a, q] },
        ];
      } else if (!chain.includes(tool) && !['Text', 'QR', 'Barcode'].includes(tool)) {
        g.s = shape(g.a, q, e);
        ghost = safeGeom(g.s);
      }
    }
    if (draft.length && tool === 'Spline') {
      const close = draft.length >= 3 && dist(q,draft[0]) <= range();
      const anchors = close || dist(q,draft.at(-1)) <= 1e-6 ? draft : [...draft,q];
      ghost = anchors.length < 2 ? [] : safeGeom({kind:'Path',nodes:spline(anchors,close),closed:close});
    } else if (draft.length) {
      const ns = gesture?.mode === 'chain' && tool === 'Pen' ? draft : [...draft, q];
      ghost =
        tool === 'Arc' && draft.length === 2
          ? guardArc(...draft, q)
          : safeGeom({ kind: 'Path', nodes: ns, closed: false });
    }
    draw();
    $('position').textContent = measure || 'X ' + round(q.x) + ' · Y ' + round(q.y) + ' mm';
    if (ghost.length && !measure) {
      const ps = ghost.flatMap((p) => p.points);
      let a = Infinity,
        b = Infinity,
        c = -Infinity,
        d = -Infinity;
      for (const p of ps) {
        a = Math.min(a, p.x);
        b = Math.min(b, p.y);
        c = Math.max(c, p.x);
        d = Math.max(d, p.y);
      }
      $('drawReadout').textContent = round(c - a) + ' × ' + round(d - b) + ' mm';
    }
  }
  function guardArc(a, b, c) {
    try {
      return geometry(arcThrough(a, b, c));
    } catch {
      return [{ points: [a, b, c] }];
    }
  }
  function up(e) {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    e.stopImmediatePropagation();
    if (g.b && g.a && dist(g.b, g.a) > range()) lastClick = null;
    guard(() => {
      if (blocked()) return cancel();
      if (g.mode === 'pan' || g.mode === 'Measure') return;
      if (g.mode === 'chain') {
        if (tool === 'Polyline' && draft.length === 1 && g.b && dist(g.a, g.b) > range()) {
          draft.push(g.b);
          finish();
        }
        return;
      }
      const q = g.b || g.a;
      ghost = [];
      if (g.mode === 'ruler') {
        const pixel = api.point(e);
        if (pixel.x >= 16 && pixel.y >= 16 && pixel.x < canvas.clientWidth && pixel.y < canvas.clientHeight)
          create(
            [
              line(
                g.vertical ? [point(q.x, 0), point(q.x, bed.height)] : [point(0, q.y), point(bed.width, q.y)],
              ),
            ],
            null,
            'Guide',
            { construction: true },
          );
        return;
      }
      if (g.mode === 'Text' && Math.abs(q.x - g.a.x) > range() && Math.abs(q.y - g.a.y) > range()) {
        const width = Math.abs(q.x - g.a.x);
        properties({
          ...shapeDefaults('Text', point(Math.min(g.a.x, q.x), Math.min(g.a.y, q.y))),
          boxWidth: width,
          height: Math.min(Math.abs(q.y - g.a.y), width / 8),
        });
        return;
      }
      if (g.mode === 'node') {
        if (g.next) nodeCommit(g.original, g.next);
        return;
      }
      if (g.mode === 'resize') {
        if (g.factors) commit(() => scaleGroups(selection(), ...g.factors, g.base));
        return;
      }
      if (g.mode === 'Zoom') {
        if (dist(g.a, q) < range()) api.zoom(1.5, api.point(e));
        else
          fitBounds({
            minX: Math.min(g.a.x, q.x),
            maxX: Math.max(g.a.x, q.x),
            minY: Math.min(g.a.y, q.y),
            maxY: Math.max(g.a.y, q.y),
          });
        return;
      }
      if (g.mode === 'Freehand') {
        const closed = g.points.length > 4 && dist(q, g.a) < range();
        finishShape({ kind: 'Freehand', nodes: g.points, closed, tolerance: 0.15 });
        return;
      }
      if (!g.s || dist(g.a, q) < 2 / camera().scale || ['Text', 'QR', 'Barcode'].includes(tool))
        properties(shapeDefaults(tool, g.a));
      else finishShape(g.s);
    });
    status();
    draw();
  }
  function paint(screen) {
    if (tool === 'Measure' && measure) {
      $('drawReadout').textContent = measure;
      $('drawReadout').title = measure;
      $('position').textContent = measure;
    }

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.5;
    function stroke(ps, color) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ps.forEach((p, i) => {
        let { x, y } = screen(p);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    function dot(p, color = '#b5f9d1', r = 3) {
      let { x, y } = screen(p);
      ctx.fillStyle = color;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      ctx.strokeStyle = '#0c1912';
      ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
    }
    if (reference) dot(reference, '#ec8e95', 4);
    if (tool === 'Select') handles().forEach((p) => dot(p));
    for (const p of ghost) stroke(p.points, '#ffce83');
    function anchors(ns) {
      ns.forEach((n, i) => {
        for (const q of [n.in, n.out])
          if (q) {
            stroke([n, q], '#71bff5');
            dot(q, '#71bff5');
          }
        dot(n, nodes.has(i) ? '#ffc16b' : '#b5f9d1', 4);
      });
    }
    if (draft.length) {
      if (tool === 'Spline' && draft.length >= 2 && !ghost.length)
        for (const p of safeGeom({kind:'Path',nodes:spline(draft),closed:false})) stroke(p.points,'#ffce83');
      anchors(draft);
    }
    if (tool === 'Nodes' && selection().length === 1 && selection()[0].items.length === 1)
      anchors((gesture?.next || nodeShape(selection()[0])).nodes);
    if (target) {
      const p = screen(target.p);
      ctx.strokeStyle = '#ffcc75';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffda94';
      ctx.font = '11px sans-serif';
      ctx.fillText(target.label, p.x + 9, p.y - 8);
    }
    const { scale, offset } = camera(),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    ctx.fillStyle = '#101c18';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillRect(0, 0, 16, h);
    ctx.fillStyle = '#a1b9ad';
    ctx.font = '9px sans-serif';
    const unit = 10 ** Math.floor(Math.log10(55 / scale)),
      step = [1, 2, 5, 10].find((n) => n * unit * scale >= 45) * unit;
    function ticks(length, base, sign) {
      const gap = step * scale;
      for (let i = Math.ceil(-base / gap); base + i * gap < length; i++) {
        const x = base + i * gap;
        ctx.fillRect(x, 10, 1, 6);
        ctx.fillText(String(round(i * step * sign)), x + 3, 10);
        for (let j = 1; j < 5; j++) ctx.fillRect(x + (j * gap) / 5, 13, 1, 3);
      }
    }
    ticks(w, offset.x, 1);
    ctx.translate(0, h);
    ctx.rotate(-Math.PI / 2);
    ticks(h, h - offset.y, 1);
    ctx.restore();
  }
  const actions = {
    ...api,
    last: () => pointer,
    reference: (p) => {
      reference = p;
      draw();
    },
    activate,
    guard,
    commit,
    create,
    properties,
    preview: setGhost,
    cancel,
  };
  function showMenu() {
    menu(
      commands(actions).map(([k, fn, r]) => [k, () => guard(fn), r]),
      activate,
    );
  }
  for (const b of $('drawRail').children) {
    b.onclick = () => guard(() => activate(b.dataset.tool));
    b.onfocus = b.onmouseenter = () => hint(b.title);
    b.onblur = b.onmouseleave = () => hint(tools[tool][2]);
  }
  $('drawMenu').onclick = showMenu;
  $('drawProps').onclick = () => guard(parameters);
  $('finishPath').onclick = () => guard(() => finish());
  $('drawCancel').onclick = cancel;
  $('drawDialog').addEventListener('close', () => {
    if (!$('drawDialog').open) {
      setGhost([]);
      canvas.focus({ preventScroll: true });
    }
  });
  $('drawImage').onchange = async (e) => {
    try {
      if (e.target.files[0]) await traceFile(e.target.files[0], actions);
    } catch (err) {
      hint(err.message, true);
    } finally {
      e.target.value = '';
    }
  };
  $('toggleSnap').onclick = () => {
    snap.enabled = !snap.enabled;
    status();
  };
  $('snapOptions').onclick = () =>
    panel(
      'Snap settings',
      Object.entries(snap).map(([k, v]) => [
        k,
        v,
        { step: 'Grid step · mm', increment: 'Angle step · °' }[k] || k[0].toUpperCase() + k.slice(1),
      ]),
      (v) => {
        check(v.step > 0 && v.increment > 0 && v.increment <= 180, 'Check the grid and angle steps.');
        snap = v;
        status();
      },
      null,
      'Hold Command or Ctrl to bypass snapping.',
    );
  canvas.addEventListener('pointerdown', down, true);
  canvas.addEventListener('pointermove', move, true);
  canvas.addEventListener('pointerup', up, true);
  canvas.addEventListener(
    'pointercancel',
    () => {
      if (gesture) cancel();
    },
    true,
  );
  canvas.addEventListener('pointerleave', () => {
    target = null;
    if (!gesture) draw();
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') space = false;
  });
  window.addEventListener('blur', () => {
    space = false;
    if (gesture) cancel();
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        blocked() ||
        document.querySelector('dialog[open]') ||
        e.target.matches('input,textarea,select,[contenteditable=true]') ||
        (e.target.closest('.flyout') && ['Escape','Enter',' '].includes(e.key))
      )
        return;
      const k = e.key.toLowerCase(),
        mod = e.ctrlKey || e.metaKey;
      let fn;
      if (k === 'escape' && (draft.length || gesture || tool !== 'Select'))
        fn = () => (draft.length || gesture || ghost.length ? cancel() : activate('Select'));
      else if (k === 'enter' && draft.length) fn = () => finish();
      else if (k === 'enter' && e.target === canvas) fn = parameters;
      else if (e.code === 'Space' && !e.target.matches('button')) fn = () => (space = true);
      else if (mod && k === 'k') fn = showMenu;
      else if (mod && k === 'x') fn = api.cut;
      else if ((k === 'delete' || k === 'backspace') && tool === 'Nodes' && nodes.size)
        fn = () => nodeAction('Delete');
      else if (k === 'backspace' && draft.length)
        fn = () => {
          draft.pop();
          lastClick = null;
          ghost = [];
          status();
          draw();
        };
      else if (!mod && !e.altKey) {
        const name = Object.keys(tools).find((name) => tools[name][0] === k.toUpperCase());
        if (name) fn = () => activate(name);
      }
      if (fn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) guard(fn);
      }
    },
    true,
  );
  status();
  hint(tools.Select[2]);
  return { paint, status, busy:()=>!!(gesture||draft.length||ghost.length), reset: () => activate('Select'), cancel };
}
