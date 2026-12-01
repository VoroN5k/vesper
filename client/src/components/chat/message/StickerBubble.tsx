'use client';

import { useTranslations } from 'next-intl';
import { useSticker } from '@/src/hooks/useSticker';

/** A received sticker: the payload carries only its id; the image comes from GET /stickers/:id. */
export function StickerBubble({ id }: Readonly<{ id: string }>) {
    const t = useTranslations('message');
    const { url, failed } = useSticker(id);
    if (failed) return <span className="text-[13px] italic" style={{ color: 'var(--text-3)' }}>{t('sticker_missing')}</span>;
    return (
        <div className="group/sticker" style={{ width: 120, height: 120 }}>
            {url
                ? <img src={url} alt="sticker" loading="lazy" referrerPolicy="no-referrer"
                       className="w-full h-full object-contain transition-transform duration-200 group-hover/sticker:scale-110" />
                : <div className="w-full h-full rounded-xl skeleton" />}
        </div>
    );
}
