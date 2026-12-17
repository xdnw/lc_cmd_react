import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebBalance, WebTransferResult } from "@/lib/apitypes";
import BalancePage from "./index";
import { TransferResult } from "./BankDetails";
import { getScopeGeneration, beginScopeTransition, finishScopeTransition } from "@/lib/sessionScope";

const fixture = vi.hoisted(() => ({
    balance: null as WebBalance | null,
    requests: vi.fn(),
    read: vi.fn(),
}));
vi.mock("@/components/api/SessionContext", () => ({
    useSession: () => ({ session: { nation: 7, nation_name: "Example Nation", guild: "123", guild_name: "Example Alliance" }, scopeVersion: 1 }),
}));
vi.mock("@/lib/queries", () => ({
    bulkQueryOptions: (endpoint: { name: string }) => ({
        queryKey: [endpoint.name, {}],
        queryFn: async () => { fixture.read(); return { data: fixture.balance }; },
    }),
    submitEndpoint: fixture.requests,
    BackendError: class BackendError extends Error {},
}));

const vector = (money: number, food = 0) => [money, 0, food, ...Array(10).fill(0)];
const transfer = (status: string, status_success: boolean): { data: WebTransferResult } => ({ data: {
    status, status_success, status_msg: status_success ? "Successfully transferred funds" : "Insufficient funds",
    receiver_id: 7, receiver_is_aa: false, receiver_name: "Example Nation",
    amount: vector(100, 5), note: "#deposit", messages: [],
}});
function openBank(handoff?: NonNullable<Parameters<typeof BalancePage>[0]>["withdrawalHandoff"]) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><BalancePage withdrawalHandoff={handoff} /></MemoryRouter></QueryClientProvider>);
    return client;
}

beforeEach(() => {
    fixture.balance = { id: 7, is_aa: false, total: vector(500, 50), include_grants: false, access: { "123": 0 }, breakdown: { DEPOSIT: vector(500, 50) } };
    fixture.requests.mockReset();
    fixture.read.mockReset();
});
afterEach(cleanup);

describe("withdrawal result", () => {
    const reason = "Transfers are temporarily disabled for this account due to an error.";
    const instruction = "Have a server admin use `/bank unlocktransfers nationorallianceorguild: 7` in Guild:Offshore(id=123456789012345678)";
    const authorization = "You are not authorized to make that request";
    const lock = { ...transfer("AUTHORIZATION", false).data, status_msg: authorization, messages: [reason, instruction, "Additional server warning"] };

    it("foregrounds the exact lock and continuation, preserving all original messages and other warnings", () => {
        render(<TransferResult result={lock}><button>Unlock transfers</button></TransferResult>);
        const alert = screen.getByRole("alert");
        expect(within(alert).getByRole("heading").textContent).toBe("Transfers locked");
        expect(within(alert).getByText("A server admin must unlock Example Nation’s account after a transfer error.")).not.toBeNull();
        const detail = alert.querySelector("details")!;
        expect(detail.open).toBe(false);
        expect(detail.textContent).toContain(authorization);
        expect(detail.textContent).toContain("123456789012345678");
        expect(detail.textContent).toContain(reason);
        expect(within(alert).getAllByText("Additional server warning").some(node => !detail.contains(node))).toBe(true);
        expect(detail.contains(within(alert).getByRole("button",{name:"Unlock transfers"}))).toBe(false);
    });

    it("does not present the requested vector as delivered after incomplete routing", () => {
        const partial = { ...transfer("SENT_TO_ALLIANCE_BANK", true).data, status_msg: "Sent to alliance bank", messages: ["Routed transfer incomplete; check bank transactions before retrying.", "Route hop failed"] };
        render(<TransferResult result={partial} />);
        const alert = screen.getByRole("alert");
        expect(within(alert).getByRole("heading", { name: "Transfer incomplete" })).not.toBeNull();
        expect(within(alert).getByText("Some funds moved, but delivery to Example Nation is not confirmed.")).not.toBeNull();
        expect(within(alert).getByText("Requested amount")).not.toBeNull();
        expect(within(alert).getByText("$100")).not.toBeNull();
        expect(within(alert).queryByText("Transferred amount")).toBeNull();
        expect(alert.querySelector("details")?.textContent).toContain("Route hop failed");
        expect(alert.querySelector("details")?.textContent).toContain(partial.status_msg);
    });

    it("leaves unrecognized responses and source text visible", () => {
        render(<TransferResult result={{ ...lock, messages: [reason, "Unknown instruction"] }} />);
        const alert = screen.getByRole("alert");
        expect(within(alert).getByRole("heading").textContent).toBe(authorization);
        expect(within(alert).getByText(reason)).not.toBeNull();
        expect(within(alert).getByText("Unknown instruction")).not.toBeNull();
        expect(alert.querySelector("details")).toBeNull();
    });
});

describe("personal bank", () => {
    it("prefills an exact reviewed shortfall without submitting, and rejects a different account", async () => {
        openBank({ nationId: 7, guild: "123", generation: getScopeGeneration(), draft: { MONEY: "123.45", FOOD: "3" } });
        const money = await screen.findByRole("textbox", { name: "Withdraw Money" });
        expect((money as HTMLInputElement).value).toBe("123.45");
        expect((screen.getByRole("textbox", { name: "Withdraw Food" }) as HTMLInputElement).value).toBe("3");
        expect(fixture.requests).not.toHaveBeenCalled();
        cleanup();
        openBank({ nationId: 8, guild: "123", generation: getScopeGeneration(), draft: { MONEY: "123.45" } });
        expect(screen.getByRole("alert").textContent).toContain("Account or server changed");
        expect(screen.queryByRole("textbox", { name: "Withdraw Money" })).toBeNull();
    });
    it("sends the reviewed vector once while pending, preserves a rejected draft, and refreshes after deliberate retry", async () => {
        let resolve!: (response: ReturnType<typeof transfer>) => void;
        fixture.requests.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        openBank();
        const money = await screen.findByRole("textbox", { name: "Withdraw Money" });
        const food = screen.getByRole("textbox", { name: "Withdraw Food" });
        expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
        fireEvent.change(money, { target: { value: "10" } });
        fireEvent.change(money, { target: { value: "100" } });
        fireEvent.change(food, { target: { value: "5" } });
        const button = screen.getByRole("button", { name: "Withdraw" });
        await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(button);
        fireEvent.click(button);
        await waitFor(() => expect(fixture.requests).toHaveBeenCalledTimes(1));
        expect(fixture.requests.mock.calls[0][1]).toEqual({ receiver: "nation:7", amount: '{"MONEY":100,"FOOD":5}', note: "DEPOSIT" });
        await act(async () => resolve(transfer("INSUFFICIENT_FUNDS", false)));
        await screen.findByText("Insufficient funds");
        expect((money as HTMLInputElement).value).toBe("100");
        expect((food as HTMLInputElement).value).toBe("5");
        expect(screen.queryByText("Successfully transferred funds")).toBeNull();

        fixture.requests.mockImplementationOnce(async () => {
            fixture.balance = { ...fixture.balance!, total: vector(400, 45) };
            return transfer("SUCCESS", true);
        });
        await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(button);
        await screen.findByText("Successfully transferred funds");
        expect(fixture.requests).toHaveBeenCalledTimes(2);
        expect(fixture.requests.mock.calls[1][1]).toEqual(fixture.requests.mock.calls[0][1]);
        expect((money as HTMLInputElement).value).toBe("");
        expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
        expect(screen.getByText("$400")).not.toBeNull();
        expect(fixture.read.mock.calls.length).toBeGreaterThanOrEqual(3);
    });

    it("clears the accounted request but fences a new withdrawal until records are checked after incomplete routing", async () => {
        fixture.requests.mockResolvedValueOnce({ data: { ...transfer("SENT_TO_ALLIANCE_BANK", true).data, status_msg: "Routed transfer incomplete after funds moved via alliance bank" } });
        openBank();
        const money = await screen.findByRole("textbox", { name: "Withdraw Money" }) as HTMLInputElement;
        fireEvent.change(money, { target: { value: "100" } });
        const submit = screen.getByRole("button", { name: "Withdraw" });
        await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(submit);
        await screen.findByRole("heading", { name: "Transfer incomplete" });
        expect(money.value).toBe("");
        expect(money.disabled).toBe(true);
        expect(screen.getByRole("link", { name: "Check transactions" })).not.toBeNull();
        expect(fixture.requests).toHaveBeenCalledTimes(1);
        expect(fixture.read.mock.calls.length).toBeGreaterThanOrEqual(2);
        const acknowledge = screen.getByRole("button", { name: "I checked the records" }) as HTMLButtonElement;
        await waitFor(() => expect(acknowledge.disabled).toBe(false));
        fireEvent.click(acknowledge);
        expect(money.disabled).toBe(false);
        expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
        expect(fixture.requests).toHaveBeenCalledTimes(1);
    });

    it("opens the relevant category amounts, uses a positive balance and accepts a copied map without losing an invalid draft", async () => {
        fixture.balance = { ...fixture.balance!, total: vector(12850000.25, -20), breakdown: {
            DEPOSIT: vector(11350000.25, -20), TAX: vector(1500000), GRANT: vector(-4000000)
        } };
        openBank();
        const money = await screen.findByRole("textbox", { name: "Withdraw Money" });
        const breakdown = screen.getByRole("button", { name: "Money balance breakdown" });
        fireEvent.click(breakdown);
        expect(breakdown.getAttribute("aria-expanded")).toBe("true");
        expect(screen.getByText("$11,350,000.25")).not.toBeNull();
        expect(screen.getByText("(excluded)", { exact: false })).not.toBeNull();
        expect(screen.getByText("-$4,000,000")).not.toBeNull();
        expect(screen.queryByRole("button", { name: /Use Food balance/ })).toBeNull();
        expect(screen.getByText("-20")).not.toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /Use Money balance/ }));
        expect((money as HTMLInputElement).value).toBe("12,850,000.25");

        fireEvent.click(screen.getByRole("button", { name: "Paste amounts" }));
        const dialog = screen.getByRole("dialog");
        const paste = within(dialog).getByRole("textbox", { name: "Resource amounts to paste" });
        fireEvent.change(paste, { target: { value: "{money=1,food=-2}" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "Replace amounts" }));
        expect(within(dialog).getByRole("alert")).not.toBeNull();
        expect((money as HTMLInputElement).value).toBe("12,850,000.25");
        fireEvent.change(paste, { target: { value: "{money=1250.25,food=3}" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "Replace amounts" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect((money as HTMLInputElement).value).toBe("1,250.25");
        expect((screen.getByRole("textbox", { name: "Withdraw Food" }) as HTMLInputElement).value).toBe("3");
        expect(fixture.requests).not.toHaveBeenCalled();
        const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
        let complete!: () => void;
        const writeText = vi.fn(() => new Promise<void>(resolve => { complete = resolve; }));
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
        try {
            const copy = screen.getByRole("button", { name: "Copy requested amounts" });
            fireEvent.click(copy);
            expect(writeText).toHaveBeenCalledWith("{money=1250.25,food=3}");
            const copyStatus = copy.closest("div")?.parentElement?.querySelector("[role=status]");
            expect(copyStatus?.textContent).toBe("");
            await act(async () => complete());
            expect(copyStatus?.textContent).toBe("Copied");
            writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
            fireEvent.click(copy);
            await waitFor(() => expect(copyStatus?.textContent).toBe("Copy failed"));
        } finally {
            if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
            else Reflect.deleteProperty(navigator, "clipboard");
        }
        fireEvent.click(screen.getByRole("button", { name: "Clear withdrawal amounts" }));
        expect((money as HTMLInputElement).value).toBe("");
        expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
    });

    it("compares category vectors without changing draft, preserves exact signed values and refuses partial-vector copy", async () => {
        fixture.balance = { ...fixture.balance!, total: vector(1250.123456, -20), breakdown: {
            DEPOSIT: vector(1000.123456, -20), TAX: vector(250), GRANT: vector(-400.00001, 5),
            LOAN: [0, 0] // deliberately unavailable food and remaining resources
        } };
        openBank();
        const money = await screen.findByRole("textbox", { name: "Withdraw Money" });
        fireEvent.change(money, { target: { value: "100" } });
        const compare = screen.getByRole("button", { name: "Compare balance breakdown" });
        fireEvent.click(compare);
        const dialog = screen.getByRole("dialog", { name: "Balance breakdown" });
        const table = within(dialog).getByRole("table");
        const cells = within(table);
        expect(cells.getByText("$1,250.123456")).not.toBeNull();
        expect(cells.getByText("-$400.00001")).not.toBeNull();
        expect(cells.getByText("(excluded)")).not.toBeNull();
        expect(cells.getAllByText("—").length).toBeGreaterThan(0);
        expect((within(table).getByRole("button", {name: "Copy loan amounts"}) as HTMLButtonElement).disabled).toBe(true);
        const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
        const writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText}});
        try {
            fireEvent.click(within(table).getByRole("button", {name: "Copy grant amounts"}));
            await waitFor(() => expect(writeText).toHaveBeenCalledWith("{money=-400.00001,food=5}"));
        } finally {
            if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
            else Reflect.deleteProperty(navigator, "clipboard");
        }
        fireEvent.click(within(dialog).getByRole("button", {name: "Close"}));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect((money as HTMLInputElement).value).toBe("100");
        expect(fixture.requests).not.toHaveBeenCalled();
    });

    it("never binds a withdrawal to a different account returned by the endpoint", async () => {
        fixture.balance = { ...fixture.balance!, id: 11 };
        openBank();
        await screen.findByText(/Unable to load your deposit balance/);
        expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
        expect(fixture.requests).not.toHaveBeenCalled();
    });

    it("keeps a same-authority interrupted withdrawal uncertain instead of inviting a duplicate", async () => {
        let resolve!: (response: ReturnType<typeof transfer>) => void;
        fixture.requests.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        openBank();
        const money = await screen.findByRole("textbox", { name: "Withdraw Money" });
        fireEvent.change(money, { target: { value: "10" } });
        const button = screen.getByRole("button", { name: "Withdraw" });
        await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(button);
        await waitFor(() => expect(fixture.requests).toHaveBeenCalledTimes(1));
        act(() => { const epoch = beginScopeTransition(); finishScopeTransition(epoch); });
        await act(async () => resolve(transfer("SUCCESS", true)));
        await screen.findByText("Withdrawal not confirmed");
        expect((money as HTMLInputElement).value).toBe("10");
        expect((button as HTMLButtonElement).disabled).toBe(true);
        expect(fixture.requests).toHaveBeenCalledTimes(1);
    });

    it("keeps the draft and blocks retry after an unconfirmed response", async () => {
        fixture.requests.mockRejectedValueOnce(new Error("Connection lost"));
        openBank();
        const money = await screen.findByRole("textbox", { name: "Withdraw Money" });
        fireEvent.change(money, { target: { value: "10" } });
        const button = screen.getByRole("button", { name: "Withdraw" });
        await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(button);
        await screen.findByText("Withdrawal not confirmed");
        expect((money as HTMLInputElement).value).toBe("10");
        expect((button as HTMLButtonElement).disabled).toBe(true);
        expect(fixture.requests).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: "I checked the records" })).not.toBeNull();
    });
});
