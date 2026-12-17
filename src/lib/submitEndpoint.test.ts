import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiEndpoint, BulkQueryClient, bulkQueryClient } from "./BulkQuery";
import { submitEndpoint } from "./queries";
import { beginScopeTransition, finishScopeTransition, getScopeGeneration } from "./sessionScope";

const endpoint = new ApiEndpoint<{ status_success: boolean }>(
    "withdraw", "withdraw", {}, (data) => data as { status_success: boolean }, 2592000, "None", "Transfer", "", true,
);

afterEach(() => vi.restoreAllMocks());

describe("intentional endpoint submission", () => {
    it("sends every deliberate invocation directly, including identical requests", async () => {
        const fetchFn = vi.fn<typeof fetch>(async () => new Response("ok"));
        const client = new BulkQueryClient({
            apiUrl: "http://localhost/api",
            fetchFn,
            unpackFn: () => ({ status_success: true }),
        });
        const args = { receiver: "287", amount: '{"MONEY":250}', note: "DEPOSIT" };
        const direct = vi.spyOn(bulkQueryClient, "fetchSingle").mockImplementation((name, query, cache) => client.fetchSingle(name, query, cache));
        await submitEndpoint(endpoint, args, getScopeGeneration());
        await submitEndpoint(endpoint, args, getScopeGeneration());
        expect(direct).toHaveBeenCalledWith("withdraw", args, undefined);
        expect(fetchFn).toHaveBeenCalledTimes(2);
        for (const [url, init] of fetchFn.mock.calls) {
            expect(url).toBe("http://localhost/api/withdraw");
            expect(init?.method).toBe("POST");
            expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual(args);
        }
    });

    it("rejects a stale reviewed scope before dispatch and never reports a late success in a different scope", async () => {
        let complete!: (result: Response) => void;
        const fetchFn = vi.fn<typeof fetch>(() => new Promise((resolve) => { complete = resolve; }));
        const client = new BulkQueryClient({
            apiUrl: "http://localhost/api",
            fetchFn,
            unpackFn: () => ({ status_success: true }),
        });
        vi.spyOn(bulkQueryClient, "fetchSingle").mockImplementation((name, query, cache) => client.fetchSingle(name, query, cache));
        const generation = getScopeGeneration();
        const inFlight = submitEndpoint(endpoint, {}, generation);
        const switched = beginScopeTransition();
        finishScopeTransition(switched);
        await expect(submitEndpoint(endpoint, {}, generation)).rejects.toThrow(/account or server changed/i);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        complete(new Response("ok"));
        await expect(inFlight).rejects.toThrow(/account or server changed/i);
    });

    it("rejects explicit generic backend failures but preserves a transfer's failed domain status", async () => {
        const submit = vi.spyOn(bulkQueryClient, "fetchSingle");
        submit.mockResolvedValueOnce({ success: false, message: "Permission denied" })
            .mockResolvedValueOnce({ status_success: false, status_msg: "Insufficient funds" });
        await expect(submitEndpoint(endpoint, {}, getScopeGeneration())).rejects.toThrow("Permission denied");
        await expect(submitEndpoint(endpoint, {}, getScopeGeneration())).resolves.toMatchObject({
            data: { status_success: false, status_msg: "Insufficient funds" },
        });
        expect(submit).toHaveBeenCalledTimes(2);
    });
});
