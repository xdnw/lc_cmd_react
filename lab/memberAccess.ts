import type { Args, LabState } from "./fixtures";
import { guilds, nations, profiles } from "./nations";

// Source-shaped, isolated access scenarios. No network or real snowflakes.
const roleNames = {
    "900000000000000401": "Alliance member",
    "900000000000000402": "Visitor",
    "900000000000000403": "Recruit",
    "900000000000000404": "Visitor",
};
const memberRole = "900000000000000401", visitorRole = "900000000000000402", recruitRole = "900000000000000403";
const seeds = [
    { id: profiles.member.id, name: "Mira", nation: 92001, roles: [visitorRole] },
    { id: profiles.officer.id, name: "Rowan", nation: 92002, roles: [memberRole] },
    { id: "900000000000000203", name: "Unlinked Cedar", nation: null, roles: [visitorRole] },
    { id: "900000000000000204", name: "Wren", nation: 92102, roles: [visitorRole] },
    // Reuse the existing larger roster fixture; distinguish changed, already
    // present and unregistered nations in the checked role-review workflow.
    ...(process.env.LC_LAB_MEMBER_ACCESS_SCALE === "1" ? nations.filter(n => n.id >= 92500 && n.id < 92520).map(n => ({
        id: (900000000000000500n + BigInt(n.id - 92500)).toString(),
        name: "Steward " + (n.id - 92499),
        nation: n.id,
        roles: n.id % 2 === 0 ? [visitorRole] : [memberRole],
    })) : []),
];
type Member = typeof seeds[number];
type Queued = { id: string; role: string; add: boolean; ready: number };
const sessions = new WeakMap<LabState, {members: Member[]; queue: Queued[]}>();
function context(state: LabState) {
    let current = sessions.get(state);
    if (!current) {
        current = { members: seeds.map(m => ({...m, roles: [...m.roles]})), queue: [] };
        sessions.set(state,current);
    }
    const now = Date.now();
    for (const change of current.queue.filter(c => c.ready <= now)) {
        const member = current.members.find(m => m.id === change.id)!;
        member.roles = change.add ? [...new Set([...member.roles,change.role])] : member.roles.filter(r => r !== change.role);
    }
    current.queue = current.queue.filter(c => c.ready > now);
    return current;
}
const enabled = () => process.env.LC_LAB_MEMBER_ACCESS === "1";
const assignableOnly = () => process.env.LC_LAB_MEMBER_ACCESS_ASSIGNABLE === "1";
const allowed = (state: LabState) => state.profile === "officer" && state.guild === guilds[0].id;
const scalar = (args: Args, name: string) => typeof args[name] === "string" ? args[name] as string : "";
const check = (args: Args, keys: string[]) => {
    if (Object.keys(args).some(k => !keys.includes(k))) throw new Error("Unexpected access argument");
};
const roleList = Object.keys(roleNames);
const roleName = (id: string) => roleNames[id as keyof typeof roleNames];
function exactIds(selection: string, separator: string, pattern: RegExp) {
    const ids = selection.split(separator).map(part => pattern.exec(part)?.[1]);
    if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error("Expected a unique exact access selection");
    return ids as string[];
}
function requireAccess(state: LabState) {
    if (!allowed(state)) throw new Error("Requires authorized server role");
    return context(state);
}
function options(ids: string[], labels: string[]) {
    return { size: ids.length, key_string: ids, text: labels };
}
export function accessEndpoint(state: LabState, endpoint: string, args: Args): unknown | undefined {
    if (!enabled()) return;
    if (endpoint === "permission" && ["role mask","role autoassign","self add","self remove"].includes(scalar(args,"command"))) {
        const permitted = allowed(state) && !(assignableOnly() && scalar(args,"command") === "role mask");
        return { success: permitted, message: permitted ? null : "Role management permission required" };
    }
    if (endpoint === "input_options" && ["Member","Role"].includes(scalar(args,"type"))) {
        const { members } = requireAccess(state);
        return scalar(args,"type")==="Member" ? options(members.map(m => m.id),members.map(m=>m.name)) : options(roleList,roleList.map(roleName));
    }
    if (endpoint === "list_role_aliases") {
        requireAccess(state);
        return { discord_role_names: roleNames, mappings: {}, invalid_role_ordinals: [], allows_alliance: [], requires_settings: {} };
    }
    if (endpoint === "table") {
        const columns = Array.isArray(args.columns) ? args.columns : [scalar(args,"columns")];
        const type = scalar(args,"type"), selection = scalar(args,"selection_str");
        if (type === "DBNation" && columns.includes("{getusermention}")) {
            const {members} = requireAccess(state);
            check(args,["type","selection_str","columns"]);
            if (columns.join("|") !== "{getnation_id}|{getnation}|{getusermention}") throw new Error("Unknown access nation projection");
            const ids = exactIds(selection, ",", /^https:\/\/politicsandwar\.com\/nation\/id=(\d+)$/);
            const rows = ids.map(id => {
                const n = nations.find(n=>n.id===Number(id));
                if (!n) throw new Error("Unknown access nation "+id);
                const m = members.find(m=>m.nation===n.id);
                return [n.id,n.nation,m ? "<@"+m.id+">" : null];
            });
            return {cells:[columns,...rows]};
        }
        if (type === "UserWrapper") {
            const {members} = requireAccess(state);
            check(args,["type","selection_str","columns"]);
            if (columns.slice(0,6).join("|") !== "{getuserid}|{getusername}|{geteffectivename}|{getroles}|{getnation.getnation_id}|{getnation}") throw new Error("Unknown exact user access projection");
            const ids = exactIds(selection, ",", /^<@(\d+)>$/);
            const roles = columns.slice(6).map(column => /^\{hasrole\(role:<@&(\d+)>\)\}$/.exec(column)?.[1]);
            if (roles.some(role=>!role || !roleList.includes(role))) throw new Error("Unknown role readback");
            const rows = ids.map(id => {
                const m = members.find(m=>m.id===id);
                if (!m) throw new Error("Unknown exact user "+id);
                const n = nations.find(n => n.id === m.nation);
                return [m.id,m.name,m.name,[...new Set(m.roles.map(roleName))],m.nation,n?.nation ?? null,...roles.map(role=>m.roles.includes(role!))];
            });
            return {cells:[columns,...rows]};
        }
    }
    if (endpoint === "autorole") {
        const {members} = requireAccess(state);
        check(args,["member","force"]);
        const m = members.find(m=>m.id===scalar(args,"member"));
        if (!m) throw new Error("Unknown exact member");
        const shouldAdd = m.nation != null && !m.roles.includes(memberRole);
        const force = scalar(args,"force")==="true";
        const shouldRemoveVisitor = m.nation === 92102 && m.roles.includes(visitorRole);
        if (shouldAdd && force) m.roles.push(memberRole);
        return { role_names:roleNames, create_roles:[], rename_roles:{}, created_roles:[], renamed_roles:{}, execution_issues:[],
            result:{ user_id:m.id, username:m.name, display_name:m.name, nation_id:m.nation ?? undefined, alliance_id:m.nation ? 91001 : undefined,
                create_roles:[], add_roles:shouldAdd?[memberRole]:[], remove_roles:shouldRemoveVisitor?[visitorRole]:[], clear_nickname:false, issues:m.nation==null?[{type:"NOT_REGISTERED"}]:[],
                added_roles:shouldAdd&&force?[memberRole]:[], removed_roles:[], cleared_nickname:false, execution_issues:shouldRemoveVisitor&&force?[{type:"REMOVE_ROLE_FAILED",role_id:visitorRole,detail:"Discord role hierarchy prevented removal"}]:[] } };
    }
}
export function accessCommand(state: LabState, name: string, args: Args): object[] | undefined {
    if (!enabled()) return;
    const path = name.replaceAll("/"," ");
    if (!["role mask","self add","self remove"].includes(path)) return;
    const current = requireAccess(state);
    let selected: Member[], role: string, add: boolean;
    if (path === "role mask") {
        if (assignableOnly()) throw new Error("ADMIN permission required");
        check(args,["members","role","value","toggleMaskFromOthers"]);
        const ids = exactIds(scalar(args,"members"), "|", /^<@(\d+)>$/);
        selected = ids.map(id => {
            const m = current.members.find(m=>m.id===id);
            if (!m) throw new Error("Unknown exact member "+id);
            return m;
        });
        // Simulate the old nation-predicate binding in an isolated rollout check.
        if (selected.some(m=>m.nation == null) && process.env.LC_LAB_MEMBER_ACCESS_LEGACY === "1") {
            return [{content:"No registered nation found for this member",success:false}];
        }
        role = scalar(args,"role");
        if (scalar(args,"toggleMaskFromOthers")!=="false" || !["true","false"].includes(scalar(args,"value"))) throw new Error("Expected selected-only role mask");
        add = scalar(args,"value")==="true";
    } else {
        check(args,["member","addRole"]);
        const m = current.members.find(m=>m.id===scalar(args,"member"));
        if (!m) throw new Error("Unknown exact member");
        selected = [m];
        role = scalar(args,"addRole");
        add = path==="self add";
        if (assignableOnly() && role !== recruitRole) return [{content:"No permission to assign this role",success:false}];
    }
    if (!roleList.includes(role)) throw new Error("Unknown exact role");
    const roleText = "R:"+roleName(role)+"("+role+")";
    const receipt = selected.map(m=>{
        const changed = m.roles.includes(role)!==add;
        if (changed) current.queue.push({id:m.id,role,add,ready:Date.now()+2500});
        // mask returns username-labelled lines in a single receipt; no-op rows
        // share the receipt, but were never queued. Self commands use JDA
        // Role/Member display strings instead of the mask-specific lines.
        if (path==="role mask") return changed
            ? m.name+(add?": Added role to member":": Removed role from member")
            : m.name+(add?" already has the role: `":": does not have the role: `")+roleText+"`";
        const memberText = "M:"+m.name+"("+m.id+")";
        return changed
            ? add?"Added "+roleText+" to "+memberText:"Removed "+roleText+" from "+memberText
            : memberText+(add?" already has ":" does not have ")+roleText;
    });
    return [{content:receipt.join("\n"),success:true}];
}
