import {markingBatch} from './marking-batch.mjs';
import {
  add,
  angle,
  area,
  boolean,
  check,
  corners,
  contourFill,
  spiral,
  cross,
  dist,
  geometry,
  lerp,
  line,
  mul,
  offsetPaths,
  point,
  polar,
  rad,
  sample,
  simplify,
  sub,
} from './draw-geometry.mjs';
import { freshId, rotateGroups } from './project.mjs';
import { panel, shapePanel, shapeDefaults } from './draw-panel.mjs';
const $ = (id) => document.getElementById(id);
const center = (b) => point((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
const shifted = (g, p) => {
  g.dx += p.x;
  g.dy += p.y;
};
function join(ps, t) {
  check(t >= 0, 'Tolerance must be nonnegative.');
  let lines = ps.map((p) => {
    check(!p.closed, 'Choose open paths.');
    return [...p.points];
  });
  while (lines.length > 1) {
    const matches = [];
    for (let i = 0; i < lines.length; i++)
      for (let j = i + 1; j < lines.length; j++)
        for (const a of [0, -1])
          for (const b of [0, -1])
            if (dist(lines[i].at(a), lines[j].at(b)) <= t) matches.push({ i, j, a, b });
    check(matches.length, 'No complete join at this tolerance.');
    const endpoints = matches.flatMap((m) => [m.i + ':' + m.a, m.j + ':' + m.b]);
    check(
      new Set(endpoints).size === endpoints.length,
      'Ambiguous joins. Reduce tolerance or select fewer paths.',
    );
    const { i, j, a, b } = matches[0];
    if (!a) lines[i].reverse();
    if (b) lines[j].reverse();
    lines[i].push(...lines[j]);
    lines.splice(j, 1);
  }
  return [line(lines[0], dist(lines[0][0], lines[0].at(-1)) <= t)];
}
function slice(base, cutter, mode, which) {
  const points = base.points,
    cuts = cutter.points;
  if (mode === 'Extend') {
    check(!base.closed, 'Choose an open path behind the boundary.');
    const ps = which === 1 ? [...points].reverse() : [...points],
      a = ps.at(-2),
      b = ps.at(-1),
      d = sub(b, a);
    const targets = cuts
      .slice(1)
      .map((q, i) => cross(a, b, cuts[i], q, true))
      .filter((q) => q && (q.x - b.x) * d.x + (q.y - b.y) * d.y > 0);
    check(targets.length, 'No boundary along this direction. Use segment 1 for the start or 2 for the end.');
    ps.push(targets.sort((p, q) => dist(p, b) - dist(q, b))[0]);
    return [line(ps)];
  }
  check(points.length * cuts.length < 4000000, 'Simplify contours before splitting.');
  const sections = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      hits = cuts
        .slice(1)
        .map((q, j) => cross(a, b, cuts[j], q))
        .filter(Boolean)
        .sort((p, q) => dist(a, p) - dist(a, q));
    for (const p of hits)
      if (dist(p, sections.at(-1).at(-1)) > 1e-7) {
        sections.at(-1).push(p);
        sections.push([p]);
      }
    if (dist(b, sections.at(-1).at(-1)) > 1e-7) sections.at(-1).push(b);
  }
  if (sections.at(-1).length === 1) sections.pop();
  if (base.closed && sections.length > 1) sections[0] = sections.pop().concat(sections[0].slice(1));
  check(sections.length > 1, 'Use intersecting paths.');
  if (mode === 'Trim') {
    check(
      Number.isInteger(which) && which >= 1 && which <= sections.length,
      'Choose section 1–' + sections.length,
    );
    sections.splice(which - 1, 1);
  }
  return sections.map((ps) => line(ps));
}
export function commands(api) {
  const {
    layout,
    selection,
    select,
    editable,
    active,
    paths,
    commit,
    create,
    activate,
    preview,
    bounds,
    refresh,
    bed,
  } = api;
  const groups = selection(),
    all = layout().groups.filter(editable),
    n = groups.length,
    one = n === 1 ? '' : 'Select one part',
    some = n ? '' : 'Select artwork',
    pair = n === 2 ? '' : 'Select two parts',
    many = n >= 2 ? '' : 'Select two or more';
  const outlines = (g) => paths(g).map(({ points, path }) => ({ points, closed: !!path.closed }));
  const flat = () => groups.flatMap(outlines);
  const click = (id) => () => $(id).click();
  function choose(gs) {
    select(gs);
    refresh();
    activate('Select');
  }
  function operation(title, fields, compute, remove = groups) {
    const layers = layout().layers.filter((l) => l.visible && !l.locked);
    const names = layers.map((l, i) => i + 1 + ' · ' + l.name);
    const destination =
      names[
        Math.max(
          0,
          layers.findIndex((l) => l.id === groups[0]?.layerId),
        )
      ];
    panel(
      title,
      [
        ...fields,
        ['layer', destination, 'Destination layer', names],
        ['keep', false, 'Keep original artwork'],
      ],
      (v) => {
        const ps = compute(v);
        create(ps, null, title, {
          remove: v.keep ? [] : v.retain === false ? groups : remove,
          layer: layers[names.indexOf(v.layer)],
        });
        activate('Select');
      },
      (v) => {
        const ps = compute(v);
        preview(ps);
        $('drawInfo').textContent =
          ps.length + ' result paths · Amber preview. Applying converts the result to paths.';
      },
    );
  }
  function batch(){
    const today=new Date();
    const date=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
    panel('Marking batch',[
      ['kind','Text','Marking',['Text','QR','Data Matrix','Barcode']],
      ['size',4,'Text height or symbol width · mm'],
      ['text','LT-{n}','Template · {n}, {date}, {column}'],
      ['records','','Optional CSV · header and one line per part'],
      ['start',1,'First serial'],['digits',3,'Minimum digits'],['date',date,'Fixed date'],
      ['count',4,'Parts'],['columns',2,'Columns'],
      ['x',0,'Left · mm'],['y',0,'Bottom · mm'],['pitchX',30,'Cell width · mm'],['pitchY',15,'Cell height · mm'],
    ],v=>{
      const {paths}=markingBatch(v,bed);
      create(paths,null,null);
      activate('Select');
    },v=>{
      preview([]);
      $('drawInfo').textContent='';
      const {paths,manifest}=markingBatch(v,bed);
      preview(paths);
      $('drawInfo').textContent=manifest.parts[0].content+' … '+manifest.parts.at(-1).content+
        ' · '+paths.length+' paths. Apply creates fixed outlines. Use fill for solid marks. DAT centers artwork.';
      const save=document.createElement('button');
      save.type='button';save.textContent='Save fixture JSON…';
      save.onclick=async()=>{
        save.disabled=true;
        try{
          const file=await window.laserTool.study('save-fixture',{values:v,bed:{width:bed.width,height:bed.height}});
          if(file)save.textContent='Saved '+file;
        }catch(e){$('drawError').textContent=e.message;}
        finally{save.disabled=false;}
      };
      $('drawInfo').append(' ',save);
    });
  }
  function arrange(kind) {
    const base = groups[0],
      last = groups.at(-1),
      pivot = center(bounds(groups));
    const along = kind === 'Along guide',
      radial = kind === 'Radial array';
    const settings = along
      ? [
          ['count', 5, 'Instances'],
          ['follow', true, 'Rotate to tangent'],
          ['guide', true, 'Exclude guide from output'],
        ]
      : radial
        ? [
            ['count', 6, 'Instances'],
            ['sweep', 360],
            ['x', pivot.x + 20, 'Pivot X · mm'],
            ['y', pivot.y, 'Pivot Y · mm'],
            ['follow', true, 'Rotate copies'],
          ]
        : [
            ['x', pivot.x, 'Pivot X · mm'],
            ['y', pivot.y, 'Pivot Y · mm'],
            ['angle', 0],
            ['skew', 0, 'Horizontal skew · °'],
            ['tx', 0, 'Move X · mm'],
            ['ty', 0, 'Move Y · mm'],
          ];
    function build(v) {
      const copies = [],
        count = v.count ?? 1;
      check(
        Number.isInteger(count) && count > 0 && count * n <= 2000,
        'Use a positive whole count within the part limit.',
      );
      const guide = along && outlines(last)[0],
        route = guide && sample(guide.points);
      if (radial) check(Math.abs(v.sweep) <= 360 && v.sweep, 'Use a sweep up to 360°.');
      const source = along ? [base] : groups;
      check(
        source.reduce((s, g) => s + g.items.reduce((k, it) => k + (it.draw?.points.length || 1), 0), 0) *
          count <=
          250000,
        'Array exceeds the point limit.',
      );
      for (let i = 0; i < count; i++) {
        const next = structuredClone(source);
        if (i) next.forEach((g) => (g.id = freshId()));
        const o = point(v.x, v.y);
        if (along) {
          const p = route.at((route.len * i) / (guide.closed ? count : Math.max(1, count - 1)));
          if (v.follow) rotateGroups(next, p.angle, pivot);
          shifted(next[0], sub(p, center(bounds(next))));
        } else if (radial) {
          const a = (v.sweep * i) / (Math.abs(v.sweep) === 360 ? count : Math.max(count - 1, 1));
          if (v.follow) rotateGroups(next, a, o);
          else {
            const delta = sub(polar(o, dist(o, pivot), angle(o, pivot) + a), pivot);
            for (const g of next) shifted(g, delta);
          }
        } else {
          check(Math.abs(v.skew) < 89, 'Keep skew within ±89°.');
          rotateGroups(next, v.angle, o);
          for (const g of next) {
            for (const it of g.items) {
              const k = Math.tan(v.skew * rad);
              it.dx += k * (g.dy + it.dy - o.y);
              it.matrix[0] += k * it.matrix[1];
              it.matrix[2] += k * it.matrix[3];
            }
            shifted(g, point(v.tx, v.ty));
          }
        }
        copies.push(...next);
      }
      return copies;
    }
    panel(
      kind,
      settings,
      (v) => {
        const next = build(v);
        commit(() => {
          layout().groups = layout()
            .groups.filter((g) => !(along ? [base] : groups).includes(g))
            .concat(next);
          if (along && v.guide) last.construction = true;
          select(next);
        });
      },
      (v) => preview(build(v).flatMap(outlines)),
      along
        ? 'Frontmost path is the guide. Count includes the original.'
        : 'Count includes the original. Amber shows the result.',
    );
  }
  function align() {
    panel(
      'Align and distribute',
      [
        ['reference', 'Selection', 'Reference', ['Selection', 'Bed', 'Front part']],
        ['axis', 'X', 'Axis', ['X', 'Y']],
        ['mode', 'Center', 'Alignment', ['Minimum', 'Center', 'Maximum', 'Equal gaps', 'Equal centers']],
      ],
      (v) =>
        commit(() => {
          const k = v.axis,
            lo = 'min' + k,
            hi = 'max' + k,
            ref =
              v.reference === 'Bed'
                ? { minX: 0, minY: 0, maxX: bed.width, maxY: bed.height }
                : bounds(v.reference === 'Selection' ? groups : [groups.at(-1)]);
          const gs = groups
            .map((g) => {
              const b = bounds([g]);
              return { g, min: b[lo], w: b[hi] - b[lo] };
            })
            .sort((a, b) => a.min - b.min);
          const gap = (ref[hi] - ref[lo] - gs.reduce((s, g) => s + g.w, 0)) / (n - 1);
          let pos = ref[lo];
          if (v.mode.startsWith('Equal'))
            check(
              n > 2 && v.reference !== 'Front part',
              'Use three or more objects and selection or bed reference.',
            );
          gs.forEach(({ g, min, w }, i) => {
            const t = i / (n - 1),
              c = lerp(point(ref[lo] + gs[0].w / 2, 0), point(ref[hi] - gs.at(-1).w / 2, 0), t);
            const at = {
              Minimum: ref[lo],
              Maximum: ref[hi] - w,
              Center: (ref[hi] + ref[lo] - w) / 2,
              'Equal gaps': pos,
              'Equal centers': c.x - w / 2,
            }[v.mode];
            if (k === 'X') g.dx += at - min;
            else g.dy += at - min;
            pos += gap + w;
          });
        }),
      null,
      'Minimum is left or bottom. Front part stays fixed for edge and center alignment.',
    );
  }
  function textGuide() {
    const g = groups.find((g) => g.shape?.kind === 'Text'),
      guide = groups.find((v) => v !== g);
    check(n === (g ? 2 : 1) && guide?.items.length === 1 && guide.shape?.kind !== 'Text' &&
      groups.every(editable), 'Select an unlocked curve, optionally with one editable text object.');
    const points = outlines(guide)[0].points;
    const s = { ...(g?.shape || shapeDefaults('Text',point(points[0].x,points[0].y))), guide: points };
    shapePanel(
      s,
      (next, ps) => {
        create(ps, next, 'Text on path', {
          guide,
          remove: g ? [g] : undefined,
          layer: g ? layout().layers.find((l) => l.id === g.layerId) : active(),
        });
        activate('Select');
      },
      (_, ps) => preview(ps),
    );
  }
  function dup() {
    const seen = new Set(),
      matches = [];
    for (const g of all) {
      const key = JSON.stringify(
        outlines(g).map((p) => p.points.map((q) => [+q.x.toFixed(5), +q.y.toFixed(5)])),
      );
      if (seen.has(key)) matches.push(g);
      seen.add(key);
    }
    choose(matches);
  }
  async function inspectImport() {
    try {
      const pending = await window.laserTool.study('inspect-import');
      if (!pending || api.blocked()) return;
      const { doc, name } = pending;
      let x = Infinity,
        y = Infinity,
        r = -Infinity,
        t = -Infinity;
      for (const path of doc.paths)
        for (const p of path.points) {
          x = Math.min(x, p.x);
          y = Math.min(y, p.y);
          r = Math.max(r, p.x);
          t = Math.max(t, p.y);
        }
      const w = r - x,
        h = t - y;
      const ps = doc.paths.map((path) => ({
        ...path,
        points: path.points.map((p) => point(p.x - x + 10, p.y - y + 10)),
      }));
      panel(
        'Import ' + name,
        [],
        () => {
          setTimeout(api.placeImport, 0);
        },
        () => preview(ps),
        doc.paths.length +
          ' outlines · ' +
          +w.toFixed(4) +
          ' × ' +
          +h.toFixed(4) +
          ' mm · Import at original size. ' +
          (doc.warnings.join(' ') || 'No parser warnings.'),
      );
      $('acceptDraw').textContent = 'Import artwork';
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 240;
      const ctx = c.getContext('2d'),
        scale = Math.min(620 / Math.max(0.001, w), 220 / Math.max(0.001, h));
      ctx.fillStyle = '#10231d';
      ctx.fillRect(0, 0, 640, 240);
      ctx.strokeStyle = '#b4edcb';
      ctx.lineWidth = 1.5;
      for (const path of doc.paths) {
        ctx.beginPath();
        path.points.forEach((p, i) => {
          const a = 320 + (p.x - x - w / 2) * scale,
            b = 120 - (p.y - y - h / 2) * scale;
          i ? ctx.lineTo(a, b) : ctx.moveTo(a, b);
        });
        ctx.stroke();
      }
      $('drawFields').prepend(c);
    } catch (e) {
      api.guard(() => {
        throw e;
      });
    }
  }
  const result = [
    ['Preview import · SVG or DXF', inspectImport],
    [
      'Edit bitmap mask',
      () => {
        const image = groups.find((g) => g.shape?.kind === 'Trace');
        check(image, 'Select a traced image.');
        traceFile(null, api, image).catch((e) =>
          api.guard(() => {
            throw e;
          }),
        );
      },
      some,
    ],
    [
      'Cut shapes',
      () =>
        operation(
          'Cut shapes',
          [['retain', true, 'Retain front cutter']],
          (v) => {
            const a = outlines(groups[0]),
              b = outlines(groups[1]);
            return [...boolean(a, b, 'Difference'), ...boolean(a, b, 'Intersection')];
          },
          [groups[0]],
        ),
      pair,
    ],
    ['Export artwork · SVG', api.exportSVG],
    ['Reference at pointer', () => api.reference(api.last()), api.last() ? '' : 'Point at the canvas first'],
    ['Reset reference', () => api.reference(null)],
    [
      'Set temporary reference',
      () =>
        panel(
          'Reference in millimetres',
          [
            ['x', 0],
            ['y', 0],
          ],
          (v) => api.reference(v),
        ),
    ],
    [
      'Remove duplicate segments',
      () =>
        operation('Remove duplicates', [], () => {
          const seen = new Set(),
            out = [];
          for (const path of flat()) {
            let ps = [];
            function flush() {
              if (ps.length > 1) out.push(line(ps, dist(ps[0], ps.at(-1)) < 1e-7));
              ps = [];
            }
            for (let i = 1; i < path.points.length; i++) {
              const a = path.points[i - 1],
                b = path.points[i],
                key = [a, b]
                  .map((p) => p.x.toFixed(5) + ',' + p.y.toFixed(5))
                  .sort()
                  .join(';');
              if (seen.has(key)) {
                flush();
                continue;
              }
              seen.add(key);
              if (!ps.length) ps.push(a);
              ps.push(b);
            }
            flush();
          }
          check(out.length, 'No contours left.');
          return out;
        }),
      some,
    ],
    ['Fit selection', () => api.fitBounds(bounds(groups)), some],
    ['Actual size · 96 dpi', () => api.zoom(96 / 25.4 / api.camera().scale)],
    ['Align and distribute', align, many],
    ['Transform / skew / pivot', () => arrange('Transform'), some],
    ['Marking batch · serials / CSV', batch],
    ['Contour-parallel fill',()=>operation('Contour-parallel fill',[
      ['spacing',.2,'Spacing · mm'],['edge',.1,'First inset · mm'],['insideFirst',false,'Innermost offsets first']
    ],v=>contourFill(flat(),v.spacing,v.edge,v.insideFirst)),some],
    ['Circular spiral',()=>panel('Circular spiral',[
      ['x',bed.width/2,'Center X · mm'],['y',bed.height/2,'Center Y · mm'],['radius',10,'Outer radius · mm'],
      ['spacing',.2,'Turn spacing · mm'],['tolerance',.01,'Chord tolerance · mm'],['inward',false,'Start at outside']
    ],v=>{create([spiral(v,bed)],null,null);activate('Select');},v=>{
      preview([]);
      const path=spiral(v,bed);
      preview([path]);
      $('drawInfo').textContent=(path.points.length-1)+' segments · Use a line operation. The spiral is an open path.';
    })],
    ['Radial array', () => arrange('Radial array'), some],
    ['Array along guide', () => arrange('Along guide'), pair],
    ['Text on path', textGuide, n === 1 ? '' : pair],
    ['Convert copy to paths', () => create(flat(), null, 'Outlines'), some],
    [
      'Offset / outline',
      () =>
        operation(
          'Offset',
          [
            ['distance', 1, 'Distance ± mm'],
            ['join', 'Round', 'Join', ['Round', 'Square', 'Miter']],
            ['cap', 'Round', 'Open caps', ['Round', 'Butt', 'Square']],
            ['limit', 2, 'Miter limit'],
          ],
          (v) => offsetPaths(flat(), v.distance, v.join, v.cap, v.limit),
        ),
      some,
    ],
    ...['Union', 'Intersection', 'Back minus front', 'Front minus back', 'XOR'].map((op, i) => [
      op,
      () =>
        operation(op, [], () =>
          groups
            .map(outlines)
            .reduce((a, b) =>
              boolean(
                ...(i === 3 ? [b, a] : [a, b]),
                ['Union', 'Intersection', 'Difference', 'Difference', 'Xor'][i],
              ),
            ),
        ),
      i === 2 || i === 3 ? pair : many,
    ]),
    [
      'Join endpoints',
      () =>
        operation('Join', [['tolerance', 0.1, 'Endpoint tolerance · mm']], (v) => join(flat(), v.tolerance)),
      many,
    ],
    ['Close paths', () => operation('Close', [], () => flat().map((p) => line(p.points, true))), some],
    [
      'Simplify',
      () =>
        operation('Simplify', [['tolerance', 0.1]], (v) => {
          check(v.tolerance >= 0);
          return flat().map((p) => line(simplify(p.points, v.tolerance), p.closed));
        }),
      some,
    ],
    [
      'Fillet / chamfer',
      () =>
        operation(
          'Corners',
          [
            ['radius', 1],
            ['style', 'Round'],
          ],
          (v) =>
            flat().map((p) => {
              check(p.closed && v.radius > 0, 'Choose closed polygons and a positive radius.');
              return line(
                corners(
                  p.points.slice(0, -1),
                  p.points.map(() => v.radius),
                  v.style,
                ),
                true,
              );
            }),
        ),
      some,
    ],
    ...['Trim', 'Extend', 'Split at intersections'].map((mode) => [
      mode,
      () =>
        operation(
          mode,
          [['part', 1, 'Section · front path cuts back']],
          (v) => {
            check(flat().length === 2, 'Choose two single contours.');
            return slice(...flat(), mode, v.part);
          },
          [groups[0]],
        ),
      pair,
    ]),
    ['Select all', () => choose(all)],
    ['Invert selection', () => choose(all.filter((g) => !groups.includes(g)))],
    ['Select same layer', () => choose(all.filter((g) => g.layerId === (groups[0]?.layerId || active().id)))],
    ['Select open paths', () => choose(all.filter((g) => outlines(g).some((p) => !p.closed)))],
    ['Select duplicates', dup],
    [
      'Construction / output',
      () =>
        commit(() => {
          for (const g of groups) g.construction = !g.construction;
        }),
      some,
    ],
    ...['Bring to front', 'Send to back'].map((name, i) => [
      name,
      () =>
        commit(() => {
          const rest = layout().groups.filter((g) => !groups.includes(g));
          layout().groups = i ? groups.concat(rest) : rest.concat(groups);
          select(groups);
        }),
      some,
    ]),
    ['Lock selection', () => commit(() => groups.forEach((g) => (g.locked = true))), some],
    ['Hide selection', () => commit(() => groups.forEach((g) => (g.hidden = true))), some],
    ['Unlock objects', () => commit(() => layout().groups.forEach((g) => delete g.locked))],
    ['Show objects', () => commit(() => layout().groups.forEach((g) => delete g.hidden))],
    ['Paste in place', () => api.paste({})],
    [
      'Paste at pointer',
      () => api.paste({ pointer: api.last() }),
      api.last() ? '' : 'Point at the canvas first',
    ],
    ['Cut', api.cut, some],
    ...Object.entries({
      copyParts: 'Copy',
      pasteParts: 'Paste',
      duplicate: 'Duplicate',
      deleteParts: 'Delete',
      group: 'Group',
      ungroup: 'Ungroup',
      mirrorX: 'Mirror X',
      mirrorY: 'Mirror Y',
      openTransformDialog: 'Transform selection',
      openArrangeDialog: 'Grid array / arrange',
      fit: 'Fit bed',
      fitArtwork: 'Fit drawing',
      importSvg: 'Import SVG',
      importDxf: 'Import DXF',
      editLayers: 'Edit layer table',
    }).map(([id, k]) => [k, click(id), $(id).disabled ? 'Unavailable for selection' : '']),
  ];
  return result;
}
export async function traceFile(file, api, old = null) {
  let source = old?.shape.source;
  if (file) {
    check(
      ['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && file.size <= 1500000,
      'Use a PNG, JPEG or WebP up to 1.5 MB.',
    );
    source = await new Promise((ok, no) => {
      const reader = new FileReader();
      reader.onload = () => ok(reader.result);
      reader.onerror = no;
      reader.readAsDataURL(file);
    });
  }
  check(/^data:image\/(png|jpeg|webp);base64,/.test(source), 'Invalid image.');
  const img = new Image();
  img.src = source;
  await img.decode();
  if (api.blocked()) return;
  const maskGroup = api.selection().find((g) => g !== old && api.paths(g).every((p) => p.path.closed)),
    mask = maskGroup && api.paths(maskGroup).map((p) => p.points);
  const init = old?.shape || {
    width: Math.min(50, api.bed.width / 2),
    x: 5,
    y: 5,
    brightness: 0,
    contrast: 1,
    threshold: 128,
    invert: false,
    holes: true,
    tolerance: 0.08,
    minArea: 0.1,
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    mask: null,
  };
  const c = document.createElement('canvas'),
    ctx = c.getContext('2d', { willReadFrequently: true });
  function resolve(v) {
    check(
      v.width > 0 &&
        v.minArea >= 0 &&
        v.tolerance >= 0 &&
        v.threshold >= 0 &&
        v.threshold <= 255 &&
        v.contrast > 0,
      'Check width, threshold (0–255), contrast and tolerances.',
    );
    check(
      Math.min(v.left, v.right, v.top, v.bottom) >= 0 && v.left + v.right < 100 && v.top + v.bottom < 100,
      'Crop margins must leave part of the image.',
    );
    const w = (img.width * (100 - v.left - v.right)) / 100,
      h = (img.height * (100 - v.top - v.bottom)) / 100,
      k = Math.min(1, 768 / Math.max(w, h));
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, (img.width * v.left) / 100, (img.height * v.top) / 100, w, h, 0, 0, c.width, c.height);
    const data = ctx.getImageData(0, 0, c.width, c.height).data,
      W = c.width,
      H = c.height,
      step = v.width / W;
    const edges = new Map();
    const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && bits[y * W + x],
      bits = new Uint8Array(W * H);
    for (let i = 0; i < bits.length; i++) {
      const j = i * 4,
        val =
          (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114 - 128) * v.contrast +
          128 +
          v.brightness;
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      const delta = v.dither ? (bayer[((i % W) % 4) + 4 * (Math.floor(i / W) % 4)] - 7.5) * 15 : 0;
      bits[i] = data[j + 3] && val < v.threshold + delta !== v.invert ? 1 : 0;
    }
    const link = (a, b) => {
      if (!edges.has(a)) edges.set(a, []);
      edges.get(a).push(b);
      check(edges.size < 80000, 'Too much detail. Crop or change the threshold.');
    };
    const stride = W + 1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (at(x, y)) {
          const a = y * stride + x;
          if (!at(x, y - 1)) link(a, a + 1);
          if (!at(x + 1, y)) link(a + 1, a + 1 + stride);
          if (!at(x, y + 1)) link(a + 1 + stride, a + stride);
          if (!at(x - 1, y)) link(a + stride, a);
        }
    const ps = [];
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#e84020';
    while (edges.size) {
      const start = edges.keys().next().value;
      let id = start,
        ring = [];
      do {
        const x = id % stride,
          y = Math.floor(id / stride);
        ring.push(point(v.x + x * step, v.y + (H - y) * step));
        const links = edges.get(id),
          next = links.pop();
        if (!links.length) edges.delete(id);
        id = next;
      } while (id !== start);
      ring.push(ring[0]);
      if (Math.abs(area(ring)) < v.minArea || (!v.holes && area(ring) > 0)) continue;
      ring = simplify(ring, v.tolerance);
      if (ring.length < 4 || Math.abs(area(ring)) < 1e-8) continue;
      ps.push(line(ring, true));
      check(ps.length <= 2000, 'Increase the minimum area to reduce detail.');
      ctx.beginPath();
      ring.forEach((p) => ctx.lineTo((p.x - v.x) / step, H - (p.y - v.y) / step));
      ctx.stroke();
    }
    check(ps.length, 'No contours. Adjust the threshold or minimum area.');
    const guide = v.masked ? mask || init.mask : null;
    return [
      { kind: 'Trace', ...v, mask: guide, source },
      guide
        ? boolean(
            ps,
            guide.map((p) => line(p, true)),
            'Intersection',
          )
        : ps,
    ];
  }
  panel(
    'Trace bitmap',
    [
      ['width', init.width],
      ['threshold', init.threshold, 'Threshold · 0–255'],
      ['x', init.x],
      ['y', init.y],
      ['brightness', init.brightness, 'Brightness'],
      ['contrast', init.contrast, 'Contrast ×'],
      ['minArea', init.minArea, 'Minimum area · mm²'],
      ['tolerance', init.tolerance],
      ...['left', 'right', 'top', 'bottom'].map((k) => [k, init[k], 'Crop ' + k + ' %']),
      ['invert', init.invert, 'Invert'],
      ['dither', !!init.dither, 'Ordered dither'],
      ['holes', init.holes, 'Include holes'],
      ...(mask || init.mask ? [['masked', !!init.mask, 'Use vector mask']] : []),
    ],
    (v) => {
      const [shape, ps] = resolve(v);
      return api.create(ps, shape, null, {
        original: old,
        layer: old ? api.layout().layers.find((l) => l.id === old.layerId) : api.active(),
        guide: v.masked ? maskGroup : null,
      });
    },
    (v) => {
      const [, ps] = resolve(v);
      api.preview(ps);
      $('drawInfo').textContent =
        ps.length + ' paths · Red shows the trace. Source pixels are kept for editing only.';
    },
  );
  $('drawFields').prepend(c);
}
