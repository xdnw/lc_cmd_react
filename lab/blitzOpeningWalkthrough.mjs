// Real-app isolated LAB walkthrough for officer opening edits. Uses the opt-in
// fixed lab/blitzOpeningFixture source-shaped snapshots.
// The simulation fixture echoes the exact reviewed declaration set, not a solver.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startLabServer } from './server.mjs';

process.env.LC_LAB_BLITZ_OPENING = '1';
const dir=join('test-results',`blitz-opening-${new Date().toISOString().replace(/[:.]/g,'-')}-${process.pid}`);
await mkdir(dir,{recursive:true});
const lab=await startLabServer({watch:false});
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
let page;
try {
 for(const touch of [false,true]){
  const context=await browser.newContext({viewport:{width:touch?390:1440,height:900},hasTouch:touch,serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===lab.origin?route.continue():route.abort('blockedbyclient'));
  await context.routeWebSocket('**/*',route=>route.url().startsWith(`ws://127.0.0.1:${lab.port}/`)?route.connectToServer():route.close());
  page=await context.newPage();page.setDefaultTimeout(25000);
  page.on('pageerror',e=>console.warn('page error:',e.message));
  context.on('response',r=>{ if(r.url().includes('/api/blitz'))console.log('Blitz response',r.status(),r.url()); });
  await page.goto(`${lab.origin}/__lab`);
  await page.getByRole('button',{name:/Rowan/}).click();
  await page.getByText('Copper Coast | Alliance',{exact:true}).waitFor();
  await page.goto(`${lab.origin}/#/war/blitz?attackers=aa%3A401&defenders=aa%3A402`);
  await page.getByText('Copper Coast | Alliance',{exact:true}).waitFor();
  const started=performance.now();
  await page.getByRole('button',{name:'Build tables'}).click();
  const trigger=page.getByRole('button',{name:'Edit openings for North 001',exact:true});
  await trigger.waitFor();
  console.log(`Built and mounted 360 synthetic nations in ${Math.round(performance.now()-started)}ms (includes lab response/render)`);
  await page.screenshot({path:join(dir,`roster-${touch?'touch':'desktop'}.png`)});
  // The default frame surfaces the roster and run actions. All scenario
  // controls and cross-roster selection remain directly reachable.
  const settings=page.getByRole('button',{name:'Run settings',exact:true});
  assert.equal(await settings.getAttribute('aria-expanded'),'false');
  await settings.click();
  await page.getByRole('radio',{name:'Both',exact:true}).click();
  await settings.click();
  assert.match(await settings.innerText(),/Both/);
  await settings.click();
  await page.getByRole('radio',{name:'Attackers Only',exact:true}).click();
  await settings.click();
  const north=page.locator('[data-blitz-row-nation-id="10000"]');
  await north.getByRole('checkbox').click();
  await page.getByRole('button',{name:'Focus opponents of North 001',exact:true}).click();
  await page.getByRole('radio',{name:/Declare [1-9]/}).waitFor();
  await page.getByRole('radio',{name:'Incoming 0',exact:true}).click();
  assert.equal(await page.locator('[data-blitz-row-nation-id="20000"]').count(),0);
  await page.getByRole('radio',{name:/Declare [1-9]/}).click();
  await page.screenshot({path:join(dir,`focused-${touch?'touch':'desktop'}.png`)});
  await page.locator('[data-blitz-row-nation-id="20000"]').getByRole('checkbox').click();
  await page.getByRole('button',{name:'Add 1 opening',exact:true}).waitFor();
  assert.match(await page.locator('body').innerText(),/1 attacker · 1 defender selected/);
  await page.getByRole('button',{name:'Clear matchup focus'}).click();
  await page.getByRole('button',{name:'Clear',exact:true}).click();
  if(touch)await page.getByRole('radio',{name:'Attackers 180',exact:true}).click();
  await page.getByRole('button',{name:'Select by filter'}).click();
  await page.getByRole('button',{name:'Select matches'}).waitFor();
  await page.getByRole('button',{name:'Select by filter'}).click();
  await page.getByRole('button',{name:'Select all',exact:true}).click();
  await page.getByRole('button',{name:'Add 32400 openings',exact:true}).click();
  await page.getByText(/needs 180/).first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByText(/needs 180/).first().waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Clear',exact:true}).click();
  if(!touch){
    const target=page.locator('[data-blitz-row-nation-id="20000"]');
    await north.hover();
    await target.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(node.className)))));
    assert.match(await target.getAttribute('class'),/blitz-hover-off-range/);
    await page.mouse.move(20,50);
  }
  await page.getByRole('button',{name:'Optimize',exact:true}).click();
  await page.getByRole('button',{name:'Optimize',exact:true}).waitFor();
  await trigger.click();
  const editor=page.getByRole('dialog',{name:'Edit openings for North 001'});
  await editor.getByRole('button',{name:'Replace North 001 → South 001'}).waitFor();
  assert.match(await editor.innerText(),/No free slot/);
  await editor.getByRole('button',{name:'Replace North 001 → South 001'}).click();
  await editor.getByRole('textbox',{name:'Search opposing nations'}).fill('South 003');
  await editor.getByRole('checkbox',{name:'Show unavailable'}).check();
  assert.equal(await editor.getByRole('button',{name:'Replace with South 003'}).isDisabled(),true);
  assert.match(await editor.innerText(),/beige/i);
  await editor.getByRole('textbox',{name:'Search opposing nations'}).fill('South 002');
  await page.screenshot({path:join(dir,`replace-${touch?'touch':'desktop'}.png`)});
  await editor.getByLabel('Opening war type').selectOption('0');
  await editor.getByRole('button',{name:'Replace with South 002'}).click();
  await editor.getByRole('button',{name:'Replace North 001 → South 002'}).waitFor();
  assert.equal(await editor.getByRole('button',{name:'Replace North 001 → South 001'}).count(),0);
  await page.screenshot({path:join(dir,`updated-${touch?'touch':'desktop'}.png`)});
  await page.keyboard.press('Escape');
  await editor.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Edit openings for North 061',exact:true}).click();
  const another=page.getByRole('dialog',{name:'Edit openings for North 061'});
  await another.getByRole('textbox',{name:'Search opposing nations'}).fill('South 01');
  await another.getByRole('button',{name:'Add South 010',exact:true}).click();
  assert.equal(await another.getByRole('textbox',{name:'Search opposing nations'}).inputValue(),'South 01');
  await another.getByRole('button',{name:'Add South 011',exact:true}).click();
  await another.getByRole('button',{name:'Replace North 061 → South 011'}).waitFor();
  await page.keyboard.press('Escape');
  if(touch)await page.getByRole('radio',{name:'Defenders 180'}).click();
  await page.getByRole('button',{name:'Edit openings for South 061',exact:true}).click();
  const incoming=page.getByRole('dialog',{name:'Edit openings for South 061'});
  await incoming.getByRole('textbox',{name:'Search opposing nations'}).fill('North 121');
  await incoming.getByRole('button',{name:'Add North 121',exact:true}).click();
  await incoming.getByRole('button',{name:'Replace North 121 → South 061'}).waitFor();
  await page.keyboard.press('Escape');
  if(touch)await page.getByRole('radio',{name:'Attackers 180'}).click();
  await page.getByRole('button',{name:'Optimize',exact:true}).click();
  await trigger.waitFor();
  await trigger.click();
  await page.getByRole('dialog',{name:'Edit openings for North 001'}).getByRole('button',{name:'Replace North 001 → South 002'}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Simulate plan',exact:true}).click();
  await page.getByRole('region',{name:'Replay navigation'}).waitFor();
  await page.getByRole('button',{name:'Next replay turn'}).click();
  assert.equal(await trigger.count(),0);
  await page.getByRole('button',{name:'Return to plan'}).click();
  await trigger.waitFor();
  // A second accepted trace lets the officer inspect actual ending nation
  // values rather than inferring which members benefited from side totals.
  await page.getByRole('button',{name:'Simulate plan',exact:true}).click();
  await page.getByRole('region',{name:'Replay navigation'}).waitFor();
  await page.getByRole('button',{name:'Compare runs'}).click();
  await page.getByRole('tab',{name:'Nation outcomes'}).click();
  const outcomes=page.getByRole('region',{name:'Nation outcome comparison'});
  await outcomes.getByText(/180 shared nations/).waitFor();
  await outcomes.getByLabel('Compare remaining military or infra').selectOption('infra');
  await outcomes.getByLabel('Compare nations from side').selectOption('1');
  await outcomes.getByText(/South 001/).first().waitFor();
  await page.screenshot({path:join(dir,`run-nations-${touch?'touch':'desktop'}.png`)});
  await page.keyboard.press('Escape');
  if(await page.getByRole('button',{name:'Return to plan'}).isVisible())await page.getByRole('button',{name:'Return to plan'}).click();
  await trigger.waitFor();
  await page.locator('[data-blitz-row-nation-id="10060"]').getByRole('checkbox').click();
  await page.getByRole('button',{name:'Focus opponents of North 061',exact:true}).click();
  await page.getByRole('radio',{name:/Declare [1-9]/}).click();
  await page.locator('[data-blitz-row-nation-id="20000"]').getByRole('checkbox').click();
  await page.getByRole('button',{name:'Add 1 opening',exact:true}).click();
  await page.getByRole('button',{name:'Clear matchup focus'}).click();
  await page.getByRole('button',{name:'Clear',exact:true}).click();
  if(touch)await page.getByRole('radio',{name:'Attackers 180',exact:true}).click();
  await page.getByRole('button',{name:'Edit openings for North 061',exact:true}).click();
  await page.getByRole('dialog',{name:'Edit openings for North 061'}).getByRole('button',{name:'Replace North 061 → South 001'}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  console.log(`PASS ${touch?'390px touch':'1440px desktop'}: replacement released a full slot only on commit; protection shown; repeated outgoing and direct incoming openings; exact edited plan and replay return`);
  await context.close();
 }
 console.log(`Blitz opening captures: ${dir}`);
} catch(error) {
 console.warn('failure:',error.message,await page?.locator('body').innerText().then(s=>s.slice(0,2000)));
 await page?.screenshot({path:join(dir,'failure.png')});
 throw error;
} finally {await browser.close();await lab.close();}
