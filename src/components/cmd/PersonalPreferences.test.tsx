import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSession } from "@/lib/apitypes";
import { PersonalPreferencesDialog } from "./PersonalPreferences";

const state = vi.hoisted(() => ({
    session: {} as WebSession,
    refetch: vi.fn<() => Promise<void>>(),
}));
vi.mock("@/components/api/SessionContext", () => ({
    useSession: () => ({ session: state.session, scopeVersion: 0, scopePending: false, scopeUnavailable: false, refetchSessionFresh: state.refetch }),
}));
vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
vi.mock("@/utils/PermUtil", () => ({ usePermission: () => ({}) }));
vi.mock("./ArgInput", () => ({ default: () => null }));
vi.mock("./CommandLauncherButton", () => ({ default: () => null }));

function renderPanel() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = () => <QueryClientProvider client={client}>
        <PersonalPreferencesDialog open onOpenChange={vi.fn()} />
    </QueryClientProvider>;
    const mounted = render(view());
    return { rerender: () => mounted.rerender(view()) };
}
const privacy = () => within(screen.getByRole("region", { name: "Privacy" }));

describe("personal privacy status", () => {
    beforeEach(() => {
        state.session = { user: "900000000000000201", user_name: "Mira", user_valid: true, expires: 9000, delegates_to: 0, fa_server: 0, ma_server: 0 };
        state.refetch.mockReset().mockResolvedValue(undefined);
    });

    it("distinguishes an unavailable status from not opted out and shows the matching action after readback", async () => {
        const panel = renderPanel();
        await waitFor(() => expect(privacy().getByText("Status unknown")).toBeTruthy());
        expect(privacy().getByRole("button", { name: "Opt out & delete records" })).toBeTruthy();
        expect(privacy().getByRole("button", { name: "Resume logging" })).toBeTruthy();

        state.session = { ...state.session, privacy_opt_out: false };
        panel.rerender();
        expect(privacy().getByText("Logging allowed")).toBeTruthy();
        expect(privacy().queryByRole("button", { name: "Resume logging" })).toBeNull();
        fireEvent.click(privacy().getByRole("button", { name: "Opt out & delete records" }));
        expect(screen.getByRole("region", { name: "Review preference change" }).textContent).toContain("across all Discord servers");
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

        state.session = { ...state.session, privacy_opt_out: true };
        panel.rerender();
        expect(privacy().getByText("Logging blocked")).toBeTruthy();
        expect(privacy().queryByRole("button", { name: "Opt out & delete records" })).toBeNull();
        fireEvent.click(privacy().getByRole("button", { name: "Resume logging" }));
        expect(screen.getByRole("region", { name: "Review preference change" }).textContent).toContain("cannot be restored");
    });

    it("refreshes privacy without a guild, and disables changes while reading", async () => {
        state.session = { ...state.session, privacy_opt_out: false };
        renderPanel();
        await waitFor(() => expect(privacy().getByText("Logging allowed")).toBeTruthy());
        let release!: () => void;
        state.refetch.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
        fireEvent.click(privacy().getByRole("button", { name: "Refresh" }));
        expect(privacy().getByText("Checking…")).toBeTruthy();
        expect((privacy().getByRole("button", { name: "Opt out & delete records" }) as HTMLButtonElement).disabled).toBe(true);
        await act(async () => { release(); });
        expect(privacy().getByText("Logging allowed")).toBeTruthy();
    });
});
