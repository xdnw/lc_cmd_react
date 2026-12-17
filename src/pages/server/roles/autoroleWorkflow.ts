import { useRef, useState } from "react";
import { AUTOROLE, AUTOROLEALL } from "@/lib/endpoints";
import { submitEndpoint } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import type { AutoRoleBulkResult, AutoRoleMemberResult, AutoRoleResult } from "@/lib/apitypes";

export type AutoroleScope = "member" | "guild";
export type Review<T> = { generation: number; target: string; preview?: T; applied?: T; error?: string; uncertain?: boolean };

export function exactMemberId(value: unknown): string {
    if (typeof value === "number" && !Number.isSafeInteger(value)) return "";
    const id = String(value ?? "").trim().replace(/^<@!?(\d+)>$/, "$1");
    return /^[1-9]\d*$/.test(id) ? id : "";
}

export function memberHasPlan(member: AutoRoleMemberResult) {
    return !!(member.create_roles.length || member.add_roles.length || member.remove_roles.length || member.nickname || member.clear_nickname);
}

export function hasPlan(result: AutoRoleResult | AutoRoleBulkResult) {
    return !!(result.create_roles.length || Object.keys(result.rename_roles).length ||
        ("result" in result ? memberHasPlan(result.result) : result.results.some(memberHasPlan)));
}

/** Force recalculates using current member and rules. A preview is not a server-pinned transaction. */
export function useAutoroleWorkflow(canMember: boolean, canGuild: boolean, onApplied: () => void) {
    const generation = useScopeGeneration();
    const [memberReview, setMemberReview] = useState<Review<AutoRoleResult>>();
    const [guildReview, setGuildReview] = useState<Review<AutoRoleBulkResult>>();
    const [active, setActive] = useState<{ generation: number; scope: AutoroleScope; force: boolean }>();
    const flight = useRef<typeof active>(undefined);
    const single = memberReview?.generation === generation ? memberReview : undefined;
    const bulk = guildReview?.generation === generation ? guildReview : undefined;
    const pending = active?.generation === generation ? active : undefined;

    async function run(scope: AutoroleScope, member: string, force = false) {
        const target = scope === "member" ? exactMemberId(member) : "guild";
        const old = scope === "member" ? single : bulk;
        if (!target || !(scope === "member" ? canMember : canGuild) ||
            generation !== getScopeGeneration() || isScopeTransitioning() || flight.current?.generation === generation) return;
        if (force && (old?.target !== target || !old.preview || !hasPlan(old.preview))) return;
        const token = { generation, scope, force };
        flight.current = token;
        setActive(token);
        const current = () => generation === getScopeGeneration() && !isScopeTransitioning();
        // The in-flight fence blocks further actions; keep the selected review visible while applying.
        if (force) {
            // A member update may change the guild plan, and a guild update may change that member.
            if (scope === "member") setGuildReview(current => current && ({ ...current, preview: undefined }));
            else setMemberReview(current => current && ({ ...current, preview: undefined }));
        }
        if (scope === "member" && single?.target !== target) setMemberReview({ generation, target });
        if (scope === "guild" && !bulk) setGuildReview({ generation, target });

        try {
            if (scope === "member") {
                const response = await submitEndpoint(AUTOROLE.endpoint, { member: target, ...(force ? { force: "true" } : {}) }, generation);
                if (!current()) return;
                const result = response.data;
                if (!result || exactMemberId(result.result.user_id) !== target) throw new Error("Response did not identify the selected member.");
                setMemberReview({ generation, target, ...(force ? { applied: result } : { preview: result, applied: single?.target === target ? single.applied : undefined }) });
            } else {
                const response = await submitEndpoint(AUTOROLEALL.endpoint, force ? { force: "true" } : {}, generation);
                if (!current()) return;
                if (!response.data) throw new Error("No autorole result returned.");
                setGuildReview({ generation, target, ...(force ? { applied: response.data } : { preview: response.data, applied: bulk?.applied }) });
            }
        } catch (error) {
            if (!current()) return;
            const message = error instanceof Error ? error.message : "Could not retrieve automatic roles.";
            const failure = { generation, target, error: message, uncertain: force };
            if (scope === "member") setMemberReview({ ...failure, applied: !force && single?.target === target ? single.applied : undefined });
            else setGuildReview({ ...failure, applied: !force ? bulk?.applied : undefined });
        } finally {
            if (flight.current === token) flight.current = undefined;
            if (current()) {
                setActive(undefined);
                if (force) onApplied();
            }
        }
    }

    return { single, bulk, pending, run, clearMember: () => { if (!pending) setMemberReview(undefined); } };
}
