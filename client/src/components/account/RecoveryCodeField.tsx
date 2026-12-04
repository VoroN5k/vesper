'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { AuthField } from '@/src/components/auth/AuthField';
import { formatRecoveryInput } from '@/src/lib/ui/recoveryCodeInput';

interface Props {
    label: string;
    value: string;
    onChange: (display: string) => void;
    error?: string | null;
    autoFocus?: boolean;
}

/** Recovery code input: groups and folds as it is typed; the real check happens on submit. */
export function RecoveryCodeField({ label, value, onChange, error, autoFocus }: Readonly<Props>) {
    const t = useTranslations('account');
    const [badChar, setBadChar] = useState(false);
    return (
        <AuthField
            label={label} value={value} autoFocus={autoFocus} className="recovery-field"
            autoComplete="off" spellCheck={false} autoCapitalize="characters"
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            error={badChar ? t('rk_invalid_char') : (error ?? undefined)}
            onChange={e => {
                const { display, invalid } = formatRecoveryInput(e.target.value);
                setBadChar(invalid);
                onChange(display);
            }}
        />
    );
}
