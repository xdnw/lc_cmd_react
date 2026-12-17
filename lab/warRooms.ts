import { assertArgs, findNation, guilds, scalar, type Args, type LabState } from "./fixtures";

type Room = { target: number; participants: number[]; channel: string };
const roomsBySession = new WeakMap<LabState, Room[]>();
const nationValue = (id: number) => `https://politicsandwar.com/nation/id=${id}`;
const nationMarkdown = (id: number) => `[${findNation(String(id)).nation}](<${nationValue(id)}>)`;
function roomsFor(state: LabState) {
    let rooms = roomsBySession.get(state);
    if (!rooms) {
        rooms = [{ target: 92007, participants: [92001], channel: "900000000000009201" }];
        roomsBySession.set(state, rooms);
    }
    return rooms;
}
function link(room: Room) {
    return `[#war-${findNation(String(room.target)).nation.toLowerCase().replaceAll(" ", "-")}](<https://discord.com/channels/${guilds[0].id}/${room.channel}>)`;
}

// Source-shaped local room results. No connection to Discord, no live IDs,
// no simulated authorization or settlement beyond this synthetic fixture.
export function warRoomFixture(state: LabState, command: string, args: Args): object[] | undefined {
    if (command !== "war room list" && command !== "war room create") return undefined;
    if (state.guild !== guilds[0].id) return [{ content: "War rooms are not available in this server.", success: false }];
    const rooms = roomsFor(state);
    if (command === "war room list") {
        assertArgs(args, "nation");
        const nation = findNation(scalar(args, "nation"));
        const target = rooms.find(room => room.target === nation.id);
        const matches = target ? [target] : rooms.filter(room => room.participants.includes(nation.id));
        return [{ content: matches.length
            ? matches.map(room => link(room) + " - " + nationMarkdown(room.target) + room.participants.map(id => "\n- " + nationMarkdown(id)).join("")).join("\n")
            : "No war rooms found for: " + nationMarkdown(nation.id), success: true }];
    }
    assertArgs(args, "enemy", "attackers", "max", "force", "excludeWeakAttackers", "requireDiscord", "allowAttackersWithMaxOffensives", "pingMembers", "skipAddMembers", "sendMail");
    const enemy = findNation(scalar(args, "enemy"));
    const participants = (scalar(args, "attackers") ?? "").split(",").map(value => {
        if (!/^https:\/\/politicsandwar\.com\/nation\/id=\d+$/.test(value)) throw new Error("Lab fixture: choose exact nation IDs");
        return findNation(value).id;
    });
    if (participants.includes(enemy.id) || new Set(participants).size !== participants.length || Number(scalar(args, "max")) !== participants.length)
        throw new Error("Lab fixture: exact room target and participants required");
    // Isolated alternate profile scenario: exercise the same active fight with
    // a synthetic MILCOM alias; the ordinary member remains denied.
    const hasMilcom = state.profile === "officer" || (state.profile === "member" && process.env.LC_LAB_WAR_ROOM_MILCOM_TEST === "1");
    if (!hasMilcom) return [{ content: "No permission: Requires MILCOM in this guild", success: false }];
    if (enemy.id !== 92007 || participants.length !== 1 || participants[0] !== 92002) throw new Error("Lab fixture: only the selected Iron Shoals / Northglass coordination case is seeded");
    // Only default, explicitly chosen participant addition is seeded. No mail,
    // ping, force or filter emulation.
    if (["force", "excludeWeakAttackers", "requireDiscord", "allowAttackersWithMaxOffensives", "pingMembers", "skipAddMembers", "sendMail"].some(key => scalar(args,key)?.toLowerCase() === "true"))
        throw new Error("Lab fixture: this advanced room operation is not seeded");
    let room = rooms.find(candidate => candidate.target === enemy.id);
    if (!room) {
        room = { target: enemy.id, participants: [], channel: String(900000 + enemy.id) };
        rooms.push(room);
    }
    room.participants = [...new Set([...room.participants, ...participants])];
    return [{ content: link(room) + participants.map(id => "\nAdded " + nationMarkdown(id)).join(""), success: true }];
}
