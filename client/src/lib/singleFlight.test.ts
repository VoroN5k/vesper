import { describe, expect, it, vi } from 'vitest';
import { singleFlight } from './singleFlight';

describe('singleFlight', () => {
    it('ignores calls while the first one is still running', async () => {
        let release!: () => void;
        const fn = vi.fn(() => new Promise<void>(r => { release = r; }));
        const run = singleFlight(fn);

        const first = run();
        const second = run();
        expect(fn).toHaveBeenCalledTimes(1);
        expect(await second).toBe(false);

        release();
        expect(await first).toBe(true);
    });

    it('runs again once the previous call has finished, even after an error', async () => {
        const fn = vi.fn()
            .mockRejectedValueOnce(new Error('boom'))
            .mockResolvedValueOnce(undefined);
        const run = singleFlight(fn);

        await expect(run()).rejects.toThrow('boom');
        expect(await run()).toBe(true);
        expect(fn).toHaveBeenCalledTimes(2);
    });

    it('passes the arguments through', async () => {
        const fn = vi.fn(async (_a: number, _b: string) => {});
        await singleFlight(fn)(1, 'x');
        expect(fn).toHaveBeenCalledWith(1, 'x');
    });
});
