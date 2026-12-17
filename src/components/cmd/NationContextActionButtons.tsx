import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { ArrowLeft, Ellipsis, MessageSquare } from "lucide-react";
import MultiCheckLink from "@/pages/a2/nation/MultiCheckLink";
import { InterviewActions } from "./InterviewActions";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { useSession } from "@/components/api/SessionContext";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useCommandLauncher } from "./CommandLauncherContext";
import SearchBar from "./SearchBar";
import { getSearchListKeyboardAction, getSearchListOptionId, useSearchListActiveNavigation } from "./searchListPrimitives";
import { getNationActionCandidates, nationActionInitialValues, searchNationActions, isBoundNationWrite, actionCandidateLabel, actionCandidateDecision, contextName, type NationActionCandidate, type NationActionContext } from "./contextualNationActions";

function NationActionPicker({ context, onClose, contextActions, omitFromCommonPaths }: { context: NationActionContext; onClose: () => void; contextActions?: ReactNode; omitFromCommonPaths?: readonly string[] }) {
    const { openCommand } = useCommandLauncher();
    const [query, setQuery] = useState("");
    const [showOther, setShowOther] = useState(false);
    const { session } = useSession();
    const canChoosePosition = context.kind === "nation" && !!context.allianceId && !!session?.guild_alliances?.includes(context.allianceId);
    const hasOtherActor = session?.guild_alliances?.some(id => context.kind === "alliance" ? id !== context.id : context.kind === "alliances" ? !context.ids.includes(id) : false);
    const candidates = useMemo(() => getNationActionCandidates(context.kind).filter(candidate => {
        const path = candidate.command.getPathString();
        if (path === "nation set rank") return canChoosePosition;
        if (candidate.bound && path.startsWith("alliance treaty ") && isBoundNationWrite(path)) return hasOtherActor;
        return true;
    }), [context.kind, canChoosePosition, hasOtherActor]);
    const hasOther = candidates.some(candidate => !candidate.bound || omitFromCommonPaths?.includes(candidate.command.getPathString()));
    const matches = useMemo(() => searchNationActions(candidates, query, context.kind).filter(candidate => query.trim() || showOther || (candidate.bound && !omitFromCommonPaths?.includes(candidate.command.getPathString()))), [candidates, query, context.kind, omitFromCommonPaths, showOther]);
    const listId = useId();
    const searchRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<VirtuosoHandle>(null);
    const scrollToIndex = useCallback((index: number, align: "start" | "center" | "end") => {
        listRef.current?.scrollToIndex({ index, align });
    }, []);
    const { activeIndex, moveActiveIndex, resetActiveIndex, setActiveIndex } = useSearchListActiveNavigation({
        itemCount: matches.length, scrollToIndex,
    });
    const toggleOther = useCallback(() => { setShowOther(previous => !previous); resetActiveIndex("start"); }, [resetActiveIndex]);
    const changeQuery = useCallback((value: string) => {
        setQuery(value);
        resetActiveIndex("start");
    }, [resetActiveIndex]);
    const onChange = useCallback((event: ChangeEvent<HTMLInputElement>) => changeQuery(event.currentTarget.value), [changeQuery]);
    const clear = useCallback(() => {
        changeQuery("");
        searchRef.current?.focus();
    }, [changeQuery]);
    const launch = useCallback((candidate: NationActionCandidate) => {
        const initial = nationActionInitialValues(candidate.command, context);
        if (initial === null) return;
        onClose();
        const path = candidate.command.getPathString();
        openCommand(path, initial, null, candidate.bound && (isBoundNationWrite(path) || !["nation", "selected"].includes(context.kind)) ? context : undefined);
    }, [context, onClose, openCommand]);
    const keyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
        const action = getSearchListKeyboardAction({
            key: event.key, activeIndex, itemCount: matches.length, hasQuery: !!query, pageSize: 7,
        });
        if (action.type === "none") return;
        event.preventDefault();
        event.stopPropagation();
        if (action.type === "move") moveActiveIndex(action.nextIndex, action.align);
        else if (action.type === "activate" && matches[activeIndex]) launch(matches[activeIndex]);
        else if (action.type === "clear-query") clear();
        else if (action.type === "escape") onClose();
    }, [activeIndex, clear, launch, matches, moveActiveIndex, onClose, query]);
    const renderItem = useCallback((index: number, candidate: NationActionCandidate) => {
        const path = candidate.command.getPathString();
        return (
            <ActionOption key={path} candidate={candidate}
                id={getSearchListOptionId(listId, path)}
                index={index} active={index === activeIndex} kind={context.kind} literal={query.trimStart().startsWith("/")}
                onChoose={launch} onPoint={setActiveIndex} />
        );
    }, [activeIndex, launch, listId, setActiveIndex, context.kind, query]);
    const active = matches[activeIndex];
    return <>
        <SearchBar ref={searchRef} value={query} onChange={onChange} onClear={clear} onKeyDown={keyDown}
            placeholder="Search actions…" inputProps={{ role: "combobox", "aria-label": context.kind === "selected" ? "Search selected actions" : context.kind === "war" ? "Search war actions" : context.kind === "nation" ? "Search nation actions" : "Search alliance actions",
                "aria-autocomplete": "list", "aria-expanded": matches.length > 0,
                "aria-controls": listId, "aria-activedescendant": active ? getSearchListOptionId(listId, active.command.getPathString()) : undefined,
                "data-dialog-local-escape": true }} />
        {contextActions}
        <div role="listbox" id={listId} aria-label={context.kind === "selected" ? "Selected actions" : context.kind === "war" ? "War actions" : context.kind === "nation" ? "Nation actions" : "Alliance actions"} className="min-h-0">
            {matches.length ? (matches.length <= 10
                ? matches.map((candidate, index) => renderItem(index, candidate))
                : <Virtuoso ref={listRef} data={matches} itemContent={renderItem}
                    style={{ height: `min(53dvh, ${Math.min(matches.length * 36, 400)}px)` }} defaultItemHeight={36} />)
                : <p className="px-2 py-4 text-sm text-muted-foreground">No matching actions.</p>}
        </div>
        {!query.trim() && hasOther && <Button type="button" size="sm" variant="ghost" className="justify-start text-primary pointer-coarse:min-h-9"
            onClick={toggleOther}>{showOther ? "Common actions" : "All compatible commands"}</Button>}
    </>;
}

function ActionOption({ candidate, id, index, active, kind, literal, onChoose, onPoint }: {
    candidate: NationActionCandidate; id: string; index: number; active: boolean; kind: NationActionContext["kind"]; literal: boolean;
    onChoose: (candidate: NationActionCandidate) => void; onPoint: (index: number) => void;
}) {
    const path = candidate.command.getPathString();
    const label = actionCandidateLabel(candidate, kind);
    const decision = literal ? `/${path}` : actionCandidateDecision(candidate, kind);
    const choose = useCallback(() => onChoose(candidate), [candidate, onChoose]);
    const point = useCallback(() => onPoint(index), [index, onPoint]);
    return <button type="button" role="option" id={id} aria-selected={active} tabIndex={-1}
        title={`/${path} — ${candidate.command.getDescShort()}`}
        onClick={choose} onMouseMove={point}
        className={`flex min-h-8 w-full flex-wrap items-baseline justify-between gap-x-2 border-b border-border/50 px-2 py-1.5 text-left hover:bg-muted/70 [@media(pointer:coarse)]:min-h-11 ${active ? "bg-muted" : ""}`}>
        <span className="min-w-0 font-medium text-sm">{label}</span>
        {decision && <span className="min-w-0 text-xs text-muted-foreground first-letter:uppercase">{decision}</span>}
    </button>;
}

/** Alliance and exact-war entry into the same contextual picker. */
export function ContextualSubjectActionsButton({ context, showLabel = false, triggerRef, contextActions, omitFromCommonPaths, disabled }: {
    context: Extract<NationActionContext, { kind: "alliance" | "alliances" | "war" }>;
    showLabel?: boolean; triggerRef?: Ref<HTMLButtonElement>; contextActions?: (close: () => void) => ReactNode; omitFromCommonPaths?: readonly string[]; disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const title = contextName(context);
    const label = context.kind === "war" ? `War actions for ${title}` : context.kind === "alliances" ? "Actions for selected alliances" : `Actions for ${title}`;
    return <Dialog open={open && !disabled} onOpenChange={setOpen}>
        <DialogTrigger asChild>
            <Button ref={triggerRef} disabled={disabled} type="button" size={showLabel ? "sm" : "iconSm"} variant={showLabel ? "outline" : "ghost"}
                aria-label={label} title={label} className={showLabel ? "shrink-0 pointer-coarse:min-h-9" : "shrink-0 pointer-coarse:size-9"}>
                <Ellipsis aria-hidden="true" className="size-4" />{showLabel && (context.kind === "war" ? "War actions" : "Actions")}
            </Button>
        </DialogTrigger>
        {open && !disabled && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,480px)] max-h-[88dvh] overflow-y-auto gap-2 p-3">
            <DialogTitle className="pr-9 text-base">{title} · Actions</DialogTitle>
            <NationActionPicker context={context} onClose={close} contextActions={contextActions?.(close)} omitFromCommonPaths={omitFromCommonPaths} />
        </DialogContent>}
    </Dialog>;
}

export function ContextualNationActionsButton({ id, name, allianceId, position, contextActions, showLabel = false }: { id: number; name: string; allianceId?: number; position?: string; contextActions?: ReactNode; showLabel?: boolean }) {
    const [open, setOpen] = useState(false);
    const [interview, setInterview] = useState(false);
    const [interviewVisited, setInterviewVisited] = useState(false);
    const { session } = useSession();
    const canInterview = !!allianceId && !!session?.guild_alliances?.includes(allianceId);
    const changeOpen = useCallback((next: boolean) => { setOpen(next); if (!next) { setInterview(false); setInterviewVisited(false); } }, []);
    const openInterview = useCallback(() => { setInterviewVisited(true); setInterview(true); }, []);
    const backToActions = useCallback(() => setInterview(false), []);
    const interviewTrigger = useRef<HTMLButtonElement>(null);
    const interviewBack = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (open && interviewVisited) (interview ? interviewBack : interviewTrigger).current?.focus();
    }, [open, interview, interviewVisited]);
    const close = useCallback(() => changeOpen(false), [changeOpen]);
    return <Dialog open={open} onOpenChange={changeOpen}>
        <DialogTrigger asChild>
            <Button type="button" size={showLabel ? "sm" : "iconSm"} variant={showLabel ? "outline" : "ghost"} aria-label={`Actions for ${name}`} title={`Actions for ${name}`}
                className={showLabel ? "shrink-0 pointer-coarse:min-h-9" : "shrink-0 pointer-coarse:size-9"}>
                <Ellipsis aria-hidden="true" className="size-4" />{showLabel && "Actions"}
            </Button>
        </DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,480px)] max-h-[88dvh] overflow-y-auto gap-2 p-3">
            <DialogTitle className="pr-9 text-base">{name} · {interview ? "Interview & mentoring" : "Actions"}</DialogTitle>
            <div hidden={interview} className="min-w-0 space-y-2">
                <NationActionPicker context={{ kind: "nation", id, name, allianceId, position }} onClose={close}
                    contextActions={<div className="flex flex-wrap gap-1.5 pointer-coarse:[&_button]:min-h-9 pointer-coarse:[&_a]:min-h-9">{canInterview && <Button ref={interviewTrigger} type="button" size="sm" variant="outline" onClick={openInterview}><MessageSquare className="size-3.5" aria-hidden="true" /> Interview & mentoring</Button>}<MultiCheckLink id={id} onClick={close} />{contextActions}</div>} />
            </div>
            {interviewVisited && <div hidden={!interview} className="min-w-0 space-y-2">
                <Button ref={interviewBack} type="button" size="sm" variant="ghost" onClick={backToActions}><ArrowLeft className="size-3.5" aria-hidden="true" /> Nation actions</Button>
                <InterviewActions key={id} subject={{ id, name }} staff />
            </div>}
        </DialogContent>}
    </Dialog>;
}

// Frequently used lookup remains a direct action.
export function SelectedNationReadButton({ ids, disabled }: { ids: readonly number[]; disabled?: boolean }) {
    const { openCommand } = useCommandLauncher();
    const launch = useCallback(() => {
        if (disabled) return;
        const candidate = getNationActionCandidates("selected").find(action => action.command.getPathString() === "who");
        if (!candidate) return;
        const values = nationActionInitialValues(candidate.command, { kind: "selected", ids });
        if (values) openCommand(candidate.command.getPathString(), values, null);
    }, [disabled, ids, openCommand]);
    return <Button type="button" size="sm" variant="outline" disabled={disabled || ids.length === 0}
        aria-label="Look up selected" onClick={launch}>Look up<span className="@max-[480px]/toolbar:hidden"> selected</span></Button>;
}

export function SelectedNationActionsButton({ ids, names, disabled, contextActions }: { ids: readonly number[]; names?: readonly string[]; disabled?: boolean; contextActions?: ReactNode }) {
    const generation = useScopeGeneration();
    const selectionKey = [...ids].sort((a, b) => a - b).join(",");
    const [snapshot, setSnapshot] = useState<{ ids: readonly number[]; names?: readonly string[]; key: string; generation: number } | null>(null);
    const close = useCallback(() => setSnapshot(null), []);
    const changeOpen = useCallback((open: boolean) => {
        if (!open) close();
        else if (!disabled && ids.length && generation === getScopeGeneration() && !isScopeTransitioning()) {
            setSnapshot({ ids: [...ids], names: names && [...names], key: selectionKey, generation });
        }
    }, [close, disabled, ids, names, selectionKey, generation]);
    const open = snapshot !== null && snapshot.key === selectionKey && snapshot.generation === generation && !disabled;
    // Equivalent selection arrays are common during table updates. A genuinely
    // changed/invalid selection must close permanently, never reopen on reselect.
    if (snapshot && !open) setSnapshot(null);
    return <Dialog open={open} onOpenChange={changeOpen}>
        <DialogTrigger asChild>
            <Button type="button" size="sm" variant="outline" disabled={disabled || !ids.length}
                aria-label="Actions for selected nations">Actions</Button>
        </DialogTrigger>
        {open && snapshot && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,480px)] max-h-[88dvh] overflow-y-auto gap-2 p-3">
            <DialogTitle className="pr-9 text-base">{snapshot.ids.length} selected · Actions</DialogTitle>
            <NationActionPicker context={{ kind: "selected", ids: snapshot.ids, names: snapshot.names }} onClose={close} contextActions={contextActions} />
        </DialogContent>}
    </Dialog>;
}
