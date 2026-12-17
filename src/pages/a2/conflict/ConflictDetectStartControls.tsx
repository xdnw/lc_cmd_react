import Loading from "@/components/ui/loading";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDialog } from "@/components/layout/DialogContext";
import type { WebConflictStartDetection } from "@/lib/apitypes.d.ts";
import { DETECTCONFLICTSTART } from "@/lib/endpoints";
import { singleQueryOptions } from "@/lib/queries";
import { assertScopeGeneration, getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { cn } from "@/lib/utils";
import type { ConflictRow } from "@/pages/a2/conflict/conflictTableSchema";
import { formatTurnsToDate } from "@/utils/StringUtil";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

function normalizeAllowance(rawValue: string): string {
    const parsed = Number.parseInt(rawValue, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
        return "0";
    }
    return String(parsed);
}

function toTurnAllowance(rawValue: string): number {
    return Number.parseInt(normalizeAllowance(rawValue), 10);
}

function turnLabel(turn: number): string {
    return `${formatTurnsToDate(turn)} (T${turn})`;
}

type DetectStartSubject = Pick<ConflictRow, "name" | "start" | "c1Name" | "c2Name"> & { id: string | number };

type ConflictDetectStartDialogProps = {
    row: DetectStartSubject;
    initialTurnAllowance: number;
    onApplied: () => void;
    onChooseCandidate?: (turn: number) => void;
};

export function ConflictDetectStartDialog({
    row,
    initialTurnAllowance,
    onApplied,
    onChooseCandidate,
}: ConflictDetectStartDialogProps) {
    const queryClient = useQueryClient();
    const scope = useScopeGeneration();
    const [turnAllowance, setTurnAllowance] = useState(String(Math.max(0, initialTurnAllowance)));
    const [preview, setPreview] = useState<WebConflictStartDetection | null>(null);
    const [selectedTurn, setSelectedTurn] = useState<number | null>(null);
    const [appliedTurn, setAppliedTurn] = useState<number | null>(null);

    const detectMutation = useMutation({
        mutationFn: async ({ allowance, generation }: { allowance: number; generation: number }) => {
            assertScopeGeneration(generation);
            const result = await queryClient.fetchQuery(singleQueryOptions(DETECTCONFLICTSTART.endpoint, {
                conflict: String(row.id),
                turn_allowance: String(Math.max(0, allowance)),
            }, 0, 10));
            const data = result.data;
            if (data?.conflictId !== String(row.id)) {
                throw new Error("Start detection did not return a preview for this conflict.");
            }
            return data;
        },
        onSuccess: (data, variables) => {
            if (variables.generation !== getScopeGeneration() || isScopeTransitioning()) return;
            setPreview(data);
            setSelectedTurn(data.candidates?.[0]?.turn ?? null);
            setAppliedTurn(null);
        },
    });

    const applyMutation = useMutation({
        mutationFn: ({ turn, generation }: { turn: number; generation: number }) => {
            assertScopeGeneration(generation);
            if (onChooseCandidate || !preview?.token) {
                throw new Error("No preview token is available. Detect again.");
            }
            return queryClient.fetchQuery(singleQueryOptions(DETECTCONFLICTSTART.endpoint, {
                conflict: String(row.id),
                force: "true",
                token: preview.token,
                candidate_turn: String(turn),
            }, 0, 10));
        },
        onSuccess: async (result, variables) => {
            if (variables.generation !== getScopeGeneration() || isScopeTransitioning()) return;
            const data = (result.data ?? null) as WebConflictStartDetection | null;
            setAppliedTurn(data?.appliedStartTurn ?? selectedTurn);
            await onApplied();
        },
    });

    const rerunDetection = useCallback(() => {
        if (scope !== getScopeGeneration() || isScopeTransitioning()) return;
        detectMutation.mutate({ allowance: toTurnAllowance(turnAllowance), generation: scope });
    }, [detectMutation, turnAllowance, scope]);

    useEffect(() => {
        if (scope !== getScopeGeneration() || isScopeTransitioning()) return;
        detectMutation.mutate({ allowance: Math.max(0, initialTurnAllowance), generation: scope });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialTurnAllowance, row.id]);

    const candidates = preview?.candidates ?? [];
    const selectedCandidate = useMemo(() => {
        if (selectedTurn == null) return null;
        return candidates.find((candidate) => candidate.turn === selectedTurn) ?? null;
    }, [candidates, selectedTurn]);

    const detectError = detectMutation.error ? String(detectMutation.error) : null;
    const applyError = applyMutation.error ? String(applyMutation.error) : null;
    const currentStartLabel = turnLabel(preview?.currentStartTurn ?? row.start);
    const searchedFromLabel = preview ? turnLabel(preview.searchedFromTurn) : null;

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-3 text-sm">
            <div className="space-y-2">
                <p className="text-muted-foreground">
                    Finds nearby qualifying turns where at least three distinct attacker nations on one coalition
                    declared onto the opposing coalition. The preview shows declaration totals and per-alliance sums.
                </p>
                <div className="flex flex-wrap items-end gap-2">
                    <label className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
                        <span>Turn allowance</span>
                        <Input
                            type="number"
                            min={0}
                            step={1}
                            value={turnAllowance}
                            onChange={(event) => setTurnAllowance(normalizeAllowance(event.target.value))}
                            className="h-7 w-20"
                        />
                    </label>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={rerunDetection}
                        disabled={detectMutation.isPending || applyMutation.isPending}
                    >
                        {detectMutation.isPending ? "Detecting..." : "Re-run"}
                    </Button>
                </div>
            </div>

            <div className="grid gap-2 rounded-md border border-border/60 bg-muted/20 p-3 sm:grid-cols-2">
                <div>
                    <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Current start</div>
                    <div className="font-medium">{currentStartLabel}</div>
                </div>
                <div>
                    <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Searched from</div>
                    <div className="font-medium">{searchedFromLabel ?? "..."}</div>
                </div>
            </div>

            {detectMutation.isPending && !preview ? (
                <div className="flex min-h-32 items-center justify-center rounded-md border border-dashed border-border/70">
                    <Loading size={4} variant="ripple" />
                </div>
            ) : null}

            {detectError ? (
                <div className="rounded-md border border-red-400/50 bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-300">
                    {detectError}
                </div>
            ) : null}

            {!detectMutation.isPending && preview && candidates.length === 0 ? (
                <div className="rounded-md border border-border/60 bg-background px-3 py-3">
                    No qualifying turns were found. The current threshold is three distinct attacker nations on one
                    coalition in the same turn.
                </div>
            ) : null}

            {candidates.length > 0 ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                    <Tabs value={String(selectedTurn ?? candidates[0].turn)} onValueChange={(value) => setSelectedTurn(Number(value))}>
                        <TabsList className="h-auto max-w-full flex-wrap justify-start gap-1 p-1">
                            {candidates.map((candidate) => (
                                <TabsTrigger key={candidate.turn} value={String(candidate.turn)} className="px-2 py-1 text-xs">
                                    {turnLabel(candidate.turn)}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>

                    {selectedCandidate ? (
                        <div className="space-y-3 rounded-md border border-border/60 bg-background p-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline">{selectedCandidate.totalDeclarations} declarations</Badge>
                                <Badge variant="outline">{row.c1Name}: {selectedCandidate.coal1Nations} nations</Badge>
                                <Badge variant="outline">{row.c2Name}: {selectedCandidate.coal2Nations} nations</Badge>
                            </div>

                            <div className="grid gap-3 md:grid-cols-2">
                                <AllianceBreakdownSection
                                    title={row.c1Name}
                                    declarations={selectedCandidate.coal1Declarations}
                                    nations={selectedCandidate.coal1Nations}
                                    alliances={selectedCandidate.coal1Alliances}
                                />
                                <AllianceBreakdownSection
                                    title={row.c2Name}
                                    declarations={selectedCandidate.coal2Declarations}
                                    nations={selectedCandidate.coal2Nations}
                                    alliances={selectedCandidate.coal2Alliances}
                                />
                            </div>
                        </div>
                    ) : null}
                </div>
            ) : null}

            {appliedTurn != null ? (
                <div className="rounded-md border border-emerald-400/50 bg-emerald-500/10 px-3 py-2 text-emerald-800 dark:text-emerald-200">
                    Applied start turn {appliedTurn} ({turnLabel(appliedTurn)}).
                </div>
            ) : null}

            {applyError ? (
                <div className="rounded-md border border-red-400/50 bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-300">
                    {applyError}
                </div>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-border/60 pt-3">
                <Button
                    size="sm"
                    disabled={selectedTurn == null || !preview?.token || scope !== getScopeGeneration() || applyMutation.isPending || detectMutation.isPending || Boolean(detectError) || appliedTurn != null}
                    onClick={() => {
                        if (selectedTurn != null) {
                            if (scope !== getScopeGeneration() || isScopeTransitioning()) return;
                            if (onChooseCandidate) onChooseCandidate(selectedTurn);
                            else applyMutation.mutate({ turn: selectedTurn, generation: scope });
                        }
                    }}
                >
                    {onChooseCandidate ? "Use start date" : applyMutation.isPending ? "Applying..." : "Confirm start"}
                </Button>
            </div>
        </div>
    );
}

function AllianceBreakdownSection({
    title,
    declarations,
    nations,
    alliances,
}: {
    title: string;
    declarations: number;
    nations: number;
    alliances: WebConflictStartDetection["candidates"][number]["coal1Alliances"];
}) {
    return (
        <section className="space-y-2 rounded-md border border-border/60 bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium">{title}</div>
                <div className="text-xs text-muted-foreground">
                    {declarations} declarations from {nations} nations
                </div>
            </div>
            {alliances.length === 0 ? (
                <div className="text-sm text-muted-foreground">No declarations from this coalition on the selected turn.</div>
            ) : (
                <div className="space-y-1.5">
                    {alliances.map((alliance) => (
                        <div
                            key={`${title}-${alliance.allianceId}`}
                            className={cn(
                                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-border/50 bg-background px-2 py-1.5"
                            )}
                        >
                            <div className="truncate font-medium">
                                {alliance.allianceName?.trim() || `AA ${alliance.allianceId}`}
                            </div>
                            <div className="text-xs text-muted-foreground">
                                {alliance.declarations} decl / {alliance.nations} nations
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}

export default function ConflictDetectStartLauncher({
    row,
    disabled,
    onApplied,
}: {
    row: ConflictRow;
    disabled: boolean;
    onApplied: () => void;
}) {
    const { showDialog } = useDialog();
    const [turnAllowance, setTurnAllowance] = useState("0");

    const openDialog = useCallback(() => {
        showDialog(
            `Detect Start: ${row.name}`,
            <ConflictDetectStartDialog
                row={row}
                initialTurnAllowance={toTurnAllowance(turnAllowance)}
                onApplied={onApplied}
            />,
            { openInNewTab: true, focusNewTab: true, replaceActive: false },
        );
    }, [onApplied, row, showDialog, turnAllowance]);

    return (
        <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={openDialog} disabled={disabled}>
                Detect start
            </Button>
            <Input
                type="number"
                min={0}
                step={1}
                value={turnAllowance}
                onChange={(event) => setTurnAllowance(normalizeAllowance(event.target.value))}
                className="h-7 w-16"
                disabled={disabled}
                aria-label="Turn allowance"
            />
        </div>
    );
}
