/**
 * Access tokens live 5 minutes (QA S3). The client refreshes ahead of expiry and reconnects
 * the socket after the server closes it, so an idle chat keeps receiving messages.
 */

const LEAD_MS = 60_000;
const MIN_DELAY_MS = 5_000;
const MAX_DELAY_MS = 4 * 60_000;

/** Milliseconds until 60 s before `exp` by the local clock, clamped to [5 s, 4 min]. Used once, for a token restored at start-up. */
export function refreshDelayMs(expSeconds: number, nowMs: number): number {
    const delay = expSeconds * 1000 - LEAD_MS - nowMs;
    return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, delay));
}

/**
 * Delay for a token that has just arrived: its own lifetime (exp - iat, both server time)
 * minus a minute, independent of the local clock. A device clock that runs ahead would
 * otherwise see every new token as expired and refresh every 5 s forever.
 */
export function freshTokenDelayMs(times: { iat: number; exp: number }): number {
    const delay = (times.exp - times.iat) * 1000 - LEAD_MS;
    return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, delay));
}

/**
 * The claims of a JWT, unverified: only used to time the next refresh. The server checks
 * the token; a wrong value here only refreshes early or late.
 */
function claims(token: string): Record<string, unknown> | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload: unknown = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')));
        return typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function tokenExpSeconds(token: string): number | null {
    const exp = claims(token)?.exp;
    return isTime(exp) ? exp : null;
}

export function tokenTimes(token: string): { iat: number; exp: number } | null {
    const c = claims(token);
    return c && isTime(c.iat) && isTime(c.exp) ? { iat: c.iat, exp: c.exp } : null;
}

/**
 * socket.io does not reconnect after the server closes the socket ("io server disconnect":
 * token expired or session ended). Refresh, and reconnect only with a fresh token; a failed
 * refresh means the session is gone and the auth flow takes over.
 */
export async function onServerDisconnect(
    reason: string,
    refresh: () => Promise<string | null>,
    connect: () => void,
): Promise<void> {
    if (reason !== 'io server disconnect') return;
    const token = await refresh();
    if (token) connect();
}
