import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/components/api/SessionContext";
import type { WebError, WebOptions } from "@/lib/apitypes";
import { INPUT_OPTIONS } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";

export function allianceIds(value: string): string {
    return value.split(",").map(token => token.trim().replace(/^AA:/i, "")).filter(Boolean).join(",");
}

export function validAllianceIds(value: string): boolean {
    return /^\d+(,\s*\d+)*$/.test(value.trim()) && value.split(",").every(token => Number(token) > 0 && Number(token) <= 2147483647);
}

// Session already contains names for registered alliances. The existing picker
// fetches DBAlliance options when opened; reuse that cache for newly chosen IDs.
export function useRegistrationNames(includeOptions = true) {
    const { session } = useSession();
    const options = useQuery({
        ...bulkQueryOptions<WebOptions | WebError>(INPUT_OPTIONS.endpoint, { type: "DBAlliance" }, false),
        enabled: false,
    }).data?.data;
    return useMemo(() => {
        const names = new Map<string, string>();
        session?.guild_alliances?.forEach((id, index) => {
            const name = session.guild_alliances_names?.[index];
            if (name) names.set(String(id), name);
        });
        if (includeOptions && options && !("error" in options)) {
            options.text?.forEach((name, index) => {
                const id = options.key_numeric?.[index] ?? options.key_string?.[index];
                if (id != null && name) names.set(allianceIds(String(id)), name);
            });
        }
        return names;
    }, [session?.guild_alliances, session?.guild_alliances_names, options, includeOptions]);
}

export function registrationLabel(value: string, names: ReadonlyMap<string, string>): string {
    return allianceIds(value).split(",").filter(Boolean).map(id => names.get(id) || id).join(", ");
}
