import { Link } from "react-router-dom";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { RESOURCE_EMOJIS, formatResourceQuantity } from "@/components/ui/resourceQuantity";
import type { WebGrantRequest } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { createTableCellModel, type TableCellModel } from "@/pages/custom_table/grid/types";
import { estimateText, requestAge, requestDate, requestDescription, requestResourceEntries, requestStatus, requestAmountLabel, requestAmountQualifier } from "./requestModel";

export function RequestParty({ type, id, name, wrap = false }: { type: number; id: number; name: string; wrap?: boolean }) {
    const label = name || (type === 1 ? "Nation" : type === 2 ? "Alliance" : "Server") + " #" + id;
    if (type !== 1 && type !== 2) return <span className={wrap ? "break-words" : "truncate"} title={label}>{label}</span>;
    const kind = type === 1 ? "nation" : "alliance";
    return <GridEntityIdentity kind={kind} id={id} name={label}
        inspect={<Link to={`/${kind}/${id}`} className={`block ${wrap ? "break-words whitespace-normal" : "truncate"} text-primary font-medium hover:underline`} title={label}>{label}</Link>} />;
}

function EstimateSummary({entries, exact, qualifier, limit = 2}: {entries: unknown[]; exact: string; qualifier: string; limit?: number}) {
    if (!entries.length) return <span className="text-muted-foreground">—</span>;
    return <span className="flex min-w-0 items-center gap-x-2 text-xs tabular-nums" title={exact}>
        {qualifier && <span className="text-muted-foreground shrink-0">{qualifier}</span>}
        {entries.slice(0, limit).map((entry, index) => {
            if (!Array.isArray(entry)) return null;
            const key = String(entry[0]), value = Number(entry[1]);
            return <span key={index} className="flex shrink-0 items-center gap-0.5" aria-label={key + " " + formatResourceQuantity(key, value)}>
                <span aria-hidden>{key === "MONEY" ? "" : RESOURCE_EMOJIS[key] ?? key}</span>{formatResourceQuantity(key, value)}
            </span>;
        })}
        {entries.length > limit && <span className="text-muted-foreground shrink-0">+{entries.length - limit}</span>}
    </span>;
}

const renderers: ConfigColumns["customCellRenderers"] = {
    party: props => <RequestParty type={Number(props.type)} id={Number(props.id)} name={String(props.name || "")} />,
    estimate: props => <EstimateSummary entries={Array.isArray(props.entries) ? props.entries : []} exact={String(props.exact)} qualifier={String(props.qualifier || "")} />,
    compactParty: props => <div className="min-w-0">
        <RequestParty type={Number(props.type)} id={Number(props.id)} name={String(props.name || "")} />
        <div className="flex flex-wrap gap-x-1 text-[11px] leading-tight text-muted-foreground">
            {Boolean(props.status) && <span className={props.uncertain ? "font-medium text-destructive" : undefined}>{String(props.status)}</span>}
            <span>{String(props.age)}</span>
        </div>
    </div>,
    compactPurpose: props => <div className="space-y-0.5 min-w-0">
        <div className="truncate font-medium" title={String(props.description)}>{String(props.description)}</div>
        <EstimateSummary entries={Array.isArray(props.entries) ? props.entries : []} exact={String(props.exact)} qualifier={String(props.qualifier || "")} limit={1} />
    </div>,
};

const partyCell = (type: number, id: number, name: string) => createTableCellModel({
    view: { kind: "custom", rendererKey: "party", props: { type, id, name } },
    exportText: name || String(id), filterText: name + " " + id, sortValue: name || String(id),
});

export const requestGridId = (row: JSONValue[]) => Number(row[0]);

export function requestGridColumns(byId: ReadonlyMap<number, WebGrantRequest>, showRequestStatus: boolean, now = Date.now(), compact = false): ConfigColumns[] {
    const columns: ConfigColumns[] = [];
    const add = (id: string, title: string, width: number, project: (row: WebGrantRequest) => TableCellModel, props: Partial<ConfigColumns> = {}) => {
        columns.push({ columnId: id, title, width, index: columns.length + 1, sortable: true,
            cell: (_, { row }) => { const request = byId.get(requestGridId(row)); return request ? project(request) : createTableCellModel({ view: { kind: "empty" } }); }, ...props });
    };
    const identity = { customCellRenderers: renderers };
    if (compact) {
        add("recipient", "Recipient", 130, row => createTableCellModel({
            view: {kind: "custom", rendererKey: "compactParty", props: {
                type: row.receiverType, id: row.receiverId, name: row.receiverName, age: requestAge(row.createdAt, now),
                status: showRequestStatus ? requestStatus(row.status) : "", uncertain: row.status === "UNCERTAIN",
            }},
            filterText: [row.receiverName, row.receiverId, requestStatus(row.status)].join(" "),
            sortValue: row.receiverName || String(row.receiverId),
        }), identity);
        add("purpose", "Request / resources", 174, row => {
            const entries = requestResourceEntries(row) ?? [];
            const exact = requestAmountLabel(row) + ": " + estimateText(row);
            const description = requestDescription(row);
            return createTableCellModel({
                view: {kind: "custom", rendererKey: "compactPurpose", props: {description, exact, qualifier: requestAmountQualifier(row), entries: entries.map(entry => [entry.key, entry.value])}},
                filterText: [row.reason, row.goal, exact].join(" "), sortValue: description,
            });
        }, identity);
        return columns;
    }
    add("recipient", "Recipient", 174, row => partyCell(row.receiverType, row.receiverId, row.receiverName), { ...identity, pinIdentity: true });
    add("purpose", "Request", 240, row => createTableCellModel({
        view: { kind: "text", text: requestDescription(row) }, filterText: [row.reason, row.goal].join(" "),
    }));
    add("amount", "Resources", 212, row => {
        const entries = requestResourceEntries(row) ?? [];
        const exact = requestAmountLabel(row) + ": " + estimateText(row);
        return createTableCellModel({ view: { kind: "custom", rendererKey: "estimate", props: { entries: entries.map(e => [e.key, e.value]), exact, qualifier: requestAmountQualifier(row) } },
            exportText: exact, inspectText: exact, filterText: exact,
            // Different resources are not comparable as a scalar without a returned price.
        });
    }, { ...identity, sortable: false });
    add("age", "Age", 66, row => createTableCellModel({
        view: { kind: "date", value: row.createdAt || null, text: requestAge(row.createdAt, now) },
        exportText: requestDate(row.createdAt), inspectText: requestDate(row.createdAt), sortValue: row.createdAt,
    }));
    if (showRequestStatus) add("status", "Status", 115, row => createTableCellModel({
        view: row.status === "UNCERTAIN" ? { kind: "text", text: requestStatus(row.status), tone: "danger" } : { kind: "text", text: requestStatus(row.status) },
    }));
    return columns;
}
