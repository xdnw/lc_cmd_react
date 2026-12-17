import { useSyncExternalStore } from "react";

// The cookie is server-owned. This generation fences work initiated in this
// browser before a session transition; it is not server authorization.
let generation = 0;
let transitioning = false;
const listeners = new Set<() => void>();

export function getScopeGeneration(): number { return generation; }
export function isScopeTransitioning(): boolean { return transitioning; }

// Retained same-authority components must acquire the new request epoch for
// new work, while callbacks from an earlier render keep their old fence.
export function useScopeGeneration(): number {
    return useSyncExternalStore(subscribeScopeChange, getScopeGeneration, getScopeGeneration);
}

export function assertScopeGeneration(expected: number): void {
    if (expected !== generation || transitioning) {
        throw new Error("The account or server changed. Return to the activity and review your action.");
    }
}

export function subscribeScopeChange(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function notify() { for (const listener of listeners) listener(); }

export function beginScopeTransition(): number {
    if (transitioning) throw new Error("An account or server change is already in progress.");
    transitioning = true;
    generation++;
    notify();
    return generation;
}

export function finishScopeTransition(expected: number): void {
    if (expected !== generation) return;
    transitioning = false;
    notify();
}

// Explicitly reviewed DB-only/global operations. Every other endpoint is
// scoped by default, including generic tables, options and view commands.
const independentEndpoints = new Set([
    "tradepricebydayjson", "globalstats", "blitzrules",
    "current_treaties", "treaty_changes", "orbisstatbyday",
    "tradevolumebyday", "tradetotalbyday", "trademarginbyday",
    "tradepricebyday", "radiationbyturn", "recruitmentranking",
]);

export function isIndependentEndpoint(name: string): boolean {
    return independentEndpoints.has(name.toLowerCase());
}
