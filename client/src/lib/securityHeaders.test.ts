import { describe, expect, it } from 'vitest';
import { buildCsp, cspHeaderName, makeNonce, staticSecurityHeaders } from './securityHeaders';

const base = {
    nonce: 'abc',
    socketUrl: 'https://api.example.test/',
    supabaseUrl: 'https://sb.example.test',
    dev: false,
};

/** Tokens of one directive, or null when the directive is absent. */
function directive(csp: string, name: string): string[] | null {
    for (const part of csp.split(';')) {
        const [head, ...rest] = part.trim().split(/\s+/);
        if (head === name) return rest;
    }
    return null;
}

describe('buildCsp', () => {
    it('allows scripts only by nonce, strict-dynamic and wasm in production', () => {
        expect(directive(buildCsp(base), 'script-src')).toEqual([
            "'self'", "'nonce-abc'", "'strict-dynamic'", "'wasm-unsafe-eval'",
        ]);
    });

    it("adds 'unsafe-eval' only in dev and never 'unsafe-inline' for scripts", () => {
        const prod = directive(buildCsp(base), 'script-src');
        const dev = directive(buildCsp({ ...base, dev: true }), 'script-src');
        expect(prod).not.toContain("'unsafe-eval'");
        expect(dev).toContain("'unsafe-eval'");
        expect(prod).not.toContain("'unsafe-inline'");
        expect(dev).not.toContain("'unsafe-inline'");
    });

    it('lets the page talk to the socket (https and wss), Supabase and Giphy search', () => {
        const connect = directive(buildCsp(base), 'connect-src');
        expect(connect).toEqual(expect.arrayContaining([
            "'self'", 'https://api.example.test', 'wss://api.example.test',
            'https://sb.example.test', 'https://api.giphy.com',
        ]));
    });

    it('maps a local http socket to ws', () => {
        const connect = directive(buildCsp({ ...base, socketUrl: 'http://localhost:4000' }), 'connect-src');
        expect(connect).toEqual(expect.arrayContaining(['http://localhost:4000', 'ws://localhost:4000']));
    });

    it('allows decrypted blobs and the known image and media hosts', () => {
        const csp = buildCsp(base);
        expect(directive(csp, 'img-src')).toEqual(expect.arrayContaining([
            "'self'", 'blob:', 'data:', 'https://sb.example.test',
            'https://*.giphy.com', 'https://openmoji.org',
        ]));
        expect(directive(csp, 'media-src')).toEqual(expect.arrayContaining([
            "'self'", 'blob:', 'https://sb.example.test',
        ]));
    });

    it('allows the Giphy media shards the picker previews come from (media0..media4)', () => {
        // Found in the 2026-12-01 browser pass: search results point at mediaN.giphy.com.
        const img = directive(buildCsp(base), 'img-src');
        expect(img).toContain('https://*.giphy.com');
        expect(img).not.toContain('https://media.giphy.com');
    });

    it('omits a missing or invalid origin instead of writing a bogus token', () => {
        for (const supabaseUrl of [undefined, '', 'not a url']) {
            const csp = buildCsp({ ...base, supabaseUrl });
            const tokens = csp.split(/[\s;]+/);
            expect(tokens).not.toContain('undefined');
            expect(tokens).not.toContain('not');
            expect(csp).not.toMatch(/;\s*;/);
        }
    });

    it('sets the fixed directives exactly', () => {
        const csp = buildCsp(base);
        expect(directive(csp, 'default-src')).toEqual(["'self'"]);
        expect(directive(csp, 'style-src')).toEqual(["'self'", "'unsafe-inline'"]);
        expect(directive(csp, 'worker-src')).toEqual(["'self'", 'blob:']);
        expect(directive(csp, 'font-src')).toEqual(["'self'"]);
        expect(directive(csp, 'object-src')).toEqual(["'none'"]);
        expect(directive(csp, 'base-uri')).toEqual(["'none'"]);
        expect(directive(csp, 'form-action')).toEqual(["'self'"]);
        expect(directive(csp, 'frame-ancestors')).toEqual(["'none'"]);
        expect(directive(csp, 'manifest-src')).toEqual(["'self'"]);
    });
});

describe('cspHeaderName', () => {
    it('enforces only when asked', () => {
        expect(cspHeaderName(true)).toBe('Content-Security-Policy');
        expect(cspHeaderName(false)).toBe('Content-Security-Policy-Report-Only');
    });
});

describe('staticSecurityHeaders', () => {
    it('sets the hardening headers and HSTS outside dev', () => {
        expect(staticSecurityHeaders(false)).toEqual({
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        });
    });

    it('leaves HSTS out in dev (plain http localhost)', () => {
        expect(staticSecurityHeaders(true)).not.toHaveProperty('Strict-Transport-Security');
    });
});

describe('makeNonce', () => {
    it('returns a fresh 128-bit base64 value each call', () => {
        const a = makeNonce();
        const b = makeNonce();
        expect(a).not.toBe(b);
        expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    });
});
