import { TabDefault } from '@/lib/layouts/types';
import { LAYOUT_RENDERERS } from "@/lib/layoutRenderers";
import { DBNATION_MMR_CAPS } from './dbNationReadiness';
import { CM } from '@/utils/Command';

export const dbNationTab: TabDefault = {
    selections: {
        All: '*',
        'Alliance Nations': '%guild_alliances%',
        'Members (Non VM)': '%guild_alliances%,#ismember',
        'Active Applicant (1d)': '%guild_alliances%,#position=1,#vm_turns=0,#active_m<1440',
        'Inactive Member >5d': '%guild_alliances%,#ismember,#active_m>7200',
        'Inactive Member >1w': '%guild_alliances%,#ismember,#active_m>10080',
        Allies: '~allies,#ismember,#active_m<10800',
        'Allies (underutilized)': '~allies,#active_m<2880,#freeoffensiveslots>0,#tankpct>0.8,#aircraftpct>0.8,#RelativeStrength>1.3,#vm_turns=0,#isbeige=0',
        Enemies: '~enemies,#ismember,#active_m<10800',
        'Enemies (priority)': '~enemies,#cities>10,#active_m<2880,#def<3,#off>0,#vm_turns=0,#isbeige=0,#RelativeStrength>0.7,#fighting(~allies)',
        'Spyable Enemies': '~enemies,#ismember,#active_m<2880,#espionageFull=0',
        'Spy shortfall': '%guild_alliances%,#ismember,#getSpyCapLeft>0,#daysSinceLastSpyBuy>0,#daysSinceLastSpyBuy<9007199254740991',
        'Member Not Verified': '%guild_alliances%,#ismember,#verified=0',
        'Member Not in Guild': '%guild_alliances%,#ismember,#isInAllianceGuild=0',
        'Member Not in Milcom Guild': '%guild_alliances%,#ismember,#isInMilcomGuild=0',
        'Low Tier, Not Raiding': '%guild_alliances%,#cities<10,#ismember,#active_m<2880,#off<5,#color!=beige,#blockaded=0',
    },
    columns: {
        General: {
            value: CM.placeholders('DBNation').array()
                .add({ cmd: 'getmarkdownurl', alias: 'Nation' })
                .add({ cmd: 'getallianceurlmarkup', alias: 'AA' })
                .add({ cmd: 'getagedays', alias: 'Age' })
                .add({ cmd: 'getcolor', alias: 'Color' })
                .add({ cmd: 'getcities', alias: 'Cities' })
                .add({ cmd: 'getscore', alias: 'Score' })
                .shorten().build2d(),
            sort: [{ idx: 1, dir: 'desc' }, { idx: 5, dir: 'desc' }],
        },
        MMR: {
            value: CM.placeholders('DBNation').array()
                .add({ cmd: 'getmarkdownurl', alias: 'Nation' })
                .add({ cmd: 'getallianceurlmarkup', alias: 'Alliance' })
                .add({ cmd: 'getmmrbuildingdecimal', alias: 'Building MMR' })
                .add({ cmd: 'getmmrunitdecimal', alias: 'Unit MMR' })
                .add({ cmd: 'getcities', alias: 'Cities' })
                .add({ cmd: 'lastactivems', alias: 'Last active' })
                .add({ cmd: 'getposition', alias: 'Position' })
                .add({ cmd: 'getsoldiers', alias: 'Soldiers' })
                .add({ cmd: 'gettanks', alias: 'Tanks' })
                .add({ cmd: 'getaircraft', alias: 'Aircraft' })
                .add({ cmd: 'getships', alias: 'Ships' })
                .add({ cmd: 'getspies', alias: 'Spies' })
                .add({ cmd: 'getspycap', alias: 'Spy cap' })
                .add({ cmd: 'dayssincelastspybuy', alias: 'Last spy buy (days)' })
                .addRaw(DBNATION_MMR_CAPS.SOLDIER, 'Soldier cap')
                .addRaw(DBNATION_MMR_CAPS.TANK, 'Tank cap')
                .addRaw(DBNATION_MMR_CAPS.AIRCRAFT, 'Aircraft cap')
                .addRaw(DBNATION_MMR_CAPS.SHIP, 'Ship cap')
                .add({ cmd: 'getoff', alias: 'Off. wars' })
                .add({ cmd: 'getdef', alias: 'Def. wars' })
                .shorten().build2d(),
            sort: [{ idx: 4, dir: 'desc' }],
            columnRenderers: {
                '{getspies}': LAYOUT_RENDERERS.knownSpies,
                '{dayssincelastspybuy}': LAYOUT_RENDERERS.lastSpyBuy,
                '{getmmrbuildingdecimal}': LAYOUT_RENDERERS.buildingMmr,
                '{getmmrunitdecimal}': LAYOUT_RENDERERS.unitMmr,
                '{lastactivems}': LAYOUT_RENDERERS.lastActive,
            },
        },
    },
};
