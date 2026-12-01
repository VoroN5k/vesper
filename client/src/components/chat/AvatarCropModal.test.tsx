// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { AvatarCropModal } from './AvatarCropModal';

afterEach(cleanup);

describe('AvatarCropModal', () => {
    it('is a dark, labelled dialog in the theme colours (no white light-theme box)', () => {
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <AvatarCropModal onClose={vi.fn()} onSave={vi.fn()} />
            </NextIntlClientProvider>,
        );
        const dialog = screen.getByRole('dialog', { name: en.avatarCrop.title });
        expect(dialog.outerHTML).not.toMatch(/[\s"]bg-white[\s"]/); // a white box; hover:bg-white/5 is fine
        expect(dialog.getAttribute('style')).toContain('--bg-elevated');
        expect(screen.getByText(en.avatarCrop.choose)).toBeTruthy();
    });
});
