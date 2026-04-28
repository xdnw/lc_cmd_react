import { WebGraph } from "../../lib/apitypes";
import React from "react";
import { Link, useParams } from "react-router-dom";
import { PickAnEndpoint } from "./edit_graph";
import { ChartWithButtons } from "./SimpleChart";
import { getGraphEndpoints } from "../../utils/GraphUtil";
import { Button } from "../../components/ui/button";
import EndpointWrapper from "@/components/api/bulkwrapper";
import { CommonEndpoint } from "@/lib/BulkQuery";
import { buildArgsQueryString, readRouteArgsFromLocation } from "@/lib/routeArgs";

export default function ParamViewGraph() {
    const { type } = useParams<{ type: string }>();
    const selected = type ? getGraphEndpoints()[type.toLowerCase()] : undefined;
    const args = readRouteArgsFromLocation();
    if (!selected) {
        return <PickAnEndpoint />
    }
    return <ViewGraph endpoint={selected} args={args} />;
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
    const filteredArgs = Object.fromEntries(Object.entries(args).filter(([key]) => key.toLowerCase() in endpoint.endpoint.argsLower));
    const editQueryString = buildArgsQueryString(filteredArgs);
    const editUrl = `${process.env.BASE_PATH}edit_graph/${endpoint.endpoint.name}${editQueryString ? `?${editQueryString}` : ""}`;
    return <EndpointWrapper<WebGraph, U, V> endpoint={endpoint} args={filteredArgs as U}>
        {({ data }) => {
            return <>
                <Button variant="outline" size="sm" className="me-1 no-underline" asChild>
                    <Link to={editUrl}>Edit</Link>
                </Button>
                <ChartWithButtons graph={data} endpointName={endpoint.endpoint.name} usedArgs={filteredArgs} />
            </>
        }
        }
    </EndpointWrapper>;
}
