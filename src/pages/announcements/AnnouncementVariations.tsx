import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

// Keep one draft in Locutus's own replacement grammar. Toggling the editor
// does not serialize or rewrite it; only deliberate edits change the draft.
export function variationRows(raw: string): string[][] {
    return raw.split(/\r\n|\r|\n|(?<!\\\\)\\n|\\\\n/).map(line => line.split("|"));
}

export function addVariationPhrase(raw: string, phrase: string): string {
    if (!phrase.trim() || /[|\r\n]|\\n/.test(phrase)) return raw;
    const rows = variationRows(raw);
    if (rows.some(row => row[0] === phrase)) return raw;
    const empty = rows.findIndex(row => row.every(field => !field));
    if (empty !== -1) return rows.map((row, i) => i === empty ? phrase + "|" : row.join("|")).join("\n");
    return raw + "\n" + phrase + "|";
}

export function hasVariationDraft(raw: string): boolean {
    return variationRows(raw).some(row => row[0]?.trim() && row.slice(1).some(alt => alt.length > 0));
}

export default function AnnouncementVariations({ value, onChange, message, rawMode, setRawMode }: {
    value: string; onChange: (value: string) => void; message: string;
    rawMode: boolean; setRawMode: (raw: boolean) => void;
}) {
    const [syntaxError, setSyntaxError] = useState(false);
    const rows = variationRows(value);
    function editRow(index: number, row: string[]) {
        onChange(rows.map((old, i) => i === index ? row.join("|") : old.join("|")).join("\n"));
    }
    function editField(index: number, col: number, text: string) {
        if (/[|\r\n]|\\n/.test(text)) { setSyntaxError(true); return; }
        setSyntaxError(false);
        const row = [...rows[index]];
        row[col] = text;
        editRow(index, row);
    }
    return <div className="space-y-2" aria-label="Personalized variations" role="group">
        <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="text-sm font-medium">Personalized variations</h3>
            <Button size="sm" variant="ghost" type="button" className="pointer-coarse:min-h-9" aria-pressed={rawMode} onClick={() => {
                setSyntaxError(false); setRawMode(!rawMode);
            }}>{rawMode ? "Phrase editor" : "Raw syntax"}</Button>
        </div>
        {!rawMode && !value.trim() && <p className="text-xs text-muted-foreground">Use alternate wording to give each recipient a distinct version.</p>}
        {rawMode ? <label className="block">
            <span className="sr-only">Replacement syntax</span>
            <Textarea value={value} onChange={event => onChange(event.target.value)}
                className="min-h-20 resize-y rounded-md font-mono text-xs" placeholder={"review|check|look over\nby Friday|before Friday"} />
            <span className="text-xs text-muted-foreground">One phrase and its alternatives separated by | per line.</span>
        </label> : <>
            <div className="space-y-2">
                {rows.map((row, index) => {
                    const phrase = row[0] ?? "";
                    const alternatives = row.length > 1 ? row.slice(1) : [""];
                    return <div key={index} className="space-y-1.5 rounded-md border border-border/80 p-2">
                        <div className="flex items-center gap-1">
                            <label className="min-w-0 flex-1">
                                <span className="sr-only">Phrase {index + 1}</span>
                                <Input value={phrase} onChange={event => editField(index, 0, event.target.value)}
                                    placeholder="Phrase in message" className="font-medium" />
                            </label>
                            <Button type="button" size="icon" variant="ghost" className="pointer-coarse:size-9" aria-label={`Remove phrase ${index + 1}`}
                                disabled={rows.length === 1 && !value} onClick={() => onChange(rows.filter((_, i) => i !== index).map(row => row.join("|")).join("\n"))}>
                                <X className="size-3.5" />
                            </Button>
                        </div>
                        {phrase && !message.includes(phrase) && <p className="text-xs text-destructive">Phrase not found in message.</p>}
                        <div className="ml-2 space-y-1 border-l-2 border-primary/30 pl-3">
                            {alternatives.map((alternative, altIndex) => <div key={altIndex} className="flex items-center gap-1">
                                <label className="min-w-0 flex-1">
                                    <span className="sr-only">Alternative {altIndex + 1} for phrase {index + 1}</span>
                                    <Input value={alternative} placeholder={altIndex === 0 ? "Alternative wording" : "Another alternative"}
                                        onChange={event => editField(index, altIndex + 1, event.target.value)} />
                                </label>
                                {alternatives.length > 1 && <Button variant="ghost" size="icon" type="button" className="pointer-coarse:size-9"
                                    aria-label={`Remove alternative ${altIndex + 1} for phrase ${index + 1}`}
                                    onClick={() => editRow(index, [phrase, ...alternatives.filter((_, i) => i !== altIndex)])}>
                                    <X className="size-3.5" />
                                </Button>}
                            </div>)}
                            <Button variant="ghost" size="sm" type="button" onClick={() => editRow(index, [phrase, ...alternatives, ""])}
                                className="text-muted-foreground pointer-coarse:min-h-9"><Plus className="size-3.5" /> Alternative</Button>
                        </div>
                    </div>;
                })}
            </div>
            {syntaxError && <p role="alert" className="text-xs text-destructive">Use raw syntax for pipe or line separators.</p>}
            <Button size="sm" variant="outline" type="button" className="pointer-coarse:min-h-9" disabled={rows.some(row => row.every(field => !field))} onClick={() => onChange(value + "\n|")}>
                <Plus className="size-3.5" /> Phrase
            </Button>
        </>}
    </div>;
}
