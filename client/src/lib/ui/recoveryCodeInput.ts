// Display-only formatting of a recovery code as it is typed. Mirrors the input rules of
// crypto/core/src/recovery_key.rs; the real check (checksum included) stays in Rust.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SYMBOLS = 28;
const GROUP = 4;

const CYRILLIC: Record<string, string> = {
    А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: '0', Р: 'P', С: 'C', Т: 'T', Х: 'X',
};
const LOOK_ALIKE: Record<string, string> = { O: '0', I: '1', L: '1' };

const isSeparator = (c: string) => /\s/.test(c) || c === '-' || /[‐-―−​﻿]/.test(c);

function symbol(c: string): string | null {
    const upper = c.toUpperCase();
    const folded = CYRILLIC[upper] ?? LOOK_ALIKE[upper] ?? upper;
    return ALPHABET.includes(folded) && folded.length === 1 ? folded : null;
}

/** The typed text as the code is shown (groups of 4), and whether a character had to be dropped. */
export function formatRecoveryInput(raw: string): { display: string; invalid: boolean } {
    let symbols = '';
    let invalid = false;
    for (const c of raw) {
        if (isSeparator(c)) continue;
        const s = symbol(c);
        if (s === null) { invalid = true; continue; }
        if (symbols.length < SYMBOLS) symbols += s;
    }
    const groups = symbols.match(new RegExp(`.{1,${GROUP}}`, 'g')) ?? [];
    return { display: groups.join('-'), invalid };
}
