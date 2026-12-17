import React, { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileText, ExternalLink } from "lucide-react";
import { bulkTransferSummary, matchedTransferFrames, readBulkTransferResults, redundantTransferSummary } from "@/components/cmd/bulkTransferResult";
import Timestamp, { DiscordTimestamp } from "./timestamp";
import { formatDiscordTimestamp, isDiscordTimestampStyle, type DiscordTimestampStyle } from "@/lib/discordTimestamp";
import { downloadTextFile } from "@/utils/delimitedExport";
import '@/pages/command/discord.css';
import type { ShowDialogFn } from "@/lib/dialog";
import { Button } from './button';
import { BlockCopyButton } from './block-copy-button';
import { ButtonInfoCmd, ButtonInfoHref } from "../../lib/internaltypes";
import { ThemedChart } from "../../pages/graphs/SimpleChart";
import { Link } from "react-router-dom";
import {
    canRenderPlainTextContent,
    createMarkupRenderContext,
    hasDiscernableMarkupContent,
    planDiscordMessage,
    planEmbedFields,
    planMarkupContent,
    type DiscordEmbed,
    type Field,
    type PlannedEmbedField,
    type PlannedMarkupContent,
} from "./markupRenderPlan";

export type { DiscordEmbed } from "./markupRenderPlan";

const BulkTransferResultPreview = React.lazy(() => import("@/components/cmd/BulkTransferResultPreview"));
const TransferWarningsPreview = React.lazy(() => import("@/components/cmd/BulkTransferResultPreview").then(module => ({ default: module.TransferWarningsPreview })));

type MarkupRendererOptions = {
    disableLinkTabStops?: boolean;
};

function applyLinkTabPolicy(html: string, options?: MarkupRendererOptions): string {
    if (!options?.disableLinkTabStops || !html.includes("<a")) {
        return html;
    }

    if (typeof document === "undefined") {
        return html.replace(/<a\b(?![^>]*\btabindex=)/gi, '<a tabindex="-1"');
    }

    const container = document.createElement("div");
    container.innerHTML = html;
    container.querySelectorAll("a").forEach((link) => {
        if (!link.hasAttribute("tabindex")) {
            link.setAttribute("tabindex", "-1");
        }
    });
    return container.innerHTML;
}

type TimestampSlot = {
    element: HTMLElement;
    seconds: number;
    style: DiscordTimestampStyle;
};

/** Keep the existing markup parser and its escaped HTML; upgrade only its
 * typed timestamp placeholders to React-managed shared inspection triggers.
 * Keyed by HTML so replacing a message also tears down its old portals. */
function InteractiveMarkup({ html, disableTabStop }: { html: string; disableTabStop?: boolean }) {
    const markupRef = useRef<HTMLSpanElement>(null);
    const [slots, setSlots] = useState<TimestampSlot[]>([]);
    const innerHTML = useMemo(() => ({ __html: html }), [html]);
    useLayoutEffect(() => {
        const found: TimestampSlot[] = [];
        markupRef.current?.querySelectorAll<HTMLElement>("[data-discord-timestamp]").forEach(element => {
            const seconds = Number(element.dataset.discordTimestamp);
            const style = element.dataset.style ?? "";
            if (!Number.isFinite(new Date(seconds * 1000).getTime()) || !isDiscordTimestampStyle(style)) return;
            element.querySelector("time[data-discord-fallback]")?.remove();
            found.push({ element, seconds, style });
        });
        setSlots(found);
    }, [html]);
    return <>
        <span ref={markupRef} dangerouslySetInnerHTML={innerHTML} />
        {slots.map(({ element, seconds, style }, index) => createPortal(
            <DiscordTimestamp seconds={seconds} style={style} disableTabStop={disableTabStop} />, element, String(index),
        ))}
    </>;
}

function renderMarkupPlan(plan: PlannedMarkupContent, options?: MarkupRendererOptions): ReactNode {
    switch (plan.kind) {
        case "empty":
            return null;
        case "text":
            return plan.text;
        case "html": {
            const html = applyLinkTabPolicy(plan.html, options);
            return html.includes("data-discord-timestamp=")
                ? <InteractiveMarkup key={html} html={html} disableTabStop={options?.disableLinkTabStops} />
                : <span dangerouslySetInnerHTML={{ __html: html }} />;
        }
        default:
            return null;
    }
}

export function canRenderPlainText(content: string): boolean {
    return canRenderPlainTextContent(content);
}

export function hasDiscernableMarkup(content: string): boolean {
    return hasDiscernableMarkupContent(content);
}

function AttachmentImage({ name, bytes }: { name: string; bytes: number[] }) {
    const [preview, setPreview] = useState<{ bytes: number[]; url: string }>();
    useEffect(() => {
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
        setPreview({ bytes, url });
        return () => URL.revokeObjectURL(url);
    }, [bytes]);
    if (preview?.bytes !== bytes) return null;
    return <figure className="min-w-0 max-w-full">
        <img className="max-w-full max-h-64 rounded-sm object-contain" src={preview.url} alt={name} />
        <a href={preview.url} download={name} className="inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground hover:underline">
            <Download className="size-3 shrink-0" aria-hidden="true" />{name}
        </a>
    </figure>;
}

export function CmdButton({ button, onCommand, disabled, decision }: {
    button: ButtonInfoCmd;
    onCommand?: (cmd: string) => void;
    disabled?: boolean;
    decision?: boolean;
}): ReactNode {
    const submit = useCallback(() => onCommand?.(button.cmd), [button.cmd, onCommand]);
    return (
        <Button type="button" variant={decision && button.cmd.trim() ? "default" : "outline"}
            size={decision ? "touch" : "sm"} className="[@media(pointer:coarse)]:min-h-9" data-label={button.label}
            disabled={disabled || !onCommand} onClick={submit}>
            {button.label}
        </Button>
    );
}

export function HrefButton({ button }: { button: ButtonInfoHref }): ReactNode {
    return (
        <Button variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-9" asChild data-label={button.label}>
            <Link to={button.href}>{button.label}</Link>
        </Button>
    );
}

export function Embed({ json, showDialog, onCommand, commandDisabled, disabledCommands = [], decision = false, compactActions = false, transferFrames }:
    {
        json: DiscordEmbed,
        showDialog: ShowDialogFn;
        onCommand?: (cmd: string) => void;
        commandDisabled?: boolean;
        disabledCommands?: string[];
        decision?: boolean;
        compactActions?: boolean;
        transferFrames?: readonly DiscordEmbed[];
    }) {
    const renderPlan = useMemo(() => planDiscordMessage(json, showDialog), [json, showDialog]);
    const transferFile = json.files?.["transfer-results.csv"];
    const hasReceipt = useMemo(() => !!transferFile && readBulkTransferResults(transferFile).length > 0, [transferFile]);
    const transferDetails = useMemo(() => transferFile && transferFrames ? matchedTransferFrames(transferFile, transferFrames).details : undefined, [transferFile, transferFrames]);
    const collapseSummary = hasReceipt && redundantTransferSummary(json.content ?? "", transferFile!);
    const shortOutput = renderPlan.content.kind === "text" && renderPlan.content.text.length <= 72 && !renderPlan.content.text.includes("\n");
    const contentClassName = renderPlan.content.kind === "html" ? "markup messageContent" : shortOutput ? "messageContent shortOutput" : "messageContent";
    const downloadFile = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
        const key = event.currentTarget.dataset.key;
        if (key === undefined) return;
        const file = json.files?.[key];
        if (file !== undefined) downloadTextFile(file, key, "application/octet-stream");
    }, [json.files]);

    const displayJsonFile = useCallback((key: string) => {
        return (
            <React.Fragment key={key}>
            {key === "errors.csv" && json.files?.[key]?.startsWith("Receiver\tStatus\tNote\tMessage") && <React.Suspense fallback={null}>
                <TransferWarningsPreview file={json.files[key]} />
            </React.Suspense>}
            {key === "Errors.txt" && typeof json.content === "string" && json.content.startsWith("P&W mail:") && json.files?.[key] &&
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border border-border px-2 py-1.5 text-xs">{json.files[key]}</pre>}
            <div className="file-item flex min-w-0 max-w-lg items-center gap-2 rounded border border-border px-2 py-1">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="file-name min-w-0 grow">{key}</span>
                <Button type="button" variant="ghost" size="sm" className="shrink-0 [@media(pointer:coarse)]:min-h-9"
                    aria-label={`Download ${key}`} data-key={key} onClick={downloadFile}>
                    <Download className="size-4" aria-hidden="true" /> Download
                </Button>
            </div>
            </React.Fragment>
        );
    }, [json.files, json.content, downloadFile]);

    return (
        <div className={compactActions && renderPlan.embeds.length === 1 && renderPlan.content.kind === "empty" && !Object.keys(json.images ?? {}).length && !Object.keys(json.files ?? {}).length && !json.tables?.length ? "msgEmbed compact-command-actions" : "msgEmbed"} id={json.id}>
            {transferFile && <React.Suspense fallback={<p className="text-sm text-muted-foreground">Loading transfer outcomes…</p>}>
                <BulkTransferResultPreview file={transferFile!} summary={json.content} details={transferDetails} />
            </React.Suspense>}
            {!collapseSummary && <div className={contentClassName}>{hasReceipt && json.content ? <MarkupRenderer content={bulkTransferSummary(json.content, transferFile!)} embed={json} showDialog={showDialog} /> : renderMarkupPlan(renderPlan.content)}</div>}
            {renderPlan.embeds.map((plannedEmbed) => {
                const embed = plannedEmbed.source;
                const footerMillis = embed.timestamp ? Date.parse(embed.timestamp) : NaN;
                const interactiveTitle = plannedEmbed.title.kind === "html" && /<a\b|data-discord-timestamp=/.test(plannedEmbed.title.html);

                return (
                <div key={plannedEmbed.key}>
                    <div className="embed markup bg-accent mb-0.5">
                        <div className="embedGrid" data-trade-price-comparison={plannedEmbed.duplicateTradeMaps ? "" : undefined} style={{ borderColor: embed.color ? `#${embed.color.toString(16).padStart(6, "0")}` : 'transparent' }}>
                            {embed.author && (
                                <div className="embedAuthor embedMargin">
                                    {embed.author.icon_url && <img className="embedAuthorIcon embedAuthorLink" src={embed.author.icon_url} alt="Author Icon" />}
                                    {embed.author.url ? (
                                        <a className="embedAuthorNameLink embedLink embedAuthorName" href={embed.author.url} target="_blank" rel="noopener noreferrer">
                                            {embed.author.name}
                                        </a>
                                    ) : (
                                        <span className="embedAuthorName">{embed.author.name}</span>
                                    )}
                                </div>
                            )}
                            {embed.title && (
                                <div className="embedTitle embedMargin">
                                    {embed.url && !interactiveTitle ? (
                                        <a className="anchor" target="_blank" href={embed.url} rel="noopener noreferrer">
                                            {renderMarkupPlan(plannedEmbed.title)}
                                        </a>
                                    ) : <>
                                        {renderMarkupPlan(plannedEmbed.title)}
                                        {embed.url && <a className="ml-1 inline-flex align-middle" target="_blank" href={embed.url} rel="noopener noreferrer" aria-label="Open title link">
                                            <ExternalLink className="size-4" aria-hidden="true" />
                                        </a>}
                                    </>}
                                </div>
                            )}
                            {embed.description && !plannedEmbed.duplicateTradeMaps && <div className="embedDescription embedMargin">{renderMarkupPlan(plannedEmbed.description)}</div>}
                            {plannedEmbed.fields.length > 0 && (
                                <EmbedFields plannedFields={plannedEmbed.fields} />
                            )}
                            {plannedEmbed.duplicateTradeMaps && <details className="embedMargin min-w-0 col-start-1 text-xs text-muted-foreground">
                                <summary className="cursor-pointer py-1 [@media(pointer:coarse)]:py-2">Price maps</summary>
                                <div className="space-y-1">
                                    {(["low", "high"] as const).map(side => <div key={side} className="flex gap-1 items-start">
                                        <span className="font-medium capitalize">{side}</span>
                                        <code className="min-w-0 flex-1 break-all text-foreground">{plannedEmbed.duplicateTradeMaps![side]}</code>
                                        <BlockCopyButton getText={() => plannedEmbed.duplicateTradeMaps![side]} variant="ghost"
                                            className="size-7 shrink-0 [@media(pointer:coarse)]:size-9" aria-label={`Copy ${side} price map`} />
                                    </div>)}
                                </div>
                            </details>}
                            {embed.image && (
                                <div className="imageWrapper embedMedia embedImage">
                                    <img className="img embedImageLink" src={embed.image.url} alt="Embed Image" />
                                </div>
                            )}
                            {embed.thumbnail && (
                                <div className="imageWrapper embedThumbnail">
                                    <img className="img embedThumbnailLink" src={embed.thumbnail.url} alt="Embed Thumbnail" />
                                </div>
                            )}
                            {(embed.footer || Number.isFinite(footerMillis)) && (
                                <div className="embedFooter embedMargin">
                                    {embed.footer?.icon_url && <img className="embedFooterIcon embedFooterLink" src={embed.footer.icon_url} alt="Footer Icon" />}
                                    <span className="embedFooterText">
                                        {embed.footer?.text}
                                        {embed.footer?.text && Number.isFinite(footerMillis) && <span className="embedFooterSeparator">•</span>}
                                        {Number.isFinite(footerMillis) && <Timestamp millis={footerMillis} displayText={formatDiscordTimestamp(footerMillis, "f")} compact wrap />}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )})}
            {Object.entries(json.images ?? {}).map(([name, bytes]) => <AttachmentImage key={name} name={name} bytes={bytes} />)}
            {Object.keys(json.files ?? {}).map(displayJsonFile)}
            {hasReceipt && (json.content || transferFrames?.length) && <details className="min-w-0 text-xs text-muted-foreground">
                <summary className="cursor-pointer py-1 [@media(pointer:coarse)]:py-2">Original transfer response</summary>
                <div className="space-y-1 text-foreground">
                    {transferFrames?.map((frame, index) => <Embed key={index} json={frame} showDialog={showDialog} commandDisabled />)}
                    {json.content && <MarkupRenderer content={json.content} embed={json} showDialog={showDialog} />}
                </div>
            </details>}
            {json.tables && json.tables.map((data, index) => (
                <ThemedChart key={index} graph={data} classes="max-w-(--breakpoint-sm)" />
            ))}
            {json.buttons && json.buttons.length > 0 && <div className={decision ? "command-decision-actions flex flex-wrap gap-2 py-2" : "flex flex-wrap gap-1 py-1"}>
                {json.buttons.map((button, index) => {
                    if ("cmd" in button) {
                        return <CmdButton key={index} button={button as ButtonInfoCmd} onCommand={onCommand} decision={decision} disabled={commandDisabled || disabledCommands.includes("*") || disabledCommands.includes((button as ButtonInfoCmd).cmd)} />;
                    }
                    return <HrefButton key={index} button={button as ButtonInfoHref} />;
                })}
            </div>}
        </div>
    );
}

const MarkupRenderer = React.memo(function MarkupRenderer({ content, embed, showDialog, disableLinkTabStops }: { content: string, embed?: DiscordEmbed, showDialog?: ShowDialogFn, disableLinkTabStops?: boolean }): ReactNode {
    const context = useMemo(() => createMarkupRenderContext({ embed, showDialog }), [embed, showDialog]);
    const plan = useMemo(() => planMarkupContent(content, context), [content, context]);
    return renderMarkupPlan(plan, { disableLinkTabStops });
});

MarkupRenderer.displayName = "MarkupRenderer";

export default MarkupRenderer;

export function EmbedFields({
    fields,
    plannedFields,
    embed,
    showDialog,
}: {
    fields?: Field[];
    plannedFields?: PlannedEmbedField[];
    embed?: DiscordEmbed;
    showDialog?: ShowDialogFn;
}): ReactNode {
    const context = useMemo(() => createMarkupRenderContext({ embed, showDialog }), [embed, showDialog]);
    const resolvedFields = useMemo(
        () => plannedFields ?? planEmbedFields(fields, context),
        [plannedFields, fields, context],
    );

    // Non-inline fields delimit inline runs. Most runs can wrap freely.
    // Equally long multiline columns are often a server-authored comparison
    // (e.g. resource / low / high); keep those adjacent, without parsing their data.
    const groups: PlannedEmbedField[][] = [];
    for (const field of resolvedFields) {
        if (field.name.kind === "empty" || field.value.kind === "empty") continue;
        const last = groups[groups.length - 1];
        if (field.inline && last?.[0].inline) last.push(field);
        else groups.push([field]);
    }

    return (
        <div className="embedFields">
            {groups.map(group => {
                const inline = group[0].inline;
                const parallel = group.length > 1 && group[0].valueLines > 1 &&
                    group.every(field => field.valueLines === group[0].valueLines);
                return <div key={group[0].key} className={inline ? "embedFieldGroup" + (parallel ? " embedFieldColumns" : "") : "embedFieldGroupFull"}>
                    {group.map(field => (
                        <div key={field.key} className={field.inline ? "embedField embedFieldInline" : "embedField"}>
                            <div className="embedFieldName">{renderMarkupPlan(field.name)}</div>
                            <div className="embedFieldValue">{renderMarkupPlan(field.value)}</div>
                        </div>
                    ))}
                </div>;
            })}
        </div>
    );
}
