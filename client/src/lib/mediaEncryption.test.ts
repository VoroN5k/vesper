import { describe, expect, it } from 'vitest';
import {
    decryptMedia,
    encryptMedia,
    packMediaKey,
    unpackMediaKey,
} from '@/src/lib/mediaEncryption';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('encryptMedia / decryptMedia', () => {
    it('round-trips file contents', async () => {
        const plain = bytes('synthetic test file contents');
        const { encryptedBlob, key, iv } = await encryptMedia(plain.buffer as ArrayBuffer);

        const decrypted = await decryptMedia(await encryptedBlob.arrayBuffer(), key, iv);

        expect(new Uint8Array(decrypted)).toEqual(plain);
    });

    it('never uploads plaintext: the blob differs from the input and is opaque', async () => {
        const plain = bytes('synthetic test file contents');
        const { encryptedBlob } = await encryptMedia(plain.buffer as ArrayBuffer);

        const ct = new Uint8Array(await encryptedBlob.arrayBuffer());
        expect(encryptedBlob.type).toBe('application/octet-stream');
        expect(ct.length).toBe(plain.length + 16); // GCM tag
        expect(Buffer.from(ct).includes(Buffer.from(plain))).toBe(false);
    });

    it('uses a fresh key and IV for every file', async () => {
        const plain = bytes('same input twice');
        const a = await encryptMedia(plain.buffer as ArrayBuffer);
        const b = await encryptMedia(plain.buffer as ArrayBuffer);

        expect(a.key).not.toEqual(b.key);
        expect(a.iv).not.toEqual(b.iv);
    });

    it('rejects decryption with a different key', async () => {
        const { encryptedBlob, iv } = await encryptMedia(bytes('secret').buffer as ArrayBuffer);
        const wrongKey = crypto.getRandomValues(new Uint8Array(32));

        await expect(decryptMedia(await encryptedBlob.arrayBuffer(), wrongKey, iv)).rejects.toThrow();
    });

    it('rejects tampered ciphertext', async () => {
        const { encryptedBlob, key, iv } = await encryptMedia(bytes('secret').buffer as ArrayBuffer);
        const ct = new Uint8Array(await encryptedBlob.arrayBuffer());
        ct[0] ^= 0x01;

        await expect(decryptMedia(ct.buffer, key, iv)).rejects.toThrow();
    });

    it('rejects a different IV', async () => {
        const { encryptedBlob, key } = await encryptMedia(bytes('secret').buffer as ArrayBuffer);
        const wrongIv = crypto.getRandomValues(new Uint8Array(12));

        await expect(decryptMedia(await encryptedBlob.arrayBuffer(), key, wrongIv)).rejects.toThrow();
    });
});

describe('packMediaKey / unpackMediaKey', () => {
    it('packs key(32) || iv(12) into 44 bytes and back', () => {
        const key = crypto.getRandomValues(new Uint8Array(32));
        const iv = crypto.getRandomValues(new Uint8Array(12));

        const packed = packMediaKey(key, iv);

        expect(packed.length).toBe(44);
        expect(unpackMediaKey(packed)).toEqual({ key, iv });
    });
});
