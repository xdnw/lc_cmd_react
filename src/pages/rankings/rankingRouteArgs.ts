import type { ApiEndpoint } from "@/lib/BulkQuery";
import { buildArgsQueryString, readRouteArgsFromLocation, type RouteArgValues } from "@/lib/routeArgs";

export type EndpointArgValues = RouteArgValues;
export { readRouteArgsFromLocation, buildArgsQueryString };

export function filterEndpointArgsForRequest<T>(
  endpoint: ApiEndpoint<T>,
  args: EndpointArgValues,
): EndpointArgValues {
  return Object.fromEntries(
    Object.entries(args)
      .filter(([key, value]) => value !== undefined && key.toLowerCase() in endpoint.argsLower)
      .map(([key, value]) => [endpoint.argsLower[key.toLowerCase()], value]),
  );
}
