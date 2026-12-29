import {tools} from './draw-panel.mjs'
const $=id=>document.getElementById(id)
function el(tag,cls,text){
 const n=document.createElement(tag)
 if(cls)n.className=cls
 if(text)n.textContent=text
 return n
}
function button(text,title,fn){
 const b=el('button','',text)
 b.type='button'
 b.title=title
 b.setAttribute('aria-label',title)
 b.onclick=fn
 return b
}
export function workshop(actions){
 const rail=$('drawRail'),bar=$('drawBar'),wrap=document.querySelector('.drawing-area')
 const ribbon=el('div','ribbon')
 wrap.before(ribbon)
 rail.hidden=true
 ribbon.append(rail)
 wrap.after(bar)
 const trigger=id=>id.startsWith('tool:')?rail.querySelector('[data-tool="'+id.slice(5)+'"]'):$(id)
 const edit={undo:'undo',redo:'redo',copyParts:'copy',pasteParts:'paste',cut:'cut',selectAll:'selectAll',deleteParts:'delete'}
 const aside=document.querySelector('main > aside')
 const side=button('◫','Toggle side panel',()=>{
   aside.hidden=!aside.hidden
   aside.parentNode.classList.toggle('canvasOnly',aside.hidden)
   side.setAttribute('aria-expanded',String(!aside.hidden))
 })
 side.id='sideToggle'
 side.setAttribute('aria-expanded','true')
 const info=el('dialog','tool-dialog')
 const close=button('Done','Close study details',()=>info.close())
 const heading=el('div','dialog-heading')
 heading.append(el('h2','','Study details'),close)
 info.append(heading,$('placementStatus'),$('artworkStatus'))
 document.body.append(info)
 const popups=[],groups=[],expanded=new Set()
 function dismiss(){for(const p of popups)if(p.open)p.open=false}
 function invoke(id){
   dismiss()
   const target=document.activeElement
   if(Object.hasOwn(edit,id)&&target.matches('input,textarea,[contenteditable=true]')){
     document.execCommand(edit[id]);return
   }
   if(document.querySelector('dialog[open]'))return
   if(id==='studyInfo')return info.showModal()
   if(['layersTab','previewTab','labTab','machineTab','expandTree','collapseTree'].includes(id)&&aside.hidden)side.click()
   if(id==='expandTree'||id==='collapseTree'){
     $('layersTab').click()
     document.querySelectorAll('.treeHead button:first-child').forEach(b=>{
       if((b.getAttribute('aria-expanded')==='true')!==(id==='expandTree'))b.click()
     })
     return
   }
   if(id==='cut'&&!$('copyParts').disabled)return actions.cut()
   if(id==='exportSVG'&&!$('objects').disabled)return actions.exportSVG()
   const t=trigger(id)
   if(t&&!t.disabled)t.click()
   else $('placementStatus').textContent='That command is unavailable for the current selection or study.'
 }
 window.laserTool.onCommand(invoke)
 function popup(label,items,parent,split=false){
   const menu=el('details','flyout'),summary=el('summary','',split?'▾':label+'  ▾'),list=el('div','flylist')
   summary.title=label
   summary.setAttribute('aria-label',label)
   popups.push(menu)
   for(const [name,id] of items){
     const b=button(name,name,()=>invoke(id))
     if(id.startsWith('tool:')){
       const key=tools[name][0]
       b.prepend(trigger(id).firstChild.cloneNode(true))
       b.append(el('kbd','',key))
     }
     b.dataset.command=id
     list.append(b)
   }
   summary.addEventListener('click',()=>{if(!menu.open)dismiss()})
   menu.ontoggle=()=>{
     if(!menu.open)return
     for(const b of list.children)b.disabled=!!trigger(b.dataset.command)?.disabled
   }
   menu.onkeydown=e=>{
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();menu.open=false;summary.focus();return}
     if(['ArrowDown','ArrowUp'].includes(e.key)){
       e.preventDefault();menu.open=true
       const options=[...list.querySelectorAll('button:enabled')]
       const i=options.indexOf(document.activeElement)
       options[(i<0?(e.key==='ArrowDown'?0:options.length-1):i+(e.key==='ArrowDown'?1:-1)+options.length)%options.length]?.focus()
     }
   }
   menu.append(summary,list)
   parent.append(menu)
 }
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('.flyout'))dismiss()},true)
 document.addEventListener('focusin',e=>{if(!e.target.closest('.flyout'))dismiss()})
 const post=document.querySelector('.post-strip')
 $('postSetup').hidden=$('lecFiles').hidden=true
 const files=el('div','fileMenu')
 post.before(files)
 popup('File',[['New study','newStudy'],['Open study…','openStudy'],['Save study…','saveStudy'],['Workshop inbox…','workshopInbox'],['Raster engraving…','openRaster'],['Import LightBurn…','importLightBurn'],['Import SVG…','importSvg'],['Import DXF…','importDxf'],['Add artwork…','appendArtwork'],['Open DAT…','openDat'],['Export SVG…','exportSVG'],['Recovery…','openRecoveryDialog']],files)
 files.append($('undo'),$('redo'))
 for(const [id,title,glyph] of [['undo','Undo','↶'],['redo','Redo','↷']]){
   $(id).title=title;$(id).setAttribute('aria-label',title);$(id).textContent=glyph
 }
 popup('Setup',[['Machine…','machineEdit'],['Local MCP access…','mcpOpen'],['USB GRBL…','usbOpen'],['Stock and offcuts…','openStockDialog'],['Materials…','openPresetsDialog'],['Process variants…','jobVariants'],['Material tests…','openMaterialTests'],['Post processors…','postSetup'],['Lens tables…','optics'],['DAT inspector…','datLab'],['Controller files…','lecFiles'],['Miyachi red dot…','openMiyachi']],post)
 post.append(side)
 for(const [family,names] of [['Select and navigate',['Select','Nodes','Pan','Zoom']],['Paths',['Line','Polyline','Spline','Pen','Freehand']],['Shapes',['Rectangle','Ellipse','Arc','Polygon','Star']],['Text and codes',['Text','Text on path','QR','Barcode','Trace']],['Inspect',['Measure','Guide']]]){
   const split=el('div','split')
   const primary=button('',family,()=>invoke('tool:'+primary.dataset.current))
   split.append(primary)
   popup(family,names.map(n=>[n,'tool:'+n]),split,true)
   groups.push({primary,names})
   ribbon.append(split)
 }
 popup('Modify',[['Transform…','openTransformDialog'],['Register selection…','registerSelection'],['Arrange and nest…','openArrangeDialog'],['Group','group'],['Ungroup','ungroup'],['Copy','copyParts'],['Paste','pasteParts'],['Duplicate','duplicate'],['Delete','deleteParts'],['Select all','selectAll'],['Clear selection','clearSelection'],['More tools…','drawMenu']],ribbon)
 ribbon.append($('drawMenu'))
 $('drawMenu').textContent='⌕'
 $('drawMenu').title='Search tools (⌘K)'
 $('drawMenu').setAttribute('aria-label','Search drawing tools')
 popup('View',[['Fit bed','fit'],['Fit artwork','fitArtwork'],['Fit everything','fitAll'],['Zoom in','zoomIn'],['Zoom out','zoomOut'],['Expand layers','expandTree'],['Collapse layers','collapseTree'],['Study details…','studyInfo']],bar)
 const pos=$('posX').closest('.placement')
 document.querySelector('.workspace-tools').append(pos.firstElementChild)
 $('transformDialog').querySelector('.dialog-heading').after(pos)
 document.querySelector('.canvas-footer').after($('artworkError'))
 // Keep the existing event targets for file actions, editing and accessibility shortcuts.
 document.addEventListener('keydown',e=>{
   const open=popups.find(p=>p.open)
   if(!open)return
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();dismiss();open.firstChild.focus()}
   else if(!['ArrowDown','ArrowUp','Tab','Enter',' '].includes(e.key))dismiss()
 },true)
 const sync=()=>{
   const active=$('activeTool').textContent
   for(const {primary,names} of groups){
     const on=names.includes(active)
     const name=on?active:primary.dataset.current||names[0]
     const original=trigger('tool:'+name)
     primary.disabled=original.disabled
     primary.setAttribute('aria-pressed',String(on))
     if(primary.dataset.current===name)continue
     primary.dataset.current=name
     primary.title=original.title
     primary.setAttribute('aria-label',name)
     primary.replaceChildren(original.firstChild.cloneNode(true),el('span','',name))
   }
 }
 new MutationObserver(sync).observe($('activeTool'),{childList:true})
 sync()
 const settings=el('details','layerSettings')
 const editor=document.querySelector('.layer-editor')
 editor.before(settings)
 settings.append(el('summary','','Layer name and color'),editor)
 $('layerList').hidden=true
 const notice=el('div','noticeLine')
 notice.setAttribute('role','status')
 wrap.append(notice)
 let timer
 new MutationObserver(()=>{
   notice.textContent=$('placementStatus').textContent
   notice.hidden=!notice.textContent
   clearTimeout(timer)
   timer=setTimeout(()=>notice.hidden=true,3200)
 }).observe($('placementStatus'),{childList:true})
 notice.hidden=true
 return function tree(layout,selected){
   const rows=$('layerRows')
   const byLayer=new Map(layout.layers.map(l=>[l.id,[]]))
   layout.groups.forEach((g,i)=>byLayer.get(g.layerId)?.push(i))
   const scroll=rows.savedScroll||0
   const heads=[...rows.children]
   heads.forEach((b,index)=>{
     const l=layout.layers[index],ids=byLayer.get(l.id)
     const head=el('div','treeHead'),body=el('div','treeBody')
     const toggle=button('',l.name+' objects',()=>{
       if(expanded.has(l.id))expanded.delete(l.id);else expanded.add(l.id)
       fill()
     })
     toggle.disabled=!ids.length
     const count=ids.filter(i=>selected.has(i)).length
     b.querySelector('strong').append(' ('+ids.length+')'+(!l.visible?' · hidden':'')+(l.locked?' · locked':''))
     if(count)toggle.title+=' · '+count+' selected'
     b.title=b.textContent
     head.append(toggle,b)
     rows.append(head,body)
     function fill(){
       const open=expanded.has(l.id)&&!!ids.length
       toggle.setAttribute('aria-expanded',String(open))
       toggle.textContent=open?'▾':'▸'
       body.hidden=!open
       body.replaceChildren()
       if(!open)return
       for(const i of ids){
         const g=layout.groups[i],o=$('objects').options[i]
         const label=g.name+(g.construction?' · guide':'')+(l.locked||g.locked?' · locked':'')+(!l.visible||g.hidden?' · hidden':'')
         const row=button(label,o.textContent,e=>actions.choose(i,e.shiftKey||e.metaKey||e.ctrlKey))
         row.disabled=o.disabled||$('objects').disabled
         row.dataset.entity=i
         row.setAttribute('aria-pressed',String(selected.has(i)))
         body.append(row)
       }
     }
     fill()
   })
   rows.onscroll=()=>{rows.savedScroll=rows.scrollTop};rows.scrollTop=scroll
 }
}
