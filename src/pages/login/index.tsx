import { useParams, useSearchParams } from "react-router-dom";
import { useAuthTransition } from "../authTransition";

export function LoginComponent() {
    const { token } = useParams<{ token: string }>();
    const [searchParams] = useSearchParams();
    const guild = searchParams.get("guild");
    useAuthTransition("set_token", token ? (guild ? { token, guild_id: guild } : { token }) : null);
    return <p role="status">Signing in…</p>;
}

export default LoginComponent;
