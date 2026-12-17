import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandActionResult } from "./useCommandExecution";
import { SelectedMemberAccessPanel } from "./SelectedMemberAccess";

const mock = vi.hoisted(() => ({
    submit: vi.fn(),
    run: vi.fn(),
    allowed: true,
    generation: 1,
}));

vi.mock("@/lib/queries", () => ({
    submitEndpoint: mock.submit,
    bulkQueryOptions: (endpoint: { name: string }, args: unknown) => ({
        queryKey: ["test-bulk", endpoint.name, args],
        queryFn: () => mock.submit(endpoint, args, mock.generation),
    }),
}));
vi.mock("@/lib/sessionScope", async importOriginal => ({
    ...await importOriginal<typeof import("@/lib/sessionScope")>(),
    getScopeGeneration: () => mock.generation,
    useScopeGeneration: () => mock.generation,
    isScopeTransitioning: () => false,
}));
vi.mock("@/utils/PermUtil", () => ({ usePermission: () => ({ permission: { success: mock.allowed }, isFetching: false }) }));
vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({}) }));
vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
vi.mock("./ListComponent", () => ({
    default: ({ options, initialValue, setOutputValue }: {
        options: { label: string; value: string }[]; initialValue: string; setOutputValue: (name: string, value: string) => void;
    }) => <select aria-label="Choose role" value={initialValue} onChange={event => setOutputValue("role", event.target.value)}>
        <option value="">Choose role</option>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>,
}));
vi.mock("./useCommandExecution", async () => {
    const { useState } = await import("react");
    return {
        RenderResponse: () => null,
        useCommandExecution: ({ onComplete }: { onComplete: (result: CommandActionResult) => void }) => {
            const [latestResult, setLatestResult] = useState<CommandActionResult>();
            const [isPending, setPending] = useState(false);
            return {
                latestResult, isPending, messages: latestResult?.messages ?? [], runId: 1,
                clear: () => setLatestResult(undefined),
                runRequest: (request: { values: { value: string } }) => {
                    mock.run(request);
                    setPending(true);
                    const raw = { content: request.values.value === "true" ? "Mira: Added role to member\nKai already has the role: Visitor" : "Mira: does not have the role: Visitor\nKai: Removed role from member" };
                    const result: CommandActionResult = { raw, messages: [raw], status: "output" };
                    void Promise.resolve().then(() => {
                        setPending(false);
                        setLatestResult(result);
                        onComplete(result);
                    });
                },
            };
        },
    };
});

const guild = "900000000000000101";
const role = "900000000000000401";
const mira = "900000000000000201";
const kai = "900000000000000202";
const replacement = "900000000000000203";
const staleCedar = "900000000000000204";
const checked = [
    { id: 92001, name: "Alder Reach" },
    { id: 92002, name: "Birch Vale" },
    { id: 92003, name: "Cedar" },
];
let linkedMira: string;
let linkedCedar: string | null;
let miraHasRole: boolean;

function row(name: string) {
    const tr = screen.getByText(name, { exact: true }).closest("tr");
    if (!tr) throw new Error("No member access row");
    return within(tr);
}
function reviewButton() {
    return screen.getByRole("button", { name: "Review" }) as HTMLButtonElement;
}
function start() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return render(<QueryClientProvider client={client}>
        <SelectedMemberAccessPanel checked={checked} guild={guild} guildName="Copper Guild"/>
    </QueryClientProvider>);
}
async function prepareReview() {
    const mounted = start();
    await screen.findByText("Not registered");
    await screen.findByText("Mira");
    fireEvent.change(await screen.findByRole("combobox", { name: "Choose role" }), { target: { value: role } });
    await within(screen.getByText("Alder Reach").closest("tr")!).findByText("Absent");
    expect(row("Birch Vale").getByText("Present")).toBeTruthy();
    expect(reviewButton().disabled).toBe(true);
    expect((screen.getByRole("checkbox", { name: "Include Cedar" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Include Cedar" }));
    expect((screen.getByRole("checkbox", { name: "Include Cedar" }) as HTMLInputElement).checked).toBe(false);
    expect(row("Cedar").getByText("Not registered")).toBeTruthy();
    await waitFor(() => expect(reviewButton().disabled).toBe(false));
    fireEvent.click(reviewButton());
    expect(screen.getByRole("button", { name: "Confirm add" })).toBeTruthy();
    return mounted;
}

describe("selected member access", () => {
    beforeEach(() => {
        mock.allowed = true;
        mock.generation = 1;
        linkedMira = mira;
        linkedCedar = null;
        miraHasRole = false;
        mock.run.mockReset();
        mock.submit.mockReset();
        mock.submit.mockImplementation(async (endpoint: { name: string }, args: {
            type?: string; selection_str?: string; columns?: string[];
        }) => {
            if (endpoint.name === "list_role_aliases") return { data: { discord_role_names: { [role]: "Visitor" } } };
            if (endpoint.name === "input_options") return { data: { key_string: [linkedMira, kai] } };
            if (endpoint.name !== "table" || !args.columns) throw new Error("Unexpected endpoint");
            if (args.type === "DBNation") {
                const users = [linkedMira, kai, linkedCedar];
                return { data: { cells: [args.columns, ...checked.map((nation, i) =>
                    [nation.id, nation.name, users[i] ? "<@" + users[i] + ">" : null]).reverse()] } };
            }
            if (args.type === "UserWrapper") {
                const ids = [...(args.selection_str ?? "").matchAll(/<@(\d+)>/g)].map(match => match[1]);
                const data = ids.map(id => {
                    const index = id === kai ? 1 : 0;
                    if (id !== kai && id !== linkedMira) throw new Error("Unexpected member selector");
                    const nation = checked[index];
                    const name = index ? "Kai" : id === mira ? "Mira" : "Mira other account";
                    const current = index === 1 || miraHasRole;
                    return [id, name, name, current ? ["Visitor"] : [], nation.id, nation.name,
                        ...(args.columns!.length === 7 ? [current] : [])];
                });
                return { data: { cells: [args.columns, ...data.reverse()] } };
            }
            throw new Error("Unexpected projection");
        });
    });

    it("requires explicit exclusion, dispatches exactly one reviewed role operation, and reads back mixed outcomes", async () => {
        await prepareReview();
        fireEvent.click(screen.getByRole("button", { name: "Confirm add" }));
        await waitFor(() => expect(mock.run).toHaveBeenCalledTimes(1));
        expect(mock.run).toHaveBeenCalledWith({ command: "role mask", values: {
            members: "<@" + mira + ">|<@" + kai + ">", role, value: "true", toggleMaskFromOthers: "false",
        } });
        await row("Alder Reach").findByText("Pending");
        expect(row("Alder Reach").getByText("Pending")).toBeTruthy();
        expect(row("Birch Vale").getByText("Already present")).toBeTruthy();
        expect(row("Cedar").getByText("Excluded")).toBeTruthy();
        fireEvent.change(screen.getByLabelText("Member status"), { target: { value: "Pending" } });
        expect(row("Alder Reach").getByText("Pending")).toBeTruthy();
        expect(screen.queryByText("Cedar")).toBeNull();
        fireEvent.change(screen.getByLabelText("Member status"), { target: { value: "Excluded" } });
        expect(row("Cedar").getByText("Not registered")).toBeTruthy();
        expect(screen.queryByText("Alder Reach")).toBeNull();
        fireEvent.change(screen.getByLabelText("Member status"), { target: { value: "all" } });
        fireEvent.change(screen.getByRole("searchbox", { name: "Search selected members" }), { target: { value: kai } });
        expect(row("Birch Vale").getByText("Already present")).toBeTruthy();
        expect(screen.queryByText("Alder Reach")).toBeNull();
        fireEvent.change(screen.getByRole("searchbox", { name: "Search selected members" }), { target: { value: "" } });
        expect(screen.getByText("Command receipt")).toBeTruthy();
        expect(mock.submit.mock.calls[mock.submit.mock.calls.length - 1]?.[1]).toMatchObject({
            type: "UserWrapper", selection_str: "<@" + mira + ">,<@" + kai + ">",
        });
        miraHasRole = true;
        fireEvent.click(screen.getByRole("button", { name: "Check roles again" }));
        await row("Alder Reach").findByText("Added");
        expect(row("Alder Reach").getByText("Added")).toBeTruthy();
        expect(row("Birch Vale").getByText("Already present")).toBeTruthy();
        expect(mock.run).toHaveBeenCalledTimes(1);
    });

    it("reviews removal as the opposite exact operation, including a member already absent", async () => {
        start();
        await screen.findByText("Not registered");
        fireEvent.change(await screen.findByRole("combobox", { name: "Choose role" }), { target: { value: role } });
        await row("Alder Reach").findByText("Absent");
        fireEvent.click(screen.getByRole("checkbox", { name: "Include Cedar" }));
        fireEvent.change(screen.getByRole("combobox", { name: "Role operation" }), { target: { value: "remove" } });
        fireEvent.click(reviewButton());
        fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
        await waitFor(() => expect(mock.run).toHaveBeenCalledTimes(1));
        expect(mock.run).toHaveBeenCalledWith({ command: "role mask", values: {
            members: "<@" + mira + ">|<@" + kai + ">", role, value: "false", toggleMaskFromOthers: "false",
        } });
        await row("Birch Vale").findByText("Pending");
        expect(row("Alder Reach").getByText("Already absent")).toBeTruthy();
    });

    it("rejects changed registration during confirmation rather than operating on a new Discord user", async () => {
        await prepareReview();
        linkedMira = replacement;
        fireEvent.click(screen.getByRole("button", { name: "Confirm add" }));
        await screen.findByText("Membership or roles changed. Review again.");
        expect(mock.run).not.toHaveBeenCalled();
        await screen.findByText("Mira other account");
        expect(screen.queryByRole("button", { name: "Confirm add" })).toBeNull();
    });

    it("does not dispatch when the reviewed editor is invalidated during preflight", async () => {
        const mounted = await prepareReview();
        const original = mock.submit.getMockImplementation()!;
        let release: (() => void) | undefined;
        mock.submit.mockImplementation(async (...args) => {
            if (args[1]?.type === "DBNation") await new Promise<void>(resolve => { release = resolve; });
            return original(...args);
        });
        fireEvent.click(screen.getByRole("button", { name: "Confirm add" }));
        await waitFor(() => expect(release).toBeDefined());
        mounted.unmount();
        await act(async () => { release!(); });
        expect(mock.run).not.toHaveBeenCalled();
    });

    it("keeps an obsolete registered Discord ID explicit when the exact group lookup rejects it", async () => {
        linkedCedar = staleCedar;
        start();
        await screen.findByText("Not in this server");
        expect(row("Cedar").getByText("Not in this server")).toBeTruthy();
        expect((screen.getByRole("checkbox", { name: "Include Cedar" }) as HTMLInputElement).checked).toBe(true);
        const options = mock.submit.mock.calls.filter(([endpoint]) => endpoint.name === "input_options");
        expect(options).toHaveLength(1);
        expect(options[0][1]).toEqual({ type: "Member" });
        const projections = mock.submit.mock.calls.filter(([endpoint, args]) => endpoint.name === "table" && args.type === "UserWrapper");
        expect(projections.map(([, args]) => args.selection_str)).toEqual([
            "<@" + mira + ">,<@" + kai + ">,<@" + staleCedar + ">",
            "<@" + mira + ">,<@" + kai + ">",
        ]);
        fireEvent.change(await screen.findByRole("combobox", { name: "Choose role" }), { target: { value: role } });
        await within(screen.getByText("Alder Reach").closest("tr")!).findByText("Absent");
        expect(reviewButton().disabled).toBe(true);
        expect(mock.run).not.toHaveBeenCalled();
    });

    it("does not query or dispatch group roles when permission is denied", () => {
        mock.allowed = false;
        start();
        expect(screen.getByText("Requires role management permission.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
        expect(mock.submit).not.toHaveBeenCalled();
        expect(mock.run).not.toHaveBeenCalled();
    });
});
