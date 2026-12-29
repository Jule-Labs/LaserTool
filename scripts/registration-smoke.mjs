import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const dir = path.resolve('build/registration-' + randomUUID());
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
try{
 await p.waitForFunction(()=>!document.getElementById('objects').disabled)
 await p.selectOption("#machineChoice","grbl")
 await p.evaluate(()=>{document.querySelector('#placementMode').value='relative';document.querySelector('#applyPlacement').click()})
 await p.click('summary[aria-label="Modify"]')
 await p.click('[data-command="registerSelection"]')
 for(const [i,[x,y]] of [[100,100],[100,130],[130,100]].entries()){
  await p.fill('#mark'+i+'2',String(x));await p.fill('#mark'+i+'3',String(y))
 }
 assert.match(await p.innerText('#regResult'),/orientation/)
 await p.fill('#mark22','70')
 assert.ok(await p.isDisabled('#regApply'))
 await p.check('#regAbsolute')
 assert.ok(await p.isEnabled('#regApply'))
 await p.locator('#registration').screenshot({path:'build/registration.png'})
 await p.click('#regApply')
 assert.equal(await p.inputValue('#placementMode'),'bed')
 await p.evaluate(()=>document.querySelector('#undo').click())
 assert.equal(await p.inputValue('#placementMode'),'relative')
 assert.deepEqual(errors,[])
} finally { await app.evaluate(({app})=>app.exit(0)).catch(()=>{}); }
