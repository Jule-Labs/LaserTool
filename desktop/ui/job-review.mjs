import { engravingReview } from './engrave.mjs';

// The same static geometry checks used by the disconnected USB review.
// An actual connection also needs a fresh machine inspection and start XY.
function trialReason(plan) {
  try {
    engravingReview(plan,[0,0],'contour');
    return '';
  } catch (error) {
    return error.message;
  }
}

export function capabilityReport(plan, layout, profile) {
  const paths = new Map();
  for (const p of plan.paths) {
    if (!paths.has(p.layerId)) paths.set(p.layerId,[]);
    paths.get(p.layerId).push(p);
  }
  const layers = layout.layers.map(layer => {
    const work = paths.get(layer.id) || [];
    let reason = '';
    if (!layer.include) reason = 'Output off';
    else if (!layer.visible) reason = 'Hidden but included. Show or exclude before USB review.';
    else if (!work.some(p=>p.kind!=='travel')) reason = 'No planned work';
    else if (work.some(p=>p.programRun||p.layerRun||p.cooling)) reason = 'Repeated work or cooling requires file export.';
    else reason = trialReason({...plan, rehearsalAllowed:true, placement:{mode:'bed'},paths:work});
    return {id:layer.id,name:layer.name,kind:layer.operation.kind,reason,
      planned:work.some(p=>p.kind!=='travel'),included:layer.include};
  });
  const blocked = layout.layers.some(l=>l.include && !l.visible);
  const usb = layout.image?.enabled?'Mixed jobs require GRBL file export.':profile?.kind!=='grbl' ? 'Select a GRBL profile for the Falcon USB trial.' :
    blocked ? 'Show or exclude hidden layers.' : trialReason(plan);
  return {usb,layers};
}

export function renderCapabilities(plan, layout, profile, navigate) {
  const root=document.getElementById('capabilityReport');
  const {usb,layers}=capabilityReport(plan,layout,profile);
  root.hidden=false;
  const summary=document.createElement('summary');
  summary.textContent='Output checks · '+(usb?'USB unavailable':'USB review possible');
  root.replaceChildren(summary);
  const add=text=>{
    const p=document.createElement('p');
    p.textContent=text;
    root.append(p);
    return p;
  };
  const placement=plan.placement;
  add((profile?.name||'Workshop')+' · '+(profile?.kind||'').toUpperCase()+' · '+
    (profile ? profile.field.width+' × '+profile.field.height+' mm · ' : '')+
    (placement.mode==='relative'?'Relative · '+placement.anchor+' at '+placement.x+', '+placement.y+' mm':'Absolute bed coordinates'));
  add(plan.rehearsalAllowed?'Preview and GRBL file preflight passed.':'Static preview only. Resolve planning errors before GRBL export.');
  if(profile?.kind==='dat')add('DAT uses a separate offline review. Controller acceptance is unverified.');
  add('Falcon USB · '+(usb||'Offline checks passed from 0,0. Inspect the machine and review again at the actual position.'));
  const firmware=add('');
  const update=()=>firmware.textContent='Firmware · '+(document.getElementById('usbProfile').textContent.trim()||'Not inspected');
  root.ontoggle=update;
  update();
  for (const layer of layers) {
    const row=document.createElement('button');
    row.type='button';
    row.className='review-layer';
    row.textContent=layer.name+' · '+layer.kind+' · '+(layer.planned?'Planned':'No moves')+
      ' · '+(layer.reason||'Single layer passes USB geometry checks');
    row.onclick=()=>navigate({target:{layerId:layer.id},message:row.textContent},plan.resolvedOffset,'layers');
    root.append(row);
  }
}
