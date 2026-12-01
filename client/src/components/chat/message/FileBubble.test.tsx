// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { FilePayload } from '@/src/lib/v4/payload';

const openAttachment = vi.hoisted(() => vi.fn<(fileUrl: string, p: unknown) => Promise<string>>());
vi.mock('@/src/lib/attachments', async (orig) => ({
    ...(await orig<typeof import('@/src/lib/attachments')>()),
    openAttachment,
}));
vi.mock('@/src/hooks/useSignedUrl', () => ({
    resolveSignedUrl: vi.fn(),
    extractStoragePath: (u: string | null | undefined) => u?.match(/^\/storage\/[^/]+\/(.+)$/)?.[1] ?? null,
}));

const { FileBubble } = await import('./FileBubble');

afterEach(() => { cleanup(); openAttachment.mockReset(); });

const key = btoa(String.fromCharCode(...new Uint8Array(44)));
const pdf: FilePayload = { v: 1, t: 'file', path: '5/blob-a', name: 'plan.pdf', mime: 'application/pdf', size: 2048, key };

function show(fileUrl: string, file: FilePayload) {
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <FileBubble fileUrl={fileUrl} file={file} isMe={false} />
        </NextIntlClientProvider>,
    );
}

describe('FileBubble', () => {
    it('sizes an image bubble from its payload dimensions, before and after it loads', async () => {
        let resolve: (url: string) => void = () => {};
        openAttachment.mockReturnValue(new Promise<string>(r => { resolve = r; }));
        const photo: FilePayload = { ...pdf, name: 'cat.jpg', mime: 'image/jpeg', meta: { width: 4000, height: 3000 } };
        const { container } = show('/storage/b/5/blob-a', photo);

        const skeleton = container.firstElementChild as HTMLElement;
        expect([skeleton.style.width, skeleton.style.height]).toEqual(['260px', '195px']);

        resolve('blob:cat');
        const img = await screen.findByAltText('cat.jpg');
        expect([img.style.width, img.style.height]).toEqual(['260px', '195px']);
    });

    it('FileBubble does not fetch when the payload path differs from fileUrl', async () => {
        show('/storage/b/5/other', pdf);
        expect(await screen.findByText(en.message.cannot_open)).toBeTruthy();
        expect(openAttachment).not.toHaveBeenCalled();
    });

    it('an image that fails to decrypt shows the error state', async () => {
        openAttachment.mockRejectedValue(new Error('OperationError'));
        show('/storage/b/5/blob-a', { ...pdf, name: 'cat.jpg', mime: 'image/jpeg' });
        expect(await screen.findByText(en.message.cannot_open)).toBeTruthy();
    });

    it('a non-image file is not downloaded until clicked', async () => {
        openAttachment.mockResolvedValue('blob:decrypted');
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
        show('/storage/b/5/blob-a', pdf);
        expect(screen.getByText('plan.pdf')).toBeTruthy();
        expect(screen.getByText('2.0 KB')).toBeTruthy();
        expect(openAttachment).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: /plan\.pdf/ }));
        await waitFor(() => expect(click).toHaveBeenCalled());
        expect(openAttachment).toHaveBeenCalledTimes(1);
        click.mockRestore();
    });

    it('FileBubble shows an error when decryption fails', async () => {
        openAttachment.mockRejectedValue(new Error('OperationError'));
        show('/storage/b/5/blob-a', pdf);
        fireEvent.click(screen.getByRole('button', { name: /plan\.pdf/ }));
        expect(await screen.findByText(en.message.cannot_open)).toBeTruthy();
    });

    it('an image renders the decrypted blob', async () => {
        openAttachment.mockResolvedValue('blob:img');
        show('/storage/b/5/blob-a', { ...pdf, name: 'cat.jpg', mime: 'image/jpeg' });
        await waitFor(() => expect(screen.getByRole('img').getAttribute('src')).toBe('blob:img'));
    });
});
