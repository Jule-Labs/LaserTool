// Older applications discard unknown fields. Keep the Go layout version
// unchanged but protect Miyachi metadata with a newer outer file version.
function studyVersion(layout) {
  if(layout.layers.some(l=>l.operation.tabs?.positions)||layout.variants?.some(v=>v.layers.some(l=>l.operation.tabs?.positions)))return 14;
  if(layout.image)return 13;
  if(layout.variants?.length)return 12;
  if(layout.layers.some(l=>l.operation.tabs))return 11;
  if(layout.layers.some(l=>l.operation.kerfSide||l.operation.reverseCut))return 10;
  if(layout.repeat||layout.layers.some(l=>l.repeat))return 9;
  if(!layout.groups.length||layout.groups.some(g=>g.construction||g.hidden||g.locked||g.children||g.items.some(i=>i.draw)))return 8;
  return layout.miyachi || layout.layers.some(l=>l.miyachi) ? 7 : layout.version;
}
module.exports=studyVersion
