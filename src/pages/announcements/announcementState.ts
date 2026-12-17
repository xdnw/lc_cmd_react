import { useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ANNOUNCEMENTS, ANNOUNCEMENT_TITLES, READ_ANNOUNCEMENT, UNREAD_ANNOUNCEMENT, UNREAD_COUNT } from "@/lib/endpoints";
import { bulkQueryOptions, submitEndpoint } from "@/lib/queries";
import type { WebSession } from "@/lib/apitypes";
import { assertScopeGeneration, getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";

// Announcement IDs and read state are local to the guild and recipient.
// History contains only their binding, never content or credentials.
export function announcementRouteScope(session: WebSession | null): string | null {
    if (!session?.guild || !session.nation) return null;
    return JSON.stringify([session.user ?? null, session.nation, session.guild]);
}

// A brief freshness window lets returning from the reader reuse its freshly
// loaded titles; every confirmed or uncertain write explicitly invalidates them.
export function announcementTitlesOptions() {
    return bulkQueryOptions(ANNOUNCEMENT_TITLES.endpoint, { read: "true" }, false, 5000);
}

// The count includes more announcement types than the MESSAGE-only list. Refresh
// each server-owned result instead of deriving the count from visible titles.
export async function refreshAnnouncementState(client: QueryClient, generation: number) {
    if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
    await Promise.all([ANNOUNCEMENT_TITLES, ANNOUNCEMENTS, UNREAD_COUNT].map(({ endpoint }) =>
        client.invalidateQueries({ queryKey: [endpoint.name] })
    ));
}

export function useAnnouncementAction() {
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const busy = useRef(false);
    const [pendingId, setPendingId] = useState<number | null>(null);
    const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

    async function setUnread(id: number, unread: boolean): Promise<boolean> {
        if (busy.current) return false;
        busy.current = true;
        setPendingId(id);
        setFeedback(null);
        try {
            const endpoint = unread ? UNREAD_ANNOUNCEMENT : READ_ANNOUNCEMENT;
            const result = await submitEndpoint(endpoint.endpoint, { ann_id: String(id) }, generation);
            if (!result.data?.success) throw new Error(result.data?.message || "The change was not confirmed.");
            await refreshAnnouncementState(client, generation);
            assertScopeGeneration(generation);
            setFeedback({ error: false, text: unread ? "Marked as unread." : "Marked as read." });
            return true;
        } catch (error) {
            // A missing response doesn't establish that a write failed; refresh
            // the actual state and let the recipient decide what to do next.
            await refreshAnnouncementState(client, generation);
            setFeedback({ error: true, text: error instanceof Error ? error.message : String(error) });
            return false;
        } finally {
            busy.current = false;
            setPendingId(null);
        }
    }
    return { pendingId, feedback, setUnread };
}
