import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { edgeClientIp, withProxyAuth } from "./lib/proxyAuth";
import { buildCsp, cspHeaderName, makeNonce, staticSecurityHeaders } from "./lib/securityHeaders";

/**
 * Every path except static files. Kept equal to config.matcher[0] (tested): Next reads
 * the matcher statically at build time, so the config below must stay a literal.
 */
export const PAGE_MATCHER =
    '/((?!_next/static|_next/image|wasm/|icons/|sw\.js|manifest\.json|favicon\.ico|icon-[^/]*\.png).*)';

export function proxy(request: NextRequest) {

    // /api is rewritten to the backend (next.config.ts). Tag it with the proxy secret
    // (the API refuses requests that did not come through this proxy) and the real
    // client address, which the rewrite would otherwise lose.
    if (request.nextUrl.pathname.startsWith("/api/")) {
        const headers = withProxyAuth(
            request.headers,
            process.env.API_PROXY_SECRET,
            edgeClientIp(request.headers),
        );
        return NextResponse.next({ request: { headers } });
    }

    // Pages: a fresh nonce per request. Next reads it from the request CSP header and
    // stamps it on its own inline scripts; the root layout reads x-nonce for ours.
    const dev = process.env.NODE_ENV !== "production";
    const nonce = makeNonce();
    const csp = buildCsp({
        nonce,
        socketUrl: process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:4000",
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
        dev,
    });
    const cspHeader = cspHeaderName(process.env.CSP_ENFORCE === "1");

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set(cspHeader, csp);

    return withSecurityHeaders(pageResponse(request, requestHeaders), cspHeader, csp, dev);
}

/** Auth redirect or pass-through for a page request. */
function pageResponse(request: NextRequest, requestHeaders: Headers): NextResponse {
    const { pathname } = request.nextUrl;

    const isAuthRoute =
        pathname.startsWith("/auth/login") ||
        pathname.startsWith("/auth/register") ||
        pathname.startsWith("/auth/forgot-password") ||
        pathname.startsWith("/auth/reset-password") ||
        pathname.startsWith("/auth/verify-pending");

    // The API sets refreshToken through the /api rewrite with path "/", so it is visible
    // here. It only says "probably signed in": a revoked token fails the client refresh,
    // which calls /auth/logout and clears the cookie, so these redirects cannot loop.
    // /chat itself stays guarded on the client (chat/page.tsx).

    // Send signed-in users from the landing and auth pages straight to the chat.
    if ((isAuthRoute || pathname === "/") && request.cookies.get("refreshToken")?.value) {
        return NextResponse.redirect(new URL("/chat", request.url));
    }

    return NextResponse.next({ request: { headers: requestHeaders } });
}

function withSecurityHeaders(res: NextResponse, cspHeader: string, csp: string, dev: boolean): NextResponse {
    res.headers.set(cspHeader, csp);
    for (const [name, value] of Object.entries(staticSecurityHeaders(dev))) {
        res.headers.set(name, value);
    }
    return res;
}

export const config = {
    matcher: [
        '/((?!_next/static|_next/image|wasm/|icons/|sw\.js|manifest\.json|favicon\.ico|icon-[^/]*\.png).*)',
    ],
};
