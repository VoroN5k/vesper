'use client';

import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { digitsFromPaste } from '@/src/lib/ui/digitCells';

/**
 * One-digit cells for a numeric code (2FA). `value` is the digits typed so far, always a
 * prefix: a digit typed into a later cell lands right after the last one. `onComplete`
 * fires when the value reaches `length` digits.
 */
export function DigitCells({
    length = 6, value, onChange, onComplete, disabled, invalid, autoFocus, size = 'md', ariaLabel,
}: {
    length?: number;
    value: string;
    onChange: (value: string) => void;
    onComplete?: (code: string) => void;
    disabled?: boolean;
    invalid?: boolean;
    autoFocus?: boolean;
    size?: 'md' | 'sm';
    ariaLabel: string;
}) {
    const refs = useRef<(HTMLInputElement | null)[]>([]);

    useEffect(() => { if (autoFocus) refs.current[0]?.focus(); }, [autoFocus]);

    const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

    const set = (next: string) => {
        onChange(next);
        if (next.length === length) onComplete?.(next);
    };

    const handleChange = (i: number, raw: string) => {
        const digit = raw.replace(/\D/g, '').slice(-1);
        if (!digit) {
            if (raw === '') onChange(value.slice(0, i));
            return;
        }
        const next = (value.slice(0, Math.min(i, value.length)) + digit).slice(0, length);
        focus(next.length);
        set(next);
    };

    const handleKeyDown = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Backspace' && !value[i] && i > 0) {
            e.preventDefault();
            onChange(value.slice(0, i - 1));
            focus(i - 1);
        }
    };

    const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
        const code = digitsFromPaste(e.clipboardData.getData('text'), length);
        e.preventDefault();
        if (!code) return;
        focus(length - 1);
        set(code);
    };

    const cell = size === 'sm' ? 'w-8 h-10 text-[17px] rounded-[10px]' : 'w-[38px] h-12 text-[21px] rounded-xl';

    return (
        <div role="group" aria-label={ariaLabel} className={`flex justify-center gap-[7px] ${invalid ? 'digit-shake' : ''}`}>
            {Array.from({ length }, (_, i) => (
                <input
                    key={i}
                    ref={el => { refs.current[i] = el; }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    aria-label={`${ariaLabel} ${i + 1}`}
                    maxLength={2}
                    disabled={disabled}
                    value={value[i] ?? ''}
                    onChange={e => handleChange(i, e.target.value)}
                    onKeyDown={e => handleKeyDown(i, e)}
                    onPaste={handlePaste}
                    className={`digit-cell ${cell} ${i === length / 2 ? 'ml-2' : ''} text-center font-semibold outline-none transition-colors`}
                    style={{
                        background: 'rgba(255,255,255,0.05)',
                        border: `1px solid ${invalid ? 'var(--red)' : 'rgba(255,255,255,0.10)'}`,
                        color: 'var(--text-1)',
                    }}
                />
            ))}
        </div>
    );
}
