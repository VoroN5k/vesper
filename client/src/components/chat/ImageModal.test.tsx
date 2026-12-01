// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImageModal } from './ImageModal';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('ImageModal download', () => {
    // Under the enforced CSP, fetch() of a blob: URL is checked against connect-src (no blob:),
    // so a decrypted image must be saved straight from its object URL (M3 review I1).
    it('saves a decrypted blob: image without fetching it', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const clicked: { href: string; download: string }[] = [];
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
            clicked.push({ href: this.href, download: this.download });
        });

        render(<ImageModal src="blob:http://localhost:3000/abc" alt="" fileName="cat.jpg" onClose={() => {}} />);
        fireEvent.click(await screen.findByTitle('Завантажити'));

        expect(fetchSpy).not.toHaveBeenCalled();
        expect(clicked).toEqual([{ href: 'blob:http://localhost:3000/abc', download: 'cat.jpg' }]);
    });
});
