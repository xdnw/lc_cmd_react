import { WebGraph } from "../../lib/apitypes";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChartWithButtons } from "./SimpleChart";
import { getGraphEndpoints, humanizeEndpointLabel } from "../../utils/GraphUtil";
import { ApiFormInputs } from "@/components/api/apiform";
import type { QueryResult } from "@/lib/BulkQuery";
import {
  filterEndpointArgsForRequest,
  readRouteArgsFromLocation,
  type EndpointArgValues,
} from "@/pages/rankings/rankingRouteArgs";

export default function ParamEditGraph() {
  const { type } = useParams<{ type: string }>();
  const selected = type ? getGraphEndpoints()[type.toLowerCase()] : undefined;
  const routeArgs = readRouteArgsFromLocation();

  if (!selected) {
    return <PickAnEndpoint />;
  }

  const defaultArgs = filterEndpointArgsForRequest(selected.endpoint, routeArgs);

  return (
    <>
      <h1 className="text-4xl text-center font-bold">{humanizeEndpointLabel(selected.endpoint.url)}</h1>
      <EditGraph endpoint={selected} endpointName={selected.endpoint.name} defaultArgs={defaultArgs} />
    </>
  );
}

export function PickAnEndpoint() {
  return (
    <div className="container bg-light/10 border border-light/10 p-2 rounded mt-2">
      <h1 className="text-xl font-bold mb-2">Pick a Graph Option</h1>
      <p className="mb-2">Please select one of the options below</p>
      <ul className="list-disc pl-5">
        {Object.values(getGraphEndpoints()).map((endpoint) => (
          <li key={endpoint.endpoint.name} className="mb-1">
            <Link
              className="text-blue-600 hover:text-blue-800 underline"
              to={`${process.env.BASE_PATH}edit_graph/${endpoint.endpoint.name}`}
            >
              {humanizeEndpointLabel(endpoint.endpoint.url)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EditGraph({
  endpoint,
  endpointName,
  defaultArgs,
}: {
  endpoint: ReturnType<typeof getGraphEndpoints>[string];
  endpointName: string;
  defaultArgs: EndpointArgValues;
}) {
  const [graph, setGraph] = useState<WebGraph | null>(null);
  const [usedArgs, setUsedArgs] = useState<EndpointArgValues>(defaultArgs);

  useEffect(() => {
    setGraph(null);
    setUsedArgs(defaultArgs);
  }, [defaultArgs, endpointName]);

  const handleResponse = useCallback(
    ({ data, query }: Omit<QueryResult<WebGraph>, "data"> & { data: NonNullable<QueryResult<WebGraph>["data"]> }) => {
      setGraph(data);
      setUsedArgs(query);
    },
    [],
  );

  return (
    <div className="container bg-light/10 border border-light/10 p-2 mt-2">
      <pre className="whitespace-pre-wrap break-all">{endpoint.endpoint.desc}</pre>
      {endpoint.endpoint.desc ? <hr className="my-2" /> : null}
      <ApiFormInputs<WebGraph, EndpointArgValues, EndpointArgValues>
        endpoint={endpoint}
        showArguments={Object.keys(endpoint.endpoint.args)}
        includeDefaultArguments
        classes="bg-destructive"
        label="Generate Graph"
        default_values={defaultArgs}
        handle_response={handleResponse}
      />
      {graph != null ? (
        <div className="mt-2">
          <ChartWithButtons graph={graph} endpointName={endpointName} usedArgs={usedArgs} />
        </div>
      ) : null}
    </div>
  );
}