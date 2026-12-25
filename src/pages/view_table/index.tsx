import {getQueryParams} from "../../lib/utils";
import {useCallback, useEffect, useMemo, useRef} from "react";
import {Link, useLocation} from "react-router-dom";
import ResourcePriceView from "./ResourcePriceView";
import { isPricePreset, priceColumns } from "./resourcePriceModel";
import {Button} from "../../components/ui/button";
import { getQueryString, getTableQueryParams, getTableColumnRenderersFromParams, getTableColumnsFromParams, getTableSelectionFromParams, getTableSortFromParams, getTableTypeFromParams } from "../custom_table/tableCore";
import { recoverComparisonRenderers } from "../custom_table/comparisonPeriod";
import { StaticTable } from "../custom_table/StaticTable";
import type { PlaceholderTabsState } from "../custom_table/PlaceholderTabs";
import { OrderIdx } from "../custom_table/DataTable";
import { AllianceDirectoryReturnLink, ProfileComparisonReturnLink } from "../a2/ProfileComparisonReturnLink";

function adaptColumns(columns: Map<string, string | null> | undefined): (string | [string, string])[] | undefined {
    if (!columns) return undefined;
    return Array.from(columns.entries()).map(([key, value]) => {
        return value === null ? key : [key, value];
    });
}


export default function ViewTable() {
    const location = useLocation();
    const params = useMemo(() => getTableQueryParams(location.search), [location.search]);
    const type = useMemo(() => getTableTypeFromParams(params), [params]);
    const selection = useMemo(() => getTableSelectionFromParams(params), [params]);
    const columnMap = useMemo(() => getTableColumnsFromParams(params), [params]);
    const columns = useMemo(() => adaptColumns(columnMap), [columnMap]);
    const columnRenderers = useMemo(() => type && columnMap ? recoverComparisonRenderers(type, columnMap, getTableColumnRenderersFromParams(params, columnMap)) : undefined, [type, columnMap, params]);
    const sort = useMemo<OrderIdx | OrderIdx[] | undefined>(() => getTableSortFromParams(params), [params]);

    const market = type === "ResourceType" && (params.get("market") === "1" || isPricePreset(columnMap));
    const route = useRef<{ key: string; hash: string } | null>(null);
    useEffect(() => {
        route.current = { key: location.key, hash: window.location.hash };
        return () => { route.current = null; };
    }, [location.key]);
    const onGenerated = useCallback((definition: PlaceholderTabsState) => {
        // A late result cannot rewrite a different route. Replacing the current
        // hash (not navigating) keeps the accepted rows and avoids another read.
        if (route.current?.key !== location.key || route.current.hash !== window.location.hash) return;
        const query = getQueryString({ type: definition.type, selAndModifiers: definition.selection, columns: definition.columns, sort: definition.sort, columnRenderers: definition.columnRenderers });
        const base = window.location.hash.split("?")[0];
        const nextHash = base + "?" + query + (market && definition.type === "ResourceType" ? "&market=1" : "");
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + nextHash);
        route.current = { key: location.key, hash: window.location.hash };
    }, [location.key, market]);

    if (market) {
        return <ResourcePriceView key={location.key} selection={selection} columns={columnMap ?? priceColumns} sort={sort ?? {idx: 0, dir: "asc"}} onGenerated={onGenerated} />;
    }
    if (!type || !selection || !columns) {
        return <div className="container bg-light/10 border border-light/10 p-2">
            No table data selected. Visit the table editor to create one.<br />
            <Button variant="outline" size="sm" className='border-red-800/70' asChild><Link className='' to={`${process.env.BASE_PATH}custom_table`}>Table Editor</Link></Button>
        </div>;
    }
    return <>
        <ProfileComparisonReturnLink />
        <AllianceDirectoryReturnLink />
        <StaticTable type={type} selection={selection} columns={columns} sort={sort ?? []} columnRenderers={columnRenderers} onGenerated={onGenerated} />
    </>;
}