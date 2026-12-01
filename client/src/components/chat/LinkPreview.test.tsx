// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/axios', () => ({ default: { get } }));
const { LinkPreview } = await import('./LinkPreview');

afterEach(() => {
    cleanup();
    get.mockReset();
});

// Link-preview images live on arbitrary hosts: the enforced CSP blocks them, and loading them
// would tell those hosts every reader's IP. Until sender-side previews exist, show text only.
describe('LinkPreview', () => {
    it('shows the title and description but never loads the og:image', async () => {
        get.mockResolvedValue({ data: {
            url: 'https://a.example.test/post', title: 'A post', description: 'About it',
            image: 'https://img.example.test/cover.png', siteName: 'Example',
        } });

        const { container } = render(<LinkPreview url="https://a.example.test/post" isMe={false} />);

        expect(await screen.findByText('A post')).toBeTruthy();
        expect(screen.getByText('About it')).toBeTruthy();
        expect(container.querySelector('img')).toBeNull();
    });

    it('falls back to the plain host link when the preview has only an image', async () => {
        get.mockResolvedValue({ data: { url: 'https://b.example.test/', image: 'https://img.example.test/x.png' } });

        const { container } = render(<LinkPreview url="https://b.example.test/" isMe={false} />);

        expect(await screen.findByText('b.example.test')).toBeTruthy();
        expect(container.querySelector('img')).toBeNull();
    });
});
