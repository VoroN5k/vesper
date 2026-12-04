'use client';

import { forwardRef, useId, useState, type InputHTMLAttributes } from 'react';
import { useTranslations } from 'next-intl';
import { Eye, EyeOff } from 'lucide-react';

type Props = {
    label: string;
    error?: string;
    hint?: string;
    /** Adds a show/hide button for a password field. */
    revealable?: boolean;
} & InputHTMLAttributes<HTMLInputElement>;

/** Labelled input of the sign-in screens; works with react-hook-form `register()`. */
export const AuthField = forwardRef<HTMLInputElement, Props>(function AuthField(
    { label, error, hint, revealable, type, className, id, ...rest }, ref,
) {
    const t = useTranslations('auth.common');
    const autoId = useId();
    const inputId = id ?? autoId;
    const [shown, setShown] = useState(false);
    const inputType = revealable ? (shown ? 'text' : 'password') : type;

    return (
        <div className={className}>
            <label htmlFor={inputId} className="block text-[12.5px] mb-1 ml-1" style={{ color: 'var(--text-2)' }}>{label}</label>
            <div className="relative">
                <input
                    {...rest}
                    ref={ref}
                    id={inputId}
                    type={inputType}
                    aria-invalid={error ? true : undefined}
                    className="auth-input w-full h-11 rounded-[14px] px-3.5 text-[15px] outline-none"
                    style={{ paddingRight: revealable ? 44 : undefined, borderColor: error ? 'var(--red)' : undefined }}
                />
                {revealable && (
                    <button type="button" onClick={() => setShown(s => !s)}
                            aria-label={shown ? t('hide_password') : t('show_password')}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                            style={{ color: 'var(--text-3)' }}>
                        {shown ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                )}
            </div>
            {error
                ? <p role="alert" className="text-[12px] mt-1 ml-1" style={{ color: 'var(--red)' }}>{error}</p>
                : hint && <p className="text-[12px] mt-1 ml-1" style={{ color: 'var(--text-3)' }}>{hint}</p>}
        </div>
    );
});
