import { guilds, nations, wars, type LabNation } from './nations';
import { readinessValues } from "./readiness";
import { alliancePeriodFixture } from "./alliancePeriod";

// The same known synthetic alliance used by /who: source TABLE(Alliance) returns
// the requested expression header and one data row. No actual historical loot; Copper has a sample observed stockpile, Harbor has no observation.
// Land, date and cost are sample snapshot values; not computed live valuations.
const member = (n: LabNation) => n.position > 1 && n.vm_turns === 0;
const taxable = (n: LabNation) => member(n) && ![1,5].includes(n.color_id);
const sum = (group: LabNation[], value: (n: LabNation) => number) => group.reduce((t,n)=>t+value(n),0);
const active = (n: LabNation) => Date.now()-n.active_ms < 7200*60000;
const allianceNations = (id: number, population: readonly LabNation[] = nations) => population.filter(n=>n.alliance_id===id);

export function allianceTable(selection: string | undefined, columns: (string | undefined)[], population: readonly LabNation[] = nations) {
    const period = alliancePeriodFixture(selection, columns);
    if (period) return period;
    if (selection === '*') {
        // Bounded, source-shaped public directory fixture. These additional
        // synthetic comparison rows deliberately do not seed unrelated profiles.
        const keys = ['{getid}', '{getname}', '{getacronym}', '{getscore}', '{getcities}', '{countmembers}'];
        const supported = [...keys, '{getrevenueconverted}', '{getcostconverted}'];
        if (!columns.every(column => column && supported.includes(column))) throw new Error('Lab fixture: unsupported alliance directory projection');
        const seeded = guilds.map(g => {
            const members = allianceNations(g.alliance, population).filter(member);
            return [g.alliance, g.allianceName, g.alliance === 91001 ? 'CC' : 'HC', sum(members, n => n.score), sum(members, n => n.cities), members.length];
        });
        const comparison = labDirectoryComparisonRows();
        const project = (row: (string | number)[]) => columns.map(expression => {
            const index = keys.indexOf(expression!);
            if (index >= 0) return row[index];
            if (expression === '{getrevenueconverted}') return Number(row[0]) * 75.5;
            if (expression === '{getcostconverted}') return Number(row[0]) * 15000;
            throw new Error('Unsupported alliance measure');
        });
        return { cells: [columns, ...[...seeded, ...comparison].map(row => project([...row]))],
            renderers: columns.map(column => column === '{getname}' || column === '{getacronym}' ? 'normal' : 'comma'), errors: [] };
    }
    const guild = guilds.find(g=>[String(g.alliance),'aa:'+g.alliance,g.allianceName.toLowerCase()].includes(selection?.toLowerCase()??''));
    if (!guild) throw new Error('Lab fixture: unknown alliance');
    const group = allianceNations(guild.alliance, population), members = group.filter(member);
    const rank = [...guilds].sort((a,b)=>sum(allianceNations(b.alliance, population).filter(member),n=>n.score)-sum(allianceNations(a.alliance, population).filter(member),n=>n.score))
        .findIndex(g=>g.alliance===guild.alliance)+1;
    const copper = guild.alliance===91001;
    const values: Record<string,unknown> = {
        '{getname}':guild.allianceName, '{getid}':guild.alliance, '{getrank}':rank,
        '{getacronym}':copper?'CC':'HC', '{getflag}':'', '{getforum_link}':'', '{getdiscord_link}':'', '{getwiki_link}':'',
        '{getdatecreated}':Date.UTC(2022,copper?3:6,1), '{getcolor}':copper?'BLUE':'GREEN',
        '{getscore}':sum(members,n=>n.score), '{getestimatedstockpilevalue}':copper?12500432.45:0, '{getestimatedstockpile}':copper?{money:4200000.45,food:14250,steel:1250.75,aluminum:742.5}:{}, '{getlootvalue(score: 1)}':copper?12500432.45*Math.min(5000/Math.max(1,sum(members,n=>n.score)),10000)/30000:0,
        '{getrevenueconverted}':sum(members.filter(taxable),n=>n.revenueWorth),
        '{getcostconverted}':copper?12200000000:23500000000,
        '{countmembers}':members.length, '{countnations(filter: #position=1)}':group.filter(n=>n.position===1).length,
        '{countnations(filter: #isTaxable)}':group.filter(taxable).length, '{getnumtreasures}':0,
        '{countnations(filter: #color=gray,#vm_turns=0)}':group.filter(n=>n.color_id===5 && !n.vm_turns).length,
        '{countnations(filter: #color=gray,#vm_turns=0,#active_m<7200)}':group.filter(n=>n.color_id===5 && !n.vm_turns && active(n)).length,
        '{countnations(filter: #cities<10,#FreeOffensiveSlots>0,(#color!=beige|#isblockaded=0))}':
            group.filter(n=>n.cities<10 && n.max_off>n.off && (n.color_id!==1 || !wars.some(w=>w.blockader && w.blockader!==n.id && (w.attacker===n.id || w.defender===n.id)))).length,
        '{getcities}':sum(members,n=>n.cities),
        '{getaverage(attribute: avgland filter: #position>1,#vm_turns=0)}':copper?2500:2400,
        '{getaverage(attribute: avg_infra filter: #position>1,#vm_turns=0)}':sum(members,n=>n.avg_infra)/Math.max(1,members.length),
        '{gettotal(attribute: cityvalue filter: #position>1,#vm_turns=0)}':copper?3000000000:5600000000,
    };
    if (columns.some(col=>!col || !(col in values))) throw new Error('Lab fixture: unsupported alliance table column');
    const renderers = columns.map(col=>col==='{getcolor}'?'color':typeof values[col!]==='number'?'comma':typeof values[col!]==='string'?'normal':null);
    return { cells:[columns,columns.map(col=>values[col!])], renderers, errors:[] };
}

// Bounded continuation selectors from the existing alliance page. No general
// placeholder expression interpreter: unsupported selectors/columns still fail.
export function allianceRosterTable(selection: string | undefined, columns: (string | undefined)[], population: readonly LabNation[] = nations) {
    const match = selection?.match(/^AA:(91001|91002),(#position>1,#vm_turns=0|#position=1|#isTaxable|#color=gray,#vm_turns=0(?:,#active_m<7200)?|#cities<10,#FreeOffensiveSlots>0,\(#color!=beige\|#isblockaded=0\))$/);
    if (!match) return undefined;
    const [ , id, filter ] = match;
    const group = allianceNations(Number(id), population).filter(n=>
        filter==='#position>1,#vm_turns=0'?member(n):
        filter==='#position=1'?n.position===1:
        filter==='#isTaxable'?taxable(n):
        filter.startsWith('#color=gray')?n.color_id===5 && !n.vm_turns && (!filter.includes('#active_m') || active(n)):
        n.cities<10 && n.max_off>n.off && (n.color_id!==1 || !wars.some(w=>w.blockader && w.blockader!==n.id && (w.attacker===n.id || w.defender===n.id))));
    const values = (n:LabNation): Record<string,string|number> => ({
        '{getnation_id}':n.id, '{getnation}':n.nation, '{getleader}':n.leader, '{getalliance_id}':n.alliance_id,
        '{getalliancename}':n.alliance, '{getposition}':n.position, '{getcities}':n.cities,
        '{getactive_m}':Math.floor((Date.now()-n.active_ms)/60000), '{getvm_turns}':n.vm_turns, '{getscore}':n.score,
        ...readinessValues(n),
        '{getsoldiers}':n.soldier, '{gettanks}':n.tank, '{getaircraft}':n.aircraft, '{getships}':n.ship, '{getavg_infra}':n.avg_infra,
    });
    const available = values(nations[0]);
    if (columns.some(col=>!col || !(col in available))) throw new Error('Lab fixture: unsupported alliance roster column');
    return {cells:[columns,...group.map(n=>columns.map(col=>values(n)[col!]))],
        renderers:columns.map(col=>typeof available[col!] === 'number'?'comma':'normal'),errors:[]};
}

// Directory-only comparison subjects, without fabricated individual nation profiles.
export function labDirectoryComparisonRows() {
    const regions = ['Amber', 'Northern', 'Silver', 'Eastern', 'Crimson', 'Azure', 'Golden', 'Western'];
    const names = ['League', 'Harbor', 'Union', 'Territories', 'Frontier', 'Republic'];
    return regions.flatMap((region, i) => names.map((name, j) => {
        const n = i * names.length + j;
        const count = 1 + (n * 13 % 55);
        return [91100 + n, region + ' ' + name, region[0] + name[0], (count * (1900 + n * 15)), count * (11 + n % 12), count] as const;
    }));
}
