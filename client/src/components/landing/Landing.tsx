'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Emblem } from '@/src/components/ui/Emblem';
import { LanguageSwitcher } from '@/src/components/ui/LanguageSwitcher';
import { Cta } from './Cta';
import { Deeper } from './Deeper';
import { Features, Marquee } from './Features';
import { Hero } from './Hero';
import { HowItWorks } from './HowItWorks';
import { KnowThis } from './KnowThis';
import { Stars } from './Stars';
import { EXTERNAL, LICENSE_URL, SECURITY_URL } from './links';
import s from './landing.module.css';

/** The public landing (UI part 3 design §5.2), at / for guests and at /about for everyone. */
export function Landing({ signedIn }: { signedIn: boolean }) {
    const t = useTranslations('landing');
    const locale = useLocale();

    return (
        <div className={s.page}>
            <Stars />
            <header className={s.rail}>
                <nav className={s.nav}>
                    <a href="#top" className={s.brand} aria-label={t('nav.home')}>
                        <Emblem title="" />
                        <span aria-hidden="true">VESPER</span>
                    </a>
                    <div className={s.links}>
                        <a href="#how">{t('nav.how')}</a>
                        <a href="#features">{t('nav.features')}</a>
                        <a href="#know">{t('nav.know')}</a>
                    </div>
                    <div className={s.right}>
                        <LanguageSwitcher currentLocale={locale} />
                        <Cta signedIn={signedIn} variant="nav" />
                    </div>
                </nav>
            </header>
            <div className={s.hr} />

            <main id="top">
                <Hero signedIn={signedIn} />
                <div className={s.hr} />
                <Marquee />
                <div className={s.hr} />
                <div className={s.rail}>
                    <HowItWorks />
                    <Features />
                    <KnowThis />
                    <Deeper />
                </div>
                <section className={`${s.rail} ${s.final}`}>
                    <div className={s.label}>{t('final.label')}</div>
                    <h2 className={s.h2}>{t('final.title_1')}<br /><span className={s.sc}>{t('final.title_2')}</span></h2>
                    <div className={s.ctas}><Cta signedIn={signedIn} /></div>
                </section>
            </main>

            <div className={s.hr} />
            <div className={s.rail}>
                <footer className={s.footer}>
                    <span>{t('footer.copyright')}</span>
                    <a href={SECURITY_URL} {...EXTERNAL}>{t('footer.security')}</a>
                    <a href={LICENSE_URL} {...EXTERNAL}>{t('footer.license')}</a>
                    <span className={s.footerEnd}><LanguageSwitcher currentLocale={locale} /></span>
                </footer>
            </div>
        </div>
    );
}
