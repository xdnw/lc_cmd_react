import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { ApiFormInputs } from "@/components/api/apiform";
import type { QueryResult } from "@/lib/BulkQuery";
import type { RankingResult } from "@/lib/apitypes";
import { Button } from "@/components/ui/button";
import { getRankingEndpoints, humanizeEndpointLabel } from "@/utils/RankingUtil";

import { RankingResultTable } from "./RankingResultTable";
import {
  buildArgsQueryString,
  filterEndpointArgsForRequest,
  readRouteArgsFromLocation,
  type EndpointArgValues,
} from "./rankingRouteArgs";

export default function EditRankingRoute() {
  const { type } = useParams<{ type: string }>();
  const selected = type ? getRankingEndpoints()[type.toLowerCase()] : undefined;
  const routeArgs = readRouteArgsFromLocation();

  if (!selected) {
    return <PickRankingEndpoint basePath="edit_ranking" title="Pick a Ranking Option" />;
  }

  const defaultArgs = filterEndpointArgsForRequest(selected.endpoint, routeArgs);

  return (
    <>
      <h1 className="text-4xl text-center font-bold">{humanizeEndpointLabel(selected.endpoint.url)}</h1>
      <RankingEditor
        endpoint={selected}
        endpointName={selected.endpoint.name}
        endpointLabel={humanizeEndpointLabel(selected.endpoint.url)}
        defaultArgs={defaultArgs}
      />
    </>
  );
}

export function PickRankingEndpoint({ basePath, title }: { basePath: string; title: string }) {
  return (
    <div className="container bg-light/10 border border-light/10 p-2 rounded mt-2">
      <h1 className="text-xl font-bold mb-2">{title}</h1>
      <p className="mb-2">Please select one of the ranking options below.</p>
      <ul className="list-disc pl-5">
        {Object.values(getRankingEndpoints()).map((endpoint) => (
          <li key={endpoint.endpoint.name} className="mb-1">
            <Link
              className="text-blue-600 hover:text-blue-800 underline"
              to={`${process.env.BASE_PATH}${basePath}/${endpoint.endpoint.name}`}
            >
              {humanizeEndpointLabel(endpoint.endpoint.url)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RankingEditor({
  endpoint,
  endpointName,
  endpointLabel,
  defaultArgs,
}: {
  endpoint: ReturnType<typeof getRankingEndpoints>[string];
  endpointName: string;
  endpointLabel: string;
  defaultArgs: EndpointArgValues;
}) {
  const [result, setResult] = useState<RankingResult | null>(null);
  const [usedArgs, setUsedArgs] = useState<EndpointArgValues>(defaultArgs);

  useEffect(() => {
    setResult(null);
    setUsedArgs(defaultArgs);
  }, [defaultArgs, endpointName]);

  const handleResponse = useCallback((payload: Omit<QueryResult<RankingResult>, "data"> & { data: NonNullable<QueryResult<RankingResult>["data"]> }) => {
    setResult(payload.data);
    setUsedArgs(payload.query);
  }, []);

  const queryString = useMemo(() => buildArgsQueryString(usedArgs), [usedArgs]);
  const viewUrl = `${process.env.BASE_PATH}view_ranking/${endpointName}${queryString ? `?${queryString}` : ""}`;

  return (
    <div className="container bg-light/10 border border-light/10 p-2 mt-2">
      <pre className="whitespace-pre-wrap break-all">{endpoint.endpoint.desc}</pre>
      {endpoint.endpoint.desc ? <hr className="my-2" /> : null}
      <ApiFormInputs<RankingResult, EndpointArgValues, EndpointArgValues>
        endpoint={endpoint}
        showArguments={Object.keys(endpoint.endpoint.args)}
        default_values={defaultArgs}
        includeDefaultArguments
        classes="bg-destructive"
        label="Run Ranking"
        handle_response={handleResponse}
      />
      {result ? (
        <div className="mt-2">
          <Button variant="outline" size="sm" className="me-1" asChild>
            <Link to={viewUrl}>Open Shareable View</Link>
          </Button>
          <RankingResultTable
            endpointLabel={endpointLabel}
            endpointDescription={endpoint.endpoint.desc}
            endpointArgs={endpoint.endpoint.args}
            showTitle={false}
            showDescription={false}
            result={result}
            args={usedArgs}
          />
        </div>
      ) : null}
    </div>
  );
}
