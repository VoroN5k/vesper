'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useReducedMotion } from '@/src/hooks/useReducedMotion';
import { cipherNoise, seededRandom } from '@/src/lib/landing/motion';
import s from './landing.module.css';

interface Line { who: 'her' | 'me'; text: string }
interface Bubble extends Line { id: number; time: string }
interface SrvRow { id: number; who: 'her' | 'me'; noise: string }

const MAX_ROWS = 8;
const NOISE_LEN = 44;

const clock = () => {
    const d = new Date();
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const keep = <T,>(list: T[], item: T) => [...list, item].slice(-MAX_ROWS);

/**
 * The hero's two screens: a chat as the two friends see it, and the same messages as the
 * server sees them (who to whom, and noise). The server column is built only from the
 * direction and random noise, never from the text.
 */
export function HeroDemo() {
    const t = useTranslations('landing.demo');
    const reduced = useReducedMotion();
    // Memoised on t so the effect below does not restart on every render.
    const script = useMemo(() => t.raw('script') as Line[], [t]);
    const youId = useId();
    const srvId = useId();

    const still = useMemo(() => {
        const rand = seededRandom(42);
        const time = clock();
        return {
            bubbles: script.map((m, id) => ({ ...m, id, time })),
            rows: script.map((m, id) => ({ id, who: m.who, noise: cipherNoise(NOISE_LEN, rand) })),
        };
    }, [script]);

    const [bubbles, setBubbles] = useState<Bubble[]>([]);
    const [rows, setRows] = useState<SrvRow[]>([]);
    const [herTyping, setHerTyping] = useState(false);
    const [typed, setTyped] = useState('');

    useEffect(() => {
        if (reduced) return;
        let alive = true;
        let nextId = 0;
        const timers = new Set<ReturnType<typeof setTimeout>>();
        // A sleep that never wakes after unmount: the loop simply stops there.
        const sleep = (ms: number) => new Promise<void>(resolve => {
            const id = setTimeout(() => { timers.delete(id); if (alive) resolve(); }, ms);
            timers.add(id);
        });

        const addRow = (who: Line['who']) => {
            const id = nextId++;
            setRows(r => keep(r, { id, who, noise: cipherNoise(NOISE_LEN, Math.random) }));
            void (async () => {
                for (let i = 0; i < 10; i++) {
                    await sleep(45);
                    setRows(r => r.map(row => (row.id === id ? { ...row, noise: cipherNoise(NOISE_LEN, Math.random) } : row)));
                }
            })();
        };
        const addBubble = (m: Line) => setBubbles(b => keep(b, { ...m, id: nextId++, time: clock() }));

        void (async () => {
            for (;;) {
                for (const m of script) {
                    if (m.who === 'her') {
                        setHerTyping(true);
                        await sleep(1300);
                        setHerTyping(false);
                        addRow(m.who);
                        await sleep(250);
                        addBubble(m);
                    } else {
                        const chars = [...m.text];
                        for (let i = 1; i <= chars.length; i++) {
                            setTyped(chars.slice(0, i).join(''));
                            await sleep(70);
                        }
                        await sleep(300);
                        setTyped('');
                        addBubble(m);
                        await sleep(200);
                        addRow(m.who);
                    }
                    await sleep(1100);
                }
                await sleep(1500);
            }
        })();

        return () => {
            alive = false;
            timers.forEach(clearTimeout);
            timers.clear();
        };
    }, [reduced, script]);

    const shownBubbles = reduced ? still.bubbles : bubbles;
    const shownRows = reduced ? still.rows : rows;
    const typing = !reduced && herTyping;

    return (
        <div className={s.screens}>
            <section aria-labelledby={youId}>
                <div className={s.phone}>
                    <div className={s.bar}>
                        <div className={s.av} />
                        <div>{t('contact')}<small className={typing ? s.typing : undefined}>{typing ? t('typing') : t('online')}</small></div>
                    </div>
                    <div className={s.msgs}>
                        {shownBubbles.map(b => (
                            <div key={b.id} className={`${s.b} ${b.who === 'me' ? s.me : ''}`}>
                                {b.text}<span className={s.t}>{b.time}</span>
                            </div>
                        ))}
                        {typing && <div className={s.dotsT} aria-hidden="true"><i /><i /><i /></div>}
                    </div>
                    <div className={s.inp} aria-hidden="true"><div>{typed}{!reduced && <span className={s.caret} />}</div><b /></div>
                </div>
                <div className={s.cap} id={youId}>{t('you_see')}</div>
            </section>
            <section aria-labelledby={srvId}>
                <div className={s.srv}>
                    <div className={s.srvHead} id={srvId}>{t('server_sees')}</div>
                    <div className={s.srvBody}>
                        {shownRows.map(r => (
                            <div key={r.id} data-row="" className={s.srvRow}>
                                <span className={s.k}>{t('from')}</span> {r.who === 'me' ? '7c1e…' : 'a93f…'} <span className={s.k}>→</span> {r.who === 'me' ? 'a93f…' : '7c1e…'}
                                <br /><span className={s.c}>{r.noise}</span>
                            </div>
                        ))}
                    </div>
                </div>
                <div className={s.cap}>&nbsp;</div>
            </section>
        </div>
    );
}
