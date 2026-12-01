import { describe, expect, it } from 'vitest';
import { CLIENT_IP_HEADER, PROXY_AUTH_HEADER, edgeClientIp, withProxyAuth } from './proxyAuth';

const SECRET = 's'.repeat(64);

describe('withProxyAuth', () => {
    it('adds the proxy secret and keeps the other headers', () => {
        const out = withProxyAuth(new Headers({ 'content-type': 'application/json' }), SECRET);

        expect(out.get(PROXY_AUTH_HEADER)).toBe(SECRET);
        expect(out.get('content-type')).toBe('application/json');
    });

    it('replaces a value the browser tried to send', () => {
        const out = withProxyAuth(new Headers({ [PROXY_AUTH_HEADER]: 'forged' }), SECRET);

        expect(out.get(PROXY_AUTH_HEADER)).toBe(SECRET);
    });

    it('drops a browser-sent value when no secret is configured (fail closed)', () => {
        for (const secret of [undefined, '', '   ']) {
            const out = withProxyAuth(new Headers({ [PROXY_AUTH_HEADER]: 'forged' }), secret);
            expect(out.has(PROXY_AUTH_HEADER)).toBe(false);
        }
    });

    it('forwards the edge-reported client address', () => {
        const out = withProxyAuth(new Headers(), SECRET, '198.51.100.7');

        expect(out.get(CLIENT_IP_HEADER)).toBe('198.51.100.7');
    });

    it('drops a client address the browser tried to send', () => {
        const forged = new Headers({ [CLIENT_IP_HEADER]: '203.0.113.9' });

        expect(withProxyAuth(forged, SECRET).has(CLIENT_IP_HEADER)).toBe(false);
        expect(withProxyAuth(forged, SECRET, null).has(CLIENT_IP_HEADER)).toBe(false);
        expect(withProxyAuth(forged, SECRET, '198.51.100.7').get(CLIENT_IP_HEADER)).toBe('198.51.100.7');
    });

    it('does not modify the incoming headers', () => {
        const incoming = new Headers();
        withProxyAuth(incoming, SECRET);

        expect(incoming.has(PROXY_AUTH_HEADER)).toBe(false);
    });
});

describe('edgeClientIp', () => {
    const fromEdge = new Headers({ 'fly-client-ip': '198.51.100.7' });

    it('reads Fly-Client-IP only when running on fly.io', () => {
        expect(edgeClientIp(fromEdge, { FLY_APP_NAME: 'vesper-client' })).toBe('198.51.100.7');
        // Off fly, nothing sets that header but the browser itself.
        expect(edgeClientIp(fromEdge, {})).toBeNull();
    });

    it('is null when the edge sent nothing', () => {
        expect(edgeClientIp(new Headers(), { FLY_APP_NAME: 'vesper-client' })).toBeNull();
    });
});
