import { startLabServer } from './server.mjs';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const lab = await startLabServer();
const out = join('test-results', 'spy-' + new Date().toISOString().replace(/[:.]/g,'-') + '-' + process.pid);
await mkdir(out,{recursive:true});
const browser = await chromium.launch({headless:true,args:['--disable-background-networking','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
let page;
async function enter(touch) {
    const context = await browser.newContext({viewport:touch?{width:390,height:844}:{width:1440,height:900},hasTouch:touch,serviceWorkers:'block'});
    await context.route('**/*', route => new URL(route.request().url()).origin===lab.origin ? route.continue() : route.abort('blockedbyclient'));
    await context.routeWebSocket('**/*', route=>route.url().startsWith('ws://127.0.0.1:'+lab.port+'/')?route.connectToServer():route.close());
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('console', msg=>{ if(msg.type()==='error') console.error('[browser]', msg.text().slice(0,500)); });
    page.on('response', res=>{ if(res.status()>=400) console.error('[http]',res.status(),res.url().slice(0,180)); });
    page.on('requestfailed', req=>{ if(req.url().startsWith(lab.origin)) console.error('[request]',req.failure()?.errorText,req.url().slice(0,180)); });
    page.on('pageerror', e=>console.error('[page error]',e.message));
    await page.goto(lab.origin+'/__lab');
    await page.getByRole('button',{name:/Mira/}).click();
    await page.getByRole('heading',{name:'Locutus',exact:true}).waitFor();
    if (touch) {
        await page.getByRole('button',{name:'Browse tools'}).tap();
        const drawer = page.getByRole('dialog',{name:'Navigation'});
        await drawer.getByRole('button',{name:'War',exact:true}).tap();
        await drawer.getByRole('link',{name:'Spy targets',exact:true}).tap();
    } else {
        const entry = page.getByRole('link',{name:'Spy targets',exact:true}).first();
        if (!(await entry.isVisible())) await page.getByRole('button',{name:'War',exact:true}).click();
        await entry.click();
    }
    await page.getByRole('heading',{name:'Spy targets',exact:true}).waitFor();
    await page.getByRole('button',{name:'Inspect Iron Shoals',exact:true}).waitFor();
    return context;
}
const shot = name => page.screenshot({path:join(out,name+'.png'),fullPage:false});
try {
    const desktop = await enter(false);
    assert.equal(await page.getByRole('link',{name:'Open espionage on Iron Shoals in P&W'}).getAttribute('href'),'https://politicsandwar.com/nation/espionage/eid=92007');
    await shot('01-spy-desktop');
    await page.getByRole('button',{name:/^Success$/}).click();
    await page.getByRole('button',{name:/Success.*↓/}).click();
    await page.getByRole('row').nth(1).getByRole('button',{name:'Inspect Frost Rampart'}).waitFor();
    await page.getByRole('textbox',{name:'Filter returned targets'}).fill('Cinder');
    await page.getByRole('button',{name:'Inspect Cinder Key'}).click();
    const inspect=page.getByRole('dialog',{name:'Inspect Cinder Key'});
    await inspect.waitFor();
    await shot('02-inspect');
    await inspect.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await page.getByRole('textbox',{name:'Filter returned targets'}).inputValue(),'Cinder');
    await page.getByRole('textbox',{name:'Filter returned targets'}).clear();
    await page.getByRole('radio',{name:'Intel',exact:true}).click();
    await page.getByRole('button',{name:'Inspect Dunmere'}).waitFor();
    assert.equal(await page.getByRole('button',{name:/^Intel priority/}).count(),1);
    assert.equal(await page.getByRole('button',{name:/^Success$/}).count(),0);
    await shot('03-intel');
    await page.getByRole('radio',{name:'Damage value',exact:true}).click();
    await page.getByRole('button',{name:'Est. net dmg',exact:true}).waitFor();
    await page.getByRole('button',{name:'Refine search'}).click();
    await page.getByLabel('Rank gross damage (before costs)').check();
    assert.equal(await page.getByRole('button',{name:'Est. net dmg',exact:true}).count(),1,'draft must not relabel applied results');
    await page.getByRole('button',{name:'Close filters'}).click();
    await page.getByRole('button',{name:'Est. net dmg',exact:true}).waitFor();
    await page.getByRole('button',{name:'Refine search'}).click();
    assert.ok(await page.getByLabel('Rank gross damage (before costs)').isChecked(),'collapsed spy draft should remain editable without applying');
    await page.getByRole('button',{name:'Apply filters'}).click();
    await page.getByRole('button',{name:'Est. gross dmg',exact:true}).waitFor();
    await shot('03a-gross-applied');
    await page.getByRole('radio',{name:'Spies',exact:true}).click();
    await page.getByRole('button',{name:'Est. kills',exact:true}).waitFor();
    await page.goto(lab.origin+'/#/spy?nation=92002');
    await page.getByRole('radio',{name:'Spies',exact:true}).click();
    await page.getByRole('button',{name:'Inspect Iron Shoals'}).waitFor();
    assert.equal(await page.getByRole('link',{name:/Open espionage on/}).count(),0);
    await shot('04-alternate');
    await desktop.close();
    const phone = await enter(true);
    await shot('05-touch');
    const success=page.getByRole('button',{name:/^Success$/}).first();
    const rect=await success.boundingBox();
    assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=390,'Success column should fit the initial narrow viewport');
    await page.getByRole('combobox',{name:'Search preset'}).selectOption('intel');
    await page.getByRole('button',{name:'Inspect Dunmere'}).waitFor();
    await shot('06-touch-intel');
    await phone.close();
    console.log('PASS desktop and touch real spy comparison, sort, filter, identity inspection, actor-bound game link, intel ranking. Captures: '+out);
} catch(e) {
    console.error((await page?.locator('body').innerText().catch(()=>''))?.slice(0,3500));
    await shot('failure').catch(()=>{});
    console.log('Captures: '+out);
    throw e;
} finally { await browser.close(); await lab.close(); }
