/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-object-as-prop */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiEndpoint, QueryResult, type CommonEndpoint } from "@/lib/BulkQuery";
import { getScopeGeneration, beginScopeTransition, finishScopeTransition } from "@/lib/sessionScope";
import { submitEndpoint } from "@/lib/queries";
import { ApiFormInputs } from "./apiform";

const readQuery = vi.hoisted(() => vi.fn());
vi.mock("@/lib/queries", () => ({
    submitEndpoint: vi.fn(),
    singleQueryOptions: (endpoint: { name: string }, args: Record<string, string>) => ({
        queryKey: [endpoint.name, args], queryFn: readQuery, staleTime: 60000,
    }),
}));
vi.mock("../layout/DialogContext", () => ({ useDialog: () => ({ showDialog: vi.fn() }) }));
vi.mock("../cmd/ArgInput", () => ({ default: () => null }));
vi.mock("../cmd/CommandComponent", () => ({ ArgDescComponent: () => null }));

type Args = { receiver?: string; amount?: string; note?: string };
type Result = { status_success: boolean };
const ENDPOINT: CommonEndpoint<Result, Args, Args> = {
    endpoint: new ApiEndpoint<Result>("withdraw", "withdraw", {
        receiver: { name: "receiver", type: "String" },
        amount: { name: "amount", type: "String" },
        note: { name: "note", type: "String", optional: true },
    }, (data) => data as Result, 2592000, "None", "Transfer", "", true),
};
const submit = vi.mocked(submitEndpoint);
const response = () => new QueryResult<Result>({ endpoint: "withdraw", query: {}, update_ms: Date.now(), data: { status_success: true } });

afterEach(() => {
    cleanup();
    submit.mockReset();
    readQuery.mockReset();
});

describe("ApiFormInputs explicit submissions", () => {
    it("uses the current bound inputs and allows another deliberate identical action, not a duplicate pending click", async () => {
        let complete!: (result: QueryResult<Result>) => void;
        submit.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
        submit.mockResolvedValueOnce(response());
        const client = new QueryClient({ defaultOptions: { mutations: { retry: 3 } } });
        const success = vi.fn();
        const view = (amount: string) => <QueryClientProvider client={client}>
            <ApiFormInputs endpoint={ENDPOINT} submissionMode="write" default_values={{ amount, receiver: "287", note: "DEPOSIT" }}
                handle_response={success} label="Withdraw" />
        </QueryClientProvider>;
        const subject = render(view("10"));
        subject.rerender(view("25"));
        const button = screen.getByRole("button", { name: "Withdraw" });
        act(() => {
            fireEvent.click(button);
            fireEvent.click(button);
        });
        await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
        expect(submit).toHaveBeenCalledWith(ENDPOINT.endpoint, { amount: "25", receiver: "287", note: "DEPOSIT" }, getScopeGeneration());
        act(() => complete(response()));
        await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
        fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
        await waitFor(() => expect(success).toHaveBeenCalledTimes(2));
        expect(submit).toHaveBeenCalledTimes(2);
        expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
    });

    it("never retries a failed request or submits from a stale mounted scope", async () => {
        submit.mockRejectedValue(new Error("No reply"));
        const failure = vi.fn();
        const client = new QueryClient({ defaultOptions: { mutations: { retry: 3 } } });
        render(<QueryClientProvider client={client}>
            <ApiFormInputs endpoint={ENDPOINT} submissionMode="write" default_values={{ amount: "25", receiver: "287" }}
                handle_error={failure} label="Withdraw" />
        </QueryClientProvider>);
        fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
        await waitFor(() => expect(failure).toHaveBeenCalledTimes(1));
        expect(submit).toHaveBeenCalledTimes(1);
        let switched = 0;
        act(() => { switched = beginScopeTransition(); });
        try {
            fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
            expect(failure).toHaveBeenCalledTimes(2);
            expect(submit).toHaveBeenCalledTimes(1);
        } finally {
            act(() => finishScopeTransition(switched));
        }
    });
    it("retains the cached read form path unless the caller explicitly selects write semantics", async () => {
        readQuery.mockResolvedValue(response());
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const success = vi.fn();
        render(<QueryClientProvider client={client}>
            <ApiFormInputs endpoint={ENDPOINT} default_values={{ amount: "25", receiver: "287" }}
                handle_response={success} label="Calculate" />
        </QueryClientProvider>);
        fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
        await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
        fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
        await waitFor(() => expect(success).toHaveBeenCalledTimes(2));
        expect(readQuery).toHaveBeenCalledTimes(1);
        expect(submit).not.toHaveBeenCalled();
    });

});
