// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { SettingsScreen } from './SettingsScreen';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

afterEach(cleanup);

function renderScreen(section: Parameters<typeof SettingsScreen>[0]['section']) {
    const h = { onOpenSection: vi.fn(), onBack: vi.fn(), onLogout: vi.fn(), onTogglePush: vi.fn() };
    render(
        <NextIntlClientProvider locale="en" messages={en}>
            <SettingsScreen section={section} pushPermission="default" {...h} />
        </NextIntlClientProvider>,
    );
    return h;
}

describe('SettingsScreen', () => {
    it('the main panel has the actions moved from the old sidebar', () => {
        renderScreen(null);
        const a = en.settings.actions;
        for (const label of [a.avatar, a.push, a.report, a.logout]) {
            expect(screen.getAllByText(label).length).toBeGreaterThan(0);
        }
    });

    it('opening a section reports it', () => {
        const h = renderScreen(null);
        fireEvent.click(screen.getByText('Пристрої'));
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
});
