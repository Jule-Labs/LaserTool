import { coverage, detachText, check, geometry, payload, point, boolean, simplify, line, area } from './draw-geometry.mjs';
const faces = {inter:'Inter', 'ibm-plex-mono':'IBM Plex Mono', 'roboto-slab':'Roboto Slab'};
const $ = (id) => document.getElementById(id);
export const tools = {
  Select: ['V', 'M5 3l14 10-7 1-3 7z', 'Drag to select · Shift toggles · Alt cycles'],
  Nodes: [
    'N',
    'M4 17Q5 3 19 6M2 15h4v4H2zM17 4h4v4h-4z',
    'Drag handles · Alt separates · Shift mirrors · Double-click edge to insert',
  ],
  Pan: [
    'H',
    'M12 2v20M2 12h20M9 5l3-3 3 3M5 9l-3 3 3 3M19 9l3 3-3 3M9 19l3 3 3-3',
    'Drag to pan · Wheel zooms',
  ],
  Zoom: [
    'Z',
    'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M6 10h8M10 6v8',
    'Drag a box to zoom · Click to zoom in',
  ],
  Line: ['L', 'M4 20L20 4M2 18h4v4H2zM18 2h4v4h-4z', 'Drag or click for length and angle'],
  Polyline: [
    'P',
    'M3 19L7 4l10 14 4-13M5 2h4v4H5zM15 16h4v4h-4z',
    'Click points · Enter finishes · Click first to close',
  ],
  Spline: [
    'C',
    'M3 17C7-10 15 34 21 6M2 16h3v3H2zM10 10h3v3h-3zM19 4h3v3h-3z',
    'Click through points · Enter to edit handles · Click first to close · Backspace undoes a point',
  ],
  Pen: [
    'B',
    'M3 19C9-2 15 26 21 5M3 19L8 4M21 5l-4 14',
    'Drag tangents · Alt breaks symmetry · Enter finishes',
  ],
  Freehand: ['F', 'M3 18Q7-6 10 12T21 6', 'Drag to draw · Release at first point to close'],
  Rectangle: ['R', 'M3 5H21V19H3Z', 'Drag corners · Shift square · Alt from center'],
  Ellipse: ['E', 'M22 12a10 8 0 1 1-20 0 10 8 0 1 1 20 0', 'Drag bounds · Shift circle · Alt from center'],
  Arc: [
    'A',
    'M3 19Q7-6 21 10M1 17h4v4H1zM19 8h4v4h-4z',
    'Click start, through and end · Use Dimensions for angles',
  ],
  Polygon: ['G', 'M12 2L22 9 18 21H6L2 9Z', 'Drag center to vertex · Edit sides in Properties'],
  Star: [
    'S',
    'M12 2L15 9 22 10 17 15 18 22 12 18 6 22 7 15 2 10 9 9Z',
    'Drag center to tip · Edit points in Properties',
  ],
  Text: ['T', 'M4 7V4H20V7M12 4V20M8 20H16', 'Click a baseline or drag a text box'],
  'Text on path': ['', 'M2 18Q12 6 22 18M6 9V4M3 4H9M16 9V4M13 4H19', 'Select text and a guide, or just a guide for new text'],
  QR: [
    'Q',
    'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4M14 21v-2M20 14h1',
    'Click to place a QR code',
  ],
  Barcode: ['', 'M3 4v16M6 4v16M8 4v16M12 4v16M16 4v16M17 4v16M21 4v16', 'Click to place a Code 128 barcode'],
  Guide: [
    '',
    'M2 8h20M8 2v20M12 12h3m3 0h3M12 16v5',
    'Click for horizontal guide · Shift for vertical · Non-output',
  ],
  Measure: [
    'M',
    'M2 16L16 2l6 6L8 22zM6 12l3 3M10 8l2 2M14 4l3 3',
    'Drag to measure length, angle and offsets · Non-output',
  ],
  Trace: ['', 'M3 4H21V20H3ZM3 17l6-6 4 4 3-3 5 5M15 8h2', 'Open a PNG or JPEG to trace'],
  More: ['', 'M3 12h2M11 12h2M19 12h2', 'Search drawing commands'],
};
export const defaults = {
  width: 20,
  height: 12,
  boxWidth: 0,
  length: 20,
  angle: 0,
  radius: 12,
  start: 0,
  sweep: 90,
  closure: 'Open',
  style: 'Round',
  tl: 0,
  tr: 0,
  bl: 0,
  br: 0,
  sides: 5,
  inner: 6,
  text: 'LaserTool',
  font: 'inter',
  bold: false,
  italic: false,
  tracking: 0,
  spacing: 1.2,
  align: 'Left',
  margin: 4,
  tolerance: 0.15,
  counter: 1,
  row: 1,
  records: '',
  baseline: 0,
  offset: 0,
  reverse: false,
};
export function shapeDefaults(kind, p) {
  return {
    ...defaults,
    ...p,
    kind,
    ...(kind === 'Barcode' ? { width: 50, margin: 10 } : {}),
    ...(kind === 'Text' ? { height: 6 } : {}),
  };
}
const labels = {
  x: 'X · mm',
  y: 'Y · mm',
  width: 'Width · mm',
  boxWidth: 'Text box · mm (0 auto)',
  height: 'Height · mm',
  length: 'Length · mm',
  angle: 'Angle · °',
  radius: 'Radius · mm',
  start: 'Start · °',
  sweep: 'Sweep · °',
  closure: 'Closure',
  style: 'Corners',
  tl: 'Top left · mm',
  tr: 'Top right · mm',
  bl: 'Bottom left · mm',
  br: 'Bottom right · mm',
  sides: 'Sides / points',
  inner: 'Inner radius · mm',
  text: 'Content · {n} counter · {value} row',
  font: 'Typeface',
  bold: 'Bold',
  italic: 'Italic',
  tracking: 'Tracking · mm',
  spacing: 'Line spacing ×',
  align: 'Alignment',
  margin: 'Quiet margin · modules',
  tolerance: 'Deviation · mm',
  counter: 'Counter',
  row: 'Row number',
  records: 'Values · one per line',
  baseline: 'Baseline · mm',
  offset: 'Start offset · mm',
  reverse: 'Reverse direction',
  closed: 'Closed',
};
const options = {
  closure: ['Open', 'Chord', 'Sector'],
  style: ['Round', 'Chamfer', 'Inset'],
  font: ['inter', 'ibm-plex-mono', 'roboto-slab'],
  align: ['Left', 'Center', 'Right'],
};
const schema = {
  Rectangle: 'x y width height style tl tr bl br',
  Ellipse: 'x y width height',
  Line: 'x y length angle',
  Polygon: 'x y radius angle sides',
  Star: 'x y radius angle sides inner',
  Arc: 'x y radius start sweep closure',
  Text: 'text font height boxWidth tracking spacing align bold italic x y',
  QR: 'text x y width margin',
  Barcode: 'text x y width height margin',
  Freehand: 'tolerance closed',
  Path: 'closed',
};
export function rail() {
  const wrap = document.querySelector('.canvas-wrap'),
    box = document.createElement('div');
  box.className = 'drawing-area';
  wrap.before(box);
  const bar = document.createElement('div');
  bar.id = 'drawBar';
  bar.innerHTML =
    '<strong id="activeTool"></strong><button id="drawProps">Properties</button><button id="finishPath" hidden>Finish</button><button id="drawCancel" hidden>Cancel</button><span id="drawReadout"></span><button id="toggleSnap" aria-pressed="true">Snap</button><button id="snapOptions" title="Snapping settings" aria-label="Snapping settings">⚙</button><button id="drawMenu">Tools…</button>';
  box.before(bar);
  const rail = document.createElement('div');
  rail.id = 'drawRail';
  rail.setAttribute('role', 'toolbar');
  rail.setAttribute('aria-label', 'Drawing tools');
  box.append(rail, wrap);
  for (const [name, [key, d, hint]] of Object.entries(tools)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tool = name;
    b.title = name + (key ? ' (' + key + ')' : '') + ' · ' + hint;
    b.setAttribute('aria-label', name);
    b.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
    rail.append(b);
  }
  document.querySelector('.canvas-footer span').id = 'toolHint';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp';
  input.id = 'drawImage';
  input.hidden = true;
  document.body.append(input);
  const d = document.createElement('dialog');
  d.className = 'tool-dialog';
  d.id = 'drawDialog';
  d.setAttribute('aria-labelledby', 'drawTitle');
  d.innerHTML =
    '<form><div class="dialog-heading"><h2 id="drawTitle"></h2><button type="button" id="cancelDraw">Cancel</button></div><div id="drawFields"></div><p id="drawInfo"></p><p id="drawError" class="error" role="alert"></p><p class="dialog-error error"></p><button id="acceptDraw" class="primary">Apply</button></form>';
  document.body.append(d);
  $('cancelDraw').onclick = () => d.close();
}
export function panel(title, fields, apply, preview, description = '') {
  const d = $('drawDialog'),
    form = d.querySelector('form'),
    area = $('drawFields');
  if (d.open) d.close();
  $('acceptDraw').textContent = 'Apply';
  $('drawTitle').textContent = title;
  $('drawError').textContent = '';
  $('drawInfo').textContent = description;
  $('acceptDraw').hidden = false;
  area.replaceChildren();
  const inputs = {};
  for (const [key, value, label, choices] of fields) {
    const type = typeof value,
      select = choices || options[key],
      multi = ['text', 'records'].includes(key);
    const l = document.createElement('label');
    l.textContent = label || labels[key] || key;
    const input = document.createElement(select ? 'select' : multi ? 'textarea' : 'input');
    if (select) for (const option of select) {
      if (key === 'font' && !select.includes(value) && !input.options.length)
        input.add(new Option('Unavailable · ' + value, value));
      input.add(new Option(key === 'font' ? faces[option] : option, option));
    }
    else if (!multi) input.type = type === 'boolean' ? 'checkbox' : type === 'number' ? 'number' : 'text';
    if (type === 'boolean') {
      l.className = 'drawCheck';
      input.checked = value;
    } else input.value = type === 'number' ? Number(value.toFixed(5)) : value;
    if (type === 'number') {
      input.dataset.start = input.value;
      input.dataset.exact = value;
      input.required = true;
      input.step = 'any';
    }
    if (multi) {
      input.rows = 2;
      l.className = 'drawWide';
    }
    input.name = key;
    l.append(input);
    area.append(l);
    inputs[key] = input;
  }
  const status = document.createElement('div');
  if (inputs.font) {
    status.id = 'fontCoverage';
    status.className = 'drawWide';
    status.setAttribute('role','status');
    inputs.font.parentElement.after(status);
  }
  function run(fn) {
    try {
      const values = Object.fromEntries(
        Object.entries(inputs).map(([k, i]) => [
          k,
          i.type === 'checkbox'
            ? i.checked
            : i.type === 'number'
              ? i.value === i.dataset.start
                ? Number(i.dataset.exact)
                : i.valueAsNumber
              : i.value,
        ]),
      );
      check(!Object.values(values).some(Number.isNaN), 'Enter a valid number.');
      $('drawError').textContent = '';
      if (inputs.font) {
        status.replaceChildren();
        $('drawInfo').textContent = '';
        const info = coverage(values, payload(values));
        const codes = info.missing.slice(0,12).map(c =>
          c + ' U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'));
        status.textContent = !info.available ? 'Style unavailable. ' : info.missing.length ?
          'Missing '+info.missing.length+' · '+codes.join(', ')+(info.missing.length>12?' … ':' ') :
          info.count+' distinct characters covered';
        for (const replacement of info.alternatives) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = 'Use '+faces[replacement.font]+(values.bold?' Bold':'')+(replacement.italic?' Italic':'');
          b.onclick = () => {
            inputs.font.value = replacement.font;
            inputs.italic.checked = replacement.italic;
            run(preview);
          };
          status.append(b);
        }
        check(info.available && !info.missing.length, 'Choose a compatible style or edit the text.');
      }
      return fn?.(values);
    } catch (e) {
      $('drawError').textContent = e.message || String(e);
      return false;
    }
  }
  form.oninput = () => run(preview);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (run(apply) !== false) d.close();
  };
  d.showModal();
  const first = area.querySelector('input,textarea,select');
  first?.focus();
  if (first?.type !== 'checkbox') first?.select?.();
  run(preview);
}
export function shapePanel(s, commit, preview, local = (v) => v, canDetach = false) {
  let names = schema[s.kind].split(' ');
  if (s.guide)
    names = names
      .filter((k) => !['x', 'y', 'boxWidth'].includes(k))
      .concat(['baseline', 'offset', 'reverse']);
  if (names.includes('text')) names.push('counter', 'row', 'records');
  if (canDetach && s.guide) names.push('detach');
  function resolve({detach, ...values}) {
    const next = local({ ...s, ...values });
    const shape = detach ? detachText(next) : next,
      ps = geometry(shape);
    if (names.includes('text'))
      $('drawInfo').textContent =
        'Preview · ' +
        payload(shape) +
        (shape.guide ? ' · Text follows a copy of the curve. The original guide is excluded from output.' : '') +
        (['QR', 'Barcode'].includes(s.kind) ? ' · Use a fill operation for solid bars or modules.' : '');
    return [shape, ps];
  }
  panel(
    s.kind + ' properties',
    names.map((k) => [
      k,
      k === 'detach' ? false : s[k] ?? defaults[k],
      k === 'detach' ? 'Straighten at guide start · reset offsets' : s.kind === 'Ellipse'
        ? { x: 'Center X · mm', y: 'Center Y · mm', width: 'Diameter X · mm', height: 'Diameter Y · mm' }[k]
        : undefined,
    ]),
    (v) => commit(...resolve(v)),
    (v) => preview(...resolve(v)),
  );
}
export function menu(commands, activate, title = 'Drawing tools') {
  const d = $('drawDialog');
  const needsAnchor=title==='Node tools'&&commands.some(c=>c[2]==='Select an anchor')
  panel(title, [['search', '', 'Find a tool or command']], () => false, undefined,
    needsAnchor?'Close this panel and click an anchor on the canvas to enable anchor editing.':'');
  $('acceptDraw').hidden = true;
  const area = $('drawFields'),
    q = area.querySelector('input');
  area.firstChild.className = 'drawWide';
  const list = document.createElement('div');
  list.id = 'drawCommands';
  area.append(list);
  function choose(fn) {
    d.close();
    fn();
  }
  function render() {
    list.replaceChildren();
    for (const [name, fn, reason] of [
      ...commands,
      ...Object.keys(tools)
        .filter(() => title === 'Drawing tools')
        .filter((k) => k !== 'More')
        .map((k) => [k, () => activate(k)]),
    ]) {
      if (!name.toLowerCase().includes(q.value.toLowerCase())) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name;
      b.disabled = !!reason;
      if (reason && !(needsAnchor && reason==='Select an anchor')) {
        const small = document.createElement('small');
        small.textContent = reason;
        b.append(small);
      }
      b.onclick = () => choose(fn);
      list.append(b);
    }
  }
  q.oninput = render;
  d.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    list.querySelector('button:enabled')?.click();
  };
  render();
}
