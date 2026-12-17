import { COMMANDS } from '@/lib/commands';
import { TabDefault } from '@/lib/layouts/types';
import { CM } from '@/utils/Command';

export const resourceTypeTab: TabDefault = {
    selections: {
        All: '*',
        Raws: 'raws',
        Manufactured: 'manu',
        ...Object.fromEntries(COMMANDS.options.ResourceType.options.map((type) => [type, type])),
    },
    columns: {
        Price: {
            value: CM.placeholders('ResourceType').array()
                .add({ cmd: 'getname', alias: 'Resource' })
                .add({ cmd: 'gethigh', alias: 'Buy $/unit' })
                .add({ cmd: 'getlow', alias: 'Sell $/unit' })
                .add({ cmd: 'getmargin', alias: 'Spread $/unit' })
                .shorten().build2d(),
            sort: { idx: 0, dir: 'asc' },
        },
    },
};
