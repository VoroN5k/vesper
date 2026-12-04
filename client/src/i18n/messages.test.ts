import { describe, expect, it } from 'vitest';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';

const files: Record<string, unknown> = { uk, en };

/** Dotted paths of every leaf string. */
function leaves(node: unknown, prefix = ''): [string, string][] {
    if (typeof node === 'string') return [[prefix, node]];
    if (node && typeof node === 'object') {
        return Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
    }
    return [];
}

describe('message files', () => {
    it('uk and en have the same keys', () => {
        const keys = (m: unknown) => leaves(m).map(([k]) => k).sort();
        expect(keys(en)).toEqual(keys(uk));
    });

    it.each(['uk', 'en'])('%s has no em dash', locale => {
        const withDash = leaves(files[locale]).filter(([, v]) => v.includes('—')).map(([k]) => k);
        expect(withDash).toEqual([]);
    });
});

describe('recovery code wording', () => {
    it.each(['uk', 'en'])('%s account, devices and recovery texts say "recovery code", not "Recovery Key"', locale => {
        const m = files[locale] as Record<string, unknown>;
        const hits = ['account', 'devices', 'recovery']
            .flatMap(ns => leaves(m[ns], ns))
            .filter(([, v]) => v.includes('Recovery Key'))
            .map(([k]) => k);
        expect(hits).toEqual([]);
    });
});
