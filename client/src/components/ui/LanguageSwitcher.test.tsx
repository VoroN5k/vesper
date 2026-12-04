// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageSwitcher } from './LanguageSwitcher';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

describe('LanguageSwitcher', () => {
    it.each([['uk', 'UA'], ['en', 'EN']])('%s shows a drawn flag, not an emoji Windows cannot draw', (locale, label) => {
        render(<LanguageSwitcher currentLocale={locale} />);
        const button = screen.getByRole('button');
        expect(button.querySelector('svg')).toBeTruthy();
        expect(button.textContent).toBe(label);
        expect(button.textContent).not.toMatch(/\p{Regional_Indicator}/u);
    });
});
