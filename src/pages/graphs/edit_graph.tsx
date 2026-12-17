import { useCallback, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { ChartWithButtons } from "./SimpleChart";
import { getGraphEndpoints } from "@/utils/GraphUtil";
import { AnalysisEditor } from "./AnalyticsEditor";
import type { WebGraph } from "@/lib/apitypes";
import { filterEndpointArgsForRequest, readRouteArgsFromLocation, type EndpointArgValues } from "@/pages/rankings/rankingRouteArgs";

export default function ParamEditGraph() {
  const { type } = useParams<{ type: string }>();
  const endpoints = getGraphEndpoints();
  const requested = type ? endpoints[type.toLowerCase()] : undefined;
  const selected = requested ?? endpoints.metric_compare_by_turn;
  const routeArgs = readRouteArgsFromLocation();
  const renderResult = useCallback(({ data, query }: { data: WebGraph; query: EndpointArgValues }, controls: ReactNode) =>
    <ChartWithButtons graph={data} endpointName={selected.endpoint.name} usedArgs={query} showViewLink controls={controls} />,
  [selected]);
  const defaultArgs = filterEndpointArgsForRequest(selected.endpoint, type && !requested ? {} : routeArgs);
  return <AnalysisEditor
    key={selected.endpoint.name + JSON.stringify(defaultArgs)}
    kind="graph"
    endpoint={selected}
    endpoints={Object.values(endpoints).map(e => e.endpoint)}
    defaultArgs={defaultArgs}
    initiallyOpen={!!type && !requested}
    renderResult={renderResult}
  />;
}
