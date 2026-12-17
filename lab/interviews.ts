import { assertArgs, findNation, guilds, scalar, self, type Args, type LabState } from "./fixtures";

// Local-only scenario: a registered applicant already has an eligible mentor;
// another applicant is unregistered. No Discord access, credentials or calls.
const mentors = new WeakMap<LabState, Map<number, number>>();
const welcomeMessages = new WeakMap<LabState, string>();
function relation(state: LabState) {
    let map = mentors.get(state);
    if (!map) mentors.set(state, map = new Map([[92101, 92001]]));
    return map;
}
const exact = (value: string | undefined) => {
    if (!value || !/^nation:\d+$/.test(value)) throw new Error("Lab: expected a qualified nation");
    return findNation(value);
};
const registered = (id: number) => [92001, 92002, 92101].includes(id);
export function interviewFixture(state: LabState, name: string, args: Args): object[] | undefined {
    const path = name.replaceAll("/", " ").toLowerCase();
    if (!path.startsWith("interview ")) return undefined;
    if (!["interview create", "interview listmentors", "interview mymentees", "interview mentee",
        "interview mentor", "interview unassignmentee", "interview interviewmessage", "interview questions view", "interview questions set"].includes(path)) return undefined;
    if (state.guild !== guilds[0].id) throw new Error("Interview category unavailable.");
    if (path === "interview create") {
        assertArgs(args, "user");
        const subject = exact(scalar(args, "user"));
        if (!registered(subject.id)) throw new Error("Invalid user: not registered");
        if (state.profile !== "officer" && self(state).id !== subject.id) throw new Error("Permission denied");
        const channel = subject.id === 92101 ? "900000000000000811" : "900000000000000812";
        return [{ content: `[\#${subject.nation.toLowerCase().replaceAll(" ", "-")}](https://discord.com/channels/${state.guild}/${channel})`, success: true }];
    }
    if (state.profile !== "officer") throw new Error("Internal Affairs role required.");
    if (path === "interview questions view") {
        assertArgs(args);
        return [{ content: "Interview questions:\n" + (welcomeMessages.get(state) ?? "Tell us why you are joining Copper Coast."), success: true }];
    }
    if (path === "interview questions set") {
        assertArgs(args, "message");
        const message = scalar(args, "message");
        if (!message) throw new Error("Message required.");
        welcomeMessages.set(state, message);
        return [{ content: "Set `interview` to:\n```md\n" + message + "```\n\nUse /interview questions view to view", success: true }];
    }
    if (path === "interview interviewmessage") {
        assertArgs(args, "nations", "message", "pingMentee");
        const subject = exact(scalar(args, "nations"));
        if (!scalar(args, "message")) throw new Error("Message required.");
        return [{ content: "Done. Sent " + (subject.id === 92101 ? 1 : 0) + " messaged!", success: true }];
    }
    const lookup = path === "interview listmentors" || path === "interview mymentees";
    assertArgs(args, ...(lookup ? ["mentees", "mentors", "timediff", "includeAudit", "ignoreUnallocatedMembers", "listIdleMentors"] : ["mentee", "mentor", "force"]));
    const subject = exact(scalar(args, lookup ? "mentees" : "mentee"));
    if (path !== "interview unassignmentee" && !registered(subject.id)) throw new Error("Mentee is not registered");
    const map = relation(state);
    const previous = map.get(subject.id);
    if (lookup) return [{ content: previous ?
        `**--- Mentor: ${findNation(String(previous)).nation}**: 1\nGraduated: 0\n${subject.nation} | [#fern-crossing](https://discord.com/channels/${state.guild}/900000000000000811)` : "No mentees found", success: true }];
    if (path === "interview unassignmentee") {
        map.delete(subject.id);
        return [{ content: `Set ${subject.nation}'s mentor to null`, success: true }];
    }
    const mentor = path === "interview mentee" ? self(state) : findNation(scalar(args, "mentor"));
    if (previous && previous !== mentor.id && scalar(args, "force") !== "true") {
        return [{ embeds: [{ title: `${subject.nation} already has a mentor`,
            description: `Current mentor: [${findNation(String(previous)).nation}](https://politicsandwar.com/nation/id=${previous})` }],
            buttons: [{ label: "Confirm", cmd: JSON.stringify({ ...args, "": path, force: "true" }) }] }];
    }
    map.set(subject.id, mentor.id);
    return [{ content: `Set ${subject.nation}'s mentor to ${mentor.nation}`, success: true }];
}
