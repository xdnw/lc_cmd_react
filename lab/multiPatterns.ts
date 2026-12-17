import type { Args, LabState } from './fixtures';
import { guilds, nations } from './nations';

// Invented observations for broad comparison only. Existing synthetic identities
// still share their nation facts with the ordinary app, where applicable.
const TURN_MS = 7_200_000;
const DAY_MS = 12 * TURN_MS;
type Seed = { nationId:number; nationName:string; allianceId:number; allianceName:string;
    createdAtMs:number; lastActiveMs:number; cities:number; vmTurns:number };
const extraAlliances = [
    {id:91003,name:'Silver Meridian'}, {id:91004,name:'Distant Harbor'},
    {id:91005,name:'Sunward Isles'}, {id:91006,name:'Ember League'}, {id:0,name:'None'},
];
const names = ['Verdant','Sapphire','Azure','Golden','Wild','White','Hidden','Lunar','Amber','River','High','Stone'];
const places = ['Harbor','Grove','Crest','Point','Basin','Isles','Pass','Vale'];
const latestGroup = new Map([
    [1,[92101,92001,95002,95025]], [2,[92007,95017,95042]],
    // A commonly observed network with many otherwise unrelated nations.
    [3,[92002,92014,...Array.from({length:18},(_,i)=>95050+i)]],
    [4,[95001,95012,95031,95082,95091]],
].flatMap(([g,ns])=>(ns as number[]).map(n=>[n,g as number] as const)));
const historicalGroup = new Map([[92101,5],[92001,5],[95002,5],[95025,5],[92007,6],[95017,6],[95042,6]]);
const rareGroupMembers = new Set([92101,92001,95002,95025]);
const developmentGroup=[95008,95009,95010],developmentPair=[95011,95013];
const developmentNations=new Set([...developmentGroup,...developmentPair]);
const sameActivity = new Map([
    [92101,812],[92001,812],[95002,812],[95025,812],
    [92007,913],[95017,913],[95042,913],
    // Strongly similar behavior without a known shared network.
    [95021,603],[95022,603],[95036,603],
]);
function hash(a:number,b:number,c=0) {
    let x = Math.imul(a+65537,1664525)^Math.imul(b+1,1013904223)^Math.imul(c+177,668265263);
    x ^= x>>>16; x=Math.imul(x,0x7feb352d); x ^= x>>>15;
    return (x>>>0)/4294967296;
}

function population(now:number): Seed[] {
    return [...nations.map(n=>({
        nationId:n.id,nationName:n.nation,allianceId:n.alliance_id,allianceName:n.alliance,
        createdAtMs:n.founded_ms,lastActiveMs:n.active_ms,cities:n.cities,vmTurns:n.vm_turns,
    })), ...Array.from({length:96},(_,i)=>{
        const alliances=[...guilds.map(g=>({id:g.alliance,name:g.allianceName})),...extraAlliances];
        const g=alliances[(i*5+i%3)%alliances.length];
        return {
            nationId:95000+i,nationName:names[i%12]+' '+places[Math.floor(i/12)],
            allianceId:g.id,allianceName:g.name,
            createdAtMs:developmentNations.has(95000+i)?(Math.floor(now/DAY_MS)-100)*DAY_MS+i*60_000:now-(i%13===0?11+i%7:120+i*67%860)*DAY_MS,
            lastActiveMs:now-(i%19===0?10*DAY_MS:60000*(5+i*23%520)),
            cities:developmentGroup.includes(95000+i)?7:developmentPair.includes(95000+i)?4:i%13===0?3:5+i*7%26,vmTurns:i%23===0?36:0,
        };
    })];
}

function observations(n:Seed, now:number, cutoff:number) {
    const id=n.nationId;
    // Missing observation is not equivalent to a unique network.
    if (!latestGroup.has(id) && id%7===0) return {latestUidGroupId:null,uidObservations:[]};
    const latestUidGroupId=latestGroup.get(id)??1000+id;
    // Four nations recur between the same two uncommon UIDs, with nearly
    // coincident observed changes. Another small set shares UIDs but changes
    // occur at individually spaced times. Common network users need not swap.
    const rare=rareGroupMembers.has(id);
    // A synthetic provider migration affects several unrelated members.
    // They change 7 -> 3, later back and forth on the same dates.
    const migration=latestGroup.get(id)===3&&(id===92002||id===92014||id>=95050&&id<95064);
    const smallerChangeSet=id===95064||id===95066||id===95067;
    const ages=smallerChangeSet?[4,12,20,36]:migration?[2,8,14,35]:rare?[1,7,15,23,38,60,91]:latestGroup.get(id)===3?[1+id%8,35+id%18]:id%11===0?[48,65,110]:[1+id%4,9+id%6,21+id%4,42+id%5,63+id%7,120+id%8];
    const obs=ages.map((day,i)=>({
        groupId:(migration||smallerChangeSet)?(i%2===0?3:7):rare?(i%2===0?1:5):latestGroup.get(id)===3?(i===0?3:1000+id):i>1?historicalGroup.get(id)??latestUidGroupId:latestUidGroupId,
        observedAtMs:now-day*DAY_MS-id%10*(rare?120000:3_600_000),
    })).filter(o=>o.observedAtMs>=n.createdAtMs);
    // Carry exactly the most recent pre-window observation as a baseline.
    const before=obs.find(o=>o.observedAtMs<cutoff);
    const uidObservations=obs.filter(o=>o.observedAtMs>=cutoff);
    if (before) uidObservations.push(before);
    return {latestUidGroupId:obs[0]?.groupId??null,uidObservations:uidObservations.reverse()};
}

function encodeActivity(n:Seed, first:number, last:number) {
    const bits=Buffer.alloc(Math.ceil((last-first+1)/8));
    const correlated=sameActivity.get(n.nationId);
    const schedule=correlated??n.nationId;
    const zone=Math.floor(hash(schedule,88)*12), rate=.18+.5*hash(schedule,140);
    for (let t=first;t<=last;t++) {
        if ((t+1)*TURN_MS<n.createdAtMs || t*TURN_MS>n.lastActiveMs) continue;
        const hour=((t+zone)%12+12)%12;
        if (hour<3||hour>10) continue;
        const dayAgo=Math.floor((last-t)/12);
        const burst=!correlated&&n.allianceId===91006&&dayAgo>=8&&dayAgo<=12;
        const lull=!correlated&&n.allianceId===91003&&dayAgo>=17&&dayAgo<=23;
        // Deliberate cohort-level changes make density and time resolution worth
        // exploring, without pretending a coordinated alliance event implies abuse.
        const pattern=burst?hash(n.nationId,t,18)<.95:lull?hash(n.nationId,t,18)<.06:hash(schedule,t,18)<rate;
        const noise=Boolean(correlated)&&hash(n.nationId,t,87)<.025;
        if (pattern!==noise) {const i=t-first;bits[i>>>3]|=1<<(i&7);}
    }
    return bits.toString('base64');
}

function scope(selector:string, rows:Seed[]) {
    if (selector==='*') return new Set(rows.map(n=>n.nationId));
    const selected=new Set<number>();
    for (const part of selector.split(',').map(p=>p.trim()).filter(Boolean)) {
        const aa=/^(?:aa|alliance):(\d+)$/i.exec(part);
        const nat=/^(?:nation:)?(\d+)$/i.exec(part);
        const link=/^https:\/\/politicsandwar\.com\/nation\/id=(\d+)$/i.exec(part);
        const id=nat?Number(nat[1]):link?Number(link[1]):null;
        const matched=rows.filter(r=>aa?r.allianceId===Number(aa[1]):id!==null?r.nationId===id:
            r.nationName.toLowerCase()===part.toLowerCase()||r.allianceName.toLowerCase()===part.toLowerCase());
        if (!matched.length) throw new Error('Lab fixture: unknown nation/alliance scope '+part);
        for (const n of matched) selected.add(n.nationId);
    }
    if (!selected.size) throw new Error('Select a nation or alliance scope.');
    return selected;
}


// A dated population snapshot, including nations since removed. Equality is
// scoped per cosmetic dimension; frequency is based on the snapshot population.
type CustomKeys = {
    land:number|null; modalLand:boolean|null; flag:number|null;
    portrait:number|null; portraitSet:boolean|null; currency:number|null;
    dollar:boolean|null; titles:number|null;
};
function customizationFixture(rows:Seed[], selected:Set<number>, now:number) {
    const snapshotDateMs=(Math.floor(now/DAY_MS)-8)*DAY_MS;
    const population:Seed[]=[...rows.filter(n=>n.createdAtMs<=snapshotDateMs && n.nationId!==95042 && n.nationId!==95091),
        ...Array.from({length:12},(_,i)=>({nationId:95900+i,nationName:'',allianceId:0,allianceName:'',
            createdAtMs:snapshotDateMs-40*DAY_MS,lastActiveMs:snapshotDateMs-2*DAY_MS,cities:4,vmTurns:0}))];
    function keys(n:Seed):CustomKeys {
        const id=n.nationId;
        if (rareGroupMembers.has(id)) {
            // Same unusual map area and several uncommon choices; the fourth
            // member has no portrait and a different flag, rather than a clone.
            return {land:601,modalLand:false,flag:id===95025?100_000+id:603,
                portrait:id===95025?1:609,portraitSet:id!==95025,currency:605,dollar:false,titles:610};
        }
        if(developmentNations.has(id)){
            const d=id!==95010;
            return {land:d?1:100_000+id,modalLand:d,flag:100_000+id,portrait:d?1:100_000+id,portraitSet:!d,currency:d?1:100_000+id,dollar:d,titles:100_000+id};
        }
        const defaultProfile=latestGroup.get(id)===3||id>=95900||hash(id,501)<.46;
        const defaultLand=defaultProfile||hash(id,502)<.42;
        const portraitSet=!defaultProfile&&hash(id,503)>.45;
        const dollar=defaultProfile||hash(id,504)<.52;
        const flag=defaultProfile?1: n.allianceId>0&&hash(id,505)<.4?10_000+n.allianceId:100_000+id;
        return {land:defaultLand?1:100_000+id,modalLand:defaultLand,flag,
            portrait:portraitSet?100_000+id:1,portraitSet,currency:dollar?1:100_000+id,dollar,
            titles:defaultProfile?1:100_000+id};
    }
    const snapshots=population.map(n=>({nationId:n.nationId,...keys(n)}));
    const dimensions=['land','flag','portrait','currency','titles'] as const;
    const counts=new Map(dimensions.map(d=>[d,new Map<number,number>()]));
    for (const row of snapshots) for (const d of dimensions) {
        const key=row[d];if (key!==null) counts.get(d)!.set(key,(counts.get(d)!.get(key)??0)+1);
    }
    return {snapshotDateMs,populationCount:snapshots.length,nations:snapshots.filter(n=>selected.has(n.nationId)).map(row=>{
        function choice(d:typeof dimensions[number]) {
            const groupId=row[d];return groupId===null?null:{groupId,globalCount:counts.get(d)!.get(groupId)!};
        }
        return {nationId:row.nationId,land:choice('land'),modalLand:row.modalLand,flag:choice('flag'),portrait:choice('portrait'),
            portraitSet:row.portraitSet,currency:choice('currency'),dollar:row.dollar,titles:choice('titles')};
    })};
}

function progressionFixture(selected:Set<number>,now:number){
    const toDateMs=(Math.floor(now/DAY_MS)-8)*DAY_MS,fromDateMs=toDateMs-7*DAY_MS,foundedDayMs=(Math.floor(now/DAY_MS)-100)*DAY_MS;
    // Three in selection plus two historical/out-of-selection peers. Separate
    // two-nation signature tests pair discovery without a group or shared UID.
    const cohorts=[
        {foundedDayMs,startCities:6,endCities:7,wins:3,losses:1,globalCount:5,globalDefaultCount:3,globalKnownProfileCount:4,
            members:developmentGroup.map(nationId=>({nationId,defaultProfile:nationId!==95010}))},
        {foundedDayMs,startCities:4,endCities:4,wins:6,losses:2,globalCount:3,globalDefaultCount:2,globalKnownProfileCount:3,
            members:developmentPair.map(nationId=>({nationId,defaultProfile:true}))}
    ].map(c=>({...c,members:c.members.filter(m=>selected.has(m.nationId))})).filter(c=>c.members.length>=2);
    return {fromDateMs,toDateMs,comparablePopulation:120,cohorts};
}

export function multiPatternsFixture(state:LabState,args:Args) {
    if (state.profile!=='officer'||state.guild!==guilds[0].id) throw new Error('Internal Affairs role required.');
    if (Object.keys(args).some(k=>k!=='nations'&&k!=='days')) throw new Error('Lab fixture: unsupported multi overview argument.');
    const {nations:selector,days}=args;
    if (typeof selector!=='string'||!selector.trim()) throw new Error('Select a nation or alliance scope.');
    if (days!=='30'&&days!=='90') throw new Error('Use a 30 or 90 day window.');
    const now=Date.now(), lastTurn=Math.floor(now/TURN_MS)-1, firstTurn=lastTurn-Number(days)*12+1;
    const uidWindowStartMs=firstTurn*TURN_MS;
    const rows=population(now), selected=scope(selector,rows);
    const all=rows.map(n=>({...n,...observations(n,now,uidWindowStartMs)}));
    const latest=new Map<number,number>(), window=new Map<number,Set<number>>();
    for (const n of all) {
        if (n.latestUidGroupId!==null) latest.set(n.latestUidGroupId,(latest.get(n.latestUidGroupId)??0)+1);
        for (const {groupId} of n.uidObservations) {
            if (!window.has(groupId)) window.set(groupId,new Set());
            window.get(groupId)!.add(n.nationId);
        }
    }
    // Distinct deleted bystanders in each of the three broad migration
    // windows. Only the three selected core nations recur across these waves.
    const retiredChanges=[4,12,20].flatMap((age,wave)=>Array.from({length:52},(_,i)=>{
        const at=now-age*DAY_MS-6*3_600_000,from=wave===1?3:7,to=wave===1?7:3;
        return {nationId:97000+wave*52+i,uidObservations:[{groupId:from,observedAtMs:at-DAY_MS},{groupId:to,observedAtMs:at}]};
    }));
    const transitionCounts=new Map<string,{fromGroupId:number;toGroupId:number;endDay:number;globalCount:number;selectedCount:number;members:Set<number>}>();
    for(const n of [...all,...retiredChanges]){
        let previous:number|null=null;
        const seen=new Set<string>();
        const byTime=new Map<number,Set<number>>();
        for(const o of n.uidObservations){
            const set=byTime.get(o.observedAtMs)??new Set<number>();set.add(o.groupId);byTime.set(o.observedAtMs,set);
        }
        for(const [at,ids] of [...byTime].sort(([a],[b])=>a-b)){
            if(ids.size!==1){previous=null;continue;}
            const next=[...ids][0];
            if(at>=uidWindowStartMs&&previous!==null&&previous!==next){
                const date=Math.floor(at/DAY_MS);
                for(const endDay of [date,date+1]){
                    const key=previous+">"+next+"@"+endDay;
                    if(seen.has(key))continue;seen.add(key);
                    let count=transitionCounts.get(key);
                    if(!count){count={fromGroupId:previous,toGroupId:next,endDay,globalCount:0,selectedCount:0,members:new Set()};transitionCounts.set(key,count);}
                    count.globalCount++;count.members.add(n.nationId);if(selected.has(n.nationId))count.selectedCount++;
                }
            }
            previous=next;
        }
    }
    const relevant=[...transitionCounts.values()].filter(c=>c.selectedCount>=2);
    const windows=relevant.map(({selectedCount,members,...c})=>c);
    const uidTransitionWindows=windows;
    const uidTransitionOverlaps=windows.flatMap((first,i)=>windows.slice(i+1).flatMap((second,j)=>{
        if(Math.abs(first.endDay-second.endDay)<2)return [];
        const a=relevant[i].members,b=relevant[i+j+1].members;
        const common=[...a].filter(id=>b.has(id));
        return common.filter(id=>selected.has(id)).length>=2?[{first,second,globalCount:common.length}]:[];
    }));
    const selectedNations=all.filter(n=>selected.has(n.nationId));
    const ids=new Set(selectedNations.flatMap(n=>[...n.uidObservations.map(o=>o.groupId),...(n.latestUidGroupId===null?[]:[n.latestUidGroupId])]));
    // Historical retired nation counts (the live counts still correspond to
    // the full current population, even for a narrowed requested scope).
    const retired=new Map([[3,{latest:144,window:226}],[4,{latest:2,window:12}],[5,{latest:0,window:1}],[7,{latest:52,window:216}]]);
    const former=(nationId:number,age:number,lead:number)=>({nationId,banDateMs:now-age*DAY_MS,lastPreBanObservationMs:now-(age+lead)*DAY_MS});
    const priorBans=new Map([[1,[former(88001,400,10),former(88002,140,4)]],[5,[former(88001,400,20)]],
        [3,[former(88003,240,1),former(88001,400,30)]]]);
    const uidGroups=[...ids].map(groupId=>{
        const globalLatestLiveCount=latest.get(groupId)??0, globalWindowLiveCount=window.get(groupId)?.size??0;
        return {groupId,globalLatestCount:globalLatestLiveCount+(retired.get(groupId)?.latest??0),
            globalWindowCount:globalWindowLiveCount+(retired.get(groupId)?.window??0),
            globalLatestLiveCount,globalWindowLiveCount,priorMultiBans:priorBans.get(groupId)??[]};
    });
    const sharedPeerRows=[[92004,1],[92007,2],[92010,1],[92012,4],[92103,2],[95002,3],[95025,4],[95901,2]];
    const seededEdges=[
        [92101,92001,3,1],[92001,92101,3,1],
        ...sharedPeerRows.flatMap(([id,ips],i)=>[[92101,id,ips,2+i%5],[92001,id,ips,3+i%5]]),
        [92001,95902,4,18],
        [92007,92101,2,2],[92007,95017,4,2],[95017,95042,2,3],
        [95002,95025,4,1],[95002,92001,3,1],[95002,92101,2,1],[95002,95903,1,17],
        // Many peers are shared by the broad network; the two reports still
        // contain substantial different neighborhoods and only single IPs.
        [92002,92014,1,4],[92014,92002,1,7],
        ...Array.from({length:9},(_,i)=>[[92002,95050+i,1,4+i],[92014,95050+i,1,7+i]]).flat(),
        ...Array.from({length:7},(_,i)=>[[92002,95910+i,1,5+i],[92014,95930+i,1,6+i]]).flat(),
    ];
    // Full directed histories for breadth and reciprocal-neighborhood fractions.
    const neighborhoods=new Map<number,Map<number,number>>();
    for (const [from,to,ips] of seededEdges) {
        if (!neighborhoods.has(from)) neighborhoods.set(from,new Map());
        neighborhoods.get(from)!.set(to,ips);
    }
    const reports=new Set([92101,92001,92007,95017,95002,92103,92002,92014]);
    const networkEdges=seededEdges.filter(([a,b])=>selected.has(a)&&selected.has(b))
        .map(([fromNationId,toNationId,sharedIps,day])=>({fromNationId,toNationId,sharedIps,lastSharedAccessMs:now-day*DAY_MS}));
    const totalIps=(neighbors:Map<number,number>)=>[...neighbors.values()].reduce((a,b)=>a+b,0);
    const networkReports=[...reports].filter(n=>selected.has(n)).map(nationId=>{
        const neighbors=neighborhoods.get(nationId)??new Map<number,number>();
        return {nationId,updatedAtMs:now-(1+nationId%4)*DAY_MS,neighborCount:neighbors.size,sharedIpTotal:totalIps(neighbors)};
    });
    const pairs=new Map<string,{firstNationId:number;secondNationId:number;commonNeighbors:number;neighborOverlap:number|null;ipOverlap:number|null}>();
    for (const {fromNationId,toNationId} of networkEdges) {
        const [a,b]=fromNationId<toNationId?[fromNationId,toNationId]:[toNationId,fromNationId];
        const key=a+':'+b;
        if (!reports.has(a)||!reports.has(b)||pairs.has(key)) continue;
        const left=neighborhoods.get(a)??new Map<number,number>(), right=neighborhoods.get(b)??new Map<number,number>();
        const common=[...left.keys()].filter(n=>n!==a&&n!==b&&right.has(n));
        const [leftTotal,rightTotal]=[totalIps(left),totalIps(right)];
        const neighborOverlap=left.size&&right.size?Math.min((common.length+Number(left.has(b)))/left.size,(common.length+Number(right.has(a)))/right.size):null;
        const ipOverlap=leftTotal&&rightTotal?Math.min(
            ((left.get(b)??0)+common.reduce((n,id)=>n+(left.get(id)??0),0))/leftTotal,
            ((right.get(a)??0)+common.reduce((n,id)=>n+(right.get(id)??0),0))/rightTotal):null;
        pairs.set(key,{firstNationId:a,secondNationId:b,commonNeighbors:common.length,neighborOverlap,ipOverlap});
    }
    return {generatedAtMs:now,firstTurn,lastTurn,uidWindowStartMs,
        nations:selectedNations.map(n=>({...n,gameVerified:rareGroupMembers.has(n.nationId)?n.nationId===95025?null:false:n.nationId%5===0?null:n.nationId%3!==0,activityBits:encodeActivity(n,firstTurn,lastTurn)})),
        uidGroups,uidCombinations:[{firstGroupId:1,secondGroupId:5,globalWindowCount:4,globalWindowLiveCount:4},{firstGroupId:2,secondGroupId:6,globalWindowCount:3,globalWindowLiveCount:3}].filter(c=>selectedNations.filter(n=>n.uidObservations.some(o=>o.groupId===c.firstGroupId)&&n.uidObservations.some(o=>o.groupId===c.secondGroupId)).length>=2),uidCombinationsOmitted:false,uidTransitionWindows,uidTransitionWindowsOmitted:false,uidTransitionOverlaps,uidTransitionOverlapsOmitted:false,networkEdges,networkReports,networkEdgesOmitted:false,networkCorrelations:[...pairs.values()],networkCorrelationsOmitted:false,
        customization:customizationFixture(rows,selected,now),progression:progressionFixture(selected,now)};
}


// Optional contextual economy evidence. Both ends must be in the explicitly
// loaded group; no balance/ledger, note text or inferred completion time.
export function multiEconomicsFixture(state:LabState,args:Args) {
    if (state.profile!=='officer'||state.guild!==guilds[0].id) throw new Error('Internal Affairs role required.');
    if (Object.keys(args).some(k=>k!=='nations'&&k!=='days')) throw new Error('Lab fixture: unsupported related transaction argument.');
    const {nations:selector,days}=args;
    if (typeof selector!=='string'||! /^(?:nation:)?\d+(?:\s*,\s*(?:nation:)?\d+)*$/i.test(selector.trim()))
        throw new Error('Select exact nation IDs for related transactions.');
    if (days!=='30'&&days!=='90') throw new Error('Use a 30 or 90 day window.');
    const now=Date.now(), windowStartMs=now-Number(days)*DAY_MS;
    const existing=population(now);
    const selected=scope(selector,existing), nationIds=[...selected].sort((a,b)=>a-b);
    if(nationIds.length<2||nationIds.length>40) throw new Error('Select between 2 and 40 nations.');
    const since=(day:number,hour=0)=>now-day*DAY_MS-hour*3_600_000;
    const trade=(tradeId:number,sellerNationId:number,buyerNationId:number,resource:string,quantity:number,pricePerUnit:number,
        day:number,priceBand:'LOW'|'HIGH',referencePricePerUnit:number|null,knownAcceptance=false)=>{
        const offeredAtMs=since(day);
        return {tradeId,sellerNationId,buyerNationId,offeredAtMs,acceptedAtMs:knownAcceptance?offeredAtMs+15*60_000:null,
            resource,quantity,pricePerUnit,totalMoney:quantity*pricePerUnit,priceBand,
            referencePricePerUnit,priceRatio:referencePricePerUnit===null?null:pricePerUnit/referencePricePerUnit};
    };
    const trades=[
        trade(970001,92101,92001,'FOOD',20_000,1,2,'LOW',120),
        trade(970002,92001,92101,'STEEL',250,12_000,6,'HIGH',3000,true),
        trade(970003,95002,95025,'GASOLINE',1500,1,12,'LOW',null),
        trade(970004,92101,95002,'MUNITIONS',375,14_000,18,'HIGH',2800),
        trade(970005,92101,92001,'FOOD',8_000,1,46,'LOW',110),
        trade(970006,92007,95017,'ALUMINUM',300,1,10,'LOW',2500),
    ].filter(t=>selected.has(t.sellerNationId)&&selected.has(t.buyerNationId)&&t.offeredAtMs>=windowStartMs);
    const transfers=[
        {transactionId:980001,senderNationId:92001,receiverNationId:92101,transferredAtMs:since(3,5),resources:{MONEY:3_250_000,STEEL:480,FOOD:1200}},
        {transactionId:980002,senderNationId:95025,receiverNationId:95002,transferredAtMs:since(14),resources:{MONEY:420_000,URANIUM:13.5}},
        {transactionId:980003,senderNationId:92001,receiverNationId:92101,transferredAtMs:since(47),resources:{OIL:625}},
        {transactionId:980004,senderNationId:95017,receiverNationId:92007,transferredAtMs:since(5),resources:{MONEY:900_000}},
    ].filter(t=>selected.has(t.senderNationId)&&selected.has(t.receiverNationId)&&t.transferredAtMs>=windowStartMs);
    return {generatedAtMs:now,windowStartMs,nationIds,trades,transfers,tradesOmitted:false,transfersOmitted:false};
}
