import type { FlattenedSettingsItem, SettingRow } from "../settingsDomain";
import type { ChannelChoice } from "../defenseChannelChoices";
import SettingsCategorySection, { SettingsCategoryHeader, SettingsSubgroupHeader } from "./SettingsCategorySection";

export default function SettingsFlattenedItem({
    item,
    showCategorySeparator,
    isHighlighted,
    showGroupContext = false,
    channelDirectory,
    onEdit,
    onShowHelp,
    onRefreshSetting,
}: {
    item: FlattenedSettingsItem;
    showCategorySeparator: boolean;
    isHighlighted: boolean;
    showGroupContext?: boolean;
    channelDirectory?: readonly ChannelChoice[];
    onEdit: (row: SettingRow) => void;
    onShowHelp: (row: SettingRow) => void;
    onRefreshSetting: (settingKey: string) => void;
}) {
    return (
        <div data-settings-item-key={item.key}>
            {item.kind === "category"
                ? (
                    <SettingsCategoryHeader
                        category={item.category}
                        settingCount={item.settingCount}
                        showSeparator={showCategorySeparator}
                    />
                )
                : item.kind === "subgroup"
                ? (
                    <SettingsSubgroupHeader
                        category={item.category}
                        subgroup={item.subgroup}
                        settingCount={item.settingCount}
                    />
                )
                : (
                    <SettingsCategorySection
                        row={item.row}
                        subgroupPosition={item.subgroupPosition}
                        isHighlighted={isHighlighted}
                        showGroupContext={showGroupContext}
                        channelDirectory={channelDirectory}
                        onEdit={onEdit}
                        onShowHelp={onShowHelp}
                        onRefreshSetting={onRefreshSetting}
                    />
                )}
        </div>
    );
}
