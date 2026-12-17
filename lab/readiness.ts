import { builtUnitCaps, type LabNation } from "./nations";

// Source-shaped examples, not a live audit or recruitment model.
export function readinessValues(n: LabNation): Record<string, string | number> {
    const caps = builtUnitCaps(n);
    return {
        "{lastactivems}": n.id === 92103 ? 0 : n.active_ms,
        "{getmmrbuildingdecimal}": [...n.buildingMMR].join("/"),
        "{getmmrunitdecimal}": [n.soldier / (n.cities * 3000), n.tank / (n.cities * 250), n.aircraft / (n.cities * 15), n.ship / (n.cities * 5)].map(x => Number(x.toFixed(2))).join("/"),
        "{getspies}": n.id === 92103 ? 0 : n.spies,
        "{getspycap}": caps.spy_cap,
        "{dayssincelastspybuy}": n.id === 92103 ? Number(9223372036854775807n) : n.id === 92001 ? 3 : 0,
        "{getunitcap(unit:SOLDIER checkBuildingsAndPop:true)}": caps.soldier_cap,
        "{getunitcap(unit:TANK checkBuildingsAndPop:true)}": caps.tank_cap,
        "{getunitcap(unit:AIRCRAFT checkBuildingsAndPop:true)}": caps.aircraft_cap,
        "{getunitcap(unit:SHIP checkBuildingsAndPop:true)}": caps.ship_cap,
        "{getoff}": n.off, "{getdef}": n.def,
    };
}
