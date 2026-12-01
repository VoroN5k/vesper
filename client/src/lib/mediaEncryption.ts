// AES-256-GCM media encryption for attachments (lib/attachments.ts). The file is encrypted
// with a random one-time key (WebCrypto); only the 44-byte key ‖ iv bundle travels, inside
// the v4 payload, so multi-MB buffers never cross the WASM boundary.

export interface EncryptedMedia {
    encryptedBlob: Blob;
    key: Uint8Array; // 32 bytes AES-256
    iv:  Uint8Array; // 12 bytes GCM nonce
}

export async function encryptMedia(data: ArrayBuffer | Blob): Promise<EncryptedMedia> {
    const key = crypto.getRandomValues(new Uint8Array(32)) as Uint8Array<ArrayBuffer>;
    const iv  = crypto.getRandomValues(new Uint8Array(12)) as Uint8Array<ArrayBuffer>;
    const cryptoKey = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const plaintext = data instanceof Blob ? await data.arrayBuffer() : data;
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, plaintext);
    return { encryptedBlob: new Blob([ct], { type: 'application/octet-stream' }), key, iv };
}

export async function decryptMedia(
    encryptedData: ArrayBuffer,
    key: Uint8Array,
    iv: Uint8Array,
): Promise<ArrayBuffer> {
    const cryptoKey = await crypto.subtle.importKey(
        'raw', key as Uint8Array<ArrayBuffer>, 'AES-GCM', false, ['decrypt'],
    );
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> }, cryptoKey, encryptedData);
}

// Wire: key(32) || iv(12) = 44 bytes
export function packMediaKey(key: Uint8Array, iv: Uint8Array): Uint8Array {
    const out = new Uint8Array(44);
    out.set(key, 0);
    out.set(iv, 32);
    return out;
}

export function unpackMediaKey(buf: Uint8Array): { key: Uint8Array; iv: Uint8Array } {
    return { key: buf.slice(0, 32), iv: buf.slice(32, 44) };
}
