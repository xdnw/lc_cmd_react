import { ReactNode, Suspense, useCallback, useEffect, useId, useMemo } from "react";
import { ApiEndpoint, CommonEndpoint, QueryResult } from "../../lib/BulkQuery";
import { ErrorBoundary } from "react-error-boundary";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import Loading from "../ui/loading";
import { Button } from "../ui/button";
import { suspenseQueryOptions, BackendError } from "@/lib/queries";


type EndpointWrapperChildArgs<T> = {
  data: NonNullable<QueryResult<T>["data"]>;
  reload: () => void;
  isRefetching: boolean;
} & Omit<QueryResult<T>, "data">;

type EndpointSuccessRegistryEntry = {
  mounts: number;
  lastToken: string | null;
};

// Keep the last delivered success token alive across StrictMode's mount-cleanup-mount cycle,
// then drop it once the instance is actually gone.
const endpointSuccessRegistry = new Map<string, EndpointSuccessRegistryEntry>();

function getEndpointSuccessRegistryEntry(effectId: string): EndpointSuccessRegistryEntry {
  const existingEntry = endpointSuccessRegistry.get(effectId);
  if (existingEntry) {
    return existingEntry;
  }

  const nextEntry: EndpointSuccessRegistryEntry = {
    mounts: 0,
    lastToken: null,
  };
  endpointSuccessRegistry.set(effectId, nextEntry);
  return nextEntry;
}

function EndpointWrapperSuccessBoundary<T>({
  childArgs,
  children,
  handle_success,
  successToken,
}: {
  childArgs: EndpointWrapperChildArgs<T>;
  children: (args: EndpointWrapperChildArgs<T>) => ReactNode;
  handle_success?: (args: EndpointWrapperChildArgs<T>) => void;
  successToken: string;
}) {
  const effectId = useId();

  useEffect(() => {
    const entry = getEndpointSuccessRegistryEntry(effectId);
    entry.mounts += 1;

    return () => {
      const cleanupEntry = getEndpointSuccessRegistryEntry(effectId);
      cleanupEntry.mounts -= 1;

      queueMicrotask(() => {
        const currentEntry = endpointSuccessRegistry.get(effectId);
        if (currentEntry && currentEntry.mounts <= 0) {
          endpointSuccessRegistry.delete(effectId);
        }
      });
    };
  }, [effectId]);

  useEffect(() => {
    if (!handle_success) {
      return;
    }

    const entry = getEndpointSuccessRegistryEntry(effectId);
    if (entry.lastToken === successToken) {
      return;
    }

    entry.lastToken = successToken;
    handle_success(childArgs);
  }, [childArgs, effectId, handle_success, successToken]);

  return <>{children(childArgs)}</>;
}


function stableSerialize(value: unknown): string {
  // must always return valid JSON
  if (value === undefined) return "null";
  if (value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;

  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();

  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(",")}}`;
}

export function useDeepMemo<T>(value: T): T {
  const key = stableSerialize(value);
  return useMemo(() => JSON.parse(key) as T, [key]);
}

export function renderEndpointFallback({
  error,
  resetErrorBoundary,
  endpoint,
  query,
}: {
  error: unknown;
  resetErrorBoundary: () => void;
  endpoint: string;
  query: { readonly [key: string]: string | string[] };
}) {
  return (
    <ErrorBoundaryFallback
      endpoint={endpoint}
      query={query}
      error={error}
      resetErrorBoundary={resetErrorBoundary}
    />
  );
}
export default function EndpointWrapper<T, A extends Record<string, string | string[] | undefined>, B extends Record<string, string | string[] | undefined>>({
  endpoint,
  args,
  handle_error,
  handle_success,
  batch_wait_ms,
  isPostOverride,
  children,
}: {
  readonly endpoint: CommonEndpoint<T, A, B>;
  readonly args: A;
  readonly handle_error?: (error: Error) => void;
  readonly handle_success?: (args: EndpointWrapperChildArgs<T>) => void;
  readonly batch_wait_ms?: number;
  readonly isPostOverride?: boolean;
  readonly children: (args: EndpointWrapperChildArgs<T>) => ReactNode;
}) {
  const stableQuery: { [k: string]: string | string[] } = useDeepMemo(
    args
      ? (Object.fromEntries(Object.entries(args).filter(([_, v]) => v !== undefined)) as {
        [k: string]: string | string[];
      })
      : {}
  );
  const resetKey = useMemo(
    () => `${endpoint.endpoint.name}|${stableSerialize(stableQuery)}`,
    [endpoint.endpoint.name, stableQuery],
  );

  const fallbackRender = useCallback(
    (fallbackProps: { error: unknown; resetErrorBoundary: () => void }) =>
      renderEndpointFallback({
        ...fallbackProps,
        endpoint: endpoint.endpoint.name,
        query: stableQuery,
      }),
    [endpoint.endpoint.name, stableQuery]
  );

  const renderChildren = useCallback(
    ({ result, reload, isRefetching, dataUpdatedAt }: { result: QueryResult<T>; reload: () => void; isRefetching: boolean; dataUpdatedAt: number }) => {
      const childArgs: EndpointWrapperChildArgs<T> = {
        ...(result as Omit<QueryResult<T>, "data">),
        data: result.data!,
        reload,
        isRefetching,
      };

      return (
        <EndpointWrapperSuccessBoundary
          childArgs={childArgs}
          handle_success={handle_success}
          successToken={`${resetKey}|${dataUpdatedAt}`}
        >
          {children}
        </EndpointWrapperSuccessBoundary>
      );
    },
    [children, handle_success, resetKey]
  );

  return (
    <ErrorBoundary fallbackRender={fallbackRender} onError={handle_error ?? console.error} resetKeys={[resetKey]}>
      <Suspense fallback={<Loading variant="ripple" />}>
        <BulkQueryWrapper
          endpoint={endpoint.endpoint}
          query={stableQuery}
          is_post={isPostOverride ?? endpoint.endpoint.isPost}
          cache_duration={endpoint.endpoint.cache_duration}
          batch_wait_ms={batch_wait_ms}
        >
          {renderChildren}
        </BulkQueryWrapper>
      </Suspense>
    </ErrorBoundary>
  );
}


export function ErrorBoundaryFallback({
  endpoint,
  query,
  error,
  resetErrorBoundary,
}: {
  readonly endpoint: string;
  readonly query: { readonly [key: string]: string | string[] };
  readonly error: unknown;
  readonly resetErrorBoundary: () => void;
}) {
  const queryClient = useQueryClient();

  const handleRetry = useCallback(async () => {
    // Reset the query to idle state and force a refetch so the ErrorBoundary
    // will see a new error (if the backend still returns one).
    await queryClient.resetQueries({ queryKey: [endpoint, query], exact: true });
    await queryClient.refetchQueries({ queryKey: [endpoint, query], exact: true });
    resetErrorBoundary();
  }, [queryClient, endpoint, query, resetErrorBoundary]);

  return (
    <>
      <div role="alert" className="whitespace-pre-wrap bg-accent relative px-2 border-2 border-destructive">
        <pre className="whitespace-pre-wrap break-all">
          {error instanceof Error ? `${error.name}: ${error.message}` : String(error)}
        </pre>
      </div>
      <Button size="sm" variant="outline" onClick={handleRetry}>Try again</Button>
    </>
  );
}

export function BulkQueryWrapper<T>({
  endpoint,
  query,
  is_post,
  cache_duration,
  batch_wait_ms,
  children,
}: {
  readonly endpoint: ApiEndpoint<T>;
  readonly query: { readonly [key: string]: string | string[] };
  readonly is_post: boolean;
  readonly cache_duration: number;
  readonly batch_wait_ms?: number;
  readonly children: (args: {
    result: QueryResult<T>;
    reload: () => void;
    isRefetching: boolean;
    dataUpdatedAt: number;
  }) => ReactNode;
}) {
  const { data, refetch, isRefetching, dataUpdatedAt } = useSuspenseQuery<QueryResult<T>>(
    suspenseQueryOptions(endpoint, query, is_post, cache_duration, batch_wait_ms)
  );

  // If the backend returned an application-level error for this query,
  // throw so ErrorBoundary can show the message (consistent with non-suspense flow).
  if (data && data.error) {
    throw new BackendError(data.error);
  }

  const reload = useCallback(() => {
    return refetch(); // return the Promise so callers can await
  }, [refetch]);

  return children({ result: data, reload, isRefetching, dataUpdatedAt });
}