import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Unit tests for pure client logic (src/lib, hook helpers).
// Runs in Node: WebCrypto, TextEncoder, Blob and atob/btoa are available there.
// Hook tests opt into a DOM with `// @vitest-environment jsdom` and use renderHook.
export default defineConfig({
    resolve: {
        // Same mapping as "paths": { "@/*": ["./*"] } in tsconfig.json.
        alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
    },
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
});
