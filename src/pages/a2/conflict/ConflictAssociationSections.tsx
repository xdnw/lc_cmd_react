import type { ConflictPosts, WebVirtualConflict } from "@/lib/apitypes.d.ts";

export type ParsedAllianceEntry = {
    allianceId: number;
    coalition: 0 | 1;
};

export type ParsedForumPost = {
    id: string;
    key: string;
    href: string;
};

const FORUM_BASE_URL = "https://forum.politicsandwar.com/index.php?/topic/";

export function parseConflictAllianceEntries(conflictAllianceLists: number[][] | undefined): ParsedAllianceEntry[] {
    if (!conflictAllianceLists) return [];

    const coalitionOne = conflictAllianceLists[0] ?? [];
    const coalitionTwo = conflictAllianceLists[1] ?? [];

    const normalizeIds = (ids: number[]): number[] => {
        return ids.filter((id) => Number.isFinite(id) && id > 0);
    };

    const entries: ParsedAllianceEntry[] = [];
    normalizeIds(coalitionOne).forEach((allianceId) => {
        entries.push({ allianceId, coalition: 0 });
    });
    normalizeIds(coalitionTwo).forEach((allianceId) => {
        entries.push({ allianceId, coalition: 1 });
    });

    const deduped = new Map<string, ParsedAllianceEntry>();
    entries.forEach((entry) => {
        deduped.set(`${entry.coalition}-${entry.allianceId}`, entry);
    });

    return Array.from(deduped.values());
}

export function parseConflictPosts(postsData: ConflictPosts | undefined, conflictId: number | string): ParsedForumPost[] {
    const conflictPosts = postsData?.posts?.[String(conflictId)];
    if (!conflictPosts) return [];
    return Object.entries(conflictPosts).map(([key, meta]) => {
        const id = Array.isArray(meta) && meta.length > 0 ? String(meta[0] ?? "") : "";
        return {
            id,
            key,
            href: `${FORUM_BASE_URL}${id}-${encodeURIComponent(String(Array.isArray(meta) ? meta[1] ?? "topic" : "topic"))}`,
        };
    });
}

export function parseVirtualConflictAllianceData(info: WebVirtualConflict | undefined): {
    entries: ParsedAllianceEntry[];
    allianceNames: Record<number, string>;
} {
    if (!info?.alliances) {
        return { entries: [], allianceNames: {} };
    }

    const conflictAlliances = info.alliances.conflict_alliances;
    const listForConflict = conflictAlliances?.[String(info.id)]
        ?? Object.values(conflictAlliances ?? {})[0];

    return {
        entries: parseConflictAllianceEntries(listForConflict),
        allianceNames: info.alliances.alliance_names ?? {},
    };
}

export function parseVirtualConflictPosts(info: WebVirtualConflict | undefined): ParsedForumPost[] {
    if (!info?.posts) return [];

    const rawPosts = info.posts[String(info.id)] ?? Object.values(info.posts)[0];
    if (!rawPosts) return [];

    if (Array.isArray(rawPosts)) {
        return rawPosts
            .map((value, index) => {
                if (Array.isArray(value)) {
                    const id = String(value[0] ?? "");
                    const key = String(value[1] ?? value[0] ?? index);
                    return {
                        id,
                        key,
                        href: `${FORUM_BASE_URL}${id}-${key}`,
                    };
                }
                return null;
            })
            .filter((value): value is ParsedForumPost => Boolean(value));
    }

    if (typeof rawPosts === "object") {
        return Object.entries(rawPosts as Record<string, unknown>).map(([key, value]) => {
            const id = Array.isArray(value) && value.length > 0
                ? String(value[0] ?? "")
                : String(value ?? "");
            return {
                id,
                key,
                href: `${FORUM_BASE_URL}${id}-${key}`,
            };
        });
    }

    return [];
}
