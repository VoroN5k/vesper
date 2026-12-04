// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { Landing } from './Landing';
import { mockMatchMedia } from './testUtils';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

beforeEach(() => mockMatchMedia(true));
afterEach(cleanup);

const REPO = 'https://github.com/VoroN5k/messenger-web-app';
const show = (signedIn: boolean) =>
    render(<NextIntlClientProvider locale="en" messages={en}><Landing signedIn={signedIn} /></NextIntlClientProvider>);
const hrefs = (name: RegExp) => screen.queryAllByRole('link', { name }).map(a => a.getAttribute('href'));

describe('Landing', () => {
    it('guest sees sign-up and sign-in, both in the nav and the final call to action', () => {
        show(false);
        expect(hrefs(/^Create account/).filter(h => h === '/auth/register').length).toBeGreaterThanOrEqual(2);
        expect(hrefs(/^Sign in$/).filter(h => h === '/auth/login').length).toBeGreaterThanOrEqual(2);
        expect(hrefs(/^Open chats/)).toEqual([]);
    });

    it('signed-in visitor sees Open chats instead of sign-in', () => {
        show(true);
        expect(hrefs(/^Open chats/).length).toBeGreaterThanOrEqual(2);
        expect(hrefs(/^Open chats/).every(h => h === '/chat')).toBe(true);
        const all = screen.getAllByRole('link').map(a => a.getAttribute('href'));
        expect(all).not.toContain('/auth/login');
        expect(all).not.toContain('/auth/register');
    });

    it('footer links go to GitHub in a new tab without referrer', () => {
        show(false);
        const footer = screen.getByRole('contentinfo');
        const security = within(footer).getByRole('link', { name: 'Security' });
        const license = within(footer).getByRole('link', { name: 'License' });
        expect(security.getAttribute('href')).toBe(`${REPO}/blob/main/SECURITY.md`);
        expect(license.getAttribute('href')).toBe(`${REPO}/blob/main/LICENSE`);
        for (const a of [security, license]) {
            expect(a.getAttribute('target')).toBe('_blank');
            expect(a.getAttribute('rel')).toContain('noopener');
            expect(a.getAttribute('rel')).toContain('noreferrer');
        }
    });

    it('has a language switch', () => {
        show(false);
        expect(screen.getAllByRole('button', { name: /UA|EN/ }).length).toBeGreaterThanOrEqual(1);
    });
});
