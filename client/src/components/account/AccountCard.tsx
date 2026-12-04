import type { ReactNode } from 'react';
import { AuthShell } from '@/src/components/auth/AuthShell';
import type { OwlMood } from '@/src/components/ui/Owl';

/** The account setup screens use the same card as sign-in, with the owl on top. */
export function AccountCard({ owl, title, children }: Readonly<{ owl?: OwlMood; title: string; children: ReactNode }>) {
    return (
        <AuthShell owl={owl}>
            <h1 className="text-center text-[20px] font-semibold mb-3">{title}</h1>
            {children}
        </AuthShell>
    );
}
