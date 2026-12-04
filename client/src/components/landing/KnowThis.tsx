'use client';

import { useTranslations } from 'next-intl';
import { Reveal } from './Reveal';
import s from './landing.module.css';

export function KnowThis() {
    const t = useTranslations('landing.know');
    const items = t.raw('items') as Array<{ t: string; d: string }>;
    return (
        <Reveal id="know" className={s.know}>
            <div>
                <div className={s.label}>{t('label')}</div>
                <h2 className={s.h2}>{t('title')}</h2>
            </div>
            <div className={s.knowGrid}>
                {items.map(i => <div key={i.t}><h4>{i.t}</h4><p>{i.d}</p></div>)}
            </div>
        </Reveal>
    );
}
