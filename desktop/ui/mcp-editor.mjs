import {checkTool,inspect,change,summarize,recipe} from './mcp-tools.mjs'

export function installMCP(get,apply){
 const $=id=>document.getElementById(id)
 let mode='off',lastKey,lastDoc,revision
 const dialog=$('mcpDialog'),badge=$('mcpBadge')
 $('mcpOpen').onclick=badge.onclick=()=>dialog.showModal()
 $('mcpClose').onclick=()=>dialog.close()
 async function access(next){
  mode='off';lastDoc=null;lastKey=null
  badge.hidden=true
  $('mcpApply').disabled=true
  try{
   await window.laserTool.mcpAccess(next)
   mode=next
   if(mode!=='off'){
    badge.hidden=false
    badge.textContent=mode==='edit'?'MCP · Editing':'MCP · Read only'
    $('mcpLast').textContent='Waiting for the local client.'
   }else $('mcpLast').textContent='Access off.'
   dialog.close()
  }catch(e){$('mcpLast').textContent=e.message}
  finally{$('mcpApply').disabled=false;$('mcpMode').value=mode}
 }
 $('mcpApply').onclick=()=>access($('mcpMode').value)
 function state(){
  const s=get()
  const key=JSON.stringify([s.layout,s.profile])
  if(s.doc!==lastDoc||key!==lastKey){
   revision=crypto.randomUUID();lastKey=key;lastDoc=s.doc
  }
  return {...s,revision}
 }
 window.laserTool.onMCP(async msg=>{
  if(mode==='off'||msg.mode!==mode)throw Error('Desktop access is disabled.')
  const s=state(),{name,args}=msg
  const editing=checkTool(mode,name,args,s.revision)
  let result
  if(editing){
   const next=change(s,name,args)
   apply(next,name,args)
   result={revision:state().revision,ids:next.ids}
  }else if(name==='inspect_study'||name==='inspect_outline'){
   result=inspect(s,args)
  }else{
   const variant=args.variant?recipe(s.layout,args.variant):null
   const plan=await window.laserTool.study(name==='preview_job'?'preview':'audit-linear',variant?.draft??s.layout)
   if(mode!==msg.mode||state().revision!==s.revision)throw Error('Drawing changed during planning.')
   result=name==='preview_job'?{...summarize(plan,s.revision,args),variant:args.variant,differences:variant?.differences}:{revision:s.revision,...plan}
  }
  $('mcpLast').textContent='Last request · '+name+' · '+new Date().toLocaleTimeString()
  badge.title=$('mcpLast').textContent
  return result
 })
}
