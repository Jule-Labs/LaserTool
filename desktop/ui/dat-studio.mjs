const $ = (id) => document.getElementById(id);
const call = (action, args) => window.laserTool.study(action, args);
function dialog(id, title, html) {
  const d = document.createElement('dialog');
  d.className = 'tool-dialog datStudio';
  d.id = id;
  d.setAttribute('aria-labelledby', id + 'Title');
  d.innerHTML =
    '<div class="dialog-heading"><h2 id="' +
    id +
    'Title">' +
    title +
    '</h2><button class="done">Close</button></div>' +
    html +
    '<p class="feedback" role="status"></p><p class="dialog-error error"></p>';
  document.body.append(d);
  d.querySelector('.done').onclick = () => d.close();
  d.oncancel = (e) => {
    if (d.dataset.busy) e.preventDefault();
  };
  return d;
}
function say(d, text, error = false) {
  const el = d.querySelector('.feedback');
  el.textContent = text;
  el.classList.toggle('error', error);
}
async function run(d, fn) {
  if (d.dataset.busy) return;
  d.dataset.busy = '1';
  say(d, '');
  const controls = [...d.querySelectorAll('button,select,input')];
  controls.forEach((b) => (b.inert = true));
  try {
    await fn();
  } catch (e) {
    say(d, e.message, true);
  } finally {
    delete d.dataset.busy;
    controls.forEach((b) => (b.inert = false));
  }
}
const lens = dialog(
  'lensEditor',
  'Lens tables & DAT settings',
  `
<div class="studioTools"><button id="ctbImport">Import CTB + TXT…</button><select id="ctbList" aria-label="Local lens library"></select><button id="ctbRemove">Remove</button></div>
<div class="lensPair">
 <section><canvas id="ctbGrid" width="640" height="640" aria-label="Correction grid in file order"></canvas>
 <div class="studioTools"><label><input id="ctbGain" type="checkbox"> Magnify displacement 3×</label><span id="ctbNode"></span></div>
 <p class="muted" id="lensHint"></p></section>
 <section><h3 id="lensName"></h3><div id="lensMeta"></div>

 <h3 id="lensProfile"></h3>
 <div class="datOptions">
 <label>Offline writer<select id="datSchema"><option value="managed">Managed schema · full profiles</option><option value="compact">Compact · reduced settings</option></select></label>
 <label>Workshop fill + line<select id="datFill"><option value="flat">Flatten into outline</option><option value="native">Separate native fill · managed only</option></select></label>
 <label>Stroke tolerance (mm)<input type="number" id="datFit" min="0" max="0.1" step="0.001" value="0"></label>
 <label>Stroke timing<select id="datStroke"><option value="lines">Mark delay per segment</option><option value="connected">Connected · polygon delay at joins</option></select></label>
 <label>Outline import and test export<select id="datUnits"><option value="world">Assume 1,000 bits/mm for editing</option><option value="field">Experimental · lens bits/mm</option></select></label>
 </div>
 <p class="muted">Zero tolerance keeps every sample. Review fitted paths in Miyachi red dot. Check KFactor against the controller before assuming a size. Offline only · marking disabled.</p>
 <button class="primary" id="ctbApply">Apply to DAT profile</button>
 </section>
</div>`,
);
let library, grid;
const canvas = $('ctbGrid'),
  ctx = canvas.getContext('2d');
function drawGrid() {
  ctx.fillStyle = '#0b1513';
  ctx.fillRect(0, 0, 640, 640);
  if (!grid) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a5beb4';
    ctx.font = '24px system-ui';
    ctx.fillText('Import a lens correction table', 320, 314);
    ctx.font = '18px system-ui';
    ctx.fillText('Select either file from a matching CTB / TXT pair', 320, 350);
    return;
  }
  const gain = $('ctbGain').checked ? 3 : 1;
  for (const corrected of [false, true]) {
    ctx.beginPath();
    ctx.strokeStyle = corrected ? '#94eec9' : '#435550';
    ctx.lineWidth = corrected ? 1.8 : 1;
    for (let axis = 0; axis < 2; axis++)
      for (let line = 0; line <= 64; line += 4) {
        for (let n = 0; n <= 64; n++) {
          const x = axis ? line : n,
            y = axis ? n : line,
            i = y * 65 + x;
          const f = (t, v) =>
            46 + 548 * (t / 64 + (corrected ? (gain * (v - Math.min(65535, t * 1024))) / 65536 : 0));
          ctx[n ? 'lineTo' : 'moveTo'](f(x, grid.x[i]), 640 - f(y, grid.y[i]));
        }
      }
    ctx.stroke();
  }
}
canvas.onpointermove = (e) => {
  if (!grid) return;
  const b = canvas.getBoundingClientRect();
  const node = (v) => Math.max(0, Math.min(64, Math.round(((v * 640 - 46) * 64) / 548)));
  const c = node((e.clientX - b.left) / b.width),
    r = node((b.bottom - e.clientY) / b.height),
    i = r * 65 + c;
  $('ctbNode').textContent = '[' + c + ', ' + r + ']  ' + grid.x[i] + ' / ' + grid.y[i];
};
$('ctbGain').onchange = drawGrid;
async function selectLens() {
  const id = $('ctbList').value;
  grid = null;
  drawGrid();
  $('ctbNode').textContent = '';
  $('ctbApply').disabled = true;
  $('ctbRemove').disabled = !id;
  if (id) grid = await call('optics-grid', { id });
  $('lensName').textContent = grid?.name || 'No lens selected';
  $('lensMeta').replaceChildren();
  if (grid) {
    for (const [key, value] of [
      ['Table', grid.stem + ' · ' + grid.byteLength.toLocaleString() + ' bytes'],
      ['Aperture / focal length', grid.aperture + ' / ' + grid.focallength + ' mm'],
      ['Lens KFactor', grid.calfactor + ' bits/mm'],
      ['Nominal span', grid.nominalSpanMm.toFixed(2) + ' mm'],
      ['Peak grid displacement', grid.maxDeviationBits.toFixed(1) + ' bits'],
      ['SHA-256', grid.sha.slice(0, 16) + '…'],
    ]) {
      const row = document.createElement('div'),
        v = document.createElement('b');
      v.textContent = value;
      v.title = key === 'SHA-256' ? grid.sha : value;
      row.append(key, v);
      $('lensMeta').append(row);
    }
  }
  $('lensHint').textContent = grid?.is3D
    ? '3D extension · XY inspection only.'
    : grid
      ? '65 × 65 nodes · mint shows the stored grid. Grey shows the ideal grid. Hover for raw X / Y. Nominal span is not the usable field.'
      : 'Keep matching file names in one folder. You can import several lenses together. Files are copied into local settings.';
  $('datUnits').options[1].disabled = !grid || grid.is3D;
  if (!grid) $('datUnits').value = 'world';
  $('ctbApply').disabled = !library.profile || !!grid?.is3D;
  drawGrid();
}
async function refreshLens(selected) {
  library = await call('optics-list');
  const { choice, lenses, profile } = library;
  $('ctbList').replaceChildren(
    new Option('No lens · managed units', ''),
    ...lenses.map(
      (l) =>
        new Option(
          l.stem +
            ' · ' +
            l.name +
            ' · ' +
            l.calfactor +
            ' bits/mm' +
            (l.is3D ? ' · 3D' : '') +
            (l.id === choice.lens ? ' ✓' : ''),
          l.id,
        ),
    ),
  );
  $('ctbList').value = selected ?? choice.lens;
  $('lensProfile').textContent = profile
    ? profile.name + ' · ' + profile.field.width + ' × ' + profile.field.height + ' mm'
    : 'Choose a DAT machine to apply settings';
  $('datUnits').value = choice.fieldUnits ? 'field' : 'world';
  $('datFill').value = choice.nativeFill ? 'native' : 'flat';
  $('datFit').value = choice.toleranceMM ?? 0;
  $('datStroke').value = choice.connected ? 'connected' : 'lines';
  $('datSchema').value = choice.managed ? 'managed' : 'compact';
  await selectLens();
}
$('optics').onclick = () => {
  lens.showModal();
  run(lens, () => refreshLens());
};
$('ctbList').onchange = () => run(lens, selectLens);
$('ctbImport').onclick = () =>
  run(lens, async () => {
    const ids = await call('optics-import');
    if (ids) {
      await refreshLens(ids[0]);
      say(lens, ids.length + ' lens pair(s) verified. Apply to associate a lens with this post processor.');
    }
  });
$('ctbRemove').onclick = () =>
  run(lens, async () => {
    if (!confirm('Remove this local copy? Original files are unchanged.')) return;
    await call('optics-remove', { id: $('ctbList').value });
    await refreshLens();
  });
$('ctbApply').onclick = () =>
  run(lens, async () => {
    const v = await call('optics-apply', {
      id: library.profile.id,
      managed: $('datSchema').value === 'managed',
      nativeFill: $('datFill').value === 'native',
      toleranceMM: $('datFit').valueAsNumber,
      connected: $('datStroke').value === 'connected',
      fieldUnits: $('datUnits').value === 'field',
      lens: $('ctbList').value,
    });
    await refreshLens();
    say(lens, 'Saved · ' + v.label);
  });
const lab = dialog(
  'archiveDialog',
  'DAT inspector',
  `
<div class="studioTools"><button id="datA" class="primary">Open DAT or JOB…</button><button id="datB" disabled>Compare with…</button><button id="datCopy" disabled>Save exact copy of A…</button><button id="datJson" disabled>Save report…</button></div>
<div id="datFiles">Inspect local files without changing your study. Unknown properties remain intact in an exact copy.</div>
<div class="studioTools" id="datFilters" hidden><select id="datRecords" aria-label="Object record"></select><input id="datFind" type="search" aria-label="Filter properties" placeholder="Find property or group"><label><input type="checkbox" id="diffOnly"> Differences</label><label><input type="checkbox" id="datRaw"> Raw only</label></div>
<div id="datEvidence"></div>
<div id="datRows" hidden><table><thead><tr><th>Property</th><th>A</th><th>B</th><th>Change</th></tr></thead><tbody id="datBody"></tbody></table></div>
<div id="datPayload" hidden><div class="studioTools"><strong id="datKey"></strong><button id="datPrev">Previous</button><button id="datNext">Next</button></div><div class="studioTools" id="datMeasure" hidden><span id="datSpan"></span>
<label>Known width (mm) <input type="number" step="any" min="0" id="datWidth"></label>
<output for="datWidth" id="datEstimate"></output></div><pre id="datBytes"></pre></div>
<p class="muted">Keep the original extension. LEC-1 2.2.30.4 can scale JOB and DAT differently. Objects match by position. Properties match by group, slot, name and occurrence. Select a value to inspect vector instructions or bytes. Reports can include job names and text.</p>`,
);
const inspect = (mode, args = {}) => call('dat-lab', { mode, ...args });
let summary,
  rows = [],
  payload;
function render() {
  const term = $('datFind').value.toLowerCase(),
    body = $('datBody');
  body.replaceChildren();
  payload = null;
  $('datPayload').hidden = true;
  for (const row of rows) {
    const key =
      (row.group ? row.group + '[' + row.slot + '].' : row.slot ? '[' + row.slot + '] ' : '') + row.key;
    if ($('datRaw').checked && !row.a?.raw && !row.b?.raw) continue;
    if (!key.toLowerCase().includes(term) || ($('diffOnly').checked && !row.state)) continue;
    const tr = body.insertRow();
    tr.insertCell().textContent = key;
    for (const side of ['a', 'b']) {
      const p = row[side],
        cell = tr.insertCell();
      if (!p) continue;
      const button = document.createElement('button');
      button.textContent = p.value;
      button.title = p.value + ' · offset ' + p.offset + ' · ' + p.size + ' bytes';
      button.onclick = () =>
        run(lab, async () => {
          payload = { side, index: Number($('datRecords').value), prop: p.index, key, start: 0 };
          await details(0);
        });
      const meta = document.createElement('small');
      meta.textContent = '#' + (p.index + 1) + ' · ' + p.size + ' B @ ' + p.offset;
      cell.append(button, meta);
    }
    const delta = tr.insertCell();
    delta.textContent = row.state;
    if (row.firstDifference) {
      const n = row.firstDifference.triple;
      const detail = document.createElement('small');
      detail.textContent = n === undefined ? 'byte ' + row.firstDifference.byte : 'triple ' + n;
      delta.append(detail);
    }
    if (row.state) tr.className = 'changed';
  }
  if (!body.rows.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 4;
    cell.textContent = 'No matching properties in this record.';
  }
  $('datRows').scrollTop = 0;
}
function showSpan(span) {
  $('datMeasure').hidden = !span;
  if (!span) return;
  const fmt = (n) => Number(n.toPrecision(7)).toString();
  $('datSpan').textContent = 'Raw outline · ' + fmt(span.width) + ' × ' + fmt(span.height) + ' units';
  const source=payload.side==='b'?summary.b:summary.a;
  if(/\.dat$/i.test(source?.name))$('datSpan').textContent+=' · WinLase span '+fmt(span.width/100)+' × '+fmt(span.height/100)+' (bits × 100)';
  const c=span.circle;
  if(c)$('datSpan').textContent+=' · '+c.kind+' · center ('+c.center.map(fmt).join(', ')+') · Ø '+fmt(c.diameter)+
    ' · '+c.segments+' segments'+(c.direction?' · '+c.direction+' (Y up) · max radial error '+fmt(c.pathError)+' raw units':'');
  const input = $('datWidth'), estimate = $('datEstimate');
  input.parentElement.firstChild.textContent=c?'Known diameter (mm) ':'Known width (mm) ';
  input.value = '';
  input.disabled = span.width === 0;
  input.oninput = () => {
    const mm = input.valueAsNumber, scale = (c?.diameter??span.width) / mm;
    estimate.textContent = input.disabled ? 'Vertical line only' :
      mm > 0 && scale > 0 && Number.isFinite(scale)
        ? 'Estimated ' + fmt(scale) + ' units/mm'
        : 'Enter design width or circle diameter';
  };
  input.oninput();
}
async function details(delta) {
  const start = payload.start + delta;
  const current = payload;
  const v = await inspect('detail', { ...current, start });
  if (payload !== current) return;
  if (!delta) showSpan(v.span);
  payload.start = start;
  $('datKey').textContent =
    payload.side.toUpperCase() +
    ' · ' +
    payload.key +
    ' · ' +
    (v.total ? start + 1 : 0) +
    '–' +
    (start + v.lines.length) +
    ' / ' +
    v.total;
  $('datPayload').hidden = false;
  $('datBytes').textContent =
    (v.vector ? 'Index   Opcode   Instruction   X / operand   Y / operand\n' : '') + v.lines.join('\n');
  $('datBytes').scrollTop = 0;
  $('datPrev').disabled = start === 0;
  $('datNext').disabled = start + 64 >= v.total;
}
function recordEvidence(){
  const target=$('datEvidence'),record=summary.records[Number($('datRecords').value)];
  target.replaceChildren();
  for(const [side,v] of [['A',record?.evidence],['B',record?.otherEvidence]]){
    if(!v)continue;
    const line=document.createElement('div');
    target.append(line);
    if(v.kind==='barcode'){
      const label=v.symbology??(v.sampleMatch?v.sampleMatch+' sample match':'Ambiguous barcode');
      line.textContent=side+' · '+label+' · CodeType '+(v.code??'unknown')+' · Preferences '+(v.preferences??'unknown')+
        ' · Stored geometry only. Payload and scan quality unverified.';
    }else if(v.kind==='points'){
      const [x,y,u,w]=v.rawBounds;
      const canvas=document.createElement('canvas');
      canvas.width=160;canvas.height=84;
      canvas.setAttribute('aria-label',side+' point order, first site highlighted');
      const ctx=canvas.getContext('2d');
      const scale=Math.min(124/(u-x||1),56/(w-y||1));
      for(const [i,p] of v.sites.entries()){
        const a=80+(p.x-(x+u)/2)*scale,b=42-(p.y-(y+w)/2)*scale;
        ctx.fillStyle=i?'#b9d8db':'#ffb16d';
        ctx.beginPath();ctx.arc(a,b,3,0,Math.PI*2);ctx.fill();
        if(v.count<=12){ctx.fillStyle='#fff';ctx.fillText(String(i+1),a+4,b-2)}
      }
      const text=document.createElement('span');
      text.textContent=side+' · '+v.count+' points in '+v.columns+' × '+v.rows+' grid · '+v.pulses+' pulses per point · Raw delay '+[...new Set(v.rawDelayRange)].join('–')+
        (v.count>v.sites.length?' · First '+v.sites.length+' shown':'')+' · Inspection only';
      line.append(canvas,text);
    }else line.textContent=side+' · Unrecognized point sequence. Inspect the raw instructions.';
  }
}
async function loadRecord() {
  recordEvidence();
  rows = await inspect('rows', { index: Number($('datRecords').value) });
  render();
}
async function openFile(side) {
  const next = await inspect('open', { side });
  if (!next) return;
  summary = next;
  const { a, b, records } = summary;
  $('datFiles').replaceChildren();
  for (const f of [a, b].filter(Boolean)) {
    const line = document.createElement('div');
    line.textContent =
      (f === a ? 'A' : 'B') +
      ' · ' +
      f.name +
      ' · ' +
      f.magic +
      (f.magic === 'FEED' ? ' (WinLase JOB · inspection only)' : '') +
      (f.magic === 'C0DE' ? ' (unconfirmed variant)' : '') +
      ' · ' +
      f.size.toLocaleString() +
      ' bytes · SHA-256 ' +
      f.sha.slice(0, 16) +
      '…';
    const {properties,raw,vectors}=f.coverage;
    line.textContent+=' · '+properties+' properties · '+vectors+' vector lists · '+raw+' raw';
    if (f.markingFlags) line.textContent += ' · Marking flags present. Exact copies retain them.';
    line.title = f.sha;
    $('datFiles').append(line);
  }
  for (const id of ['datB', 'datCopy', 'datJson']) $(id).disabled = false;
  $('datFilters').hidden = $('datRows').hidden = false;
  $('datFind').value = '';
  $('datRaw').checked = $('diffOnly').checked = false;
  $('diffOnly').disabled = !b;
  $('datRecords').replaceChildren(
    ...records.map(
      ({ type, other, changes, count, raw }, i) =>
        new Option(
          i +
            1 +
            ' · ' +
            (type || '—') +
            (b && type !== other ? ' → ' + (other || '—') : '') +
            ' · ' +
            count + (raw ? ' · '+raw+' raw' : '') +
            (b ? ' (' + changes + ' differences)' : ''),
          i,
        ),
    ),
  );
  await loadRecord();
  say(
    lab,
    b
      ? a.sha === b.sha
        ? 'Byte-identical files.'
        : 'Files differ · ' +
          records.reduce((n, r) => n + r.changes, 0) +
          ' property differences. Check record types and signatures too.'
      : 'Byte-preserving read/write verified · ' + records.length + ' records.',
  );
}
$('datLab').onclick = () => lab.showModal();
$('datA').onclick = () => run(lab, () => openFile('a'));
$('datB').onclick = () => run(lab, () => openFile('b'));
$('datFind').oninput = $('diffOnly').onchange = $('datRaw').onchange = render;
$('datRecords').onchange = () => run(lab, loadRecord);
$('datPrev').onclick = () => run(lab, () => details(-64));
$('datNext').onclick = () => run(lab, () => details(64));
for (const [id, mode] of [
  ['datCopy', 'copy'],
  ['datJson', 'report'],
])
  $(id).onclick = () =>
    run(lab, async () => {
      const name = await inspect(mode);
      if (name) say(lab, 'Saved ' + name);
    });
