import { describe, expect, it, vi, beforeEach } from "vitest";

const fetchBulkMock = vi.fn();

vi.mock("@/lib/BulkQuery", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/BulkQuery")>();
    return {
        ...actual,
        fetchBulk: (args: unknown) => fetchBulkMock(args),
    };
});

class WorkerStub {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    messages: unknown[] = [];
    static terminateCount = 0;

    terminate() { WorkerStub.terminateCount++; }

    constructor(_url: URL, _options?: WorkerOptions) {}

    postMessage(message: unknown) {
        this.messages.push(message);
        const typedMessage = message as { id: string; type: string; datasetId: string; payload?: { text?: string[] } };
        queueMicrotask(() => {
            this.onmessage?.({
                data: {
                    id: typedMessage.id,
                    type: typedMessage.type,
                    datasetId: typedMessage.datasetId,
                    optionCount: typedMessage.payload?.text?.length ?? 2,
                },
            } as MessageEvent);
        });
    }
}

describe("queryOptionWorkerClient", () => {
    beforeEach(() => {
        fetchBulkMock.mockReset();
        WorkerStub.terminateCount = 0;
        vi.resetModules();
        vi.stubGlobal("Worker", WorkerStub as unknown as typeof Worker);
    });

    it("hydrates worker datasets through fetchBulk so option fetches stay batched", async () => {
        fetchBulkMock.mockResolvedValue({
            data: {
                text: ["Borg", "Rose"],
                key_string: ["7", "9"],
            },
            error: null,
        });

        const { ensureQueryOptionDataset } = await import("./queryOptionWorkerClient");
        const optionCount = await ensureQueryOptionDataset("query:DBNation", "DBNation");

        expect(optionCount).toBe(2);
        expect(fetchBulkMock).toHaveBeenCalledWith(expect.objectContaining({
            endpoint: "input_options",
            query: { type: "DBNation" },
            batch_wait_ms: 200,
        }));
    });

    it("hydrates worker datasets directly from an existing payload without refetching", async () => {
        fetchBulkMock.mockResolvedValue({
            data: {
                text: ["unused"],
                key_string: ["unused"],
            },
            error: null,
        });

        const { ensureQueryOptionDatasetFromPayload } = await import("./queryOptionWorkerClient");
        const optionCount = await ensureQueryOptionDatasetFromPayload("query:DBAlliance", "DBAlliance", {
            text: ["Cataclysm", "Aurora"],
            key_string: ["AA:7", "AA:9"],
        });

        expect(optionCount).toBe(2);
        expect(fetchBulkMock).not.toHaveBeenCalled();
    });

    it("discards previous-server options and ignores an old fetch finishing after a switch", async () => {
        const { ensureQueryOptionDataset, ensureQueryOptionDatasetFromPayload } = await import("./queryOptionWorkerClient");
        const { beginScopeTransition, finishScopeTransition } = await import("@/lib/sessionScope");
        const oldPayload = { text: ["Old server", "Private member"], key_string: ["1", "2"] };
        expect(await ensureQueryOptionDatasetFromPayload("query:DBAlliance", "DBAlliance", oldPayload)).toBe(2);
        let resolveOldFetch!: (result: unknown) => void;
        fetchBulkMock.mockReturnValueOnce(new Promise((resolve) => { resolveOldFetch = resolve; }));
        const old = ensureQueryOptionDataset("query:DBNation", "DBNation");
        const rejected = expect(old).rejects.toThrow("changed");
        const generation = beginScopeTransition();
        finishScopeTransition(generation);
        expect(WorkerStub.terminateCount).toBe(1);
        expect(await ensureQueryOptionDatasetFromPayload("query:DBAlliance", "DBAlliance", {
            text: ["New server"], key_string: ["3"],
        })).toBe(1);
        resolveOldFetch({ data: oldPayload, error: null });
        await rejected;
        fetchBulkMock.mockResolvedValueOnce({ data: { text: ["Current nation"], key_string: ["4"] }, error: null });
        expect(await ensureQueryOptionDataset("query:DBNation", "DBNation")).toBe(1);
    });
});