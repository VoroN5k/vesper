// Device approval (M2 design §8, ARCHITECTURE "Device approval"): a new device shows a QR
// (or a typed code) holding the approval id and a 128-bit OTP; an own `ready` device scans
// it and seals the account keys for the new device. The OTP never goes to the server, so
// the server, which relays both public keys and the payload, can neither read the keys nor
// swap a public key unnoticed. All crypto runs in the WASM worker.
import type { WasmApi } from '../cryptoWorkerClient';
import { b64, hexToBytes, unb64 } from './encoding';
import { httpStatus, type Http } from './http';

export const APPROVAL_QR_PREFIX = 'vesper-approve1:';
const APPROVAL_ID = /^[0-9a-f]{32}$/;
const MAX_CODE_LEN = 64;

type ApprovalApi = Pick<WasmApi,
    'approvalGenerateKeypair' | 'approvalPublicKey' | 'approvalGenerateOtp' | 'approvalCodeEncode'
    | 'approvalCodeDecode' | 'approvalSeal' | 'approvalOpen'>;

export interface PendingApproval {
    id: string;
    /** secret(32) ‖ public(32); wiped once the approval finishes. */
    keypair: Uint8Array;
    otp: Uint8Array;
    qrText: string;
    code: string;
    expiresAt: string;
}

/** GET /device-approvals/:id: status only; it never hands out or consumes the payload. */
type ApprovalState = { status: 'pending' | 'approved'; newDevicePub: string };

/** New device: registers an approval session and returns what to show in the QR. */
export async function startApproval(api: ApprovalApi, http: Http): Promise<PendingApproval> {
    const { keypair } = await api.approvalGenerateKeypair();
    const { otp } = await api.approvalGenerateOtp();
    const { code } = await api.approvalCodeEncode(otp);
    const { data } = await http.post<{ id: string; expiresAt: string }>('/device-approvals', {
        newDevicePub: b64(keypair.slice(32, 64)),
    });
    if (!APPROVAL_ID.test(data.id)) throw new Error('invalid approval id');
    return { id: data.id, keypair, otp, code, qrText: `${APPROVAL_QR_PREFIX}${data.id}:${code}`, expiresAt: data.expiresAt };
}

/** Parses the QR text shown by a new device; null for anything else. */
export function parseApprovalQr(text: string): { id: string; code: string } | null {
    if (!text.startsWith(APPROVAL_QR_PREFIX)) return null;
    const rest = text.slice(APPROVAL_QR_PREFIX.length);
    const sep = rest.indexOf(':');
    if (sep < 0) return null;
    const id = rest.slice(0, sep);
    const code = rest.slice(sep + 1);
    if (!APPROVAL_ID.test(id) || code.length === 0 || code.length > MAX_CODE_LEN) return null;
    return { id, code };
}

/** Approving device: seals `accountKeys` for the session `id`; wipes `accountKeys`. */
export async function approveDevice(
    api: ApprovalApi,
    http: Http,
    req: { id: string; code: string; userId: number; accountKeys: Uint8Array },
): Promise<'approved' | 'bad_code' | 'not_found' | 'conflict'> {
    let otp: Uint8Array | null = null;
    let keypair: Uint8Array | null = null;
    try {
        const approvalId = hexToBytes(req.id);
        if (!approvalId || approvalId.length !== 16) return 'not_found';
        try {
            otp = (await api.approvalCodeDecode(req.code)).otp;
        } catch {
            return 'bad_code';
        }
        let state: ApprovalState;
        try {
            state = (await http.get<ApprovalState>(`/device-approvals/${req.id}`)).data;
        } catch (e) {
            if (httpStatus(e) === 404) return 'not_found';
            throw e;
        }
        if (state.status !== 'pending') return 'conflict';
        const newDevicePub = unb64(state.newDevicePub);
        if (!newDevicePub || newDevicePub.length !== 32) return 'not_found';

        keypair = (await api.approvalGenerateKeypair()).keypair;
        const { payload } = await api.approvalSeal(keypair, newDevicePub, otp, approvalId, req.userId, req.accountKeys);
        try {
            await http.post(`/device-approvals/${req.id}/approve`, {
                approverPub: b64(keypair.slice(32, 64)),
                payload: b64(payload),
            });
        } catch (e) {
            const status = httpStatus(e);
            if (status === 409) return 'conflict';
            if (status === 404) return 'not_found';
            throw e;
        }
        return 'approved';
    } finally {
        req.accountKeys.fill(0);
        otp?.fill(0);
        keypair?.fill(0);
    }
}

export type ReceiveResult = { status: 'pending' } | { status: 'done'; accountKeys: Uint8Array } | { status: 'failed' };

/**
 * New device: checks the session and, once approved, claims the payload (POST …/claim,
 * single-use on the server). `done` returns the account keys (callers wipe them);
 * `failed` means the payload did not open or the session is gone — the user starts over.
 */
export async function receiveApproval(api: ApprovalApi, http: Http, p: PendingApproval, userId: number): Promise<ReceiveResult> {
    let state: ApprovalState;
    try {
        state = (await http.get<ApprovalState>(`/device-approvals/${p.id}`)).data;
    } catch (e) {
        if (httpStatus(e) === 404) return finish(p, { status: 'failed' });
        throw e;
    }
    if (state.status !== 'approved') return { status: 'pending' };
    let claimed: { approverPub: string; payload: string };
    try {
        claimed = (await http.post<{ approverPub: string; payload: string }>(`/device-approvals/${p.id}/claim`)).data;
    } catch (e) {
        if (httpStatus(e) === 404) return finish(p, { status: 'failed' });
        throw e;
    }
    const approverPub = unb64(claimed.approverPub);
    const payload = unb64(claimed.payload);
    const approvalId = hexToBytes(p.id);
    if (!approverPub || approverPub.length !== 32 || !payload || !approvalId) return finish(p, { status: 'failed' });
    try {
        const { accountKeys } = await api.approvalOpen(p.keypair, approverPub, p.otp, approvalId, userId, payload);
        return finish(p, { status: 'done', accountKeys });
    } catch {
        return finish(p, { status: 'failed' });
    }
}

/**
 * One poller per pending approval: overlapping calls (timer tick + socket event) share
 * the request in flight, and a final result (`done` / `failed`) is returned to every
 * later call, so a claimed payload is never lost to a second, failing poll.
 */
export function createApprovalReceiver(api: ApprovalApi, http: Http, p: PendingApproval, userId: number): () => Promise<ReceiveResult> {
    let inFlight: Promise<ReceiveResult> | null = null;
    let final: ReceiveResult | null = null;
    return () => {
        if (final) return Promise.resolve(final);
        inFlight ??= receiveApproval(api, http, p, userId)
            .then((r) => { if (r.status !== 'pending') final = r; return r; })
            .finally(() => { inFlight = null; });
        return inFlight;
    };
}

function finish<T>(p: PendingApproval, result: T): T {
    p.keypair.fill(0);
    p.otp.fill(0);
    return result;
}
