import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { WebTable } from "@/lib/apitypes";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { SelectOption } from "@/components/cmd/selectValueUtils";

export const DEFENSE_CHANNEL_QUERY = {
    type: "TextChannelWrapper",
    selection_str: "*",
    columns: ["{getmention}", "{getname}", "{canbottalk}", "{getjumpurl}"],
};

export type ChannelChoice = { mention: string; name: string; jumpUrl?: string; canBotTalk?: boolean };

export function parseDefenseChannels(table?: WebTable | null): ChannelChoice[] {
    if (!table) return [];
    const errors = new Set((table.errors ?? []).map(({row, col}) => `${row ?? -1}:${col}`));
    const failed = (row: number, col: number) => errors.has(`${row}:${col}`) || errors.has(`-1:${col}`);
    return table.cells.slice(1).flatMap((row, index) => {
        const [mention, name, permission, jumpUrl] = row;
        if (typeof mention !== "string" || !/^<#\d+>$/.test(mention) || typeof name !== "string" || failed(index, 0) || failed(index, 1)) return [];
        return [{
            mention,
            name: name.startsWith("#") ? name : `#${name}`,
            canBotTalk: failed(index, 2) ? undefined : permission === true || permission === "true" || permission === 1 ? true : permission === false || permission === "false" || permission === 0 ? false : undefined,
            jumpUrl: typeof jumpUrl === "string" && /^https:\/\/discord\.com\/channels\/\d+\/\d+$/.test(jumpUrl) ? jumpUrl : undefined,
        }];
    });
}

export function channelMention(value: string): string {
    const trimmed = value.trim();
    return /^\d+$/.test(trimmed) ? `<#${trimmed}>` : trimmed;
}

export function useDefenseChannelChoices(enabled: boolean) {
    const query = useQuery({ ...bulkQueryOptions(TABLE.endpoint, DEFENSE_CHANNEL_QUERY), enabled });
    const channels = useMemo(() => parseDefenseChannels(query.data?.data), [query.data]);
    const options = useMemo<SelectOption[]>(() => channels.filter(channel => channel.canBotTalk === true).map(channel => ({
        label: channel.name,
        value: channel.mention,
        aliases: [channel.mention.slice(2, -1)],
    })), [channels]);
    return { query, channels, options };
}
