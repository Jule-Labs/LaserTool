import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/posts-' + randomUUID());
mkdirSync(dir);
const app = await electron.launch({
  ...(process.env.LASERTOOL_EXECUTABLE
    ? { executablePath: process.env.LASERTOOL_EXECUTABLE, args: [] }
    : { args: ['.'] }),
  env: { ...process.env, LASERTOOL_USER_DATA: dir, LASERTOOL_TEST_HIDDEN: '1' },
});
const p = await app.firstWindow();
p.setDefaultTimeout(6000);
const errors = [];
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.log(e.message);
});
const command=label=>app.evaluate(({Menu},label)=>{
 const item=Menu.getApplicationMenu().items.flatMap(t=>t.submenu.items).find(i=>i.label===label)
 if(!item)throw Error(label)
 item.click()
},label)
const wait=()=>p.waitForTimeout(140)
try{
 await p.waitForSelector('.ribbon')
 await p.waitForFunction(()=>!document.getElementById('objects').disabled)
 await wait()
 for(const w of [1280,960]){
 await app.evaluate(({BrowserWindow},w)=>BrowserWindow.getAllWindows()[0].setSize(w,w===960?680:840),w)
 await wait()
 await p.screenshot({path:'build/ui'+w+'.png'})
 console.log(await p.locator('#bed').boundingBox())
 await p.click('summary[aria-label="Shapes"]')
 await p.click('[data-command="tool:Ellipse"]')
 await p.click('[data-current="Ellipse"]')
 await command('Select');await wait()
 assert.equal(await p.innerText('#activeTool'),'Select')
 await p.click('.treeHead button:first-child')
 await p.click('[data-entity="0"]')
 await command('Transform…'); await p.waitForSelector('#transformDialog[open]')
 await p.fill('#partName','Test name')
 await command('Select All');await wait()
 assert.equal(await p.evaluate(()=>document.activeElement.selectionEnd),9)
 await p.click('[data-close-dialog="transformDialog"]')
 await command('Collapse All Layers');await wait()
 await p.click('#sideToggle');await wait()
 assert.ok(await p.isHidden('aside'))
 await command('Layers and Objects');await wait()
 assert.ok(await p.isVisible('aside'))
 }
 assert.deepEqual(errors,[])
}finally{
 await p.screenshot({path:'build/last.png'}).catch(()=>{})
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
}
