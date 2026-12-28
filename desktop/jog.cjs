function validateJog(value){
 if(!value||Object.keys(value).some(k=>!['dx','dy','feed'].includes(k))||!['dx','dy','feed'].every(k=>Number.isFinite(value[k]))||Math.hypot(value.dx,value.dy)<.001||Math.hypot(value.dx,value.dy)>10||value.feed<100||value.feed>3000)throw new Error('Use a finite 0.001–10 mm jog at 100–3000 mm/min.');return {dx:value.dx,dy:value.dy,feed:value.feed};
}
module.exports={validateJog};
