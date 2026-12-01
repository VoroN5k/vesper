// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/src/lib/axios', () => ({ default: { get, post: vi.fn() } }));

import { TwoFactorSection } from './TwoFactorSection';

afterEach(cleanup);

describe('TwoFactorSection', () => {
    it('a failed 2FA status request shows an error instead of an unhandled rejection', async () => {
        get.mockRejectedValueOnce(new Error('Network Error'));
        render(<TwoFactorSection />);
        expect(await screen.findByText('Помилка')).toBeTruthy();
    });
});
