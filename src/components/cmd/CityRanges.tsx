import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import CommandTextInput from "./field/CommandTextInput";
import { acceptedParsedInput, handleParsedInputPaste, rejectedParsedInput, useParsedInputFeedback } from "./field/parsedInputFeedback";
import FieldMessage from "./field/FieldMessage";
import { parseCityRangePairs, serializeCityRangePairs, type CityRangePair } from "./cityRangesValue";

type DraftPair = [string, string];
const toDraft = (ranges: CityRangePair[]): DraftPair[] => ranges.map(([min, max]) => [min === null ? "" : String(min), max === null ? "" : String(max)]);
const toPair = ([min, max]: DraftPair): CityRangePair => [
    /^\d+$/.test(min) ? Number(min) : null,
    !max ? null : /^\d+$/.test(max) ? Number(max) : NaN,
];

export default function CityRanges({ argName, initialValue, setOutputValue, compact, fixedMinimum }: {
    argName: string;
    initialValue: string;
    compact?: boolean;
    setOutputValue: (name: string, value: string) => void;
    /** Replacing a policy row changes its upper bound, not its stored key. */
    fixedMinimum?: number;
}) {
    const parse = useCallback((raw: string) => {
        const parsed = parseCityRangePairs(raw);
        if (!parsed || (fixedMinimum !== undefined && (parsed.length !== 1 || parsed[0][0] !== fixedMinimum))) {
            return rejectedParsedInput<DraftPair[]>([[fixedMinimum === undefined ? "" : String(fixedMinimum), ""]],
                fixedMinimum === undefined ? "Enter city ranges like c5, c10-20 or c21+." : `Use minimum c${fixedMinimum}.`);
        }
        return acceptedParsedInput(toDraft(parsed));
    }, [fixedMinimum]);
    const { initialResult, parseError, clearParseError, applyParsedResult } = useParsedInputFeedback(initialValue, parse);
    const [ranges, setRanges] = useState<DraftPair[]>(initialResult.value);
    const emitted = useRef(initialValue);
    useEffect(() => {
        if (initialValue !== emitted.current) {
            emitted.current = initialValue;
            setRanges(initialResult.value);
        }
    }, [initialValue, initialResult.value]);

    const sync = useCallback((next: DraftPair[]) => {
        clearParseError();
        setRanges(next);
        emitted.current = serializeCityRangePairs(next.map(toPair));
        setOutputValue(argName, emitted.current);
    }, [argName, clearParseError, setOutputValue]);

    const update = (index: number, side: 0 | 1, raw: string) => {
        sync(ranges.map((range, i): DraftPair => i !== index ? range : side === 0 ? [raw, range[1]] : [range[0], raw]));
    };
    const handlePasteCapture = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
        handleParsedInputPaste(event, { parse, applyParsedResult, onAccept: sync });
    }, [parse, applyParsedResult, sync]);

    const serialized = serializeCityRangePairs(ranges.map(toPair));
    const badRange = ranges.some(([min, max]) => Boolean(min || max) && !serializeCityRangePairs([toPair([min, max])]));
    const inputClass = compact ? "h-6 w-14 text-xs" : "h-7 w-16 text-[13px]";
    return <div className="space-y-1" onPasteCapture={handlePasteCapture}>
        {ranges.map(([min, max], index) => <div key={index} className="flex items-center gap-1.5">
            {fixedMinimum === undefined ? <><span className="text-xs text-muted-foreground">c</span>
                <CommandTextInput inputMode="numeric" aria-label={`Minimum cities ${index + 1}`} value={min} placeholder="1"
                    className={inputClass} onChange={e => update(index, 0, e.currentTarget.value)} /></>
                : <span className="text-sm tabular-nums font-medium">c{fixedMinimum}</span>}
            <span className="text-xs text-muted-foreground">–</span>
            <CommandTextInput inputMode="numeric" aria-label={`Maximum cities ${index + 1}`} value={max} placeholder="+"
                className={inputClass} onChange={e => update(index, 1, e.currentTarget.value)} />
            {ranges.length > 1 && <Button type="button" size="iconSm" variant="ghost" aria-label={`Remove city range ${index + 1}`}
                onClick={() => sync(ranges.filter((_, i) => i !== index))}><X className="size-3.5" /></Button>}
        </div>)}
        {fixedMinimum === undefined && <Button size="sm" variant="ghost" type="button" onClick={() => sync([...ranges, ["", ""]])}
            disabled={!serialized}><Plus className="size-3.5" /> Add range</Button>}
        <FieldMessage error={parseError || (badRange ? "Use valid city counts, with maximum at least the minimum." : undefined)} compact={compact} />
    </div>;
}
