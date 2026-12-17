import { useMemo, useState } from "react";
import { ArrowRight, Check, Minus, Plus, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AutoRoleBulkResult, AutoRoleIssue, AutoRoleMemberResult, AutoRoleResult, AutoRoleSyncState } from "@/lib/apitypes";
import {
    formatAllianceLabel, formatAutoRoleIssueType, formatDiscordRoleName, formatUnmaskedReason,
    getAutoRoleMemberDisplayName, mergeRoleNameMaps, summarizeAutoRoleBulkResult,
    type AutoRoleMemberReference,
} from "./rolesDomain";
import { exactMemberId, memberHasPlan } from "./autoroleWorkflow";

export type Names = { roleNames: Record<string, string>; allianceNames: Record<string, string>; nationNames: Record<string, string> };
export type Result = AutoRoleResult | AutoRoleBulkResult;
export type GuildInspection = { change?: string; issue?: string };

type Change = { key: string; operation: string; target: string; planned: boolean; applied: boolean };
function changes(result: Result, member: AutoRoleMemberResult | undefined, names: Names): Change[] {
    const rows = new Map<string, Change>();
    const put = (operation: string, identity: string, target: string, applied = false, separate = false) => {
        const key = operation + ":" + identity;
        const old = rows.get(key);
        rows.set(key, { key, operation, target, planned: !applied || !!old?.planned, applied: applied || !!old?.applied });
        if (separate && applied) rows.get(key)!.planned = false;
    };
    const role = (id: number | string) => formatDiscordRoleName(String(id), names.roleNames);
    const alliance = (id: number) => formatAllianceLabel(id, names.allianceNames);
    result.create_roles.forEach(id => put("Create alliance role", String(id), alliance(id)));
    result.created_roles.forEach(id => put("Created Discord role", String(id), role(id), true, true));
    Object.entries(result.rename_roles).forEach(([id, label]) => put("Rename role", id + ":" + label, role(id) + " → " + label));
    Object.entries(result.renamed_roles).forEach(([id, label]) => put("Rename role", id + ":" + label, role(id) + " → " + label, true));
    if (member) {
        member.create_roles.forEach(id => put("Assign new alliance role", String(id), alliance(id)));
        member.add_roles.forEach(id => put("Add role", String(id), role(id)));
        member.remove_roles.forEach(id => put("Remove role", String(id), role(id)));
        member.added_roles.forEach(id => put("Add role", String(id), role(id), true));
        member.removed_roles.forEach(id => put("Remove role", String(id), role(id), true));
        if (member.nickname) put("Set nickname", member.nickname, member.nickname);
        if (member.clear_nickname) put("Clear nickname", "clear", "Use Discord username");
        if (member.applied_nickname) put("Set nickname", member.applied_nickname, member.applied_nickname, true);
        if (member.cleared_nickname) put("Clear nickname", "clear", "Use Discord username", true);
    }
    return [...rows.values()];
}

function Operation({ value }: { value: string }) {
    const icon = value.startsWith("Add") || value.startsWith("Assign") ? <Plus size={14} className="text-emerald-600 dark:text-emerald-400"/> :
        value.startsWith("Remove") ? <Minus size={14} className="text-destructive"/> : <ArrowRight size={14} className="text-muted-foreground"/>;
    return <span className="inline-flex items-center gap-1.5">{icon}{value}</span>;
}

function ChangeRows({ rows, applied }: { rows: Change[]; applied: boolean }) {
    if (!rows.length) return null;
    return <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted-foreground"><tr><th className="py-1 font-medium sm:w-[25%]">Change</th><th className="py-1 font-medium">Role / nickname</th>{applied && <th className="py-1 font-medium text-right">Outcome</th>}</tr></thead>
            <tbody className="divide-y divide-border/60">
                {rows.map(row => <tr key={row.key}>
                    <td className="py-1.5 pr-3 align-top"><Operation value={row.operation}/></td>
                    <td className="py-1.5 pr-2 font-medium break-words align-top">{row.target}</td>
                    {applied && <td className="py-1.5 text-right text-xs align-top">
                        {row.applied ? <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><Check size={13}/> Applied</span> :
                            row.operation.includes("alliance role") && rows.some(other => other.applied) ? "See reported changes" : <span className="text-amber-700 dark:text-amber-300">Not confirmed</span>}
                    </td>}
                </tr>)}
            </tbody>
        </table>
    </div>;
}

function IssueText({ issue, names }: { issue: AutoRoleIssue; names: Names }) {
    return <div className="min-w-0 text-sm">
        <span className="font-medium">{formatAutoRoleIssueType(issue.type)}</span>
        {[issue.role_id == null ? null : formatDiscordRoleName(String(issue.role_id), names.roleNames),
            issue.alliance_id == null ? null : formatAllianceLabel(issue.alliance_id, names.allianceNames),
            issue.nickname, issue.error_type, issue.detail].filter(Boolean).map((value, i) =>
            <span key={i} className="text-muted-foreground break-words"> · {value}</span>)}
    </div>;
}

function Issues({ issues, names, title }: { issues: AutoRoleIssue[]; names: Names; title: string }) {
    if (!issues.length) return null;
    return <div className="border-l-2 border-amber-500/70 pl-2.5 space-y-1">
        <h4 className="text-xs font-medium text-amber-700 dark:text-amber-300">{title}</h4>
        {issues.map((issue, i) => <IssueText key={i} issue={issue} names={names}/>)}
    </div>;
}

function Rules({ sync, names }: { sync?: AutoRoleSyncState; names: Names }) {
    if (!sync) return null;
    const facts = [
        ["Nickname", sync.nickname_mode], ["Alliance masking", sync.alliance_mask_mode],
        ["Minimum rank", sync.alliance_rank], ["Top alliances", sync.top_x],
        ["Ally government", sync.ally_gov_enabled ? "On" : "Off"], ["Member / applicant", sync.member_apps_enabled ? "On" : "Off"],
        ["Registered", sync.registered_role == null ? undefined : formatDiscordRoleName(String(sync.registered_role), names.roleNames)],
        ["Masked alliances", sync.masked_alliances.length], ["Alliances / allies / extensions", [sync.alliance_ids.length, sync.ally_ids.length, sync.extension_ids.length].join(" / ")],
        ["Alliance / city / tax rules", [Object.keys(sync.alliance_roles).length, sync.city_roles.length, sync.tax_roles.length].join(" / ")],
        ["Applicant / member / conditional rules", [Object.keys(sync.applicant_roles).length, Object.keys(sync.member_roles).length, sync.conditional_roles.length].join(" / ")],
    ].filter(([, value]) => value != null);
    return <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer py-1 font-medium">Rules used</summary>
        <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-1 py-1">
            {facts.map(([label, value]) => <div className="contents" key={String(label)}><dt>{label}</dt><dd className="text-foreground">{value}</dd></div>)}
        </dl>
    </details>;
}

function MemberIdentity({ member, names }: { member: AutoRoleMemberResult; names: Names }) {
    return <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <strong className="text-base"><UserRound className="mr-1 inline" size={15}/>{getAutoRoleMemberDisplayName(member)}</strong>
        {member.username !== member.display_name && <span className="text-xs text-muted-foreground">@{member.username}</span>}
        {member.nation_id != null && <a className="text-xs text-primary hover:underline" href={"https://politicsandwar.com/nation/id=" + member.nation_id} target="_blank" rel="noreferrer">{names.nationNames[String(member.nation_id)] ?? "Nation #" + member.nation_id}</a>}
        {member.alliance_id != null && <a className="text-xs text-primary hover:underline" href={"https://politicsandwar.com/alliance/id=" + member.alliance_id} target="_blank" rel="noreferrer">{formatAllianceLabel(member.alliance_id, names.allianceNames)}</a>}
    </div>;
}

function MemberResult({ result, names, applied, inspectedMember }: { result: AutoRoleResult; names: Names; applied: boolean; inspectedMember?: { id: string; registered: boolean } }) {
    const rows = changes(result, result.result, names);
    const inspected = inspectedMember?.id === String(result.result.user_id);
    const planning = result.result.issues.filter(issue => !(inspected && !inspectedMember?.registered && String(issue.type) === "NOT_REGISTERED"));
    return <div className="space-y-1.5">
        {!inspected && <MemberIdentity member={result.result} names={names}/> }
        <ChangeRows rows={rows} applied={applied}/>
        {!rows.length && <p className="text-sm text-muted-foreground">{inspected && result.result.issues.length && !planning.length ? "No changes" : planning.length || result.execution_issues.length || result.result.execution_issues.length ? "No role or nickname changes returned." : "No role or nickname changes needed."}</p>}
        <Issues title="Planning issues" issues={planning} names={names}/>
        <Issues title="Execution issues" issues={[...result.execution_issues, ...result.result.execution_issues]} names={names}/>
        <Rules sync={result.sync} names={names}/>
    </div>;
}

type Bucket = { key: string; operation: string; label: string; planned: AutoRoleMemberReference[]; applied: AutoRoleMemberReference[] };
function useBuckets(result: AutoRoleBulkResult, names: Names) {
    return useMemo(() => {
        const summary = summarizeAutoRoleBulkResult(result);
        const rows = new Map<string, Bucket>();
        const add = (operation: string, identity: string, label: string, members: AutoRoleMemberReference[], applied = false) => {
            if (!members.length) return;
            const key = operation + ":" + identity;
            const row = rows.get(key) ?? { key, operation, label, planned: [], applied: [] };
            if (applied) row.applied = members; else row.planned = members;
            rows.set(key, row);
        };
        for (const [operation, buckets, applied] of [
            ["Add role", summary.plannedAdds, false], ["Remove role", summary.plannedRemovals, false],
            ["Add role", summary.appliedAdds, true], ["Remove role", summary.appliedRemovals, true],
        ] as const) {
            for (const bucket of buckets) add(operation, String(bucket.roleId), formatDiscordRoleName(String(bucket.roleId), names.roleNames), bucket.members, applied);
        }
        for (const [buckets, applied] of [[summary.plannedNicknames, false], [summary.appliedNicknames, true]] as const) {
            for (const bucket of buckets) add("Set nickname", bucket.nickname, bucket.nickname, bucket.members, applied);
        }
        add("Clear nickname", "clear", "Use Discord username", summary.plannedNicknameClears);
        add("Clear nickname", "clear", "Use Discord username", summary.appliedNicknameClears, true);
        const creations = new Map<number, AutoRoleMemberReference[]>();
        for (const member of result.results) {
            for (const id of new Set(member.create_roles)) {
                const list = creations.get(id) ?? [];
                list.push({ userId: member.user_id, username: member.username, displayName: getAutoRoleMemberDisplayName(member), nationId: member.nation_id ?? null, allianceId: member.alliance_id ?? null });
                creations.set(id, list);
            }
        }
        for (const [id, members] of creations) add("Assign new alliance role", String(id), formatAllianceLabel(id, names.allianceNames), members);
        return { summary, buckets: [...rows.values()] };
    }, [result, names.roleNames, names.allianceNames]);
}

function MemberJump({ member, onMember }: { member: AutoRoleMemberReference; onMember?: (id: string) => void }) {
    const id = exactMemberId(member.userId);
    return <div className="flex min-w-0 items-center justify-between gap-2 py-1">
        <span className="min-w-0 break-words text-sm">{member.displayName} {member.username !== member.displayName && <span className="text-xs text-muted-foreground">@{member.username}</span>}</span>
        {onMember && id && <Button size="sm" variant="ghost" className="shrink-0 text-primary" onClick={() => onMember(id)}>Check member</Button>}
    </div>;
}

function BucketMembers({ bucket, applied, onMember }: { bucket: Bucket; applied: boolean; onMember?: (id: string) => void }) {
    const [search, setSearch] = useState("");
    const confirmed = new Set(bucket.applied.map(member => String(member.userId)));
    const members = new Map([...bucket.planned, ...bucket.applied].map(member => [String(member.userId), member]));
    const term = search.trim().toLowerCase();
    const visible = [...members.values()].filter(member => (member.displayName + " " + member.username).toLowerCase().includes(term));
    return <div className="border-t border-border/60 bg-muted/15 px-2 py-1.5">
        {members.size > 12 && <Input aria-label="Find member in change" placeholder="Find member…" className="mb-1 w-full" value={search} onChange={e => setSearch(e.target.value)}/>}
        <div className="max-h-60 overflow-auto divide-y divide-border/50">
            {visible.map(member => <div className="flex items-center gap-2" key={String(member.userId)}>
                {applied && <span title={confirmed.has(String(member.userId)) ? "Applied" : "Not confirmed"} className={confirmed.has(String(member.userId)) ? "text-emerald-600" : "text-muted-foreground"}>{confirmed.has(String(member.userId)) ? <Check size={14}/> : <Minus size={14}/>}</span>}
                <div className="flex-1"><MemberJump member={member} onMember={onMember}/></div>
            </div>)}
            {!visible.length && <p className="py-2 text-sm text-muted-foreground">No matching members.</p>}
        </div>
    </div>;
}

function GuildResult({ result, names, applied, onMember, inspection, onInspect }: {
    result: AutoRoleBulkResult; names: Names; applied: boolean; onMember?: (id: string) => void;
    inspection: GuildInspection; onInspect: (value: GuildInspection) => void;
}) {
    const { summary, buckets } = useBuckets(result, names);
    const selected = inspection.change;
    const expandedIssue = inspection.issue;
    const setSelected = (change?: string) => onInspect({ ...inspection, change });
    const setExpandedIssue = (issue?: string) => onInspect({ ...inspection, issue });
    const global = changes(result, undefined, names);
    const plannedCount = result.results.filter(memberHasPlan).length;
    const appliedCount = result.results.filter(member => member.added_roles.length || member.removed_roles.length || member.applied_nickname || member.cleared_nickname).length;
    const issues = [...summary.planningIssues.map(bucket => ({ ...bucket, key: "Planning:" + bucket.type, phase: "Planning" })), ...summary.executionIssues.map(bucket => ({ ...bucket, key: "Execution:" + bucket.type, phase: "Execution" }))];
    return <div className="space-y-2">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span><strong>{plannedCount}</strong> {plannedCount === 1 ? "member" : "members"} with proposed changes</span>
            {applied && <span className="text-emerald-700 dark:text-emerald-400"><strong>{appliedCount}</strong> {appliedCount === 1 ? "member" : "members"} changed</span>}
            {!!result.masked_non_members.length && <span><strong>{result.masked_non_members.length}</strong> masked non-members{applied ? " before apply" : ""}</span>}
        </div>
        <ChangeRows rows={global} applied={applied}/>
        {!!buckets.length && <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-2 font-medium">Change</th><th className="py-1 pr-2 font-medium">Role / nickname</th><th className="w-14 px-1 py-1 text-right font-medium">Proposed</th>{applied && <th className="w-14 px-1 py-1 text-right font-medium">Applied</th>}</tr></thead>
                <tbody className="divide-y divide-border/60">
                    {buckets.flatMap(bucket => [
                        <tr key={bucket.key}>
                            <td className="py-1.5 pr-2"><Operation value={bucket.operation}/></td><td className="pr-2 break-words font-medium">{bucket.label}</td>
                            <td className="px-1 text-right tabular-nums"><Button size="sm" variant="ghost" className="text-primary px-1" aria-expanded={selected === bucket.key}
                                aria-label={"Inspect " + bucket.operation + " " + bucket.label + " members"} onClick={() => setSelected(selected === bucket.key ? undefined : bucket.key)}>{bucket.planned.length}{!applied && " ›"}</Button></td>
                            {applied && <td className="px-1 text-right tabular-nums"><Button size="sm" variant="ghost" className="text-primary px-1" aria-expanded={selected === bucket.key} aria-label={"Inspect applied " + bucket.operation + " " + bucket.label} onClick={() => setSelected(selected === bucket.key ? undefined : bucket.key)}>{bucket.applied.length} ›</Button></td>}
                        </tr>,
                        ...(selected === bucket.key ? [<tr key={bucket.key + ":detail"}><td colSpan={applied ? 4 : 3}><BucketMembers bucket={bucket} applied={applied} onMember={onMember}/></td></tr>] : []),
                    ])}
                </tbody>
            </table>
        </div>}
        {!global.length && !buckets.length && <p className="text-sm text-muted-foreground">No role or nickname changes proposed.</p>}
        <Issues title="Server execution issues" issues={result.execution_issues} names={names}/>
        {(issues.length > 0 || summary.maskedNonMembers.length > 0) && <div className="divide-y divide-border/60 border-y border-border/60">
            {issues.map(bucket => <div key={bucket.key}>
                <button className="flex w-full items-center justify-between gap-2 py-1.5 text-left text-sm hover:text-primary" aria-expanded={expandedIssue === bucket.key} onClick={() => setExpandedIssue(expandedIssue === bucket.key ? undefined : bucket.key)}>
                    <span className="text-amber-700 dark:text-amber-300">{bucket.phase}: {formatAutoRoleIssueType(bucket.type)}</span><span>{bucket.members.length} ›</span>
                </button>
                {expandedIssue === bucket.key && <div className="max-h-60 overflow-auto divide-y divide-border/50 pl-2">
                    {bucket.members.map(entry => <div key={String(entry.member.userId)} className="py-1">
                        <MemberJump member={entry.member} onMember={onMember}/>{entry.issues.map((issue, i) => <IssueText key={i} issue={issue} names={names}/>)}
                    </div>)}
                </div>}
            </div>)}
            {summary.maskedNonMembers.map(bucket => <div key={bucket.reason}>
                <button className="flex w-full justify-between gap-2 py-1.5 text-left text-sm hover:text-primary" aria-expanded={expandedIssue === bucket.reason} onClick={() => setExpandedIssue(expandedIssue === bucket.reason ? undefined : bucket.reason)}>
                    <span>Masked non-member{applied ? " before apply" : ""}: {formatUnmaskedReason(bucket.reason)}</span><span>{bucket.members.length} ›</span>
                </button>
                {expandedIssue === bucket.reason && <div className="max-h-60 overflow-auto divide-y divide-border/50 pl-2">{bucket.members.map(member => <MemberJump key={String(member.userId)} member={member} onMember={onMember}/>)}</div>}
            </div>)}
        </div>}
        <Rules sync={result.sync} names={names}/>
    </div>;
}

export function ReviewResult({ result, names, applied, onMember, inspection, onInspect, inspectedMember }: {
    result: Result; inspectedMember?: { id: string; registered: boolean }; names: Names; applied: boolean; onMember?: (id: string) => void;
    inspection: GuildInspection; onInspect: (value: GuildInspection) => void;
}) {
    // Each response carries names from its own snapshot; preserve that meaning in the result.
    const resultNames = useMemo(() => ({ ...names, roleNames: mergeRoleNameMaps(names.roleNames, result.role_names) }), [names.roleNames, names.allianceNames, names.nationNames, result.role_names]);
    return "result" in result ? <MemberResult result={result} names={resultNames} applied={applied} inspectedMember={inspectedMember}/> :
        <GuildResult result={result} names={resultNames} applied={applied} onMember={onMember} inspection={inspection} onInspect={onInspect}/>;
}

