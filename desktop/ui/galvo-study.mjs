// Nominal constant-speed study. No implicit interpretation of raw controller fields.
export function study(lines, {mark,jump,frequency,spot,join,end,settle,connected}) {
  if (![mark,jump,frequency,spot].every(v=>Number.isFinite(v)&&v>0&&v<=1e6) ||
      ![join,end,settle].every(v=>Number.isFinite(v)&&v>=0&&v<=1e7))
    throw Error('Use positive speeds, frequency and spot diameter, and nonnegative delays.');
  const spans=[], times={mark:0,jump:0,join:0,end:0,settle:0};
  let total=0,prev;
  function add(a,b,phase,duration,skip){
    if (!duration) return;
    times[phase]+=duration;
    total+=duration;
    spans.push({a,b,phase,duration,skip,until:total});
  }
  for(const line of lines){
    for(let i=0;i<line.length;i++){
      const point=line[i],skip=i===0;
      if(prev){
        const distance=Math.hypot(point[0]-prev[0],point[1]-prev[1]);
        add(prev,point,skip?'jump':'mark',distance/(skip?jump:mark),skip);
        const phase=skip?'settle':connected&&i<line.length-1?'join':'end';
        add(point,point,phase,({join,end,settle})[phase]/1e6,skip);
      }
      prev=point;
    }
  }
  if(!(total>0&&Number.isFinite(total)))throw Error('Check the study values and geometry.');
  function sample(f){
    const t=Math.max(0,Math.min(f,1))*total;
    let lo=0,hi=spans.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(spans[mid].until<t)lo=mid+1;else hi=mid;
    }
    const {a,b,until,duration,skip,phase}=spans[lo], k=Math.max(0,1-(until-t)/duration);
    return {x:a[0]+k*(b[0]-a[0]),y:a[1]+k*(b[1]-a[1]),skip,phase};
  }
  const pitch=mark/frequency; // mm/s divided by kHz gives micrometres
  return {sample,lines,times,total,pitch,overlap:Math.max(0,1-pitch/spot)};
}
