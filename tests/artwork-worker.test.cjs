const test=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');const {createArtworkWorker}=require('../desktop/artwork-worker.cjs');
const binary=path.join(process.cwd(),'build',`${process.platform}-${process.arch}`,'lasertool-core'+(process.platform==='win32'?'.exe':''));
test('planning cancellation kills only its worker and later artwork requests still work',async()=>{
 const worker=createArtworkWorker(binary);try{const pending=worker.request('--preview',{});assert.equal(worker.cancelPreview(),true);await assert.rejects(pending,/cancelled/);assert.equal(worker.cancelPreview(),false);const doc=await worker.request('--import-artwork',[{name:'square.svg',format:'svg',text:'<svg width="10mm" height="10mm" viewBox="0 0 10 10"><path d="M0 0 H10 V10 H0 Z"/></svg>'}]);assert.equal(doc.paths.length,1);assert.throws(()=>worker.request('--device',{}),/Unsupported/);}finally{worker.close();}
});
