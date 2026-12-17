import { ApiFormInputs } from "@/components/api/apiform";
import { useSession } from "@/components/api/SessionContext";
import { WebUrl } from "@/lib/apitypes";
import { LOGIN_MAIL } from "@/lib/endpoints";
import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import { activityLabel, useAuthEntry, rememberAuthReturn } from "../authReturn";

export default function NationPicker() {
    const { session, isLoading } = useSession();
    const { destination, state } = useAuthEntry();
    const linkAccount = state.linkAccount === true;
    const [invalidResponse, setInvalidResponse] = useState(false);
    const setLocation = useCallback(({data}: {data: WebUrl}) => {
        // LOGIN_MAIL returns the official P&W inbox, not a token.
        try {
            const url = new URL(data.url);
            if (url.origin !== "https://politicsandwar.com" || url.username || url.password) throw new Error("Invalid inbox");
            rememberAuthReturn("token", destination, null, undefined, linkAccount);
            window.location.assign(url.href);
        } catch { setInvalidResponse(true); }
    }, [destination, linkAccount]);

    if (isLoading) return <p role="status">Checking account…</p>;
    return (
        <section className="mx-auto max-w-lg rounded-lg border border-border bg-card p-4 space-y-3">
            <h1 className="text-lg font-semibold">Sign in with in-game mail</h1>
            {session ? <>
                <p className="text-sm">You are already signed in. Manage your linked nation to add or change accounts.</p>
                <Button size="sm" asChild><Link to={activityEntryPath("/register", destination)}>Manage linked account</Link></Button>
            </> : <>
                <p className="text-sm text-muted-foreground">Choose your nation. We'll send a login link to its in-game inbox.</p>
                <ApiFormInputs endpoint={LOGIN_MAIL} submissionMode="write" label="Send login link" handle_response={setLocation} />
                {invalidResponse && <p role="alert" className="text-sm text-destructive">Could not open your inbox. Check your Politics &amp; War mail for the login link.</p>}
                {destination && destination !== "/home" && <p className="text-sm text-muted-foreground">Open the login link in this tab to continue to {activityLabel(destination)}.</p>}
                <Button size="sm" variant="ghost" asChild><Link to={activityEntryPath("/login", destination)} state={{ linkAccount }}>Other sign-in options</Link></Button>
            </>}
        </section>
    );
}
