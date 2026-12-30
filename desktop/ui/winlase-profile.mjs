// Display names only. Keys and wire types remain in miyachi-fields.
export const passModes=['Mark once','Mark multiple times','2 pass Cut & Clean','3 pass Cut & Clean','4 pass Cut & Clean'];
export const fillKeys=['MarkFillStyle','MarkFillFirst','MarkFillSpacing','MarkFillSlope1','MarkFillSlope2','FillLineGrowth','FillGapTolerance','MarkFillPath','MarkFillNumPasses','SpacingGrowth'];
export const choices={
  MarkPassMode:passModes,
  MarkFillStyle:['Parallel lines','Crosshatch','Bidirectional'],
  MarkFillPath:['Single direction','Bidirectional','Meander','Unjoined meander','Single island','Island contour','Array'],
};
export const profileLabels={
  LaserPower:'Laser power (%)',MarkSpeed:'Mark speed (bits/ms)',
  T1Frequency:'Frequency (kHz)',T2PulseWidth:'Pulse width (µs)',
  LaserOn:'Laser on delay (µs)',LaserOff:'Laser off delay (µs)',
  JumpSpeed:'Jump speed (bits/ms)',JumpDelay:'Jump delay (µs)',
  MarkDelay:'Mark delay (µs)',PolyDelay:'Poly delay (µs)',
  VariJumpLength:'Variable jump length (bits)',VariJumpDelay:'Variable jump delay (µs)',
  ThreeDAxisPosition:'Focus Z offset (bits)',WobbleFrequency:'Wobble frequency (Hz)',
  WobbleAmplitude:'Wobble width (bits)',PowerReset:'Zero power after mark',
  MarkPassMode:'Mode',NumPasses:'Passes',
  MarkFillStyle:'Style',MarkFillFirst:'Mark order',MarkFillSpacing:'Fill spacing (bits)',
  MarkFillSlope1:'Slope (°)',MarkFillSlope2:'Second slope (°)',
  FillLineGrowth:'Shorten each line by (bits)',FillGapTolerance:'Gap tolerance (bits)',
  MarkFillPath:'Fill path',MarkFillNumPasses:'Fill passes',SpacingGrowth:'Spacing growth (bits)'
};
export function slotLabel(mode,i){
  if(mode>=2&&mode<=4&&i<mode)return 'Pass '+(i+1)+' · slot '+i;
  if(i===0&&(mode===0||mode===1))return 'All passes · 0';
  return 'Pen '+i;
}
export function displayRange(bounds,scale,divisor=100){
  const n=v=>String(Number((v*scale/divisor).toFixed(4)));
  return 'X '+n(bounds.left)+' … '+n(bounds.right)+' · Y '+n(bounds.bottom)+' … '+n(bounds.top);
}
export function lensHint(key,value,k){
  if(!(k>0)||!Number.isFinite(k)||!Number.isFinite(value))return '';
  if(['MarkSpeed','JumpSpeed'].includes(key))return (1000*value/k).toFixed(3)+' mm/s';
  if(['MarkFillSpacing','FillGapTolerance','VariJumpLength','FillLineGrowth','WobbleAmplitude'].includes(key))
    return (value/k).toFixed(4)+' mm';
  return '';
}

// Copy only the geometry supported by an existing workshop fill operation.
export function parallelHatch(layer,scale){
  const values=layer.miyachi??{},op=layer.operation;
  if(!['fill','fill-line'].includes(op?.kind))throw Error('Choose Fill or Fill + line in layer operations first.');
  if(values['Object.MarkFillStyle']!==0)throw Error('Choose Parallel lines to transfer spacing and slope.');
  if(!(scale>0&&Number.isFinite(scale)))throw Error('Choose a DAT scale first.');
  const interval=values['Object.MarkFillSpacing']/scale;
  const scanAngle=values['Object.MarkFillSlope1']??op.scanAngle;
  if(!(interval>=.01&&interval<=10&&Number.isFinite(scanAngle)&&Math.abs(scanAngle)<=180))
    throw Error('Workshop fill requires 0.01–10 mm spacing and a slope between −180° and 180°.');
  const first=values['Object.MarkFillFirst'];
  return {...op,interval,scanAngle,order:op.kind==='fill-line'&&first!==undefined?
    (first?'fill-first':'outline-first'):op.order};
}

// Advisory only. Keep partial studies and unknown driver values editable.
export function profileNotes(values={},slot=0){
  const read=key=>values['Profiles.'+key+'.'+slot]??0;
  const width=read('WobbleAmplitude'),hz=read('WobbleFrequency');
  const length=read('VariJumpLength'),delay=read('VariJumpDelay');
  const notes=[];
  if(width<0||hz<0)notes.push('Check negative wobble settings.');
  else if(width>0&&!hz)notes.push('Width alone sets the wobble flag without a waveform. Enter a frequency or clear the width.');
  else if(hz>0&&!width)notes.push('Frequency alone has no effect. Set a wobble width to use it.');
  else if(width>0)notes.push('Wobble '+width+' bits at '+hz+' Hz.');
  if(length<0||delay<0)notes.push('Check negative jump settings.');
  else if(length>0)notes.push('After entry, jumps over '+length+' bits use '+delay+' µs. Shorter or equal jumps use the standard delay.');
  else if(delay>0)notes.push('A zero jump threshold disables variable delay.');
  return notes.join(' ');
}
