// Security regression: an auth form without method="post" falls back to a GET submit when
// its JavaScript does not run, which puts the email and password into the URL (browser
// history, server and proxy logs). Found in the M2 plan-4 browser check.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const authDir = fileURLToPath(new URL('../app/auth', import.meta.url));

function pages(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        return statSync(p).isDirectory() ? pages(p) : name === 'page.tsx' ? [p] : [];
    });
}

describe('auth forms', () => {
    it('every <form> under app/auth submits with method="post"', () => {
        const offenders: string[] = [];
        for (const file of pages(authDir)) {
            const forms = readFileSync(file, 'utf8').match(/<form\b[^>]*>/g) ?? [];
            for (const tag of forms) if (!/\bmethod="post"/.test(tag)) offenders.push(`${file}: ${tag}`);
        }
        expect(offenders).toEqual([]);
    });
});
