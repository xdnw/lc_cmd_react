import { COMMANDS } from '@/lib/commands';
import { LAYOUT_PACK_SEPARATOR, LAYOUT_RENDERERS } from '@/lib/layoutRenderers';
import { defineConfigurableColumns, type LayoutColumnTemplateBuilder } from '@/lib/layouts/configurable';
import { layoutVar, type LayoutRawTemplate, type LayoutVarRef, type TabDefault } from '@/lib/layouts/types';
import { CM } from '@/utils/Command';

type TierBand = (typeof tierBands)[number];

function createStartEndVariables(startDesc: string, endDesc = 'End of comparison (now by default).') {
    return {
        start: {
            defaultValue: '30d',
            label: 'Start',
            desc: startDesc,
        },
        end: {
            defaultValue: '0d',
            label: 'End',
            desc: endDesc,
        },
    } as const;
}

function createBaselineCurrentVariables(baselineDesc: string, currentDesc: string) {
    return {
        baseline: {
            defaultValue: '30d',
            label: 'Baseline',
            desc: baselineDesc,
        },
        current: {
            defaultValue: '0d',
            label: 'Current',
            desc: currentDesc,
        },
    } as const;
}

function getBandMax(band: TierBand): number | undefined {
    return 'max' in band ? band.max : undefined;
}

function startEndArgs() {
    return {
        start: layoutVar('start'),
        end: layoutVar('end'),
    } as const;
}

function baselineCurrentRefs(tpl: LayoutColumnTemplateBuilder<'DBAlliance', 'current' | 'baseline'>) {
    return {
        current: tpl.rawVar('current'),
        baseline: tpl.rawVar('baseline'),
    } as const;
}

function allianceTierCountRaw<V extends string>(
    tpl: LayoutColumnTemplateBuilder<'DBAlliance', V>,
    timestamp: string | LayoutVarRef<V>,
    minCities: number,
    maxCities?: number
) {
    const cityRange = minCities <= 0 && maxCities == null
        ? ''
        : (maxCities == null
            ? `,#cities>=${minCities}`
            : `,#cities>=${minCities},#cities<=${maxCities}`);
    return tpl.rawSubCommand(
        'getnations',
        {
            filter: `#ismember${cityRange}`,
            timestamp,
        },
        'countnations',
    );
}

// Locutus math treats a nonnumeric divisor as a null result. Guard the
// divisor before division (rather than returning Infinity/NaN on empty
// alliances or zero/negative revenue). This stays a native editable numeric
// expression for table queries, shared URLs and sheets.
function positiveDenominatorRatio<V extends string>(
    tpl: LayoutColumnTemplateBuilder<'DBAlliance', V>,
    numerator: LayoutRawTemplate<V>,
    denominator: LayoutRawTemplate<V>,
): LayoutRawTemplate<V> {
    return tpl.rawConcat(numerator, '/(', denominator, '>0?', denominator, ':NA)');
}

function packTierValues<V extends string>(
    tpl: LayoutColumnTemplateBuilder<'DBAlliance', V>,
    currentValue: LayoutRawTemplate<V>,
    baselineValue: LayoutRawTemplate<V>
): LayoutRawTemplate<V> {
    return tpl.rawConcat(currentValue, LAYOUT_PACK_SEPARATOR, baselineValue);
}

const tierBands = [
    { label: 'c1-c9', min: 1, max: 9 },
    { label: 'c10-c19', min: 10, max: 19 },
    { label: 'c20-c29', min: 20, max: 29 },
    { label: 'c30-c39', min: 30, max: 39 },
    { label: 'c40-c49', min: 40, max: 49 },
    { label: 'c50+', min: 50 },
] as const;

export const dbAllianceTab: TabDefault = {
    selections: {
        All: '*',
        'All (>0 active member)': '*,#countNations("#ismember,#active_m<10080")>0',
        'Top 10': '*,#rank<=10',
        'Top 15': '*,#rank<=15',
        'Top 25': '*,#rank<=25',
        'Top 50': '*,#rank<=50',
        'Guild Alliances': '%guild_alliances%',
    },
    columns: {
        General: {
            value: CM.placeholders('DBAlliance').array()
                .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                .add({ cmd: 'getscore', alias: 'Score' })
                .add({ cmd: 'getcities', alias: 'Cities' })
                .add({ cmd: 'getcolor', alias: 'Color' })
                .add({ cmd: 'countnations', args: { filter: '#position>1' }, alias: 'Members' })
                .shorten().build2d(),
            sort: { idx: 2, dir: 'desc' },
        },
        Militarization: {
            value: CM.placeholders('DBAlliance').array()
                .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                .add({ cmd: 'getmetricat', args: { metric: 'TANK_PCT' }, alias: 'Tank%' })
                .add({ cmd: 'getmetricat', args: { metric: 'AIRCRAFT_PCT' }, alias: 'Air%' })
                .add({ cmd: 'getmetricat', args: { metric: 'TANK_PCT', date: '1d' }, alias: '1d' })
                .add({ cmd: 'getmetricat', args: { metric: 'TANK_PCT', date: '2d' }, alias: '2d' })
                .add({ cmd: 'getmetricat', args: { metric: 'TANK_PCT', date: '5d' }, alias: '5d' })
                .add({ cmd: 'getmetricat', args: { metric: 'TANK_PCT', date: '10d' }, alias: '10d' })
                .add({ cmd: 'getmilitarizationgraph', args: { start: '60d' }, alias: 'Militarization' })
                .shorten().build2d(),
            sort: { idx: 3, dir: 'desc' },
        },
        Revenue: {
            value: CM.placeholders('DBAlliance').array()
                .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                .add({ cmd: 'getrevenueconverted', alias: 'Total' })
                .addMultipleRaw(COMMANDS.options.ResourceType.options.filter((f) => f !== 'CREDITS').map((type) => [`{revenue.${type}}`, type]))
                .shorten().build2d(),
            sort: { idx: 1, dir: 'desc' },
        },
        'City Growth (30d)': {
            ...defineConfigurableColumns('DBAlliance', 'City Growth (30d)', {
                variables: createStartEndVariables('Start of the city comparison (for example: 7d, 14d, 30d).'),
                sort: { idx: 1, dir: 'desc' },
            }, (tpl) => {
                const time = startEndArgs();
                return tpl
                    .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                    .add({ cmd: 'getnetasset', args: { asset: 'cities', ...time }, alias: 'Net cities', renderer: LAYOUT_RENDERERS.signedQuantity })
                    .add({ cmd: 'getnetmembersacquired', args: time, alias: 'Net members', renderer: LAYOUT_RENDERERS.signedQuantity })
                    .add({ cmd: 'getboughtassetcount', args: { assets: 'cities', ...time }, alias: 'Cities bought' })
                    .add({ cmd: 'geteffectiveboughtassetcount', args: { assets: 'cities', ...time }, alias: 'Retained city buys' })
                    .add({ cmd: 'countmembers', alias: 'Members now' })
                    .add({ cmd: 'getcities', alias: 'Cities now' })
                    .add({ cmd: 'getmembershipchangesbyreason', args: { reasons: 'recruited,joined', ...time }, alias: 'Join events' })
                    .add({ cmd: 'getmembershipchangesbyreason', args: { reasons: 'left', ...time }, alias: 'Leave events' })
                    .add({ cmd: 'getmembershipchangeassetcount', args: { reasons: 'joined', assets: 'cities', ...time }, alias: 'Join cities' })
                    .add({ cmd: 'getmembershipchangeassetvalue', args: { reasons: 'joined', assets: 'cities', ...time }, alias: 'Join city value $' })
                    .add({ cmd: 'getmembershipchangeassetcount', args: { reasons: 'recruited', assets: 'cities', ...time }, alias: 'Recruit cities' })
                    .add({ cmd: 'getmembershipchangeassetcount', args: { reasons: 'left', assets: 'cities', ...time }, alias: 'Departing cities' })
                    .add({ cmd: 'getmembershipchangeassetcount', args: { reasons: 'vm_returned', assets: 'cities', ...time }, alias: 'VM return cities' })
                    .add({ cmd: 'getmembershipchangeassetcount', args: { reasons: 'vm_left', assets: 'cities', ...time }, alias: 'VM entry cities' })
                    .add({ cmd: 'getmembershipchangeassetcount', args: { reasons: 'deleted', assets: 'cities', ...time }, alias: 'Deleted nation cities' })
                    .add({ cmd: 'getspendingvalue', args: { assets: 'cities', ...time }, alias: 'City buy value $' })
                    .add({ cmd: 'geteffectivespendingvalue', args: { assets: 'cities', ...time }, alias: 'Retained city value $' })
                    .add({ cmd: 'getnetassetvalue', args: { asset: 'cities', ...time }, alias: 'Net city value $', renderer: LAYOUT_RENDERERS.signedMoney });
            }),
        },
        'Asset Change (30d)': {
            ...defineConfigurableColumns('DBAlliance', 'Asset Change (30d)', {
                variables: createStartEndVariables('Start of the asset and membership comparison.'),
                sort: { idx: 1, dir: 'desc' },
            }, (tpl) => {
                const time = startEndArgs();
                return tpl
                    .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                    .add({ cmd: 'getnetassetvalue', args: { asset: '*', ...time }, alias: 'Assets Δ $', renderer: LAYOUT_RENDERERS.signedMoney })
                    .add({ cmd: 'getnetmembersacquired', args: time, alias: 'Members Δ', renderer: LAYOUT_RENDERERS.signedQuantity })
                    .add({ cmd: 'getnetasset', args: { asset: 'cities', ...time }, alias: 'Cities Δ', renderer: LAYOUT_RENDERERS.signedQuantity })
                    .add({ cmd: 'countmembers', alias: 'Members now' })
                    .add({ cmd: 'getscore', alias: 'Score now' })
                    .add({ cmd: 'getnetassetvalue', args: { asset: 'cities', ...time }, alias: 'Cities Δ $', renderer: LAYOUT_RENDERERS.signedMoney })
                    .add({ cmd: 'getnetassetvalue', args: { asset: 'projects', ...time }, alias: 'Projects Δ $', renderer: LAYOUT_RENDERERS.signedMoney })
                    .add({ cmd: 'getnetassetvalue', args: { asset: 'land', ...time }, alias: 'Land Δ $', renderer: LAYOUT_RENDERERS.signedMoney })
                    .add({ cmd: 'getnetassetvalue', args: { asset: 'infra', ...time }, alias: 'Infra Δ $', renderer: LAYOUT_RENDERERS.signedMoney });
            }),
        },
        'Retained Investment (30d)': {
            ...defineConfigurableColumns('DBAlliance', 'Retained Investment (30d)', {
                variables: createStartEndVariables(
                    'Investment covers cities, projects and land; revenue includes all members during the period.',
                    'End members exclude applicants and VM. Only their purchases and asset changes count toward investment.',
                ),
                sort: { idx: 1, dir: 'desc' },
            }, (tpl) => {
                const time = startEndArgs();
                const members = allianceTierCountRaw(tpl, tpl.rawVar('end'), 0);
                const cityBuys = tpl.rawCommand('geteffectiveboughtassetcount', { assets: 'cities', ...time });
                // Infra is a signed value change (including war losses), so keep
                // it separate from the city, project and land investment ratio.
                const investment = tpl.rawCommand('geteffectivespendingvalue', { assets: 'cities,projects,land', ...time });
                const revenue = tpl.rawCommand('getcumulativerevenuevalue', time);
                return tpl
                    .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                    .addRaw(positiveDenominatorRatio(tpl, cityBuys, members), 'City buys/member')
                    .addRaw(positiveDenominatorRatio(tpl, investment, members), 'Retained $/member')
                    .addRaw(positiveDenominatorRatio(tpl, investment, revenue), 'Retained/revenue')
                    .addRaw(members, 'End members')
                    .addRaw(investment, 'City+proj+land $')
                    .addRaw(revenue, 'Revenue value $')
                    .add({ cmd: 'geteffectivespendingvalue', args: { assets: 'cities', ...time }, alias: 'City buy value $' })
                    .add({ cmd: 'geteffectivespendingvalue', args: { assets: 'projects', ...time }, alias: 'Project buy value $' })
                    .add({ cmd: 'geteffectivespendingvalue', args: { assets: 'land', ...time }, alias: 'Land net $', renderer: LAYOUT_RENDERERS.signedMoney })
                    .add({ cmd: 'geteffectivespendingvalue', args: { assets: 'infra', ...time }, alias: 'Infra net $', renderer: LAYOUT_RENDERERS.signedMoney });
            }),
        },
        'Membership Changes (30d)': {
            ...defineConfigurableColumns('DBAlliance', 'Membership Changes (30d)', {
                variables: createStartEndVariables('Time start for membership change unique nation counts.'),
                sort: { idx: 1, dir: 'desc' },
            }, (tpl) => {
                const time = startEndArgs();
                return tpl
                    .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                    .add({ cmd: 'getnetmembersacquired', args: time, alias: 'Net members', renderer: LAYOUT_RENDERERS.signedQuantity })
                    .add({ cmd: 'countmembers', alias: 'Members now' })
                    .add({ cmd: 'getmembershipchangeuniquenationsbyreason', args: { reasons: 'recruited', ...time }, alias: 'Recruited' })
                    .add({ cmd: 'getmembershipchangeuniquenationsbyreason', args: { reasons: 'joined', ...time }, alias: 'Joined' })
                    .add({ cmd: 'getmembershipchangeuniquenationsbyreason', args: { reasons: 'left', ...time }, alias: 'Left' })
                    .add({ cmd: 'getmembershipchangeuniquenationsbyreason', args: { reasons: 'deleted', ...time }, alias: 'Deleted' })
                    .add({ cmd: 'getmembershipchangeuniquenationsbyreason', args: { reasons: 'vm_left', ...time }, alias: 'Entered VM' })
                    .add({ cmd: 'getmembershipchangeuniquenationsbyreason', args: { reasons: 'vm_returned', ...time }, alias: 'Left VM' })
            }),
        },
        'City Tier Change (30d)': {
            ...defineConfigurableColumns('DBAlliance', 'City Tier Change (30d)', {
                variables: createBaselineCurrentVariables(
                    'Snapshot offset used as the comparison baseline (for example: 30d, 90d, 365d).',
                    'Snapshot offset used as the current comparison point (typically 0d).',
                ),
                sort: { idx: 1, dir: 'desc' },
            }, (tpl) => {
                const withSummary = tpl
                    .add({ cmd: 'getmarkdownurl', alias: 'Alliance' });

                const { current, baseline } = baselineCurrentRefs(withSummary);

                withSummary.addRaw(
                    packTierValues(
                        withSummary,
                        allianceTierCountRaw(withSummary, current, 0),
                        allianceTierCountRaw(withSummary, baseline, 0),
                    ),
                    'Members (+change)',
                    LAYOUT_RENDERERS.numberWithDeltaFromBaseline
                );

                for (const band of tierBands) {
                    const max = getBandMax(band);
                    withSummary.addRaw(
                        packTierValues(
                            withSummary,
                            allianceTierCountRaw(withSummary, current, band.min, max),
                            allianceTierCountRaw(withSummary, baseline, band.min, max),
                        ),
                        band.label,
                        LAYOUT_RENDERERS.numberWithDeltaFromBaseline
                    );
                }

                return withSummary;
            }),
        },
        'Cumulative Revenue (30d)': {
            ...defineConfigurableColumns('DBAlliance', 'Cumulative Revenue (30d)', {
                variables: createStartEndVariables('Time start for cumulative revenue snapshots.'),
                sort: { idx: 1, dir: 'desc' },
            }, (tpl) => {
                const time = startEndArgs();
                const withValue = tpl
                    .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                    .add({ cmd: 'getcumulativerevenuevalue', args: time, alias: 'Revenue $' });

                const resourceColumns = COMMANDS.options.ResourceType.options.filter((f) => f !== 'CREDITS');
                for (const resourceType of resourceColumns) {
                    withValue.addRaw(
                        withValue.rawConcat(
                            '{getcumulativerevenue(start: ',
                            withValue.rawVar('start'),
                            ' end: ',
                            withValue.rawVar('end'),
                            `).${resourceType}}`
                        ),
                        resourceType
                    );
                }
                return withValue;
            }),
        },
        'City Exponent': {
            value: CM.placeholders('DBAlliance').array()
                .add({ cmd: 'getmarkdownurl', alias: 'Alliance' })
                .add({ cmd: 'countmembers', alias: 'Members' })
                .add({ cmd: 'getcities', alias: 'Cities' })
                .add({ cmd: 'getscore', alias: 'Score' })
                .add({ cmd: 'exponentialcitystrength', alias: 'city^3' })
                .add({ cmd: 'exponentialcitystrength', args: { power: '2.5' }, alias: 'city^2.5' })
                .shorten().build2d(),
            sort: { idx: 5, dir: 'desc' },
        },
    },
};
