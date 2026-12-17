import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { MULTI_BUSTER } from "../../../lib/endpoints";
import { getQueryParams } from "../../../lib/utils";
import Timestamp from "../../../components/ui/timestamp";
import React from "react";
import { Button } from "@/components/ui/button";
import EndpointWrapper from "@/components/api/bulkwrapper";
import { TableWith2DData } from "@/pages/custom_table/TableWith2dData";
import type { RendererType } from "@/components/ui/renderers";

export function renderLink(id: number, name: string | number, type: 'nation' | 'alliance', banned: string | undefined, path?: string) {
    if (id == 0) return "None";
    if (id == -1) return "N/A";
    if (!name) name = type + ":" + id;
    if (type == 'nation') {
        if (banned) {
            name = "&#x3C;&#x3C;BANNED&#x3E;&#x3E; " + name;
        }
    }
    return path === undefined ? `[${name}](https://politicsandwar.com/${type}/id=${id})` : `[${name}](${process.env.BASE_PATH}#/${path}/${id})`;
}

export default function MultiBuster() {
    const { nation } = useParams<{ nation: string }>();
    const location = useLocation();
    const navigate = useNavigate();

    return <>
        <div className="flex gap-2 mb-2">
            {location.state?.multiBack === true && location.key !== "default" ? <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>Back to multi check</Button> : <Button variant="ghost" size="sm" asChild><Link to={`/multi_v2/${encodeURIComponent(nation ?? "")}`}>Multi check</Link></Button>}
        </div>
        <EndpointWrapper endpoint={MULTI_BUSTER} args={{ nation: nation, forceUpdate: getQueryParams().get("update") ?? 'false' }}>
        {({ data }) => {
            const networkColumns = ["ID", "Last Access From Shared IP", "Number Of Shared IPs", "Last Active Ms", "Alliance ID", "Date Created"];
            const networkRenderers = ["normal", 'time_ms', 'comma', 'time_ms', "normal", 'time_ms'] satisfies RendererType[];
            const networkData = Object.values(data.network).map((row) => [
                renderLink(row.id, data.nationNames[row.id] ?? row.id, 'nation', data.bans[row.id], "multi"),
                row.lastAccessFromSharedIP,
                row.numberOfSharedIPs,
                row.lastActiveMs,
                renderLink(row.allianceId, data.allianceNames[row.allianceId] ?? row.allianceId, 'alliance', undefined, undefined),
                row.dateCreated
            ]);

            const tradeColumns = ["Selling Nation", "Buying Nation", "Date Offered", "Resource", "Amount", "PPU"];
            const tradeRenderers = ["normal", "normal", 'time_ms', undefined, 'comma', 'comma'] satisfies (RendererType | undefined)[];
            const tradeData = data.trade.map((trade) => [
                renderLink(trade.sellingNation, data.nationNames[trade.sellingNation] ?? trade.sellingNation, 'nation', data.bans[trade.sellingNation]),
                renderLink(trade.buyingNation, data.nationNames[trade.buyingNation] ?? trade.buyingNation, 'nation', data.bans[trade.buyingNation]),
                trade.dateOffered,
                trade.resource,
                trade.amount,
                trade.ppu
            ]);

            return (
                <>
                    <div className='bg-card border border-border rounded-lg p-4 shadow-sm'>
                        Multi Buster info for: <a href={`https://politicsandwar.com/nation/id=${data.nationId}`}>{data.nationNames[data.nationId] ?? data.nationId}</a>
                        <br />
                        Last updated: <Timestamp millis={data.dateFetched} />
                        <hr className="my-2 border-border" />
                        {data.dateFetched < Date.now() - 1000 * 60 * 60 * 24 && <Button variant="outline" size="sm" asChild><Link to={`?update=true`} replace state={location.state}>Update</Link></Button>}
                    </div>
                    <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden mt-4">
                        <h2 className="text-xl font-semibold w-full border-b border-border px-4 py-2 bg-muted/50">Shared Networks (Unique IDs)</h2>
                        <div className="p-4">
                            <TableWith2DData columns={networkColumns} data={networkData} renderers={networkRenderers} sort={{ idx: 3, dir: "desc" }} />
                        </div>
                    </div>
                    <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden mt-4">
                        <h2 className="text-xl font-semibold w-full border-b border-border px-4 py-2 bg-muted/50">Same Network Trades</h2>
                        <div className="p-4">
                            <TableWith2DData columns={tradeColumns} data={tradeData} renderers={tradeRenderers} />
                        </div>
                    </div>
                </>
            );
        }}
        </EndpointWrapper>
    </>
}