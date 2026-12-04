'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useReducedMotion } from '@/src/hooks/useReducedMotion';
import { useOnceScene } from '@/src/hooks/useOnceScene';
import { easeOutCubic } from '@/src/lib/landing/motion';
import { Cam, Check, Img, Laptop, Mic, Mobile, Phone, Play, Timer } from './icons';
import { Reveal } from './Reveal';
import { SectionHead } from './SectionHead';
import s from './landing.module.css';

interface ChatRow { a: string; name: string; time: string; last: string; icon?: 'mic' | 'img'; unread?: string }

const BARS = [6, 10, 14, 9, 17, 12, 7, 15, 19, 11, 8, 13, 18, 10, 6, 12, 16, 9, 7, 11, 14, 8, 5, 9];
const ttlLabel = (sec: number) => `0:0${sec}`;

export function Marquee() {
    const items = useTranslations('landing.features').raw('marquee') as string[];
    return (
        <div className={`${s.rail} ${s.strip}`}>
            <div className={s.track}>
                {items.map(f => <span key={f}>{f}</span>)}
                {items.map(f => <span key={`again-${f}`} aria-hidden="true">{f}</span>)}
            </div>
        </div>
    );
}

/** Chats card: a chat list and a conversation; voice playback fills in, a timed message vanishes. */
function ChatsCard({ reduced }: { reduced: boolean }) {
    const t = useTranslations('landing.features.chats');
    const rows = t.raw('rows') as ChatRow[];
    const [played, setPlayed] = useState(0);
    const [left, setLeft] = useState(8);
    const [phase, setPhase] = useState<'counting' | 'fading' | 'gone'>('counting');

    const ref = useOnceScene<HTMLDivElement>(0.45, reduced, async sleep => {
        void (async () => {
            for (let sec = 8; sec >= 0; sec--) { setLeft(sec); await sleep(1000); }
            setPhase('fading');
            await sleep(900);
            setPhase('gone');
        })();
        await sleep(600);
        for (let i = 1; i <= BARS.length; i++) { setPlayed(i); await sleep(230); }
    });

    const shownPlayed = reduced ? BARS.length : played;
    const shownPhase = reduced ? 'gone' : phase;

    return (
        <Reveal className={`${s.card} ${s.big}`}>
            <div className={s.txt}>
                <div className={s.tg}>{t('tag')}</div>
                <h3 className={s.h3}>{t('title')}</h3>
                <p>{t('body')}</p>
                <ul>{(t.raw('list') as string[]).map(li => <li key={li}>{li}</li>)}</ul>
            </div>
            <div className={s.vis} ref={ref} aria-hidden="true">
                <div className={s.win}>
                    <div className={s.wbar}><i /><i /><i /><span>vesper</span></div>
                    <div className={s.wbody}>
                        <div className={s.wlist}>
                            {rows.map((r, i) => (
                                <div key={r.name} className={`${s.wr} ${i === 0 ? s.wrAct : ''}`}>
                                    <div className={`${s.wa} ${s[`wa${i}`]}`}>{r.a}</div>
                                    <div className={s.wm}>
                                        <b>{r.name} <time>{r.time}</time></b>
                                        <small>{r.icon === 'mic' && <Mic />}{r.icon === 'img' && <Img />}{r.last}</small>
                                    </div>
                                    {r.unread && <span className={s.wu}>{r.unread}</span>}
                                </div>
                            ))}
                        </div>
                        <div className={s.wchat}>
                            <div className={s.day}>{t('today')}</div>
                            <div className={s.bb}>{t('found')}<time>20:31</time><span className={s.rx}>♥ 1</span></div>
                            <div className={`${s.bb} ${s.photo}`}><div className={s.ph} /><time>20:31</time></div>
                            <div className={`${s.bb} ${s.bbMe} ${s.vc}`}>
                                <span className={s.pb}><Play /></span>
                                <span className={s.bars}>{BARS.map((h, i) => <i key={i} style={{ height: h }} className={i < shownPlayed ? s.p : undefined} />)}</span>
                                <time>0:12</time>
                            </div>
                            {shownPhase !== 'gone' && (
                                <div className={`${s.bb} ${s.bbMe} ${s.ttl} ${shownPhase === 'fading' ? s.out : ''}`}>
                                    <span>{t('secret')}</span>
                                    <span className={s.cd}><Timer /><b>{ttlLabel(left)}</b></span>
                                </div>
                            )}
                            {shownPhase === 'gone' && <div className={`${s.gone} ${s.shown}`}>{t('gone')}</div>}
                        </div>
                    </div>
                </div>
            </div>
        </Reveal>
    );
}

const HISTORY = { messages: 1240, chats: 18, steps: 60 };

/** Devices card: the laptop approves the phone, then the history counts up on the phone. */
function DevicesCard({ reduced }: { reduced: boolean }) {
    const t = useTranslations('landing.features.devices');
    const format = useFormatter();
    const [approved, setApproved] = useState(false);
    const [linkRun, setLinkRun] = useState(false);
    const [k, setK] = useState(0);
    const [stage, setStage] = useState<'waiting' | 'moving' | 'moved'>('waiting');

    const ref = useOnceScene<HTMLDivElement>(0.45, reduced, async sleep => {
        await sleep(1200);
        setApproved(true);
        await sleep(400);
        setLinkRun(true);
        setStage('moving');
        for (let i = 1; i <= HISTORY.steps; i++) { setK(easeOutCubic(i / HISTORY.steps)); await sleep(45); }
        setStage('moved');
    });

    const kk = reduced ? 1 : k;
    const st = reduced ? 'moved' : stage;

    return (
        <Reveal className={s.card}>
            <div className={s.txt}>
                <div className={s.tg}>{t('tag')}</div>
                <h3 className={s.h3}>{t('title')}</h3>
                <p>{t('body')}</p>
            </div>
            <div className={s.pad} ref={ref}>
                <div className={s.pair}>
                    <div className={s.pane}>
                        <div className={s.ph2}><Laptop />{t('laptop')}</div>
                        <div className={s.pt}>{t('wants_in')}</div>
                        <div className={s.kv}><span>{t('device')}</span><b>iPhone · Safari</b></div>
                        <div className={s.kv}><span>{t('when')}</span><b>{t('just_now')}</b></div>
                        <div className={s.acts} aria-hidden="true">
                            <span>{t('decline')}</span>
                            <span className={`${s.ok} ${approved || reduced ? s.go : ''}`}>{t('approve')}</span>
                        </div>
                    </div>
                    <div className={s.link} aria-hidden="true"><span className={linkRun ? s.run : undefined} /></div>
                    <div className={s.pane}>
                        <div className={s.ph2}><Mobile />{t('phone')}</div>
                        <div className={s.pt}>{t(st)}</div>
                        <div className={s.prog}><i style={{ width: `${kk * 100}%` }} /></div>
                        <div className={s.kv}><span>{t('messages')}</span><b>{format.number(Math.round(kk * HISTORY.messages))}</b></div>
                        <div className={s.kv}><span>{t('chats')}</span><b>{format.number(Math.round(kk * HISTORY.chats))}</b></div>
                        <div className={`${s.done} ${st === 'moved' ? s.shown : ''}`}><Check />{t('done')}</div>
                    </div>
                </div>
            </div>
        </Reveal>
    );
}

const callClock = (sec: number) => `0${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** Calls card: the call timer runs to 4:12, the call ends, and its record lands in the chat. */
function CallsCard({ reduced }: { reduced: boolean }) {
    const t = useTranslations('landing.features.calls');
    const contact = useTranslations('landing.demo')('contact');
    const [sec, setSec] = useState(247);
    const [ended, setEnded] = useState(false);
    const [recIn, setRecIn] = useState(false);

    const ref = useOnceScene<HTMLDivElement>(0.45, reduced, async sleep => {
        for (let x = 247; x <= 252; x++) { setSec(x); await sleep(1000); }
        setEnded(true);
        await sleep(500);
        setRecIn(true);
    });

    const isEnded = reduced || ended;
    return (
        <Reveal className={s.card}>
            <div className={s.txt}>
                <div className={s.tg}>{t('tag')}</div>
                <h3 className={s.h3}>{t('title')}</h3>
                <p>{t('body')}</p>
            </div>
            <div className={s.pad} ref={ref}>
                <div className={s.callw}>
                    <div className={s.cl}>
                        <div className={s.cav} aria-hidden="true">{contact.slice(0, 1)}</div>
                        <div className={s.cn}>{contact}</div>
                        <div className={s.ct}>{isEnded ? t('ended') : callClock(sec)}</div>
                        <div className={s.cb} aria-hidden="true">
                            <span><Mic /></span><span><Cam /></span>
                            <span className={`${s.end} ${isEnded ? s.press : ''}`}><Phone /></span>
                        </div>
                    </div>
                    <div className={s.cr}>
                        <div className={s.bb}>{t('ask')}<time>21:02</time></div>
                        <div className={`${s.rec} ${reduced || recIn ? s.shown : ''}`}>
                            <span className={s.ri}><Phone /></span>
                            <span><b>{t('outgoing')}</b><small>4:12</small></span>
                            <time>21:07</time>
                        </div>
                    </div>
                </div>
            </div>
        </Reveal>
    );
}

export function Features() {
    const t = useTranslations('landing.features');
    const reduced = useReducedMotion();
    return (
        <>
            <SectionHead id="features" label={t('label')} title1={t('title_1')} title2={t('title_2')} lead={t('lead')} />
            <div className={s.cards}>
                <ChatsCard reduced={reduced} />
                <DevicesCard reduced={reduced} />
                <CallsCard reduced={reduced} />
            </div>
        </>
    );
}
