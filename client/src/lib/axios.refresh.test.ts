// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { useAuthStore } from '@/src/store/useAuthStore';
import { refreshAccessToken } from './axios';

// An unsigned JWT is enough: the client only decodes the claims, the server verifies.
function jwt(claims: Record<string, unknown>): string {
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.sig`;
}

afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ user: null, accessToken: null });
});

describe('refreshAccessToken', () => {
    it('restores the user from the token when the stored user is gone (iOS home-screen app, evicted storage)', async () => {
        const token = jwt({ sub: 7, nickname: 'alice', email: 'alice@example.test', role: 'USER', avatarUrl: null, sid: 's', exp: 9e9 });
        vi.spyOn(axios, 'post').mockResolvedValue({ data: { accessToken: token } });
        useAuthStore.setState({ user: null, accessToken: null });

        await expect(refreshAccessToken()).resolves.toBe(token);

        expect(useAuthStore.getState().accessToken).toBe(token);
        expect(useAuthStore.getState().user).toMatchObject({ id: 7, nickname: 'alice' });
    });

    it('keeps the stored user when there is one', async () => {
        const token = jwt({ sub: 7, nickname: 'alice-renamed', email: 'a@example.test', role: 'USER', avatarUrl: null, exp: 9e9 });
        vi.spyOn(axios, 'post').mockResolvedValue({ data: { accessToken: token } });
        useAuthStore.setState({ user: { id: 7, nickname: 'alice', statusEmoji: '🌙' }, accessToken: 'old' });

        await refreshAccessToken();

        expect(useAuthStore.getState().user).toEqual({ id: 7, nickname: 'alice', statusEmoji: '🌙' });
    });

    it('a refused refresh (no cookie) gives up after one short retry and goes to login', async () => {
        vi.useFakeTimers();
        const err = Object.assign(new Error('401'), { isAxiosError: true, response: { status: 401 } });
        const post = vi.spyOn(axios, 'post').mockImplementation(async (url: string) => {
            if (url.endsWith('/auth/logout')) return { data: {} };
            throw err;
        });
        const assign = vi.fn();
        vi.stubGlobal('location', { ...window.location, pathname: '/chat', assign });

        const result = refreshAccessToken();
        await vi.advanceTimersByTimeAsync(1500);
        await expect(result).resolves.toBeNull();

        const refreshCalls = post.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'));
        expect(refreshCalls).toHaveLength(2);
        expect(assign).toHaveBeenCalledWith('/auth/login');
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
});
