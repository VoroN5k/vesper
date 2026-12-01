// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Message } from '@/src/types/conversation.types';
import { useMessageSelection } from './useMessageSelection';

const m = (id: number, over: Partial<Message> = {}): Message =>
    ({ id, content: 'x', senderId: 1, conversationId: 5, createdAt: '2026-12-02T10:00:00Z', isRead: true, deletedAt: null, ...over });

function mount(convId: number, messages: Message[]) {
    return renderHook(({ c, ms }) => useMessageSelection(c, ms), { initialProps: { c: convId, ms: messages } });
}

describe('useMessageSelection', () => {
    it('start selects the message and activates selection', () => {
        const list = [m(1), m(2)];
        const { result } = mount(5, list);
        expect(result.current.active).toBe(false);
        act(() => result.current.start(list[0]));
        expect(result.current.active).toBe(true);
        expect(result.current.selected.map(x => x.id)).toEqual([1]);
    });

    it('toggle adds and removes; removing the last one ends selection', () => {
        const list = [m(1), m(2)];
        const { result } = mount(5, list);
        act(() => result.current.start(list[0]));
        act(() => result.current.toggle(list[1]));
        expect(result.current.selected.map(x => x.id)).toEqual([1, 2]);
        act(() => result.current.toggle(list[0]));
        act(() => result.current.toggle(list[1]));
        expect(result.current.active).toBe(false);
    });

    it('toggle past 30 is refused and sets atCap', () => {
        const list = Array.from({ length: 31 }, (_, i) => m(i + 1));
        const { result } = mount(5, list);
        act(() => result.current.start(list[0]));
        for (let i = 1; i < 31; i++) act(() => result.current.toggle(list[i]));
        expect(result.current.selected).toHaveLength(30);
        expect(result.current.atCap).toBe(true);
    });

    it('a message deleted or gone on another device drops out', () => {
        const list = [m(1), m(2)];
        const { result, rerender } = mount(5, list);
        act(() => result.current.start(list[0]));
        act(() => result.current.toggle(list[1]));
        rerender({ c: 5, ms: [m(1, { deletedAt: '2026-12-02T10:05:00Z' })] });
        expect(result.current.selected).toEqual([]);
        expect(result.current.active).toBe(false);
    });

    it('switching chats clears the selection', () => {
        const list = [m(1)];
        const { result, rerender } = mount(5, list);
        act(() => result.current.start(list[0]));
        rerender({ c: 6, ms: list });
        expect(result.current.active).toBe(false);
    });

    it('clear ends selection; keepOnly leaves just the failed ones', () => {
        const list = [m(1), m(2), m(3)];
        const { result } = mount(5, list);
        act(() => result.current.start(list[0]));
        act(() => result.current.toggle(list[1]));
        act(() => result.current.toggle(list[2]));
        act(() => result.current.keepOnly([2]));
        expect(result.current.selected.map(x => x.id)).toEqual([2]);
        act(() => result.current.clear());
        expect(result.current.active).toBe(false);
    });

    it('selected messages come in chat order, not tap order (forward keeps the conversation order)', () => {
        const list = [m(1), m(2), m(3)];
        const { result } = mount(5, list);
        act(() => result.current.start(list[2]));
        act(() => result.current.toggle(list[0]));
        act(() => result.current.toggle(list[1]));
        expect(result.current.selected.map(x => x.id)).toEqual([1, 2, 3]);
    });
});
