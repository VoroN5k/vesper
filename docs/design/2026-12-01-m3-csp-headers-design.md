# M3 step 1: Content-Security-Policy and security headers

Status: approved 2026-12-01.

## Intent

Production sends no security headers today. CLAUDE.md §2.1 assumes XSS in the client may
happen; a strict CSP limits what injected script can do (no foreign scripts, no exfiltration
to arbitrary hosts, no framing). This step adds a CSP and the usual hardening headers to the
client (Next.js) and a minimal set to the API (Nest), without breaking any existing flow for
the friends who use the live deployment.

## Goals
- Nonce-based CSP on every HTML page of the client, with the third-party origins the client
  really uses and nothing else.
- Hardening headers: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`,
  HSTS, `Cross-Origin-Opener-Policy`, `frame-ancestors 'none'`.
- Safe rollout: Report-Only first, enforced after every flow is checked in production.

## Non-goals
- Removing the `/storage` rewrite and SVG uploads (separate M3 step).
- A CSP violation-report endpoint (violations are read in the browser console during the check).
- Wrapping keys with a non-extractable WebCrypto key (separate M3 step).

## Anti-goals
- `'unsafe-inline'` or `'unsafe-eval'` in `script-src` in production.
- A new dependency (no helmet: the API serves only JSON and needs a handful of headers).

## Approaches considered
1. **Nonce per request in the Next proxy (chosen).** Next 16 reads the nonce from the request
   CSP header (`content-security-policy` or `...-report-only`) and stamps it on its own inline
   scripts (RSC flight data). Cost: all pages render dynamically; acceptable for this app.
2. Hash-based static CSP in `next.config.ts` `headers()`. Rejected: Next's inline flight-data
   scripts differ per page and per request, so hashes cannot cover them.
3. `script-src 'unsafe-inline'`. Rejected: defeats the purpose of the CSP against XSS.

Rollout: **A, Report-Only in production, then enforce** (chosen by the user) over B (enforce
straight away after a local check), because prod-only origins (Supabase, fly) could break
flows for real users.

## Design

### Client
- `client/src/lib/securityHeaders.ts` (pure): `buildCsp({ nonce, socketUrl, supabaseUrl, dev })`
  returns the policy string; `staticSecurityHeaders` lists the other headers; a helper picks
  the header name (`Content-Security-Policy` when `CSP_ENFORCE=1`, otherwise
  `Content-Security-Policy-Report-Only`). Unit-tested (Vitest).
- `client/src/proxy.ts` generates a fresh nonce per request (CSPRNG, base64), sets the CSP on
  the request headers (so Next picks the nonce up) and on the response, plus the static headers.
  The matcher covers all pages, excluding `_next/static`, `_next/image`, `/wasm`, `/icons`,
  `sw.js`, `manifest.json` and other public files. Existing `/api` proxy-auth behaviour and the
  auth redirect stay unchanged.
- `client/src/app/layout.tsx`: the inline theme script gets the nonce (read from request headers).
- Policy (origins come from `NEXT_PUBLIC_SOCKET_URL` and `NEXT_PUBLIC_SUPABASE_URL`):

```
default-src 'self';
script-src 'self' 'nonce-<n>' 'strict-dynamic' 'wasm-unsafe-eval'   (+ 'unsafe-eval' in dev only);
style-src 'self' 'unsafe-inline';
img-src 'self' blob: data: <supabase> https://*.giphy.com https://openmoji.org;
media-src 'self' blob: <supabase>;
connect-src 'self' <socket https> <socket wss> <supabase> https://api.giphy.com;
worker-src 'self' blob:;
font-src 'self';
object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none';
manifest-src 'self'
```

  `style-src 'unsafe-inline'` is a deliberate trade-off: styled-jsx injects `<style>` tags and
  React renders `style=""` attributes; style injection cannot execute script.
- Static headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy: camera=(self), microphone=(self), geolocation=()`,
  `Strict-Transport-Security: max-age=31536000; includeSubDomains` (production only),
  `Cross-Origin-Opener-Policy: same-origin`.

### Server
A dependency-free Express middleware in `configureApp` sets `X-Content-Type-Options: nosniff`,
`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`,
`Referrer-Policy: no-referrer` and HSTS. Covered by a supertest e2e test. Socket.io (`/rt`)
is served before Express and is unaffected.

### Verification
tsc, eslint and tests in both packages; then `next build && next start` locally and a browser
pass over every flow (login, 2FA, DM, group, voice, file, GIF, sticker, call, push, device
approval QR camera, settings, admin) reading the console for violations. After the user's
deploy, the same pass in production; then `CSP_ENFORCE=1` and a final check.

Found in the local browser pass: picker previews load from `media0..media4.giphy.com`, so
`img-src` allows `https://*.giphy.com` (received GIFs still come from `media.giphy.com`).
`data:` stays in `img-src`: `BackgroundFx` uses a `data:` SVG background.

## Left to the builder
- Exact matcher regex and nonce encoding.
- Whether `data:` in `img-src` is still needed (drop it if nothing uses it).
