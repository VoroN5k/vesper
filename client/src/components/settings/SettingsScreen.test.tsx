// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { SettingsScreen } from './SettingsScreen';
import { InstantNavContext } from '@/src/components/shell/instantNav';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

afterEach(cleanup);

type Section = Parameters<typeof SettingsScreen>[0]['section'];
const h0 = () => ({ onOpenSection: vi.fn(), onBack: vi.fn(), onLogout: vi.fn(), onTogglePush: vi.fn() });

function screenEl(section: Section, h: ReturnType<typeof h0>, instant = false) {
    return (
        <NextIntlClientProvider locale="en" messages={en}>
            <InstantNavContext.Provider value={instant}>
                <SettingsScreen section={section} pushPermission="default" {...h} />
            </InstantNavContext.Provider>
        </NextIntlClientProvider>
    );
}

function renderScreen(section: Section) {
    const h = h0();
    render(screenEl(section, h));
    return h;
}

describe('SettingsScreen', () => {
    it('About Vesper opens the landing at /about', () => {
        push.mockClear();
        renderScreen(null);
        fireEvent.click(screen.getByRole('button', { name: /About Vesper/ }));
        expect(push).toHaveBeenCalledWith('/about');
    });

    it('Back from a section keeps it on screen while it slides out', () => {
        const h = h0();
        const view = render(screenEl('status', h));
        view.rerender(screenEl(null, h));
        expect(screen.getAllByRole('banner').length).toBe(2);
    });

    it('a Back the browser already animated (iOS swipe) removes the section at once, without a slide', () => {
        const h = h0();
        const view = render(screenEl('status', h, true));
        view.rerender(screenEl(null, h, true));
        expect(screen.getAllByRole('banner').length).toBe(1);
    });

    it('the main panel has the actions moved from the old sidebar', () => {
        renderScreen(null);
        const a = en.settings.actions;
        for (const label of [a.avatar, a.push, a.report, a.logout]) {
            expect(screen.getAllByText(label).length).toBeGreaterThan(0);
        }
    });

    it('opening a section reports it', () => {
        const h = renderScreen(null);
        fireEvent.click(screen.getByText(en.settings.sections.devices));
        expect(h.onOpenSection).toHaveBeenCalledWith('devices');
    });

    it('a section header Back calls onBack', () => {
        const h = renderScreen('status');
        const header = screen.getAllByRole('banner').at(-1)!;
        fireEvent.click(within(header).getAllByRole('button')[0]);
        expect(h.onBack).toHaveBeenCalled();
    });

    it('logout asks for confirmation first', () => {
        const h = renderScreen(null);
        fireEvent.click(screen.getByText(en.settings.actions.logout));
        expect(h.onLogout).not.toHaveBeenCalled();
        const dialog = screen.getByRole('dialog');
        fireEvent.click(within(dialog).getByText(en.settings.actions.logout));
        expect(h.onLogout).toHaveBeenCalled();
    });

    it('a section header has an icon-only Back with an accessible name and a one-line title', () => {
        renderScreen('2fa');
        const header = screen.getAllByRole('banner').at(-1)!;
        const back = within(header).getByRole('button', { name: en.chatHeader.back });
        expect(back.textContent).toBe('');
        expect(within(header).getByRole('heading').className).toContain('truncate');
    });

    it('section titles and rows follow the interface language', () => {
        renderScreen('appearance');
        expect(screen.getAllByText(en.settings.sections.appearance).length).toBeGreaterThan(0);
        expect(screen.getByText(en.settings.language.label)).toBeTruthy();
        cleanup();
        renderScreen(null);
        expect(screen.getByText(en.settings.sections.security)).toBeTruthy();
        expect(screen.queryByText('Безпека')).toBeNull();
    });
});
