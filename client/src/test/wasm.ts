// Test helper: loads the real WASM crypto module in Node (Vitest), the same binary the
// browser worker uses. CI builds it into src/wasm/ before the client tests run.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as bindings from '../wasm/messenger_crypto_wasm';
import { createWasmApi, type WasmApi } from '../lib/cryptoWorkerClient';
import { createDispatch } from '../workers/cryptoDispatch';

let loaded = false;

export function loadWasm(): typeof bindings {
    if (!loaded) {
        const path = fileURLToPath(new URL('../wasm/messenger_crypto_wasm_bg.wasm', import.meta.url));
        bindings.initSync({ module: readFileSync(path) });
        loaded = true;
    }
    return bindings;
}

/** The app's typed crypto API, dispatching in-process to the real WASM (no worker). */
export function wasmApi(): WasmApi {
    const dispatch = createDispatch(loadWasm());
    return createWasmApi(async (type, payload = {}) => dispatch(type, payload) as never);
}
