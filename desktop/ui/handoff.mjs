export function installHandoff(current,open){
 const button=document.createElement('button')
 button.id='workshopInbox';button.hidden=true
 const d=document.createElement('dialog')
 d.id='handoffDialog';d.className='tool-dialog'
 d.setAttribute('aria-labelledby','hoTitle')
 d.innerHTML=`<div class="dialog-heading"><h2 id="hoTitle">Workshop inbox</h2><button id="hoClose">Close</button></div>
 <p class="muted">Choose the same shared folder on both computers. Use a private Windows share, synced folder or USB drive. Only open jobs from trusted sources.</p>
 <div class="compact-row"><button id="hoChoose">Choose folder…</button><button id="hoForget">Forget folder</button><button id="hoRefresh">Refresh</button></div>
 <p id="hoFolder"></p>
 <div class="hoGrid"><section>
 <h3>Send a copy</h3><p id="hoMachine"></p>
 <label>Job title<input id="hoName" maxlength="80"></label>
 <label>Workshop note<textarea id="hoNote" maxlength="500" rows="3" placeholder="Material, stock orientation, revision…"></textarea></label>
 <p class="muted">Includes artwork, settings and embedded images. Sending keeps local edits unsaved.</p>
 <button id="hoSend" class="primary">Send to workshop</button>
 </section><section>
 <h3 id="hoCount">Inbox</h3>
 <select id="hoJobs" size="5" aria-label="Workshop jobs"></select>
 <button id="hoReview">Review selected job</button>
 <div id="hoDetails" hidden>
 <h3 id="hoLabel"></h3><p id="hoMessage"></p><p id="hoCheck"></p>
 <details><summary>Layers and operations</summary><div id="hoLayers"></div></details>
 <label><input id="hoReceipt" type="checkbox" checked> Mark opened in shared folder</label>
 <button id="hoOpen" class="primary">Open editable copy</button>
 </div></section></div>
 <p id="hoStatus" role="status"></p>`
 document.body.append(button,d)
 const $=id=>d.querySelector('#'+id)
 const call=(action,data)=>window.laserTool.study('handoff-'+action,data)
 const status=text=>{$('hoStatus').textContent=text}
 const machine=p=>p.name+' · '+p.field.width+' × '+p.field.height+' mm'
 let busy=false,available=false,token,canSend=false
 function controls(){
  for(const el of d.querySelectorAll('button,select,input,textarea'))el.disabled=busy
  $('hoSend').disabled=busy||!available||!canSend
  $('hoReview').disabled=busy||!$('hoJobs').value
  $('hoOpen').disabled=busy||!token
 }
 async function task(fn){
  if(busy)return
  busy=true;controls();status('Working…')
  try{await fn()}catch(e){status(e.message)}
  finally{busy=false;controls()}
 }
 function clear(){token=null;$('hoDetails').hidden=true}
 async function refresh(action='list',select){
  clear()
  const previous=select||$('hoJobs').value
  available=false
  const {jobs,total,folder,error}=await call(action)
  available=!!folder&&!error
  $('hoFolder').textContent=folder||'No folder selected.'
  $('hoCount').textContent='Inbox · '+(total>100?'latest 100 of ':'')+total
  const box=$('hoJobs')
  box.replaceChildren(...jobs.map(j=>new Option((j.opened?'Opened · ':'')+j.label+' · '+new Date(j.created).toLocaleString()+' · '+j.hash.slice(0,8),j.file)))
  box.selectedIndex=Math.max(0,jobs.findIndex(j=>j.file===previous))
  status(error||(!available?'Select a shared folder to get started.':total?'Opened means picked up for review. No execution status is shared.':'No jobs yet.'))
 }
 button.onclick=()=>{
  d.showModal()
  task(async()=>{
   clear();canSend=false
   const s=current()
   canSend=s.imported
   $('hoName').value=s.name.slice(0,80)
   $('hoNote').value=''
   $('hoMachine').textContent=machine(s.profile)
   await refresh()
  })
 }
 $('hoClose').onclick=()=>d.close()
 d.oncancel=e=>{if(busy)e.preventDefault()}
 for(const [id,action] of [['hoChoose','choose'],['hoForget','forget'],['hoRefresh','list']]){
  $(id).onclick=()=>task(()=>refresh(action))
 }
 $('hoJobs').onchange=()=>{clear();controls()}
 $('hoSend').onclick=()=>task(async()=>{
  const {layout}=current()
  const {file,plan}=await call('send',{title:$('hoName').value.trim(),note:$('hoNote').value,layout})
  await refresh('list',file)
  status((plan.id?'Sent to folder':'Sent as draft · output will be disabled')+' · '+file.slice(-70,-62)+' · '+(plan.issue||'Refresh on the workshop PC to review.'))
 })
 $('hoReview').onclick=()=>task(async()=>{
  current();clear()
  const v=await call('review',{file:$('hoJobs').value})
  $('hoLabel').textContent=v.title
  $('hoMessage').textContent=v.note
  const report=$('hoCheck')
  report.dataset.match=String(v.match)
  report.textContent=[
   'Sent · '+machine(v.machine)+' · v'+v.version,
   'Local · '+machine(v.local),
   v.groups+' groups · '+v.runs+' program runs · '+(v.placement.mode==='bed'?'absolute XY':'relative · '+v.placement.anchor)+(v.image?' · raster first':''),
   v.match?'Profile and plan ID match.':(v.machineMatch?'Plan missing, blocked or changed.':'Machine profile differs.')+' Output will be disabled.',
   v.plan.issue||'', 'Verify stock, origin and settings before running.'
  ].filter(Boolean).join('\n')
  $('hoLayers').replaceChildren(...v.layers.map(l=>{
   const row=document.createElement('p'),o=l.operation
   row.textContent=[l.name,l.include?'included':'excluded',o.kind,(o.speed??'—')+' mm/min',(o.power??'—')+'%',o.passes+' passes',l.runs+' runs',o.airAssist?'air on':'air off'].join(' · ')
   return row
  }))
  $('hoOpen').textContent=v.match?'Open editable copy':'Open with output off'
  token=v.token;$('hoDetails').hidden=false
  status('File integrity checked. Opening never starts a job.')
  $('hoOpen').scrollIntoView({block:'nearest'})
 })
 $('hoOpen').onclick=()=>task(async()=>{
  current()
  if(await open({token,receipt:$('hoReceipt').checked})){
   d.close()
   document.getElementById('previewTab').click()
  }else status(document.getElementById('artworkError').textContent||'Current study kept.')
 })
}
