import {getQueryParams} from "../../lib/utils";
import {useMemo} from "react";
import {Link} from "react-router-dom";
import {Button} from "../../components/ui/button";
import { getTableColumnsFromParams, getTableSelectionFromParams, getTableSortFromParams, getTableTypeFromParams } from "../custom_table/tableCore";
import { StaticTable } from "../custom_table/StaticTable";
import { OrderIdx } from "../custom_table/DataTable";

function adaptColumns(columns: Map<string, string | null> | undefined): (string | [string, string])[] | undefined {
    if (!columns) return undefined;
    return Array.from(columns.entries()).map(([key, value]) => {
        return value === null ? key : [key, value];
    });
}


export default function ViewTable() {
    const params = useMemo(() => getQueryParams(), []);
    const type = useMemo(() => getTableTypeFromParams(params), [params]);
    const selection = useMemo(() => getTableSelectionFromParams(params), [params]);
    const columns = useMemo(() => adaptColumns(getTableColumnsFromParams(params)), [params]);
    const sort = useMemo<OrderIdx | OrderIdx[]>(() => getTableSortFromParams(params) ?? {idx: 0, dir: "asc"}, [params]);

    if (!type || !selection || !columns) {
        return <div className="container bg-light/10 border border-light/10 p-2">
            No table data selected. Visit the table editor to create one.<br />
            <Button variant="outline" size="sm" className='border-red-800/70' asChild><Link className='' to={`${process.env.BASE_PATH}custom_table`}>Table Editor</Link></Button>
        </div>;
    }
    return (<>
        <StaticTable type={type} selection={selection} columns={columns} sort={sort} />
    </>);
}