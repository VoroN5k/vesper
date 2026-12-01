import { describe, expect, it } from 'vitest';
import { finishEdit, getDraft, setDraft, startEdit } from './drafts';

describe('drafts', () => {
    it('get after set returns the text', () => {
        setDraft(41, 'half a thought');
        expect(getDraft(41)).toBe('half a thought');
    });

    it('an unknown chat is empty', () => {
        expect(getDraft(987654)).toBe('');
    });

    it('setting an empty draft forgets it', () => {
        setDraft(42, 'x');
        setDraft(42, '');
        expect(getDraft(42)).toBe('');
    });
});

describe('edit flow', () => {
    const msg = { id: 7, content: 'helo' };

    it('start keeps the draft and puts the original into the input', () => {
        const s = startEdit('my draft', msg);
        expect(s.input).toBe('helo');
        expect(s.edit).toEqual({ messageId: 7, original: 'helo', draftBefore: 'my draft' });
    });

    it('save returns the draft and an edit command with the trimmed text', () => {
        const { edit } = startEdit('my draft', msg);
        expect(finishEdit(edit, '  hello ', 'save')).toEqual({ input: 'my draft', command: { messageId: 7, text: 'hello' } });
    });

    it('save with unchanged or empty text sends nothing', () => {
        const { edit } = startEdit('', msg);
        expect(finishEdit(edit, 'helo', 'save').command).toBeNull();
        expect(finishEdit(edit, '   ', 'save').command).toBeNull();
    });

    it('cancel returns the draft and sends nothing', () => {
        const { edit } = startEdit('my draft', msg);
        expect(finishEdit(edit, 'hello', 'cancel')).toEqual({ input: 'my draft', command: null });
    });
});
