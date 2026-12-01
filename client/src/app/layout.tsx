import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { AppearanceProvider } from '@/src/context/AppearanceProvider';
import { APPEARANCE_BOOT_SCRIPT } from '@/src/lib/ui/appearanceBoot';
import { SocketProvider } from '@/src/context/SocketContext';
import AuthSync from '@/src/app/auth/AuthSync';

const inter = Inter({ subsets: ['latin', 'cyrillic'] });

export const metadata: Metadata = {
    title: 'Vesper',
    description: 'End-to-end encrypted messenger',
    manifest: '/manifest.json',
    appleWebApp: {
        capable: true,
        // Not black-translucent: on the current iOS the home-screen app then starts under the status
        // bar but is sized as if it did not, so its last status-bar height is never drawn (the input
        // ended in a dark strip). With 'black' the page starts below the status bar and reaches the bottom.
        statusBarStyle: 'black',
        title: 'Vesper',
    },
};


export default async function RootLayout({
                                             children,
                                         }: {
    children: React.ReactNode;
}) {
    const locale   = await getLocale();
    const messages = await getMessages();
    // Set per request by the proxy (src/proxy.ts) together with the CSP.
    const nonce    = (await headers()).get('x-nonce') ?? undefined;

    return (
        <html lang={locale} className="dark" data-theme="dusk" data-wallpaper="pattern" suppressHydrationWarning>
        <head>
            <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
            <meta name="theme-color" content="#0d0a1c" />
            <meta name="mobile-web-app-capable" content="yes" />
            <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
            <link rel="icon" href="/icons/icon-192.png" sizes="192x192" type="image/png" />
            <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
            <script
                nonce={nonce}
                dangerouslySetInnerHTML={{
                    // Compile-time constant (no user data): applies the stored appearance before paint.
                    __html: APPEARANCE_BOOT_SCRIPT,
                }}
            />
        </head>
        <body className={inter.className} suppressHydrationWarning>
        <NextIntlClientProvider locale={locale} messages={messages}>
            <AuthSync />
            <AppearanceProvider>
                <SocketProvider>
                    {children}
                </SocketProvider>
            </AppearanceProvider>
        </NextIntlClientProvider>
        </body>
        </html>
    );
}