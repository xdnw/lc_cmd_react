import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Shield } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TABLE, LIST_ROLE_ALIASES, INPUT_OPTIONS } from "@/lib/endpoints";
import { bulkQueryOptions, submitEndpoint } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import { TableToolbar } from "@/pages/custom_table/TableToolbar";
import ListComponent from "./ListComponent";
import { accessRoleOptions } from "./memberAccessModel";
import { decodeGroupMembers, decodeGroupNations, groupMaskValues, groupMemberAccessQuery, groupNationAccessQuery,
    groupReviewKey, type CheckedAccessNation, type GroupNationMapping, type GroupAccessRow } from "./memberAccessGroupModel";
import { MemberRoleReceipt, memberRoleReceiptLines, memberRoleResult, roleResultTone } from "./MemberRoleReceipt";
import { useCommandExecution } from "./useCommandExecution";

const currentScope = (generation: number) => generation === getScopeGeneration() && !isScopeTransitioning();

async function readMembers(mappings: readonly GroupNationMapping[], role: string | undefined, generation: number) {
    const read = async (rows: readonly GroupNationMapping[]) => {
        const args = groupMemberAccessQuery(rows, role);
        const table = args.selection_str ? (await submitEndpoint(TABLE.endpoint, args, generation)).data : undefined;
        return decodeGroupMembers(table, rows, role);
    };
    try {
        return await read(mappings);
    } catch (error) {
        // A stale linked user may cause the exact selector to reject the whole
        // batch. Only then consult the existing server member directory.
        if (!currentScope(generation)) throw error;
        const directory = (await submitEndpoint(INPUT_OPTIONS.endpoint, { type: "Member" }, generation)).data;
        const keys = directory?.key_string;
        if (!Array.isArray(keys) || !keys.every(id => typeof id === "string" && /^[1-9]\d*$/.test(id))) throw error;
        const inGuild = new Set(keys);
        const present = mappings.map(row => row.userId && !row.issue && !inGuild.has(row.userId) ?
            { ...row, issue: "Not in this server" } : row);
        if (present.every((row, index) => row === mappings[index])) throw error;
        return read(present);
    }
}
async function readGroup(checked: readonly CheckedAccessNation[], role: string | undefined, generation: number) {
    const table = (await submitEndpoint(TABLE.endpoint, groupNationAccessQuery(checked), generation)).data;
    return readMembers(decodeGroupNations(table, checked), role, generation);
}

type Review = { rows: GroupAccessRow[]; excludedRows: GroupAccessRow[]; key: string; role: string; roleName: string; add: boolean };

/** Domain entry for selected Actions; the roster supplies the exact checked set. */
export function SelectedMemberAccessButton({ nations, disabled }: { nations: readonly CheckedAccessNation[]; disabled?: boolean }) {
    const { session, scopePending, scopeUnavailable, scopeVersion } = useSession();
    const permission = usePermission(["role", "mask"], { enabled: !!session?.guild && nations.length > 1 && !disabled });
    const generation = useScopeGeneration();
    const [opened, setOpened] = useState<{ key: string; checked: readonly CheckedAccessNation[] }>();
    const [busy, setBusy] = useState(false);
    const snapshotKey = nations.map(nation => nation.id).sort((a,b) => a-b).join(",");
    const scope = `${scopeVersion}:${generation}:${session?.guild}:${snapshotKey}`;
    const authorized = !!session?.guild && !scopePending && !scopeUnavailable && !!permission.permission?.success && nations.length > 1;
    const open = authorized && opened?.key === scope && !disabled;
    if (opened && !open) { setOpened(undefined); setBusy(false); }
    if (!authorized || !session?.guild) return null;
    return <Dialog open={open} onOpenChange={next => {
        if (next && !disabled && currentScope(generation)) setOpened({ key: scope, checked: [...nations] });
        else if (!next && !busy) setOpened(undefined);
    }}>
        <DialogTrigger asChild><Button size="sm" variant="outline" disabled={disabled}><Shield aria-hidden="true" size={14}/> Discord roles</Button></DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,42rem)] sm:max-w-[min(96vw,42rem)] max-h-[90dvh] sm:overflow-y-auto overflow-y-auto gap-2 p-3 [&_button]:pointer-coarse:min-h-9"
            onPointerDownOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}>
            <DialogTitle className="pr-8">{nations.length} selected · Discord roles</DialogTitle>
            <SelectedMemberAccessPanel key={scope} checked={opened!.checked} guild={session.guild} guildName={session.guild_name ?? session.guild} onBusy={setBusy}/>
        </DialogContent>}
    </Dialog>;
}

export function SelectedMemberAccessPanel({ checked, guild, guildName, onBusy }: {
    checked: readonly CheckedAccessNation[]; guild: string; guildName: string; onBusy?: (busy: boolean) => void;
}) {
    const generation = useScopeGeneration();
    const permission = usePermission(["role", "mask"]);
    const allowed = !!permission.permission?.success;
    const [role, setRole] = useState("");
    const [add, setAdd] = useState(true);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const resetFilters = () => { setSearch(""); setStatusFilter("all"); };
    const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
    const [review, setReview] = useState<Review>();
    const [submitted, setSubmitted] = useState<Review>();
    const [preflight, setPreflight] = useState(false);
    const [error, setError] = useState("");
    const [readback, setReadback] = useState<GroupAccessRow[]>();
    const [checkingResult, setCheckingResult] = useState(false);
    const readbackLatch = useRef(false);
    const applying = useRef(false);
    const active = useRef(false);
    useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
    const directory = useQuery({ ...bulkQueryOptions(LIST_ROLE_ALIASES.endpoint, {}), enabled: allowed, refetchOnMount: "always" });
    const roleNames = directory.isError ? {} : directory.data?.data?.discord_role_names ?? {};
    const options = useMemo(() => accessRoleOptions(roleNames, guild), [roleNames, guild]);
    const selectedRole = options.find(option => option.value === role);
    const activeRole = selectedRole?.value;
    const rowsQuery = useQuery({
        queryKey: ["member-access-group", generation, guild, checked.map(row => row.id).sort((a,b) => a-b), activeRole ?? ""],
        queryFn: () => readGroup(checked, activeRole, generation),
        enabled: allowed && !submitted && checked.length > 0,
        refetchOnMount: "always", refetchOnWindowFocus: false, retry: false, meta: { persist: false },
    });
    const rows = rowsQuery.data ?? checked.map(row => ({ ...row, userId: null, issue: rowsQuery.isError ? "Lookup unavailable" : undefined } as GroupAccessRow));
    const included = rows.filter(row => !excluded.has(row.id));
    const validRows = !!activeRole && !!groupMaskValues(included, activeRole, add);
    const changes = included.filter(row => row.member?.hasRole !== add).length;
    const reviewedChanges = review?.rows.filter(row => row.member?.hasRole !== review.add).length ?? 0;
    const canReview = allowed && currentScope(generation) && !preflight && !submitted && !rowsQuery.isFetching && !rowsQuery.isError &&
        !directory.isFetching && !directory.isError && validRows && changes > 0;

    async function checkResult(receipt: Review) {
        if (readbackLatch.current || !active.current || !currentScope(generation)) return;
        readbackLatch.current = true;
        setCheckingResult(true);
        setReadback(undefined);
        try {
            // Recheck the reviewed Discord IDs, never substitute a newly
            // registered user after the command has already been issued.
            const mappings = receipt.rows.map(({ id, name, userId }) => ({ id, name, userId }));
            const fresh = await readMembers(mappings, receipt.role, generation);
            if (active.current && currentScope(generation)) setReadback(fresh);
        } catch {
            // An unavailable readback cannot establish a role outcome.
        } finally {
            readbackLatch.current = false;
            if (active.current) setCheckingResult(false);
        }
    }
    const submittedRef = useRef<Review | undefined>(undefined);
    const execution = useCommandExecution({ command: "role mask", values: {}, onComplete: () => {
        if (submittedRef.current) void checkResult(submittedRef.current);
    } });
    const busy = preflight || execution.isPending || checkingResult;
    useEffect(() => { onBusy?.(busy); return () => onBusy?.(false); }, [busy, onBusy]);
    const toggle = (id: number, include: boolean) => {
        setExcluded(previous => { const next = new Set(previous); if (include) next.delete(id); else next.add(id); return next; });
        setReview(undefined); setError("");
    };
    const beginReview = () => {
        if (!canReview || !activeRole || !selectedRole) return;
        resetFilters();
        setReview({ rows: included, excludedRows: rows.filter(row => excluded.has(row.id)), key: groupReviewKey(checked, included, activeRole, add), role: activeRole, roleName: selectedRole.label, add });
        setError("");
    };
    async function apply() {
        if (!review || !canReview || applying.current || !activeRole) return;
        if (review.role !== activeRole || review.key !== groupReviewKey(checked, included, activeRole, add)) {
            setReview(undefined); setError("Membership or roles changed. Review again."); return;
        }
        applying.current = true;
        setPreflight(true);
        setError("");
        try {
            const fresh = await readGroup(checked, review.role, generation);
            // The chooser may be invalidated while the membership read is in flight.
            if (!active.current) return;
            const reviewedIds = new Set(review.rows.map(row => row.id));
            const exact = fresh.filter(row => reviewedIds.has(row.id));
            const values = groupMaskValues(exact, review.role, review.add);
            if (!currentScope(generation) || !values || groupReviewKey(checked, exact, review.role, review.add) !== review.key) {
                setReview(undefined);
                setError("Membership or roles changed. Review again.");
                void rowsQuery.refetch();
                return;
            }
            const receipt = { ...review, rows: exact };
            submittedRef.current = receipt;
            setSubmitted(receipt);
            resetFilters();
            setReview(undefined);
            execution.runRequest({ command: "role mask", values });
        } catch (failure) {
            if (!active.current) return;
            setReview(undefined);
            setError(failure instanceof Error ? failure.message : "Could not verify the selected members.");
        } finally {
            applying.current = false;
            if (active.current) setPreflight(false);
        }
    }
    function newChange() {
        submittedRef.current = undefined;
        setSubmitted(undefined);
        resetFilters();
        setReadback(undefined);
        setError("");
        execution.clear();
        void rowsQuery.refetch();
    }
    const resultByNation = new Map(readback?.map(row => [row.id, row]));
    const usernames = new Map<string, number>();
    for (const row of submitted?.rows ?? []) {
        if (row.member) usernames.set(row.member.name, (usernames.get(row.member.name) ?? 0) + 1);
    }
    const receiptLines = memberRoleReceiptLines(execution.latestResult);
    const resultStatus = (row: GroupAccessRow) => {
        if (execution.isPending) return "Submitting…";
        if (checkingResult) return "Checking…";
        const fresh = resultByNation.get(row.id);
        const current = fresh?.member?.id === row.userId && fresh?.member?.effectiveName ? fresh.member.hasRole : undefined;
        return memberRoleResult(execution.latestResult, current, submitted!.add, row.member!.name,
            usernames.get(row.member!.name) === 1, row.member!.hasRole, false, receiptLines);
    };
    const refresh = () => { setReview(undefined); setError(""); void rowsQuery.refetch(); void directory.refetch(); };
    if (!allowed) return <p role="status" className="text-sm text-muted-foreground">{permission.isFetching ? "Checking access…" : "Requires role management permission."}</p>;
    const unresolved = included.filter(row => !!row.issue);
    // Unresolved inclusions need attention first. Once deliberately excluded,
    // the affected members lead the review; excluded members remain inspectable.
    const allRows = submitted ? [...submitted.rows, ...submitted.excludedRows] : [
        ...included.filter(row => row.issue), ...included.filter(row => !row.issue), ...rows.filter(row => excluded.has(row.id)),
    ];
    const submittedIds = new Set(submitted?.rows.map(row => row.id));
    const isExcluded = (row: GroupAccessRow) => submitted ? !submittedIds.has(row.id) : excluded.has(row.id);
    const editStatus = (row: GroupAccessRow) => isExcluded(row) ? "Excluded" : rowsQuery.isFetching ? "Checking…" : row.issue ? "Unresolved" :
        typeof row.member?.hasRole === "boolean" ? row.member.hasRole === add ? "No change" : "To change" : row.member ? "Included" : "Unresolved";
    const displayNames = new Map<string, number>();
    for (const row of allRows) {
        const name = row.member?.effectiveName ?? row.member?.name;
        if (name) displayNames.set(name, (displayNames.get(name) ?? 0) + 1);
    }
    const statuses = new Map(allRows.map(row => [row.id, submitted ? isExcluded(row) ? "Excluded" : resultStatus(row) : editStatus(row)]));
    const totals = new Map<string, number>();
    for (const status of statuses.values()) totals.set(status, (totals.get(status) ?? 0) + 1);
    const needle = search.trim().toLowerCase();
    const visibleRows = allRows.filter(row =>
        (statusFilter === "all" || statuses.get(row.id) === statusFilter) &&
        (!needle || [row.name, row.id, row.userId, row.member?.name, row.member?.effectiveName].some(value => String(value ?? "").toLowerCase().includes(needle))));
    const filterOptions = [...totals.keys()];
    if (statusFilter !== "all" && !totals.has(statusFilter)) filterOptions.push(statusFilter);
    const showFilters = allRows.length > 6 || submitted !== undefined;

    return <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{guildName}</span>
            {!submitted && <Button size="iconSm" variant="ghost" title="Refresh membership" aria-label="Refresh membership" disabled={busy || rowsQuery.isFetching} onClick={refresh}><RefreshCw size={14}/></Button>}
        </div>
        {submitted ? <div className="text-sm font-semibold">{submitted.add ? "Add" : "Remove"} <span title={submitted.role}>{submitted.roleName}</span> · {submitted.rows.length} members</div> : review ? <p className="text-sm">{review.add ? "Add" : "Remove"} <strong>{review.roleName}</strong> {review.add ? "to" : "from"} {review.rows.length} members · {reviewedChanges} {reviewedChanges === 1 ? "change" : "changes"}{review.excludedRows.length > 0 && ` · ${review.excludedRows.length} excluded`}</p> :
            <div className="flex flex-wrap items-center gap-1.5">
                <select aria-label="Role operation" className="h-7 rounded-md border bg-background px-1.5 text-sm pointer-coarse:h-9" disabled={busy || !!review} value={add ? "add" : "remove"} onChange={e => {setAdd(e.target.value === "add"); setError("");}}>
                    <option value="add">Add</option><option value="remove">Remove</option>
                </select>
                <div role="group" aria-label="Discord role" className="min-w-36 flex-1">{review || busy ? <span className="text-sm">{selectedRole?.label}</span> :
                    options.length ? <ListComponent argName="role" options={options} isMulti={false} initialValue={role} setOutputValue={(_, value) => {setRole(value); setReview(undefined); setError("");}}/> :
                    <span className="text-sm text-muted-foreground">{directory.isFetching ? "Loading roles…" : "Roles unavailable"}</span>}</div>
            </div>}
        {rowsQuery.isError && !submitted && <p role="alert" className="text-sm text-destructive">{rowsQuery.error?.message ?? "Membership lookup failed."} <Button size="sm" variant="ghost" onClick={refresh}>Retry</Button></p>}
        {submitted && <div role="status" className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{[...totals].map(([status,count]) => <span key={status} className={roleResultTone(status)}><strong className="tabular-nums">{count}</strong> {status}</span>)}</div>}
        {showFilters && <TableToolbar showCopy={false} searchLabel="Search selected members"
            domainSearch={{ value: search, onChange: setSearch }}
            leadingActions={<select aria-label="Member status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
                className="h-7 max-w-full rounded-md border border-input bg-background px-1.5 text-xs pointer-coarse:h-9">
                <option value="all">All {allRows.length}</option>
                {filterOptions.map(status => <option key={status} value={status}>{status} ({totals.get(status) ?? 0})</option>)}
            </select>} />}
        <div className="max-h-[45dvh] overflow-auto border-y">
            <table className="w-full table-fixed border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 bg-background text-xs text-muted-foreground">
                    <tr>{!submitted && <th className="w-8"><span className="sr-only">Include</span></th>}<th className="py-1.5 font-medium">Nation</th><th className="font-medium">Discord member</th><th className="w-[30%] font-medium">{submitted ? "Result" : "Status"}</th></tr>
                </thead>
                <tbody className="divide-y">
                    {visibleRows.map(row => <tr key={row.id} className={isExcluded(row) ? "text-muted-foreground" : ""}>
                        {!submitted && <td><label className="flex min-h-7 items-center pl-1 pointer-coarse:min-h-10"><input type="checkbox" aria-label={`Include ${row.name}`} checked={!excluded.has(row.id)} disabled={busy || !!review} onChange={e => toggle(row.id,e.target.checked)} className="size-4 pointer-coarse:size-5"/></label></td>}
                        <td className="py-1.5 pr-2 break-words"><a className={isExcluded(row) ? "hover:underline text-muted-foreground" : "hover:underline text-primary"} href={`https://politicsandwar.com/nation/id=${row.id}`} target="_blank" rel="noreferrer">{row.name}</a></td>
                        <td className="pr-2 break-words">{row.member && row.userId ? <a className={isExcluded(row) ? "text-muted-foreground hover:underline" : "text-primary hover:underline"} title={`@${row.member.name} · ${row.userId}`} href={`https://discord.com/users/${row.userId}`} target="_blank" rel="noreferrer">{row.member.effectiveName ?? row.member.name}{(displayNames.get(row.member.effectiveName ?? row.member.name) ?? 0) > 1 && <span className="block text-xs text-muted-foreground">@{row.member.name} · {row.userId.slice(-6)}</span>}</a> : row.userId ? <a className="text-muted-foreground hover:underline" title={row.userId} href={`https://discord.com/users/${row.userId}`} target="_blank" rel="noreferrer">ID …{row.userId.slice(-6)}</a> : "—"}</td>
                        <td className="break-words text-xs">{isExcluded(row) ? <><span>Excluded</span>{row.issue && <span className="block text-amber-700 dark:text-amber-300">{row.issue}</span>}</> : submitted ? <><span className={roleResultTone(statuses.get(row.id) ?? "")}>{statuses.get(row.id)}</span>{resultByNation.get(row.id)?.issue === "Registration does not match" && <span className="block text-amber-700 dark:text-amber-300">Registration changed</span>}{resultByNation.get(row.id)?.issue === "Not in this server" && <span className="block text-amber-700 dark:text-amber-300">Left server</span>}</> : rowsQuery.isFetching ? "Checking…" : row.issue ? <span className="text-amber-700 dark:text-amber-300">{row.issue}</span> : typeof row.member?.hasRole === "boolean" ? row.member.hasRole ? "Present" : "Absent" : row.member ? "—" : "Unable to verify"}</td>
                    </tr>)}
                    {visibleRows.length === 0 && <tr><td colSpan={submitted ? 3 : 4} className="py-3 text-center text-xs text-muted-foreground">No matching members.</td></tr>}
                </tbody>
            </table>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {submitted ? <>
            <MemberRoleReceipt execution={execution}/>
            {!execution.isPending && <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="outline" disabled={checkingResult} onClick={() => void checkResult(submitted)}>Check roles again</Button>
                <Button size="sm" variant="ghost" disabled={checkingResult} onClick={newChange}>New change</Button>
            </div>}
        </> : review ? <div className="flex justify-end gap-1 text-sm">
            <div className="flex gap-1"><Button size="sm" variant="ghost" disabled={busy} onClick={() => setReview(undefined)}>Cancel</Button><Button size="sm" disabled={!canReview} onClick={() => void apply()}>{review.add ? "Confirm add" : "Confirm remove"}</Button></div>
        </div> : <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{included.length} included{excluded.size ? ` · ${excluded.size} excluded` : ""}{activeRole && validRows ? ` · ${changes} to change` : ""}</span>
            <div className="flex flex-wrap gap-1">
                {!rowsQuery.isError && !rowsQuery.isFetching && unresolved.length > 0 && <Button size="sm" variant="ghost" onClick={() => {
                    setExcluded(previous => new Set([...previous, ...unresolved.map(row => row.id)]));
                    setError("");
                }}>Exclude {unresolved.length} unresolved</Button>}
                <Button size="sm" disabled={!canReview} onClick={beginReview}>Review</Button>
            </div>
        </div>}
    </div>;
}
