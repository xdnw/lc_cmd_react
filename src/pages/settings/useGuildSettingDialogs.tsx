import { useCallback } from "react";

import { useDialog } from "@/components/layout/DialogContext";
import MarkupRenderer from "@/components/ui/MarkupRenderer";

import { getSettingTitle, getSettingCategoryTitle, getSettingSubgroupTitle, hasVisibleSettingsSubgroup, type SettingRow } from "./settingsDomain";
import SettingClearAction from "./components/SettingClearAction";
import SettingEditDialog from "./components/SettingEditDialog";
import { APPLICANT_MAIL_SETTING, applicantMailBlocker } from "./applicantMailSettings";

function SettingClearDialogContent({
    row,
    onRefreshSetting,
}: {
    row: SettingRow;
    onRefreshSetting: (settingKey: string) => void | Promise<string | null | void>;
}) {
    const handleClearSuccess = useCallback(() => {
        onRefreshSetting(row.settingKey);
    }, [onRefreshSetting, row.settingKey]);

    return (
        <div className="space-y-3 text-sm">
            <p className="text-foreground/80">
                Clear the current value for <span className="font-medium text-foreground">{row.settingKey}</span>?
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <SettingClearAction
                    settingKey={row.settingKey}
                    hasValue={row.value.hasValue}
                    onSuccess={handleClearSuccess}
                />
            </div>
        </div>
    );
}

export function useGuildSettingDialogs(onRefreshSetting: (settingKey: string) => void | Promise<string | null | void>, settingsRows?: readonly SettingRow[]) {
    const { showDialog } = useDialog();

    const openEditDialog = useCallback((row: SettingRow) => {
        if (!row.flags.isAllowed) return;
        showDialog(
            getSettingTitle(row.settingKey),
            <SettingEditDialog row={row} onRefreshSetting={onRefreshSetting} applicantSettings={row.settingKey === APPLICANT_MAIL_SETTING ? settingsRows : undefined} />,
            {
                header: (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pr-8">
                        <div className="wrap-break-word text-base font-semibold tracking-tight text-foreground">{getSettingTitle(row.settingKey)}</div>
                        <span className="text-[11px] text-muted-foreground">{row.settingKey}</span>
                    </div>
                ),
            },
        );
    }, [onRefreshSetting, settingsRows, showDialog]);

    const openHelpDialog = useCallback((row: SettingRow) => {
        showDialog(
            row.settingKey,
            <div className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{row.metadata.argType}</span>
                    <span>{getSettingCategoryTitle(row.metadata.category)}</span>
                    {hasVisibleSettingsSubgroup(row.metadata.subgroup) ? <span>{getSettingSubgroupTitle(row.metadata.subgroup)}</span> : null}
                </div>
                {!row.flags.isAllowed && <div className="text-destructive"><MarkupRenderer content={applicantMailBlocker(row, row.flags.availabilityReason || "Cannot edit in this server.")} /></div>}
                <div className="wrap-break-word text-foreground">
                    <MarkupRenderer content={row.metadata.helpFull || row.metadata.helpShort} />
                </div>
            </div>,
        );
    }, [showDialog]);

    const openClearDialog = useCallback((row: SettingRow) => {
        if (!row.flags.isAllowed || !row.value.hasValue || row.settingKey === APPLICANT_MAIL_SETTING) {
            return;
        }

        showDialog(
            `Clear ${row.settingKey}`,
            <SettingClearDialogContent row={row} onRefreshSetting={onRefreshSetting} />,
        );
    }, [onRefreshSetting, showDialog]);

    return {
        openEditDialog,
        openHelpDialog,
        openClearDialog,
    };
}
