import ArgInput from "@/components/cmd/ArgInput";
import AllianceRegistrationInput from "./AllianceRegistrationInput";
import SetupValue from "./SetupValue";
import { allianceIds, validAllianceIds, useRegistrationNames } from "../allianceRegistration";
import ListComponent from "@/components/cmd/ListComponent";
import { normalizeArgInitialValue } from "@/components/cmd/argInitialValueNormalization";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import { useSession } from "@/components/api/SessionContext";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryResult } from "@/lib/BulkQuery";
import type { WebTable } from "@/lib/apitypes";
import { TABLE } from "@/lib/endpoints";
import { GUILD_SETTING_COLUMNS, GUILD_SETTING_TABLE_TYPE, DEFENSE_CHANNEL_SETTING, normalizeGuildSettingRows, type SettingRow } from "../settingsDomain";
import { channelMention, useDefenseChannelChoices } from "../defenseChannelChoices";
import { APPLICANT_MAIL_SETTING, APPLICANT_MAIL_SUBJECT, APPLICANT_MAIL_TEXT, applicantMailActivation, applicantMailContent, applicantMailContentKnown, applicantMailBlocker } from "../applicantMailSettings";

const SETTINGS_INFO_COMMAND: ["settings", "info"] = ["settings", "info"];

function currentValue(row: SettingRow): string {
    if (row.settingKey === APPLICANT_MAIL_SETTING) return applicantMailActivation(row).status;
    if (row.settingKey === APPLICANT_MAIL_SUBJECT || row.settingKey === APPLICANT_MAIL_TEXT) return applicantMailContent(row);
    return row.value.unreadable ? "Unavailable" : row.value.hasValue ? row.value.displayText || row.value.rawText : row.value.inherited ? row.value.inherited.displayText : "Not set";
}

function SettingValueInput({
    row, rawMode, draftValue, pickerInitialValue, setOutput, names, channelChoices, onCommitted,
}: {
    row: SettingRow;
    rawMode: boolean;
    draftValue: string;
    pickerInitialValue: string;
    setOutput: (key: string, value: string) => void;
    names: ReadonlyMap<string, string>;
    channelChoices: ReturnType<typeof useDefenseChannelChoices>;
    onCommitted?: () => void;
}) {
    const alliance = row.settingKey === "ALLIANCE_ID";
    const defense = row.settingKey === DEFENSE_CHANNEL_SETTING;
    const channelSetting = defense || row.settingKey === "RECRUIT_MESSAGE_OUTPUT";
    const setup = alliance || channelSetting;
    const { query, channels, options } = channelChoices;
    const unknown = query.isError || channels.some(channel => channel.canBotTalk === undefined);
    const commitOutput = useCallback((key: string, value: string) => { setOutput(key, value); onCommitted?.(); }, [setOutput, onCommitted]);
    const setDraft = useCallback((value: string) => commitOutput("value", value), [commitOutput]);
    const onRawChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value), [setDraft]);
    const onChannelChange = useCallback((_: string, value: string) => setDraft(value), [setDraft]);

    if (rawMode || (!setup && (!row.editor.breakdown || !row.editor.inputSupport.supported))) {
        return <>
            <Textarea aria-label="Setting value text" value={draftValue} onChange={onRawChange} className="min-h-20 font-mono text-xs" />
            {channelSetting && <p className="mt-1 text-xs text-muted-foreground">Use a channel mention or ID from this server. Locutus checks the destination when saving.</p>}
        </>;
    }
    if (alliance) return <AllianceRegistrationInput names={names} value={draftValue} onChange={setDraft} />;
    if (channelSetting) {
        const selected = options.find(option => option.value === channelMention(draftValue));
        return <>
            <ListComponent argName={defense ? "Alert channel" : "Recruitment output channel"} options={options} isMulti={false} initialValue={selected?.value ?? ""} setOutputValue={onChannelChange} loadingOptions={query.isFetching} emptyMessage="No eligible channels" />
            {unknown && <p className="mt-1 text-xs text-muted-foreground">Some channel permissions could not be checked. Enter a channel mention as text if needed.</p>}
            {!unknown && !query.isFetching && options.length === 0 && <p className="mt-1 text-xs text-muted-foreground">No text channels where Locutus can send messages. Check Discord channel permissions.</p>}
        </>;
    }
    return row.editor.breakdown ? <ArgInput argName="value" breakdown={row.editor.breakdown} initialValue={pickerInitialValue} setOutputValue={commitOutput} /> : null;
}

export default function SettingEditDialog({
    row,
    onRefreshSetting,
    applicantSettings,
}: {
    row: SettingRow;
    applicantSettings?: readonly SettingRow[];
    onRefreshSetting: (settingKey: string) => void | Promise<string | null | void>;
}) {
    const { session, refetchSession } = useSession();
    const queryClient = useQueryClient();
    const alliance = row.settingKey === "ALLIANCE_ID";
    const defense = row.settingKey === DEFENSE_CHANNEL_SETTING;
    const channelSetting = defense || row.settingKey === "RECRUIT_MESSAGE_OUTPUT";
    const setup = alliance || channelSetting;
    const names = useRegistrationNames(alliance);
    const needsSessionRefresh = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; if (needsSessionRefresh.current) refetchSession(); };
    }, [refetchSession]);
    const [latestRow, setLatestRow] = useState(row);
    const [readbackError, setReadbackError] = useState<string | null>(null);
    const [readingBack, setReadingBack] = useState(false);
    const [rawMode, setRawMode] = useState(!row.editor.inputSupport.supported && !setup);
    const [reviewed, setReviewed] = useState<string | null>(null);
    const activation = useMemo(() => row.settingKey === APPLICANT_MAIL_SETTING ? applicantMailActivation(row) : null, [row]);
    const applicantContent = row.settingKey === APPLICANT_MAIL_TEXT || row.settingKey === APPLICANT_MAIL_SUBJECT;
    const recruitmentMessage = row.settingKey === "RECRUIT_MESSAGE_CONTENT" || row.settingKey === APPLICANT_MAIL_TEXT;
    const [messagePending, setMessagePending] = useState(false);
    const handleMessageInput = useCallback(() => { if (recruitmentMessage) setMessagePending(true); }, [recruitmentMessage]);
    const handleMessageCommit = useCallback(() => setMessagePending(false), []);
    const channelChoices = useDefenseChannelChoices(channelSetting);
    const { query: channelsQuery, options: channelOptions } = channelChoices;
    const normalizedInitialValue = useMemo(() => {
        if (activation) return activation.next;
        if (alliance) return allianceIds(row.editor.initialValue);
        if (channelSetting) return channelMention(row.editor.initialValue);
        return row.editor.inputSupport.supported && row.editor.breakdown
            ? normalizeArgInitialValue(row.editor.breakdown, row.editor.initialValue)
            : row.editor.initialValue;
    }, [activation, alliance, channelSetting, row.editor]);
    const [draftValue, setDraftValue] = useState(normalizedInitialValue);
    const [pickerInitialValue, setPickerInitialValue] = useState(normalizedInitialValue);
    const initialValues = useMemo(() => ({ key: row.settingKey, value: normalizedInitialValue }), [normalizedInitialValue, row.settingKey]);

    const handleOutputChange = useCallback((output: Record<string, string | string[]>) => {
        const value = output.value;
        const next = typeof value === "string" ? value : Array.isArray(value) ? value.join(",") : "";
        setDraftValue(next);
        setReviewed(previous => previous === next ? previous : null);
    }, []);

    const handleRefreshSetting = useCallback(() => {
        setReadingBack(true);
        void Promise.resolve(onRefreshSetting(row.settingKey)).then(error => {
            if (typeof error === "string") {
                setReadbackError(error);
                return;
            }
            setReadbackError(null);
            {
                const result = queryClient.getQueryData<QueryResult<WebTable>>([TABLE.endpoint.name, {
                    type: GUILD_SETTING_TABLE_TYPE, selection_str: "*", columns: GUILD_SETTING_COLUMNS,
                }]);
                const updated = result?.data && normalizeGuildSettingRows(result.data).rows.find(item => item.settingKey === row.settingKey);
                if (updated) {
                    if (alliance && updated.value.rawText !== row.value.rawText) {
                        needsSessionRefresh.current = true;
                        if (!mounted.current) refetchSession();
                    }
                    setLatestRow(updated);
                }
                else setReadbackError("Could not refresh the current value. Close and refresh settings before retrying.");
            }
        }).catch(() => setReadbackError("Could not refresh the current value. Close and refresh settings before retrying."))
            .finally(() => setReadingBack(false));
    }, [alliance, onRefreshSetting, queryClient, refetchSession, row.settingKey, row.value.rawText]);

    const toggleRaw = useCallback(() => { setPickerInitialValue(draftValue); setRawMode(mode => !mode); }, [draftValue]);
    const changeReview = useCallback((event: ChangeEvent<HTMLInputElement>) => setReviewed(event.target.checked ? draftValue : null), [draftValue]);
    const currentRaw = latestRow.value.rawText;
    const sameValue = alliance
        ? allianceIds(currentRaw).split(",").sort().join(",") === allianceIds(draftValue).split(",").sort().join(",")
        : channelSetting ? channelMention(currentRaw) === channelMention(draftValue) : (recruitmentMessage || applicantContent) ? currentRaw === draftValue : false;
    const selectedChannel = channelOptions.find(option => option.value === channelMention(draftValue));
    const enableBlocked = activation?.next === "true" && !applicantMailContentKnown(applicantSettings ?? []);
    const activationApplied = activation && latestRow.value.hasValue && !latestRow.flags.invalid && latestRow.value.rawText.toLowerCase() === activation.next;
    const disabled = Boolean(enableBlocked || activationApplied) || !latestRow.flags.isAllowed || ((setup || applicantContent || !latestRow.value.hasValue) && !draftValue.trim()) || Boolean(readbackError) || readingBack
        || ((setup || recruitmentMessage || applicantContent) && latestRow.value.hasValue && sameValue)
        || (recruitmentMessage && messagePending)
        || (alliance && (!validAllianceIds(draftValue) || reviewed !== draftValue || Boolean(session?.delegates_to)))
        || (channelSetting && !rawMode && (!selectedChannel || channelsQuery.isFetching || channelsQuery.isError));

    return (
        <CommandDialogForm
            commandPath={SETTINGS_INFO_COMMAND}
            initialValues={initialValues}
            runLabel={activation ? (activation.next === "true" ? "Enable applicant mail" : activation.label === "Disable" ? "Disable applicant mail" : "Save disabled") : "Save"}
            runDisabled={disabled}
            onReadback={handleRefreshSetting}
            onOutputChange={handleOutputChange}
            showCommandTitle={false}
            actionsLayout="sticky"
            shellHint=""
        >
            {({ setOutput }) => (
                <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3 text-sm">
                        <div className="min-w-0">
                            <div className="text-xs text-muted-foreground">{readingBack ? "Refreshing current value…" : latestRow.value.inherited ? "Inherited value" : "Current value"}</div>
                            <div className="mt-0.5 font-medium wrap-break-word whitespace-pre-wrap">
                                {setup ? <SetupValue row={latestRow} link /> : currentValue(latestRow)}
                            </div>
                            {latestRow.flags.invalid && <div className="text-xs text-destructive">Needs repair</div>}
                        </div>
                    </div>
                    {readbackError && <p role="alert" className="text-sm text-destructive">{readbackError}</p>}
                    {!latestRow.flags.isAllowed && <div role="alert" className="text-sm text-destructive"><MarkupRenderer content={applicantMailBlocker(latestRow, latestRow.flags.availabilityReason || "You cannot change this setting.")} /></div>}
                    {alliance && Boolean(session?.delegates_to) && <p className="text-sm text-muted-foreground">Remove the local server delegation before registering alliances here.</p>}
                    {activation ? !activationApplied && <div className="border-t border-border/60 pt-2 space-y-2">
                        {activation.next === "true" ? <>
                            <p className="text-sm">Enable automatic in-game mail to new applicants?</p>
                            {enableBlocked ? <p role="alert" className="text-sm text-destructive">Subject or message unavailable. Check applicant mail settings.</p> : <dl className="space-y-1.5 text-sm">
                                {[APPLICANT_MAIL_SUBJECT, APPLICANT_MAIL_TEXT].map(key => {
                                    const content = applicantSettings!.find(item => item.settingKey === key)!;
                                    return <div key={key}><dt className="text-xs text-muted-foreground">{key === APPLICANT_MAIL_SUBJECT ? "Subject" : "Message"}</dt><dd className="max-h-32 overflow-auto wrap-break-word whitespace-pre-wrap">{applicantMailContent(content)}</dd></div>;
                                })}
                            </dl>}
                        </> : <p className="text-sm">{activation.label === "Disable" ? "Stop automatic mail to new applicants. Keep the subject and message." : "Save as disabled so you can edit the subject and message without sending mail."}</p>}
                    </div> : <div className="border-t border-border/60 pt-2">
                        <div className="mb-1 flex items-center justify-between gap-2">
                            <label className="text-sm font-medium">{alliance ? "All alliances to register" : defense ? "Alert destination" : channelSetting ? "Recruitment output channel" : recruitmentMessage ? "Message" : applicantContent ? "Subject" : "New value"}</label>
                            {(setup || row.editor.inputSupport.supported) && <Button type="button" size="sm" variant="ghost" onClick={toggleRaw} disabled={recruitmentMessage && messagePending}>{rawMode ? "Use editor" : "Edit as text"}</Button>}
                        </div>
                        <div onInputCapture={handleMessageInput}>
                            <SettingValueInput row={row} rawMode={rawMode} draftValue={draftValue} pickerInitialValue={pickerInitialValue} setOutput={setOutput} names={names} channelChoices={channelChoices} onCommitted={recruitmentMessage ? handleMessageCommit : undefined} />
                        </div>
                        {recruitmentMessage && messagePending && <div role="status" className="mt-1 text-xs text-muted-foreground">Updating message…</div>}
                    </div>}
                    {alliance && (
                        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-sm">
                            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={reviewed === draftValue} disabled={!validAllianceIds(draftValue)} onChange={changeReview} />
                            <span>Replace the complete registered alliance list in {session?.guild_name || "this server"}. If an alliance is registered elsewhere, the first Save can clear that server’s entire registered alliance list before asking you to run the command again.</span>
                        </label>
                    )}
                    {defense && <p className="text-xs text-muted-foreground">War declarations against your alliance are sent here. Members and MILCOM may be pinged.</p>}
                    {row.settingKey === "RECRUIT_MESSAGE_OUTPUT" && <p className="text-sm text-muted-foreground">Saving this channel enables automatic recruitment when Locutus eligibility checks pass. It receives recruitment output, not the recruitment mail itself.</p>}
                    {recruitmentMessage && rawMode && <p className="text-xs text-muted-foreground">Enter HTML for formatted mail.</p>}
                    {!setup && !activation && <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Setting help · {row.metadata.argType}</summary><div className="mt-1"><MarkupRenderer content={row.metadata.helpFull || row.metadata.helpShort} /></div></details>}
                    {row.rowParseErrors.length > 0 && <div className="text-xs text-destructive">{row.rowParseErrors.map(error => <div key={error}><MarkupRenderer content={error} /></div>)}</div>}
                </div>
            )}
        </CommandDialogForm>
    );
}
