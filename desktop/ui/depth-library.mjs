// One row per measured exposure count. No interpolated or extrapolated rates.
export function bands(text) {
  const rows=text.trim().split(/\r?\n/);
  if(rows.length<2||rows.length>48)throw Error('Enter 2–48 measured bands, one row per pass count.');
  const result=[{mean:0,low:0,high:0}];
  for(const [i,row] of rows.entries()){
    const values=row.trim().split(/[ \t]+/);
    if(values.length<2||values.length>32||values.some(v=>!/^\d*\.?\d+$/.test(v)||!(+v>0&&+v<=1000000)))
      throw Error('Band '+(i+1)+' needs 2–32 positive readings in µm separated by spaces. Use a decimal point.');
    const low=Math.min(...values),high=Math.max(...values);
    const mean=values.reduce((sum,v)=>sum+Number(v),0)/values.length;
    const previous=result.at(-1);
    if(mean<=previous.mean)throw Error('Mean depth must increase at band '+(i+1)+'. Check the readings.');
    if(low<=previous.high)throw Error('Measurement ranges overlap at band '+(i+1)+'. Repeat the measurement.');
    result.push({low,high,mean});
  }
  return result;
}

export function depthMapper(rows,target) {
  if(!(target>0&&target<=rows.at(-1).mean))throw Error('Target must be above zero and within the measured mean range.');
  let worst=0,spread=0;
  return {
    rows,target,
    map(fraction){
      if(!(fraction>=0&&fraction<=1))throw Error('Invalid normalized depth.');
      const wanted=fraction*target;
      let lo=0,hi=rows.length-1;
      while(lo<hi){
        const mid=Math.floor((lo+hi)/2);
        if(wanted>(rows[mid].mean+rows[mid+1].mean)/2)lo=mid+1;
        else hi=mid;
      }
      const band=rows[lo];
      worst=Math.max(worst,Math.abs(wanted-band.mean));
      spread=Math.max(spread,band.high-band.low);
      return lo;
    },
    summary:()=>({worst,spread}),
  };
}

function checkRecipe(recipe){
  for(const key of ['name','machine','material','optics','focus']){
    if(typeof recipe[key]!=='string'||!recipe[key].trim()||recipe[key].length>64)throw Error('Enter '+key+' for this coupon.');
  }
  const {feed,power,pitch,cross,levels}=recipe;
  if(![feed,power,pitch].every(Number.isFinite)||feed<=0||feed>100000||power<=0||power>100||pitch<.01||pitch>10||typeof cross!=='boolean')
    throw Error('Enter the measured speed, power and spacing in the main relief settings.');
  const rows=bands(recipe.readings);
  if(rows.length!==levels+1)throw Error('Enter exactly '+levels+' rows to match the slice count.');
  return rows;
}

function plot(canvas,rows){
  const c=canvas.getContext('2d'),n=rows.length-1,max=rows[n].high;
  const x=i=>50+410*i/n,y=v=>138-112*v/max;
  c.clearRect(0,0,500,170);
  c.fillStyle='#c7dfd9';c.font='13px sans-serif';
  c.fillText('Depth (µm)',5,15);c.fillText(String(+max.toFixed(2)),3,35);
  c.fillText('0',30,145);c.fillText('Pass count',200,162);c.fillText(String(n),455,162);
  c.strokeStyle='#6b8f82';c.beginPath();c.moveTo(50,22);c.lineTo(50,138);c.lineTo(466,138);c.stroke();
  c.strokeStyle='#91e3bf';c.lineWidth=2;c.beginPath();
  rows.forEach((b,i)=>c.lineTo(x(i),y(b.mean)));c.stroke();
  rows.forEach((b,i)=>{
    c.fillStyle='#ffcb85';c.fillRect(x(i)-1,y(b.high),2,Math.max(1,y(b.low)-y(b.high)));
    c.fillStyle='#91e3bf';c.fillRect(x(i)-2,y(b.mean)-2,4,4);
  });
}

export function installDepthLibrary(dialog,update){
  const $=id=>dialog.querySelector('#'+id);
  const pane=document.createElement('details');
  pane.id='depthLibrary';
  pane.innerHTML=`<summary>Measured depth library · µm</summary>
    <p>Measure calibration steps from an untouched reference. Set the same slice count, spacing, scan direction, speed and power above. Save each setup under a unique name.</p>
    <label>Local coupon <select id="couponList"></select></label>
    <div class="couponFields">
    <label>Coupon name<input id="couponName" maxlength="64"></label>
    <label>Machine<input id="couponMachine" maxlength="64"></label>
    <label>Material and lot<input id="couponMaterial" maxlength="64"></label>
    <label>Optics<input id="couponOptics" maxlength="64"></label>
    <label>Focus reference<input id="couponFocus" maxlength="64"></label>
    <label>Target maximum (µm)<input id="couponTarget" type="number" step="any" min="0"></label>
    </div>
    <label>Repeated readings in µm · one row per band from 1 upward, separated by spaces
    <textarea id="couponReadings" rows="5" maxlength="20000" spellcheck="false"></textarea></label>
    <div class="compact-row"><button id="couponSave">Save new coupon</button>
    <label><input type="checkbox" id="couponUse" disabled> Map to measured passes</label></div>
    <p id="couponStatus" role="status"></p><canvas id="couponChart" width="500" height="170" hidden aria-label="Mean depth and observed range per pass count"></canvas>`;
  $('depthInfo').before(pane);
  const key='lasertool.coupons.v1',list=$('couponList'),use=$('couponUse'),status=$('couponStatus');
  const fields=['name','machine','material','optics','focus','readings'];
  const input=k=>$('coupon'+k[0].toUpperCase()+k.slice(1));
  const setup=()=>{
    if($('depthRotate').checked||$('depthInterlace').checked)
      throw Error('Measured coupons support the original X or alternating XY scan order only.');
    return {feed:$('depthFeed').valueAsNumber,power:$('depthPower').valueAsNumber,
    pitch:$('depthPitch').valueAsNumber,cross:$('depthCross').checked,levels:$('depthLevels').valueAsNumber};};
  const read=()=>{
    const saved=JSON.parse(localStorage.getItem(key)||'[]');
    if(!Array.isArray(saved)||saved.length>100)throw Error('Invalid coupon library.');
    saved.forEach(checkRecipe);
    return saved;
  };
  let saved=[];
  function options(){
    list.replaceChildren(new Option('New measurement',''),...saved.map((r,i)=>new Option(r.name,String(i))));
  }
  try{saved=read();options();}catch(e){status.textContent=e.message;}
  function show(recipe){
    const rows=checkRecipe(recipe);
    $('couponChart').hidden=false;plot($('couponChart'),rows);
    const noisy=rows.some(b=>b.high-b.low>b.mean*.1);
    status.textContent=recipe.levels+' bands · '+rows.at(-1).mean.toFixed(2)+' µm max mean · '+recipe.feed+' mm/min · '+recipe.power+'% · '+recipe.pitch+' mm · '+(recipe.cross?'alternating XY':'X only')+
      (noisy?' · Reading spread exceeds 10% of the mean. Review before use.':'');
    use.disabled=false;
  }
  function reset(){
    use.checked=false;use.disabled=true;$('couponChart').hidden=true;status.textContent='';
  }
  list.onchange=()=>{
    reset();
    const recipe=list.value===''?null:saved[+list.value];
    for(const k of fields)input(k).value=recipe?.[k]??'';
    $('couponTarget').value='';
    if(recipe)show(recipe);
    update();
  };
  for(const k of fields)input(k).oninput=()=>{reset();list.value='';};
  $('couponSave').onclick=()=>{
    try{
      const recipe={...setup(),...Object.fromEntries(fields.map(k=>[k,input(k).value.trim()]))};
      checkRecipe(recipe);
      const all=read();
      if(all.length>=100||all.some(r=>r.name===recipe.name))throw Error('Use a unique coupon name. The library holds 100 records.');
      all.push(recipe);
      localStorage.setItem(key,JSON.stringify(all));saved=all;options();list.value=String(saved.length-1);
      use.checked=false;show(recipe);update();
    }catch(error){status.textContent=error.message;}
  };
  return {
    clear(){use.checked=false;$('couponTarget').value='';},
    mapper(config,steps){
      if(!use.checked)return null;
      if(steps)throw Error('Measured mapping applies to a relief, not the calibration steps.');
      const recipe=saved[+list.value],current=setup();
      if(use.disabled||list.value===''||!recipe||Object.keys(current).some(k=>current[k]!==recipe[k]))
        throw Error('Match the saved coupon speed, power, slice count, spacing and scan direction.');
      config.coupon=recipe.name;
      return depthMapper(checkRecipe(recipe),$('couponTarget').valueAsNumber);
    }
  };
}
