'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { BodyPortal } from '@/src/components/ui/BodyPortal';
import { Owl } from '@/src/components/ui/Owl';
import { DigitCells } from './DigitCells';
import { AuthButton } from './AuthButton';

interface Props {
    /** Resolves false for a wrong code; the dialog then lets the person try again. */
    onVerify: (code: string) => Promise<boolean>;
    onCancel: () => void;
}

/** Second sign-in step: the 6-digit code from an authenticator app. */
export function TwoFactorVerifyModal({ onVerify, onCancel }: Props) {
    const t = useTranslations('auth.two_factor');
    const [code, setCode] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [invalid, setInvalid] = useState(false);
    // Bumped after a wrong code: remounts the cells so the first one gets focus again.
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onCancel]);

    useEffect(() => {
        if (!invalid) return;
        const id = setTimeout(() => setInvalid(false), 600);
        return () => clearTimeout(id);
    }, [invalid]);

    const submit = async (value: string) => {
        if (loading) return;
        setLoading(true);
        setError('');
        const ok = await onVerify(value);
        setLoading(false);
        if (!ok) {
            setError(t('invalid'));
            setInvalid(true);
            setCode('');
            setAttempt(a => a + 1);
        }
    };

    return (
        <BodyPortal>
            <div className="font-onest fixed inset-0 z-[300] flex items-center justify-center p-4 backdrop-blur-[3px]"
                 style={{ background: 'rgba(23,18,42,0.3)', color: 'var(--text-1)' }}>
                <div role="dialog" aria-modal="true" aria-labelledby="two-factor-title"
                     className="auth-card relative w-full max-w-[340px] rounded-[22px] px-[22px] pt-7 pb-5 modal-enter">
                    <button type="button" onClick={onCancel} aria-label={t('close')}
                            className="absolute top-3.5 right-3.5 w-[30px] h-[30px] rounded-full flex items-center justify-center cursor-pointer"
                            style={{ background: 'rgba(255,255,255,0.06)', color: 'var(--text-2)' }}>
                        <X size={15} />
                    </button>
                    <Owl mood="idle" size={64} glow className="mx-auto mb-3" />
                    <h2 id="two-factor-title" className="text-center text-[20px] font-semibold">{t('title')}</h2>
                    <p className="text-center text-[13.5px] mt-1.5 mb-4 leading-snug" style={{ color: 'var(--text-2)' }}>{t('subtitle')}</p>
                    <DigitCells key={attempt} value={code} onChange={v => { setCode(v); setError(''); }}
                                onComplete={submit} invalid={invalid} disabled={loading} autoFocus ariaLabel={t('cells_label')} />
                    {error && <p role="alert" className="text-center text-[12.5px] mt-3" style={{ color: 'var(--red)' }}>{error}</p>}
                    <AuthButton type="button" className="mt-4" loading={loading}
                                disabled={code.length < 6} onClick={() => submit(code)}>
                        {loading ? t('checking') : t('submit')}
                    </AuthButton>
                    <button type="button" onClick={onCancel}
                            className="block mx-auto mt-3 text-[13px] cursor-pointer" style={{ color: 'var(--highlight)' }}>
                        {t('back')}
                    </button>
                </div>
            </div>
        </BodyPortal>
    );
}
