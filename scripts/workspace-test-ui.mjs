// Existing workflow regressions navigate tools through their visible dialog buttons.
// The dedicated offcut/dialog suite uses raw Playwright to test modal behavior itself.
export async function ribbonClick(page,selector){
  await page.waitForSelector(".ribbon")
  const button=page.locator(selector)
  if(await button.isVisible())return button.click()
  const id=await button.evaluate(el=>el.dataset.tool?'tool:'+el.dataset.tool:el.id)
  const entry=page.locator('[data-command="'+id+'"]').first()
  if(!await entry.count())return button.click()
  await entry.locator('../..').locator('summary').click()
  await entry.click()
}
export async function chooseEntity(page,i){
  const row=page.locator('[data-entity="'+i+'"]')
  if(!await row.isVisible()){
    await page.click('summary[aria-label="View"]')
    await page.click('[data-command="expandTree"]')
  }
  await row.click()
}
export function workspacePage(page) {
  const closeTools=async(except)=>{for(const d of await page.locator('.tool-dialog[open]').all())if(await d.getAttribute('id')!==except)await d.locator('[data-close-dialog]').click();};
  const prepare=async locator=>{
    const id=await locator.evaluate(el=>el.closest('.tool-dialog')?.id||null);
    await closeTools(id);
    if(id&&!await page.locator('#'+id).isVisible())await ribbonClick(page,`[data-open-dialog="${id}"]`);
  };
  const actions=new Set(['click','dblclick','fill','check','uncheck','setChecked','selectOption','focus','press','scrollIntoViewIfNeeded','boundingBox']);
  const wrap=locator=>new Proxy(locator,{get(target,key){const v=target[key];if(typeof v!=='function')return v;if(actions.has(key))return async(...args)=>{await prepare(target);
    if(key==='selectOption' && await target.getAttribute('id')==='objects')return chooseEntity(page,args[0]);
    if(key==='click' && !await target.isVisible()){
      const id=await target.getAttribute('id');
      if(id)return ribbonClick(page,'#'+id);
    }
    return v.apply(target,args);};if(['locator','getByRole','getByText','first','last','nth','filter'].includes(key))return(...args)=>wrap(v.apply(target,args));return v.bind(target);}});
  return new Proxy(page,{get(target,key){if(['locator','getByRole','getByText'].includes(key))return(...args)=>wrap(target[key](...args));if(key==='mouse')return new Proxy(target.mouse,{get(mouse,method){const fn=mouse[method];return typeof fn==='function'?async(...args)=>{await closeTools();return fn.apply(mouse,args);}:fn;}});const v=target[key];return typeof v==='function'?v.bind(target):v;}});
}
