'use client';

import { useId, useTransition } from 'react';
import { useRouter } from 'next/navigation';

// Flags are drawn, not emoji: Windows has no flag emoji and shows the letters "UA" / "GB".
function FlagUA() {
    return (
        <svg viewBox="0 0 3 2" className="w-[18px] h-[12px] rounded-[2px] shrink-0" aria-hidden="true">
            <rect width="3" height="1" fill="#0057b7" />
            <rect y="1" width="3" height="1" fill="#ffd700" />
        </svg>
    );
}

function FlagGB() {
    const id = useId();
    return (
        <svg viewBox="0 0 60 30" className="w-[18px] h-[12px] rounded-[2px] shrink-0" preserveAspectRatio="none" aria-hidden="true">
            <clipPath id={`${id}t`}><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" /></clipPath>
            <rect width="60" height="30" fill="#012169" />
            <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
            <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${id}t)`} stroke="#c8102e" strokeWidth="4" />
            <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
            <path d="M30,0 v30 M0,15 h60" stroke="#c8102e" strokeWidth="6" />
        </svg>
    );
}

const LABELS: Record<string, string> = {
    uk: 'UA',
    en: 'EN',
};

interface Props {
    currentLocale: string;
    /** Optional extra classes for the button */
    className?: string;
}

export function LanguageSwitcher({ currentLocale, className = '' }: Props) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();

    const toggle = () => {
        const next = currentLocale === 'uk' ? 'en' : 'uk';
        // Set cookie (1 year)
        document.cookie = `locale=${next}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
        startTransition(() => {
            router.refresh();
        });
    };

    const next = currentLocale === 'uk' ? 'en' : 'uk';

    return (
        <button
            onClick={toggle}
            disabled={isPending}
            title={`Switch to ${next.toUpperCase()}`}
            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold
                text-slate-500 dark:text-slate-400
                hover:text-slate-700 dark:hover:text-slate-200
                hover:bg-slate-100 dark:hover:bg-slate-700
                disabled:opacity-50 disabled:cursor-not-allowed
                transition-all cursor-pointer select-none
                ${className}`}
        >
            {currentLocale === 'en' ? <FlagGB /> : <FlagUA />}
            <span>{LABELS[currentLocale]}</span>
        </button>
    );
}
