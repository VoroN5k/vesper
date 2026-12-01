// Unsent text per chat, and the edit-in-the-input flow (spec §10).
// Drafts are plaintext, so they live in memory only (never localStorage); they survive switching
// chats and remounts (e.g. crossing the 768 px breakpoint), not a reload.

const drafts = new Map<number, string>();

export function getDraft(convId: number): string {
    return drafts.get(convId) ?? '';
}

export function setDraft(convId: number, text: string): void {
    if (text) drafts.set(convId, text);
    else drafts.delete(convId);
}

export interface EditState {
    messageId: number;
    original: string;
    /** What was in the input before the edit started; it comes back afterwards. */
    draftBefore: string;
}

export function startEdit(currentInput: string, msg: { id: number; content: string }): { edit: EditState; input: string } {
    return { edit: { messageId: msg.id, original: msg.content, draftBefore: currentInput }, input: msg.content };
}

/** Ends an edit: the input gets the old draft back; a save with new, non-empty text yields the edit to send. */
export function finishEdit(edit: EditState, text: string, how: 'save' | 'cancel'): {
    input: string; command: { messageId: number; text: string } | null;
} {
    const trimmed = text.trim();
    const changed = how === 'save' && trimmed.length > 0 && trimmed !== edit.original.trim();
    return { input: edit.draftBefore, command: changed ? { messageId: edit.messageId, text: trimmed } : null };
}
