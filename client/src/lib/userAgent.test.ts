import { describe, expect, it } from 'vitest';
import { describeUserAgent } from './userAgent';

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const EDGE_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0';

describe('describeUserAgent', () => {
    it('names common browsers and systems', () => {
        expect(describeUserAgent(CHROME_WIN)).toEqual({ browser: 'Chrome', os: 'Windows 10/11' });
        expect(describeUserAgent(SAFARI_IPHONE)).toEqual({ browser: 'Safari', os: 'iPhone' });
        expect(describeUserAgent(FIREFOX_LINUX)).toEqual({ browser: 'Firefox', os: 'Linux' });
        expect(describeUserAgent(EDGE_WIN)).toEqual({ browser: 'Edge', os: 'Windows 10/11' });
    });

    it('returns nulls for unknown or missing input instead of echoing it', () => {
        expect(describeUserAgent(null)).toEqual({ browser: null, os: null });
        expect(describeUserAgent('<script>alert(1)</script>')).toEqual({ browser: null, os: null });
    });
});
