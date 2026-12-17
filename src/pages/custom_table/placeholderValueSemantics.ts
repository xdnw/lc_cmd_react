import { COMMANDS } from "@/lib/commands";
import { alliancePositionLabel } from "@/lib/alliancePosition";
import type { JSONValue } from "@/lib/internaltypes";
import { createTableCellModel, type TableCellModel } from "./grid/types";

// StatEndpoints.table renders all integer returns with "comma". The type alone
// cannot distinguish an identifier from a magnitude. These exact getter/owner
// pairs are IDs per Locutus entity getters / placeholder documentation.
// Only int returns are covered: a long sent as a JSON number may lose precision
// before the frontend sees it.
const IDENTIFIER_GETTERS = {
    DBNation: ["getid", "getnation_id", "getalliance_id", "getalliancepositionid", "getpositionlevel", "gettax_id"],
    DBAlliance: ["getid", "getalliance_id"],
    DBCity: ["getid", "getnationid"],
    DBWar: ["getwarid", "getattacker_id", "getdefender_id"],
    IAttack: ["getid", "getwar_attack_id", "getwar_id", "getattacker_id", "getdefender_id", "getcity_id", "getvictor"],
    DBTrade: ["gettradeid", "getparent_id", "getseller", "getbuyer"],
    ResourceType: ["getgraphid"],
    TaxBracket: ["getid", "getalliance_id"],
    DBBan: ["getnation_id"],
    DBBounty: ["getid", "getnationid"],
    Conflict: ["getid"],
    TaxDeposit: ["getid", "getallianceid", "getnationid", "gettaxid"],
    DBTreasure: ["getid", "getnation_id"],
    Treaty: ["getid", "getfromid", "gettoid"],
} satisfies Partial<{ [T in keyof typeof COMMANDS.placeholders]: readonly (keyof typeof COMMANDS.placeholders[T]["commands"])[] }>;

type Semantic = "identifier" | "alliance-position";
type Getter = { return_type?: string; arguments?: Record<string, unknown> };
type PlaceholderMetadata = { commands: Record<string, Getter | undefined> };
const placeholders: Record<string, PlaceholderMetadata | undefined> = COMMANDS.placeholders;
const identifiers: Partial<Record<string, readonly string[]>> = IDENTIFIER_GETTERS;
const hasOwn = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

/** Resolve only an entire typed, argument-free getter (including typed chains).
 *  Neither heading aliases, arithmetic nor formatted expressions carry this guarantee.
 */
export function getPlaceholderValueSemantic(type: string | undefined, expression: string | undefined): Semantic | undefined {
    if (!type || !expression) return undefined;
    const match = /^\{\s*([a-z_][a-z\d_]*(?:\.[a-z_][a-z\d_]*)*)\s*\}$/i.exec(expression.trim());
    if (!match) return undefined;
    const path = match[1].toLowerCase().split(".");
    let owner = type;
    for (let i = 0; i < path.length; i++) {
        const name = path[i];
        if (!hasOwn(placeholders, owner)) return undefined;
        const commands = placeholders[owner]?.commands;
        if (!commands || !hasOwn(commands, name)) return undefined;
        const getter = commands[name];
        if (!getter?.return_type || Object.keys(getter.arguments ?? {}).length) return undefined;
        if (i === path.length - 1) {
            if (getter.return_type !== "int") return undefined;
            if (owner === "DBNation" && name === "getposition") return "alliance-position";
            return hasOwn(identifiers, owner) && identifiers[owner]?.includes(name) ? "identifier" : undefined;
        }
        owner = getter.return_type;
    }
    return undefined;
}

export function createPlaceholderSemanticCell(semantic: Semantic, value: JSONValue): TableCellModel {
    const align = semantic === "identifier" ? "end" : "start";
    if (value == null) {
        return createTableCellModel({ view: { kind: "empty" }, sortValue: null, filterText: "-", exportText: "-", inspectText: "", copyText: "-", align });
    }
    const raw = typeof value === "object" ? JSON.stringify(value) : String(value);
    const scalar = typeof value === "number" || typeof value === "string" || typeof value === "boolean" ? value : undefined;
    const validNumber = typeof value === "number" && Number.isFinite(value);
    const label = semantic === "alliance-position" && validNumber
        ? alliancePositionLabel(value) ?? `Unknown (${raw})`
        : raw;
    return createTableCellModel({
        view: semantic === "identifier" && validNumber
            ? { kind: "number", text: raw, value }
            : { kind: "text", text: label },
        sortValue: scalar,
        filterText: label === raw ? raw : `${label} ${raw}`,
        exportText: raw, inspectText: raw, copyText: raw, align,
    });
}
