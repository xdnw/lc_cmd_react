import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startLabServer } from './server.mjs';

const lab = await startLabServer();
const dir = join('test-results', 'lab-multi-check-' + Date.now() + '-' + process.pid);
await mkdir(dir,{recursive:true});
let browser;
try {
    browser = await chromium.launch({headless:true,args:['--disable-background-networking','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    for (const touch of process.argv.includes('--touch-only') ? [true] : [false,true]) {
        const context = await browser.newContext({viewport:touch?{width:390,height:844}:{width:1440,height:900},hasTouch:touch,serviceWorkers:'block'});
        await context.route('**/*', route => new URL(route.request().url()).origin === lab.origin ? route.continue() : route.abort('blockedbyclient'));
        await context.routeWebSocket('**/*', route => route.url().startsWith('ws://127.0.0.1:'+lab.port+'/') ? route.connectToServer() : route.close());
        const page=await context.newPage();
        page.setDefaultTimeout(25000);
        page.on('pageerror',e=>console.warn('[page error]',e.message));
        const reads=[];
        page.on('request',req=>{
            if (!req.url().includes('/api/query')) return;
            const batch = new URLSearchParams(req.postData()??'').get('queries');
            if(batch) for (const [name,args] of JSON.parse(batch)) if(name==='multi_v2') reads.push(args);
        });
        const visible = loc=>loc.first().waitFor({state:'visible'});
        const click = loc=>loc.first()[touch?'tap':'click']();
        const shot = (label)=>page.screenshot({path:join(dir,(touch?'touch-':'desktop-')+label+'.png')});
        await page.goto(lab.origin+'/__lab');
        await click(page.getByRole('button',{name:/Rowan/}));
        await visible(page.getByRole('heading',{name:'Locutus',exact:true}));
        // Ordinary first entry via server navigation and deliberate applicant row.
        let members=page.getByRole('link',{name:'Members & applicants',exact:true}).filter({visible:true});
        if(!await members.count()){
            const ia=page.getByRole('button',{name:'Internal Affairs',exact:true}).filter({visible:true});
            if(await ia.count()) await click(ia);
            else await click(page.getByRole('button',{name:'Browse tools',exact:true}).filter({visible:true}));
        }
        if(!await members.count()) {
            const ia=page.getByRole('button',{name:'Internal Affairs',exact:true}).filter({visible:true});
            if(await ia.count()) await click(ia);
        }
        await click(members);
        await visible(page.getByRole('heading',{name:'Members & applicants',exact:true}));
        await click(page.getByRole('button',{name:/^Applicants/}));
        await visible(page.getByRole('checkbox',{name:'Select Fern Crossing',exact:true}));
        assert.equal(reads.length,0);
        await click(page.getByRole('checkbox',{name:'Select Fern Crossing',exact:true}));
        await click(page.getByRole('link',{name:'Multi check',exact:true}));
        await visible(page.getByRole('heading',{name:'Fern Crossing',exact:true}));
        const result=page.getByRole('region',{name:'Multi check result'});
        await visible(result.getByRole('link',{name:'Alder Reach',exact:true}));
        assert.equal(reads[0].nation,'92101');
        assert.equal(reads[0].forceUpdate,'false');
        await visible(result.getByText('62.5%',{exact:true}));
        await visible(result.getByRole('row').filter({hasText:'Iron Shoals'}).getByText('0%',{exact:true}).first());
        await visible(result.getByRole('row').filter({hasText:'Stillwater'}).getByText('—',{exact:true}).first());
        await shot('result');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        const refresh=result.getByRole('button',{name:'Refresh',exact:true});
        await click(refresh);
        await visible(result.getByRole('button',{name:'Refresh',exact:true}));
        assert.equal(reads.at(-1).forceUpdate,'true');
        assert.equal(reads.at(-1).nation,'92101');
        await click(refresh);
        await visible(result.getByRole('button',{name:'Refresh',exact:true}));
        assert.equal(reads.filter(r=>r.forceUpdate==='true').length,2);
        await click(result.getByRole('button',{name:'Search reports',exact:true}));
        const searchReports=page.getByRole('dialog',{name:'/report search',exact:true});
        await visible(searchReports);
        assert.equal(await searchReports.locator('input').evaluateAll(inputs=>inputs.some(input=>input.value==='92101')),true);
        await click(searchReports.getByRole('button',{name:'Close',exact:true}));
        await visible(page.getByRole('heading',{name:'Fern Crossing',exact:true}));
        await click(result.getByRole('link',{name:'Network & trades',exact:true}));
        await visible(page.getByRole('heading',{name:'Same Network Trades',exact:true}));
        await click(page.getByRole('button',{name:'Back to multi check',exact:true}));
        await visible(page.getByRole('heading',{name:'Fern Crossing',exact:true}));
        await click(result.getByRole('link',{name:'Alder Reach',exact:true}));
        await visible(page.getByRole('heading',{name:'Alder Reach',exact:true}));
        await click(page.getByRole('button',{name:'Back',exact:true}));
        await visible(page.getByRole('heading',{name:'Fern Crossing',exact:true}));
        await click(page.getByRole('button',{name:'Back',exact:true}));
        await visible(page.getByRole('heading',{name:'Members & applicants',exact:true}));
        await visible(page.getByRole('checkbox',{name:'Select Fern Crossing',exact:true}));
        assert.equal(await page.getByRole('checkbox',{name:'Select Fern Crossing',exact:true}).isChecked(),true);
        // Row action inspects another subject without changing selected applicant.
        await click(page.getByRole('button',{name:'Actions for Cairn Bay',exact:true}));
        await click(page.getByRole('dialog').getByRole('link',{name:'Multi check',exact:true}));
        await visible(page.getByRole('heading',{name:'Cairn Bay',exact:true}));
        await visible(result.getByText('No shared network rows in the fetched report.',{exact:true}));
        await shot('empty');
        // Standalone route with explicit submit, including name and game link.
        await page.goto(lab.origin+'/#/multi_v2');
        const input=page.getByRole('textbox',{name:'Nation ID, name or P&W link'});
        await visible(input);
        const before=reads.length;
        await input.fill('https://politicsandwar.com/nation/id=92101');
        assert.equal(reads.length,before);
        await click(page.getByRole('button',{name:'Check',exact:true}));
        await visible(page.getByRole('heading',{name:'Fern Crossing',exact:true}));
        await shot('standalone');
        if(touch) await click(page.getByRole('button',{name:'Check another nation',exact:true}));
        await input.fill('999999999');
        await click(page.getByRole('button',{name:'Check',exact:true}));
        await visible(page.getByRole('alert').filter({hasText:'unknown nation'}));
        await context.close();
    }
    console.log('Multi check walkthrough passed:',dir);
} finally { await browser?.close(); await lab.close(); }
