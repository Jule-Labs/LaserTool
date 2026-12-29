// Run after the cross build. The companion needs only Node, no Electron runtime.
import {mkdirSync,cpSync,writeFileSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import path from 'node:path'
const {version}=JSON.parse(readFileSync('package.json'))
const out=path.resolve('dist','LaserTool-MCP-'+version)
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
assert.equal(git('status','--porcelain'),'','Package from a clean checkout')
const commit=git('rev-parse','HEAD')
const {targets}=JSON.parse(readFileSync('build/cross-build.json'))
mkdirSync('dist',{recursive:true})
mkdirSync(out)
const copy=f=>cpSync(f,path.join(out,f),{recursive:true})
for(const f of ['LICENSE','THIRD_PARTY.md','docs/mcp.md','desktop/licenses',
 'desktop/ui/draw-notices.txt','desktop/artwork-worker.cjs','desktop/drawing.cjs',
 'desktop/handoff.cjs','desktop/mcp-pipe.cjs','desktop/mcp.mjs','desktop/study-version.cjs','desktop/study.cjs'])copy(f)
for(const name of ['mcp-tools','project','layout','draw-geometry','draw-panel','draw-lib','kerf',
 'packing','experiment-data','post-model','study-image','raster','raster-audit','stock','miyachi-fields','variants']){
 copy('desktop/ui/'+name+'.mjs')
}
for(const {output,sha256} of targets){
 assert.equal(createHash('sha256').update(readFileSync(output)).digest('hex'),sha256)
 copy(output)
}
writeFileSync(path.join(out,'package.json'),JSON.stringify({name:'lasertool-mcp',private:true,version,commit,license:'GPL-3.0-only'},null,2))
cpSync('tests/mcp.test.mjs',path.join(out,'tests/mcp.test.mjs'))
execFileSync(process.execPath,['--test','tests/mcp.test.mjs'],{cwd:out,stdio:'inherit'})
console.log(out)
