import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/api/SessionContext";
import { useAuthTransition } from "../authTransition";

export function LogoutComponent() {
    const { session } = useSession();
    const notice = useLocation().state?.authNotice;
    const signOut = useAuthTransition("logout", {}, false);

    return (
        <div className="mx-auto max-w-sm rounded-lg border border-border bg-card p-4 space-y-3">
            <h1 className="text-lg font-semibold">{session ? "Sign out of Locutus?" : "You are already signed out."}</h1>
            {notice === "logout-failed" && session && <p role="alert" className="text-sm text-destructive">Sign-out could not be confirmed. Check the current account and try again.</p>}
            <div className="flex flex-wrap gap-2">
                {session && <Button onClick={signOut}>Sign out</Button>}
                <Button variant="outline" asChild><Link to="/home">{session ? "Cancel" : "Return home"}</Link></Button>
            </div>
        </div>
    );
}

export default LogoutComponent;
