import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {LocalStore} from '../desktop/storage.cjs';
import {emptyOperation} from '../desktop/ui/project.mjs';
import {migratePresets,validateMaterialLibrary,changeMaterialLibrary} from '../desktop/ui/materials.mjs';
const operation={...emptyOperation(),kind:'cut',speed:1000,power:10,kerf:.2};
const legacy=(id,name='Cutting')=>({id,name,material:'Plywood — store / October',thickness:3,measuredThickness:2.9,machineId:'falcon2-40w-study',notes:'Keep this evidence',tested:true,testedOn:'2026-10-24',operation});
const material={id:'batch',name:'Plywood — store / October',thickness:3,measuredThickness:2.9};
test('legacy presets group by material and thickness without losing names, evidence or settings',()=>{
 const old=[legacy('a'),legacy('b','Engraving'),legacy('c'),{...legacy('d'),measuredThickness:3.1}],before=structuredClone(old),result=migratePresets(old);
 assert.equal(result.materials.length,2);assert.deepEqual(result.materials[0].operations.map(p=>p.name),['Cutting','Engraving','Cutting (2)']);assert.equal(result.materials[0].operations[0].testedOn,'2026-10-24');assert.equal(result.materials[0].operations[0].notes,'Keep this evidence');assert.deepEqual(old,before);
 result.materials[0].operations[0].operation.speed=9000;assert.equal(old[0].operation.speed,1000);
});
test('material edits retain recipes; updates and deletes do not mutate copied study settings',()=>{
 let l=changeMaterialLibrary({version:1,materials:[]},'save-material',material);
 const preset=migratePresets([legacy('cut')]).materials[0].operations[0];l=changeMaterialLibrary(l,'save-operation',{materialId:'batch',preset});const savedStudy=structuredClone(l.materials[0].operations[0].operation);
 const renamed=changeMaterialLibrary(l,'save-material',{...material,name:'New batch name'});assert.equal(renamed.materials[0].operations.length,1);
 const updated=changeMaterialLibrary(renamed,'save-operation',{materialId:'batch',preset:{...preset,operation:{...operation,speed:2000}}});assert.equal(savedStudy.speed,1000);assert.equal(l.materials[0].operations[0].operation.speed,1000);
 assert.throws(()=>changeMaterialLibrary(updated,'delete-material',{materialId:'batch'}),/operations first/);
 const removed=changeMaterialLibrary(updated,'delete-operation',{materialId:'batch',operationId:'cut'});assert.equal(changeMaterialLibrary(removed,'delete-material',{materialId:'batch'}).materials.length,0);
});
test('invalid operations, duplicate names, references and impossible tested dates fail atomically',()=>{
 const l=migratePresets([legacy('cut')]);
 for(const mutate of [l=>l.materials[0].operations.push({...l.materials[0].operations[0],id:'other',name:' cutting '}),l=>l.materials[0].operations[0].testedOn='2026-02-30',l=>l.materials[0].operations[0].operation.power=101,l=>l.materials[0].measuredThickness=-1]){const bad=structuredClone(l);mutate(bad);assert.throws(()=>validateMaterialLibrary(bad));}
 assert.throws(()=>changeMaterialLibrary(l,'save-operation',{materialId:'missing',preset:legacy('new')}),/no longer exists/);
});
test('first edit migrates without overwriting legacy data; concurrent saves retain both operations',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'lasertool-material-'));try{
  const store=new LocalStore(root),old={version:1,presets:[legacy('cut')]};await writeFile(path.join(root,'presets.json'),JSON.stringify(old));
  const l=await store.materialLibrary(),m=l.materials[0],p=m.operations[0];
  await Promise.all([store.changeMaterials('save-operation',{materialId:m.id,preset:{...p,id:'engrave',name:'Engraving'}}),store.changeMaterials('save-operation',{materialId:m.id,preset:{...p,id:'score',name:'Scoring'}})]);
  assert.equal((await new LocalStore(root).materialLibrary()).materials[0].operations.length,3);assert.deepEqual(JSON.parse(await readFile(path.join(root,'presets.json'))),old);
  const before=await readFile(path.join(root,'material-library.json'),'utf8');await assert.rejects(()=>store.changeMaterials('save-material',{...material,thickness:-1}));assert.equal(await readFile(path.join(root,'material-library.json'),'utf8'),before);
  await writeFile(path.join(root,'material-library.json'),'broken');await assert.rejects(()=>store.materialLibrary());
 }finally{await rm(root,{recursive:true,force:true});}
});
