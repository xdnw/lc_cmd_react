import { useCallback, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "@/components/api/SessionContext";
import { INPUT_OPTIONS } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { WebOptions } from "@/lib/apitypes";
import { resolveQueryOptionsPayload } from "@/components/cmd/queryOptionUtils";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import { activityLabel, authEntryScope, getPostAuthDestination, hasDiscord, hasNation, needsNation, useAuthEntry } from "../authReturn";

export default function GuildPicker() {
    const { session } = useSession();
    return <GuildChoices key={authEntryScope(session)} />;
}

function GuildIcon({ label, icon }: { label: string; icon?: string }) {
    const [failed, setFailed] = useState(false);
    return icon && !failed
        ? <img src={icon} alt="" loading="lazy" onError={() => setFailed(true)} className="size-9 shrink-0 rounded-md object-cover" />
        : <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted font-semibold text-muted-foreground">{label.trim().slice(0, 2).toUpperCase()}</span>;
}

function GuildChoices() {
    const { session, transitionSession, isLoading, scopePending } = useSession();
    const navigate = useNavigate();
    const location = useLocation();
    const [choice, setChoice] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [pending, setPending] = useState(false);
    const pendingRef = useRef(false);
    const { destination: returnTo, state } = useAuthEntry();
    const query = useQuery({
        ...bulkQueryOptions<WebOptions>(INPUT_OPTIONS.endpoint, { type: "SessionGuild" }, false),
        enabled: Boolean(session) && !scopePending && !isLoading,
    });
    const options = useMemo(() => query.data && !query.isError
        ? resolveQueryOptionsPayload("SessionGuild", query.data.data).options.filter(option => /^\d+$/.test(option.value))
        : [], [query.data, query.isError]);
    const current = options.find(option => option.value === session?.guild);
    const selected = options.find(option => option.value === (choice ?? current?.value ?? (options.length === 1 ? options[0].value : "")));
    const term = search.trim().toLowerCase();
    const visible = options.filter(option => !term || [option.label, option.value, option.subtext].some(value => value?.toLowerCase().includes(term)));
    const busy = pending || scopePending || isLoading;
    const duplicateNames = useMemo(() => {
        const names = new Set<string>(), duplicates = new Set<string>();
        for (const option of options) {
            if (names.has(option.label)) duplicates.add(option.label);
            names.add(option.label);
        }
        return duplicates;
    }, [options]);

    const changeGuild = useCallback(async (nextGuild: string | null) => {
        if (pendingRef.current || busy || !session || (nextGuild !== null && !options.some(option => option.value === nextGuild))) return;
        // Resume a missing-guild activity, never an old guild's scoped draft.
        const destination = nextGuild && (!session.guild || nextGuild === session.guild) ? returnTo : null;
        if (nextGuild && nextGuild === session.guild) {
            void navigate(getPostAuthDestination(destination, session), { replace: true });
            return;
        }
        pendingRef.current = true;
        setPending(true);
        try {
            const change = transitionSession(
                nextGuild ? "set_guild" : "unset_guild",
                nextGuild ? { guild: nextGuild } : {},
            );
            // This operation owns the captured intent before the scope remount.
            void navigate(location.pathname, { replace: true });
            const next = await change;
            if (!next || next.user !== session.user || next.nation !== session.nation
                || (next.guild ?? null) !== nextGuild) throw new Error("Guild change not confirmed");
            void navigate(getPostAuthDestination(destination, next), { replace: true });
        } catch {
            void navigate(activityEntryPath(location.pathname, session.guild ? null : returnTo), {
                replace: true,
                state: { guildChangeFailed: true, authEntryScope: authEntryScope(session) },
            });
        } finally {
            pendingRef.current = false;
            setPending(false);
        }
    }, [busy, location.pathname, navigate, options, returnTo, session, transitionSession]);

    const submit = useCallback(() => { if (selected) void changeGuild(selected.value); }, [changeGuild, selected]);
    const remove = useCallback(() => { void changeGuild(null); }, [changeGuild]);
    const label = session?.guild && selected?.value !== session.guild
        ? "Switch server" : returnTo && (!session?.guild || selected?.value === session.guild)
            ? `Continue to ${activityLabel(returnTo)}` : "Continue";

    return (
        <section className="mx-auto max-w-lg rounded-lg border border-border bg-card p-4 space-y-3">
            <div>
                <h1 className="text-lg font-semibold">{session?.guild ? "Switch server" : "Select server"}</h1>
                {(session?.user_name || session?.nation_name) && <p className="text-sm text-muted-foreground">
                    {[session.user_name, session.nation_name].filter(Boolean).join(" · ")}
                </p>}
            </div>
            {session?.guild && !current && <p className="text-sm text-muted-foreground">Current server: {session.guild_name || session.guild}</p>}
            {state.guildChangeFailed === true && <p role="alert" className="text-sm text-destructive">Could not confirm the server change. Check the selected server before trying again.</p>}
            {returnTo && session && needsNation(returnTo) && !hasNation(session) && (
                <p className="text-sm">Link your nation before continuing. <Link className="text-primary underline" to={activityEntryPath("/register", returnTo)}>Manage linked account</Link></p>
            )}
            {query.isError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
                Could not load your servers.
                <Button variant="outline" size="sm" disabled={busy} onClick={() => { void query.refetch(); }}>Retry</Button>
            </div> : (query.isLoading || isLoading || scopePending) ? <p role="status" className="text-sm text-muted-foreground">Loading your servers…</p>
                : options.length === 0 ? <p className="rounded-md border border-border p-3 text-sm">No available servers. Join a Discord server using Locutus or ask an officer to set up your alliance.</p>
                : <fieldset disabled={busy} className="min-w-0 space-y-2">
                    <legend className="sr-only">Available servers</legend>
                    {options.length > 7 && <Input type="search" aria-label="Find a server" placeholder="Find a server by name or ID" value={search}
                        onChange={event => setSearch(event.target.value)} className="max-sm:min-h-10" />}
                    <div className="max-h-[min(45vh,24rem)] overflow-y-auto rounded-md border border-border divide-y divide-border">
                        {visible.map(option => {
                            const checked = selected?.value === option.value;
                            return <label key={option.value} className={`flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/40 ${checked ? "bg-primary/10" : ""}`}>
                                <input type="radio" name="eligible-guild" checked={checked} value={option.value}
                                    onChange={() => setChoice(option.value)} className="size-4 shrink-0 accent-primary" />
                                <GuildIcon key={option.icon} icon={option.icon} label={option.label} />
                                <span className="min-w-0 flex-1">
                                    <span className="block break-words text-sm font-medium">{option.label}</span>
                                    {option.subtext && <span className="block break-words text-xs text-muted-foreground">{option.subtext}</span>}
                                    {duplicateNames.has(option.label) && <span className="block break-all text-xs text-muted-foreground">{option.value}</span>}
                                </span>
                                {session?.guild === option.value && <span className="shrink-0 text-xs text-muted-foreground">Current</span>}
                            </label>;
                        })}
                        {visible.length === 0 && <p className="p-3 text-sm text-muted-foreground">No matching servers.</p>}
                    </div>
                </fieldset>}
            {selected && !visible.includes(selected) && <p className="text-sm text-muted-foreground">Selected: {selected.label}</p>}
            <div className="flex flex-wrap items-center gap-2">
                {options.length > 0 && <Button onClick={submit} disabled={busy || !selected} size="sm" className="max-sm:min-h-10">{pending ? "Selecting…" : label}</Button>}
                {session?.guild && hasDiscord(session) && <Button onClick={remove} disabled={busy} variant="ghost" size="sm" className="max-sm:min-h-10">Clear selection</Button>}
            </div>
            <p className="border-t border-border pt-3 text-sm text-muted-foreground">
                Missing your server? {process.env.BOT_INVITE && <><a className="text-primary underline" href={process.env.BOT_INVITE}>Invite {process.env.APPLICATION}</a> · </>}
                <a className="text-primary underline" href={`${process.env.WIKI_URL}/initial_setup`}>Setup guide</a>
            </p>
        </section>
    );
}
