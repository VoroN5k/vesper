import { describe, expect, it } from 'vitest';
import { baseMime, toWaveform, voiceFileName, voiceMeta } from './attachmentMeta';

describe('attachment meta', () => {
    it('baseMime strips parameters and refuses active types', () => {
        expect(baseMime('audio/webm;codecs=opus')).toBe('audio/webm');
        expect(baseMime('Image/PNG')).toBe('image/png');
        expect(baseMime('image/svg+xml')).toBe('application/octet-stream');
        expect(baseMime('text/html')).toBe('application/octet-stream');
        expect(baseMime('')).toBe('application/octet-stream');
        expect(baseMime('garbage', 'audio/webm')).toBe('audio/webm');
    });

    it('toWaveform resamples to at most 128 bytes', () => {
        expect(toWaveform([])).toEqual([]);
        expect(toWaveform([0, 0.5, 1])).toEqual([0, 128, 255]);
        const long = toWaveform(Array.from({ length: 1000 }, () => 2));
        expect(long).toHaveLength(128);
        expect(new Set(long)).toEqual(new Set([255]));
        expect(toWaveform([Number.NaN, -1])).toEqual([0, 0]);
    });

    it('voiceMeta bounds the duration', () => {
        expect(voiceMeta(5000, []).duration).toBe(3600);
        expect(voiceMeta(Number.NaN, []).duration).toBe(0);
    });

    it('voiceFileName follows the recorder MIME', () => {
        expect(voiceFileName('audio/ogg;codecs=opus')).toBe('voice.ogg');
        expect(voiceFileName('audio/unknown')).toBe('voice.webm');
    });
});
