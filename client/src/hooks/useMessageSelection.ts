'use client';

import { useCallback, useMemo, useState } from 'react';
import type { Message } from '@/src/types/conversation.types';
import { MAX_SELECTION } from '@/src/lib/chat/messageActions';

/**
 * Multi-select of messages ("Вибрати"). Only ids are kept: the selected messages are read from the
 * live list, so one deleted or gone on another device drops out by itself. A chat switch clears it.
 */
export function useMessageSelection(convId: number | undefined, messages: Message[]) {
    const [ids, setIds] = useState<number[]>([]);
    const [atCap, setAtCap] = useState(false);
    const [forConv, setForConv] = useState(convId);
    if (convId !== forConv) {
        setForConv(convId);
        setIds([]);
        setAtCap(false);
    }

    // In chat order (not tap order), so a forward keeps the conversation's order.
    const selected = useMemo(() => {
        const chosen = new Set(ids);
        return messages.filter(m => m.id !== undefined && !m.deletedAt && chosen.has(m.id));
    }, [ids, messages]);

    const start = useCallback((msg: Message) => {
        if (msg.id === undefined) return;
        setIds([msg.id]);
        setAtCap(false);
    }, []);

    const toggle = useCallback((msg: Message) => {
        const id = msg.id;
        if (id === undefined) return;
        setIds(prev => {
            if (prev.includes(id)) { setAtCap(false); return prev.filter(x => x !== id); }
            if (prev.length >= MAX_SELECTION) { setAtCap(true); return prev; }
            return [...prev, id];
        });
    }, []);

    const clear = useCallback(() => { setIds([]); setAtCap(false); }, []);
    const keepOnly = useCallback((keep: number[]) => { setIds(prev => prev.filter(id => keep.includes(id))); setAtCap(false); }, []);

    return { selected, active: selected.length > 0, start, toggle, clear, keepOnly, atCap };
}
