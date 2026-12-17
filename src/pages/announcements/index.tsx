import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, LoaderCircle, Mail, MailCheck, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/api/SessionContext";
import { announcementRouteScope, announcementTitlesOptions, useAnnouncementAction } from "./announcementState";

import { usePermission } from "@/utils/PermUtil";
import AnnouncementPublish, { ANNOUNCE_COMMAND } from "./AnnouncementPublish";

const PAGE_SIZE = 12;

export default function Announcements() {
    const { session, scopePending } = useSession();
    const scope = announcementRouteScope(session);
    const { permission } = usePermission(ANNOUNCE_COMMAND, { enabled: Boolean(scope && !scopePending) });
    const canPublish = Boolean(scope && !scopePending && permission?.success);
    const [composeScope, setComposeScope] = useState<string | null>(null);
    const composing = scope !== null && composeScope === scope;
    useEffect(() => {
        if (composeScope !== null && composeScope !== scope) setComposeScope(null);
    }, [composeScope, scope]);
    const [params, setParams] = useSearchParams();
    const heading = useRef<HTMLHeadingElement>(null);
    const createButton = useRef<HTMLButtonElement>(null);
    const returningFromCompose = useRef(false);
    useEffect(() => {
        if (!composing && returningFromCompose.current) {
            returningFromCompose.current = false;
            createButton.current?.focus({ preventScroll: true });
        }
    }, [composing]);
    const list = useRef<HTMLUListElement>(null);
    const markFocus = useRef<{ button: HTMLButtonElement; index: number } | null>(null);
    const unreadOnly = params.get("unread") === "1";
    const requestedPage = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
    const titles = useQuery(announcementTitlesOptions());
    const { pendingId, feedback, setUnread } = useAnnouncementAction();
    const entries = titles.data?.data?.values ?? [];
    const unreadCount = entries.filter(entry => entry.active).length;
    const filtered = unreadOnly ? entries.filter(entry => entry.active) : entries;
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(requestedPage, pageCount);
    const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    // A read can remove the last item on the final unread page. Commit the
    // clamped page only after a successful title refresh, so a later arrival
    // cannot unexpectedly jump the recipient back to an obsolete page.
    useEffect(() => {
        if (!titles.isSuccess || titles.isFetching || requestedPage === page) return;
        setParams(current => {
            const next = new URLSearchParams(current);
            if (page > 1) next.set("page", String(page));
            else next.delete("page");
            return next;
        }, { replace: true, preventScrollReset: true });
    }, [page, requestedPage, setParams, titles.isFetching, titles.isSuccess]);

    // The unread filter may remove the focused row after server readback.
    // Keep keyboard marking continuous without moving focus if the user went elsewhere.
    useEffect(() => {
        if (pendingId !== null || !markFocus.current) return;
        const { button, index } = markFocus.current;
        markFocus.current = null;
        if (button.isConnected || document.activeElement !== document.body) return;
        const actions = list.current?.querySelectorAll<HTMLButtonElement>("button");
        (actions?.[Math.min(index, actions.length - 1)] ?? heading.current)?.focus({ preventScroll: true });
    }, [pendingId]);

    function changeList(unread: boolean, nextPage: number, paging = false) {
        const next = new URLSearchParams();
        if (unread) next.set("unread", "1");
        if (nextPage > 1) next.set("page", String(nextPage));
        if (paging) heading.current?.focus({ preventScroll: true });
        setParams(next, { replace: true, preventScrollReset: !paging });
    }

    return (
        <section className={`mx-auto w-full min-w-0 px-3 py-3 sm:px-4 ${composing ? "max-w-[92rem]" : "max-w-4xl"}`} aria-labelledby="announcement-heading">
            <header className={composing ? "sr-only" : "mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5"}>
                <h1 ref={heading} tabIndex={-1} id="announcement-heading" className="text-xl font-semibold tracking-tight">Announcements</h1>
                {!composing && <div className="flex flex-wrap items-center gap-2">
                {titles.data && <div className="inline-flex shrink-0 items-center gap-0.5" role="group" aria-label="Filter announcements">
                    <Button size="sm" variant="filter" aria-pressed={!unreadOnly} onClick={() => changeList(false, 1)}>All</Button>
                    <Button size="sm" variant="filter" aria-pressed={unreadOnly} onClick={() => changeList(true, 1)}>Unread ({unreadCount})</Button>
                </div>}
                {canPublish && !composing && <Button ref={createButton} size="sm" className="pointer-coarse:h-9" onClick={() => setComposeScope(scope)}><Plus className="size-4" />New announcement</Button>}
                </div>}
            </header>
            {composing ? <AnnouncementPublish key={scope} authorized={canPublish} guildName={session?.guild_name ?? session?.guild ?? ""} onClose={() => { returningFromCompose.current = true; setComposeScope(null); }} /> :
            <>
            {feedback?.error && <p role="alert" className="mb-3 break-words text-sm text-destructive">{feedback.text}</p>}
            {feedback && !feedback.error && <span role="status" className="sr-only">{feedback.text}</span>}
            {titles.isError && <div role="alert" className="mb-3 rounded-md border border-destructive/50 p-3 text-sm">
                <p className="break-words">{titles.error.message}</p>
                <Button size="sm" variant="outline" className="mt-2" onClick={() => void titles.refetch()}>Refresh messages</Button>
            </div>}
            {titles.isPending ? <p role="status" className="p-4 text-sm text-muted-foreground">Loading messages…</p> : titles.data && (
                visible.length === 0 ? <div className="rounded-md border bg-card px-3 py-4 text-sm text-muted-foreground">
                    {unreadOnly ? "No unread messages." : "No announcements."}
                </div> : (
                    <ul ref={list} className="divide-y rounded-md border bg-card">
                        {visible.map((entry, index) => (
                            <li key={entry.id} className="flex min-w-0 items-center gap-1 px-2 transition-colors hover:bg-muted/40 sm:px-3">
                                <Link to={`${process.env.BASE_PATH}announcement/${entry.id}`} state={{ fromAnnouncements: true, announcementScope: scope }} prefetch="none"
                                    className="group flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-sm py-1.5 text-foreground no-underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] pointer-coarse:min-h-11"
                                    style={{ textDecoration: "none", color: "hsl(var(--foreground))" }}
                                    aria-label={entry.title} aria-describedby={`announcement-state-${entry.id}`} aria-disabled={pendingId !== null || undefined}
                                    onClick={event => { if (pendingId !== null) event.preventDefault(); }}>
                                    <span className={`size-2 shrink-0 rounded-full ${entry.active ? "bg-primary" : "bg-transparent"}`} aria-hidden="true" />
                                    <span className={`min-w-0 [overflow-wrap:anywhere] text-sm leading-snug group-hover:underline group-focus-visible:underline ${entry.active ? "font-semibold" : "font-normal text-foreground/80"}`}>{entry.title}</span>
                                    <span id={`announcement-state-${entry.id}`} className="sr-only">{entry.active ? "Unread" : "Read"}</span>
                                </Link>
                                <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:text-foreground aria-disabled:opacity-50 pointer-coarse:size-11"
                                    aria-disabled={pendingId !== null || undefined}
                                    aria-label={`${entry.active ? "Mark as read" : "Mark as unread"}: ${entry.title}`}
                                    title={entry.active ? "Mark as read" : "Mark as unread"}
                                    onClick={event => {
                                        if (pendingId !== null) return;
                                        if (event.detail === 0) markFocus.current = { button: event.currentTarget, index };
                                        void setUnread(entry.id, !entry.active);
                                    }}>
                                    {pendingId === entry.id ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                                        : entry.active ? <MailCheck className="size-4" aria-hidden="true" /> : <Mail className="size-4" aria-hidden="true" />}
                                </Button>
                            </li>
                        ))}
                    </ul>
                )
            )}
            {pageCount > 1 && <nav aria-label="Message pages" className="mt-2 flex items-center justify-end gap-2">
                <Button variant="outline" size="sm" className="pointer-coarse:h-9" disabled={page === 1} onClick={() => changeList(unreadOnly, page - 1, true)}><ChevronLeft className="size-4" />Previous</Button>
                <span className="text-sm text-muted-foreground">{page} / {pageCount}</span>
                <Button variant="outline" size="sm" className="pointer-coarse:h-9" disabled={page === pageCount} onClick={() => changeList(unreadOnly, page + 1, true)}>Next<ChevronRight className="size-4" /></Button>
            </nav>}
            </>}
        </section>
    );
}
