'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useReducedMotion } from '@/src/hooks/useReducedMotion';
import { useTicker } from '@/src/hooks/useOnceScene';
import { cipherNoise } from '@/src/lib/landing/motion';
import { Reveal } from './Reveal';
import { SectionHead } from './SectionHead';
import { EXTERNAL, REPO_URL } from './links';
import s from './landing.module.css';

interface Point { t: string; d: string }

/** The two little isometric scenes: a message flying past a server that reads it, or cannot. */
function Stage({ cipher, envelope }: { cipher: boolean; envelope: string }) {
    const t = useTranslations('landing.how');
    return (
        <div className={s.stage} aria-hidden="true">
            {!cipher && <div className={s.peekLbl}>{t('peek')}</div>}
            <div className={s.iso}>
                <div className={`${s.tile} ${s.tileYou}`}>{t('you')}</div>
                <div className={`${s.tile} ${s.tileSrv} ${cipher ? s.glow : s.peek}`}>{t('server')}</div>
                <div className={`${s.tile} ${s.tileFriend}`}>{t('friend')}</div>
                <div className={`${s.env} ${cipher ? s.cipher : s.plain}`}>{envelope}</div>
            </div>
        </div>
    );
}

export function HowItWorks() {
    const t = useTranslations('landing.how');
    const reduced = useReducedMotion();
    const [envelope, setEnvelope] = useState('v4:Qm9zZ3Zh…');
    useTicker(3200, reduced, () => setEnvelope(`v4:${cipherNoise(10, Math.random)}…`));

    const column = (key: 'usual' | 'vesper') => (t.raw(key) as Point[]).map(p => (
        <div key={p.t} className={s.item}><b>{p.t}</b><span>{p.d}</span></div>
    ));

    return (
        <>
            <SectionHead id="how" label={t('label')} title1={t('title_1')} title2={t('title_2')} lead={t('lead')} />
            <Reveal className={s.cmp}>
                <div className={s.col}>
                    <Stage cipher={false} envelope={t('plain_msg')} />
                    <div className={s.tag}>{t('usual_tag')}</div>
                    <h3 className={s.h3}>{t('usual_title')}</h3>
                    {column('usual')}
                </div>
                <div className={`${s.col} ${s.onList}`}>
                    <Stage cipher envelope={envelope} />
                    <div className={`${s.tag} ${s.tagOn}`}>{t('vesper_tag')}</div>
                    <h3 className={s.h3}>{t('vesper_title')}</h3>
                    {column('vesper')}
                </div>
            </Reveal>
            <Reveal className={s.band}>
                <span>{t('band')}</span>
                <a href={REPO_URL} {...EXTERNAL}>{t('band_link')}</a>
            </Reveal>
        </>
    );
}
