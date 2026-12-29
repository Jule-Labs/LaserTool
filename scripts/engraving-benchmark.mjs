// Offline only. Drive the real preview, review and worker through an in-memory controller.
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {goEnv} from './toolchain.mjs'
import {engravingReview} from '../desktop/ui/engrave.mjs'
const study=JSON.parse(readFileSync('internal/grbl/testdata/moonfox.json'))
study.sources[0].text=readFileSync('examples/Moonfox.svg','utf8')
const plan=JSON.parse(execFileSync('go',['run','./cmd/lasertool-core','--preview'],{
 env:goEnv,input:JSON.stringify(study),maxBuffer:16*1024*1024
}))
const {job,quality:q,summary}=engravingReview(plan,[.025,.025],'contour')
console.log(summary)
console.log({segments:q.segments.length,markedMM:q.marked,shortestMS:q.minimum,under10ms:q.short,under20ms:q.segments.filter(s=>s.ms<20).length,legacyInteriorStops:q.stops.length})
const temp=mkdtempSync(join(tmpdir(),'lt-contours-'))
try{
 const file=join(temp,'job.json')
 writeFileSync(file,JSON.stringify(job))
 execFileSync('go',['test','-count=1','-v','-run','^TestMoonfoxReplay$','./internal/grbl'],{env:{...goEnv,LT_MOONFOX_TEST:file},stdio:'inherit'})
}finally{rmSync(temp,{recursive:true,force:true})}
