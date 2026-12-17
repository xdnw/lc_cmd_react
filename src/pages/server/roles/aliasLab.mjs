// Focused source-shaped fixture for the real roles route in LAB-01. No live services.
import { startLabServer } from '../../../../lab/server.mjs';
import { chromium } from 'playwright';
import { pack, unpack } from 'msgpackr';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const dir = join('test-results', 'role-alias-' + Date.now() + '-' + process.pid);
await mkdir(dir, {recursive:true});
const server = await startLabServer();
const {port, origin} = server;
let browser;
try {
    browser = await chromium.launch({headless:true,args:['--disable-background-networking','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const ctx = await browser.newContext({viewport:{width:1440,height:900},hasTouch:false,serviceWorkers:'block'});
    const roleNames = {'900000000000001001':'Verified','900000000000001002':'Members','900000000000001003':'Copper recruits','900000000000001004':'War Council','900000000000001005':'Coastal Guard','900000000000001006':'Training members','900000000000001007':'c1-10','900000000000001008':'c1-10 duplicate','900000000000001009':'25/25'};
    const ids = Object.keys(roleNames);
    const mappings = {'0':{'0':ids[0]},'1':{'0':ids[1],'91001':ids[2]},'3':{'0':ids[3],'91002':'900000000000001099'},'5':{'0':ids[4]}};
    const payload = () => ({mappings,invalid_role_ordinals:Object.entries(mappings).filter(([,scopes])=>Object.values(scopes).some(id=>!roleNames[id])).map(([ordinal])=>Number(ordinal)),allows_alliance:[1,3,5],requiresSettings:{},discord_role_names:roleNames});
    let admin = true;
    let conflictNextRemoval = false;
    const mutations = [];
    const policyRules = new Map([[ids[0], new Set([ids[1],ids[5]])], [ids[3], new Set([ids[4]])]]);
    const policyMutations = [];
    let inheritedPolicy = false;
    let rejectPolicy = false;
    const previews = [];
    const assigned = new Set();
    const enrich = (name,args,original) => {
        if(name==='session' && original?.guild==='900000000000000101') return {...original,guild_alliances:[91001,91002],guild_alliances_names:['Copper Coast','Harbor Council']};
        if(name==='list_role_aliases') return payload();
        if(name==='table' && args.type==='GuildSetting' && admin && original?.cells) {
            const raw = [...policyRules].map(([key,targets])=>'<@&'+key+'>:'+ [...targets].map(id=>'<@&'+id+'>').join(',')).join('\n');
            const readable = [...policyRules].map(([key,targets])=>roleNames[key]+':'+ [...targets].map(id=>roleNames[id]).join(',')).join('\n');
            return {...original, cells:original.cells.map((row,i)=>i>0&&row[0]==='ASSIGNABLE_ROLES'?
                row.map((cell,j)=>j===5?readable:j===6?(inheritedPolicy?null:raw):j===11?raw:cell):row)};
        }
        if(name==='table' && args.type==='DBNation' && args.selection_str==='92001') return {cells:[['id','name'],[92001,'Copper Coast Nation']]};
        if(name==='list_autorole_roles') return {alliance_roles:[],city_roles:[
            {role_id:ids[6],range_start:1,range_end:10,duplicate_key:true},
            {role_id:ids[7],range_start:1,range_end:10,duplicate_key:true}
        ],tax_roles:[{role_id:ids[8],money_rate:25,rss_rate:25,duplicate_key:false}]};
        if(name==='autorole' || name==='autoroleall'){
            assert(admin);
            const force=args.force==='true';
            const all=name==='autoroleall';
            assert(all ? !args.member : ['900000000000000201','900000000000000202'].includes(args.member));
            previews.push({ endpoint:name, ...args });
            const row=(id,username)=> {
                const already=assigned.has(id);
                const added=force && !already;
                if(added) assigned.add(id);
                return {user_id:id, username,display_name:username,alliance_id:91001,nation_id:92001,
                    create_roles:[],add_roles:already?[]:[mappings[1]['91001'] ?? ids[1]],remove_roles:[],
                    added_roles:added?[mappings[1]['91001'] ?? ids[1]]:[],removed_roles:[],
                    nickname:username==='Mira'?'Mira of Copper':undefined,
                    issues:[],execution_issues:force && username==='Mira'?[{type:'SET_NICKNAME_FAILED',detail:'Bot role is below this member'}]:[],clear_nickname:false,cleared_nickname:false};
            };
            const common={role_names:roleNames,create_roles:[],rename_roles:{},created_roles:[],renamed_roles:{},execution_issues:[]};
            return all ? {...common,results:[row('900000000000000201','Mira'),row('900000000000000202','Rowan')],masked_non_members:[]} :
                {...common,result:row(args.member,args.member.endsWith('201')?'Mira':'Rowan')};
        }
        if(name==='permission' && ['role setalias','role autorole','role autoassign','self create','role removeassignablerole'].includes(args.command)) return {success:admin,message:admin?'':'Admin required'};
        if(name==='input_options' && args.type==='Role') return {size:ids.length,key_string:ids,text:ids.map(id=>roleNames[id]),color:ids.map(()=> '#7289DA')};
        if(name==='input_options' && args.type==='Member') return {size:2,key_string:['900000000000000201','900000000000000202'],text:['Mira','Rowan']};
        return original;
    };
    const framed = value => { const body=pack(value),head=Buffer.alloc(4);head.writeUInt32BE(body.length);return Buffer.concat([head,body]); };
    await ctx.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin) return route.abort('blockedbyclient');
        const name=decodeURIComponent(url.pathname.split('/').at(-1));
        if(url.pathname.startsWith('/sse/') && ['self create','role removeassignablerole'].includes(name)){
            const args=Object.fromEntries(url.searchParams), targets=args.assignableRoles.split(',');
            assert(admin && !inheritedPolicy && ids.includes(args.requireRole) && targets.every(id=>ids.includes(id)));
            policyMutations.push({name,...args});
            if(rejectPolicy){rejectPolicy=false;return route.fulfill({status:200,contentType:'application/x-msgpack',body:framed({success:false,error:'Permission denied by Locutus'})});}
            if(name==='self create'){
                if(!policyRules.has(args.requireRole)) policyRules.set(args.requireRole,new Set());
                targets.forEach(id=>policyRules.get(args.requireRole).add(id));
            }else{
                const current=policyRules.get(args.requireRole);
                assert(current && targets.every(id=>current.has(id)));
                targets.forEach(id=>current.delete(id));
                if(!current.size) policyRules.delete(args.requireRole);
            }
            return route.fulfill({status:200,contentType:'application/x-msgpack',body:framed({content:name==='self create'?'Rule added.':'Rule removed.'})});
        }
        if(url.pathname.startsWith('/sse/') && name==='role setalias'){
            const args=Object.fromEntries(url.searchParams);
            mutations.push(args);
            assert(admin);
            const ord=({REGISTERED:0,MEMBER:1,MILCOM:3,ECON:5})[args.locutusRole];
            assert.notEqual(ord,undefined);
            const scope=args.alliance??'0';
            if(args.removeRole==='true'){
                assert(!args.discordRole);
                if(args.alliance) delete mappings[ord][scope]; else delete mappings[ord];
            }else{
                assert(roleNames[args.discordRole]);
                (mappings[ord]??={})[scope]=args.discordRole;
            }
            return route.fulfill({status:200,contentType:'application/x-msgpack',body:framed({content:args.removeRole?'Removed role alias for '+args.locutusRole:'Added role alias: '+args.locutusRole.toLowerCase()+' to '+roleNames[args.discordRole]})});
        }
        if(url.pathname.startsWith('/api/') && route.request().method()==='POST'){
            const params=new URLSearchParams(route.request().postData()??'');
            if(name==='remove_role_alias'){
                const args=Object.fromEntries(params);
                mutations.push(args);
                assert(admin);
                const ord=({REGISTERED:0,MEMBER:1,MILCOM:3,ECON:5})[args.locutusRole];
                assert.notEqual(ord,undefined);
                if(conflictNextRemoval){
                    conflictNextRemoval=false;
                    mappings[ord][args.scope]=ids[5];
                }
                const match=mappings[ord]?.[args.scope]===args.expectedRoleId;
                if(match) delete mappings[ord][args.scope];
                const response={success:match,message:match?'Role alias mapping removed.':'The mapping changed or no longer exists. Refresh and review it before removing.'};
                return route.fulfill({status:200,contentType:'application/msgpack',body:pack(response)});
            }
            const response=await route.fetch({maxRedirects:0});
            if(!response.ok()) return route.fulfill({response});
            const original=unpack(await response.body());
            let updated;
            if(name==='query'){
                const entries=JSON.parse(params.get('queries'));
                updated={...original,results:entries.map(([ep,args],i)=>enrich(ep,args,original.results[i]))};
            }else updated=enrich(name,Object.fromEntries(params),original);
            return route.fulfill({status:200,contentType:'application/msgpack',body:pack(updated)});
        }
        return route.continue();
    });
    await ctx.routeWebSocket('**/*',route=>{if(route.url().startsWith('ws://127.0.0.1:'+port+'/'))route.connectToServer();else route.close();});
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const narrow = async () => { await page.setViewportSize({width:390,height:844}); await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1}); };
    const wide = async () => { await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false}); await page.setViewportSize({width:1440,height:900}); };
    page.setDefaultTimeout(45000);
    page.on('pageerror',e=>console.error('[page error]',e.message));
    page.on('response',r=>{if(r.status()>=400 && !r.url().includes('/api/'))console.error('[HTTP]',r.status(),r.url().slice(0,200));});
    const shot=async name=>{await page.waitForTimeout(180);return page.screenshot({path:join(dir,name+'.png'),animations:'disabled'});};
    const reset=async (profile) => {
        await page.goto(origin+'/__lab');
        await page.getByRole('button',{name:profile==='officer'?/Rowan/:/Mira/}).click();
        await page.waitForURL('**/#/home');
        await page.getByRole('heading', {name:'Locutus',exact:true}).waitFor();
        const link=page.getByRole('link',{name:'Roles',exact:true}).first();
        if(!await link.isVisible()){
            const nav=page.getByRole('button',{name:'Server',exact:true}).first();
            if(await nav.isVisible()) await nav.click();
        }
        if(await link.isVisible()) await link.click();
        else {
            console.log('Normal server navigation unavailable in current shared shell; using real route.');
            await page.goto(origin+'/#/roles');
        }
        await page.getByRole('heading',{name:'Role aliases',exact:true}).waitFor();
        await page.getByRole('button',{name:/MEMBER · Global · Members/}).waitFor();
    };
    await reset('officer');
    await shot('01-desktop');
    assert.equal(await page.evaluate(() => matchMedia('(pointer: fine)').matches), true);
    const policy = page.locator('[id="roles.self-assignable"]');
    await policy.getByRole('button',{name:'@Members rule for @Verified'}).waitFor();
    await shot('01a-self-role-policy');
    await policy.getByRole('button',{name:'@Coastal Guard rule for @War Council'}).click();
    await page.getByRole('menuitem',{name:'Remove rule…'}).click();
    await policy.getByRole('button',{name:'Confirm removal'}).click();
    await policy.getByText('Rule removed.',{exact:true}).waitFor();
    await policy.getByRole('button',{name:'Done'}).waitFor();
    assert.deepEqual(policyMutations.at(-1),{name:'role removeassignablerole',requireRole:ids[3],assignableRoles:ids[4]});
    assert(!policyRules.has(ids[3]));
    assert.equal(await policy.getByRole('button',{name:'@Coastal Guard rule for @War Council'}).count(),0);
    await policy.getByRole('button',{name:'@Members rule for @Verified'}).waitFor();
    await policy.getByRole('button',{name:'Done'}).click();
    await policy.getByRole('button',{name:'@Training members rule for @Verified'}).click();
    await page.getByRole('menuitem',{name:'Remove rule…'}).click();
    await policy.getByRole('button',{name:'Confirm removal'}).click();
    await policy.getByText('Rule removed.',{exact:true}).waitFor();
    await policy.getByRole('button',{name:'Done'}).waitFor();
    assert.deepEqual(policyMutations.at(-1),{name:'role removeassignablerole',requireRole:ids[0],assignableRoles:ids[5]});
    assert.equal(await policy.getByRole('button',{name:'@Training members rule for @Verified'}).count(),0);
    await policy.getByRole('button',{name:'Done'}).click();
    await narrow();
    await policy.getByRole('button',{name:'Add assignable roles for @Verified'}).click();
    const chooser = policy.getByRole('combobox').last();
    await chooser.click();
    await chooser.fill('Copper recruits');
    await page.getByText('Copper recruits',{exact:true}).last().click();
    await policy.getByRole('button',{name:'Review rule'}).click();
    await shot('01b-self-role-narrow-review');
    await policy.getByRole('button',{name:'Confirm add'}).click();
    await policy.getByText('Rule added.',{exact:true}).waitFor();
    await policy.getByRole('button',{name:'Done'}).waitFor();
    assert.deepEqual(policyMutations.at(-1),{name:'self create', requireRole:ids[0], assignableRoles:ids[2]});
    await policy.getByRole('button',{name:'@Copper recruits rule for @Verified'}).waitFor();
    await shot('01c-self-role-readback');
    await policy.getByRole('button',{name:'Done'}).click();
    await wide();
    // Create a new required-role group, using both shared selectors and more than one target.
    await policy.getByRole('button',{name:'Add rule',exact:true}).click();
    const pickPolicyRole = async (input,name)=>{
        await input.click(); await input.fill(name); await page.getByText(name,{exact:true}).last().click();
    };
    await pickPolicyRole(policy.getByRole('combobox').first(),'Training members');
    await pickPolicyRole(policy.getByRole('combobox').last(),'Verified');
    await pickPolicyRole(policy.getByRole('combobox').last(),'Copper recruits');
    await policy.getByRole('button',{name:'Review rule'}).click();
    await policy.getByRole('button',{name:'Confirm add'}).click();
    await policy.getByText('Rule added.',{exact:true}).waitFor();
    await policy.getByRole('button',{name:'Done'}).waitFor();
    assert.equal(policyMutations.at(-1).requireRole,ids[5]);
    assert.deepEqual(new Set(policyMutations.at(-1).assignableRoles.split(',')),new Set([ids[0],ids[2]]));
    await policy.getByRole('button',{name:'@Verified rule for @Training members'}).waitFor();
    await policy.getByRole('button',{name:'Done'}).click();
    // If another administrator changes the policy before review is applied, do not submit it.
    await policy.getByRole('button',{name:'@Verified rule for @Training members'}).click();
    await page.getByRole('menuitem',{name:'Remove rule…'}).click();
    const priorCount=policyMutations.length;
    policyRules.get(ids[5]).delete(ids[0]);
    await policy.getByRole('button',{name:'Confirm removal'}).click();
    await policy.getByText('Rules or server roles changed. Refresh and review again.').waitFor();
    assert.equal(policyMutations.length,priorCount);
    await policy.getByRole('button',{name:'Cancel',exact:true}).click();
    // A rejected write must keep the rule and show the actual rejection.
    await policy.getByRole('button',{name:'@Copper recruits rule for @Verified'}).click();
    await page.getByRole('menuitem',{name:'Remove rule…'}).click();
    rejectPolicy=true;
    await policy.getByRole('button',{name:'Confirm removal'}).click();
    await policy.getByText('Permission denied by Locutus',{exact:true}).waitFor();
    await policy.getByRole('button',{name:'Done'}).waitFor();
    await policy.getByRole('button',{name:'@Copper recruits rule for @Verified'}).waitFor();
    await policy.getByRole('button',{name:'Done'}).click();
    // Clear all remaining edges using the same individual action. Empty is still a local policy.
    for(const [required,target] of [[ids[0],ids[1]],[ids[0],ids[2]],[ids[5],ids[2]]]){
        await policy.getByRole('button',{name:'@'+roleNames[target]+' rule for @'+roleNames[required]}).click();
        await page.getByRole('menuitem',{name:'Remove rule…'}).click();
        await policy.getByRole('button',{name:'Confirm removal'}).click();
        await policy.getByText('Rule removed.',{exact:true}).waitFor();
        await policy.getByRole('button',{name:'Done'}).click();
    }
    assert.equal(policyRules.size,0);
    await policy.getByText('No self-role rules configured.',{exact:true}).waitFor();
    assert(await policy.getByRole('button',{name:'Add rule',exact:true}).isEnabled());
    await shot('01d-self-role-empty');
    // A freshly configured rule can follow the empty state.
    await policy.getByRole('button',{name:'Add rule',exact:true}).click();
    await pickPolicyRole(policy.getByRole('combobox').first(),'Verified');
    await pickPolicyRole(policy.getByRole('combobox').last(),'Members');
    await policy.getByRole('button',{name:'Review rule'}).click();
    await policy.getByRole('button',{name:'Confirm add'}).click();
    await policy.getByText('Rule added.',{exact:true}).waitFor();
    await policy.getByRole('button',{name:'Done'}).click();
    await policy.getByRole('button',{name:'@Members rule for @Verified'}).waitFor();
    inheritedPolicy=true;
    await policy.getByRole('button',{name:'Refresh self-role rules'}).click();
    await policy.getByText('Inherited policy. Edit it in the source server.').waitFor();
    assert(await policy.getByRole('button',{name:'Add rule',exact:true}).isDisabled());
    inheritedPolicy=false;
    await policy.getByRole('button',{name:'Refresh self-role rules'}).click();
    await policy.getByRole('button',{name:'Add rule',exact:true}).waitFor();
    const filter = page.getByLabel('Filter role aliases');
    await filter.selectOption('mapped');
    assert.equal(await page.locator('[id="roles.aliases"]').getByRole('option').filter({has:page.getByText('MEMBER',{exact:true})}).count(),1);
    assert.equal(await page.locator('[id="roles.aliases"]').getByText('ECON_STAFF',{exact:true}).count(),0);
    await filter.selectOption('invalid');
    await page.getByRole('button',{name:/Edit MILCOM · Harbor Council/}).waitFor();
    assert.equal(await page.getByRole('button',{name:/Edit MEMBER · Global/}).count(),0);
    await filter.selectOption('all');
    await page.getByRole('button',{name:'MEMBER help',exact:true}).click();
    await page.getByRole('dialog',{name:'MEMBER help'}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog',{name:'MEMBER help'}).waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'MEMBER help');
    const repair=page.locator('[id="roles.autorole"]');
    // Ordinary entry: member repair is directly available, not only from an alias dialog.
    const ordinaryMemberInput = repair.getByRole('combobox',{name:'Search...'});
    await ordinaryMemberInput.click();
    await ordinaryMemberInput.fill('Rowan');
    await page.getByText('Rowan',{exact:true}).last().click();
    await repair.getByRole('button',{name:'Preview member',exact:true}).click();
    await repair.getByText('Proposed changes',{exact:true}).waitFor();
    assert.deepEqual(previews.at(-1),{endpoint:'autorole',member:'900000000000000202'});
    await repair.getByRole('button',{name:/Clear selected option/}).click();
    const searchInput=page.getByPlaceholder("Search aliases and roles");
    await searchInput.fill('training');
    await searchInput.fill('member');
    await shot('02-search');
    const managedCities = page.locator('[id="roles.managed.city"]');
    await managedCities.getByText('@c1-10',{exact:true}).waitFor();
    await managedCities.getByText('@c1-10 duplicate',{exact:true}).waitFor();
    assert.equal(await managedCities.getByRole('button',{name:'Delete one…'}).count(),1);
    await managedCities.getByRole('button',{name:'Delete one…'}).click();
    await managedCities.getByRole('button',{name:'Confirm delete one'}).waitFor();
    await managedCities.getByRole('button',{name:'Cancel',exact:true}).click();
    await managedCities.locator('summary').click();
    await managedCities.locator('details[open] input').first().waitFor();
    await managedCities.locator('summary').click();
    await shot('02b-managed');
    await page.getByRole('button',{name:/Edit MEMBER · Global · Members/}).click();
    let dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Remove…',exact:true}).click();
    await dialog.getByText(/Remove @Members from MEMBER · Global/).waitFor();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await shot('03-mapping-global');
    await page.keyboard.press('Escape');
    await searchInput.fill('Copper recruits');
    await searchInput.press('Enter');
    dialog=page.getByRole('dialog');
    await dialog.getByText('Copper Coast',{exact:true}).waitFor();
    await dialog.getByText('@Copper recruits',{exact:true}).waitFor();
    await shot('03b-keyboard-scoped');
    const choose=async (name)=>{
        const input=dialog.getByRole('combobox').last();
        await input.click();
        await input.fill(name);
        await page.getByText(name,{exact:true}).last().click();
    };
    await choose('Training members');
    await shot('04-replace-review');
    await dialog.getByRole('button',{name:'Replace mapping',exact:true}).click();
    await dialog.getByText(/Added role alias/).waitFor();
    await dialog.getByText(/Current mapping:/).waitFor();
    assert.equal(mappings[1]['91001'],ids[5]);
    assert.deepEqual(mutations.at(-1),{locutusRole:'MEMBER',alliance:'91001',discordRole:ids[5]});
    await shot('05-replacement-result');
    await dialog.getByRole('button',{name:/Preview a member/}).click();
    const memberInput=dialog.getByRole('combobox').last();
    await memberInput.fill('Mira');
    await page.getByText('Mira',{exact:true}).last().click();
    await dialog.getByRole('button',{name:'Preview member',exact:true}).click();
    await repair.getByText('Proposed changes',{exact:true}).waitFor();
    await repair.getByText('@Training members',{exact:true}).waitFor();
    await repair.getByText('Mira of Copper',{exact:true}).waitFor();
    assert.deepEqual(previews.at(-1),{endpoint:'autorole',member:'900000000000000201'});
    assert.equal(mutations.length,1);
    await shot('05b-preview-result');
    await repair.getByRole('button',{name:'Apply to member',exact:true}).click();
    await repair.getByText('Application result',{exact:true}).waitFor();
    await repair.getByText('Applied',{exact:true}).waitFor();
    await repair.getByText('Not confirmed',{exact:true}).waitFor();
    await repair.getByText(/Bot role is below this member/).waitFor();
    assert.deepEqual(previews.at(-1),{endpoint:'autorole',member:'900000000000000201',force:'true'});
    await shot('05c-partial-application');
    await repair.getByRole('button',{name:'Check again',exact:true}).click();
    await repair.getByText('Remaining changes',{exact:true}).waitFor();
    assert.equal(await repair.getByText('@Training members',{exact:true}).first().isVisible(),false);
    await repair.locator('table:visible').getByText('Mira of Copper',{exact:true}).waitFor();
    await narrow();
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
    await shot('05f-member-narrow');
    await wide();
    await repair.getByLabel('Autorole scope').selectOption('guild');
    await repair.getByRole('button',{name:'Preview all',exact:true}).click();
    await repair.getByText('Proposed changes',{exact:true}).waitFor();
    await repair.getByRole('button',{name:/Inspect Add role @Training members members/}).click();
    await repair.getByRole('button',{name:'Check member',exact:true}).first().waitFor();
    await shot('05d-guild-preview');
    await repair.getByRole('button',{name:'Check member',exact:true}).first().click();
    await repair.getByText('Proposed changes',{exact:true}).waitFor();
    assert.deepEqual(previews.at(-1),{endpoint:'autorole',member:'900000000000000202'});
    await repair.getByLabel('Autorole scope').selectOption('guild');
    await repair.getByRole('button',{name:'Check member',exact:true}).first().waitFor();
    await repair.getByRole('button',{name:'Apply to whole server…',exact:true}).click();
    assert.equal(previews.at(-1).force,undefined);
    await repair.getByRole('button',{name:'Confirm server-wide apply'}).click();
    await repair.getByText('Application result',{exact:true}).waitFor();
    assert.deepEqual(previews.at(-1),{endpoint:'autoroleall',force:'true'});
    await shot('05e-guild-application');

    await searchInput.fill('member');
    await page.getByRole('button',{name:/Edit MEMBER · Copper Coast · Training members/}).click();
    dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Remove…',exact:true}).click();
    await dialog.getByRole('button',{name:'Confirm removal'}).click();
    await dialog.getByText('Role alias mapping removed.',{exact:true}).waitFor();
    await dialog.getByText(/Current mapping:/).waitFor();
    assert.equal(mappings[1]['91001'],undefined);
    assert.equal(mappings[1]['0'],ids[1]);
    assert.deepEqual(mutations.at(-1),{locutusRole:'MEMBER',scope:'91001',expectedRoleId:ids[5]});
    await dialog.getByRole('button',{name:'Done'}).click();
    await narrow();
    await searchInput.fill('member');
    await shot('06-narrow');
    const memberRow=page.getByRole('option').filter({has:page.getByText('MEMBER',{exact:true})});
    await memberRow.getByRole('button',{name:'Add scope'}).click();
    dialog=page.getByRole('dialog');
    assert.equal(await dialog.getByLabel('Scope').inputValue(),'');
    assert(await dialog.getByRole('button',{name:'Map role',exact:true}).isDisabled());
    await shot('06b-narrow-scope');
    await dialog.getByLabel('Scope').selectOption('91002');
    await choose('Coastal Guard');
    await dialog.getByRole('button',{name:'Map role',exact:true}).click();
    await dialog.getByText(/Current mapping:/).waitFor();
    assert.equal(mappings[1]['91002'],ids[4]);
    await shot('07-narrow-result');
    await dialog.getByRole('button',{name:'Done'}).click();
    await wide();
    await searchInput.fill('milcom');
    await page.getByRole('button',{name:/Edit MILCOM · Global · War Council/}).click();
    dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Remove…',exact:true}).click();
    await shot('08-global-removal-review');
    await dialog.getByRole('button',{name:'Confirm removal'}).click();
    await dialog.getByText('Role alias mapping removed.',{exact:true}).waitFor();
    await dialog.getByText(/Current mapping:/).waitFor();
    assert.equal(mappings[3]['0'],undefined);
    assert.equal(mappings[3]['91002'],'900000000000001099');
    assert.deepEqual(mutations.at(-1),{locutusRole:'MILCOM',scope:'0',expectedRoleId:ids[3]});
    await shot('09-global-removal-readback');
    await dialog.getByRole('button',{name:'Done'}).click();

    await page.getByRole('button',{name:/Edit MILCOM · Harbor Council · 900000000000001099/}).click();
    dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Remove…',exact:true}).click();
    await dialog.getByRole('button',{name:'Confirm removal'}).click();
    await dialog.getByText('Role alias mapping removed.',{exact:true}).waitFor();
    await dialog.getByText(/Current mapping:/).waitFor();
    assert.equal(mappings[3]['91002'],undefined);
    assert.deepEqual(mutations.at(-1),{locutusRole:'MILCOM',scope:'91002',expectedRoleId:'900000000000001099'});
    await shot('10-missing-role-readback');
    await dialog.getByRole('button',{name:'Done'}).click();

    await searchInput.fill('econ');
    await page.getByRole('button',{name:/Edit ECON · Global · Coastal Guard/}).click();
    dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Remove…',exact:true}).click();
    conflictNextRemoval=true;
    await dialog.getByRole('button',{name:'Confirm removal'}).click();
    await dialog.getByText(/The mapping changed or no longer exists/).waitFor();
    await dialog.getByText(/Current mapping:/).waitFor();
    assert.equal(mappings[5]['0'],ids[5]);
    await shot('11-conflict-readback');
    await dialog.getByRole('button',{name:'Done'}).click();
    admin=false;
    await reset('member');
    assert.equal(await policy.count(),0);
    assert.equal(await page.getByRole('button',{name:/Edit MEMBER/}).count(),0);
    assert(await repair.getByRole('button',{name:'Preview member',exact:true}).isDisabled());
    await repair.getByLabel('Autorole scope').selectOption('guild');
    assert(await repair.getByRole('button',{name:'Preview all',exact:true}).isDisabled());
    await page.getByRole('button',{name:/Inspect MEMBER · Global · Members/}).click();
    assert.equal(await page.getByRole('dialog').getByRole('button',{name:'Replace mapping'}).count(),0);
    console.log('PASS self-role policy exact add/remove/final-group/empty/recreate/readback/rejection/inherited/permissions; scoped replacement, readback, member preview/application/readback, whole-guild confirmation, exact alliance/global/deleted-role removal, stale rejection, narrow add, read-only. Captures: '+dir);
} catch(error) {
    console.error(error);
    const page=browser?.contexts()[0]?.pages()[0];
    if(page) { await page.screenshot({path:join(dir,'failure.png')}).catch(()=>{}); console.error('URL:',page.url(),(await page.locator('body').innerText()).slice(0,5000)); }
    process.exitCode=1;
}finally{await browser?.close();await server.close();}
