import { Link, useParams } from "react-router-dom";

import { useSession } from "@/components/api/SessionContext";
import EndpointWrapper from "@/components/api/bulkwrapper";
import { Button } from "@/components/ui/button";
import type { RankingResult } from "@/lib/apitypes";
import { getRankingEndpoints } from "@/utils/RankingUtil";
import { analysisLabel } from "@/pages/graphs/AnalyticsEditor";
import { AnalysisViewLink, useAnalysisEditState } from "@/pages/graphs/AnalysisQueryActions";

import { ProfileComparisonReturnLink } from "../a2/ProfileComparisonReturnLink";

import EditRankingRoute from "./edit_ranking";
import { RankingResultTable } from "./RankingResultTable";
import {
  buildArgsQueryString,
  filterEndpointArgsForRequest,
  readRouteArgsFromLocation,
  type EndpointArgValues,
} from "./rankingRouteArgs";

export default function ViewRankingRoute() {
  const { session } = useSession();
  const { type } = useParams<{ type: string }>();
  const selected = type ? getRankingEndpoints()[type.toLowerCase()] : undefined;
  const args = readRouteArgsFromLocation();
  const editState = useAnalysisEditState();

  if (!selected) {
    return <EditRankingRoute />;
  }

  const requestArgs = filterEndpointArgsForRequest(selected.endpoint, args);
  const editQueryString = buildArgsQueryString(requestArgs);
  const editUrl = `${process.env.BASE_PATH}edit_ranking/${selected.endpoint.name}${editQueryString ? `?${editQueryString}` : ""}`;

  return (
    <main className="mx-auto w-full max-w-[90rem] space-y-2 px-3 py-3 sm:px-5">
      <ProfileComparisonReturnLink />
    <EndpointWrapper<RankingResult, EndpointArgValues, EndpointArgValues>
      endpoint={selected}
      args={requestArgs}
    >
      {({ data }) => (
          <RankingResultTable
            endpointLabel={analysisLabel(selected.endpoint)}
            showDescription={false}
            canInspect={!!session}
            result={data}
            args={requestArgs}
          ><div className="flex flex-wrap items-center gap-1.5"><Button variant="outline" size="sm" className="h-8" asChild><Link to={editUrl} state={editState}>Edit</Link></Button><AnalysisViewLink kind="ranking" endpointName={selected.endpoint.name} args={requestArgs} showOpen={false} /></div></RankingResultTable>
      )}
    </EndpointWrapper>
    </main>
  );
}
