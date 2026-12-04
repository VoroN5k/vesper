// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Owl, type OwlMood } from './Owl';

afterEach(cleanup);

describe('Owl', () => {
    it.each<OwlMood>(['idle', 'sleep', 'error', 'happy'])('renders the %s mood', (mood) => {
        const { container } = render(<Owl mood={mood} />);
        expect(container.querySelector(`[data-mood="${mood}"]`)).toBeTruthy();
    });

    it('only the idle owl blinks', () => {
        const idle = render(<Owl mood="idle" />);
        expect(idle.container.querySelector('.owl-blink')).toBeTruthy();
        idle.unmount();
        const happy = render(<Owl mood="happy" />);
        expect(happy.container.querySelector('.owl-blink')).toBeNull();
    });
});
