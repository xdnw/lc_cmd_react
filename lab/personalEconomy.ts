import { guilds, self, findNation, scalar, assertArgs, grantTemplates as templates, type Args, type LabState, type LabNation } from "./fixtures";
import { wars } from "./nations";

// These are fixture-only command replies, not a grant eligibility/transfer emulator.
// The city's actual timer, domestic policy and active blockade come from the
// shared seeded nation facts. The quiet officer can use the high-city program.
const granted = new WeakSet<LabState>();
// Management fixtures are scoped to a resettable lab session, never the shared seed.
type MutableTemplate<T> = T extends {type: "CITY"} ? Omit<T, "disabled" | "min" | "max" | "name"> & {name: string; disabled: boolean; min: number; max: number} : Omit<T, "disabled" | "name"> & {name: string; disabled: boolean};
type Template = MutableTemplate<typeof templates[number]>;
const management = new WeakMap<LabState, Template[]>();
function stateTemplates(state: LabState): Template[] {
    let current = management.get(state);
    if (!current) {
        current = templates.map(t => ({...t}));
        if (process.env.LC_LAB_GRANT_MANAGEMENT === "1" && state.profile === "officer") {
            const labels = ["STARTER", "MEMBER", "VETERAN", "RESERVE", "RECOVERY"];
            for (const [i, label] of labels.entries()) for (const tpl of templates) {
                if (tpl.disabled) continue;
                const copy = {...tpl, name: label + "_" + tpl.name, disabled: i % 3 === 0};
                current.push(copy.type === "CITY" ? {...copy, min: 5 + 5*i, max: 10 + 5*i} : copy);
            }
        }
        management.set(state, current);
    }
    return current;
}
const managementReview = new WeakMap<LabState, string>();
type ResourceMap = Record<string, number>;
const warchestReceipts = new WeakMap<LabState, ResourceMap>();
const pending = new WeakMap<LabState, string>();
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const map = (resources: Record<string, number>) => "{" + Object.entries(resources).filter(([, n]) => n).map(([k,n]) => k + "=" + fmt(n)).join(", ") + "}";
const fence = (s: string) => "```" + s + "```";
const quote = (s: string | number) => "`" + s + "`";
const instructions = "Go to: https://politicsandwar.com/city/create/\nAnd buy city your next city";
const warchestInstructions = "Go to <https://politicsandwar.com/nation/military/> and purchase the desired units";
const directMode = "Transfer mode: direct (no escrow)";
const role = "900000000000000701";
let nextId = Date.now() * 1000 + 800000;
function embed(title: string, description: string, buttons: { label: string; cmd: string }[] = []) {
    return { id: ++nextId, timestamp: Date.now(), embeds: [{ title, description }], buttons };
}
function button(label: string, command: string, args: Args, behavior = "=") {
    return { label, cmd: behavior + JSON.stringify({ ...args, "": command }) };
}
function isOn(args: Args, key: string) {
    return /^(true|1)$/i.test(scalar(args, key) ?? "");
}
function home(state: LabState) { return state.guild === guilds[0].id; }

function stockpile(state: LabState, args: Args) {
    assertArgs(args, "nationOrAlliance");
    const target = findNation(scalar(args, "nationOrAlliance"));
    if (!home(state) || target.id !== self(state).id) {
        return [{ content: "You do not have permission to check that account's stockpile!" }];
    }
    // Keep the three common seeded stock values consistent with the deposit fixture.
    // Costs/values here are representative known fixture replies, not current prices.
    const money = 600000 + (granted.has(state) ? 42000000 : 0);
    const receipt = warchestReceipts.get(state) ?? {};
    const gasoline = receipt.GASOLINE ?? 0, munitions = receipt.MUNITIONS ?? 0;
    const stock = { MONEY: money, FOOD: 120, ...(gasoline ? { GASOLINE: gasoline } : {}), ...(munitions ? { MUNITIONS: munitions } : {}), STEEL: 2000 };
    const missing = { GASOLINE: Math.max(0, 2000 - gasoline), MUNITIONS: Math.max(0, 3000 - munitions) };
    const excess = { MONEY: money - 200000, FOOD: 20, STEEL: 500, GASOLINE: Math.max(0, gasoline - 2000), MUNITIONS: Math.max(0, munitions - 3000) };
    const table = "Resource   | Amount   \n-----------+-----------------+\n" +
        Object.entries(stock).map(([k,n]) => k.padEnd(10) + " | " + fmt(n).padEnd(17) + "\n").join("");
    const body = fence(table) + "\n**Total**: worth ~$" + fmt(money + 120 * 100 + 2000 * 3500 + gasoline * 3000 + munitions * 3200)
        + "\n" + fence(map(stock)) + " \n" + (Object.values(missing).some(Boolean) ? "Missing Warchest:\n" + fence(map(missing)) + "\n" : "")
        + "Excess Warchest:\n" + fence(map(excess)) + "\n";
    return [embed(target.nation + " stockpile", body)];
}
function list(state: LabState, args: Args) {
    assertArgs(args, "category", "listDisabled");
    const category = scalar(args, "category");
    if (category && !templates.some(t => t.type === category)) return [embed("No Templates Found", "No templates found for category: " + category)];
    if (!home(state)) return [embed("No Templates Found", "No templates found for all categories")];
    const groups = new Map<string, string[]>();
    for (const template of stateTemplates(state)) {
        if (category && category !== template.type) continue;
        if (template.disabled && !isOn(args, "listDisabled")) continue;
        const other = state.profile === "officer" && template.officerOther;
        const own = template.selfProfile === "both" || state.profile === template.selfProfile;
        const roleAccessible = other || own;
        const section = template.disabled && roleAccessible ? "Disabled" : !roleAccessible ? "No Access" :
            other ? "Grant Others" : "Grant Self";
        const lines = groups.get(section) ?? [];
        lines.push("- " + template.name + " | " + template.type + (process.env.LC_LAB_GRANT_MANAGEMENT === "1" && template.name.includes("VETERAN") ? " | #cities>=15,tax_id=receiver #expire=7d" : "") + (template.type === "CITY" ? " | c" + template.min + "-" + template.max : template.type === "WARCHEST" ? " | city=" + map(template.allowance) : template.type === "INFRA" || template.type === "LAND" ? " | @" + fmt(template.target) + " | new_cities=true" : template.type === "RAWS" ? " | " + template.target + "d" : " | " + template.target));
        groups.set(section, lines);
    }
    if (!groups.size) return [embed("No Templates Found", "No templates found for all categories")];
    const body = ["Grant Others", "Grant Self", "Disabled", "No Access"].filter(key => groups.has(key))
        .map(key => "### " + key + ":\n" + groups.get(key)!.join("\n") + "\n").join("");
    return [{ content: body + (!isOn(args, "listDisabled") && category !== "WARCHEST" ? "\n`1` disabled templates\nUse `listDisabled: True` to list them" : "") }];
}

type WarchestTemplate = Extract<Template, { type: "WARCHEST" }>;
const amountFor = (receiver: LabNation) => receiver.cities === 20 ? 42000000 : 18000000;
function requirements(state: LabState, tpl: Template, receiver: LabNation) {
    const errs = [];
    if (tpl.disabled) errs.push("Grant template must NOT be disabled: /grant_template enable");
    if (tpl.type === "CITY") {
        if (receiver.cities < tpl.min) errs.push("Nation must have at least " + tpl.min + " cities (inclusive)");
        if (receiver.cities >= tpl.max) errs.push("Nation must have below " + tpl.max + " cities");
        if (receiver.cityTurns > 0) errs.push("Nation must NOT have a city timer");
        if (receiver.domesticPolicy !== "MANIFEST_DESTINY") errs.push("Requires domestic policy to be `MANIFEST_DESTINY`");
        if (granted.has(state)) errs.push("Must NOT have received a city grant in past 10 days", "Must NOT have received a grant for that city");
    }
    if (wars.some(w => w.blockader && w.blockader !== receiver.id && (w.attacker === receiver.id || w.defender === receiver.id))) {
        errs.push("Nation must NOT be blockaded");
    }
    return errs;
}

// Only this fixture's two configured resources are accepted, in per-city units.
function requestedPerCity(tpl: WarchestTemplate, value?: string): ResourceMap {
    if (!value) return { ...tpl.allowance };
    if (!/^\{[^{}]*\}$/.test(value.trim())) throw new Error("Lab fixture: expected a per-city resource map");
    const result: ResourceMap = {};
    for (const pair of value.trim().slice(1,-1).split(",").filter(Boolean)) {
        const match = /^\s*([A-Za-z]+)\s*=\s*(\d+(?:\.\d+)?)\s*$/.exec(pair);
        if (!match) throw new Error("Lab fixture: expected key=amount");
        const key = match[1].toUpperCase(), amount = Number(match[2]);
        const maximum = (tpl.allowance as ResourceMap)[key];
        if (maximum === undefined || !Number.isFinite(amount) || amount < 0 || amount > maximum || key in result) throw new Error("Lab fixture: amount outside per-city allowance");
        result[key] = amount;
    }
    return result;
}
const amountMap = (state: LabState,tpl: Template,receiver: LabNation,requested?: ResourceMap,value?: string): ResourceMap => {
    if (tpl.type === "CITY") return { MONEY: amountFor(receiver) };
    if (tpl.type === "INFRA") return { MONEY: value === "2100" ? 1_800_000 : 3_200_000 };
    if (tpl.type === "LAND") return { MONEY: 2_400_000 };
    if (tpl.type === "PROJECT") return { MONEY: 10_000_000, STEEL: 1000, ALUMINUM: 750 };
    if (tpl.type === "RESEARCH") return { MONEY: 850_000, STEEL: 500 };
    if (tpl.type === "BUILD") return { MONEY: 600_000, STEEL: 150 };
    if (tpl.type === "RAWS") return { FOOD: 1200, URANIUM: 200 };
    if (tpl.type !== "WARCHEST") throw new Error("Unknown template type");
    const received = warchestReceipts.get(state) ?? {};
    // No expenditure/overdraw is seeded. The history and grant are nation totals,
    // whereas the template and reviewed request are per-city.
    return Object.fromEntries(Object.entries(requested ?? tpl.allowance).map(([key,value]) =>
        [key, Math.max(0, Math.min(receiver.cities * value, receiver.cities * (tpl.allowance as ResourceMap)[key] - (received[key] ?? 0)))]));
};
const requestText = (request: ResourceMap) => "{" + Object.entries(request).map(([key, value]) => key + "=" + value).join(",") + "}";
const hasNonzero = (resources: ResourceMap) => Object.values(resources).some(n => n > 0);
function templateBody(state: LabState, tpl: Template, receiver: LabNation, requested?: ResourceMap, value?: string) {
    const errs = requirements(state, tpl, receiver);
    const veteran = process.env.LC_LAB_GRANT_MANAGEMENT === "1" && tpl.name.includes("VETERAN");
    const terms = tpl.type === "CITY" ?
        "Min City: " + quote(tpl.min) + "\nMax City: " + quote(tpl.max) + "\n" : tpl.type === "WARCHEST" ?
        "Allowance per city: " + quote(map(tpl.allowance)) + "\nRequested per city: " + quote(map(requested ?? tpl.allowance)) + "\n" +
        "Track days: 30\nCost is the total across the receiver's cities, capped by their remaining tracked allowance.\n" + directMode + "\n" : tpl.type === "INFRA" || tpl.type === "LAND" ?
        "Tax account: `receiver`\nlevel: " + quote(tpl.target) + "\nOnly New Cities: `true`\n" + (value && value !== String(tpl.target) ? "Amount: " + quote(value) : "") :
        tpl.type === "PROJECT" ? "Project: " + quote(tpl.target) : tpl.type === "RESEARCH" ? "Research: " + quote(tpl.target) + " (from zero)" :
        tpl.type === "RAWS" ? "Days: " + quote(tpl.target) + "\nOverdraw Percentage: `20`\n" : "MMR: `5553`\n";
    return (tpl.disabled ? "Disabled: enable with /grant_template enable\n" : "") +
        "Name: " + quote(tpl.name) + "\nType: " + quote(tpl.type) + "\nAllowed: " + quote(veteran ? "#cities>=15" : "*") + "\n" + (veteran ? "Tax account: `receiver`\nAllow Expiry: `7d`\n" : "") + "Granter Other: <@&" + (tpl.officerOther ? role : "900000000000000704") + ">\n" +
        "Grant Self: <@&" + (tpl.selfProfile === "member" ? "900000000000000702" : tpl.selfProfile === "officer" ? "900000000000000703" : "900000000000000705") + ">\n" +
        terms + "Cost: " + quote(map(amountMap(state,tpl,receiver,requested,value))) + "\n" +
        (errs.length ? "Errors:\n- " + errs.join("\n- ") + "\n" : "") +
        "Instructions:\n>>> " + (tpl.type === "CITY" ? instructions : tpl.type === "WARCHEST" ? warchestInstructions : "Use the funded resources for " + tpl.type.toLowerCase() + " in P&W.") + "\n";
}
function templateAndReceiver(state: LabState, args: Args) {
    if (!home(state)) throw new Error("Lab fixture: no grant templates in this guild");
    const name = scalar(args, "template")?.toUpperCase();
    const tpl = stateTemplates(state).find(t => t.name === name);
    if (!tpl) throw new Error("Lab fixture: unknown grant template");
    const receiver = scalar(args,"receiver") ? findNation(scalar(args,"receiver")) : self(state);
    if (receiver.alliance_id !== guilds[0].alliance) throw new Error("Receiver is outside this alliance");
    if (receiver.id !== self(state).id && (state.profile !== "officer" || !tpl.officerOther)) throw new Error("You must have the role to send grants to other nations");
    const value = scalar(args,"value") || scalar(args,"customValue");
    if (tpl.type === "CITY" && value && value !== "1") throw new Error("Lab fixture: only next city is seeded");
    if ((tpl.type === "INFRA" || tpl.type === "LAND" || tpl.type === "RAWS") && (value ? Number(value) <= 0 || Number(value) > tpl.target : Boolean(scalar(args, 'receiver')))) throw new Error("Specify a valid target within the template limit");
    if ((tpl.type === "PROJECT" || tpl.type === "RESEARCH") && value) throw new Error("This template has a fixed target");
    if (tpl.type === "BUILD" && value) JSON.parse(value);
    const requested = tpl.type === "WARCHEST" ? requestedPerCity(tpl, value) : undefined;
    return { tpl, receiver, requested, value };
}
function info(state: LabState, args: Args) {
    assertArgs(args,"template","receiver","value","show_command");
    const name = scalar(args,"template")?.toUpperCase();
    const selected = stateTemplates(state).find(t => t.name === name);
    if (isOn(args,"show_command")) {
        if (!selected) throw new Error("Unknown template");
        const tpl = selected;
        const veteran = process.env.LC_LAB_GRANT_MANAGEMENT === "1" && tpl.name.includes("VETERAN");
        const base = tpl.type.toLowerCase() + " name: " + tpl.name + " allowedrecipients: " + (veteran ? "#cities>=15" : "*") +
            (veteran ? " usereceiverbracket: true expiretime: 7d" : "") +
            " econrole: <@&" + (tpl.officerOther ? role : "900000000000000704") + ">" +
            (tpl.name === "RECOVERY_INFRA_UP" ? "" : " selfrole: <@&" + (tpl.selfProfile === "member" ? "900000000000000702" : tpl.selfProfile === "officer" ? "900000000000000703" : "900000000000000705") + ">");
        const config = tpl.type === "CITY" ? " mincity: " + tpl.min + " maxcity: " + tpl.max : tpl.type === "WARCHEST" ?
            " allowancepercity: " + requestText(tpl.allowance) + " trackdays: 30" : tpl.type === "PROJECT" ? " project: " + tpl.target :
            tpl.type === "RAWS" ? " days: " + tpl.target + " overdrawpercent: 20" : tpl.type === "INFRA" || tpl.type === "LAND" ? " level: " + tpl.target + " onlynewcities: true" + (veteran ? "" : " usereceiverbracket: true") :
            tpl.type === "RESEARCH" ? " research: " + tpl.target : " mmr: 5553";
        return [{ content: "### Edit Command\n``/grant_template create " + base + config + "``" }];
    }
    const { tpl, receiver, requested, value } = templateAndReceiver(state,args);
    if (tpl.type === "BUILD" && !value && scalar(args,"receiver")) throw new Error("Missing parsed city build");
    return [embed(tpl.name, templateBody(state,tpl,receiver,requested,value), [
        button("Edit","grant_template info",{ ...args, show_command: "true" }),
    ])];
}
function send(state: LabState,args: Args) {
    assertArgs(args,"template","receiver","customValue","expire","decay","ignore","escrowMode","force");
    if (!scalar(args,"receiver")) throw new Error("Lab fixture: grant receiver required");
    const { tpl, receiver, requested, value } = templateAndReceiver(state,args);
    if (state.profile !== "officer" && tpl.selfProfile !== "both" && tpl.selfProfile !== state.profile) throw new Error("You must have the role to send grants to yourself");
    if (scalar(args,"escrowMode") && scalar(args,"escrowMode") !== "NEVER") throw new Error("Lab fixture: only direct grants are seeded");
    const key = tpl.name + ":" + receiver.id + (requested ? ":" + requestText(requested) : ":" + (value ?? ""));
    if (!isOn(args,"force")) {
        pending.set(state,key);
        const reviewedArgs = requested && !value ? { ...args, customValue: requestText(requested), force: "true" } : { ...args, force: "true" };
        const extra = requested ? "\nThe total is recalculated using current city count and tracked receipts on confirmation, within the reviewed per-city amounts." : "";
        return [embed("Send grant: " + tpl.name, templateBody(state,tpl,receiver,requested,value) + extra, [
            button("Confirm","grant_template send",reviewedArgs,""),
            { label:"Cancel",cmd:"" },
        ])];
    }
    if (pending.get(state) !== key) throw new Error("Lab fixture: no matching reviewed grant");
    pending.delete(state);
    const errs = requirements(state,tpl,receiver);
    if (errs.length) return [{ content: "Failed requirement (2): " + errs[0] }];
    const amount = amountMap(state,tpl,receiver,requested,value);
    if (!hasNonzero(amount)) return [{ content: "No warchest resources remain available for the requested per-city amounts." }];
    if (tpl.type === "CITY") {
        // One synthetic, confirmed city grant; no game purchases performed.
        granted.add(state);
    } else if (tpl.type === "WARCHEST") {
        const received = warchestReceipts.get(state) ?? {};
        warchestReceipts.set(state,Object.fromEntries(Object.keys(tpl.allowance).map(key => [key,(received[key] ?? 0)+(amount[key] ?? 0)])));
    }
    const worth = (amount.MONEY ?? 0) + (amount.GASOLINE ?? 0) * 3000 + (amount.MUNITIONS ?? 0) * 3200;
    return [embed(tpl.name + (tpl.type === "WARCHEST" ? " grant result for " : " grant sent to ") + receiver.nation,
        "\n**Status:** `SUCCESS`\n**To:** ["+receiver.nation+"](https://politicsandwar.com/nation/id="+receiver.id+") | [Copper Coast](https://politicsandwar.com/alliance/id="+receiver.alliance_id+")" +
        "\n**Amount:** "+quote(map(amount))+"\n - worth: "+quote("$"+fmt(worth)) +
        "\n**Note:** "+quote(tpl.type === "CITY" ? "#city="+(receiver.cities+1) : "#" + tpl.type.toLowerCase())+"\n**Response:** Successfully transferred funds\n"+(tpl.type === "CITY" ? instructions : tpl.type === "WARCHEST" ? warchestInstructions : "Use the funded resources for " + tpl.type.toLowerCase() + " in P&W."))];
}
function revenue(args: Args) {
    assertArgs(args, "nations", "includeUntaxable", "excludeNationBonus", "rad_index", "forceAtWar", "forceAtPeace", "includeWarCosts", "snapshotDate");
    const target = findNation(scalar(args, "nations"));
    if (isOn(args, "forceAtWar") && isOn(args, "forceAtPeace")) return [{error: "Cannot set both forceAtWar and forceAtPeace"}];
    // Source-shaped known returns. Deliberately positive converted total,
    // daily food/gas deficits and holdings distinct from deposits.
    const war = !!scalar(args, "includeWarCosts");
    const ownFixture = target.id === 92001;
    const city = ownFixture ? { MONEY: 2400000, FOOD: -20, STEEL: 80 } : { MONEY: 3200000, FOOD: 100, STEEL: 120 };
    const upkeep = { MONEY: -1200000, GASOLINE: -10 };
    const trade = 100000;
    const cost = { MONEY: 150000, MUNITIONS: -5 };
    const combined = { ...city, MONEY: city.MONEY + upkeep.MONEY + trade + (war ? cost.MONEY : 0), GASOLINE: upkeep.GASOLINE, ...(war ? { MUNITIONS: -5 } : {}) };
    return [{content: "Daily city revenue:" + fence(map(city)) + "Converted total: $" + fmt(ownFixture ? 2650000 : 3700000) +
        "\nMilitary upkeep:" + fence(map(upkeep)) + "\nTrade bonus: " + fence(fmt(trade)) +
        (war ? "\nWar cost: " + fence(map(cost)) : "") +
        "\nCombined Total:" + fence(map(combined)) + "Converted total: $" + fmt(ownFixture ? (war ? 1630000 : 1500000) : 2350000) +
        "\n" + (ownFixture ? "`warn: Revenue is not sustainable`" : "Equilibrium taxrate: `15%`")}];
}

function manage(state: LabState, name: string, args: Args) {
    if (state.profile !== "officer" || !home(state)) return [{error:"ECON role required"}];
    const rows = stateTemplates(state);
    const editing = name === "grant_template create city";
    const target = scalar(args, editing ? "name" : "template")?.toUpperCase();
    const index = rows.findIndex(t => t.name === target);
    const tpl = rows[index];
    if (!tpl) return [{error:"Unknown template"}];
    if (name === "grant_template enable" || name === "grant_template disable") {
        assertArgs(args,"template");
        tpl.disabled = name.endsWith("disable");
        return [{content:"The template: `" + tpl.name + "` has been " + (tpl.disabled ? "disabled." : "enabled.")}];
    }
    const reviewArgs = {...args};
    delete reviewArgs.force;
    const key = name + JSON.stringify(Object.entries(reviewArgs).sort());
    if (!isOn(args,"force")) {
        managementReview.set(state,key);
        return [embed((editing ? "Overwrite template: " : "Delete template: ") + tpl.name, "Name: " + quote(tpl.name),
            [button("Confirm", name, {...reviewArgs, force:"true"}, ""), {label:"Cancel",cmd:""}])];
    }
    if (managementReview.get(state) !== key) return [{error:"No matching review"}];
    managementReview.delete(state);
    if (editing && tpl.type === "CITY") {
        tpl.min = Number(scalar(args,"minCity"));
        tpl.max = Number(scalar(args,"maxCity"));
        tpl.disabled = true;
        return [{content:"Template `" + tpl.name + "` created disabled."}];
    }
    rows.splice(index, 1);
    return [{content:"The template: `" + tpl.name + "` has been deleted."}];
}

export function economyCommand(state: LabState,name: string,args: Args): object[] | undefined {
    switch (name.replaceAll("/"," ")) {
        case "nation stockpile": return stockpile(state,args);
        case "nation revenue": return revenue(args);
        case "grant_template list": return list(state,args);
        case "grant_template info": return info(state,args);
        case "grant_template send": return send(state,args);
        case "grant_template enable": case "grant_template disable": case "grant_template delete": case "grant_template create city": return manage(state,name.replaceAll("/"," "),args);
        default: return undefined;
    }
}
