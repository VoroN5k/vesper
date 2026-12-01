// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import { GifBubble } from './GifBubble';

afterEach(cleanup);

describe('GifBubble', () => {
    it('GifBubble makes no request before the click', () => {
        render(<NextIntlClientProvider locale="en" messages={en}><GifBubble id="xT9IgG50Fb7Mi0prBC" /></NextIntlClientProvider>);
        expect(screen.queryByRole('img')).toBeNull();
        expect(document.body.innerHTML).not.toContain('media.giphy.com');
        fireEvent.click(screen.getByRole('button', { name: en.chat.gif_load }));
        expect(screen.getByRole('img').getAttribute('src')).toBe('https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif');
    });
});
