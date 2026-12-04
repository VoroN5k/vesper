import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { config, PAGE_MATCHER, proxy } from './proxy';
import { PROXY_AUTH_HEADER } from './lib/proxyAuth';

const SECRET = 's'.repeat(64);
// How Next passes request-header overrides from the proxy on to the rewrite target.
const FORWARDED = `x-middleware-request-${PROXY_AUTH_HEADER}`;

describe('proxy /api forwarding', () => {
    afterEach(() => {
        delete process.env.API_PROXY_SECRET;
        delete process.env.FLY_APP_NAME;
    });

    it('forwards the fly edge client address on fly.io', () => {
        process.env.API_PROXY_SECRET = SECRET;
        process.env.FLY_APP_NAME = 'vesper-client';
        const res = proxy(new NextRequest('https://app.example.test/api/auth/login', {
            method: 'POST',
            headers: { 'fly-client-ip': '198.51.100.7', 'x-vesper-client-ip': '203.0.113.9' },
        }));

        expect(res.headers.get('x-middleware-request-x-vesper-client-ip')).toBe('198.51.100.7');
    });

    it('forwards /api requests with the proxy secret', () => {
        process.env.API_PROXY_SECRET = SECRET;
        const res = proxy(new NextRequest('https://app.example.test/api/auth/login', {
            method: 'POST',
            headers: { [PROXY_AUTH_HEADER]: 'forged' },
        }));

        expect(res.headers.get(FORWARDED)).toBe(SECRET);
    });

    it('never echoes the secret back to the browser', () => {
        process.env.API_PROXY_SECRET = SECRET;
        const res = proxy(new NextRequest('https://app.example.test/api/users/me'));

        // Only the internal x-middleware-* override carries it; Next strips those
        // before the response leaves the server.
        for (const [name, value] of res.headers) {
            if (value.includes(SECRET)) expect(name).toBe(FORWARDED);
        }
    });

    it('does not add the secret to page requests', () => {
        process.env.API_PROXY_SECRET = SECRET;
        const res = proxy(new NextRequest('https://app.example.test/chat'));

        expect(res.headers.get(FORWARDED)).toBeNull();
    });
});

const REPORT_ONLY = 'content-security-policy-report-only';
const ENFORCED = 'content-security-policy';

function nonceOf(csp: string | null): string | undefined {
    return csp?.match(/'nonce-([^']+)'/)?.[1];
}

describe('proxy matcher', () => {
    // Next compiles each matcher entry as a path regex anchored at the start.
    const matches = (path: string) => new RegExp(`^${PAGE_MATCHER}$`).test(path);

    it('runs for pages and /api', () => {
        for (const p of ['/', '/chat', '/admin', '/settings/devices', '/auth/login', '/api/users/me']) {
            expect(matches(p), p).toBe(true);
        }
    });

    it('skips static files', () => {
        for (const p of [
            '/_next/static/chunks/a.js', '/_next/image', '/wasm/messenger_crypto_wasm_bg.wasm',
            '/icons/icon.svg', '/sw.js', '/manifest.json', '/favicon.ico', '/icon-192.png',
        ]) {
            expect(matches(p), p).toBe(false);
        }
    });

    it('is the only matcher entry', () => {
        expect(config.matcher).toEqual([PAGE_MATCHER]);
    });
});

describe('proxy security headers', () => {
    afterEach(() => {
        delete process.env.CSP_ENFORCE;
        delete process.env.API_PROXY_SECRET;
    });

    it('sends the CSP as report-only by default', () => {
        const res = proxy(new NextRequest('https://app.example.test/chat'));

        expect(res.headers.get(REPORT_ONLY)).toContain("'nonce-");
        expect(res.headers.get(ENFORCED)).toBeNull();
    });

    it('enforces the CSP when CSP_ENFORCE=1', () => {
        process.env.CSP_ENFORCE = '1';
        const res = proxy(new NextRequest('https://app.example.test/chat'));

        expect(res.headers.get(ENFORCED)).toContain("'nonce-");
        expect(res.headers.get(REPORT_ONLY)).toBeNull();
    });

    it('passes the same nonce and policy on to Next for its inline scripts', () => {
        const res = proxy(new NextRequest('https://app.example.test/chat'));
        const csp = res.headers.get(REPORT_ONLY);

        expect(res.headers.get('x-middleware-request-x-nonce')).toBe(nonceOf(csp));
        expect(res.headers.get(`x-middleware-request-${REPORT_ONLY}`)).toBe(csp);
    });

    it('uses a fresh nonce for every request', () => {
        const a = nonceOf(proxy(new NextRequest('https://app.example.test/chat')).headers.get(REPORT_ONLY));
        const b = nonceOf(proxy(new NextRequest('https://app.example.test/chat')).headers.get(REPORT_ONLY));

        expect(a).toBeTruthy();
        expect(a).not.toBe(b);
    });

    it('adds the hardening headers to pages', () => {
        const res = proxy(new NextRequest('https://app.example.test/chat'));

        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    });

    it('keeps the auth-page redirect and secures it too', () => {
        const res = proxy(new NextRequest('https://app.example.test/auth/login', {
            headers: { cookie: 'refreshToken=x' },
        }));

        expect(res.status).toBe(307);
        expect(res.headers.get('location')).toBe('https://app.example.test/chat');
        expect(res.headers.get(REPORT_ONLY)).toContain("'nonce-");
    });

    it('sends a signed-in visitor from the landing page straight to the chat', () => {
        const res = proxy(new NextRequest('https://app.example.test/', {
            headers: { cookie: 'refreshToken=x' },
        }));

        expect(res.status).toBe(307);
        expect(res.headers.get('location')).toBe('https://app.example.test/chat');
        expect(res.headers.get(REPORT_ONLY)).toContain("'nonce-");
    });

    it('serves /about to a signed-in visitor instead of redirecting', () => {
        const res = proxy(new NextRequest('https://app.example.test/about', {
            headers: { cookie: 'refreshToken=x' },
        }));

        expect(res.headers.get('location')).toBeNull();
        expect(res.headers.get('x-middleware-next')).toBe('1');
    });

    it('shows the landing page to a visitor without a session', () => {
        const res = proxy(new NextRequest('https://app.example.test/'));

        expect(res.headers.get('location')).toBeNull();
        expect(res.headers.get('x-middleware-next')).toBe('1');
    });

    it('leaves /api responses without a page CSP', () => {
        process.env.API_PROXY_SECRET = SECRET;
        const res = proxy(new NextRequest('https://app.example.test/api/users/me'));

        expect(res.headers.get(REPORT_ONLY)).toBeNull();
        expect(res.headers.get(ENFORCED)).toBeNull();
        expect(res.headers.get('x-middleware-request-x-nonce')).toBeNull();
    });
});
