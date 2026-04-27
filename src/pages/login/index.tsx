import { Link, useParams, useSearchParams } from "react-router-dom";


import Cookies from 'js-cookie';
import { Button } from "@/components/ui/button.tsx";
import { SET_TOKEN } from "@/lib/endpoints";
import { CopyToClipboardTextArea } from "../../components/ui/copytoclipboard";
import { useDialog } from "@/components/layout/DialogContext";
import { useCallback } from "react";
import EndpointWrapper from "@/components/api/bulkwrapper";
import { useSession } from "@/components/api/SessionContext";

export function LoginComponent() {
    const { token } = useParams<{ token: string }>();
    const [searchParams] = useSearchParams();
    const guild = searchParams.get("guild");
    const { showDialog } = useDialog();
    const { refetchSession } = useSession();

    const handleLoginSuccess = useCallback(() => {
        Cookies.set('lc_token_exists', Math.random().toString(36).substring(2));
        refetchSession();
    }, [refetchSession]);

    const handleError = useCallback((error: Error) => {
        showDialog("Login Failed", <>
            Failed to set login token. Please try again, try a different login method, or contact support.
            <div className="relative overflow-auto">
                <CopyToClipboardTextArea text={error.message} />
            </div>
        </>, false);
    }, [showDialog]);

    const args = guild ? { token: token ?? "", guild_id: guild } : { token: token ?? "" };
    return <EndpointWrapper endpoint={SET_TOKEN} args={args} handle_error={handleError} handle_success={handleLoginSuccess}>
        {() => <>
            Logged in Successfully!<br />
            <Button variant="outline" size="sm" className='border-slate-600' asChild>
                <Link to={`${process.env.BASE_PATH}home`}>Return Home</Link>
            </Button>
        </>}
    </EndpointWrapper>;
}

export default function LoginPage() {
    return (
        <LoginComponent />
    );
}