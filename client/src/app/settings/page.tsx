'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Settings live inside the chat shell now (`/chat?tab=settings`); keep old links working.
export default function SettingsRedirect() {
    const router = useRouter();
    useEffect(() => { router.replace('/chat?tab=settings'); }, [router]);
    return null;
}
