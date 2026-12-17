import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({
    messages: [
        { id: 101, type: 0, title: "City grants", content: "Your grant instructions", active: true },
        { id: 102, type: 0, title: "Raid policy", content: "Follow DNR", active: true },
    ],
    fail: false,
    session: { user: "700", nation: 7, guild: "123", guild_name: "Example Alliance" },
    submit: vi.fn(),
}));

vi.mock("@/utils/PermUtil", () => ({ usePermission: () => ({ permission: { success: false }, isFetching: false }) }));
vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({ session: transport.session }) }));

vi.mock("@/lib/queries", () => ({
    bulkQueryOptions: (endpoint: {name: string}, args: Record<string, string>) => ({
        queryKey: [endpoint.name, args],
        queryFn: async () => ({ data: { values: transport.messages.filter(message => message.type === 0).map(message => ({ ...message, content: "" })) } }),
        staleTime: 0,
    }),
    submitEndpoint: transport.submit,
}));
vi.mock("@/components/ui/MarkupRenderer", () => ({
    default: ({ content }: { content: string }) => <span>{content}</span>,
}));

import Announcements from "./index";
import { announcementRecipients, serializeAnnouncementReplacements } from "./AnnouncementPublish";
import Announcement from "../announcement/index";
import { beginScopeTransition, finishScopeTransition } from "@/lib/sessionScope";

const base = process.env.BASE_PATH || "/";
function mount(path: string | { pathname: string; state: unknown } = `${base}announcements`) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
        <Route path={`${base}announcements`} element={<Announcements />} />
        <Route path={`${base}announcement/:id`} element={<Announcement />} />
    </Routes></MemoryRouter></QueryClientProvider>);
    return { client, invalidate };
}
const city = () => screen.getByRole("link", { name: "City grants" });
const row = () => within(city().closest("li")!);

beforeEach(() => {
    transport.messages.splice(2);
    transport.messages.forEach(message => { message.active = true; });
    transport.fail = false;
    transport.session = { user: "700", nation: 7, guild: "123", guild_name: "Example Alliance" };
    transport.submit.mockReset();
    transport.submit.mockImplementation(async (endpoint: { name: string }, args: { ann_id: string }) => {
        const message = transport.messages.find(entry => entry.id === Number(args.ann_id));
        if (!message) throw new Error("Announcement not found.");
        if (endpoint.name === "view_announcement") {
            const result = { ...message }; // server returns the *prior* active flag
            message.active = false;
            return { data: result };
        }
        if (transport.fail) throw new Error("Member role required.");
        message.active = endpoint.name === "unread_announcement";
        return { data: { success: true } };
    });
});
afterEach(cleanup);

describe("recipient message reading", () => {
    it("opens deliberately, refreshes both scoped results, and reads again after mark-unread without reload", async () => {
        const { invalidate } = mount();
        await screen.findByRole("link", { name: "City grants" });
        fireEvent.mouseOver(city());
        fireEvent.focus(city());
        expect(transport.submit).not.toHaveBeenCalled();
        fireEvent.click(city());
        await screen.findByRole("heading", { name: "City grants" });
        expect(transport.messages[0].active).toBe(false);
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ["announcement_titles"] });
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ["unread_count"] });
        fireEvent.click(screen.getByRole("button", { name: /^Announcements$/ }));
        await screen.findByRole("button", { name: "Mark as unread: City grants" });
        fireEvent.click(row().getByRole("button", { name: /Mark as unread/ }));
        await screen.findByRole("button", { name: "Mark as read: City grants" });
        expect(transport.messages[0].active).toBe(true);
        fireEvent.click(city());
        await screen.findByRole("heading", { name: "City grants" });
        expect(transport.messages[0].active).toBe(false);
        expect(transport.submit.mock.calls.filter(([endpoint]) => endpoint.name === "view_announcement")).toHaveLength(2);
        fireEvent.click(screen.getByRole("button", { name: "Mark unread & return" }));
        await screen.findByRole("button", { name: "Mark as read: City grants" });
        expect(transport.messages[0].active).toBe(true);
    });

    it("preserves the unread filter after reading and handles an explicit denied change", async () => {
        mount();
        await screen.findByRole("link", { name: "City grants" });
        fireEvent.click(screen.getByRole("button", { name: "Unread (2)" }));
        fireEvent.click(city());
        await screen.findByRole("heading", { name: "City grants" });
        fireEvent.click(screen.getByRole("button", { name: /^Announcements$/ }));
        await screen.findByRole("button", { name: "Unread (1)" });
        await waitFor(() => expect(screen.queryByRole("link", { name: "City grants" })).toBeNull());
        transport.fail = true;
        fireEvent.click(screen.getByRole("button", { name: "Mark as read: Raid policy" }));
        await screen.findByRole("alert");
        expect(screen.getByRole("alert").textContent).toContain("Member role required");
        expect(transport.messages[1].active).toBe(true);
    });

    it("continues to the next unread title on explicit selection and returns to the original list", async () => {
        mount();
        await screen.findByRole("link", { name: "City grants" });
        fireEvent.click(screen.getByRole("button", { name: "Unread (2)" }));
        fireEvent.click(city());
        await screen.findByRole("heading", { name: "City grants" });
        const next = await screen.findByRole("link", { name: "Next unread: Raid policy" });
        fireEvent.mouseOver(next);
        fireEvent.focus(next);
        expect(transport.messages[1].active).toBe(true);
        expect(transport.submit.mock.calls.filter(([endpoint]) => endpoint.name === "view_announcement")).toHaveLength(1);
        fireEvent.click(next);
        await screen.findByRole("heading", { name: "Raid policy" });
        expect(transport.messages[1].active).toBe(false);
        fireEvent.click(screen.getByRole("button", { name: /^Announcements$/ }));
        await screen.findByRole("button", { name: "Unread (0)" });
        expect(screen.getByRole("button", { name: "Unread (0)" }).getAttribute("aria-pressed")).toBe("true");
        expect(screen.queryByRole("link", {name: "City grants"})).toBeNull();
    });

    it("keeps a direct reader usable without another read on same-authority verification", async () => {
        mount(`${base}announcement/101`);
        await screen.findByRole("heading", { name: "City grants" });
        expect(transport.submit).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("link", { name: "Open announcement" }));
        await screen.findByText("Your grant instructions");
        expect(transport.submit).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("link", { name: /Next unread/ })).toBeNull();
        act(() => {
            const epoch = beginScopeTransition();
            finishScopeTransition(epoch);
        });
        await screen.findByRole("heading", { name: "City grants" });
        expect(transport.submit).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: /^Announcements$/ }));
        await screen.findByRole("link", { name: "City grants" });
    });

    it("returns from the last unread page, corrects its page when it empties, and stays there on a new unread arrival", async () => {
        for (let n = 1; n <= 11; n++) {
            transport.messages.push({ id: 200 + n, type: 0, title: `Archive message ${n}`, content: "Archived instructions", active: true });
        }
        const { client } = mount(`${base}announcements?unread=1`);
        await screen.findByRole("link", { name: "City grants" });
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        await screen.findByRole("link", { name: "Archive message 11" });
        expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Announcements" }));
        fireEvent.click(screen.getByRole("link", { name: "Archive message 11" }));
        await screen.findByRole("heading", { name: "Archive message 11" });
        fireEvent.click(screen.getByRole("button", { name: /^Announcements$/ }));
        await screen.findByRole("link", { name: "City grants" });
        await waitFor(() => expect(screen.queryByRole("navigation", { name: "Message pages" })).toBeNull());
        // A later arrival must not restore the obsolete page 2 selection.
        await act(async () => {
            transport.messages[12].active = true;
            await client.invalidateQueries({ queryKey: ["announcement_titles"] });
        });
        await screen.findByText("1 / 2");
        expect(screen.getByRole("link", { name: "City grants" })).toBeTruthy();
        expect(screen.queryByRole("link", { name: "Archive message 11" })).toBeNull();
    });

    it("keeps the recipient on the list until a pending row change reports its outcome", async () => {
        mount();
        await screen.findByRole("link", { name: "City grants" });
        let deny!: (error: Error) => void;
        transport.submit.mockImplementationOnce(() => new Promise((_, reject) => { deny = reject; }));
        fireEvent.click(row().getByRole("button", { name: /Mark as read/ }));
        const other = screen.getByRole("link", { name: "Raid policy" });
        expect(other.getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(other);
        expect(screen.getByRole("heading", { name: "Announcements" })).toBeTruthy();
        expect(transport.submit).toHaveBeenCalledTimes(1);
        await act(async () => deny(new Error("Member role required.")));
        await screen.findByRole("alert");
        expect(screen.getByRole("alert").textContent).toContain("Member role required");
        expect(other.getAttribute("aria-disabled")).toBeNull();
    });

    it("permits a deliberate direct view of a recipient item absent from the MESSAGE title list", async () => {
        transport.messages.push({ id: 104, type: 1, title: "Discord invitation", content: "Your invitation", active: true });
        mount(`${base}announcement/104`);
        await screen.findByRole("heading", { name: "Announcement #104" });
        expect(transport.submit).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("link", { name: "Open announcement" }));
        await screen.findByRole("heading", { name: "Discord invitation" });
        expect(transport.messages[2].active).toBe(false);
        expect(screen.queryByRole("link", { name: /Next unread/ })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /^Announcements$/ }));
        await screen.findByRole("link", { name: "City grants" });
        expect(screen.queryByRole("link", { name: "Discord invitation" })).toBeNull();
    });

    it("does not mount an old-guild read even if the ID exists in the current guild", async () => {
        mount({ pathname: `${base}announcement/101`, state: {
            fromAnnouncements: true, announcementScope: JSON.stringify(["700", 7, "old-guild"]),
        } });
        await screen.findByRole("link", { name: "City grants" });
        expect(transport.messages[0].active).toBe(true);
        expect(transport.submit).not.toHaveBeenCalled();
    });

    it("shows a direct-link error and returns to the list without trying again automatically", async () => {
        mount(`${base}announcement/999`);
        fireEvent.click(await screen.findByRole("link", { name: "Open announcement" }));
        await screen.findByRole("alert");
        expect(transport.submit).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: /^Announcements$/ }));
        await screen.findByRole("link", { name: "City grants" });
    });
});

describe("announcement publication arguments", () => {
    it("pins a deduplicated identity set without silently accepting a partial or empty result", () => {
        expect(announcementRecipients({ cells: [["id", "nation"], [7, "Alder"], ["8", "North"], [7, "Alder"]] }))
            .toEqual([{ id: 7, name: "Alder" }, { id: 8, name: "North" }]);
        expect(() => announcementRecipients({ cells: [["id", "nation"], [7, "Alder"]], errors: [{}] })).toThrow();
        expect(() => announcementRecipients({ cells: [["id", "nation"], [true, "Alder"]] })).toThrow();
        expect(() => announcementRecipients({ cells: [["id", "nation"]] })).toThrow("No nations");
    });
    it("preserves announcement replacement line syntax for the existing command", () => {
        expect(serializeAnnouncementReplacements("review|check\r\nFriday|Thursday\nplan|schedule"))
            .toBe("review|check\\nFriday|Thursday\\nplan|schedule");
    });
});
