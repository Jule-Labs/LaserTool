// The recorder receives controller events but retains only a small, typed set
// of counters. No port, paths, coordinates, artwork or raw log strings.
const fields=['movingRefills','midStrokeIdle','bursts','moves','peakBytes','verifiedStops','controllerMs'];
const counter=v=>Number.isSafeInteger(v)&&v>=0;
const states=['verified-return','interrupted','unconfirmed'];
export function sanitizeRun(raw) {
  if(!raw||!states.includes(raw.outcome)||!['groups','contour'].includes(raw.delivery)||
     !['CV50 20231129-1110','CV50 V3.0.5','unidentified'].includes(raw.firmware)||
     !/^[0-9a-f]{64}$/.test(raw.planId)||typeof raw.planId!=='string'||
     ![raw.elapsedMs,raw.pauses,raw.idleSamples].every(counter))
    throw Error('Invalid run summary.');
  const {planId,delivery,firmware,outcome,elapsedMs,pauses,idleSamples}=raw;
  const report={planId,delivery,firmware,outcome,elapsedMs,pauses,idleSamples};
  if(raw.flow){
    if(!fields.every(key=>counter(raw.flow[key])))throw Error('Invalid flow counters.');
    report.flow=Object.fromEntries(fields.map(key=>[key,raw.flow[key]]));
  }
  return report;
}

export function recorder(clock=()=>performance.now()){
  let current,start,last;
  function end(outcome){
    if(!current)return;
    last={...current,outcome,elapsedMs:Math.round(clock()-start)};
    current=null;
  }
  return {
    start(planId,delivery,profile){
      const firmware=['CV50 20231129-1110','CV50 V3.0.5'].find(v=>profile.startsWith(v))||'unidentified';
      start=clock();
      current={planId,delivery:delivery==='contour'?'contour':'groups',firmware,pauses:0,idleSamples:0};
    },
    observe(line){
      if(!current)return;
      if(line.startsWith('PAUSED '))current.pauses++;
      if(/^RX <Idle[|>]/.test(line))current.idleSamples++;
      if(line.startsWith('FLOW ')){
        const values=line.split(' ').slice(1).map(Number);
        if(values.length===fields.length&&values.every(counter))
          current.flow=Object.fromEntries(fields.map((key,i)=>[key,values[i]]));
      }
      if(line==='NOTE Engraving complete. Idle, M5, S0 and return position verified.')end('verified-return');
      else if(line.startsWith('CLOSED '))end('interrupted');
      else if(line.startsWith('READY '))end('unconfirmed');
    },
    interrupt(){end('interrupted');},
    last(){return current?null:last;}
  };
}
