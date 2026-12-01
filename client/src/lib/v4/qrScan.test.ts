import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import { decodeQrFrame } from './qrScan';

/** Renders `text` as a QR code into an RGBA frame, like a camera frame would be. */
function frame(text: string, scale = 4, quiet = 4) {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const size = (modules.size + quiet * 2) * scale;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y = 0; y < modules.size; y++) {
        for (let x = 0; x < modules.size; x++) {
            if (!modules.get(x, y)) continue;
            for (let dy = 0; dy < scale; dy++) {
                for (let dx = 0; dx < scale; dx++) {
                    const i = (((y + quiet) * scale + dy) * size + (x + quiet) * scale + dx) * 4;
                    data[i] = data[i + 1] = data[i + 2] = 0;
                }
            }
        }
    }
    return { data, width: size, height: size };
}

describe('decodeQrFrame', () => {
    it('reads back the approval QR text', () => {
        const text = `vesper-approve1:${'ab'.repeat(16)}:ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345`;
        expect(decodeQrFrame(frame(text))).toBe(text);
    });

    it('returns null for a blank frame', () => {
        expect(decodeQrFrame({ data: new Uint8ClampedArray(64 * 64 * 4).fill(255), width: 64, height: 64 })).toBeNull();
    });

    it('returns null for a frame whose buffer does not match its size', () => {
        expect(decodeQrFrame({ data: new Uint8ClampedArray(10), width: 64, height: 64 })).toBeNull();
    });
});
