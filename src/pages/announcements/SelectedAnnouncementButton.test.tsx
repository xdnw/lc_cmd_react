import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
    allowed: true,
    session: { user: "701", nation: 8, guild: "123", guild_name: "Copper Coast", guild_alliances: [42] },
    resolve: vi.fn(),
    review: vi.fn(),
}));

vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({ session: fixture.session }) }));
vi.mock("@/utils/PermUtil", () => ({ usePermission: () => ({ permission: { success: fixture.allowed }, isFetching: false }) }));
vi.mock("@/lib/queries", () => ({
    bulkQueryOptions: (endpoint: { name: string }, args: Record<string, unknown>) => ({
        queryKey: [endpoint.name, args], staleTime: 0,
        queryFn: () => fixture.resolve(args),
    }),
}));
vi.mock("@/components/cmd/ArgInput", () => ({ default: () => null }));
vi.mock("@/components/cmd/QueryComponent", () => ({ default: () => null }));
vi.mock("@/components/cmd/CommandActionButton", () => ({
    default: ({ args, label, disabled }: { args: Record<string, string>; label: string; disabled: boolean }) =>
        <button disabled={disabled} onClick={() => fixture.review(args)}>{label}</button>,
}));

import { SelectedAnnouncementButton } from "./SelectedAnnouncementButton";
import { exactAnnouncementAudience } from "./AnnouncementPublish";
import { beginScopeTransition, finishScopeTransition } from "@/lib/sessionScope";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

function table(rows: unknown[][]) { return { data: { cells: [["id", "nation"], ...rows] } }; }
const two = [[92001, "Alder Reach"], [92002, "Northglass"]];
function mount(ids: readonly number[], disabled = false) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = (next: readonly number[], off = false) => <QueryClientProvider client={client}>
        <SelectedAnnouncementButton ids={next} disabled={off} />
    </QueryClientProvider>;
    const rendered = render(view(ids, disabled));
    return (next: readonly number[], off = false) => rendered.rerender(view(next, off));
}

async function open() {
    fireEvent.click(screen.getByRole("button", { name: "Announce" }));
    return screen.findByRole("region", { name: "New announcement" });
}
const button = (label: string) => screen.getByRole("button", { name: label });
const review = () => button("Review announcement");
const check = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
function writeDraft() {
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Training schedule" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Review the war plan." } });
    fireEvent.change(screen.getByLabelText("Phrase 1"), { target: { value: "Review" } });
    fireEvent.change(screen.getByLabelText("Alternative 1 for phrase 1"), { target: { value: "Check" } });
}

beforeEach(() => {
    fixture.allowed = true;
    fixture.resolve.mockReset().mockResolvedValue(table(two));
    fixture.review.mockReset();
});
afterEach(cleanup);

describe("exact checked audience composer", () => {
    it("canonicalizes only valid nation IDs", () => {
        expect(exactAnnouncementAudience([2, 1, 2])).toBe("nation:1,nation:2");
        for (const ids of [[], [0], [1, NaN], [1.5], [2147483648]]) expect(exactAnnouncementAudience(ids)).toBeNull();
    });

    it("resolves the entire supplied set once, allows only a deliberate subset, and returns to the action", async () => {
        const ids = [92002, 92001]; // includes the nation not visible in the current roster filter
        const rerender = mount(ids);
        expect(fixture.resolve).not.toHaveBeenCalled();
        const composer = await open();
        await screen.findByText("2 recipients");
        expect(fixture.resolve).toHaveBeenCalledTimes(1);
        expect(fixture.resolve).toHaveBeenCalledWith(expect.objectContaining({ selection_str: "nation:92001,nation:92002" }));
        expect(within(composer).queryByRole("radiogroup", { name: "Choose audience" })).toBeNull();
        expect(check("Alder Reach").checked).toBe(true);
        expect(check("Northglass").checked).toBe(true);
        writeDraft();
        fireEvent.click(check("Northglass"));
        rerender([92001, 92002]); // a new array or reordered view does not replace the draft
        fireEvent.click(review());
        expect(fixture.review).toHaveBeenLastCalledWith({
            sendTo: "nation:92001", subject: "Training schedule", announcement: "Review the war plan.", replacements: "Review|Check",
        });
        fireEvent.click(button("Close composer"));
        await waitFor(() => expect(screen.queryByRole("region", { name: "New announcement" })).toBeNull());
        expect(button("Announce")).toBeTruthy();
        expect(fixture.review).toHaveBeenCalledTimes(1);
    });

    it("fails closed on partial or expanded resolution; retry can restore the original candidate set but never widen it", async () => {
        fixture.resolve.mockResolvedValueOnce(table([two[0]])).mockResolvedValueOnce(table([...two, [92003, "Elsewhere"]]));
        mount([92001, 92002]);
        await open();
        await screen.findByRole("alert");
        writeDraft();
        expect(review().hasAttribute("disabled")).toBe(true);
        expect(screen.queryByRole("checkbox", { name: "Alder Reach" })).toBeNull();
        fireEvent.click(button("Review recipients"));
        await waitFor(() => expect(fixture.resolve).toHaveBeenCalledTimes(2));
        await screen.findByRole("alert");
        expect(review().hasAttribute("disabled")).toBe(true);
        expect(screen.queryByRole("checkbox", { name: "Elsewhere" })).toBeNull();
        fireEvent.click(button("Review recipients"));
        await screen.findByText("2 recipients");
        expect(review().hasAttribute("disabled")).toBe(false);
    });

    it("keeps exclusions after a failed refresh and fences submission until a fresh exact resolution", async () => {
        mount([92001, 92002]);
        await open();
        await screen.findByText("2 recipients");
        writeDraft();
        fireEvent.click(check("Alder Reach"));
        expect(check("Alder Reach").checked).toBe(false);
        fixture.resolve.mockRejectedValueOnce(new Error("Could not find nations"));
        fireEvent.click(button("Refresh recipients"));
        await screen.findByText("Could not find nations");
        expect(review().hasAttribute("disabled")).toBe(true);
        expect(check("Alder Reach").checked).toBe(false);
        fireEvent.click(button("Refresh recipients"));
        await waitFor(() => expect(review().hasAttribute("disabled")).toBe(false));
        expect(check("Alder Reach").checked).toBe(false);
        fireEvent.click(review());
        expect(fixture.review.mock.calls[0][0].sendTo).toBe("nation:92002");
    });

    it("returns from a nested composer to the still-open selected Actions dialog", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        render(<QueryClientProvider client={client}>
            <Dialog>
                <DialogTrigger>Actions</DialogTrigger>
                <DialogContent aria-describedby={undefined}>
                    <DialogTitle>2 selected · Actions</DialogTitle>
                    <SelectedAnnouncementButton ids={[92001, 92002]} />
                </DialogContent>
            </Dialog>
        </QueryClientProvider>);
        fireEvent.click(button("Actions"));
        await open();
        await screen.findByText("2 recipients");
        fireEvent.click(button("Close composer"));
        const parent = await screen.findByRole("dialog", { name: "2 selected · Actions" });
        expect(within(parent).getByRole("button", { name: "Announce" })).toBeTruthy();
        expect(screen.queryByRole("region", { name: "New announcement" })).toBeNull();
        expect(fixture.review).not.toHaveBeenCalled();
    });

    it("does not mount a composer for denied or unsafe selection and closes on changed selection or account/server scope", async () => {
        fixture.allowed = false;
        const rerender = mount([92001, 92002]);
        expect(screen.queryByRole("button", { name: "Announce" })).toBeNull();
        fixture.allowed = true;
        rerender([92001, 92002], true);
        expect(button("Announce").hasAttribute("disabled")).toBe(true);
        rerender([92001, 92002]);
        await open();
        await screen.findByText("2 recipients");
        rerender([92002]);
        await waitFor(() => expect(screen.queryByRole("region", { name: "New announcement" })).toBeNull());
        rerender([92001, 92002]);
        await open();
        await screen.findByText("2 recipients");
        act(() => {
            const epoch = beginScopeTransition();
            finishScopeTransition(epoch);
        });
        await waitFor(() => expect(screen.queryByRole("region", { name: "New announcement" })).toBeNull());
        expect(fixture.review).not.toHaveBeenCalled();
    });
});
