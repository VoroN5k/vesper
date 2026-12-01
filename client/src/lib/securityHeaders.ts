/**
 * Content-Security-Policy and hardening headers for every HTML page
 * (docs/design/2026-12-01-m3-csp-headers-design.md). Pure: the proxy supplies the
 * nonce and origins, so the policy is unit-testable.
 */

export interface CspOptions {
    /** Fresh per request (see makeNonce). */
    nonce: string;
    /** NEXT_PUBLIC_SOCKET_URL: the Socket.io origin (https polling + wss). */
    socketUrl: string;
    /** NEXT_PUBLIC_SUPABASE_URL: signed file URLs. */
    supabaseUrl?: string;
    /** next dev needs eval for React refresh; never true in production. */
    dev: boolean;
}

const GIPHY_API = 'https://api.giphy.com';
// Received GIFs load from media.giphy.com, picker previews from media0..media4.giphy.com.
const GIPHY_MEDIA = 'https://*.giphy.com';
const OPENMOJI = 'https://openmoji.org'; // seeded sticker images (accepted IP leak)

/** The origin of a URL, or null for a missing or invalid one. */
function originOf(url: string | undefined): string | null {
    if (!url) return null;
    try {
        const { origin } = new URL(url);
        return origin === 'null' ? null : origin;
    } catch {
        return null;
    }
}

/** The WebSocket origin matching an http(s) origin. */
function wsOriginOf(origin: string | null): string | null {
    if (!origin) return null;
    if (origin.startsWith('https:')) return 'wss:' + origin.slice('https:'.length);
    if (origin.startsWith('http:')) return 'ws:' + origin.slice('http:'.length);
    return null;
}

export function buildCsp(o: CspOptions): string {
    const socket = originOf(o.socketUrl);
    const supabase = originOf(o.supabaseUrl);
    const sources = (...xs: (string | null)[]) => xs.filter((x): x is string => x !== null).join(' ');

    const directives: [string, string][] = [
        ['default-src', "'self'"],
        ['script-src', sources(
            "'self'", `'nonce-${o.nonce}'`, "'strict-dynamic'", "'wasm-unsafe-eval'",
            o.dev ? "'unsafe-eval'" : null,
        )],
        // styled-jsx injects <style> tags and React renders style="" attributes;
        // style injection cannot run script (deliberate trade-off, see SECURITY.md).
        ['style-src', "'self' 'unsafe-inline'"],
        ['img-src', sources("'self'", 'blob:', 'data:', supabase, GIPHY_MEDIA, OPENMOJI)],
        ['media-src', sources("'self'", 'blob:', supabase)],
        ['connect-src', sources("'self'", socket, wsOriginOf(socket), supabase, GIPHY_API)],
        ['worker-src', "'self' blob:"],
        ['font-src', "'self'"],
        ['object-src', "'none'"],
        ['base-uri', "'none'"],
        ['form-action', "'self'"],
        ['frame-ancestors', "'none'"],
        ['manifest-src', "'self'"],
    ];
    return directives.map(([name, value]) => `${name} ${value}`).join('; ');
}

export function cspHeaderName(enforce: boolean): 'Content-Security-Policy' | 'Content-Security-Policy-Report-Only' {
    return enforce ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
}

export function staticSecurityHeaders(dev: boolean): Record<string, string> {
    const headers: Record<string, string> = {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
        'Cross-Origin-Opener-Policy': 'same-origin',
    };
    if (!dev) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
    return headers;
}

/** 128 random bits from the CSPRNG, base64. */
export function makeNonce(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes));
}
