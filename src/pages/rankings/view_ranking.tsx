import { Link, useParams } from "react-router-dom";

import EndpointWrapper from "@/components/api/bulkwrapper";
import { Button } from "@/components/ui/button";
import type { RankingResult } from "@/lib/apitypes";
import { getRankingEndpoints, humanizeEndpointLabel } from "@/utils/RankingUtil";

import { PickRankingEndpoint } from "./edit_ranking";
import { RankingResultTable } from "./RankingResultTable";
import {
  buildArgsQueryString,
  filterEndpointArgsForRequest,
  readRouteArgsFromLocation,
  type EndpointArgValues,
} from "./rankingRouteArgs";

export default function ViewRankingRoute() {
  const { type } = useParams<{ type: string }>();
  const selected = type ? getRankingEndpoints()[type.toLowerCase()] : undefined;
  const args = readRouteArgsFromLocation();

  if (!selected) {
    return <PickRankingEndpoint basePath="view_ranking" title="Pick a Ranking View" />;
  }

  const requestArgs = filterEndpointArgsForRequest(selected.endpoint, args);
  const editQueryString = buildArgsQueryString(requestArgs);
  const editUrl = `${process.env.BASE_PATH}edit_ranking/${selected.endpoint.name}${editQueryString ? `?${editQueryString}` : ""}`;

  return (
    <EndpointWrapper<RankingResult, EndpointArgValues, EndpointArgValues>
      endpoint={selected}
      args={requestArgs}
    >
      {({ data }) => (
        <>
          <Button variant="outline" size="sm" className="me-1" asChild>
            <Link to={editUrl}>Edit</Link>
          </Button>
          <RankingResultTable
            endpointLabel={humanizeEndpointLabel(selected.endpoint.url)}
            endpointDescription={selected.endpoint.desc}
            endpointArgs={selected.endpoint.args}
            result={data}
            args={requestArgs}
          />
        </>
      )}
    </EndpointWrapper>
  );
}
