import { Landing } from '@/src/components/landing/Landing';

// Signed-in visitors never get here: the proxy (src/proxy.ts) sends them to /chat.
export default function HomePage() {
    return <Landing signedIn={false} />;
}
