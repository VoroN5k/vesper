import init, * as wasmBindings from '../wasm/messenger_crypto_wasm';
import { createDispatch, type Payload } from './cryptoDispatch';

type Req = { id: string; type: string; payload: Payload };
type Resp =
    | { id: string; ok: true; result: Record<string, unknown> }
    | { id: string; ok: false; error: string };

let dispatch: ReturnType<typeof createDispatch> | null = null;

self.onmessage = async (ev: MessageEvent) => {
    const data = ev.data;

    // 1. Initialisation: fetch the WASM binary from /public/wasm (built with --target web).
    if (data.type === '__init__') {
        try {
            const wasmUrl = new URL('/wasm/messenger_crypto_wasm_bg.wasm', self.location.origin).href;
            await init(wasmUrl);
            dispatch = createDispatch(wasmBindings);
            self.postMessage({ type: '__ready__' });
        } catch (err) {
            console.error('WASM Worker Initialization Failed:', err);
            self.postMessage({ type: '__error__', error: String(err) });
        }
        return;
    }

    // 2. Calls before initialisation are a programming error.
    if (!dispatch) {
        console.error('WASM worker called before __init__');
        return;
    }

    // 3. Crypto calls.
    const { id, type, payload: p } = data as Req;
    let resp: Resp;
    try {
        resp = { id, ok: true, result: dispatch(type, p) };
    } catch (e) {
        resp = { id, ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    (self as unknown as Worker).postMessage(resp);
};

export {};
