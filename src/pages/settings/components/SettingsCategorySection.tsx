import type { GuildSettingCategory, GuildSettingSubgroup } from "@/lib/apitypes";
import { getSettingCategoryTitle, getSettingSubgroupTitle, hasVisibleSettingsSubgroup, type SettingRow as SettingRowModel } from "../settingsDomain";
import SettingRow from "./SettingRow";
import type { ChannelChoice } from "../defenseChannelChoices";

export function SettingsCategoryHeader({
    category, settingCount, showSeparator = false,
}: { category: GuildSettingCategory; settingCount: number; showSeparator?: boolean }) {
    return (
        <div className={`flex items-baseline justify-between gap-2 border-b border-border px-2 pb-1.5 ${showSeparator ? "pt-4" : "pt-1"}`}>
            <h2 className="text-base font-semibold tracking-tight">{getSettingCategoryTitle(category)}</h2>
            <span className="text-xs tabular-nums text-muted-foreground">{settingCount}</span>
        </div>
    );
}

export function SettingsSubgroupHeader({ subgroup }: {
    category: GuildSettingCategory; subgroup: GuildSettingSubgroup; settingCount: number;
}) {
    if (!hasVisibleSettingsSubgroup(subgroup)) return null;
    return <h3 className="px-2 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{getSettingSubgroupTitle(subgroup)}</h3>;
}

export default function SettingsCategorySection({
    row, subgroupPosition, isHighlighted = false, showGroupContext = false, channelDirectory, onEdit, onShowHelp, onRefreshSetting,
}: {
    row: SettingRowModel;
    subgroupPosition: "first" | "middle" | "last" | "only";
    isHighlighted?: boolean;
    showGroupContext?: boolean;
    channelDirectory?: readonly ChannelChoice[];
    onEdit: (row: SettingRowModel) => void;
    onShowHelp: (row: SettingRowModel) => void;
    onRefreshSetting: (settingKey: string) => void;
}) {
    return <SettingRow row={row} subgroupPosition={subgroupPosition} isHighlighted={isHighlighted}
        showGroupContext={showGroupContext} channelDirectory={channelDirectory} onEdit={onEdit} onShowHelp={onShowHelp} onRefreshSetting={onRefreshSetting} />;
}
