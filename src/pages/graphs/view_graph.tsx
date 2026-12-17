import { WebGraph } from "../../lib/apitypes";
import React from "react";
import { useParams } from "react-router-dom";
import ParamEditGraph from "./edit_graph";
import { ChartWithButtons } from "./SimpleChart";
import { getGraphEndpoints } from "../../utils/GraphUtil";
import EndpointWrapper from "@/components/api/bulkwrapper";
import { CommonEndpoint } from "@/lib/BulkQuery";
import { buildArgsQueryString, readRouteArgsFromLocation } from "@/lib/routeArgs";
import { AllianceDirectoryReturnLink, ProfileComparisonReturnLink } from "../a2/ProfileComparisonReturnLink";
import { filterEndpointArgsForRequest } from "@/pages/rankings/rankingRouteArgs";

export default function ParamViewGraph() {
    const { type } = useParams<{ type: string }>();
    const selected = type ? getGraphEndpoints()[type.toLowerCase()] : undefined;
    const args = readRouteArgsFromLocation();
    if (!selected) {
        return <ParamEditGraph />
    }
    return <main className="mx-auto w-full max-w-[90rem] px-3 py-3 sm:px-5"><section className="rounded-lg border bg-card p-3 sm:p-4"><ProfileComparisonReturnLink /><AllianceDirectoryReturnLink /><ViewGraph endpoint={selected} args={args} /></section></main>;
}

export type GraphEndpoint = CommonEndpoint<WebGraph, { [key: string]: string | string[] | undefined }, { [key: string]: string | string[] | undefined }>;

type GraphViewUtilProps<U extends { [key: string]: string | string[] | undefined },
    V extends { [key: string]: string | string[] | undefined }> = {
        endpoint: CommonEndpoint<WebGraph, U, V>;
        args: U;
    };

export function StaticViewGraph
    <U extends { [key: string]: string | string[] | undefined },
        V extends { [key: string]: string | string[] | undefined }>(
            { endpoint, args }: GraphViewUtilProps<U, V>
        ): React.ReactNode {
    const graphEndpoint = endpoint as GraphEndpoint;
    return <ViewGraph endpoint={graphEndpoint} args={args} />;
}

export function ViewGraph<U extends { [key: string]: string | string[] | undefined }, V extends { [key: string]: string | string[] | undefined }>(
    { endpoint, args }: {
        endpoint: CommonEndpoint<WebGraph, U, V>,
        args: { [key: string]: string | string[] | undefined }
    }) {
    const filteredArgs = filterEndpointArgsForRequest(endpoint.endpoint, args);
    const editQueryString = buildArgsQueryString(filteredArgs);
    const editUrl = `${process.env.BASE_PATH}edit_graph/${endpoint.endpoint.name}${editQueryString ? `?${editQueryString}` : ""}`;
    return <EndpointWrapper<WebGraph, U, V> endpoint={endpoint} args={filteredArgs as U}>
        {({ data }) => {
            return <ChartWithButtons graph={data} endpointName={endpoint.endpoint.name} usedArgs={filteredArgs} editHref={editUrl} />
        }
        }
    </EndpointWrapper>;
}
