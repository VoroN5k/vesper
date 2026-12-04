// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { Landing } from './Landing';
import { ARCHITECTURE_URL, REPO_URL, SECURITY_URL } from './links';
import { mockMatchMedia } from './testUtils';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

beforeEach(() => mockMatchMedia(true));
afterEach(cleanup);

const L = en.landing;
const show = () => render(<NextIntlClientProvider locale="en" messages={en}><Landing signedIn={false} /></NextIntlClientProvider>);
const pageText = () => document.body.textContent ?? '';

describe('landing sections', () => {
    it('section anchors and labels', () => {
        show();
        for (const id of ['how', 'features', 'know']) expect(document.getElementById(id)).toBeTruthy();
        for (const label of [L.how.label, L.features.label, L.know.label]) {
            expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(2); // nav + section
        }
    });

    it('the honest bits are on the page', () => {
        show();
        const text = pageText();
        expect(text).toContain(L.know.items[0].t);           // channels are open
        expect(text).toContain('who talks to whom and when');
        expect(text).toContain(L.deeper.sees[3].n);           // reactions are not encrypted yet
        expect(text).toContain(L.deeper.sees[2].t);           // the disappearing timer
        expect(text).toContain(L.how.vesper[2].t);            // "A swap gets noticed"
        expect(text).toContain('Checking at the very first contact is still to come.');
        expect(text).toContain('If you lose all your devices');
    });

    it('the server-sees and server-does-not-see lists', () => {
        show();
        expect(within(screen.getByRole('list', { name: L.deeper.sees_title })).getAllByRole('listitem')).toHaveLength(6);
        expect(within(screen.getByRole('list', { name: L.deeper.not_title })).getAllByRole('listitem')).toHaveLength(5);
    });

    it('the devices card shows its end state with reduced motion', () => {
        show();
        expect(screen.getByText(L.features.devices.moved)).toBeTruthy();
        expect(screen.getByText(L.features.devices.done)).toBeTruthy();
        expect(screen.getByText('1,240')).toBeTruthy();
        expect(screen.getByText('18')).toBeTruthy();
    });

    it('the disappearing message has vanished and the call has ended with reduced motion', () => {
        show();
        expect(screen.getByText(L.features.chats.gone)).toBeTruthy();
        expect(screen.queryByText(L.features.chats.secret)).toBeNull();
        expect(screen.getByText(L.features.calls.ended)).toBeTruthy();
        expect(screen.getByText(L.features.calls.outgoing)).toBeTruthy();
    });

    it('links out to the repository, in a new tab without referrer', () => {
        show();
        const cases: Array<[string, string]> = [
            [L.deeper.link_architecture, ARCHITECTURE_URL],
            [L.deeper.link_security, SECURITY_URL],
            [L.deeper.link_code, REPO_URL],
            [L.how.band_link, REPO_URL],
        ];
        for (const [name, href] of cases) {
            const a = screen.getByRole('link', { name });
            expect(a.getAttribute('href')).toBe(href);
            expect(a.getAttribute('target')).toBe('_blank');
            expect(a.getAttribute('rel')).toBe('noopener noreferrer');
        }
    });

    it('no other messenger is named', () => {
        show();
        expect(pageText()).not.toMatch(/telegram|whatsapp|signal app|viber/i);
    });
});
