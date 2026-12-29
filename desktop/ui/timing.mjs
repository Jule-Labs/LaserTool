// A stable event key is scoped to the immutable plan ID. Timing excludes
// initial positioning, acceleration, device buffering and machine latency.
export function timeline(paths) {
  const segments=[];
  let total=0,last=null,transfer=0,waits=0,sweepSeconds=0,waitSeconds=0;
  for(const [index,p] of paths.entries()){
    const common={run:p.programRun,cycle:p.layerRun,layer:p.layerId,pass:p.pass,name:p.name};
    function move(a,b,travel,key){
      const distance=Math.hypot(b.x-a.x,b.y-a.y);
      const feed=travel?p.travelFeed||3000:p.operation.speed||3000;
      const duration=60*distance/feed;
      segments.push({...common,id:index+'.'+key,a,b,tab:p.tab,sweep:p.sweep,start:total,end:total+duration,
        color:p.color,travel,powered:!travel&&p.powered,feed});
      if(travel)transfer+=distance;
      if(p.sweep)sweepSeconds+=duration;
      total+=duration;
    }
    const first=p.points[0];
    if(last&&Math.hypot(last.x-first.x,last.y-first.y)>1e-8)move(last,first,true,'link');
    for(let i=1;i<p.points.length;i++)move(p.points[i-1],p.points[i],p.kind==='travel',i);
    last=p.points.at(-1);
    if(p.cooling){
      const duration=p.cooling.seconds;
      segments.push({...common,id:index+'.cool',a:last,b:last,start:total,end:total+duration,
        cooling:p.cooling,travel:true,powered:false,color:'#55cbd5'});
      if(duration>0)waits++;
      waitSeconds+=duration;
      total+=duration;
    }
  }
  return {segments,total,transfer,waits,waitSeconds,sweepSeconds};
}

// Walk exact grid crossings. Continuous motion inside a cell is one visit,
// even when a curve has been flattened into many short segments.
export function revisit(segments,budget=1500000){
  const cells=new Map(),gaps=new Map();
  let shortest=Infinity,previous=null,visits=0;
  for(const s of segments){
    if(!s.powered){previous=null;continue;}
    const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y;
    if(!dx&&!dy)continue;
    const sx=Math.sign(dx),sy=Math.sign(dy);
    let x=sx<0?Math.ceil(s.a.x)-1:Math.floor(s.a.x);
    let y=sy<0?Math.ceil(s.a.y)-1:Math.floor(s.a.y);
    let t=0;
    while(t<1){
      if(--budget<0)throw Error('Timing map exceeds 1.5 million cell crossings. Preview fewer layers or runs.');
      const tx=sx?(x+(sx>0?1:0)-s.a.x)/dx:Infinity;
      const ty=sy?(y+(sy>0?1:0)-s.a.y)/dy:Infinity;
      const end=Math.min(tx,ty,1);
      const key=x+','+y;
      if(end>t){
        const prior=cells.get(key);
        if(previous!==key&&prior!==undefined){
          const gap=Math.max(0,s.start+t*(s.end-s.start)-prior);
          shortest=Math.min(shortest,gap);
          gaps.set(s.id,Math.min(gap,gaps.get(s.id)??Infinity));
          visits++;
        }
        cells.set(key,s.start+end*(s.end-s.start));
        previous=key;
      }
      if(tx===end)x+=sx;
      if(ty===end)y+=sy;
      t=end;
    }
  }
  return {gaps,shortest,visits};
}

export function timingView(draw) {
  const $=id=>document.getElementById(id);
  const toggle=$('showRevisit'),pin=$('pinTiming');
  let current,baseline,gaps;
  const seconds=v=>v.toFixed(3)+' s';
  function describe(row){
    return row.id.slice(0,8)+' · '+seconds(row.total)+' total · '+row.transfer.toFixed(1)+' mm travel · '+
      row.waits+' waits ('+seconds(row.waitSeconds)+') · '+seconds(row.sweepSeconds)+' sweeps · '+
      (row.shortest===undefined?'map off':row.visits?'shortest revisit '+seconds(row.shortest):'no revisits');
  }
  function refresh(){
    $('timingSummary').textContent=describe(current);
    $('timingBaseline').textContent=baseline?'Pinned · '+describe(baseline):'';
    $('clearTiming').hidden=!baseline;
    $('timingLegend').hidden=!toggle.checked;
    draw();
  }
  toggle.onchange=()=>{
    if(toggle.checked&&!gaps){
      try{
        const result=revisit(current.segments);
        current.shortest=result.shortest;current.visits=result.visits;gaps=result.gaps;
      }catch(error){toggle.checked=false;$('timingSummary').textContent=error.message;return;}
    }
    refresh();
  };
  pin.onclick=()=>{const {segments,...stats}=current;baseline=stats;refresh();};
  $('clearTiming').onclick=()=>{baseline=null;refresh();};
  return {
    reset(){gaps=current=null;toggle.checked=false;},
    load(row,id,allowed){
      current={...row,id};toggle.disabled=pin.disabled=!allowed;refresh();
    },
    color(s){
      if(!toggle.checked||!s.powered)return s.color;
      const gap=gaps?.get(s.id);
      return gap===undefined?'#92acb7':gap<1?'#ff756b':gap<5?'#ffca65':'#67dfbd';
    }
  };
}
