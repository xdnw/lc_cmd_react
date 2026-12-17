import { useAuthTransition } from "../authTransition";

export function OAuth2Component() {
    const query = new URLSearchParams(window.location.search);
    const code = query.get("code");
    useAuthTransition("set_oauth_code", code ? { code } : null, true, query.get("state"));
    return <p role="status">Signing in with Discord…</p>;
}

export default OAuth2Component;
