export function snapshotRecipe(layout,name){
 const title=name.trim()
 if(!title||title.length>64)throw Error('Use a name of 1–64 characters.')
 if(layout.variants?.some(v=>v.name.toLowerCase()===title.toLowerCase()))throw Error('Choose a unique variant name.')
 if(layout.variants?.length>=16)throw Error('A study holds up to 16 variants.')
 return structuredClone({name:title,repeat:layout.repeat,layers:layout.layers.map(({id,name,operation,repeat})=>({id,name,operation,repeat}))})
}
export function compareRecipe(layout,variant){
 if(variant.layers.length!==layout.layers.length||variant.layers.some((l,i)=>l.id!==layout.layers[i].id))
  throw Error('Layer identities or order changed. Restore the original layer list before applying this variant.')
 const changes=[]
 const show=v=>v==null?'—':typeof v==='object'?Object.entries(v).map(([k,a])=>k+' '+a).join(', '):String(v)
 function compare(label,a,b){
  for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
   if(JSON.stringify(a[key])!==JSON.stringify(b[key]))changes.push(label+' · '+key+' · '+show(a[key])+' → '+show(b[key]))
  }
 }
 compare('Program',{repeat:layout.repeat},{repeat:variant.repeat})
 variant.layers.forEach((v,i)=>{
  const l=layout.layers[i]
  compare(l.name,{...l.operation,repeat:l.repeat},{...v.operation,repeat:v.repeat})
 })
 return changes
}
export function applyRecipe(layout,variant){
 compareRecipe(layout,variant)
 function setRepeat(dst,src){
  if(src.repeat)dst.repeat=structuredClone(src.repeat)
  else delete dst.repeat
 }
 setRepeat(layout,variant)
 layout.layers.forEach((layer,i)=>{
  const v=variant.layers[i]
  layer.operation=structuredClone(v.operation)
  setRepeat(layer,v)
 })
}

export function installVariants(current,edit,canEdit){
 const button=document.createElement('button'),d=document.createElement('dialog')
 button.id='jobVariants';button.hidden=true
 d.id='variantsDialog';d.className='tool-dialog'
 d.innerHTML=`<div class="dialog-heading"><h2>Process variants</h2><button id="varClose">Close</button></div>
 <p>Save layer operations, passes and repeat schedules with this study. Geometry, placement, machine, Miyachi settings and output switches stay as they are.</p>
 <div class="compact-row"><input id="varName" maxlength="64" aria-label="Variant name" placeholder="Variant name"><button id="varSave">Capture current settings</button></div>
 <div class="compact-row"><select id="varList" aria-label="Saved variants"></select><button id="varDelete">Remove</button></div>
 <p id="varInfo" role="status"></p><ul id="varChanges"></ul>
 <button id="varApply" class="primary">Apply settings</button>`
 document.body.append(button,d)
 const $=id=>d.querySelector('#'+id)
 const choice=()=>current().variants?.[$('varList').selectedIndex]
 function compare(){
  $('varChanges').replaceChildren();$('varApply').disabled=true
  const v=choice()
  $('varDelete').disabled=!v
  if(!v){$('varInfo').textContent='Capture a variant before changing settings.';return}
  try{
   const changes=compareRecipe(current(),v)
   $('varInfo').textContent=changes.length?changes.length+' changes · current → saved':'Matches current settings.'
   for(const c of changes){
    const li=document.createElement('li');li.textContent=c;$('varChanges').append(li)
   }
   $('varApply').disabled=!changes.length
  }catch(e){$('varInfo').textContent=e.message}
 }
 function refresh(index=0){
  $('varList').replaceChildren(...(current().variants||[]).map(v=>new Option(v.name)))
  $('varList').selectedIndex=Math.min(index,$('varList').options.length-1)
  compare()
 }
 function change(fn,after){
  try{
   if(!canEdit())throw Error('Finish the current operation before editing.')
   edit(fn)
   const error=document.getElementById('artworkError').textContent
   if(error)throw Error(error)
   after()
  }catch(e){$('varInfo').textContent=e.message}
 }
 $('varSave').onclick=()=>change(()=>{
  const v=snapshotRecipe(current(),$('varName').value)
  ;(current().variants??=[]).push(v)
 },()=>{$('varName').value='';refresh(current().variants.length-1)})
 $('varDelete').onclick=()=>change(()=>current().variants.splice($('varList').selectedIndex,1),()=>refresh())
 $('varApply').onclick=()=>change(()=>applyRecipe(current(),choice()),()=>d.close())
 $('varList').onchange=compare
 $('varClose').onclick=()=>d.close()
 button.onclick=()=>{refresh();d.showModal()}
}
