// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BodyPortal } from './BodyPortal';

afterEach(cleanup);

describe('BodyPortal', () => {
    // position: fixed is relative to the nearest transformed ancestor (screen transitions use
    // transforms), so modals opened from a panel covered only that panel.
    it('renders its children directly in <body>, outside a transformed panel', () => {
        render(<div style={{ transform: 'translateX(0)' }} data-testid="panel"><BodyPortal><div>MODAL</div></BodyPortal></div>);
        expect(screen.getByText('MODAL').parentElement).toBe(document.body);
        expect(screen.getByTestId('panel').textContent).toBe('');
    });
});
