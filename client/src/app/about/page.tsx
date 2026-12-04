import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { Landing } from '@/src/components/landing/Landing';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('landing.meta');
    return { title: t('title_about') };
}

/**
 * The landing for everyone, never redirected (design §5.2). A refreshToken cookie only means
 * "probably signed in", as in the proxy: a stale one leads to /chat, which signs out cleanly.
 */
export default async function AboutPage() {
    const signedIn = Boolean((await cookies()).get('refreshToken')?.value);
    return <Landing signedIn={signedIn} />;
}
