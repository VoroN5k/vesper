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

describe('ImageModal on a phone', () => {
    const open = (onClose = vi.fn()) => {
        render(<ImageModal src="blob:http://localhost:3000/abc" alt="" onClose={onClose} />);
        return { onClose, root: document.querySelector('[data-image-viewer]') as HTMLElement };
    };
    const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });

    // In the iOS home-screen app the page starts under the status bar, which hid the close button.
    it('keeps the top bar below the status bar', () => {
        const { root } = open();
        const bar = root.querySelector('[data-image-viewer-bar]') as HTMLElement;
        expect(bar.style.paddingTop).toContain('safe-area-inset-top');
    });

    it('a swipe down closes it; a short or sideways one does not', () => {
        const { root, onClose } = open();
        fireEvent.touchStart(root, touch(100, 100));
        fireEvent.touchMove(root, touch(180, 120));
        fireEvent.touchEnd(root);
        fireEvent.touchStart(root, touch(100, 100));
        fireEvent.touchMove(root, touch(100, 140));
        fireEvent.touchEnd(root);
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.touchStart(root, touch(100, 100));
        fireEvent.touchMove(root, touch(104, 160));
        fireEvent.touchMove(root, touch(106, 260));
        fireEvent.touchEnd(root);
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
