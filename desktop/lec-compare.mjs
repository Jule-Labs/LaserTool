import {decodeDAT} from './miyachi.mjs';

const fields={
  markSpeed:'MarkSpeed',jumpSpeed:'JumpSpeed',laserPower:'LaserPower',frequency:'T1Frequency',
  pulseWidth:'T2PulseWidth',jumpDelay:'JumpDelay',markDelay:'MarkDelay',polyDelay:'PolyDelay',
  laserOnDelay:'LaserOn',laserOffDelay:'LaserOff',variJumpLength:'VariJumpLength',
  variJumpDelay:'VariJumpDelay',wobbleAmplitude:'WobbleAmplitude',wobbleFrequency:'WobbleFrequency'
};

// Single-object evidence avoids guessing correspondence across automation objects.
// Compare raw numbers only. No driver mapping, transform or physical scale is inferred.
export function compareReference(report,bytes){
  if(report?.format!=='LaserTool LEC inspection'||report.schema!==1||
     report.objectCount!==1||report.objects?.length!==1||report.objects[0]?.index!==0)
    throw Error('Choose a single-object LaserTool controller inspection JSON.');
  const obj=report.objects[0];
  if(!Array.isArray(obj.profiles)||obj.profiles.length>8)throw Error('Invalid profile list.');
  const {objects,bounds}=decodeDAT(bytes,{scale:1});
  if(objects.length!==1)throw Error('Choose a single-object DAT with readable outline vectors.');
  const {values}=objects[0];
  const lines=['Raw comparison · controller → DAT','Outline present · '+bounds.count+' decoded points'];
  if(report.complete!==true)lines.push('Partial controller inspection.');
  const show=(label,a,b)=>{
    const left=Number.isFinite(a),right=Number.isFinite(b);
    lines.push(label+'  '+(left?a:'?')+' → '+(right?b:'?')+(left&&right&&a!==b?'  ≠':''));
  };
  show('Width',obj.size?.[0],bounds.width);
  show('Height',obj.size?.[1],bounds.height);
  show('Centre X',obj.center?.[0],(bounds.left+bounds.right)/2);
  show('Centre Y',obj.center?.[1],(bounds.top+bounds.bottom)/2);
  show('Mark mode',obj.strategy?.mode,values['Object.MarkPassMode']);
  if(obj.strategy?.mode===1||values['Object.MarkPassMode']===1)
    show('Repeats',obj.strategy?.mode===1?obj.strategy.passes:null,values['Object.MarkPassMode']===1?values['Object.NumPasses']:null);
  for(const p of obj.profiles){
    if(p?.list===1){lines.push('Fill profile excluded from outline comparison.');continue}
    if(!Number.isInteger(p?.slot)||p.slot<0||p.slot>7)throw Error('Invalid outline slot.');
    lines.push('— Outline slot '+p.slot+' —');
    for(const [key,name] of Object.entries(fields))
      show(name,p.values?.[key],values['Profiles.'+name+'.'+p.slot]);
  }
  if(!obj.profiles.length)lines.push('No controller profiles available.');
  lines.push('? means unavailable. Units and transforms may differ. This cannot verify job identity, calibration or emitted power.');
  return lines;
}
