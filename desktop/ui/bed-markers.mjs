// Millimetres, origin at the lower left. Each 5x5 payload has distance
// >= 7 from every other code, including rotations and reflections.
export const codes=[0x159e115,0x8837f6,0x11ae19e,0x1274a11,0x1c7ca24,0xf4b6,0x191626e,0x6bc175,0x6c6741,0x1d46eb2,0x1691c7b,0x199009e,0x7d28ee,0x58e528,0x1ea0957,0x17218f9]
export const centre=id=>[32+112*(id%4),32.5+116.5*Math.floor(id/4)]
export function black(id,x,y){
 return x===0||y===0||x===6||y===6||!!(codes[id]&(1<<(24-5*(y-1)-(x-1))))
}
function squares(emit){
 codes.forEach((_,id)=>{
  const [u,v]=centre(id)
  for(let y=0;y<7;y++)for(let x=0;x<7;x++)if(black(id,x,y))emit(u-21+6*x,v+15-6*y)
 })
}
export function svg(){
 let body=''
 squares((x,y)=>{body+='<rect x="'+x+'" y="'+(409-y)+'" width="6" height="6"/>'})
 return '<svg xmlns="http://www.w3.org/2000/svg" width="400mm" height="415mm" viewBox="0 0 400 415"><rect width="400" height="415" fill="white"/><g fill="black" shape-rendering="crispEdges">'+body+'</g><text x="200" y="406" text-anchor="middle" font-family="sans-serif" font-size="5">LaserTool  /  FRONT  /  X0 Y0 at lower left</text></svg>'
}
// Four vector A4 tiles, 200 x 207.5 mm after trimming. ASCII-only PDF.
export function tiles(){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 4 /Kids [4 0 R 6 0 R 8 0 R 10 0 R] >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
 for(let i=0;i<4;i++){
  const ox=(i%2)*200,oy=Math.floor(i/2)*207.5
  const label=['FRONT LEFT','FRONT RIGHT','BACK LEFT','BACK RIGHT'][i]
  let stream='q 2.83464567 0 0 2.83464567 14.17323 126.85039 cm\n'
  const text=(x,y,n,s)=>{stream+='BT /F '+n+' Tf '+x+' '+y+' Td ('+s+') Tj ET\n'}
  text(5,230,6,'LaserTool    /    '+label+'    /    '+(i+1)+' of 4')
  text(5,218,3.8,'Print at 100%. Trim to 200 x 207.5 mm. Keep this edge toward the back of the bed.')
  text(5,-13,4,'Check this line measures 100 mm before trimming.')
  stream+='0.3 w 5 -20 m 105 -20 l 5 -22 m 5 -18 l 105 -22 m 105 -18 l S\n'
  stream+='0.15 w [2 2] 0 d 0 0 200 207.5 re S [] 0 d\n'
  text(63,5,3,'LT   /   '+label+'   /   FRONT EDGE')
  squares((x,y)=>{if(x>=ox&&x<ox+200&&y>=oy&&y<oy+207.5)stream+=(x-ox)+' '+(y-oy)+' 6 6 re f\n'})
  stream+='Q\n'
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.2756 841.8898] /Resources << /Font << /F 3 0 R >> >> /Contents '+(5+2*i)+' 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream')
 }
 let file='%PDF-1.4\n',xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'
 objects.forEach((o,i)=>{xref+=String(file.length).padStart(10,'0')+' 00000 n \n';file+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
 return file+xref+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+file.length+'\n%%EOF\n'
}
