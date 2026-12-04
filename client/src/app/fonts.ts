import { JetBrains_Mono, Onest, Unbounded } from 'next/font/google';

// Part-3 fonts. next/font downloads them at build time and serves them from our origin,
// so there are no runtime requests to Google (CSP stays 'self').
// Onest: sign-in/onboarding screens and the landing; Unbounded: the VESPER wordmark and
// landing headings; JetBrains Mono: codes and keys only. The app interior keeps Inter.
export const onest = Onest({ subsets: ['latin', 'cyrillic'], display: 'swap', variable: '--font-onest' });
export const unbounded = Unbounded({ subsets: ['latin', 'cyrillic'], display: 'swap', variable: '--font-unbounded' });
export const jetbrainsMono = JetBrains_Mono({ subsets: ['latin', 'cyrillic'], display: 'swap', variable: '--font-mono' });
