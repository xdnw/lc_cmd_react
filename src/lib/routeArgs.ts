import { getQueryParams, queryParamsToObject } from "@/lib/utils";

export type RouteArgValues = { [key: string]: string | string[] | undefined };

export function readRouteArgsFromLocation(): RouteArgValues {
  return queryParamsToObject(getQueryParams());
}

export function buildArgsQueryString(args: RouteArgValues): string {
  const params = new URLSearchParams();

  Object.entries(args).forEach(([key, value]) => {
    if (value === undefined) return;

    if (Array.isArray(value)) {
      value.forEach((entry) => params.append(key, entry));
      return;
    }

    params.append(key, value);
  });

  return params.toString();
}
