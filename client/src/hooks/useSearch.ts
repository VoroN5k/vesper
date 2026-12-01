import { useState, useEffect, useCallback, useRef } from 'react';
import api from '@/src/lib/axios';
import { ConversationType, Message } from '@/src/types/conversation.types';
import { getErrorName } from '@/src/lib/errors';
import { asServerMessage, toDisplayMessage } from '@/src/lib/v4/messageView';
import { useMessaging } from '@/src/hooks/useMessaging';

const sessionCache = new Map<number, Message[]>();

export const useSearch = (
    conversationId: number | undefined,
    conversationType: ConversationType | undefined,
) => {
    const [query,       setQuery]       = useState('');
    const [results,     setResults]     = useState<Message[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [isOpen,      setIsOpen]      = useState(false);
    const [loadedCount, setLoadedCount] = useState(0);

    const messenger = useMessaging();
    const messengerRef = useRef(messenger);
    useEffect(() => { messengerRef.current = messenger; }, [messenger]);

    const abortRef    = useRef<AbortController | null>(null);
    const timerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);
    const prevConvRef = useRef<number | undefined>(undefined);

    // Loads the whole history for client-side search. Until v4 messaging (M2 plan 5)
    // only public channel text is searchable; other chats have nothing readable.
    const fetchAllDecrypted = useCallback(async (
        convId:   number,
        convType: ConversationType | undefined,
        signal:   AbortSignal,
    ): Promise<Message[]> => {
        const cached = sessionCache.get(convId);
        if (cached) return cached;

        const all: Message[] = [];
        let cursor: number | undefined;
        let hasMore = true;

        while (hasMore && !signal.aborted) {
            const url = cursor
                ? `/conversations/${convId}/messages?cursor=${cursor}`
                : `/conversations/${convId}/messages`;

            const res = await api.get(url, { signal });
            if (signal.aborted) break;

            const raw = res.data;
            const data: Message[] = Array.isArray(raw) ? raw : (raw?.messages ?? []);

            if (!data.length) break;
            if (data.length < 30) hasMore = false;

            const decrypted: Message[] = [];
            for (const m of data) {
                const mm = messengerRef.current;
                const conv = convType === 'DIRECT' || convType === 'GROUP' ? { id: convId, type: convType } : null;
                const shown = mm && conv ? await mm.show(conv, asServerMessage(m), 'http') : undefined;
                decrypted.push(toDisplayMessage(m, convType, shown));
            }

            all.unshift(...decrypted);
            cursor = data[0].id; // Найстаріше повідомлення для наступної сторінки

            setLoadedCount(all.length);
        }

        if (!signal.aborted) sessionCache.set(convId, all);

        return all;
    }, []);

    // Головний ефект пошуку
    useEffect(() => {
        abortRef.current?.abort();
        if (timerRef.current) clearTimeout(timerRef.current);

        if (!isOpen || !conversationId || query.trim().length < 2) {
            setResults((prev) => prev.length ? [] : prev);
            setIsSearching(false);
            setLoadedCount(0);
            return;
        }

        timerRef.current = setTimeout(async () => {
            const ctrl = new AbortController();
            abortRef.current = ctrl;

            setIsSearching(true);
            setResults([]);
            setLoadedCount(0);

            try {
                // Завантажуємо та розшифровуємо всі повідомлення
                const all = await fetchAllDecrypted(conversationId, conversationType, ctrl.signal);
                if (ctrl.signal.aborted) return;

                // Фільтруємо суто локально
                const q = query.trim().toLowerCase();
                const found = all.filter(
                    (m) => !m.deletedAt && m.content?.toLowerCase().includes(q),
                );

                if (!ctrl.signal.aborted) setResults(found);
            } catch (err: unknown) {
                if (getErrorName(err) !== 'CanceledError' && getErrorName(err) !== 'AbortError') {
                    console.error('[useSearch]', err);
                }
                if (!ctrl.signal.aborted) setResults([]);
            } finally {
                if (!ctrl.signal.aborted) {
                    setIsSearching(false);
                    setLoadedCount(0);
                }
            }
        }, 400);

        return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }, [query, conversationId, isOpen, conversationType, fetchAllDecrypted]);

    // Інвалідація кешу при зміні відкритого чату
    useEffect(() => {
        if (prevConvRef.current !== undefined && prevConvRef.current !== conversationId) {
            abortRef.current?.abort();
            if (timerRef.current) clearTimeout(timerRef.current);
            setIsOpen(false);
            setQuery('');
            setResults([]);
            setLoadedCount(0);
            setIsSearching(false);
        }
        prevConvRef.current = conversationId;
    }, [conversationId]);

    const close = useCallback(() => {
        abortRef.current?.abort();
        if (timerRef.current) clearTimeout(timerRef.current);
        setIsOpen(false);
        setQuery('');
        setResults([]);
        setLoadedCount(0);
        setIsSearching(false);
    }, []);

    return { query, setQuery, results, isSearching, isOpen, setIsOpen, close, loadedCount };
};