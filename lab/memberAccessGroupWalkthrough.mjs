import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { startLabServer } from "./server.mjs";

process.env.LC_LAB_MEMBER_ACCESS = "1";
const runDir = join("test-results","member-access-group-"+Date.now());
await mkdir(runDir,{recursive:true});
console.log("Member access group captures:",runDir);
const lab = await startLabServer();
const browser = await chromium.launch({ headless:true,args:["--disable-background-networking","--no-pings","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
try {
    for (const touch of [false,true]) {
        const context = await browser.newContext({ viewport:touch?{width:390,height:844}:{width:1440,height:900},hasTouch:touch,serviceWorkers:"block" });
        await context.route("**/*",route=>new URL(route.request().url()).origin===lab.origin?route.continue():route.abort());
        await context.routeWebSocket("**/*",route=>route.url().startsWith("ws://127.0.0.1:"+lab.port+"/")?route.connectToServer():route.close());
        const reset = await context.request.post(lab.origin+"/__lab/select",{form:{profile:"officer"},maxRedirects:0});
        assert.equal(reset.status(),303);
        const page = await context.newPage();
        page.setDefaultTimeout(25000);
        page.on("pageerror",error=>console.error("[page]",error.message));
        page.on("console",message=>{if(message.type()==="error")console.error("[browser]",message.text().slice(0,500));});
        page.on("response",response=>{if(response.status()>=400&&new URL(response.url()).origin===lab.origin) console.error("[http]",response.status(),new URL(response.url()).pathname);});
        const masks=[];
        page.on("request",req=>{if(decodeURIComponent(new URL(req.url()).pathname).endsWith("/sse/role mask"))masks.push(new URL(req.url()).searchParams);});
        const shot=name=>page.screenshot({path:join(runDir,(touch?"touch-":"desktop-")+name+".png")});
        try {
            await page.goto(lab.origin+"/lab/memberAccessGroupPreview.html");
            const access=page.getByRole("button",{name:"Discord roles",exact:true});
            await access.waitFor({timeout:65000});
            await access.click();
            const modal=page.getByRole("dialog",{name:"3 selected · Discord roles"});
            const row=name=>modal.getByRole("row").filter({has:page.getByRole("link",{name,exact:true})});
            await row("Alder Reach").getByRole("link",{name:"Mira",exact:true}).waitFor();
            await row("Northglass").getByRole("link",{name:"Rowan",exact:true}).waitFor();
            await row("Fern Crossing").getByText("Not registered",{exact:true}).waitFor();
            const picker=modal.getByRole("group",{name:"Discord role"}).getByRole("combobox");
            await picker.fill("Alliance member");
            await page.getByRole("option",{name:"Alliance member",exact:true}).click();
            await row("Alder Reach").getByText("Absent",{exact:true}).waitFor();
            await row("Northglass").getByText("Present",{exact:true}).waitFor();
            const review=modal.getByRole("button",{name:"Review",exact:true});
            assert.equal(await review.isDisabled(),true,"unregistered nation must not be silently omitted");
            await shot("selection");
            await modal.getByRole("checkbox",{name:"Include Fern Crossing",exact:true}).uncheck();
            await review.click();
            await modal.getByRole("button",{name:"Confirm add",exact:true}).waitFor();
            await shot("review");
            const send=page.waitForRequest(req=>decodeURIComponent(new URL(req.url()).pathname).endsWith("/sse/role mask"));
            await modal.getByRole("button",{name:"Confirm add",exact:true}).click();
            const args=new URL((await send).url()).searchParams;
            assert.equal(args.get("members"),"<@900000000000000201>|<@900000000000000202>");
            assert.equal(args.get("role"),"900000000000000401");
            assert.equal(args.get("value"),"true");
            assert.equal(args.get("toggleMaskFromOthers"),"false");
            await row("Alder Reach").getByText("Pending",{exact:true}).waitFor();
            await row("Northglass").getByText("Already present",{exact:true}).waitFor();
            await row("Fern Crossing").getByText("Excluded",{exact:true}).waitFor();
            await shot("mixed");
            await page.waitForTimeout(2700);
            await modal.getByRole("button",{name:"Check roles again",exact:true}).click();
            await row("Alder Reach").getByText("Added",{exact:true}).waitFor();
            await row("Northglass").getByText("Already present",{exact:true}).waitFor();
            assert.equal(masks.length,1,"readback must not write again");
            await shot("readback");

            // A fresh fixture account resets Discord state; exercise the same
            // single-member domain entry without changing the shared roster.
            const fresh = await context.request.post(lab.origin+"/__lab/select",{form:{profile:"officer"},maxRedirects:0});
            assert.equal(fresh.status(),303);
            await page.goto(lab.origin+"/lab/memberAccessGroupPreview.html");
            const singleAccess=page.getByRole("button",{name:"Discord access",exact:true});
            await singleAccess.waitFor({timeout:65000});
            await singleAccess.click();
            const single=page.getByRole("dialog",{name:"Alder Reach · Discord access",exact:true});
            await single.getByRole("link",{name:"Mira",exact:true}).waitFor();
            const singlePicker=single.getByRole("group",{name:"Discord role"}).getByRole("combobox");
            await singlePicker.fill("Alliance member");
            await page.getByRole("option",{name:"Alliance member",exact:true}).click();
            await single.getByText("Absent",{exact:true}).waitFor();
            await single.getByRole("button",{name:"Review",exact:true}).click();
            assert.ok(!(await single.innerText()).includes("900000000000000401"),"a unique name needs no visible role ID");
            await shot("single-review");
            const singleSend=page.waitForRequest(req=>decodeURIComponent(new URL(req.url()).pathname).endsWith("/sse/role mask"));
            await single.getByRole("button",{name:"Confirm add",exact:true}).click();
            const singleArgs=new URL((await singleSend).url()).searchParams;
            assert.equal(singleArgs.get("members"),"<@900000000000000201>");
            assert.equal(singleArgs.get("role"),"900000000000000401");
            assert.equal(singleArgs.get("value"),"true");
            assert.equal(singleArgs.get("toggleMaskFromOthers"),"false");
            await single.getByText("Pending",{exact:true}).waitFor();
            const singleReceipt=single.locator("details").filter({has:page.getByText("Command receipt",{exact:true})});
            const receiptText=singleReceipt.getByText("Mira: Added role to member",{exact:true});
            assert.equal(await receiptText.isVisible(),false);
            await shot("single-pending");
            await singleReceipt.getByText("Command receipt",{exact:true}).click();
            await receiptText.waitFor({state:"visible"});
            await singleReceipt.getByText("Command receipt",{exact:true}).click();
            await page.waitForTimeout(2700);
            await single.getByRole("button",{name:"Check role again",exact:true}).click();
            await single.getByText("Added",{exact:true}).waitFor();
            assert.equal(masks.length,2,"one group and one single mask; no writes on readback");
            await shot("single-readback");
        } catch(error) {
            await shot("failure");
            console.error((await page.locator("body").innerText()).slice(0,2400));
            throw error;
        } finally { await context.close(); }
    }
    console.log("PASS desktop and touch: exact group and single review, explicit exclusion, one mask each, pending/already, collapsed single receipt, readback; "+runDir);
} finally { await browser.close(); await lab.close(); }
