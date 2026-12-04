'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useReducedMotion } from '@/src/hooks/useReducedMotion';
import { useOnceScene, useTicker } from '@/src/hooks/useOnceScene';
import { cipherNoise } from '@/src/lib/landing/motion';
import { Reveal } from './Reveal';
import { ARCHITECTURE_URL, EXTERNAL, REPO_URL, SECURITY_URL } from './links';
import s from './landing.module.css';

const COMMAND = '$ vesper --how-it-works';

interface Line { t: string; n: string }

function SeeList({ title, items, className }: { title: string; items: Line[]; className: string }) {
    const id = useId();
    return (
        <div className={className}>
            <h4 id={id}>{title}</h4>
            <ul aria-labelledby={id}>
                {items.map(i => <li key={i.t}>{i.t}{i.n && <small>{i.n}</small>}</li>)}
            </ul>
        </div>
    );
}

/** "For those who want to go deeper": the terminal block with the protocol and what the server sees. */
export function Deeper() {
    const t = useTranslations('landing.deeper');
    const reduced = useReducedMotion();
    const [typed, setTyped] = useState('');
    const [cipher, setCipher] = useState('v4:Qm9zZ3Zh…');
    useTicker(300, reduced, () => setCipher(`v4:${cipherNoise(12, Math.random)}…`));

    const ref = useOnceScene<HTMLDivElement>(0.3, reduced, async sleep => {
        for (let i = 1; i <= COMMAND.length; i++) { setTyped(COMMAND.slice(0, i)); await sleep(45); }
    });

    const flow = t.raw('flow') as Array<{ t: string; d: string }>;
    const stack = t.raw('stack') as Array<{ n: string; d: string }>;

    return (
        <Reveal className={s.deep}>
            <div className={s.deepHead}><i /><i /><i />&nbsp; {t('head')}</div>
            <div className={s.deepIn}>
                <div className={s.typed} ref={ref} aria-hidden="true">{reduced ? COMMAND : typed}</div>
                <h2 className={s.h2}>{t('title_1')}<br /><span className={s.sc}>{t('title_2')}</span></h2>
                <p className={s.sub}>{t('lead')}</p>

                <div className={s.flow}>
                    <div className={s.packet} aria-hidden="true" />
                    {flow.map((step, i) => (
                        <div key={step.t} className={`${s.node} ${i === 2 ? s.nodeSrv : ''}`}>
                            <b>{step.t}</b>
                            {i === 2 ? <span className={s.c}>{cipher}</span> : step.d}
                        </div>
                    ))}
                </div>

                <div className={s.stack}>
                    {stack.map(x => <span key={x.n}>{x.n}<em>{x.d}</em></span>)}
                </div>

                <div className={s.sees}>
                    <SeeList title={t('sees_title')} items={t.raw('sees') as Line[]} className={s.seesY} />
                    <SeeList title={t('not_title')} items={t.raw('not') as Line[]} className={s.seesN} />
                </div>

                <div className={s.deepLinks}>
                    <a href={ARCHITECTURE_URL} {...EXTERNAL}>{t('link_architecture')}</a>
                    <a href={SECURITY_URL} {...EXTERNAL}>{t('link_security')}</a>
                    <a href={REPO_URL} {...EXTERNAL}>{t('link_code')}</a>
                </div>
            </div>
        </Reveal>
    );
}
