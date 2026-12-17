import { useEffect, useId, useRef } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Mail } from "lucide-react";
import { VIEW_ANNOUNCEMENT } from "@/lib/endpoints";
import { submitEndpoint } from "@/lib/queries";
import { useScopeGeneration } from "@/lib/sessionScope";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/api/SessionContext";
import { announcementRouteScope, announcementTitlesOptions, refreshAnnouncementState, useAnnouncementAction } from "../announcements/announcementState";

export default function Announcement() {
    const { id } = useParams();
    const location = useLocation();
    const { session } = useSession();
    const scope = announcementRouteScope(session);
    const boundScope = location.state?.announcementScope;
    // A guild-local ID selected under another authority is not this guild's
    // announcement. Do not mount the read/mark operation at all.
    if (typeof boundScope === "string" && boundScope !== scope) {
        return <Navigate to={`${process.env.BASE_PATH}announcements`} replace />;
    }
    if (!scope || boundScope !== scope) {
        return <DirectAnnouncementOpen id={id} scope={scope} guildName={session?.guild_name} />;
    }
    return <AnnouncementReader key={`${location.key}:${id}`} id={id} scope={scope} />;
}

function isAnnouncementId(id?: string): boolean {
    return !!id && /^\d+$/.test(id) && Number(id) > 0 && Number(id) <= 2147483647;
}

function DirectAnnouncementOpen({ id, scope, guildName }: { id?: string; scope: string | null; guildName?: string | null }) {
    const location = useLocation();
    const valid = isAnnouncementId(id);
    const titles = useQuery({ ...announcementTitlesOptions(), enabled: valid && !!scope });
    const title = titles.data?.data?.values?.find(entry => String(entry.id) === id)?.title;
    return <section className="mx-auto max-w-4xl space-y-2 px-3 py-3 sm:px-4">
        <Button variant="ghost" asChild><Link to={`${process.env.BASE_PATH}announcements`}><ChevronLeft className="size-4" />Announcements</Link></Button>
        {!valid ? <p role="alert">Invalid announcement link.</p>
            : !scope ? <p role="alert">Link your nation and select a server to open this announcement.</p>
            : titles.isPending ? <p role="status">Loading announcement…</p>
            : <div className="space-y-3 rounded-lg border bg-card p-4">
                <h1 className="text-xl font-semibold">{title ?? `Announcement #${id}`}</h1>
                {guildName && <p className="text-sm text-muted-foreground">{guildName}</p>}
                <Button asChild><Link to={location.pathname} replace state={{ announcementScope: scope }}>Open announcement</Link></Button>
            </div>}
    </section>;
}

function AnnouncementReader({ id, scope }: { id?: string; scope: string }) {
    const location = useLocation();
    const navigate = useNavigate();
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const visitId = useId();
    const valid = isAnnouncementId(id);
    const fromList = location.state?.fromAnnouncements === true;
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    const reader = useQuery({
        // A mount represents a visit, not a session-verification epoch. A new
        // navigation gets its own operation even when a history key is reused.
        queryKey: [VIEW_ANNOUNCEMENT.endpoint.name, { ann_id: id }, location.key, visitId],
        enabled: valid,
        queryFn: async () => {
            try {
                return await submitEndpoint(VIEW_ANNOUNCEMENT.endpoint, { ann_id: id! }, generation);
            } finally {
                // Opening also changes the server's read state.
                void refreshAnnouncementState(client, generation);
            }
        },
        // Keep the visit across a short same-account verification pause. The
        // shared scope cache is cleared on authority changes.
        gcTime: 60_000,
        staleTime: Infinity,
        refetchOnMount: false,
        retryOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retry: false,
        networkMode: "always",
        meta: { persist: false, endpointName: VIEW_ANNOUNCEMENT.endpoint.name },
    });
    const { setUnread, pendingId, feedback } = useAnnouncementAction();
    const announcement = reader.data?.data;
    const ready = reader.isSuccess && !reader.isFetching && !!announcement;
    const subjectHeading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (ready && document.activeElement === document.body) subjectHeading.current?.focus({ preventScroll: true });
    }, [ready]);

    // Refresh titles only after the intentional view completes. No other
    // message body or view operation is necessary to offer continuation.
    const titles = useQuery({
        ...announcementTitlesOptions(),
        enabled: fromList && ready,
    });
    const entries = titles.data?.data?.values ?? [];
    const currentIndex = entries.findIndex(entry => entry.id === announcement?.id);
    const nextUnread = fromList && ready && !titles.isFetching && !titles.isError && currentIndex >= 0
        ? entries.slice(currentIndex + 1).find(entry => entry.active)
            ?? entries.slice(0, currentIndex).find(entry => entry.active)
        : undefined;

    function back() {
        if (fromList) navigate(-1);
        else navigate(`${process.env.BASE_PATH}announcements`);
    }

    async function unreadAndReturn() {
        if (announcement && await setUnread(announcement.id, true) && mounted.current) back();
    }

    return (
        <section className="mx-auto w-full min-w-0 max-w-4xl px-3 py-3 sm:px-4">
            <div className="sticky top-0 z-10 mb-2 flex flex-wrap items-center justify-between gap-1 bg-background/95 py-1">
                <Button variant="ghost" size="sm" className="-ml-1 gap-1 px-1.5 pointer-coarse:h-11" onClick={back} disabled={pendingId !== null}><ChevronLeft className="size-4" />Announcements</Button>
                {ready && <Button variant="ghost" size="sm" className="gap-1.5 text-foreground/80 hover:text-foreground pointer-coarse:h-11" disabled={pendingId !== null} onClick={() => void unreadAndReturn()}><Mail className="size-4" />{pendingId !== null ? "Saving…" : "Mark unread & return"}</Button>}
            </div>
            {feedback?.error && <p role="alert" className="mb-3 break-words text-sm text-destructive">{feedback.text}</p>}
            {!valid ? <p role="alert" className="rounded-md border p-4 text-sm">Invalid announcement link.</p>
                : reader.isFetching || reader.isPending ? <p role="status" className="rounded-md border p-4 text-sm text-muted-foreground">Opening announcement…</p>
                : reader.isError ? <div className="rounded-md border border-destructive/50 p-4" role="alert"><p className="break-words text-sm">{reader.error.message}</p><Button variant="outline" className="mt-3" onClick={() => void reader.refetch()}>Try again</Button></div>
                : announcement && (
                    <>
                        <article className="min-w-0 rounded-lg border bg-card">
                            <header className="border-b px-4 py-3 sm:px-6">
                                <h1 ref={subjectHeading} tabIndex={-1} className="[overflow-wrap:anywhere] text-xl font-semibold leading-tight tracking-tight sm:text-2xl">{announcement.title}</h1>
                            </header>
                            <div className="min-w-0 max-w-[76ch] overflow-x-auto whitespace-pre-wrap break-words px-4 py-5 text-base leading-relaxed sm:px-6 [&_a]:text-primary [&_a]:underline [&_img]:max-w-full [&_pre]:whitespace-pre-wrap [&_table]:max-w-full">
                                <MarkupRenderer content={announcement.content} />
                            </div>
                        </article>
                        {nextUnread && <Link to={`${process.env.BASE_PATH}announcement/${nextUnread.id}`}
                            replace state={{ fromAnnouncements: true, announcementScope: scope }} prefetch="none"
                            className="group mt-2 flex min-h-9 min-w-0 items-center justify-between gap-3 rounded-md border bg-card px-3 py-2 no-underline hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:min-h-11 sm:px-4"
                            style={{ textDecoration: "none" }} aria-label={`Next unread: ${nextUnread.title}`}
                            aria-disabled={pendingId !== null || undefined} onClick={event => { if (pendingId !== null) event.preventDefault(); }}>
                            <span className="min-w-0">
                                <span className="block text-xs font-normal text-muted-foreground">Next unread</span>
                                <span className="block [overflow-wrap:anywhere] text-sm font-medium group-hover:underline group-focus-visible:underline">{nextUnread.title}</span>
                            </span>
                            <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
                        </Link>}
                    </>
                )}
        </section>
    );
}
