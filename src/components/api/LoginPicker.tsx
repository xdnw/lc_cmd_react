import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import LazyIcon from "@/components/ui/LazyIcon";
import { Copy, Mail } from "lucide-react";
import { getDiscordAuthUrl } from "@/utils/Auth";
import { useSession } from "@/components/api/SessionContext";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import { activityLabel, rememberAuthReturn } from "@/pages/authReturn";

export function DiscordSignInButton({ destination, label = "Sign in with Discord", linkAccount = false }: { destination: string | null; label?: string; linkAccount?: boolean }) {
    const { session } = useSession();
    const [error, setError] = useState(false);
    const signIn = useCallback(() => {
        const state = crypto.randomUUID();
        if (!rememberAuthReturn("discord", destination, session, state, linkAccount)) {
            setError(true);
            return;
        }
        window.location.assign(getDiscordAuthUrl(state));
    }, [destination, session, linkAccount]);
    return <>
        <Button onClick={signIn} size="sm" className="max-sm:min-h-10" aria-label={label}>
            <LazyIcon name="KeyRound" size={16} /> {label}
        </Button>
        {error && <p role="alert" className="text-sm text-destructive">Enable this tab's session storage to sign in with Discord, or use in-game mail.</p>}
    </>;
}

// This copy action also starts an optional tab-local /web return intent.
// Keep the command visible and usable if clipboard access is denied.
export function AuthCommand({ command, onCopyIntent }: { command: string; onCopyIntent?: () => void }) {
    const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
    const copy = useCallback(async () => {
        onCopyIntent?.();
        try {
            await navigator.clipboard.writeText(command);
            setStatus("copied");
        } catch { setStatus("failed"); }
    }, [command, onCopyIntent]);
    return <span className="inline-flex flex-wrap items-center gap-1">
        <Button variant="outline" size="sm" className="font-mono gap-1 max-sm:min-h-8"
            onClick={copy} aria-label={"Copy " + command + " to clipboard"}>
            <Copy className="size-3" aria-hidden="true" />{command}
        </Button>
        {status !== "idle" && <span role="status" className="text-xs text-muted-foreground">{status === "copied" ? "Copied" : "Copy unavailable"}</span>}
    </span>;
}

export function WebLoginCommand({ destination, linkAccount = false }: { destination: string | null; linkAccount?: boolean }) {
    const { session } = useSession();
    const remember = useCallback(() => {
        rememberAuthReturn("token", destination, session, undefined, linkAccount);
    }, [destination, session, linkAccount]);
    return <AuthCommand command="/web" onCopyIntent={remember} />;
}

export default function LoginPicker({ destination, linkAccount = false }: { destination: string | null; linkAccount?: boolean }) {
    const label = activityLabel(destination);
    return (
        <section className="mx-auto max-w-lg rounded-lg border border-border bg-card p-4 space-y-4">
            <div>
                <h1 className="text-xl font-semibold">Sign in</h1>
                {label && destination !== "/home" && <p className="text-sm text-muted-foreground">Continue to {label}</p>}
            </div>
            <div className="space-y-2">
                <DiscordSignInButton destination={destination} linkAccount={linkAccount} />
                <p className="text-sm text-muted-foreground">Use the Discord account you play with.</p>
            </div>
            <div className="border-t border-border pt-3 space-y-2">
                <Button variant="outline" size="sm" className="max-sm:min-h-10" asChild>
                    <Link to={activityEntryPath("/nation_picker", destination)} state={{ linkAccount }}>
                        <Mail aria-hidden="true" className="size-4" /> Sign in with in-game mail
                    </Link>
                </Button>
                <p className="text-sm text-muted-foreground">Receive a login link in your Politics &amp; War inbox.</p>
            </div>
            <div className="border-t border-border pt-2 text-sm">
                Copy <WebLoginCommand destination={destination} linkAccount={linkAccount} />, run it in Discord, then open its login link in this tab.
            </div>
            <Button variant="ghost" size="sm" className="max-sm:min-h-10" asChild>
                <Link to="/home">Browse public tools</Link>
            </Button>
        </section>
    );
}
