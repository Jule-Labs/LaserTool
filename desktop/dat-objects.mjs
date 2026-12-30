// Read-only evidence from WinLase Practice. No conversion into marking paths.
function scalar(properties,key){
  const found=properties.filter(p=>!p.group && !p.slot && p.key===key);
  if(found.length===1 && found[0].bytes.length===4)return found[0].bytes.readInt32LE();
}

function drill(properties){
  const columns=scalar(properties,'NumColumns'),rows=scalar(properties,'NumRows');
  const count=scalar(properties,'NumPoints'),pulses=scalar(properties,'DotPulseCount');
  const lists=properties.filter(p=>!p.group && p.key==='NativeOutlineList');
  if(![columns,rows,count,pulses].every(v=>v>0) || count>columns*rows || count>74999 || lists.length!==1)return;
  const b=lists[0].bytes;
  if(b.length!==12*(2+4*count))return;
  const read=(i,k=0)=>b.readFloatLE(i*12+k*4);
  // Two extra copies of the initial position precede the point sequence.
  if(![0,1].every(i=>read(i)===22 && read(i,1)===read(2,1) && read(i,2)===read(2,2)))return;
  const sites=[];
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  let minDelay=Infinity,maxDelay=0;
  for(let i=2;i<2+4*count;i+=4){
    const x=read(i,1),y=read(i,2),delay=read(i+2,1);
    if(read(i)!==22 || read(i+1)!==20 || read(i+2)!==2 || read(i+3)!==21 ||
      !Number.isFinite(x+y+delay) || delay<0 || read(i+2,2)!==0 ||
      ![i+1,i+3].every(j=>read(j,1)===0 && read(j,2)===0))return;
    if(sites.length<64)sites.push({x,y,delay});
    minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    minDelay=Math.min(minDelay,delay);maxDelay=Math.max(maxDelay,delay);
  }
  return {kind:'points',columns,rows,count,pulses,sites,rawBounds:[minX,minY,maxX,maxY],
    rawDelayRange:[minDelay,maxDelay]};
}
export function objectEvidence(record){
  if(!record)return;
  const kind=record.type.split('.').at(-1);
  if(kind==='LECDrill')return drill(record.properties)??{kind:'unknown-points'};
  if(kind==='LECBarcode'){
    const code=scalar(record.properties,'CodeType');
    const preferences=scalar(record.properties,'Preferences');
    // Practice reuses 16 even for several linear symbols. Only report an
    // observed match for the two distinctive preference words.
    const symbology=({8:'Code 39',10:'Code 93',11:'Code 128',12:'Interleaved 2 of 5',17:'QR Code'})[code];
    const sampleMatch=code===16?({66577:'Data Matrix',12289:'PDF417'})[preferences]:undefined;
    return {kind:'barcode',code,preferences,symbology,sampleMatch};
  }
}
