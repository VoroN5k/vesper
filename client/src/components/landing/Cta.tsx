'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import s from './landing.module.css';

/**
 * The landing's call to action: guests get "create account" + "sign in", a visitor with a
 * session (see app/about/page.tsx) gets "open chats" instead.
 */
export function Cta({ signedIn, variant = 'cta' }: { signedIn: boolean; variant?: 'cta' | 'nav' }) {
    const t = useTranslations(`landing.${variant}`);
    if (signedIn) {
        return <Link href="/chat" className={`${s.btn} ${s.star}`}>{t('open_chats')}</Link>;
    }
    const register = <Link key="r" href="/auth/register" className={`${s.btn} ${s.star} ${variant === 'nav' ? s.navRegister : ''}`}>{t('register')}</Link>;
    const login = <Link key="l" href="/auth/login" className={s.btn}>{t('login')}</Link>;
    // The nav reads left to right as "sign in · create account"; the big CTAs lead with sign-up.
    return <>{variant === 'nav' ? [login, register] : [register, login]}</>;
}
