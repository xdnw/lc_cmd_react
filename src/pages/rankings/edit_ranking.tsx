import { useCallback, type ReactNode } from "react";
import { useSession } from "@/components/api/SessionContext";
import { useParams } from "react-router-dom";
import { getRankingEndpoints } from "@/utils/RankingUtil";
import { AnalysisEditor, analysisLabel } from "@/pages/graphs/AnalyticsEditor";
import { AnalysisViewLink } from "@/pages/graphs/AnalysisQueryActions";
import type { RankingResult } from "@/lib/apitypes";
import { RankingResultTable } from "./RankingResultTable";
import { filterEndpointArgsForRequest, readRouteArgsFromLocation, type EndpointArgValues } from "./rankingRouteArgs";

export default function EditRankingRoute() {
  const { session } = useSession();
  const { type } = useParams<{ type: string }>();
  const endpoints = getRankingEndpoints();
  const requested = type ? endpoints[type.toLowerCase()] : undefined;
  const selected = requested ?? endpoints.nationattributeranking;
  const routeArgs = readRouteArgsFromLocation();
  const renderResult = useCallback(({ data, query }: { data: RankingResult; query: EndpointArgValues }, controls: ReactNode) =>
    <RankingResultTable endpointLabel={analysisLabel(selected.endpoint)} showTitle={false} showDescription={false} canInspect={!!session} result={data} args={query}>
      <div className="flex flex-wrap items-center gap-1.5">{controls}<AnalysisViewLink kind="ranking" endpointName={selected.endpoint.name} args={query} /></div>
    </RankingResultTable>, [selected, session]);
  const defaultArgs = filterEndpointArgsForRequest(selected.endpoint, type && !requested ? {} : routeArgs);
  return <AnalysisEditor
    key={selected.endpoint.name + JSON.stringify(defaultArgs)}
    kind="ranking"
    endpoint={selected}
    endpoints={Object.values(endpoints).map(e => e.endpoint)}
    defaultArgs={defaultArgs}
    initiallyOpen={!!type && !requested}
    renderResult={renderResult}
  />;
}
