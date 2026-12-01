// Reads a QR code from one camera frame (RGBA pixels), e.g. a device-approval QR shown by
// a new device. Uses jsqr, which works where the BarcodeDetector API is missing (Chrome on
// Windows). The decoded text is untrusted: callers parse it with parseApprovalQr.
import jsQR from 'jsqr';

export interface Frame { data: Uint8ClampedArray; width: number; height: number }

export function decodeQrFrame(frame: Frame): string | null {
    const { data, width, height } = frame;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null;
    if (data.length !== width * height * 4) return null;
    return jsQR(data, width, height)?.data ?? null;
}
