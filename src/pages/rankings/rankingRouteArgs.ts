import { getQueryParams, queryParamsToObject } from "@/lib/utils";
import type { ApiEndpoint } from "@/lib/BulkQuery";

export type EndpointArgValues = { [key: string]: string | string[] | undefined };

export function readRouteArgsFromLocation(): EndpointArgValues {
  return queryParamsToObject(getQueryParams());
}

export function filterEndpointArgsForRequest<T>(
  endpoint: ApiEndpoint<T>,
  args: EndpointArgValues,
): EndpointArgValues {
  return Object.fromEntries(
    Object.entries(args).filter(([key, value]) => value !== undefined && key.toLowerCase() in endpoint.argsLower),
  );
}

export function buildArgsQueryString(args: EndpointArgValues): string {
  const params = new URLSearchParams();

  Object.entries(args).forEach(([key, value]) => {
    if (value === undefined) {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach((entry) => params.append(key, entry));
      return;
    }

    params.append(key, value);
  });

  return params.toString();
}
