'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Emblem } from '@/src/components/ui/Emblem';
import { useReducedMotion } from '@/src/hooks/useReducedMotion';
import { decodeDone, decodeFrame } from '@/src/lib/landing/motion';
import { Cta } from './Cta';
import { HeroDemo } from './HeroDemo';
import s from './landing.module.css';

/** Second headline line "decodes" from noise once, as if it had just been decrypted. */
function useDecoded(target: string, reduced: boolean): string {
    const [frame, setFrame] = useState<number | null>(null);
    useEffect(() => {
        if (reduced) return;
        let f = 0;
        const id = setInterval(() => {
            f += 1;
            setFrame(decodeDone(target, f) ? null : f);
            if (decodeDone(target, f)) clearInterval(id);
        }, 40);
        return () => clearInterval(id);
    }, [target, reduced]);
    return frame === null || reduced ? target : decodeFrame(target, frame, Math.random);
}

export function Hero({ signedIn }: { signedIn: boolean }) {
    const t = useTranslations('landing.hero');
    const reduced = useReducedMotion();
    const title2 = t('title_2');
    const decoded = useDecoded(title2, reduced);
    const locale = useLocale();

    return (
        <section className={`${s.rail} ${s.hero}`}>
            <div className={s.heroL}>
                <span className={s.hello}><Emblem title="" />{t('badge')}</span>
                <h1 className={s.h1} aria-label={`${t('title_1')} ${title2}`}>
                    {t('title_1')}<br />
                    {/* The final text holds the space; the decoding noise is drawn over it, so the
                        page below never jumps while the noise wraps differently. */}
                    <span className={`${s.sc} ${s.decode}`} aria-hidden="true">
                        <span data-ghost="" className={s.ghost}>{title2}</span>
                        <span data-decoding="" className={s.decoding}>{decoded}</span>
                    </span>
                </h1>
                <p className={s.lead}>{t('lead')}</p>
                <div className={s.ctas}><Cta signedIn={signedIn} /></div>
                <p className={s.small}>{t('note')}</p>
            </div>
            <div className={s.heroR}>
                <div className={s.sky} />
                <div className={s.moon} />
                {/* Remount on a language switch: a fresh conversation, not two half-merged ones. */}
                <HeroDemo key={locale} />
            </div>
        </section>
    );
}
