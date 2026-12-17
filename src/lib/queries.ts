import { UseQueryOptions, UseSuspenseQueryOptions } from "@tanstack/react-query";
import { ApiEndpoint, BulkQueryClient, extractBackendError, fetchBulk, fetchSingle, QueryParams, QueryResult } from "./BulkQuery";
import { assertScopeGeneration, getScopeGeneration, isIndependentEndpoint, isScopeTransitioning } from "./sessionScope";

export function suspenseQueryOptions<T>(
    endpoint: ApiEndpoint<T>,
    query: { readonly [key: string]: string | string[] },
    is_post?: boolean,
    cache_duration?: number,
    batch_wait_ms?: number
): UseSuspenseQueryOptions<QueryResult<T>, Error, QueryResult<T>, readonly unknown[]> {
    return bulkQueryOptions(endpoint, query, is_post, cache_duration, batch_wait_ms) as UseSuspenseQueryOptions<QueryResult<T>, Error, QueryResult<T>, readonly unknown[]>;
}

// Explicit public tables must not acquire the signed-in user's private placeholder permissions.
// Separate batching and query keys keep anonymous and authenticated results apart.
const publicTableClient = new BulkQueryClient({ apiUrl: `${process.env.API_URL}`, credentials: "omit" });

export function publicTableQueryOptions<T>(
    endpoint: ApiEndpoint<T>,
    query: { readonly [key: string]: string | string[] },
): UseQueryOptions<QueryResult<T>, Error, QueryResult<T>, readonly unknown[]> {
    return createBulkQueryOptions(endpoint, query, false, undefined, undefined, true);
}

export function bulkQueryOptions<T>(
    endpoint: ApiEndpoint<T>,
    query: { readonly [key: string]: string | string[] },
    is_post?: boolean,
    cache_duration?: number,
    batch_wait_ms?: number,
): UseQueryOptions<QueryResult<T>, Error, QueryResult<T>, readonly unknown[]> {
    return createBulkQueryOptions(endpoint, query, is_post, cache_duration, batch_wait_ms);
}

function createBulkQueryOptions<T>(
    endpoint: ApiEndpoint<T>,
    query: { readonly [key: string]: string | string[] },
    is_post?: boolean,
    cache_duration?: number,
    batch_wait_ms?: number,
    publicTable = false,
): UseQueryOptions<QueryResult<T>, Error, QueryResult<T>, readonly unknown[]> {
    if (publicTable && endpoint.name.toLowerCase() !== "table") throw new Error("Anonymous table access is only for TABLE.");
    const isPostFinal = is_post ?? endpoint.isPost;
    const independent = isIndependentEndpoint(endpoint.name);
    const generation = independent ? undefined : getScopeGeneration();
    const persist = independent && endpoint.cache_type !== "None";
    return {
        queryKey: publicTable ? [endpoint.name, query, "public"] : [endpoint.name, query],
        queryFn: async (meta) => {
            if (generation !== undefined) assertScopeGeneration(generation);
            const keys = meta.queryKey as [string, { [key: string]: string }];
            const request = publicTable ? publicTableClient.fetchBulk.bind(publicTableClient) : fetchBulk;
            const result = await request<T>({
                endpoint: keys[0],
                query: keys[1],
                cache: undefined,
                batch_wait_ms: batch_wait_ms ?? 200,
                generation,
            });
            if (generation !== undefined) assertScopeGeneration(generation);
            const backendError = extractBackendError(result?.data);
            if (result.error || backendError != null) {
                console.log("Error in query", result.error);
                throw new BackendError(result?.error ?? backendError ?? "Unknown error");
            }
            return result;
        },
        refetchOnReconnect: !isPostFinal,
        refetchOnWindowFocus: !isPostFinal,
        refetchOnMount: !isPostFinal,
        staleTime: cache_duration ?? endpoint.cache_duration ?? 5000,
        meta: {
            persist,
            endpointName: endpoint.name,
            endpointCacheType: endpoint.cache_type,
        },
        retry: (failureCount, err) =>
            (independent || (!isScopeTransitioning() && generation === getScopeGeneration())) &&
            ((!isPostFinal && !(err instanceof BackendError) && failureCount < 3) || failureCount < 1),
    };
}

export function singleQueryOptions<T>(
    endpoint: ApiEndpoint<T>,
    query: { readonly [key: string]: string | string[] },
    cache_duration?: number,
    batch_wait_ms?: number
): UseQueryOptions<QueryResult<T>, Error, QueryResult<T>, readonly unknown[]> {
    const independent = isIndependentEndpoint(endpoint.name);
    const generation = independent ? undefined : getScopeGeneration();
    const persist = independent && endpoint.cache_type !== "None";
    return {
        queryKey: [endpoint.name, query],
        queryFn: async (meta) => {
            if (generation !== undefined) assertScopeGeneration(generation);
            const keys = meta.queryKey as [string, { [key: string]: string }];

            await new Promise((resolve) => setTimeout(resolve, 2000));
            if (generation !== undefined) assertScopeGeneration(generation);

            const result = await fetchBulk<T>({
                endpoint: keys[0],
                query: keys[1],
                cache: undefined,
                batch_wait_ms: batch_wait_ms ?? 200,
                generation,
            });
            if (generation !== undefined) assertScopeGeneration(generation);
            if (result.error) {
                console.log("Error in query 2", result.error);
                throw new BackendError(result.error);
            }
            return result;
        },
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
        staleTime: cache_duration ?? endpoint.cache_duration ?? 5000,
        meta: {
            persist,
            endpointName: endpoint.name,
            endpointCacheType: endpoint.cache_type,
        },
        retry: (failureCount, err) => false,
    };
}

/**
 * Explicitly submit an operation once, using the scope in which it was reviewed.
 * POST describes transport, not semantics: callers choose this boundary rather than
 * deriving write behavior from endpoint.isPost. Domain results (such as transfer
 * status_success) are returned unchanged for the caller to interpret.
 */
export async function submitEndpoint<T>(
    endpoint: ApiEndpoint<T>,
    query: QueryParams,
    generation: number,
): Promise<QueryResult<T>> {
    const snapshot = Object.fromEntries(Object.entries(query).map(([name, value]) => [name, Array.isArray(value) ? [...value] : value]));
    assertScopeGeneration(generation);
    const data = await fetchSingle<T>(endpoint.url, snapshot, undefined);
    assertScopeGeneration(generation);
    const error = extractBackendError(data);
    if (error != null) throw new BackendError(error);
    if (data == null) throw new Error("No result returned; check the operation outcome before retrying.");
    return new QueryResult({ endpoint: endpoint.name, query: snapshot, update_ms: Date.now(), data });
}

export class BackendError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "BackendError";
    }
}