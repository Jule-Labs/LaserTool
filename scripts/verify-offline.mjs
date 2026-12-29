// Run from the repository root after installing and building drawing dependencies.
// Never archive child stdout. Test logs may include local paths.
import {spawnSync,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const pkg=JSON.parse(readFileSync('package.json'))
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
function revision(){
 try{
  if(git('rev-parse','--show-prefix'))return null
  return {commit:git('rev-parse','HEAD'),dirty:git('status','--porcelain')!==''}
 }catch{return null}
}
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const report={schema:1,version:pkg.version,revision:revision(),platform:process.platform,arch:process.arch,
 node:process.version,electron:JSON.parse(readFileSync('node_modules/electron/package.json')).version,
 drawingSHA256:digest('desktop/ui/draw-lib.mjs'),started:new Date().toISOString(),
 scope:'Offline source checkout only. Simulated USB and camera. No physical qualification.',passed:false,checks:[]}
const env={...process.env}
delete env.LB_REFERENCE
delete env.LASERTOOL_EXECUTABLE
mkdirSync('build',{recursive:true})
const save=()=>writeFileSync('build/offline-evidence.json',JSON.stringify(report,null,2)+'\n')
save()
function check(name,args){
 const start=Date.now()
 const result=spawnSync(process.execPath,args,{env,stdio:'inherit',timeout:300000})
 const passed=!result.error&&result.status===0
 report.checks.push({name,passed,elapsedMs:Date.now()-start})
 save()
 if(!passed)throw Error('Offline verification failed at '+name)
}
check('host build',['scripts/build.mjs','--host'])
report.coreSHA256=digest('build/'+process.platform+'-'+process.arch+'/lasertool-core'+(process.platform==='win32'?'.exe':''))
check('Go and JavaScript tests',['scripts/test.mjs'])
for(const name of ['handoff','mcp','drawing','draw-tools','draw-interaction','placement','raster','lightburn','arcs','kerf','cam','posts','ribbon','registration','camera','calibration','usb']){
 check(name,['scripts/'+name+'-smoke.mjs'])
}
report.finished=new Date().toISOString()
report.finalRevision=revision()
report.passed=JSON.stringify(report.revision)===JSON.stringify(report.finalRevision)
save()
if(!report.passed)throw Error('Checkout changed during verification')
console.log('Offline checks passed. See build/offline-evidence.json')
