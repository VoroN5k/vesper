'use client';

import { useEffect, useRef, useState, ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { LanguageSwitcher } from '@/src/components/ui/LanguageSwitcher';

// ── Scroll reveal ──────────────────────────────────────────────────────────

function useReveal() {
    const ref = useRef<HTMLDivElement>(null);
    const [vis, setVis] = useState(false);
    useEffect(() => {
        const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) setVis(true); }, { threshold: 0.1 });
        if (ref.current) obs.observe(ref.current);
        return () => obs.disconnect();
    }, []);
    return { ref, vis };
}

function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
    const { ref, vis } = useReveal();
    return (
        <div
            ref={ref}
            className={className}
            style={{
                opacity:    vis ? 1 : 0,
                transform:  vis ? 'translateY(0)' : 'translateY(28px)',
                transition: `opacity 700ms ease, transform 700ms cubic-bezier(0.4,0,0.2,1)`,
                transitionDelay: `${delay}ms`,
            }}
        >
            {children}
        </div>
    );
}

// ── Background ─────────────────────────────────────────────────────────────

function Orbs() {
    return (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
            <div style={{
                position: 'absolute', width: 700, height: 700,
                background: 'radial-gradient(circle, rgba(109,40,217,0.12) 0%, transparent 70%)',
                top: -200, left: -200, filter: 'blur(60px)',
                animation: 'orbFloat1 22s ease-in-out infinite',
            }} />
            <div style={{
                position: 'absolute', width: 500, height: 500,
                background: 'radial-gradient(circle, rgba(79,70,229,0.10) 0%, transparent 70%)',
                bottom: -100, right: -100, filter: 'blur(60px)',
                animation: 'orbFloat2 28s ease-in-out infinite',
            }} />
            <style jsx>{`
                @keyframes orbFloat1 { 0%,100% { transform: translate(0,0); } 50% { transform: translate(40px,50px); } }
                @keyframes orbFloat2 { 0%,100% { transform: translate(0,0); } 50% { transform: translate(-30px,-40px); } }
            `}</style>
        </div>
    );
}

// ── Animated lock (hero decoration) ───────────────────────────────────────

function AnimatedLock({ labelLocked, labelVerifying, labelSecured }: {
    labelLocked: string; labelVerifying: string; labelSecured: string;
}) {
    const [unlocked, setUnlocked] = useState(false);
    const [phase, setPhase] = useState<'locked' | 'unlocking' | 'unlocked'>('locked');

    useEffect(() => {
        let alive = true;
        const cycle = () => {
            if (!alive) return;
            setPhase('unlocking');
            setTimeout(() => { if (alive) { setPhase('unlocked'); setUnlocked(true); } }, 800);
            setTimeout(() => { if (alive) { setPhase('locked');   setUnlocked(false); } }, 3400);
        };
        const t0 = setTimeout(cycle, 1600);
        const id = setInterval(cycle, 6000);
        return () => { alive = false; clearTimeout(t0); clearInterval(id); };
    }, []);

    return (
        <div className="relative flex items-center justify-center" style={{ width: 140, height: 160 }}>
            <div style={{
                position: 'absolute', inset: 0, borderRadius: '50%',
                background: unlocked
                    ? 'radial-gradient(ellipse at center, rgba(139,92,246,0.22) 0%, transparent 70%)'
                    : 'radial-gradient(ellipse at center, rgba(99,102,241,0.08) 0%, transparent 70%)',
                filter: 'blur(8px)', transform: 'scale(1.5)',
                transition: 'background 1s',
            }} />
            <svg width="110" height="132" viewBox="0 0 160 190" fill="none" className="overflow-visible">
                <g style={{
                    transform: unlocked ? 'translateY(-22px) translateX(18px) rotate(18deg)' : 'translate(0,0) rotate(0)',
                    transformOrigin: '110px 60px',
                    transition: phase === 'unlocking' ? 'transform 0.7s cubic-bezier(0.34,1.56,0.64,1)'
                              : phase === 'locked'    ? 'transform 0.5s cubic-bezier(0.4,0,0.2,1)'
                              : 'transform 0.1s',
                }}>
                    <path d="M46 90 L46 54 C46 30 114 30 114 54 L114 90"
                        stroke={unlocked ? 'rgba(139,92,246,0.9)' : 'rgba(148,163,184,0.5)'}
                        strokeWidth="14" strokeLinecap="round" fill="none"
                        style={{ filter: unlocked ? 'drop-shadow(0 0 8px rgba(139,92,246,0.7))' : 'none', transition: 'stroke 0.6s, filter 0.6s' }}
                    />
                </g>
                <rect x="22" y="88" width="116" height="88" rx="14"
                    fill={unlocked ? 'rgba(109,40,217,0.85)' : 'rgba(25,20,60,0.95)'}
                    style={{ filter: unlocked ? 'drop-shadow(0 0 20px rgba(139,92,246,0.5))' : 'none', transition: 'fill 0.7s, filter 0.7s' }}
                />
                <rect x="22" y="88" width="116" height="88" rx="14" fill="none"
                    stroke={unlocked ? 'rgba(196,181,253,0.4)' : 'rgba(99,102,241,0.25)'}
                    strokeWidth="1.5" style={{ transition: 'stroke 0.7s' }}
                />
                <circle cx="80" cy="126" r="12"
                    fill={unlocked ? 'rgba(233,213,255,0.9)' : 'rgba(148,163,184,0.45)'}
                    style={{ transition: 'fill 0.7s', filter: unlocked ? 'drop-shadow(0 0 6px rgba(233,213,255,0.7))' : 'none' }}
                />
                <rect x="75" y="130" width="10" height="18" rx="4"
                    fill={unlocked ? 'rgba(233,213,255,0.9)' : 'rgba(148,163,184,0.45)'}
                    style={{ transition: 'fill 0.7s' }}
                />
            </svg>
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 whitespace-nowrap
                text-[11px] tracking-[0.18em] transition-all duration-700"
                style={{
                    color: unlocked ? 'rgba(196,181,253,0.9)' : 'rgba(100,116,139,0.6)',
                    textShadow: unlocked ? '0 0 10px rgba(139,92,246,0.7)' : 'none',
                }}
            >
                {phase === 'locked'    && labelLocked}
                {phase === 'unlocking' && labelVerifying}
                {phase === 'unlocked'  && labelSecured}
            </div>
        </div>
    );
}

// ── Chat mockup (hero visual) ──────────────────────────────────────────────

function ChatMockup() {
    const [step, setStep] = useState(0);
    useEffect(() => {
        const t1 = setTimeout(() => setStep(1), 800);
        const t2 = setTimeout(() => setStep(2), 1800);
        const t3 = setTimeout(() => setStep(3), 2900);
        return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    }, []);

    return (
        <div className="relative" style={{ animation: 'mockupFloat 6s ease-in-out infinite' }}>
            <style jsx>{`
                @keyframes mockupFloat {
                    0%, 100% { transform: translateY(0px); }
                    50%       { transform: translateY(-10px); }
                }
            `}</style>

            {/* Glow behind the card */}
            <div className="absolute inset-0 rounded-3xl"
                style={{ background: 'radial-gradient(ellipse, rgba(109,40,217,0.25) 0%, transparent 70%)', filter: 'blur(30px)', transform: 'scale(1.1)' }}
            />

            <div className="relative rounded-3xl overflow-hidden border border-white/[0.08]"
                style={{ background: 'rgba(14,12,30,0.95)', width: 280, backdropFilter: 'blur(20px)', boxShadow: '0 32px 64px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.04) inset' }}>

                {/* Chat header */}
                <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.06]">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center text-[15px] shrink-0"
                        style={{ background: 'rgba(109,40,217,0.3)' }}>
                        A
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-[14px] font-medium text-white/90 leading-tight">Alex</p>
                        <p className="text-[11px] text-emerald-400 leading-tight">online</p>
                    </div>
                    {/* E2E badge */}
                    <div className="flex items-center gap-1 px-2 py-0.5 rounded-full"
                        style={{ background: 'rgba(109,40,217,0.15)', border: '1px solid rgba(139,92,246,0.25)' }}>
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="rgba(167,139,250,0.9)" strokeWidth="2.5">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                        </svg>
                        <span className="text-[9px] text-violet-300/80 font-medium">E2E</span>
                    </div>
                </div>

                {/* Messages */}
                <div className="px-3 py-3 space-y-2.5 min-h-[160px]">
                    {step >= 1 && (
                        <div className="flex justify-start" style={{ animation: 'msgIn 0.3s ease-out' }}>
                            <div className="max-w-[78%] px-3 py-2 rounded-2xl rounded-tl-sm"
                                style={{ background: 'rgba(255,255,255,0.08)' }}>
                                <p className="text-[13px] text-white/80 leading-snug">Привіт! Як справи? 👋</p>
                            </div>
                        </div>
                    )}
                    {step >= 2 && (
                        <div className="flex justify-end" style={{ animation: 'msgIn 0.3s ease-out' }}>
                            <div className="max-w-[78%] px-3 py-2 rounded-2xl rounded-tr-sm"
                                style={{ background: 'rgba(109,40,217,0.65)' }}>
                                <p className="text-[13px] text-white leading-snug">Чудово! Говоримо безпечно 🔒</p>
                            </div>
                        </div>
                    )}
                    {step >= 3 && (
                        <div className="flex justify-start" style={{ animation: 'msgIn 0.3s ease-out' }}>
                            <div className="max-w-[78%] px-3 py-2 rounded-2xl rounded-tl-sm"
                                style={{ background: 'rgba(255,255,255,0.08)' }}>
                                <p className="text-[13px] text-white/80 leading-snug">Ніхто не підслуховує 😌</p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Input */}
                <div className="px-3 pb-3">
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)' }}>
                        <span className="text-[12px] text-white/20 flex-1">Написати...</span>
                        <div className="w-6 h-6 rounded-full flex items-center justify-center"
                            style={{ background: 'rgba(109,40,217,0.5)' }}>
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
                                <path d="M5 12h14M12 5l7 7-7 7"/>
                            </svg>
                        </div>
                    </div>
                </div>
            </div>

            <style jsx>{`
                @keyframes msgIn {
                    from { opacity: 0; transform: translateY(8px); }
                    to   { opacity: 1; transform: translateY(0); }
                }
            `}</style>
        </div>
    );
}

// ── Self-destruct visual ───────────────────────────────────────────────────

function SelfDestructVisual({ labelRead, labelDestroyed }: { labelRead: string; labelDestroyed: string }) {
    const [timeLeft, setTimeLeft] = useState(3);
    const [destroyed, setDestroyed] = useState(false);

    useEffect(() => {
        const id = setInterval(() => {
            setTimeLeft(prev => {
                if (prev <= 1) {
                    setDestroyed(true);
                    setTimeout(() => { setDestroyed(false); setTimeLeft(3); }, 2500);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(id);
    }, []);

    return (
        <div className="relative w-full flex flex-col items-center justify-center rounded-2xl overflow-hidden"
            style={{ height: 180, background: 'rgba(14,12,30,0.8)', border: '1px solid rgba(109,40,217,0.15)' }}>

            <div className="absolute top-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full"
                style={{ background: 'rgba(109,40,217,0.12)', border: '1px solid rgba(139,92,246,0.2)' }}>
                <svg width="10" height="10" fill="none" stroke="rgba(196,181,253,0.8)" strokeWidth="2" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
                </svg>
                <span className="text-[11px] font-mono text-violet-300/80">00:0{timeLeft}</span>
            </div>

            <div className="max-w-[80%] px-4 py-3 rounded-2xl rounded-tr-sm transition-all duration-700"
                style={{
                    background: 'rgba(109,40,217,0.2)', border: '1px solid rgba(139,92,246,0.25)',
                    opacity:    destroyed ? 0 : 1,
                    filter:     destroyed ? 'blur(10px)' : 'none',
                    transform:  destroyed ? 'scale(0.96) translateY(-8px)' : 'scale(1)',
                }}
            >
                <p className="text-[13px] text-white/80">Код доступу: <span className="text-violet-300">8842-AX</span></p>
                <p className="text-[10px] text-white/30 mt-1 text-right">{labelRead}</p>
            </div>

            {destroyed && (
                <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-[11px] tracking-[0.2em] uppercase text-white/25 animate-pulse">
                        {labelDestroyed}
                    </span>
                </div>
            )}
        </div>
    );
}

// ── Feature card ───────────────────────────────────────────────────────────

function FeatureCard({ icon, title, desc, delay = 0 }: { icon: ReactNode; title: string; desc: string; delay?: number }) {
    const { ref, vis } = useReveal();
    return (
        <div ref={ref}
            className="group rounded-2xl p-6 transition-all duration-300 hover:-translate-y-1"
            style={{
                background:  'rgba(14,12,30,0.6)',
                border:      '1px solid rgba(255,255,255,0.06)',
                backdropFilter: 'blur(12px)',
                opacity:     vis ? 1 : 0,
                transform:   vis ? 'translateY(0)' : 'translateY(24px)',
                transition:  `opacity 600ms ease ${delay}ms, transform 600ms cubic-bezier(0.4,0,0.2,1) ${delay}ms, box-shadow 300ms, -webkit-transform 600ms cubic-bezier(0.4,0,0.2,1) ${delay}ms`,
            }}
            onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(139,92,246,0.25)'; }}
            onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(255,255,255,0.06)'; }}
        >
            <div className="mb-4 inline-flex w-10 h-10 rounded-xl items-center justify-center"
                style={{ background: 'rgba(109,40,217,0.15)', border: '1px solid rgba(139,92,246,0.2)' }}>
                {icon}
            </div>
            <h3 className="text-[15px] font-semibold text-white/90 mb-2">{title}</h3>
            <p className="text-[13px] text-white/40 leading-relaxed">{desc}</p>
        </div>
    );
}

// ── MAIN PAGE ──────────────────────────────────────────────────────────────

export default function LandingPage() {
    const t = useTranslations('landing');
    const locale = useLocale();
    const [scrolled, setScrolled] = useState(false);
    const [heroVisible, setHeroVisible] = useState(false);

    useEffect(() => {
        const id = requestAnimationFrame(() => setHeroVisible(true));
        const onScroll = () => setScrolled(window.scrollY > 30);
        window.addEventListener('scroll', onScroll);
        return () => { cancelAnimationFrame(id); window.removeEventListener('scroll', onScroll); };
    }, []);

    const features = [
        { icon: <Shield />, title: t('feature_e2e_title'),       desc: t('feature_e2e_desc') },
        { icon: <Video />,  title: t('feature_webrtc_title'),    desc: t('feature_webrtc_desc') },
        { icon: <Users />,  title: t('feature_groups_title'),    desc: t('feature_groups_desc') },
        { icon: <Key />,    title: t('feature_recovery_title'),  desc: t('feature_recovery_desc') },
        { icon: <Rss />,    title: t('feature_channels_title'),  desc: t('feature_channels_desc') },
        { icon: <Image />,  title: t('feature_media_title'),     desc: t('feature_media_desc') },
    ];

    const heroStyle = (delay: number) => ({
        opacity:    heroVisible ? 1 : 0,
        transform:  heroVisible ? 'translateY(0)' : 'translateY(24px)',
        transition: `opacity 700ms ease ${delay}ms, transform 700ms cubic-bezier(0.4,0,0.2,1) ${delay}ms`,
    });

    return (
        <div className="min-h-screen text-white overflow-x-hidden"
            style={{ background: 'linear-gradient(160deg, #06040e 0%, #080614 50%, #060810 100%)' }}>

            <Orbs />

            {/* ── NAVBAR ── */}
            <nav className="fixed top-0 inset-x-0 z-50 transition-all duration-500"
                style={{
                    background:    scrolled ? 'rgba(6,4,14,0.80)' : 'transparent',
                    backdropFilter: scrolled ? 'blur(20px)' : 'none',
                    borderBottom:  scrolled ? '1px solid rgba(255,255,255,0.05)' : '1px solid transparent',
                }}
            >
                <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg flex items-center justify-center"
                            style={{ background: 'rgba(109,40,217,0.25)', border: '1px solid rgba(139,92,246,0.35)' }}>
                            <svg width="14" height="14" fill="none" stroke="rgba(196,181,253,0.9)" strokeWidth="2.2" viewBox="0 0 24 24">
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                        </div>
                        <span className="font-bold tracking-tight text-[15px] text-white/90">VESPER</span>
                    </div>

                    <div className="flex items-center gap-2">
                        <LanguageSwitcher currentLocale={locale}
                            className="text-[12px] text-white/30 hover:text-white/60 transition-colors px-2 py-1" />
                        <Link href="/auth/login"
                            className="px-4 py-1.5 text-[13px] text-white/50 hover:text-white/80 transition-colors">
                            {t('nav_login')}
                        </Link>
                        <Link href="/auth/register"
                            className="px-4 py-1.5 text-[13px] text-white font-medium rounded-lg transition-all duration-200 hover:opacity-90"
                            style={{ background: 'rgba(109,40,217,0.8)', border: '1px solid rgba(139,92,246,0.4)' }}>
                            {t('nav_register')}
                        </Link>
                    </div>
                </div>
            </nav>

            {/* ── HERO ── */}
            <section className="relative z-10 min-h-screen flex items-center px-6 pt-20 pb-16">
                <div className="max-w-6xl mx-auto w-full grid lg:grid-cols-2 gap-12 items-center">

                    {/* Left: text */}
                    <div className="space-y-7">
                        {/* Badge */}
                        <div style={heroStyle(0)}>
                            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[12px] text-white/50"
                                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                                    style={{ boxShadow: '0 0 6px rgba(52,211,153,0.8)', animation: 'pulse 2s infinite' }} />
                                {t('badge')}
                            </div>
                        </div>

                        {/* Headline */}
                        <div style={heroStyle(100)}>
                            <h1 className="font-bold leading-[1.08] tracking-tight"
                                style={{ fontSize: 'clamp(2.6rem, 5.5vw, 4.2rem)' }}>
                                <span style={{
                                    background: 'linear-gradient(135deg, #f8fafc 0%, #e2d9f3 60%, #c4b5fd 100%)',
                                    WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                                }}>
                                    {t('hero_title_1')}
                                </span>
                                <br />
                                <span style={{
                                    background: 'linear-gradient(135deg, #a78bfa 0%, #7c3aed 100%)',
                                    WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                                }}>
                                    {t('hero_title_2')}
                                </span>
                            </h1>
                        </div>

                        {/* Subheadline */}
                        <div style={heroStyle(200)}>
                            <p className="text-[17px] leading-relaxed max-w-md"
                                style={{ color: 'rgba(148,163,184,0.75)' }}>
                                {t('hero_desc')}
                            </p>
                        </div>

                        {/* CTA */}
                        <div style={heroStyle(300)} className="flex items-center gap-3 flex-wrap">
                            <Link href="/auth/register"
                                className="flex items-center gap-2.5 px-7 py-3.5 rounded-xl text-[15px] font-medium text-white transition-all duration-200 hover:scale-[1.02] hover:shadow-[0_0_30px_rgba(109,40,217,0.4)] active:scale-[0.98]"
                                style={{
                                    background: 'linear-gradient(135deg, rgba(109,40,217,0.9) 0%, rgba(79,70,229,0.9) 100%)',
                                    border: '1px solid rgba(139,92,246,0.4)',
                                    boxShadow: '0 0 24px rgba(109,40,217,0.2)',
                                }}
                            >
                                {t('hero_cta')}
                                <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                                    <path d="M5 12h14M12 5l7 7-7 7"/>
                                </svg>
                            </Link>
                            <a href="#how"
                                className="px-5 py-3.5 text-[15px] text-white/40 hover:text-white/70 transition-colors">
                                {t('hero_learn')} ↓
                            </a>
                        </div>

                        {/* Trust pills */}
                        <div style={heroStyle(420)} className="flex items-center gap-5 flex-wrap">
                            {[t('trust_1'), t('trust_2'), t('trust_3')].map(label => (
                                <div key={label} className="flex items-center gap-1.5 text-[12px]" style={{ color: 'rgba(148,163,184,0.5)' }}>
                                    <svg width="12" height="12" fill="none" stroke="rgba(52,211,153,0.8)" strokeWidth="2.5" viewBox="0 0 24 24">
                                        <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round"/>
                                    </svg>
                                    {label}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Right: chat mockup */}
                    <div style={heroStyle(150)} className="flex justify-center lg:justify-end">
                        <ChatMockup />
                    </div>
                </div>
            </section>

            {/* ── HOW IT WORKS ── */}
            <section id="how" className="relative z-10 py-28 px-6">
                <div className="max-w-5xl mx-auto">
                    <Reveal>
                        <p className="text-center text-[12px] uppercase tracking-[0.25em] text-white/30 mb-3">{t('how_title')}</p>
                        <h2 className="text-center text-[clamp(1.8rem,3.5vw,2.6rem)] font-bold mb-16"
                            style={{ background: 'linear-gradient(135deg, #f1f5f9, #c4b5fd)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                            {t('protocol_title')}
                        </h2>
                    </Reveal>

                    <div className="grid md:grid-cols-3 gap-px rounded-2xl overflow-hidden"
                        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.05)' }}>
                        {[
                            { num: '01', title: t('how_step1_title'), desc: t('how_step1_desc') },
                            { num: '02', title: t('how_step2_title'), desc: t('how_step2_desc') },
                            { num: '03', title: t('how_step3_title'), desc: t('how_step3_desc') },
                        ].map(({ num, title, desc }, i) => (
                            <Reveal key={num} delay={i * 120} className="h-full">
                                <div className="h-full p-8" style={{ background: 'rgba(6,4,14,0.95)' }}>
                                    <div className="text-[42px] font-bold mb-5 leading-none"
                                        style={{ background: 'linear-gradient(135deg, rgba(139,92,246,0.6), rgba(139,92,246,0.15))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                                        {num}
                                    </div>
                                    <h3 className="text-[18px] font-semibold text-white/90 mb-3">{title}</h3>
                                    <p className="text-[14px] text-white/40 leading-relaxed">{desc}</p>
                                </div>
                            </Reveal>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── FEATURES ── */}
            <section id="features" className="relative z-10 py-24 px-6">
                <div className="max-w-6xl mx-auto">
                    <Reveal>
                        <p className="text-center text-[12px] uppercase tracking-[0.25em] text-white/30 mb-3">{t('features_label')}</p>
                        <h2 className="text-center text-[clamp(1.8rem,3.5vw,2.6rem)] font-bold mb-14"
                            style={{ background: 'linear-gradient(135deg, #f1f5f9, #c4b5fd)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                            {t('features_title')}
                        </h2>
                    </Reveal>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {features.map((f, i) => (
                            <FeatureCard key={f.title} icon={f.icon} title={f.title} desc={f.desc} delay={i * 80} />
                        ))}
                    </div>
                </div>
            </section>

            {/* ── SELF-DESTRUCT ── */}
            <section className="relative z-10 py-24 px-6">
                <div className="max-w-5xl mx-auto">
                    <Reveal>
                        <div className="grid md:grid-cols-2 gap-14 items-center rounded-3xl p-8 md:p-12"
                            style={{ background: 'rgba(14,12,30,0.7)', border: '1px solid rgba(109,40,217,0.12)', backdropFilter: 'blur(16px)' }}>
                            <div>
                                <p className="text-[12px] uppercase tracking-[0.25em] text-violet-400/70 mb-4">{t('destruct_label')}</p>
                                <h2 className="text-[clamp(1.6rem,3vw,2.4rem)] font-bold mb-5"
                                    style={{ background: 'linear-gradient(135deg, #f1f5f9, #c4b5fd)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                                    {t('destruct_title')}
                                </h2>
                                <p className="text-[14px] leading-relaxed mb-7" style={{ color: 'rgba(148,163,184,0.65)' }}>
                                    {t('destruct_desc')}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    {['30 сек', '5 хв', '1 год', '24 год'].map(t => (
                                        <span key={t} className="px-3 py-1.5 text-[12px] text-violet-300/70 rounded-lg"
                                            style={{ background: 'rgba(109,40,217,0.1)', border: '1px solid rgba(139,92,246,0.18)' }}>
                                            {t}
                                        </span>
                                    ))}
                                </div>
                            </div>
                            <SelfDestructVisual labelRead={t('destruct_read')} labelDestroyed={t('destruct_destroyed')} />
                        </div>
                    </Reveal>
                </div>
            </section>

            {/* ── PRIVACY PLEDGE ── */}
            <section className="relative z-10 py-28 px-6">
                <div className="max-w-3xl mx-auto text-center">
                    <Reveal>
                        <div className="mb-8">
                            <svg className="mx-auto mb-6 opacity-30" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="rgba(196,181,253,1)" strokeWidth="1.5">
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                            <h2 className="font-bold mb-6 leading-tight"
                                style={{
                                    fontSize: 'clamp(1.8rem, 4vw, 3rem)',
                                    background: 'linear-gradient(135deg, #f8fafc, #c4b5fd)',
                                    WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                                }}>
                                {t('pledge_title')}
                            </h2>
                            <p className="text-[16px] leading-relaxed max-w-xl mx-auto" style={{ color: 'rgba(148,163,184,0.55)' }}>
                                {t('pledge_sub')}
                            </p>
                        </div>
                    </Reveal>
                </div>
            </section>

            {/* ── FINAL CTA ── */}
            <section className="relative z-10 py-24 px-6">
                <Reveal>
                    <div className="max-w-2xl mx-auto text-center">
                        <h2 className="font-bold mb-5 whitespace-pre-line leading-tight"
                            style={{
                                fontSize: 'clamp(2rem,4vw,3rem)',
                                background: 'linear-gradient(135deg, #f8fafc, #c4b5fd)',
                                WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                            }}>
                            {t('cta_title')}
                        </h2>
                        <p className="text-[15px] mb-10 whitespace-pre-line leading-relaxed"
                            style={{ color: 'rgba(148,163,184,0.5)' }}>
                            {t('cta_desc')}
                        </p>
                        <Link href="/auth/register"
                            className="inline-flex items-center gap-2.5 px-10 py-4 rounded-xl text-[15px] font-medium text-white transition-all duration-200 hover:scale-[1.02] hover:shadow-[0_0_40px_rgba(109,40,217,0.35)] active:scale-[0.99]"
                            style={{
                                background: 'linear-gradient(135deg, rgba(109,40,217,0.9), rgba(79,70,229,0.9))',
                                border: '1px solid rgba(139,92,246,0.5)',
                                boxShadow: '0 0 32px rgba(109,40,217,0.2)',
                            }}
                        >
                            {t('cta_button')}
                            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                                <path d="M5 12h14M12 5l7 7-7 7"/>
                            </svg>
                        </Link>
                    </div>
                </Reveal>
            </section>

            {/* ── FOOTER ── */}
            <footer className="relative z-10 py-8 px-6" style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
                    <span className="text-[12px] text-white/20">© 2026 Vesper</span>
                    <div className="flex items-center gap-6">
                        {[t('footer_privacy'), t('footer_github'), t('footer_docs')].map(label => (
                            <a key={label} href="https://github.com/VoroN5k/messenger-web-app.git"
                                className="text-[12px] text-white/25 hover:text-white/60 transition-colors">
                                {label}
                            </a>
                        ))}
                    </div>
                </div>
            </footer>
        </div>
    );
}

// ── Inline SVG icons (no lucide dep on landing page) ──────────────────────

function Shield() {
    return <svg width="18" height="18" fill="none" stroke="rgba(139,92,246,0.85)" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function Video() {
    return <svg width="18" height="18" fill="none" stroke="rgba(139,92,246,0.85)" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M15 10l4.553-2.069A1 1 0 0121 8.87v6.26a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function Users() {
    return <svg width="18" height="18" fill="none" stroke="rgba(139,92,246,0.85)" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" strokeLinecap="round"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" strokeLinecap="round"/></svg>;
}
function Key() {
    return <svg width="18" height="18" fill="none" stroke="rgba(139,92,246,0.85)" strokeWidth="1.8" viewBox="0 0 24 24"><circle cx="8" cy="15" r="5"/><path d="M21 2l-9.3 9.3M15.5 7.5l2 2M13 10l2 2" strokeLinecap="round"/></svg>;
}
function Rss() {
    return <svg width="18" height="18" fill="none" stroke="rgba(139,92,246,0.85)" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M4 11a9 9 0 019 9M4 4a16 16 0 0116 16" strokeLinecap="round"/><circle cx="5" cy="19" r="1" fill="rgba(139,92,246,0.85)"/></svg>;
}
function Image() {
    return <svg width="18" height="18" fill="none" stroke="rgba(139,92,246,0.85)" strokeWidth="1.8" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21" strokeLinecap="round"/></svg>;
}
