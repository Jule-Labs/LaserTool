import {studyImage} from './study-image.mjs'
import { cutOptions } from './kerf.mjs';
import {settings} from './miyachi-fields.mjs';
import {validateExperiment} from './experiment-data.mjs';
import { validateStock } from './stock.mjs';
// Versioned offline project model shared by the renderer and Electron main.
// No manufacturing or transport authority lives here.
function repeats(value,layer=false){
 if(value===undefined)return {}
 const sweep=value?.sweep??0
 if(sweep!==0&&(!layer||!Number.isFinite(sweep)||sweep<1||sweep>100000||!value.air))throw Error('Use 1–100000 mm/min for an air sweep.')
 if(!value||!Number.isInteger(value.count)||value.count<1||value.count>100||!Number.isFinite(value.seconds)||value.seconds<0||value.seconds>3600||Math.abs(value.seconds*1000-Math.round(value.seconds*1000))>1e-7||typeof value.air!=='boolean'||value.air&&!value.seconds&&!sweep)throw Error('Use 1–100 runs and 0–3600 seconds between runs. Cooling air needs a positive delay.')
 return value.count===1?{}:{repeat:{...(sweep?{sweep}:{}),count:value.count,seconds:value.seconds,air:value.air}}
}
export const PALETTE = ['#8ed6b0','#6cb9f0','#efb16c','#d29beb','#ec8e95','#c5d879','#78d9d2','#b8b9f4'];
const coordinate = n => Number.isFinite(n) && Math.abs(n) <= 1e7;
const identifier = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
const nameValid = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 80;
export const freshId = () => crypto.randomUUID();
export const emptyOperation = () => ({ kind: 'unassigned', speed: null, power: null, passes: 1, kerf: 0, fillRule: 'source', interval: 0.1, scanAngle: 0, overscan: 0, airAssist:false, order:'fill-first', outlineSpeed:null, outlinePower:null, outlinePasses:1 });
export function newLayer(name, index = 0, id = freshId()) {
  return { id, name, color: PALETTE[index % PALETTE.length], visible: true, locked: false, include: true, operation: emptyOperation() };
}
export function validateProject(project, doc) {
  if (!project || ![3,4,5,6].includes(project.version) || !Array.isArray(project.layers) || project.layers.length < 1 || project.layers.length > 64 || !Array.isArray(project.groups) || project.groups.length > 2000) throw new Error('Invalid project layers or groups');
  const layerIds = new Set(), groupIds = new Set(); let items = 0, points = 0;
  const layers = project.layers.map(layer => {
    if (!layer || !identifier(layer.id) || layerIds.has(layer.id) || !nameValid(layer.name) || !/^#[0-9a-f]{6}$/i.test(layer.color) || ['visible','locked','include'].some(k => typeof layer[k] !== 'boolean')) throw new Error('Invalid or duplicate layer');
    layerIds.add(layer.id); const op = project.version===3 ? {...emptyOperation(),...layer.operation} : layer.operation;
    if (!op || !['unassigned','cut','score','fill','fill-line'].includes(op.kind) || !(op.speed === null || (Number.isFinite(op.speed) && op.speed > 0 && op.speed <= 100000)) || !(op.power === null || (Number.isFinite(op.power) && op.power >= 0 && op.power <= 100)) || !Number.isInteger(op.passes) || op.passes < 1 || op.passes > 100) throw new Error('Invalid line operation: use speed > 0 mm/min, power 0–100%, and 1–100 passes');
    if (!Number.isFinite(op.kerf) || Math.abs(op.kerf)>5 || !['source','evenodd','nonzero'].includes(op.fillRule) || !Number.isFinite(op.interval) || op.interval<0.01 || op.interval>10 || !Number.isFinite(op.scanAngle) || op.scanAngle< -180 || op.scanAngle>180 || !Number.isFinite(op.overscan) || op.overscan<0 || op.overscan>100) throw new Error('Invalid kerf or fill parameters');
    if(typeof op.airAssist!=='boolean'||!['fill-first','outline-first'].includes(op.order)||![op.outlineSpeed,op.outlinePower].every(n=>n===null||Number.isFinite(n))||op.outlineSpeed!==null&&(op.outlineSpeed<=0||op.outlineSpeed>100000)||op.outlinePower!==null&&(op.outlinePower<0||op.outlinePower>100)||!Number.isInteger(op.outlinePasses)||op.outlinePasses<1||op.outlinePasses>100)throw new Error('Invalid air assist or outline stage settings');
    return { ...repeats(layer.repeat,true), ...settings(layer.miyachi,false), id: layer.id, name: layer.name.trim(), color: layer.color, visible: layer.visible, locked: layer.locked, include: layer.include, operation: { kind: op.kind, speed: op.speed, power: op.power, passes: op.passes, kerf:op.kerf, ...cutOptions(op), fillRule:op.fillRule, interval:op.interval, scanAngle:op.scanAngle, overscan:op.overscan, airAssist:op.airAssist, order:op.order, outlineSpeed:op.outlineSpeed, outlinePower:op.outlinePower, outlinePasses:op.outlinePasses } };
  });
  const groups = project.groups.map(g => {
    if (!g || !identifier(g.id) || groupIds.has(g.id) || !nameValid(g.name) || !layerIds.has(g.layerId) || !coordinate(g.dx) || !coordinate(g.dy) || !Number.isFinite(g.repairTolerance) || g.repairTolerance<0 || g.repairTolerance>1 || !Array.isArray(g.items) || !g.items.length || g.items.length > 10000) throw new Error('Invalid group or placement');
    groupIds.add(g.id);
    const entries = g.items.map(item => {
      if (!item || !Number.isInteger(item.index) || (item.draw ? item.index!==-1 : item.index < 0 || item.index >= doc.paths.length) || !coordinate(item.dx) || !coordinate(item.dy) || !Array.isArray(item.matrix) || item.matrix.length!==4 || !item.matrix.every(n=>Number.isFinite(n)&&Math.abs(n)<=10000) || Math.abs(item.matrix[0]*item.matrix[3]-item.matrix[1]*item.matrix[2])<1e-12) throw new Error('Invalid source outline or transform');
      let draw;
      if(item.draw){
        const {points:ps,closed}=item.draw;
        if(!Array.isArray(ps)||typeof closed!=='boolean'||ps.length<(closed?4:2)||ps.length>250000||ps.some(p=>!coordinate(p.x)||!coordinate(p.y))||closed&&(ps[0].x!==ps.at(-1).x||ps[0].y!==ps.at(-1).y))throw Error('Invalid drawn path');
        draw={points:ps.map(({x,y})=>({x,y})),closed};
      }
      items++; points += (draw||doc.paths[item.index]).points.length;
      if (items > 10000 || points > 250000) throw new Error('Study limit: 10,000 outline instances / 250,000 display points');
      return { ...(draw?{draw}:{}), index: item.index, dx: item.dx, dy: item.dy, matrix: [...item.matrix] };
    });
    if(g.children){
     let total=0
     if(!Array.isArray(g.children)||g.children.some(c=>!Number.isInteger(c.count)||c.count<1||!nameValid(c.name)|| (total+=c.count)>entries.length)||total!==entries.length)throw Error('Invalid group members')
    }
    if(g.shape&&(!g.items.every(i=>i.draw)||typeof g.shape.kind!=='string'||JSON.stringify(g.shape).length>3000000))throw Error('Invalid shape data');
    return { ...(g.hidden?{hidden:true}:{}),...(g.locked?{locked:true}:{}),...(g.children?{children:structuredClone(g.children)}:{}), ...(g.shape?{shape:structuredClone(g.shape)}:{}),...(g.construction?{construction:true}:{}), id: g.id, name: g.name.trim(), layerId: g.layerId, items: entries, dx: g.dx, dy: g.dy, repairTolerance:g.repairTolerance };
  });
  const placement=project.placement||{mode:'bed',anchor:'center',x:200,y:207.5};
  if(!['bed','relative'].includes(placement.mode)||!['bottom-left','bottom','bottom-right','left','center','right','top-left','top','top-right'].includes(placement.anchor)||!coordinate(placement.x)||!coordinate(placement.y))throw new Error('Invalid placement intent');
  const stock=project.stock||{enabled:false,x:0,y:0,width:400,height:400};
  if(project.version<5&&stock.outline!==undefined)throw new Error('Stock outlines require study version 5.');
  if(typeof stock.enabled!=='boolean'||![stock.x,stock.y].every(coordinate)||!Number.isFinite(stock.width)||stock.width<=0||stock.width>400||!Number.isFinite(stock.height)||stock.height<=0||stock.height>415)throw new Error('Stock must fit within 400 × 415 mm travel');
  if(project.experiment!==undefined&&project.version<6)throw new Error('Material-test observations require study version 6.');
  const experiment=project.experiment===undefined?undefined:validateExperiment(project.experiment,op=>validateProject({version:5,layers:[{...newLayer('Result',0,'result'),operation:op}],groups:[]},{paths:[]}).layers[0].operation);
  // Validate saved operations independently. Removed layers may still exist in a
  // historical recipe. Only the exact ordered IDs can be restored by the UI.
  const variants=[]
  if(project.variants!==undefined){
    if(!Array.isArray(project.variants)||project.variants.length>16)throw Error('Invalid process variants.')
    const names=new Set()
    for(const entry of project.variants){
      if(!nameValid(entry?.name)||entry.name.length>64||names.has(entry.name.trim().toLowerCase())||!Array.isArray(entry.layers)||entry.layers.length>64)throw Error('Invalid variant name or layers.')
      names.add(entry.name.trim().toLowerCase())
      const input=entry.layers.map(l=>({...newLayer(l.name,0,l.id),operation:l.operation,repeat:l.repeat}))
      const checked=validateProject({version:5,layers:input,groups:[],repeat:entry.repeat},{paths:[]})
      variants.push({name:entry.name.trim(),...repeats(checked.repeat),layers:checked.layers.map(l=>({id:l.id,name:l.name,operation:l.operation,...repeats(l.repeat,true)}))})
    }
  }
  return { ...studyImage(project.image), ...(variants.length?{variants}:{}), ...repeats(project.repeat), ...settings(project.miyachi,true), version: experiment?6:5, ...(experiment?{experiment}:{}), layers, groups, placement:{...placement},stock:validateStock(stock) };
}
export function upgradeV1(layout, doc) {
  // Caller first validates v1's complete, unique source-index coverage.
  const names = [...new Set(doc.paths.map(p => p.layer || '0'))];
  const layers = names.map((name,i) => newLayer(name.slice(0,80), i, `layer-${i}`));
  const groups = [];
  for (const [i,g] of layout.groups.entries()) {
    const byLayer = new Map();
    for (const item of g.items) {
      const layerId = layers[names.indexOf(doc.paths[item.index].layer || '0')].id;
      if (!byLayer.has(layerId)) byLayer.set(layerId, []);
      byLayer.get(layerId).push({ ...item, matrix:[1,0,0,1] });
    }
    for (const [layerId,items] of byLayer) groups.push({ id:`group-${groups.length}`, name:`Part ${i+1}${byLayer.size>1 ? ` · ${layers.find(l=>l.id===layerId).name}` : ''}`.slice(0,80), layerId, items, dx:g.dx, dy:g.dy, repairTolerance:0 });
  }
  return validateProject({ version:3,layers,groups },doc);
}
export function normalizeAngle(angle) { return ((angle + 180) % 360 + 360) % 360 - 180; }
export function trig(angle) {
  const a = angle * Math.PI / 180;
  const clean = x => Math.abs(x) < 1e-14 ? 0 : Math.abs(x-1) < 1e-14 ? 1 : Math.abs(x+1) < 1e-14 ? -1 : x;
  return { c:clean(Math.cos(a)), s:clean(Math.sin(a)) };
}
export function worldPoint(p, g, item) {
  const {c,s}=trig(item.angle||0),m=item.matrix||[c,s,-s,c];
  return {x:m[0]*p.x+m[2]*p.y+g.dx+item.dx,y:m[1]*p.x+m[3]*p.y+g.dy+item.dy};
}
export function rotateGroups(groups, degrees, center) {
  if (!Number.isFinite(degrees) || Math.abs(degrees) > 36000) throw new Error('Enter a finite rotation within ±36,000 degrees');
  const {c,s} = trig(degrees);
  for (const g of groups) for (const item of g.items) {
    const x=g.dx+item.dx-center.x,y=g.dy+item.dy-center.y;
    item.dx=c*x-s*y+center.x-g.dx; item.dy=s*x+c*y+center.y-g.dy;
    const old=trig(item.angle||0),m=item.matrix||[old.c,old.s,-old.s,old.c];
    item.matrix=[c*m[0]-s*m[1],s*m[0]+c*m[1],c*m[2]-s*m[3],s*m[2]+c*m[3]];delete item.angle;
  }
}

export function upgradeV2(project,doc){
  if(project?.version!==2)throw new Error('Invalid legacy project');
  const p=structuredClone(project);p.version=3;
  for(const l of p.layers||[])l.operation={...emptyOperation(),...l.operation};
  for(const g of p.groups||[]){g.repairTolerance=0;for(const i of g.items||[]){if(!Number.isFinite(i.angle)||i.angle< -180||i.angle>=180)throw new Error('Invalid legacy angle');const {c,s}=trig(i.angle);i.matrix=[c,s,-s,c];delete i.angle;}}
  return validateProject(p,doc);
}
export function scaleGroups(groups,sx,sy,center){
  if(![sx,sy].every(n=>Number.isFinite(n)&&Math.abs(n)>=0.0001&&Math.abs(n)<=10000))throw new Error('Invalid scale');
  for(const g of groups)for(const i of g.items){const m=i.matrix;i.dx=center.x+(g.dx+i.dx-center.x)*sx-g.dx;i.dy=center.y+(g.dy+i.dy-center.y)*sy-g.dy;i.matrix=[m[0]*sx,m[1]*sy,m[2]*sx,m[3]*sy];}
}
export function validatePreset(preset){
  if(!preset||!identifier(preset.id)||!nameValid(preset.name)||!nameValid(preset.material)||preset.machineId!=='falcon2-40w-study'||!(preset.thickness===null||Number.isFinite(preset.thickness)&&preset.thickness>0&&preset.thickness<=100)||typeof preset.notes!=='string'||preset.notes.length>2000||typeof preset.tested!=='boolean'||!(preset.testedOn===null||typeof preset.testedOn==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(preset.testedOn))||preset.tested&&!preset.testedOn)throw new Error('Invalid material preset');
  if(preset.measuredThickness!=null&&(!Number.isFinite(preset.measuredThickness)||preset.measuredThickness<=0||preset.measuredThickness>100))throw new Error('Invalid measured thickness');
  const layer={...newLayer('validation',0,'validation'),operation:preset.operation};
  const operation=validateProject({version:3,layers:[layer],groups:[]},{paths:[]}).layers[0].operation;
  return {id:preset.id,name:preset.name.trim(),material:preset.material.trim(),machineId:preset.machineId,thickness:preset.thickness,measuredThickness:preset.measuredThickness??null,notes:preset.notes,tested:preset.tested,testedOn:preset.testedOn,operation};
}

// New artwork gets workflow defaults; migration deliberately retains prior placement.
export function newProject(doc,initial){
 const p=upgradeV1(initial,doc);p.placement={mode:'relative',anchor:'bottom-left',x:10,y:10};p.stock={enabled:true,x:0,y:0,width:400,height:400};
 for(const layer of p.layers){const paths=p.groups.filter(g=>g.layerId===layer.id).flatMap(g=>g.items.map(i=>doc.paths[i.index]));layer.operation.kind=paths.every(p=>p.compound)?'fill':'cut';}
 return p;
}
