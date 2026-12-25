import { extractBackendError, fetchBulk } from "@/lib/BulkQuery";
import type { WebError, WebOptions } from "@/lib/apitypes";
import { INPUT_OPTIONS } from "@/lib/endpoints";
import { assertScopeGeneration, getScopeGeneration, isScopeTransitioning, subscribeScopeChange } from "@/lib/sessionScope";

import type { SelectOption, SelectResolution } from "./selectValueUtils";

type EnsureDatasetRequest = {
    id: string;
    type: "ensure-dataset";
    datasetId: string;
    queryType: string;
    payload: WebOptions | WebError | unknown;
};

type SearchDatasetRequest = {
    id: string;
    type: "search-dataset";
    datasetId: string;
    token: string;
    limit?: number;
};

type ResolveDatasetRequest = {
    id: string;
    type: "resolve-dataset";
    datasetId: string;
    input: string;
    multi: boolean;
    base: SelectOption[];
    allowCustomOption: boolean;
};

type WorkerRequest = EnsureDatasetRequest | SearchDatasetRequest | ResolveDatasetRequest;

type EnsureDatasetResponse = {
    id: string;
    type: "ensure-dataset";
    datasetId: string;
    optionCount: number;
};

type SearchDatasetResponse = {
    id: string;
    type: "search-dataset";
    datasetId: string;
    options: SelectOption[];
    hasAnyMatch: boolean;
    hasExactMatch: boolean;
};

type WorkerErrorResponse = {
    id: string;
    error: string;
};

type ResolveDatasetResponse = { id: string; type: "resolve-dataset"; resolution: SelectResolution };
type WorkerResponse = EnsureDatasetResponse | SearchDatasetResponse | ResolveDatasetResponse | WorkerErrorResponse;

type PendingRequest = {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
};

type SearchResult = {
    options: SelectOption[];
    hasAnyMatch: boolean;
    hasExactMatch: boolean;
};

let nextRequestId = 0;
let queryOptionsWorker: Worker | null = null;
const pendingRequests = new Map<string, PendingRequest>();
const ensuredDatasets = new Map<string, Promise<number>>();
let datasetGeneration = getScopeGeneration();

function resetQueryOptionWorker(): void {
    queryOptionsWorker?.terminate();
    queryOptionsWorker = null;
    pendingRequests.forEach((pending) => pending.reject(new Error("The server or account changed.")));
    pendingRequests.clear();
    ensuredDatasets.clear();
}

subscribeScopeChange(() => {
    if (isScopeTransitioning() || datasetGeneration !== getScopeGeneration()) {
        resetQueryOptionWorker();
        datasetGeneration = getScopeGeneration();
    }
});

function getWorker(): Worker {
    if (queryOptionsWorker) {
        return queryOptionsWorker;
    }

    const worker = new Worker(new URL("../../workers/queryOptions.worker.ts", import.meta.url), { type: "module" });
    queryOptionsWorker = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (queryOptionsWorker !== worker) return;
        const response = event.data;
        const pending = pendingRequests.get(response.id);
        if (!pending) {
            return;
        }

        pendingRequests.delete(response.id);
        if ("error" in response) {
            pending.reject(new Error(response.error));
            return;
        }

        pending.resolve(response);
    };
    worker.onerror = (event) => {
        if (queryOptionsWorker !== worker) return;
        const error = new Error(event.message || "Query option worker error");
        pendingRequests.forEach((pending) => pending.reject(error));
        pendingRequests.clear();
        ensuredDatasets.clear();
        worker.terminate();
        queryOptionsWorker = null;
    };

    return worker;
}

async function postWorkerRequest<TResponse extends WorkerResponse>(message: WorkerRequest, generation: number): Promise<TResponse> {
    assertScopeGeneration(generation);
    const worker = getWorker();
    const response = await new Promise<TResponse>((resolve, reject) => {
        pendingRequests.set(message.id, {
            resolve: (value) => resolve(value as TResponse),
            reject,
        });
        worker.postMessage(message);
    });
    assertScopeGeneration(generation);
    return response;
}

function createRequestId(prefix: string): string {
    nextRequestId += 1;
    return `${prefix}:${nextRequestId}`;
}

function postEnsureDataset(datasetId: string, queryType: string, payload: WebOptions | WebError | unknown, generation: number): Promise<number> {
    const backendError = extractBackendError(payload);
    if (backendError) {
        return Promise.reject(new Error(backendError));
    }
    if (payload == null) {
        return Promise.reject(new Error(`No ${queryType} options were returned by the backend.`));
    }

    return postWorkerRequest<EnsureDatasetResponse>({
        id: createRequestId("ensure"),
        type: "ensure-dataset",
        datasetId,
        queryType,
        payload,
    }, generation).then((response) => {
        assertScopeGeneration(generation);
        return response.optionCount;
    });
}

export async function ensureQueryOptionDatasetFromPayload(datasetId: string, queryType: string, payload: WebOptions | WebError | unknown): Promise<number> {
    const generation = getScopeGeneration();
    assertScopeGeneration(generation);
    const cached = ensuredDatasets.get(datasetId);
    if (cached) {
        return cached;
    }

    const promise = postEnsureDataset(datasetId, queryType, payload, generation);
    ensuredDatasets.set(datasetId, promise);
    return promise;
}

export async function ensureQueryOptionDataset(datasetId: string, queryType: string): Promise<number> {
    const generation = getScopeGeneration();
    assertScopeGeneration(generation);
    const cached = ensuredDatasets.get(datasetId);
    if (cached) {
        return cached;
    }

    const promise = fetchBulk<WebOptions | WebError>({
        endpoint: INPUT_OPTIONS.endpoint.name,
        query: { type: queryType },
        cache: undefined,
        batch_wait_ms: 200,
        generation,
    })
        .then((result) => {
            assertScopeGeneration(generation);
            if (result.error) {
                throw new Error(result.error);
            }

            return postEnsureDataset(datasetId, queryType, result.data, generation);
        });

    ensuredDatasets.set(datasetId, promise);
    return promise;
}

export async function searchQueryOptionDataset(datasetId: string, token: string, limit?: number): Promise<SearchResult> {
    const generation = getScopeGeneration();
    assertScopeGeneration(generation);
    const response = await postWorkerRequest<SearchDatasetResponse>({
        id: createRequestId("search"),
        type: "search-dataset",
        datasetId,
        token,
        limit,
    }, generation);
    assertScopeGeneration(generation);

    return {
        options: response.options,
        hasAnyMatch: response.hasAnyMatch,
        hasExactMatch: response.hasExactMatch,
    };
}
export async function resolveQueryOptionSelection(datasetId: string, input: string, multi: boolean, base: SelectOption[], allowCustomOption: boolean): Promise<SelectResolution> {
    const response = await postWorkerRequest<ResolveDatasetResponse>({
        id: createRequestId("resolve"),
        type: "resolve-dataset", datasetId, input, multi, base, allowCustomOption,
    }, getScopeGeneration());
    return response.resolution;
}
