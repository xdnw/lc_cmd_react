import { type CommonEndpoint } from "@/lib/BulkQuery";
import { ENDPOINTS } from "@/lib/endpoints";
import type { RankingResult } from "@/lib/apitypes";
import { humanizeEndpointLabel } from "@/utils/endpointLabel";

type EndpointArgs = { [key: string]: string | string[] | undefined };

export type RankingEndpoint = CommonEndpoint<RankingResult, EndpointArgs, EndpointArgs>;

let rankingEndpointsCache: { [key: string]: RankingEndpoint } | null = null;

export function getRankingEndpoints(): { [key: string]: RankingEndpoint } {
  if (!rankingEndpointsCache) {
    const sortedEndpoints = [...ENDPOINTS].sort((a, b) => a.endpoint.name.localeCompare(b.endpoint.name));

    rankingEndpointsCache = sortedEndpoints
      .filter((entry) => entry.endpoint.typeName === "RankingResult")
      .reduce((acc, endpoint) => {
        acc[endpoint.endpoint.name.toLowerCase()] = endpoint as RankingEndpoint;
        return acc;
      }, {} as { [key: string]: RankingEndpoint });
  }

  return rankingEndpointsCache;
}

export { humanizeEndpointLabel };
