const {Menu}=require('electron');

module.exports=function installMenu(win){
 const item=(label,id,accelerator)=>({label,accelerator,click:()=>{
   if(!win.isDestroyed())win.webContents.send('workshop-command',id)
 }})
 const sep={type:'separator'}
 const tools=names=>names.split(' ').map(name=>item(name,'tool:'+name))
 const mac=process.platform==='darwin'
 const template=[
 ...(mac?[{role:'appMenu'}]:[]),
 {label:'File',submenu:[
 item('New Study','newStudy','CmdOrCtrl+N'),item('Open Study…','openStudy','CmdOrCtrl+O'),item('Save Study…','saveStudy','CmdOrCtrl+S'),item('Recover Snapshot…','openRecoveryDialog'),sep,
 item('Import SVG…','importSvg'),item('Import DXF…','importDxf'),item('Add Artwork…','appendArtwork','CmdOrCtrl+Shift+I'),item('Open Miyachi DAT…','openDat'),item('Export Artwork as SVG…','exportSVG'),sep,
 item('Post Process…','postOutput','CmdOrCtrl+Shift+P'),sep,{role:mac?'close':'quit'}]},
 {label:'Edit',submenu:[
 item('Undo','undo','CmdOrCtrl+Z'),item('Redo','redo','CmdOrCtrl+Shift+Z'),sep,
 item('Cut','cut','CmdOrCtrl+X'),item('Copy','copyParts','CmdOrCtrl+C'),item('Paste','pasteParts','CmdOrCtrl+V'),item('Duplicate','duplicate','CmdOrCtrl+D'),item('Delete','deleteParts'),sep,
 item('Select All','selectAll','CmdOrCtrl+A'),item('Clear Selection','clearSelection'),item('Group','group','CmdOrCtrl+G'),item('Ungroup','ungroup','CmdOrCtrl+Shift+G'),sep,
 item('Properties…','drawProps'),item('Transform…','openTransformDialog'),item('Arrange and Nest…','openArrangeDialog')]},
 {label:'View',submenu:[
 item('Fit Bed','fit','CmdOrCtrl+0'),item('Fit Artwork','fitArtwork','CmdOrCtrl+1'),item('Fit Bed and Artwork','fitAll'),item('Zoom In','zoomIn','CmdOrCtrl+='),item('Zoom Out','zoomOut','CmdOrCtrl+-'),sep,
 item('Layers and Objects','layersTab'),item('Expand All Layers','expandTree'),item('Collapse All Layers','collapseTree'),item('Preview','previewTab'),item('Run Lab','labTab'),item('Machine','machineTab'),sep,item('Toggle Side Panel','sideToggle','CmdOrCtrl+\\'),item('Study Details…','studyInfo'),{role:'togglefullscreen'}]},
 {label:'Draw',submenu:[...tools('Select Nodes Pan Zoom'),sep,...tools('Line Polyline Spline Pen Freehand'),sep,...tools('Rectangle Ellipse Arc Polygon Star'),sep,...tools('Text'),item('Text on path…','tool:Text on path'),...tools('QR Barcode Trace Guide Measure'),sep,item('Snap Settings…','snapOptions'),item('Search Tools…','drawMenu','CmdOrCtrl+K')]},
 {label:'Workshop',submenu:[item('Stock and Offcuts…','openStockDialog'),item('Layer Table…','editLayers'),item('Layer Operation…','openOperationDialog'),item('Materials…','openPresetsDialog'),item('Material Tests…','openMaterialTests'),sep,item('Machine Setup…','machineEdit'),item('USB GRBL…','usbOpen','CmdOrCtrl+Shift+U'),item('Post Processors…','postSetup'),item('Lens Tables and DAT Settings…','optics'),item('DAT Inspector and Comparison…','datLab'),item('Controller Files…','lecFiles'),item('Miyachi Red Dot…','openMiyachi')]},
 {role:'windowMenu'}
 ]
 Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
