// LAB only. User-scoped synthetic BankDB subscriptions; no delivery simulation.
import { guilds, nations, type Args, type LabState } from "./fixtures";

type Rule = { subject: string; name: string; direction: string; amount: number; expires: number };
const stored = new WeakMap<LabState, Map<string, Rule>>();
const scalar = (args: Args, key: string) => typeof args[key] === "string" ? args[key] as string : "";
function subject(value: string): { key: string; name: string; url: string } {
    if (value === "*") return { key: "*", name: "*", url: "*" };
    const match = /^(?:(nation|AA):|https:\/\/politicsandwar\.com\/(nation|alliance)\/id=)(\d+)$/i.exec(value);
    if (!match) throw new Error("Lab: expected individual nation/alliance");
    const nation = (match[1] ?? match[2]).toLowerCase() === "nation";
    const id = Number(match[3]);
    const name = nation ? nations.find(n => n.id === id)?.nation : guilds.find(g => g.alliance === id)?.allianceName;
    if (!name) throw new Error("Lab: unknown party");
    return { key: (nation ? "nation:" : "AA:") + id, name, url: "https://politicsandwar.com/" + (nation ? "nation" : "alliance") + "/id=" + id };
}

export function bankAlertCommand(state: LabState, path: string, args: Args): object[] | undefined {
    path = path.replaceAll("/", " ").toLowerCase();
    if (!["alerts bank subscribe", "alerts bank list", "alerts bank unsubscribe"].includes(path)) return undefined;
    if (state.guild !== guilds[0].id) return [{ content: "LARGE_TRANSFERS_CHANNEL is not configured in this server.", success: false }];
    let rules = stored.get(state);
    if (!rules) stored.set(state, rules = new Map());
    for (const [key, rule] of rules) if (rule.expires <= Date.now()) rules.delete(key);
    if (path.endsWith("list")) {
        if (Object.keys(args).length) throw new Error("Lab: list takes no arguments");
        if (!rules.size) return [{ content: "No subscriptions. Subscribe to get alerts using /alerts bank subscribe", success: true }];
        return [...rules.values()].map((rule, i) => {
            const item = subject(rule.subject);
            return { id: "bank-sub-" + i, embeds: [{ title: (item.key === "*" ? "*" : "[" + rule.name + "](" + item.url + ")") +
                " " + (rule.direction === "receive" ? "received" : "deposited") + " > " + rule.amount.toLocaleString("en-US"),
                description: "Expires " + new Date(rule.expires).toISOString().slice(0,19).replace("T", " ") + " (UTC)" }],
                buttons: [{ label: "Unsubscribe", cmd: "=" + JSON.stringify({ "": "alerts bank unsubscribe", nation_or_alliances: item.url }) }] };
        });
    }
    const values = scalar(args, "nation_or_alliances").split(",").map(subject);
    if (path.endsWith("unsubscribe")) {
        if (Object.keys(args).length !== 1) throw new Error("Lab: bad removal args");
        if (values.length === 1 && values[0].key === "*") {
            rules.clear(); return [{ content: "Unsubscribed from ALL bank alerts", success: true }];
        }
        let count = 0;
        for (const item of values) if (item.key !== "*" && rules.delete(item.key)) count++;
        return [{ content: count ? "Unsubscribed from " + count + " alerts" : "No subscriptions found matching the provided nations/alliances.", success: true }];
    }
    const unique = new Map(values.map(item => [item.key, item]));
    if (unique.size > 15 || new Set([...unique.keys()].map(key => key.split(":")[0])).size !== 1) throw new Error("Lab: invalid subject scope");
    const direction = scalar(args, "send_or_receive"), amount = Number(scalar(args, "amount"));
    const duration = Number(scalar(args, "duration").replace(/^timediff:/, ""));
    if (Object.keys(args).length !== 4 || !["send", "receive"].includes(direction) || !Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(duration) || duration <= 0)
        throw new Error("Lab: invalid subscription args");
    for (const item of unique.values()) rules.set(item.key, { subject: item.key, name: item.name, direction, amount, expires: Date.now() + duration });
    return [{ content: "Subscribed to " + JSON.stringify(args) + "\nCheck your subscriptions with: /alerts bank list", success: true }];
}
