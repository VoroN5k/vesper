/**
 * Header that proves to the API that a request came through this app's /api proxy.
 * Must match PROXY_AUTH_HEADER in server/src/common/proxy-auth.ts. The secret comes
 * from API_PROXY_SECRET, a server-side runtime variable (never NEXT_PUBLIC_*).
 */
export const PROXY_AUTH_HEADER = 'x-vesper-proxy-auth';

/**
 * Real client address for the API (CLIENT_IP_HEADER on the server). X-Forwarded-For
 * cannot carry it: the rewrite replaces the incoming chain with the proxy's own peer.
 */
export const CLIENT_IP_HEADER = 'x-vesper-client-ip';

/**
 * Request headers to forward to the API: a copy of `incoming` where any value the
 * browser sent for the proxy headers is dropped, then the secret and the edge-reported
 * client address are set. Without a secret the API refuses the request (fail closed).
 */
export function withProxyAuth(
    incoming: Headers,
    secret: string | undefined,
    clientIp: string | null = null,
): Headers {
    const headers = new Headers(incoming);
    headers.delete(PROXY_AUTH_HEADER);
    headers.delete(CLIENT_IP_HEADER);
    const value = secret?.trim();
    if (value) headers.set(PROXY_AUTH_HEADER, value);
    if (clientIp) headers.set(CLIENT_IP_HEADER, clientIp);
    return headers;
}

/**
 * The client address reported by the fly.io edge (Fly-Client-IP), which sets it from
 * the TCP connection. Off fly nothing but the browser could set that header, so it is
 * ignored there. The API validates the format.
 */
export function edgeClientIp(
    headers: Headers,
    env: Record<string, string | undefined> = process.env,
): string | null {
    if (!env.FLY_APP_NAME) return null;
    return headers.get('fly-client-ip')?.trim() || null;
}
