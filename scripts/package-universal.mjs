// Merge the two architecture-specific Mac packages produced by package.mjs.
// Use fresh scratch paths and sign only the new local development bundle.
import {makeUniversalApp} from '@electron/universal';
import {mkdtempSync,mkdirSync,cpSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
const root=path.resolve(process.env.LASERTOOL_PACKAGE_OUT||'dist');
const tmp=mkdtempSync(path.join(root,'.merge-'));
const out=path.join(root,'LaserTool-darwin-universal','LaserTool.app');
try{
  const archPath=arch=>{
    const app=path.join(tmp,arch,'LaserTool.app');
    mkdirSync(path.dirname(app),{recursive:true});
    cpSync(path.join(root,'LaserTool-darwin-'+arch,'LaserTool.app'),app,
      {recursive:true,verbatimSymlinks:true,filter:f=>path.basename(f)!=='_CodeSignature'});
    return app;
  };
  await makeUniversalApp({arm64AppPath:archPath('arm64'),x64AppPath:archPath('x64'),outAppPath:out,mergeASARs:true});
  execFileSync('codesign',['--force','--deep','--sign','-',out],{stdio:'inherit'});
  execFileSync('codesign',['--verify','--deep','--strict',out],{stdio:'inherit'});
}finally{rmSync(tmp,{recursive:true,force:true})}
