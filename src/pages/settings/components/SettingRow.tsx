import { useCallback } from "react";
import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { Button } from "@/components/ui/button";
import ConfirmCommandActionButton from "@/components/cmd/ConfirmCommandActionButton";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DEFENSE_CHANNEL_SETTING, getRequiredSettingKey, getSettingCategoryTitle, getSettingSubgroupTitle, getSettingTitle, hasVisibleSettingsSubgroup, type SettingRow } from "../settingsDomain";
import SetupValue from "./SetupValue";
import type { ChannelChoice } from "../defenseChannelChoices";
import SettingClearAction from "./SettingClearAction";
import { APPLICANT_MAIL_SETTING, APPLICANT_MAIL_SUBJECT, APPLICANT_MAIL_TEXT, applicantMailActivation, applicantMailContent, applicantMailBlocker } from "../applicantMailSettings";

const TEST_RECRUIT_COMMAND: ["mail", "recruit"] = ["mail", "recruit"];
const TEST_ARGS = {};

export default function SettingRow({
    row,
    subgroupPosition,
    isHighlighted = false,
    showGroupContext = false,
    channelDirectory,
    onEdit,
    onShowHelp,
    onRefreshSetting,
}: {
    row: SettingRow;
    subgroupPosition: "first" | "middle" | "last" | "only";
    isHighlighted?: boolean;
    showGroupContext?: boolean;
    channelDirectory?: readonly ChannelChoice[];
    onEdit: (row: SettingRow) => void;
    onShowHelp: (row: SettingRow) => void;
    onRefreshSetting: (settingKey: string) => void;
}) {
    const title = getSettingTitle(row.settingKey);
    const activation = row.settingKey === APPLICANT_MAIL_SETTING ? applicantMailActivation(row) : null;
    const applicantContent = row.settingKey === APPLICANT_MAIL_SUBJECT || row.settingKey === APPLICANT_MAIL_TEXT;
    const fullValue = activation ? activation.status : applicantContent ? applicantMailContent(row) : row.value.unreadable ? "Unavailable" : row.value.hasValue ? row.value.displayText || row.value.rawText || "Empty value" : row.value.inherited?.displayText || "Not set";
    const value = row.settingKey === "RECRUIT_MESSAGE_CONTENT" || row.settingKey === "MAIL_NEW_APPLICANTS_TEXT"
        ? fullValue.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || "Formatted message" : fullValue;
    const setup = row.settingKey === "ALLIANCE_ID" || row.settingKey === DEFENSE_CHANNEL_SETTING || row.settingKey === "RECRUIT_MESSAGE_OUTPUT" || (row.flags.isChannelType && /^<#\d+>$/.test(row.value.rawText || row.value.inherited?.rawText || ""));
    const editLabel = activation?.label ?? (row.flags.invalid ? "Repair" : row.value.hasValue ? "Edit" : "Set");
    const edit = useCallback(() => onEdit(row), [onEdit, row]);
    const help = useCallback(() => onShowHelp(row), [onShowHelp, row]);
    const refresh = useCallback(() => onRefreshSetting(row.settingKey), [onRefreshSetting, row.settingKey]);
    const issue = !row.flags.isAllowed ? row.flags.availabilityReason || "Cannot edit in this server" : row.rowParseErrors[0];
    const requirement = getRequiredSettingKey(issue);
    return (
        <div className={cn("border-b border-border/50 px-2 py-1.5 transition-colors", subgroupPosition === "last" ? "border-b-0" : "", isHighlighted && "rounded bg-primary/10 ring-1 ring-primary/40")}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(8rem,1fr)_minmax(6rem,auto)] lg:items-center">
                <div className="min-w-0">
                    <button type="button" className="max-w-full text-left text-sm font-medium wrap-break-word underline decoration-dotted decoration-muted-foreground/50 underline-offset-2 hover:text-primary focus-visible:underline" title={row.settingKey} aria-label={`Help for ${title}`} onClick={help}>{title}</button>
                    {showGroupContext && <div className="text-xs text-muted-foreground">{getSettingCategoryTitle(row.metadata.category)}{hasVisibleSettingsSubgroup(row.metadata.subgroup) ? ` · ${getSettingSubgroupTitle(row.metadata.subgroup)}` : ""}</div>}
                    {row.settingKey === "RECRUIT_MESSAGE_OUTPUT" && row.flags.isAllowed && <div className="text-xs text-muted-foreground">Set to enable automatic recruitment; remove to disable.</div>}
                    {issue && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground wrap-break-word">{requirement === APPLICANT_MAIL_SETTING ? <>First <ContextPreservingLink className="text-primary hover:underline" to={`/settings?focus=${requirement}`}>set applicant mail to disabled</ContextPreservingLink></> : requirement ? <>Requires <ContextPreservingLink className="text-primary hover:underline" to={`/settings?focus=${requirement}`}>{getSettingTitle(requirement)}</ContextPreservingLink></> : <MarkupRenderer content={applicantMailBlocker(row, issue)} />}</div>}
                </div>
                <div className="col-start-1 row-start-2 min-w-0 lg:col-start-2 lg:row-start-1">
                    {setup ? <div className="text-sm min-w-0 wrap-break-word"><SetupValue row={row} link channelDirectory={channelDirectory} /></div> : <Tooltip>
                        <TooltipTrigger asChild><span tabIndex={0} className={cn("block max-w-full truncate text-sm", !row.value.hasValue && !row.value.inherited && "text-muted-foreground", row.flags.invalid && "text-destructive")}>{value}</span></TooltipTrigger>
                        <TooltipContent className="max-w-[min(32rem,calc(100vw-2rem))] wrap-break-word whitespace-pre-wrap">{value}</TooltipContent>
                    </Tooltip>}
                    {row.value.inherited && <div className="text-xs text-muted-foreground">Inherited</div>}
                    {row.flags.invalid && <div className="text-xs text-destructive">Needs repair</div>}
                </div>
                <div className="col-start-2 row-span-2 row-start-1 lg:col-start-3 lg:row-span-1">
                    <div className="flex flex-wrap justify-end items-center gap-1">
                    {row.flags.isAllowed && <Button variant={activation || row.flags.invalid || !row.value.hasValue ? "outline" : "ghost"} size="sm" onClick={edit} aria-label={`${editLabel} ${title}`}>{editLabel}</Button>}
                    {row.flags.isAllowed && !activation && <SettingClearAction settingKey={row.settingKey} hasValue={row.value.hasValue} onSuccess={refresh} />}
                    </div>
                </div>
                {row.settingKey === "RECRUIT_MESSAGE_OUTPUT" && row.flags.isAllowed && row.value.hasValue && !row.value.unreadable && !row.flags.invalid && <div className="col-span-full flex justify-end">
                    <ConfirmCommandActionButton command={TEST_RECRUIT_COMMAND} args={TEST_ARGS} label="Send test mail" confirmLabel="Send to bot creator" buttonVariant="ghost" onReadback={refresh} showResultDialog />
                </div>}
            </div>
        </div>
    );
}
