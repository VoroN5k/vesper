// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { MessageAction } from '@/src/lib/chat/messageActions';
import { MessageMenu, QUICK_REACTIONS } from './MessageMenu';

afterEach(() => { cleanup(); vi.useRealTimers(); });

function open(actions: MessageAction[]) {
    const h = { onAction: vi.fn(), onReact: vi.fn(), onClose: vi.fn() };
    render(
        <NextIntlClientProvider locale="en" messages={en}>
            <MessageMenu at={{ clientX: 20, clientY: 20 }} actions={actions} {...h} />
        </NextIntlClientProvider>,
    );
    return h;
}

describe('MessageMenu', () => {
    it('the quick reactions are the spec set, in order', () => {
        expect(QUICK_REACTIONS).toEqual(['❤️', '😂', '👍', '🔥', '😮', '😢']);
    });

    it('shows only the given actions, in spec order', () => {
        open(['reply', 'copy', 'select', 'delete']);
        const labels = screen.getAllByRole('menuitem').map(b => b.textContent);
        const a = en.message.actions;
        expect(labels).toEqual([a.reply, a.copy, a.select, a.delete]);
    });

    it('delete is styled as danger', () => {
        open(['reply', 'delete']);
        const del = screen.getByRole('menuitem', { name: en.message.actions.delete });
        expect(del.getAttribute('style')).toContain('var(--red)');
    });

    it('an action calls onAction and closes', () => {
        const h = open(['reply', 'edit']);
        fireEvent.click(screen.getByRole('menuitem', { name: en.message.actions.edit }));
        expect(h.onAction).toHaveBeenCalledWith('edit');
        expect(h.onClose).toHaveBeenCalled();
    });

    it('a quick reaction calls onReact and closes', () => {
        const h = open(['reply']);
        fireEvent.click(screen.getByRole('button', { name: '🔥' }));
        expect(h.onReact).toHaveBeenCalledWith('🔥');
        expect(h.onClose).toHaveBeenCalled();
    });

    it('"+" opens the full emoji picker', () => {
        open(['reply']);
        const before = screen.getAllByRole('button').length;
        fireEvent.click(screen.getByRole('button', { name: en.message.more_reactions }));
        expect(screen.getAllByRole('button').length).toBeGreaterThan(before);
    });

    it('Escape closes', () => {
        vi.useFakeTimers();
        const h = open(['reply']);
        act(() => { vi.runAllTimers(); });
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(h.onClose).toHaveBeenCalled();
    });
});
