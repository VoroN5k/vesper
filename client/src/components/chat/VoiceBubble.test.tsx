// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { FilePayload } from '@/src/lib/v4/payload';

const openAttachment = vi.hoisted(() => vi.fn(async () => 'blob:voice'));
vi.mock('@/src/lib/attachments', async (orig) => ({ ...(await orig<typeof import('@/src/lib/attachments')>()), openAttachment }));
vi.mock('@/src/hooks/useSignedUrl', () => ({
    resolveSignedUrl: vi.fn(),
    extractStoragePath: (u: string | null | undefined) => u?.match(/^\/storage\/[^/]+\/(.+)$/)?.[1] ?? null,
}));
const { VoiceBubble } = await import('./VoiceBubble');

afterEach(cleanup);

const voice: FilePayload = {
    v: 1, t: 'file', path: '5/v', name: 'voice.webm', mime: 'audio/webm', size: 9,
    key: btoa(String.fromCharCode(...new Uint8Array(44))), meta: { duration: 75, waveform: [10, 200] },
};

describe('VoiceBubble', () => {
    it('shows the payload duration and downloads only on the first play', () => {
        render(<NextIntlClientProvider locale="en" messages={en}><VoiceBubble fileUrl="/storage/b/5/v" file={voice} isMe={false} /></NextIntlClientProvider>);
        expect(screen.getByText('01:15')).toBeTruthy();
        expect(openAttachment).not.toHaveBeenCalled();
        fireEvent.click(screen.getAllByRole('button')[0]);
        expect(openAttachment).toHaveBeenCalledTimes(1);
    });
});
