import type { LabState } from "./fixtures";
import { nations, type LabNation } from "./nations";

// Synthetic observations, not inferred from roster membership. Each session owns
// its own recorded fetched time. A refresh only changes it after the day threshold.
const DAY = 86_400_000;
const fetchedBySession = new WeakMap<LabState, Map<number, number>>();
function row(id: number, values: {shared_ips: number; shared_percent: number | null; shared_nation_percent: number | null; same_ip: boolean; login_diff: number | null; same_activity_percent: number | null; percentOnline: number | null; banned?: boolean; discord?: string}) {
    const n = nations.find(nation => nation.id === id)!;
    return { id, Nation: n.nation, alliance_id: n.alliance_id, alliance: n.alliance,
        age: Math.floor((Date.now() - n.founded_ms) / DAY), cities: n.cities,
        discord_linked: Boolean(values.discord), irl_verified: false, customization: 30,
        banned: false, discord: "", ...values };
}
export function multiCheckFixture(state: LabState, n: LabNation, refresh: boolean) {
    if (![92003, 92101, 92103, 92001, 92004, 92007, 92010, 92012].includes(n.id)) throw new Error("Lab: no multi check seeded for " + n.id);
    const now = Date.now();
    let fetched = fetchedBySession.get(state);
    if (!fetched) { fetched = new Map(); fetchedBySession.set(state, fetched); }
    let dateFetched = fetched.get(n.id) ?? now - 2 * DAY;
    if (refresh && now - dateFetched > DAY) dateFetched = now;
    fetched.set(n.id, dateFetched);
    const rows = n.id === 92101 ? [
        row(92001, {shared_ips:3,shared_percent:.625,shared_nation_percent:.5,same_ip:false,login_diff:3600000,same_activity_percent:.785123,percentOnline:.3,discord:"fixture_alder"}),
        row(92004, {shared_ips:1,shared_percent:null,shared_nation_percent:null,same_ip:false,login_diff:null,same_activity_percent:null,percentOnline:null}),
        row(92007, {shared_ips:2,shared_percent:0,shared_nation_percent:0,same_ip:true,login_diff:0,same_activity_percent:1,percentOnline:0,banned:true}),
        row(92010, {shared_ips:1,shared_percent:.21,shared_nation_percent:.15,same_ip:false,login_diff:84000000,same_activity_percent:.42,percentOnline:.7}),
        row(92012, {shared_ips:4,shared_percent:.1234567,shared_nation_percent:.1,same_ip:false,login_diff:172800000,same_activity_percent:.11,percentOnline:.2}),
        row(92103, {shared_ips:2,shared_percent:.4,shared_nation_percent:.3,same_ip:false,login_diff:160000000,same_activity_percent:.5,percentOnline:.1}),
    ] : n.id === 92001 ? [row(92101, {shared_ips:3,shared_percent:.625,shared_nation_percent:.5,same_ip:false,login_diff:3600000,same_activity_percent:.785123,percentOnline:.2})] : [];
    return { nationId:n.id, nation:n.nation, allianceId:n.alliance_id, alliance:n.alliance,
        age:Math.floor((now-n.founded_ms)/DAY), cities:n.cities, discord:"fixture_subject", discord_linked:true, irl_verified:false,
        customization:50, banned:false, lastActive:n.active_ms, percentOnline:.2, dateFetched, rows };
}

export function multiDetailFixture(state: LabState, n: LabNation, refresh: boolean) {
    const report = multiCheckFixture(state,n,refresh);
    return {nationId:n.id,dateFetched:report.dateFetched,trade:[],bans:{},
        nationNames:Object.fromEntries([[n.id,n.nation],...report.rows.map(row=>[row.id,row.Nation])]),
        allianceNames:Object.fromEntries(report.rows.map(row=>[row.alliance_id,row.alliance])),
        network:Object.fromEntries(report.rows.map(row=>[row.id,{id:row.id,lastAccessFromSharedIP:report.dateFetched-DAY,
            numberOfSharedIPs:row.shared_ips,lastActiveMs:nations.find(nat=>nat.id===row.id)!.active_ms,
            allianceId:row.alliance_id,dateCreated:nations.find(nat=>nat.id===row.id)!.founded_ms}]))};
}
