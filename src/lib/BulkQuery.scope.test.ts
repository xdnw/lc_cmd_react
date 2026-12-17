import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { ApiEndpoint, BulkQueryClient } from "./BulkQuery";
import { bulkQueryOptions, singleQueryOptions } from "./queries";
import { beginScopeTransition, finishScopeTransition } from "./sessionScope";

function response(data: unknown) {
    return new Response(JSON.stringify(data), { status: 200 });
}

function makeClient(fetchFn: typeof fetch) {
    return new BulkQueryClient({
        apiUrl: "http://isolated.invalid/api",
        fetchFn,
        defaultBatchWaitMs: 20,
        unpackFn: (data) => JSON.parse(new TextDecoder().decode(data)),
    });
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
}

describe("scope-owned API work", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("drops a queued old private batch while preserving an independent read", async () => {
        const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(response({ results: [{ rules: "static" }] }));
        const client = makeClient(fetchFn);
        const old = client.fetchBulk({ endpoint: "balance", query: {} });
        const oldRejected = expect(old).rejects.toThrow("changed");
        const independent = client.fetchBulk({ endpoint: "blitzrules", query: {} });

        const generation = beginScopeTransition();
        client.discardScopedRequests();
        await oldRejected;
        await expect(client.fetchBulk({ endpoint: "balance", query: {} })).rejects.toThrow("changed");

        await vi.advanceTimersByTimeAsync(20);
        expect((await independent).data).toEqual({ rules: "static" });
        const body = String(fetchFn.mock.calls[0]?.[1]?.body);
        expect(new URLSearchParams(body).get("queries")).toBe(JSON.stringify([["blitzrules", {}]]));
        finishScopeTransition(generation);
    });

    it("does not dedupe a new server's query against a late previous-server result", async () => {
        const first = deferred<Response>();
        const fetchFn = vi.fn<typeof fetch>()
            .mockReturnValueOnce(first.promise)
            .mockResolvedValueOnce(response({ results: [{ money: 20 }] }));
        const client = makeClient(fetchFn);
        const pending = client.fetchBulk({ endpoint: "balance", query: { nation: "me" } });
        const rejected = expect(pending).rejects.toThrow("changed");
        await vi.advanceTimersByTimeAsync(20);
        expect(fetchFn).toHaveBeenCalledTimes(1);

        const generation = beginScopeTransition();
        client.discardScopedRequests();
        await rejected;
        finishScopeTransition(generation);
        const fresh = client.fetchBulk({ endpoint: "balance", query: { nation: "me" } });
        await vi.advanceTimersByTimeAsync(20);
        expect((await fresh).data).toEqual({ money: 20 });
        first.resolve(response({ results: [{ money: 10 }] }));
        await vi.advanceTimersByTimeAsync(0);
        expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    it("does not merge different subjects with colliding argument hashes", async () => {
        const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(response({ results: [{ id: 1994385486 }, { id: 409915322 }] }));
        const client = makeClient(fetchFn);
        const first = client.fetchBulk({ endpoint: "balance", query: { nation: "1994385486" } });
        const second = client.fetchBulk({ endpoint: "balance", query: { nation: "409915322" } });
        await vi.advanceTimersByTimeAsync(20);
        expect((await first).data).toEqual({ id: 1994385486 });
        expect((await second).data).toEqual({ id: 409915322 });
    });

    it("does not return a direct private read completed after a transition", async () => {
        const pending = deferred<Response>();
        const client = makeClient(vi.fn<typeof fetch>().mockReturnValue(pending.promise));
        const result = client.fetchSingle("settings_validation_errors", {});
        const rejected = expect(result).rejects.toThrow("changed");
        const generation = beginScopeTransition();
        finishScopeTransition(generation);
        pending.resolve(response({ secret: "old server" }));
        await rejected;
    });

    it("only sends cookie-changing operations by the explicit unbatched session path", async () => {
        const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(response({ success: true }));
        const client = makeClient(fetchFn);
        await expect(client.fetchBulk({ endpoint: "set_guild", query: { guild: "2" } })).rejects.toThrow("session transition API");
        await expect(client.fetchSessionTransition("set_guild", { guild: "2" })).rejects.toThrow("No session transition");
        const generation = beginScopeTransition();
        await expect(client.fetchSessionTransition("balance", {})).rejects.toThrow("Not a session endpoint");
        await expect(client.fetchSessionTransition("set_guild", { guild: "2" })).resolves.toEqual({ success: true });
        expect(fetchFn).toHaveBeenCalledOnce();
        expect(fetchFn.mock.calls[0]?.[0]).toBe("http://isolated.invalid/api/set_guild");
        finishScopeTransition(generation);
    });

    it("blocks an old delayed imperative query before dispatch and opts private data out of persistence", async () => {
        const privateEndpoint = new ApiEndpoint("balance", "balance", {}, String, 1000, "LocalStorage", "string", "", false);
        const independentEndpoint = new ApiEndpoint("blitzrules", "blitzrules", {}, String, 1000, "SessionStorage", "string", "", false);
        expect(bulkQueryOptions(privateEndpoint, {}).meta?.persist).toBe(false);
        expect(singleQueryOptions(privateEndpoint, {}).meta?.persist).toBe(false);
        expect(bulkQueryOptions(independentEndpoint, {}).meta?.persist).toBe(true);

        const queryClient = new QueryClient();
        const query = queryClient.fetchQuery(singleQueryOptions(privateEndpoint, {}));
        const rejected = expect(query).rejects.toThrow("changed");
        const generation = beginScopeTransition();
        finishScopeTransition(generation);
        await vi.advanceTimersByTimeAsync(2000);
        await rejected;
        queryClient.clear();
    });
});
