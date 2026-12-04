import type { ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';

/** Pill button of the sign-in screens: violet primary or a light-bordered ghost. */
export function AuthButton({ variant = 'primary', loading, children, className = '', disabled, ...rest }: {
    variant?: 'primary' | 'ghost';
    loading?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
    const look = variant === 'primary'
        ? 'text-white font-semibold'
        : 'font-medium border';
    return (
        <button
            {...rest}
            disabled={disabled || loading}
            className={`w-full h-11 rounded-full text-[15px] flex items-center justify-center gap-2 cursor-pointer transition-opacity disabled:opacity-50 disabled:cursor-default ${look} ${className}`}
            style={variant === 'primary'
                ? { background: 'var(--star)' }
                : { background: 'transparent', borderColor: 'rgba(255,255,255,0.14)', color: 'var(--text-1)' }}
        >
            {loading && <Loader2 size={16} className="animate-spin" />}
            {children}
        </button>
    );
}
