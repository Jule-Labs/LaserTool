// Keep the original signed encoding for automatic nesting and its inverse.
export const sides = {
  auto:'Auto · keep part', reverse:'Reverse · keep waste',
  outside:'Outside · punch', inside:'Inside · die',
};
export const sideOf = op => op.kerfSide || (op.kerf < 0 ? 'reverse' : 'auto');

export function cutOptions(op) {
  const {kerfSide,reverseCut} = op;
  if (kerfSide !== undefined && (!['outside','inside'].includes(kerfSide) || !(op.kerf > 0)))
    throw new Error('Choose a valid side and a positive full kerf width.');
  if (reverseCut !== undefined && typeof reverseCut !== 'boolean')
    throw new Error('Invalid travel direction.');
  if ((reverseCut || kerfSide) && op.kind !== 'cut')
    throw new Error('Kerf side and travel direction require a cut layer.');
  const tabs=op.tabs;
  if (tabs!==undefined && (op.kind!=='cut'||!Number.isInteger(tabs?.count)||tabs.count<1||tabs.count>64||
      !Number.isFinite(tabs.width)||tabs.width<.05||tabs.width>50))
    throw new Error('Use 1–64 tabs and a beam-off length of 0.05–50 mm on a cut layer.');
  const pos=tabs?.positions;
  if(pos!==undefined&&(!Array.isArray(pos)||pos.length!==tabs.count||pos.some((v,i)=>!Number.isFinite(v)||v<=0||v>=100||i>0&&v<=pos[i-1])))
    throw Error('Use increasing gap positions strictly between 0 and 100%.');
  return {...(tabs?{tabs:{count:tabs.count,width:tabs.width,...(pos?{positions:[...pos]}:{})}}:{}),...(kerfSide ? {kerfSide} : {}), ...(reverseCut ? {reverseCut} : {})};
}

export function setCut(op,side,width,reverseTravel) {
  if (op.kind !== 'cut') {width=0;reverseTravel=false;delete op.tabs;}
  if (!Object.hasOwn(sides,side) || !Number.isFinite(width) || width<0 || width>5)
    throw new Error('Enter a full kerf width from 0 to 5 mm.');
  delete op.kerfSide;
  delete op.reverseCut;
  op.kerf = width && side==='reverse' ? -width : width;
  if (width && ['outside','inside'].includes(side)) op.kerfSide=side;
  if (reverseTravel) op.reverseCut=true;
}

export function cutSummary(op) {
  if (op.kind!=='cut') return '';
  return (op.kerf ? ' · '+Math.abs(op.kerf)+' mm kerf · '+sides[sideOf(op)] : '') +
    (op.reverseCut ? ' · Travel reversed' : '')+
    (op.tabs?' · '+op.tabs.count+' tabs × '+op.tabs.width+' mm':'');
}

export function cutHint(side,width) {
  if (!Number.isFinite(width)||width<0||width>5) return 'Enter a full width from 0 to 5 mm.';
  if (!width) return 'Centreline · zero width turns compensation off.';
  const effect={
    auto:'outward on outer edges and inward on holes within this layer',
    reverse:'inward on outer edges and outward on holes within this layer',
    outside:'outside each closed contour to keep the enclosed part',
    inside:'inside each closed contour to keep the opening',
  };
  return 'Beam centre moves '+Number((width/2).toFixed(7))+' mm '+effect[side]+'.';
}
