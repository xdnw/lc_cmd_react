import { assertArgs, findNation, guilds, scalar, self, type Args, type LabState } from "./fixtures";
import { wars } from "./nations";

const saved = new WeakMap<LabState, Set<number>>();
const url = (id: number) => "https://politicsandwar.com/nation/id=" + id;
const fence = "```";
function markdown(id: number) {
    const n = findNation(String(id));
    return `<${url(id)}> | ${n.nation.padStart(16)} | ${(n.alliance_id === 0 ? "AA:0" : n.alliance).padStart(16)}${n.beige_turns ? " beige:" + n.beige_turns * 2 + "h" : ""}\n${fence}${Math.floor(n.score)} ns | 10m 🕒 | ${n.cities} 🏙 | ${n.soldier} 💂${fence}`;
}
function reminders(state: LabState) {
    let rows = saved.get(state);
    if (!rows) {
        rows = new Set(state.profile === "member" ? [92010, 92016] : []);
        saved.set(state, rows);
    }
    return rows;
}
function exactTarget(value: string | undefined) {
    if (!value || !/^https:\/\/politicsandwar\.com\/nation\/id=\d+$/.test(value)) throw new Error("Lab fixture: exact nation URL required");
    return findNation(value).id;
}

// Source-shaped string responses for isolated manual/automated alert workflows.
// No production authorization, notification delivery, or live fixture state.
export function personalAlertFixture(state: LabState, command: string, args: Args): object[] | undefined {
    const path = command.replaceAll("/", " ").toLowerCase();
    if (!["alerts beige beigereminders", "alerts beige removebeigereminder", "alerts login"].includes(path)) return undefined;
    const actor = self(state);
    const output = (content: string) => [{ content, success: true }];
    if (path === "alerts beige beigereminders") {
        assertArgs(args);
        if (state.guild !== guilds[0].id) return [{ content: "No permission: RAIDPERMS", success: false }];
        const rows = reminders(state);
        return output(rows.size ? `**${actor.nation}**${markdown(actor.id)}\n**Reminders**\n${[...rows].map(markdown).join("\n")}\n` : "You have no beige reminders set.");
    }
    if (path === "alerts beige removebeigereminder") {
        assertArgs(args, "nationsToRemove");
        const id = exactTarget(scalar(args, "nationsToRemove"));
        return output(reminders(state).delete(id) ? `Removed reminder for <${url(id)}>\n` : "No nations selected for removal. For a list of your current reminders, use /alerts beige beigereminders");
    }
    if (path === "alerts login") {
        assertArgs(args, "target", "doNotRequireWar");
        const id = exactTarget(scalar(args, "target"));
        const name = findNation(String(id)).nation;
        const active = wars.some(war => (war.attacker === actor.id && war.defender === id) || (war.defender === actor.id && war.attacker === id));
        if (!active && scalar(args, "doNotRequireWar")?.toLowerCase() !== "true") return output(`You are not fighting ${name}! Add \`doNotRequireWar:True\` to ignore this check.`);
        return output(`You will be notified when ${name} logs in (within the next 5d).`);
    }
    return undefined;
}
