import { commafy, formatDuration, formatSi, formatTimeRelative, formatTurnsToDate, split } from "../../utils/StringUtil";
import React, { ReactNode, Suspense, lazy } from "react";
import { WebGraph } from "../../lib/apitypes.js";
import { COMMANDS } from "@/lib/commands";
import Color from "../renderer/Color.js";
import { ObjectColumnRender } from "@/pages/custom_table/DataTable.js";
import { JSONValue } from "@/lib/internaltypes.js";
import { Link } from "react-router-dom";
import { LAYOUT_RENDERER_CONFIGS } from "@/lib/layoutRenderers";
import { formatResourceMapText } from "./resourceMap";

const LazySimpleChart = lazy(() => import("../../pages/graphs/SimpleChart.js"));
const LazySanitizedHtml = lazy(() => import("./SanitizedHtml"));

type CommandOptionName = keyof typeof COMMANDS.options & string;
type LayoutRendererType = keyof typeof LAYOUT_RENDERER_CONFIGS & string;

const CORE_RENDERERS = {
    money: { display: money, cellKind: "money" },
    comma: { display: formatSi, cellKind: "number" },
    color: { display: color },
    time: { display: time, cellKind: "date-sec" },
    time_ms: { display: time_ms, cellKind: "date-ms" },
    diff_ms: { display: diff_ms, cellKind: "date-ms" },
    duration_min: { display: duration_min, cellKind: "number" },
    normal: { display: autoMarkdown, cellKind: "markdown" },
    text: undefined,
    json: { display: json },
    graph: { display: graph as unknown as (value: JSONValue) => ReactNode, isHtml: true },
    html: { display: html },
    duration_day: { display: duration_day, cellKind: "number" },
    percent_100: { display: percent_100, cellKind: "number" },
    percent: { display: percent, cellKind: "number" },
    duration_ms: { display: duration_ms, cellKind: "number" },
    numeric_map: { display: numericMap },
    resource_map: { display: resourceMap },
    turn_to_date: { display: formatTurnsToDate, cellKind: "number" },
} as const satisfies Record<string, ObjectColumnRender | undefined>;

export type NamedRendererType = keyof typeof CORE_RENDERERS | LayoutRendererType;
export type EnumRendererType = `enum:${CommandOptionName}`;
export type RendererType = NamedRendererType | EnumRendererType;

const layoutRenderers = LAYOUT_RENDERER_CONFIGS;

export const RENDERERS = {
    ...CORE_RENDERERS,
    ...layoutRenderers,
} satisfies Record<NamedRendererType, ObjectColumnRender | undefined>;

const namedRendererTypes = new Set<string>(Object.keys(RENDERERS));
const commandOptionNames = new Set<string>(Object.keys(COMMANDS.options));
const warnedInvalidRendererTypes = new Set<string>();

function isCommandOptionName(value: string): value is CommandOptionName {
    return commandOptionNames.has(value);
}

export function isNamedRendererType(type: string): type is NamedRendererType {
    return namedRendererTypes.has(type);
}

export function isEnumRendererType(type: string): type is EnumRendererType {
    return type.startsWith("enum:") && isCommandOptionName(type.slice(5));
}

export function isRendererType(type: string): type is RendererType {
    return isNamedRendererType(type) || isEnumRendererType(type);
}

function warnInvalidRendererType(type: string): void {
    if (!import.meta.env.DEV || warnedInvalidRendererTypes.has(type)) {
        return;
    }

    warnedInvalidRendererTypes.add(type);
    console.warn(`Unknown renderer type \"${type}\" received from table data; falling back to default text rendering.`);
}

export function parseRendererType(type: string | null | undefined): RendererType | undefined {
    if (!type) {
        return undefined;
    }

    if (isRendererType(type)) {
        return type;
    }

    warnInvalidRendererType(type);
    return undefined;
}

export function getRendererFromUnknown(type: string | null | undefined): ObjectColumnRender | undefined {
    const parsed = parseRendererType(type);
    return parsed ? getRenderer(parsed) : undefined;
}

export function percent_100(value: number): string {
    if (value === null || value === undefined) return "N/A";
    console.log(value);
    return (value).toFixed(2) + "%";
}

export function percent(value: number): string {
    if (value === null || value === undefined) return "N/A";
    try {
        console.log(value);
        return (value * 100).toFixed(2) + "%";
    } catch (e) {
        console.error(e);
        return "N/A2";
    }
}

export function diff_ms(t: number): string {
    return formatTimeRelative(t, 5);
}

export function duration_day(days: number): string {
    if (days === null || days === undefined) return "N/A";
    const seconds = days * 24 * 60 * 60;
    if (seconds == 0) return '0s';
    return formatDuration(seconds, 3);
}

export function duration_ms(ms: number): string {
    if (ms === null || ms === undefined) return "N/A";
    const seconds = ms / 1000;
    if (seconds == 0) return '0s';
    return formatDuration(seconds, 3);
}

export function duration_min(minutes: number): string {
    if (minutes === null || minutes === undefined) return "N/A";
    const seconds = minutes * 60;
    if (seconds == 0) return '0s';
    return formatDuration(seconds, 3);
}

export function html(value: string): ReactNode {
    return (
        <Suspense fallback={<span>{value ?? ""}</span>}>
            <LazySanitizedHtml value={value ?? ""} />
        </Suspense>
    );
}

export function isHtmlRenderer(type: ObjectColumnRender): boolean {
    return (type.display as unknown as { isHtml?: boolean }).isHtml ?? false;
}

export function graph(value: WebGraph): ReactNode {
    return (
        <Suspense fallback={<span>Loading graph...</span>}>
            <LazySimpleChart graph={value} type={"LINE"} theme="light"
                hideLegend={true}
                hideDots={true}
                minHeight="40px"
                maxHeight="50px"
            />
        </Suspense>
    );
}

export function autoMarkdown(value: string): ReactNode {
    if (!value) return value;
    value = value.toString();
    const openBracketIndex = value.indexOf("[");
    if (openBracketIndex !== 0) {
        // if first char is =
        if (value[0] === "=" && value.startsWith("=HYPERLINK(")) {
            const closeParenIndex = value.indexOf(")", 11);
            const remaining = value.slice(11, closeParenIndex);
            if (closeParenIndex === value.length - 1) {
                const s2 = split(remaining, ",");
                if (s2.length === 2) {
                    return `<a href="${s2[0].trim().replace(/^"|"$/g, '')}">${s2[1].trim().replace(/^"|"$/g, '')}</a>`;
                }
            }
        }
        return value;
    }

    const closeBracketIndex = value.indexOf("]", openBracketIndex);
    if (closeBracketIndex <= openBracketIndex) return value;

    const openParenIndex = value.indexOf("(", closeBracketIndex);
    if (openParenIndex !== closeBracketIndex + 1) return value;

    const closeParenIndex = value.indexOf(")", openParenIndex);
    if (closeParenIndex !== value.length - 1) return value;

    let url = value.slice(openParenIndex + 1, closeParenIndex);
    if (url.startsWith("<") && url.endsWith(">")) {
        url = url.slice(1, -1);
    }
    const text = value.slice(openBracketIndex + 1, closeBracketIndex);
    return <Link to={url}>{text}</Link>;
}

export function json(value: { [key: string]: (string | number) } | (string | number)[]): string {
    const roundedValue = Array.isArray(value)
        ? value.map(v => Number.isFinite(v) ? Math.round(v as number * 100) / 100 : v)
        : Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, Number.isFinite(v) ? Math.round(v as number * 100) / 100 : v])
        );
    return JSON.stringify(roundedValue);
}

export function getRenderer(type: RendererType): ObjectColumnRender | undefined;
export function getRenderer(type: string): ObjectColumnRender | undefined;
export function getRenderer(type: string): ObjectColumnRender | undefined {
    if (!type) return undefined;
    if (type.startsWith("enum:")) {
        const enumType = type.slice(5);
        if (!isCommandOptionName(enumType)) {
            throw new Error(`Failed to get options for enum type ${enumType}. Valid options: (${Object.keys(COMMANDS.options).join(", ")})`);
        }
        try {
            const optionConfig = COMMANDS.options[enumType];
            if (!optionConfig || typeof optionConfig === "string" || !("options" in optionConfig)) {
                throw new Error(`Unknown enum type ${enumType}`);
            }
            const options = optionConfig.options ?? [];
            return {
                display: (value: string | number | boolean | number[]) => options[value as number],
                isEnum: true,
                cellKind: "badge",
                options: options,
            };
        } catch (e) {
            throw new Error(`Failed to get options for enum type ${enumType}. Valid options: (${Object.keys(COMMANDS.options).join(", ")})`);
        }
    }

    return isNamedRendererType(type) ? (RENDERERS[type] ?? RENDERERS.text) : RENDERERS.text;
}

export function time(t: number): string {
    const date = new Date(t * 1000);
    return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
}

export function time_ms(t: number): string {
    const date = new Date(t);
    return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
}

export function money(f: number): string {
    return "$" + commafy(f);
}

export function color(colorId: number): ReactNode {
    return <Color colorId={colorId} />;
}

export function numericMap(value: { [key: string]: number } | string): string {
    if (!value) return "{}";
    if (typeof value === "string") {
        value = JSON.parse(value) as { [key: string]: number };
    }
    const entries = Object.entries(value).map(([k, v]) => {
        return `${k}:${commafy((v))}`;
    });
    return `{${entries.join(",")}}`;
}

export function resourceMap(value: JSONValue): string {
    return formatResourceMapText(value);
}