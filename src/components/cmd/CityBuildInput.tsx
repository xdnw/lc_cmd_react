import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";

import { useSyncedState } from "@/utils/StateUtil";
import { Button } from "../ui/button";
import { BlockCopyButton } from "../ui/block-copy-button";
import { summarizeCollectionNotices, type CollectionNotice } from "./collectionInputNormalization";
import {
    CITY_BUILD_GROUPS,
    type CityBuildModifier,
    cityBuildImprovementCount,
    exportCityBuildJson,
    formatCityBuildCityId,
    normalizeCityBuildModifiers,
    parseCityBuildInput,
    parseCityBuildCityInput,
    serializeParsedCityBuildValue,
} from "./cityBuildInputUtils";
import CommandTextInput from "./field/CommandTextInput";
import FieldMessage from "./field/FieldMessage";
import type { CommandInputDisplayMode } from "./field/fieldTypes";
import { isCompactMode } from "./field/fieldTypes";
import "./buildContinuation.css";

export default function CityBuildInput({
    argName, initialValue, setOutputValue, displayMode, allowCityReference = true, comparison, toolbar,
}: {
    argName: string;
    initialValue: string;
    setOutputValue: (name: string, value: string) => void;
    displayMode?: CommandInputDisplayMode;
    allowCityReference?: boolean;
    comparison?: string;
    toolbar?: ReactNode;
}) {
    const compact = isCompactMode(displayMode);
    const initialParsed = useMemo(() => parseCityBuildInput(initialValue), [initialValue]);
    const initialCityText = initialParsed.error && !initialValue?.includes("{") ? initialValue ?? "" : formatCityBuildCityId(initialParsed.cityId);
    const [cityText, setCityText] = useState(initialCityText);
    const lastEmitted = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (initialValue !== lastEmitted.current) setCityText(initialCityText);
    }, [initialValue, initialCityText]);
    const [modifiers, setModifiers] = useSyncedState(initialParsed.modifiers);
    const [notices, setNotices] = useSyncedState<CollectionNotice[]>(initialParsed.notices ?? []);
    const [showEditor, setShowEditor] = useState(initialParsed.modifiers.length > 0 || !allowCityReference);
    const [showAll, setShowAll] = useState(Boolean(initialParsed.cityId) || !initialParsed.modifiers.some(m => m.key.startsWith("imp_") && Number(m.value) > 0));
    const [touched, setTouched] = useState<Set<string>>(() => new Set());
    const [showImport, setShowImport] = useState(false);
    const [importText, setImportText] = useState(initialParsed.error ? initialValue ?? "" : "");

    const city = parseCityBuildCityInput(cityText);
    const isReference = Boolean(cityText.trim());
    const valueByKey = useMemo(() => new Map(modifiers.map(({ key, value }) => [key, value])), [modifiers]);
    const total = cityBuildImprovementCount(modifiers);
    const baseline = useMemo(() => comparison ? new Map(parseCityBuildInput(comparison).modifiers.map(({ key, value }) => [key, Number(value)])) : undefined, [comparison]);
    const { warningText, noteText } = summarizeCollectionNotices(notices);

    const commit = useCallback((nextCity: string, nextModifiers: CityBuildModifier[], extra: CollectionNotice[] = []) => {
        const normalized = normalizeCityBuildModifiers(nextModifiers);
        const parsed = parseCityBuildCityInput(nextCity);
        setCityText(nextCity);
        setModifiers(normalized.modifiers);
        setNotices([...extra, ...normalized.notices, ...(parsed.error ? [{ severity: "warning" as const, message: parsed.error }] : [])]);
        // Never keep submitting the previous city while a different, invalid ID is shown.
        // Locutus accepts some malformed city-looking strings by substring.
        // An invalid local city entry must not resolve to an unintended city.
        const output = parsed.error ? "invalid city reference" : serializeParsedCityBuildValue({
            cityId: parsed.cityId, modifiers: normalized.modifiers,
        });
        lastEmitted.current = output;
        setOutputValue(argName, output);
    }, [argName, setCityText, setModifiers, setNotices, setOutputValue]);

    const load = useCallback((text: string) => {
        const parsed = parseCityBuildInput(text);
        if (!allowCityReference && parsed.cityId) {
            setNotices([{ severity: "warning", message: "Paste a full build JSON, rather than a city reference." }]);
            return false;
        }
        if (parsed.error) {
            setNotices(parsed.notices ?? [{ severity: "warning", message: parsed.error }]);
            return false;
        }
        commit(formatCityBuildCityId(parsed.cityId), parsed.modifiers, parsed.notices);
        setShowEditor(!parsed.cityId || parsed.modifiers.length > 0);
        setShowAll(Boolean(parsed.cityId) || !parsed.modifiers.some(m => m.key.startsWith("imp_") && Number(m.value) > 0));
        setTouched(new Set());
        setShowImport(false);
        setImportText("");
        return true;
    }, [commit, setNotices, allowCityReference]);

    const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        if (target.closest("textarea") || target.closest("[data-build-count]")) return;
        const text = event.clipboardData.getData("text") || event.clipboardData.getData("text/plain");
        // Ordinary numeric editing must not be mistaken for a city/build paste.
        if (!text.trim().startsWith("{") && !text.trim().startsWith("```") && !/city\/id=\d+/i.test(text)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!load(text)) {
            setImportText(text);
            setShowImport(true);
        }
    };

    const edit = (key: string, value: string) => {
        const next = modifiers.filter(modifier => modifier.key !== key);
        if (key.startsWith("imp_")) setTouched(previous => new Set(previous).add(key));
        if (value !== "") {
            const normalized = normalizeCityBuildModifiers([{ key, value }]);
            if (!normalized.modifiers.length) {
                setNotices(normalized.notices);
                return;
            }
            next.push(normalized.modifiers[0]);
        }
        // An exported required-infra value matching its previous improvement
        // count follows the build. Preserve a deliberately different infra target.
        if (!isReference && key.startsWith("imp_") &&
            (!valueByKey.has("infra_needed") || Number(valueByKey.get("infra_needed")) === total * 50)) {
            const minimum = cityBuildImprovementCount(next) * 50;
            commit(cityText, [...next.filter(modifier => modifier.key !== "infra_needed"), { key: "infra_needed", value: String(minimum) }]);
        } else {
            commit(cityText, next);
        }
    };

    const numericField = (key: string, label: string, decimal = false) => (
        <label key={key} className="flex min-w-0 items-center justify-between gap-2 py-0.5 text-xs">
            <span className="min-w-0 flex-1">{label}</span>
            {baseline && key.startsWith("imp_") && <span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums" aria-label={`Current ${label}`}>{baseline.get(key) ?? 0}</span>}
            <CommandTextInput
                data-build-count={key}
                aria-label={label}
                type="text" inputMode={decimal ? "decimal" : "numeric"}
                value={valueByKey.get(key) ?? ""}
                placeholder={isReference ? "Keep" : key.startsWith("imp_") ? "0" : "—"}
                onChange={event => edit(key, event.target.value)}
                className={`h-7 ${baseline && key.startsWith("imp_") ? "w-12" : "w-16"} shrink-0 px-1.5 text-right text-xs tabular-nums max-sm:h-8`}
            />
        </label>
    );

    const editorOpen = showEditor || modifiers.length > 0;
    return (
        <div className="min-w-0 space-y-2" data-build-workspace={editorOpen ? "" : undefined} onPasteCapture={handlePaste}>
            <div className="flex flex-wrap items-end gap-2">
                {allowCityReference && (isReference || !editorOpen) && <label className="min-w-36 flex-1">
                    <span className="mb-1 block text-xs font-medium">City ID or link</span>
                    <CommandTextInput
                        type="text" inputMode="text" value={cityText}
                        onChange={event => {
                            // Don't silently attach an imported build to a city, or turn city overrides into a full build.
                            const text = event.target.value;
                            commit(text, Boolean(text.trim()) === isReference ? modifiers : []);
                            if (text.trim() && !isReference) setShowEditor(false);
                        }}
                        placeholder="city/id=123"
                        className={compact ? "h-8 text-xs" : undefined}
                        data-citybuild-field="city"
                    />
                </label>}
                {allowCityReference && !isReference && editorOpen && <Button type="button" size="sm" variant="ghost" onClick={() => { commit("", []); setShowEditor(false); }}>Use city instead</Button>}
                {city.cityId && <a className="inline-flex h-8 items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
                    href={`https://politicsandwar.com/city/id=${city.cityId}`} target="_blank" rel="noreferrer">
                    City <ExternalLink className="size-3" />
                </a>}
                <Button type="button" size="sm" variant="outline" onClick={() => setShowImport(value => !value)}>Paste build</Button>
                {toolbar && <div className="ml-auto flex flex-wrap items-center gap-1">{toolbar}</div>}
                {!editorOpen && <Button type="button" size="sm" variant="outline" onClick={() => { setShowEditor(true); setShowAll(true); }}>
                    {isReference ? "Modify city build" : "Create build"}
                </Button>}
            </div>
            {showImport && <div className="space-y-1.5">
                <textarea aria-label="Paste build JSON or city reference" value={importText} onChange={e => setImportText(e.target.value)}
                    placeholder='{"infra_needed": 1500, "imp_nuclearpower": 1, ...}'
                    className="min-h-20 w-full rounded-md border bg-background p-2 font-mono text-xs" />
                <div className="flex justify-end gap-1">
                    <Button type="button" size="sm" variant="ghost" onClick={() => setShowImport(false)}>Cancel</Button>
                    <Button type="button" size="sm" disabled={!importText.trim()} onClick={() => load(importText)}>Import</Button>
                </div>
            </div>}
            {editorOpen && <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium">
                        {isReference ? "City build changes" : baseline ? "Target" : "Improvement build"}
                        {!isReference && <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
                            {total} improvements · {total * 50} minimum infra
                        </span>}
                    </div>
                    <div className="flex items-center gap-1">
                        {!isReference && <Button type="button" size="sm" variant="ghost" data-build-show-all="true" onClick={() => setShowAll(value => !value)}>{showAll ? "Hide unused" : "All improvements"}</Button>}
                        {allowCityReference && !isReference && modifiers.length > 0 && <BlockCopyButton aria-label="Copy build JSON" getText={() => exportCityBuildJson(modifiers)} />}
                        {isReference && <Button type="button" size="sm" variant="ghost" onClick={() => { commit(cityText, []); setShowEditor(false); }}>Reset changes</Button>}
                    </div>
                </div>
                {isReference && modifiers.length > 0 && <p className="text-xs text-amber-600 dark:text-amber-400">Older Locutus versions may ignore city changes. Paste a full build if needed.</p>}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,165px),1fr))] gap-x-4 gap-y-1 border-b border-border/60 pb-2">
                    {numericField("infra_needed", isReference ? "Infra override" : "Required infra")}
                    {numericField("land", "Land", true)}
                    {numericField("age", "Age (days)")}
                </div>
                {!isReference && valueByKey.has("infra_needed") && Number(valueByKey.get("infra_needed")) < total * 50 && <div className="flex flex-wrap items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
                    {total * 50} infra needed for these counts.
                    <Button type="button" size="sm" variant="outline" onClick={() => edit("infra_needed", String(total * 50))}>Set required infra</Button>
                </div>}
                <div className={baseline ? "build-counts" : "grid grid-cols-[repeat(auto-fit,minmax(min(100%,195px),1fr))] items-start gap-x-4 gap-y-3"}>
                    {CITY_BUILD_GROUPS.map(group => <section key={group.label} className="min-w-0">
                        <h4 className="mb-0.5 flex justify-between gap-1 border-b border-border/60 pb-1 text-xs font-semibold text-muted-foreground"><span>{group.label}</span>{baseline && <span className="shrink-0 font-normal">Current · Target</span>}</h4>
                        {group.fields.filter(([key]) => isReference || showAll || touched.has(key) || Number(valueByKey.get(key) ?? 0) > 0 || (baseline?.get(key) ?? 0) > 0).map(([key, label]) => numericField(key, label))}
                        {!isReference && !showAll && !group.fields.some(([key]) => touched.has(key) || Number(valueByKey.get(key) ?? 0) > 0 || (baseline?.get(key) ?? 0) > 0) && <span className="text-xs text-muted-foreground">None</span>}
                    </section>)}
                </div>
            </div>}
            <FieldMessage error={warningText} compact={compact} />
            <FieldMessage note={noteText === "Ignored imp_total." ? undefined : noteText} compact={compact} />
        </div>
    );
}
