'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Wallpaper } from '@/src/components/ui/Wallpaper';
import { Emblem } from '@/src/components/ui/Emblem';
import { Owl, type OwlMood } from '@/src/components/ui/Owl';
import { LanguageSwitcher } from '@/src/components/ui/LanguageSwitcher';

/** Page frame of the sign-in screens: the app wallpaper, a centred card, brand and optional owl. */
export function AuthShell({ children, owl, showBrand = true }: {
    children: ReactNode;
    owl?: OwlMood;
    showBrand?: boolean;
}) {
    const t = useTranslations('auth.common');
    const locale = useLocale();

    return (
        <div className="font-onest relative min-h-dvh flex items-center justify-center px-4 py-10 overflow-hidden"
             style={{ color: 'var(--text-1)' }}>
            <Wallpaper />
            <div className="absolute top-4 right-4 z-10">
                <LanguageSwitcher currentLocale={locale} />
            </div>
            <main className="auth-card relative z-10 w-full max-w-[360px] rounded-[22px] px-[22px] pt-6 pb-5">
                {showBrand && (
                    <Link href="/about" aria-label={t('brand_home')} className="flex items-center justify-center gap-2 mb-4">
                        <Emblem className="w-[30px] h-[25px]" title="" />
                        <span className="font-wordmark text-[15px]" aria-hidden="true">VESPER</span>
                    </Link>
                )}
                {owl && <Owl mood={owl} glow className="mx-auto mb-3" />}
                {children}
            </main>
        </div>
    );
}
