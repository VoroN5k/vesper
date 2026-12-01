// Messages the account identity key signs for Recovery blob writes (QA S1,
// docs/design/2026-11-30-account-identity-binding-design.md). Same bytes as
// server/src/common/identity-signature.ts:
//   "vesper-rk1-create"  ‖ be64(userId) ‖ be32(len) ‖ blob
//   "vesper-rk1-replace" ‖ be64(userId) ‖ be32(len) ‖ oldBlob ‖ be32(len) ‖ newBlob
import { be32, be64, concat, utf8 } from './encoding';

const CREATE_CTX = utf8('vesper-rk1-create');
const REPLACE_CTX = utf8('vesper-rk1-replace');

function lengthPrefixed(s: string): Uint8Array {
    const bytes = utf8(s);
    return concat(be32(bytes.length), bytes);
}

export function rkCreateMessage(userId: number, blob: string): Uint8Array {
    return concat(CREATE_CTX, be64(userId), lengthPrefixed(blob));
}

export function rkReplaceMessage(userId: number, oldBlob: string, newBlob: string): Uint8Array {
    return concat(REPLACE_CTX, be64(userId), lengthPrefixed(oldBlob), lengthPrefixed(newBlob));
}
