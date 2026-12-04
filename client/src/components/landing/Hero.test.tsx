// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import uk from '@/messages/uk.json';
import { Hero } from './Hero';
import { mockMatchMedia } from './testUtils';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(() => { cleanup(); vi.useRealTimers(); });

const d = en.landing.demo;
const show = (signedIn = false) =>
    render(<NextIntlClientProvider locale="en" messages={en}><Hero signedIn={signedIn} /></NextIntlClientProvider>);

describe('Hero', () => {
    it('with reduced motion the whole conversation is shown at once', () => {
        mockMatchMedia(true);
        show();
        const chat = screen.getByRole('region', { name: d.you_see });
        for (const m of d.script) expect(within(chat).getByText(m.text)).toBeTruthy();
    });

    it('the server view never shows the words of a message', () => {
        mockMatchMedia(true);
        show();
        const server = screen.getByRole('region', { name: d.server_sees });
        const text = server.textContent ?? '';
        const words = d.script.flatMap(m => m.text.split(/[^\p{L}]+/u)).filter(w => w.length >= 4);
        expect(words.length).toBeGreaterThan(3);
        for (const w of words) expect(text).not.toContain(w);
        expect(server.querySelectorAll('[data-row]').length).toBe(d.script.length);
    });

    it('the headline is the final text with reduced motion', () => {
        mockMatchMedia(true);
        show();
        expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(en.landing.hero.title_2);
    });

    it('hero buttons follow the session', () => {
        mockMatchMedia(true);
        show(false);
        expect(screen.getByRole('link', { name: /^Create account/ }).getAttribute('href')).toBe('/auth/register');
        expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
        cleanup();
        show(true);
        expect(screen.getByRole('link', { name: /^Open chats/ }).getAttribute('href')).toBe('/chat');
        expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    });

    it('stops all timers when it leaves the page', async () => {
        mockMatchMedia(false);
        vi.useFakeTimers();
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { unmount } = show();
        await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
        expect(vi.getTimerCount()).toBeGreaterThan(0);
        unmount();
        await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
        expect(vi.getTimerCount()).toBe(0);
        expect(errors).not.toHaveBeenCalled();
        errors.mockRestore();
    });

    it('switching the language mid-conversation restarts the demo without duplicate keys', async () => {
        mockMatchMedia(false);
        vi.useFakeTimers();
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const view = render(<NextIntlClientProvider locale="en" messages={en}><Hero signedIn={false} /></NextIntlClientProvider>);
        await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
        view.rerender(<NextIntlClientProvider locale="uk" messages={uk}><Hero signedIn={false} /></NextIntlClientProvider>);
        await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
        const keyErrors = errors.mock.calls.filter(c => String(c[0]).includes('same key'));
        expect(keyErrors).toEqual([]);
        expect(screen.queryByText(en.landing.demo.script[0].text)).toBeNull();
        errors.mockRestore();
    });

    it('the headline keeps the space of its final text while it decodes', async () => {
        mockMatchMedia(false);
        vi.useFakeTimers();
        show();
        await act(async () => { await vi.advanceTimersByTimeAsync(80); });
        const h1 = screen.getByRole('heading', { level: 1 });
        const ghost = h1.querySelector('[data-ghost]');
        expect(ghost?.textContent).toBe(en.landing.hero.title_2);
        expect(h1.querySelector('[data-decoding]')?.textContent).not.toBe(en.landing.hero.title_2);
    });
});
