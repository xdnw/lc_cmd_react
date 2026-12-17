import type { Args, LabState } from "./fixtures";
import { guilds } from "./nations";
import { labRegisteredAlliances } from "./settings";
import type { WebCurrentTreaty, WebCurrentTreaties } from "../src/lib/apitypes";

const names = new Map<number, [string, string]>([
    [91001, ["Copper Coast", "CC"]], [91002, ["Harbor Council", "HC"]],
    [91003, ["Silver Meridian", "SM"]], [91100, ["Amber League", "AL"]], [91101, ["Amber Harbor", "AH"]],
]);
const seed: WebCurrentTreaty[] = [
    { from_alliance_id: 91001, to_alliance_id: 91002, treaty_type: "MDP", turns_remaining: -1 },
    { from_alliance_id: 91100, to_alliance_id: 91001, treaty_type: "Protectorate", turns_remaining: 39 },
    { from_alliance_id: 91001, to_alliance_id: 91101, treaty_type: "NAP", turns_remaining: 6 },
    { from_alliance_id: 91002, to_alliance_id: 91101, treaty_type: "ODP", turns_remaining: 12 },
    { from_alliance_id: 91003, to_alliance_id: 91002, treaty_type: "ODP", turns_remaining: 24 },
];
const offer: WebCurrentTreaty = { from_alliance_id: 91003, to_alliance_id: 91001, treaty_type: "ODP", turns_remaining: 36 };
const states = new WeakMap<LabState, { active: WebCurrentTreaty[]; pending: WebCurrentTreaty[] }>();
function stateFor(state: LabState) {
    let value = states.get(state);
    if (!value) states.set(state, value = { active: [...seed], pending: [offer] });
    return value;
}
export function currentTreatiesFixture(state: LabState | undefined, args: Args): WebCurrentTreaties {
    if (Object.keys(args).length) throw new Error("Lab fixture: current treaties takes no arguments");
    return { current_treaties: state ? stateFor(state).active : seed };
}
export function treatyIdentityFixture(type: string | undefined, selection: string | undefined, columns: (string | undefined)[]) {
    if (type !== "DBAlliance" || columns.join("|") !== "{getid}|{getname}|{getacronym}|{getflag}" ||
        !selection || !/^AA:\d+(?:,AA:\d+)*$/.test(selection)) return undefined;
    return { cells: [columns, ...selection.split(",").flatMap(token => {
        const id = Number(token.slice(3)), name = names.get(id);
        return name ? [[id, ...name, ""]] : [];
    })], renderers: ["number", "normal", "normal", "normal"], errors: [] };
}
export function treatyPermission(state: LabState, command: string | undefined) {
    if (!["treaty send", "treaty approve", "treaty cancel"].includes(command ?? "")) return undefined;
    const success = state.profile === "officer" && state.guild === guilds[0].id;
    return { success, message: success ? null : "FOREIGN_AFFAIRS role required" };
}
export function treatyCommand(state: LabState, command: string, args: Args) {
    command = command.replaceAll("/", " ").replace(/^alliance treaty /, "treaty ");
    if (!["treaty list", "treaty send", "treaty approve", "treaty cancel"].includes(command)) return undefined;
    const scalar = (arg: string) => {
        const value = args[arg];
        if (typeof value !== "string") throw new Error("Lab fixture: expected " + arg);
        return value;
    };
    const selection = (arg: string) => scalar(arg).split(",").map(token => {
        const id = Number(token.replace(/^aa:/i, ""));
        if (!names.has(id)) throw new Error("Lab fixture: unknown treaty alliance");
        return id;
    });
    const assertArgs = (...allowed: string[]) => {
        if (Object.keys(args).some(key => !allowed.includes(key))) throw new Error("Lab fixture: unsupported treaty argument");
    };
    const treaties = stateFor(state);
    const line = (t: WebCurrentTreaty) => `${names.get(t.from_alliance_id)?.[0]} > ${names.get(t.to_alliance_id)?.[0]}: ${t.treaty_type}`;
    if (command === "treaty list") {
        assertArgs("alliances", "treatyFilter");
        const ids = selection("alliances");
        const related = (t: WebCurrentTreaty) => ids.some(id => id === t.from_alliance_id || id === t.to_alliance_id);
        const live = ids.length === 1 && treatyPermission(state, "treaty approve")?.success &&
            labRegisteredAlliances(state).includes(ids[0]) && ids[0] === 91001; // Silver Meridian has no MANAGE_TREATIES key in this fixture.
        const pending = live ? treaties.pending.filter(related) : [];
        if (args.treatyFilter !== undefined && args.treatyFilter !== "#ispending") throw new Error("Lab fixture: unsupported treaty filter");
        if (args.treatyFilter === "#ispending" && ids.length !== 1) throw new Error("Lab fixture: pending read requires one alliance");
        const rows = [...(args.treatyFilter === "#ispending" ? [] : treaties.active.filter(related)), ...pending];
        if (!rows.length) return [{ content: "No treaties", success: true }];
        const link = (id: number) => `[${names.get(id)?.[0]}](<https://politicsandwar.com/alliance/id=${id}>)`;
        return [{ embeds: [{ title: `${rows.length} treaties`, description: rows.map(t =>
            `${pending.includes(t) ? "[PENDING] " : ""}${link(t.from_alliance_id)} | ${t.treaty_type} -> ${link(t.to_alliance_id)} (${t.turns_remaining === -1 ? "Permanent" : t.turns_remaining * 2 + "h"})\n`).join("") }] }];
    }
    if (!treatyPermission(state, command)?.success) return [{ success: false, content: "FOREIGN_AFFAIRS role required" }];
    const permitted = labRegisteredAlliances(state);
    const explicit = args.actingAlliance === undefined ? undefined : selection("actingAlliance");
    if (explicit && (explicit.length !== 1 || !permitted.includes(explicit[0]))) {
        return [{ success: false, content: "You cannot manage treaties for that alliance" }];
    }
    const actors = explicit ?? permitted;
    const both = (t: WebCurrentTreaty, other: number) =>
        actors.includes(t.from_alliance_id) && other === t.to_alliance_id ||
        actors.includes(t.to_alliance_id) && other === t.from_alliance_id;
    if (command === "treaty send") {
        assertArgs("receivers", "type", "days", "message", "actingAlliance");
        const receivers = selection("receivers"), days = Number(scalar("days")), type = scalar("type");
        if (!Number.isInteger(days) || days <= 0 || receivers.length > 100) throw new Error("Lab fixture: invalid duration or receivers");
        const sent = actors.flatMap(from => receivers.filter(to => from !== to).map(to => ({
            from_alliance_id: from, to_alliance_id: to, treaty_type: type, turns_remaining: days * 12,
        })));
        treaties.pending.push(...sent);
        return [{ content: "Sent:\n- " + sent.map(line).join("\n- ") }];
    }
    assertArgs("senders", "actingAlliance");
    const senders = selection("senders");
    if (command === "treaty approve") {
        const changed = treaties.pending.filter(t => actors.includes(t.to_alliance_id) && senders.includes(t.from_alliance_id));
        treaties.pending = treaties.pending.filter(t => !changed.includes(t));
        treaties.active.push(...changed);
        return [{ content: changed.length ? "Approved:\n- " + changed.map(line).join("\n- ") : "No treaties to approve" }];
    }
    const predicate = (t: WebCurrentTreaty) => senders.some(other => both(t, other));
    const changed = [...treaties.active, ...treaties.pending].filter(predicate);
    treaties.active = treaties.active.filter(t => !predicate(t));
    treaties.pending = treaties.pending.filter(t => !predicate(t));
    return [{ content: changed.length ? "Cancelled:\n- " + changed.map(line).join("\n- ") : "No treaties to cancel" }];
}
