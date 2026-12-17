import LoginPicker from "@/components/api/LoginPicker";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { Link, useLocation } from "react-router-dom";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import { activityLabel, useAuthEntry, getPostAuthDestination } from "../authReturn";

export default function LoginPickerPage() {
    const location = useLocation();
    const { session, isLoading } = useSession();
    const { destination, state } = useAuthEntry(!session && !isLoading);
    const linkAccount = state?.linkAccount === true || ["/register", "/unregister"].includes(location.pathname);
    const notice = state?.authNotice === "login-failed"
        ? "Could not confirm sign-in. Request a fresh login link or try another sign-in method."
        : null;
    if (isLoading) return <p role="status">Checking account…</p>;
    return (
        <div className="space-y-3">
            {state?.authNotice === "unlinked" && <p role="status" className="mx-auto max-w-lg text-sm">Accounts unlinked. Sign in again when ready.</p>}
            {notice && <p role="alert" className="mx-auto max-w-lg text-sm text-destructive">{notice}</p>}
            {!session ? <LoginPicker destination={destination} linkAccount={linkAccount} /> : (
                <section className="mx-auto max-w-lg rounded-lg border border-border bg-card p-4 space-y-3">
                    <h1 className="text-lg font-semibold">Signed in</h1>
                    <p>{session.nation_name || session.user_name || "Manage your account"}</p>
                    <div className="flex flex-wrap gap-2">
                        {location.pathname === "/login" && <Button asChild size="sm">
                            <Link to={linkAccount ? activityEntryPath("/register", destination) : getPostAuthDestination(destination, session)}>{linkAccount ? "Continue to linked account" : destination && destination !== "/home" ? "Continue to " + activityLabel(destination) : "Home"}</Link>
                        </Button>}
                        <Button asChild variant="outline" size="sm">
                            <Link to={activityEntryPath("/register", destination)}>Manage linked account</Link>
                        </Button>
                        <Button asChild variant="ghost" size="sm"><Link to="/logout">Sign out</Link></Button>
                    </div>
                </section>
            )}
        </div>
    );
}
