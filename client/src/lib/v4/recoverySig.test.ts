import { describe, expect, it } from 'vitest';
import { bytesToHex } from './encoding';
import { rkCreateMessage, rkReplaceMessage } from './recoverySig';

// Known-answer vectors shared with the server (server/src/common/identity-signature.spec.ts).
const CREATE_KAT = '7665737065722d726b312d637265617465' + '0000000000000007' + '00000008' + '726b313a41414141';
const REPLACE_KAT = '7665737065722d726b312d7265706c616365' + '0000000000000007'
    + '00000008' + '726b313a41414141' + '00000008' + '726b313a42424242';

describe('rk1 signing messages (QA S1)', () => {
    it('create message matches the server KAT', () => {
        expect(bytesToHex(rkCreateMessage(7, 'rk1:AAAA'))).toBe(CREATE_KAT);
    });

    it('replace message matches the server KAT', () => {
        expect(bytesToHex(rkReplaceMessage(7, 'rk1:AAAA', 'rk1:BBBB'))).toBe(REPLACE_KAT);
    });
});
