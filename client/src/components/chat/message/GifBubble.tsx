'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { GIF_URL } from '@/src/lib/v4/payload';

/**
 * A received GIF. Loading it tells giphy.com the reader's IP, so nothing is requested
 * until the reader clicks (plan 5b design §2, §7).
 */
export function GifBubble({ id }: Readonly<{ id: string }>) {
    const t = useTranslations('chat');
    const [load, setLoad] = useState(false);

    if (!load) {
        return (
            <button
                type="button"
                onClick={() => setLoad(true)}
                title={t('gif_hint')}
                className="px-3 py-2 rounded-xl text-[12px] font-medium cursor-pointer"
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border)', color: 'var(--text-2)' }}
            >
                {t('gif_load')}
            </button>
        );
    }
    return (
        <div className="relative overflow-hidden rounded-xl" style={{ maxWidth: 280 }}>
            <img
                src={GIF_URL(id)}
                alt="GIF"
                referrerPolicy="no-referrer"
                className="w-full block rounded-xl"
                style={{ maxHeight: 220, objectFit: 'cover' }}
            />
        </div>
    );
}
