import type { ReactNode } from 'react';
import { ToastProvider } from '@/src/components/ui/Toast';

export default function ChatLayout({ children }: { children: ReactNode }) {
    return <ToastProvider>{children}</ToastProvider>;
}
