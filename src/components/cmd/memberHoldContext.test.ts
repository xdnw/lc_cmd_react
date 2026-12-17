import { describe, expect, it } from "vitest";
import { memberHeldFunds, holdDraftError, holdReviewBlock } from "./memberHoldContext";
import type { CommandActionResult, CommandMessage } from "./useCommandExecution";

const recipient = { id: 92001, name: "Alder Reach" };
const result = (frame: CommandMessage, status: CommandActionResult["status"] = "output"): CommandActionResult => ({
    status, raw: frame, messages: [frame],
});
const check = (title: string, description: string) => result({embeds:[{title,description}]});
const deposit = "**`#DEPOSIT`** worth $12,850,000\n```{MONEY=12,850,000}```\n";
const hold = "**[/escrow withdraw](https://locutus.link/command/escrow/withdraw):** worth: $75,000 expires: <t:1800000000:R>\n```{MONEY=75,000, FOOD=20}``` ";
const args = {nations:"nation:92001",amountBase:"{MONEY=1000,FOOD=5}",expireAfter:"2d"};

describe("inspected hold", () => {
    it("uses only the escrow section of an exact scoped deposit response", () => {
        expect(memberHeldFunds(check("Deposits for: Nation:Alder Reach",deposit+hold),recipient)?.amounts).toEqual({money:75000,food:20});
        expect(memberHeldFunds(check("Deposits for: Nation:Alder Reach",deposit+hold),recipient)?.expiry).toBe("<t:1800000000:R>");
        expect(memberHeldFunds(check("Deposits for: Nation:Alder Reach",deposit),recipient)?.amounts).toBeUndefined();
        expect(memberHeldFunds(check("Deposits for: Nation:Northglass",deposit+hold),recipient)).toBeUndefined();
        expect(memberHeldFunds(check("Deposits for: AA:Alder Reach",deposit+hold),recipient)).toBeUndefined();
        expect(memberHeldFunds(check("Deposits for: Nation:Alder Reach",deposit+hold.replace("FOOD=20","FOOD=oops")),recipient)).toBeUndefined();
        expect(memberHeldFunds(check("Deposits for: Nation:Alder Reach","Permission denied"),recipient)).toBeUndefined();
        expect(memberHeldFunds({...check("Deposits for: Nation:Alder Reach",deposit+hold),interruption:"aborted"},recipient)).toBeUndefined();
    });
    it("accepts only exact nonnegative maps, one bound nation, no initial force or calculated reserve", () => {
        expect(holdDraftError("add",recipient,undefined,args)).toBeUndefined();
        expect(holdDraftError("add",recipient,undefined,{...args,expireAfter:"timediff:172800000"})).toBeUndefined();
        for (const expireAfter of ["-2d","0s","timediff:0","tomorrow"]) expect(holdDraftError("add",recipient,undefined,{...args,expireAfter})).toBeTruthy();
        expect(holdDraftError("add",recipient,undefined,{...args,nations:"nation:92002"})).toBeTruthy();
        expect(holdDraftError("add",recipient,undefined,{...args,force:"true"})).toBeTruthy();
        expect(holdDraftError("add",recipient,undefined,{...args,subtractDeposits:"true"})).toBeTruthy();
        expect(holdDraftError("add",recipient,undefined,{...args,amountBase:"{MONEY=-1}"})).toBeTruthy();
        expect(holdDraftError("add",recipient,undefined,{nations:args.nations,amountBase:args.amountBase})).toBeUndefined();
        expect(holdDraftError("set",recipient,{MONEY:1000,FOOD:5},args)).toBeUndefined();
        expect(holdDraftError("set",recipient,{MONEY:1000,FOOD:5},{nations:args.nations,amountBase:args.amountBase})).toBeTruthy();
        expect(holdDraftError("set",recipient,{MONEY:1000,FOOD:5},{nations:args.nations,amountBase:"{MONEY=500}"})).toBeUndefined();
        expect(holdDraftError("set",recipient,{MONEY:1000},{nations:args.nations,amountBase:"{MONEY=0}"})).toBeUndefined();
    });
    it("validates the returned review recipient, resource map, command and expiry", () => {
        const review = (changed = {}, linkId=92001, amount="{MONEY=1,000, FOOD=5}", expiryText="Setting the expiry for all escrowed to <t:1800000000:R>") => result({
            embeds:[{title:"Add to Escrow to nation:92001",description:
                "[Alder Reach](<https://politicsandwar.com/nation/id="+linkId+">) | Copper Coast\n`NOT BLOCKADED`\n\nTotal adding to Escrow:\n`"+amount+"` worth: ~$100\n\n"+expiryText+"\n"}],
            buttons:[{label:"Confirm",cmd:JSON.stringify({...args,force:"true","":"escrow add",...changed})},{label:"Cancel",cmd:""}],
        },"action");
        expect(holdReviewBlock("add",recipient,review(),args)).toBeUndefined();
        const {expireAfter: _, ...noExpiry} = args;
        const unchanged = review({expireAfter:undefined},92001,"{MONEY=1,000, FOOD=5}","Expiry: unchanged");
        expect(holdReviewBlock("add",recipient,unchanged,noExpiry)).toBeUndefined();
        expect(holdReviewBlock("add",recipient,review({expireAfter:undefined}),noExpiry)).toBeTruthy();
        expect(holdReviewBlock("add",recipient,review({nations:"nation:92001,nation:92002"}),args)).toBeTruthy();
        expect(holdReviewBlock("add",recipient,review({expireAfter:"3d"}),args)).toBeTruthy();
        expect(holdReviewBlock("add",recipient,review({subtractStockpile:"true"}),args)).toBeTruthy();
        expect(holdReviewBlock("add",recipient,review({},92002),args)).toBeTruthy();
        expect(holdReviewBlock("add",recipient,review({},92001,"{MONEY=1000}"),args)).toBeTruthy();
    });
});
