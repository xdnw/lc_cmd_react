import { Link, useLocation, useNavigate } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { INPUT_OPTIONS } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import LoginPicker, { AuthCommand, DiscordSignInButton } from "@/components/api/LoginPicker";
import { Button } from "@/components/ui/button";
import QueryComponent from "@/components/cmd/QueryComponent";
import { useSession } from "@/components/api/SessionContext";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import type { WebOptions, WebSession } from "@/lib/apitypes";
import { activityLabel, authEntryScope, type AuthEntryState, useAuthEntry, getPostAuthDestination, hasDiscordIdentity, hasMismatchedLink, hasNation, resumeAuthReturn } from "../authReturn";

export default function Unregister() {
    const { session, isLoading } = useSession();
    const { destination, state } = useAuthEntry();
    if (isLoading) return <p role="status">Checking account…</p>;
    if (!session) return <LoginPicker destination={destination} linkAccount />;
    return <UnregisterComponent session={session} destination={destination} state={state} />;
}

function UnregisterComponent({ session, destination, state }: { session: WebSession; destination: string | null; state: AuthEntryState }) {
    const location = useLocation();
    const nation = hasNation(session);
    const discord = hasDiscordIdentity(session);
    const mismatch = hasMismatchedLink(session);
    const linked = nation && discord && session.registered && session.registered_nation === session.nation;
    const linkingNation = discord && !linked && !mismatch;
    const continuation = getPostAuthDestination(destination, session);
    const canContinue = destination && !continuation.startsWith("/register");

    return (
        <section className="mx-auto max-w-lg rounded-lg border border-border bg-card p-4 space-y-3">
            <div>
                <h1 className="text-lg font-semibold">{linkingNation ? "Link your nation" : "Linked account"}</h1>
                {linkingNation && destination && !canContinue && <p className="text-sm text-muted-foreground">Continue to {activityLabel(destination)} after linking.</p>}
            </div>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Discord</dt>
                <dd className="flex min-w-0 items-center gap-2">
                    {session.user_icon && discord && <img src={session.user_icon} alt="" onError={event => { event.currentTarget.hidden = true; }} className="size-7 shrink-0 rounded-full" />}
                    <span className="break-words font-medium">{discord ? session.user_name || session.user : "Not connected"}</span>
                </dd>
                {!linkingNation && <>
                    <dt className="text-muted-foreground">Nation</dt>
                    <dd>{nation ? <a className="text-primary underline" href={`https://politicsandwar.com/nation/id=${session.nation}`} target="_blank" rel="noreferrer">{session.nation_name || session.nation}</a> : "Not connected"}</dd>
                </>}
            </dl>
            {state.accountLinkFailed === true && (linked || mismatch || !discord) && (
                <p role="alert" className="text-sm text-destructive">Could not confirm the account link change. Check the current link before trying again.</p>
            )}
            {mismatch ? <div className="border-t border-border pt-3 space-y-2">
                <p className="text-sm">This Discord account is registered to <a className="text-primary underline" href={`https://politicsandwar.com/nation/id=${session.registered_nation}`} target="_blank" rel="noreferrer">nation {session.registered_nation}</a>, not the nation shown above.</p>
                <p className="text-sm text-muted-foreground">Sign out if you picked the wrong account. Unlinking removes that registration and signs you out.</p>
                <AccountLinkButton endpoint="unregister" label="Unlink accounts" session={session} destination={null} />
            </div> : linked ? <div className="border-t border-border pt-3 space-y-2">
                <p className="text-sm">Your nation and Discord are linked. Unlinking also signs you out.</p>
                <AccountLinkButton endpoint="unregister" label="Unlink accounts" session={session} destination={null} />
            </div> : discord ? <NationLinkForm key={location.key} session={session} destination={destination} state={state} />
                : nation ? <div className="border-t border-border pt-3 space-y-2">
                    <DiscordSignInButton destination={destination} label="Connect Discord" linkAccount />
                </div> : <p className="text-sm">Neither account could be verified. Sign out and try another sign-in method.</p>}
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                {canContinue && <Button size="sm" asChild><Link to={continuation}>Continue to {activityLabel(destination)}</Link></Button>}
                <Button size="sm" variant="outline" asChild><Link to="/logout">Sign out</Link></Button>
                <Button size="sm" variant="ghost" asChild><Link to="/home">Browse public tools</Link></Button>
            </div>
        </section>
    );
}

// The generic picker searches its existing DBNation option data (including the
// large-dataset worker). Resolve only the chosen numeric ID here: no ordinal
// fallback for a recovery candidate, and no second network request.
function nationOptionName(options: WebOptions | null | undefined, id: string): string | undefined {
    if (!options || !/^[1-9]\d{0,9}$/.test(id)) return undefined;
    const index = options.key_numeric?.indexOf(Number(id)) ?? -1;
    if (index < 0) return undefined;
    return options.text?.[index] || id;
}

function NationLinkForm({ session, destination, state }: { session: WebSession; destination: string | null; state: AuthEntryState }) {
    const candidate = state.registrationNation;
    const knownNation = hasNation(session) ? String(session.nation) : "";
    const [selected, setSelected] = useState(typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate > 0 ? String(candidate) : "");
    const { scopePending } = useSession();
    const query = useQuery({
        ...bulkQueryOptions<WebOptions>(INPUT_OPTIONS.endpoint, { type: "DBNation" }, false),
        enabled: !knownNation && !scopePending,
    });
    const chosenName = useMemo(() => knownNation
        ? (session.nation_name || knownNation)
        : query.isError ? undefined : nationOptionName(query.data?.data, selected),
        [knownNation, query.data, query.isError, selected, session.nation_name]);
    const targetNation = knownNation || (chosenName ? selected : "");
    const showFailure = state.accountLinkFailed === true && candidate === Number(targetNation);
    const onSelect = useCallback((name: string, value: string) => {
        if (name === "nation") setSelected(value);
    }, []);
    const pickerRef = useRef<HTMLDivElement>(null);
    const focusPicker = useRef(false);
    const changeNation = useCallback(() => {
        focusPicker.current = true;
        setSelected("");
    }, []);
    useEffect(() => {
        if (!targetNation && focusPicker.current) {
            const input = pickerRef.current?.querySelector<HTMLInputElement>('[role="combobox"]');
            if (input) {
                input.focus();
                focusPicker.current = false;
            }
        }
    }, [targetNation]);
    const canChoose = !knownNation && !scopePending;

    return <div className="border-t border-border pt-3 space-y-3 text-sm">
        <div className="space-y-1">
            <p className="font-medium">Your P&W nation</p>
            {targetNation ? <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2">
                <a className="min-w-0 break-words text-primary hover:underline" href={`https://politicsandwar.com/nation/id=${targetNation}`} target="_blank" rel="noreferrer">
                    <span className="block font-semibold">{chosenName}</span>
                    <span className="block text-xs text-muted-foreground">Nation #{targetNation}</span>
                </a>
                {canChoose && <Button variant="ghost" size="sm" className="shrink-0 max-sm:min-h-10" onClick={changeNation}>Change nation</Button>}
            </div> : query.isError ? <div role="alert" className="flex flex-wrap items-center gap-2">
                Could not load nations. <Button variant="outline" size="sm" onClick={() => { void query.refetch(); }}>Retry</Button>
            </div> : query.isLoading || scopePending ? <p role="status" className="text-muted-foreground">Loading nations…</p> : <>
                <p className="text-xs text-muted-foreground">Find your nation by name, ID or P&W nation link.</p>
                <div ref={pickerRef} role="group" aria-label="Find your P&W nation" className="[&_input[role=combobox]]:min-h-6 max-sm:[&_input[role=combobox]]:min-h-8">
                    <QueryComponent element="DBNation" multi={false} argName="nation" initialValue="" setOutputValue={onSelect} preloadOptions />
                </div>
            </>}
        </div>
        <div className="space-y-2 rounded-md border border-border px-3 py-2.5">
            <h2 className="font-semibold">Verify ownership</h2>
            {showFailure && <p role="alert" className="text-destructive">{state.accountLinkReason === "proof"
                ? "The nation’s Discord Username does not match. Save the ID below in your nation settings and try again."
                : state.accountLinkReason === "conflict"
                    ? "That nation or Discord account is already registered. Resolve the existing registration first."
                    : "Could not confirm the account link change. Check the current link before trying again."}</p>}
            <p>In P&W, set <span className="font-medium">Discord Username</span> to this ID and save.</p>
            <div className="flex flex-wrap items-center gap-2">
                <AuthCommand command={session.user!} />
                <Button size="sm" variant="outline" className="max-sm:min-h-10" asChild>
                    <a href="https://politicsandwar.com/nation/edit/" target="_blank" rel="noreferrer">Open nation settings</a>
                </Button>
            </div>
        </div>
        <AccountLinkButton endpoint="register" label="Verify & link" session={session} destination={destination}
            targetNation={scopePending ? "" : targetNation} />
    </div>;
}

function AccountLinkButton({ endpoint, label, session, destination, targetNation }: {
    endpoint: "register" | "unregister"; label: string; session: WebSession; destination: string | null; targetNation?: string;
}) {
    const { transitionSession } = useSession();
    const navigate = useNavigate();
    const location = useLocation();
    const pendingRef = useRef(false);
    const [pending, setPending] = useState(false);
    const submit = useCallback(async () => {
        if (pendingRef.current || (endpoint === "register" && !/^[1-9]\d{0,9}$/.test(targetNation ?? ""))) return;
        pendingRef.current = true;
        setPending(true);
        const recovery = activityEntryPath(location.pathname, destination);
        try {
            const change = transitionSession(endpoint, endpoint === "register"
                ? { nation: targetNation!, confirm: "true" } : { confirm: "true" });
            // Capture context in this explicit operation and remove the
            // intermediate return/candidate before a verified scope remount.
            void navigate(location.pathname, { replace: true });
            const next = await change;
            if (endpoint === "unregister") {
                if (next) throw new Error("Link change not confirmed");
                void navigate("/login", { replace: true, state: { authNotice: "unlinked" } });
            } else {
                if (!next || !next.registered || next.registered_nation !== Number(targetNation)
                    || next.nation !== Number(targetNation) || next.user !== session.user) throw new Error("Link change not confirmed");
                void navigate(destination ? resumeAuthReturn({
                    method: "token", destination, issuedAt: Date.now(),
                    origin: { user: session.user, nation: session.nation, guild: session.guild },
                }, next) : location.pathname, { replace: true });
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : "";
            const accountLinkReason = message === "Set your nation's Discord Username to your Discord ID, save it, then try again" ? "proof"
                : message === "That Discord account or nation is already registered. Resolve the existing registration first." ? "conflict" : undefined;
            void navigate(recovery, { replace: true, state: {
                accountLinkFailed: true, accountLinkReason, authEntryScope: authEntryScope(session),
                registrationNation: endpoint === "register" && targetNation ? Number(targetNation) : undefined,
            } });
        } finally {
            pendingRef.current = false;
            setPending(false);
        }
    }, [endpoint, location.pathname, navigate, transitionSession, destination, session, targetNation]);

    return <Button disabled={pending || (endpoint === "register" && !/^[1-9]\d{0,9}$/.test(targetNation ?? ""))} onClick={submit} size="sm" className="max-sm:min-h-10" variant={endpoint === "unregister" ? "destructive" : "default"}>
        {pending ? (endpoint === "register" ? "Verifying…" : "Unlinking…") : label}
    </Button>;
}
