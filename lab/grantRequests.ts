import { assertArgs, scalar, findNation, self, guilds, resourceTypes, type LabState, type Args } from "./fixtures";
import type { WebGrantRequest, WebGrantRequests } from "../src/lib/apitypes";

const stateRows = new WeakMap<LabState, WebGrantRequest[]>();
const amounts = (money: number, steel = 0) => resourceTypes.map(key => key === "MONEY" ? money : key === "STEEL" ? steel : 0);
const createdAt = Date.now();

function seedRow(id: number, receiverId: number, reason: string, estimatedAmount: number[], status = "PENDING", amountLabel = "Requested resources"): WebGrantRequest {
    const nation = findNation(String(receiverId));
    return {
        id, requesterId: receiverId, requesterName: nation.nation, receiverId, receiverType: 1, receiverName: nation.nation,
        reason, goal: "Resource transfer", estimatedAmount, amountLabel, createdAt: createdAt - (70 - id) * 900000,
        status, resolvedAt: status === "APPROVED" || status === "REJECTED" ? createdAt : 0, resolvedBy: "0",
        resolution: status === "UNCERTAIN" ? "Transfer outcome requires checking." : undefined,
        canApprove: false, canReject: false, canRejectSelf: false,
    };
}
function rows(state: LabState) {
    let requests = stateRows.get(state);
    if (!requests) {
        requests = [
            { ...seedRow(63, 92001, "City 5 → 6", amounts(58100000)), goal: "City target: 6" },
            seedRow(62, 92002, "War reserve", amounts(34400000, 500), "UNCERTAIN", "Stockpile target"),
            { ...seedRow(61, 92001, "Space Program", amounts(18000000, 3000), "PENDING", "Requester estimate"), goal: "Project: SPACE_PROGRAM" },
            { ...seedRow(60, 92001, "Previous project request", amounts(6000000), "APPROVED", "Requester estimate"), resolution: "Already satisfied — no funds required" },
        ];
        stateRows.set(state, requests);
    }
    return requests;
}
function officer(state: LabState) {
    return state.profile === "officer" && state.guild === guilds[0].id;
}
function own(state: LabState, row: WebGrantRequest) {
    return row.requesterId === self(state).id;
}
function readable(state: LabState, row: WebGrantRequest) {
    return state.guild === guilds[0].id && (officer(state) || own(state, row));
}
function resourceMap(values: number[]) {
    return "{" + resourceTypes.flatMap((key, i) => values[i] ? [key.toLowerCase() + "=" + values[i]] : []).join(",") + "}";
}
const reviewedAmounts = (row: WebGrantRequest) => row.id === 61 ? amounts(16750000, 2750) : row.estimatedAmount ?? [];
const displayResourceMap = (values: number[]) => "{" + resourceTypes.flatMap((key, i) => values[i] ? [key + "=" + values[i].toLocaleString("en-US")] : []).join(", ") + "}";
const nationLink = (id: number, name: string) => "[" + name + "](<https://politicsandwar.com/nation/id=" + id + ">)";
export function grantRequestsEndpoint(state: LabState, name: string, args: Args) {
    if (name === "permission" && /^(grant request (create|approve|cancel|reject_self))$/.test(scalar(args, "command") ?? "")) {
        assertArgs(args, "command");
        const command = scalar(args, "command");
        const success = state.guild === guilds[0].id && (command === "grant request create" || command === "grant request reject_self" || officer(state));
        return { success, message: success ? null : "Permission denied" };
    }
    if (name !== "grant_requests") return undefined;
    assertArgs(args, "resolved", "before", "limit");
    const resolved = scalar(args, "resolved") === "true", before = Number(scalar(args,"before") ?? Infinity), limit = Number(scalar(args,"limit") ?? 100);
    const matching = rows(state).filter(row => readable(state, row) && row.id < before &&
        (resolved === ["APPROVED","REJECTED"].includes(row.status))).sort((a,b) => b.id-a.id);
    const requests = matching.slice(0, limit).map(row => ({ ...row,
        canApprove: row.status === "PENDING" && officer(state), canReject: row.status === "PENDING" && officer(state),
        canRejectSelf: row.status === "PENDING" && own(state,row),
    }));
    return { requests, nextBefore: matching.length > limit ? requests[requests.length-1]?.id ?? null : null } satisfies WebGrantRequests;
}

export function grantRequestsCommand(state: LabState, path: string, args: Args): object[] | undefined {
    const command = path.replaceAll("/", " ");
    if (command === "grant request create") {
        assertArgs(args, "reason", "receiver", "estimate_amount", "command");
        if (state.guild !== guilds[0].id || scalar(args,"command")) return [{ success: false, content: "Request unavailable." }];
        const recipient = findNation(scalar(args,"receiver"));
        if (!officer(state) && recipient.id !== self(state).id) return [{ success:false, content:"Not your recipient." }];
        const reason = scalar(args,"reason") ?? "";
        const vector = resourceTypes.map(() => 0);
        for (const pair of (scalar(args, "estimate_amount") ?? "").replace(/^\{|\}$/g, "").split(",")) {
            const [key, raw] = pair.split("=");
            const index = resourceTypes.findIndex(type => type === key.trim().toUpperCase());
            const value = Number(raw);
            if (index < 0 || !Number.isFinite(value) || value <= 0) return [{ success:false, content:"Invalid amount." }];
            vector[index] = value;
        }
        if (!reason.trim() || !vector.some(v => v > 0)) return [{ success:false, content:"Enter a reason and amount." }];
        const requests = rows(state);
        const id = Math.max(...requests.map(r=>r.id))+1;
        requests.push({ ...seedRow(id, recipient.id, reason, vector), requesterId: self(state).id, requesterName: self(state).nation, createdAt: Date.now() });
        return [{ success: true, content: "Grant request #" + id + " submitted." }];
    }
    if (command === "transfer resources" && scalar(args,"calling_command")?.includes("_grant_request")) {
        assertArgs(args, "calling_command","receiver","transfer","bank_note","nation_account","force");
        const marker = JSON.parse(scalar(args,"calling_command")!);
        const row = rows(state).find(r => r.id === marker._grant_request);
        if (!row || !officer(state) || row.status !== "PENDING" || scalar(args,"force") !== "true" ||
            scalar(args,"receiver") !== "nation:" + row.receiverId || scalar(args,"transfer") !== resourceMap(reviewedAmounts(row))) {
            return [{ success:false, content:"Request no longer available." }];
        }
        if (row.id === 61) return [{ embeds:[{ title:"Transfer Result", description:"**Status:** INSUFFICIENT_FUNDS\nInsufficient funds." }], buttons:[] }];
        row.status = "APPROVED"; row.resolvedAt = Date.now(); row.resolution = "Transfer completed."; row.resolvedBy = "900000000000000001";
        return [{ embeds:[{ title:"Transfer Result", description:"**Status:** SUCCESS\nSuccessfully transferred funds." }], buttons:[] }];
    }
    if (!["grant request approve","grant request reject_self","grant request cancel"].includes(command)) return undefined;
    assertArgs(args, "request", "reason");
    const row = rows(state).find(r => r.id === Number(scalar(args,"request")));
    if (!row || !readable(state,row) || row.status !== "PENDING") return [{ success:false, content:"Request no longer available." }];
    if (command === "grant request reject_self" ? !own(state,row) : !officer(state)) return [{ success:false, content:"Permission denied." }];
    if (command === "grant request approve") {
        const marker = JSON.stringify({ _grant_request: row.id, version: 1, until: Date.now()+300000, proof: "fixture" });
        const next = { "": "transfer resources", receiver: "nation:"+ row.receiverId, transfer: resourceMap(reviewedAmounts(row)), bank_note: "#grant", nation_account: "nation:"+row.receiverId, calling_command: marker, force: "true" };
        const worth = row.id === 61 ? "$28,000,000" : "$58,100,000";
        const alliance = "[" + guilds[0].allianceName + "](<https://politicsandwar.com/alliance/id=" + guilds[0].alliance + ">)";
        const receiver = nationLink(row.receiverId, row.receiverName);
        const tick = "\x60";
        const description = [
            "**Receiver:** " + receiver + " | " + alliance,
            ...(row.id === 61 ? [tick + "Funds will be escrowed if blockaded" + tick] : []),
            "**Amount:** " + tick + displayResourceMap(reviewedAmounts(row)) + tick + " worth: ~" + worth,
            "**Note:** " + tick + "#grant" + tick,
            "**Sender:**",
            "- Banker: " + nationLink(self(state).id, self(state).nation),
            "- Nation Account: " + nationLink(row.requesterId, row.requesterName),
            "- Alliance Account: " + alliance,
            "- Sender Guild: " + guilds[0].name,
            ...(row.id === 61 ? ["- Tax Account: 1234"] : []),
        ].join("\n");
        return [{ id: row.id + 9000, timestamp: Date.now(), embeds:[{ title: "Send (worth: " + worth + ") to nation:" + row.receiverName + " | " + guilds[0].allianceName, description }],
            buttons:[{ label:"Send", cmd:JSON.stringify(next) },{ label:"Cancel", cmd:"" }] }];
    }
    row.status = "REJECTED"; row.resolvedAt = Date.now(); row.resolution = scalar(args,"reason") || (command.endsWith("reject_self") ? "Cancelled by requester." : "Rejected.");
    return [{ success:true, content: "Grant request #" + row.id + " rejected." }];
}
