// Test double for the server routes the v4 account code uses, with the semantics of the
// real server (plan 2 + plan 4 Task 4): single-use approval payloads, create-only recovery
// blob, device limit, 2FA on blob replace. Requests are recorded for assertions.
import { createPublicKey, verify } from 'node:crypto';
import type { Http } from '../lib/v4/http';
import { rkCreateMessage, rkReplaceMessage } from '../lib/v4/recoverySig';

/** Ed25519 check like server/src/common/identity-signature.ts (false on malformed input). */
/** Base64 of the identity signing key (bytes 0..32) of a bundle; null when too short. */
function bundleSignPub(bundle: string): string | null {
    const bytes = Buffer.from(bundle.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    return bytes.length >= 32 ? bytes.subarray(0, 32).toString('base64') : null;
}

function verifyIdentity(pubB64: unknown, msg: Uint8Array, sigB64: unknown): boolean {
    try {
        const pub = Buffer.from(String(pubB64), 'base64');
        const sig = Buffer.from(String(sigB64), 'base64');
        if (pub.length !== 32 || sig.length !== 64) return false;
        const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pub]), format: 'der', type: 'spki' });
        return verify(null, msg, key, sig);
    } catch {
        return false;
    }
}

export class HttpError extends Error {
    constructor(public readonly response: { status: number }) {
        super(`HTTP ${response.status}`);
    }
}

interface Approval { userId: number; newDevicePub: string; approverPub?: string; payload?: string }

/** A stored v4 message as the server keeps it. */
export interface StoredMessage {
    id: number; conversationId: number; senderId: number; senderDeviceId: number; clientMsgId: string; editSeq: number;
    content: string; envelopes: Array<{ deviceId: number; ciphertext: string }>; groupKeyMessage: string | null;
    /** userId → history envelope */
    history: Map<number, string>;
    /** Server clock stamps (ISO): plan 5c changes feed. */
    createdAt: string; editedAt: string | null; deletedAt: string | null;
    /** Not visible to others until `deliver` (scheduled message). */
    scheduledAt: string | null;
}

/** The fields of a v4 sendMessage / editMessage socket payload the fake needs. */
export interface SendPayload {
    conversationId: number; clientMsgId: string; senderDeviceId: number; content: string;
    envelopes?: Array<{ deviceId: number; ciphertext: string }>; groupKeyMessage?: string; historyEnvelope: string;
}

export interface FakeServer {
    /** Per-user view of the server (what a logged-in client of `userId` sees). */
    as(userId: number): Http;
    calls: Array<{ userId: number; method: string; url: string; body?: unknown }>;
    approvals: Map<string, Approval>;
    blobs: Map<number, string>;
    /** QA S1: account identity signing key (base64) per user, fixed with the first blob. */
    identities: Map<number, string>;
    devices: Map<number, { userId: number; bundle: string }>;
    twoFactor: Map<number, string>;
    /** conversationId → { type, member user ids } */
    conversations: Map<number, { type: 'DIRECT' | 'GROUP' | 'CHANNEL'; members: number[] }>;
    /** `${conv}:${senderDevice}:${recipientDevice}` → distribution row */
    groupKeys: Map<string, { senderUserId: number; ciphertext: string; updatedAt: string }>;
    messages: StoredMessage[];
    /** Socket sendMessage: stores the message; returns what onMessage would broadcast (sender's history envelope). */
    send(senderId: number, p: SendPayload): Record<string, unknown>;
    /** Socket editMessage (v4): replaces content, keys and every history envelope. */
    edit(senderId: number, p: { messageId: number; content: string; editSeq: number; envelopes?: SendPayload['envelopes']; groupKeyMessage?: string; historyEnvelope: string }): Record<string, unknown>;
    /** Marks a scheduled message delivered now (plan 5c: scheduled delivery while a reader is offline). */
    deliver(messageId: number): Record<string, unknown>;
    /** Soft-deletes a message. */
    remove(messageId: number): void;
    /** Plan 5c key requests, with the rules of server/src/key-requests. */
    keyRequests: KeyRequestRow[];
    /** Hook to tamper with responses (simulate a malicious server). */
    tamper?: (method: string, url: string, data: unknown) => unknown;
}

export interface KeyRequestRow {
    id: number; messageId: number; editSeq: number; requesterDeviceId: number; senderDeviceId: number;
    status: 'PENDING' | 'ANSWERED' | 'REFUSED'; attempts: number;
}

const err = (status: number) => new HttpError({ status });

// A monotonic fake server clock: every stamp is one second after the previous one.
const BASE = Date.UTC(2026, 10, 29);
let tick = 0;
const stamp = () => new Date(BASE + (++tick) * 1000).toISOString();

export function fakeServer(): FakeServer {
    let nextDevice = 1;
    const srv: FakeServer = {
        calls: [], approvals: new Map(), blobs: new Map(), identities: new Map(), devices: new Map(), twoFactor: new Map(), conversations: new Map(), groupKeys: new Map(), messages: [], keyRequests: [],
        send: (senderId, p) => sendMessage(senderId, p),
        deliver: (id) => {
            const m = srv.messages.find((x) => x.id === id)!;
            m.scheduledAt = stamp();
            return view(m, m.senderId);
        },
        remove: (id) => { srv.messages.find((x) => x.id === id)!.deletedAt = stamp(); },
        edit: (senderId, p) => editMessage(senderId, p),
        as(userId: number): Http {
            const handle = async (method: string, url: string, body?: unknown): Promise<{ data: never }> => {
                srv.calls.push({ userId, method, url, body });
                const data = route(userId, method, url, body as Record<string, unknown> | undefined);
                return { data: (srv.tamper ? srv.tamper(method, url, data) : data) as never };
            };
            return {
                get: (url) => handle('GET', url),
                post: (url, body) => handle('POST', url, body),
                put: (url, body) => handle('PUT', url, body),
                delete: (url) => handle('DELETE', url),
            };
        },
    };

    function view(m: StoredMessage, historyFor: number): Record<string, unknown> {
        return {
            id: m.id, conversationId: m.conversationId, senderId: m.senderId, senderDeviceId: m.senderDeviceId,
            clientMsgId: m.clientMsgId, editSeq: m.editSeq, content: m.content, envelopes: m.envelopes,
            groupKeyMessage: m.groupKeyMessage, historyEnvelope: m.history.get(historyFor) ?? null,
            createdAt: m.createdAt, editedAt: m.editedAt, scheduledAt: m.scheduledAt,
        };
    }

    /** What `userId` may see: not deleted, and scheduled ones only once delivered (or to the sender). */
    const visible = (m: StoredMessage, userId: number) =>
        !m.deletedAt && (m.scheduledAt !== 'pending' || m.senderId === userId);

    function sendMessage(senderId: number, p: SendPayload): Record<string, unknown> {
        const m: StoredMessage = {
            id: srv.messages.length + 1, conversationId: p.conversationId, senderId, senderDeviceId: p.senderDeviceId,
            clientMsgId: p.clientMsgId, editSeq: 0, content: p.content, envelopes: p.envelopes ?? [],
            groupKeyMessage: p.groupKeyMessage ?? null, history: new Map([[senderId, p.historyEnvelope]]),
            createdAt: stamp(), editedAt: null, deletedAt: null,
            scheduledAt: (p as { scheduledAt?: string }).scheduledAt ? 'pending' : null,
        };
        srv.messages.push(m);
        return view(m, senderId);
    }

    function editMessage(senderId: number, p: { messageId: number; content: string; editSeq: number; envelopes?: SendPayload['envelopes']; groupKeyMessage?: string; historyEnvelope: string }) {
        const m = srv.messages.find((x) => x.id === p.messageId)!;
        if (m.senderId !== senderId || p.editSeq !== m.editSeq + 1) throw err(409);
        Object.assign(m, { content: p.content, editSeq: p.editSeq, envelopes: p.envelopes ?? [], groupKeyMessage: p.groupKeyMessage ?? null, editedAt: stamp() });
        m.history = new Map([[senderId, p.historyEnvelope]]);
        return view(m, senderId);
    }

    function route(userId: number, method: string, url: string, body: Record<string, unknown> = {}): unknown {
        let m: RegExpMatchArray | null;
        if (method === 'POST' && url === '/device-approvals') {
            const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
            srv.approvals.set(id, { userId, newDevicePub: String(body.newDevicePub) });
            return { id, expiresAt: new Date(Date.now() + 300_000).toISOString() };
        }
        if ((m = url.match(/^\/device-approvals\/([0-9a-f]{32})$/)) && method === 'GET') {
            const a = srv.approvals.get(m[1]);
            if (!a || a.userId !== userId) throw err(404);
            return { status: a.payload ? 'approved' : 'pending', newDevicePub: a.newDevicePub };
        }
        if ((m = url.match(/^\/device-approvals\/([0-9a-f]{32})\/claim$/)) && method === 'POST') {
            const a = srv.approvals.get(m[1]);
            if (!a || a.userId !== userId) throw err(404);
            if (!a.payload) throw err(409);
            srv.approvals.delete(m[1]);
            return { approverPub: a.approverPub, payload: a.payload };
        }
        if ((m = url.match(/^\/device-approvals\/([0-9a-f]{32})\/approve$/)) && method === 'POST') {
            const a = srv.approvals.get(m[1]);
            if (!a || a.userId !== userId) throw err(404);
            if (a.payload) throw err(409);
            a.approverPub = String(body.approverPub);
            a.payload = String(body.payload);
            return { ok: true };
        }
        if (url === '/keys/recovery-blob' && method === 'GET') return { blob: srv.blobs.get(userId) ?? null };
        if (url === '/keys/recovery-blob' && method === 'PUT') {
            const blob = String(body.blob);
            if (!body.replace) {
                if (!verifyIdentity(body.identitySignPub, rkCreateMessage(userId, blob), body.sig)) throw err(403);
                const known = srv.identities.get(userId);
                if (srv.blobs.has(userId) || (known && known !== body.identitySignPub)) throw err(409);
                srv.identities.set(userId, String(body.identitySignPub));
            } else {
                const current = srv.blobs.get(userId);
                const id = srv.identities.get(userId);
                if (!current || !id) throw err(409);
                if (!verifyIdentity(id, rkReplaceMessage(userId, current, blob), body.sig)) throw err(403);
                if (srv.twoFactor.has(userId) && body.twoFactorCode !== srv.twoFactor.get(userId)) throw err(401);
            }
            srv.blobs.set(userId, blob);
            return { ok: true };
        }
        if (url === '/devices/me' && method === 'GET') {
            return [...srv.devices].filter(([, d]) => d.userId === userId).map(([id]) => ({ id, deviceName: null }));
        }
        if (url === '/devices' && method === 'POST') {
            const own = [...srv.devices.values()].filter((d) => d.userId === userId);
            const same = [...srv.devices].find(([, d]) => d.userId === userId && d.bundle === body.bundle);
            if (same) return { deviceId: same[0] };
            if (own.length >= 10) throw err(409);
            // QA S1, like the server: the bundle must carry the account identity key; a user
            // without one adopts the first device's key.
            const signPub = bundleSignPub(String(body.bundle));
            const known = srv.identities.get(userId);
            if (!signPub || (known && known !== signPub)) throw err(403);
            if (!known) srv.identities.set(userId, signPub);
            const id = nextDevice++;
            srv.devices.set(id, { userId, bundle: String(body.bundle) });
            return { deviceId: id };
        }
        if ((m = url.match(/^\/devices\/(\d+)(?:\?endOtherSessions=false)?$/)) && method === 'DELETE') {
            const d = srv.devices.get(Number(m[1]));
            if (!d || d.userId !== userId) throw err(404);
            srv.devices.delete(Number(m[1]));
            return undefined;
        }
        if (url === '/auth/logout' && method === 'POST') return { ok: true };
        if ((m = url.match(/^\/keys\/v3\/devices\/(\d+)$/)) && method === 'GET') {
            const owner = Number(m[1]);
            const rows = [...srv.devices].filter(([, d]) => d.userId === owner);
            // Users created by writing srv.devices directly (tests) get their first device's key.
            const identitySignPub = srv.identities.get(owner) ?? (rows[0] ? bundleSignPub(rows[0][1].bundle) : null);
            const devices = rows.filter(([, d]) => identitySignPub === null || bundleSignPub(d.bundle) === identitySignPub)
                .map(([id, d]) => ({ id, bundle: d.bundle }));
            return { identitySignPub, devices };
        }
        if ((m = url.match(/^\/keys\/v3\/device\/(\d+)$/)) && method === 'GET') {
            const d = srv.devices.get(Number(m[1]));
            if (!d) throw err(404);
            return { deviceId: Number(m[1]), userId: d.userId, bundle: d.bundle };
        }
        if ((m = url.match(/^\/conversations\/(\d+)\/group-keys(\?deviceId=(\d+))?$/))) {
            const conv = Number(m[1]);
            const c = srv.conversations.get(conv);
            if (!c || !c.members.includes(userId)) throw err(404);
            if (method === 'POST') {
                const b = body as unknown as { senderDeviceId: number; items: Array<{ recipientDeviceId: number; ciphertext: string }> };
                if (srv.devices.get(b.senderDeviceId)?.userId !== userId) throw err(403);
                for (const it of b.items) {
                    const owner = srv.devices.get(it.recipientDeviceId)?.userId;
                    if (owner === undefined || !c.members.includes(owner)) throw err(403);
                }
                for (const it of b.items) {
                    srv.groupKeys.set(`${conv}:${b.senderDeviceId}:${it.recipientDeviceId}`,
                        { senderUserId: userId, ciphertext: it.ciphertext, updatedAt: new Date(Date.now() + srv.calls.length).toISOString() });
                }
                return { stored: b.items.length };
            }
            const deviceId = Number(m[3]);
            if (srv.devices.get(deviceId)?.userId !== userId) throw err(404);
            return [...srv.groupKeys].filter(([k]) => k.startsWith(`${conv}:`) && k.endsWith(`:${deviceId}`))
                .map(([k, v]) => ({ senderDeviceId: Number(k.split(':')[1]), senderUserId: v.senderUserId, ciphertext: v.ciphertext, updatedAt: v.updatedAt }));
        }
        if ((m = url.match(/^\/conversations\/(\d+)\/messages(\?(.*))?$/)) && method === 'GET') {
            const conv = Number(m[1]);
            if (!srv.conversations.get(conv)?.members.includes(userId)) throw err(403);
            const q = new URLSearchParams(m[3] ?? '');
            const all = srv.messages.filter((x) => x.conversationId === conv && visible(x, userId));
            const take = Number(q.get('take') ?? 30);
            if (q.has('around')) {
                const around = Number(q.get('around'));
                return all.filter((x) => x.id <= around).slice(-take).map((x) => view(x, userId));
            }
            if (q.has('after')) {
                const after = Number(q.get('after'));
                return all.filter((x) => x.id > after).slice(0, take).map((x) => view(x, userId));
            }
            return { messages: all.map((x) => view(x, userId)) };
        }
        if ((m = url.match(/^\/conversations\/(\d+)\/messages\/changes\?(.*)$/)) && method === 'GET') {
            const conv = Number(m[1]);
            if (!srv.conversations.get(conv)?.members.includes(userId)) throw err(403);
            const q = new URLSearchParams(m[2]);
            const since = q.get('since') ?? '';
            const take = Number(q.get('take') ?? 30);
            const serverTime = stamp();
            const inConv = srv.messages.filter((x) => x.conversationId === conv);
            const changedAt = (x: StoredMessage) =>
                [x.editedAt, x.scheduledAt !== 'pending' ? x.scheduledAt : null].filter((t): t is string => !!t && t > since).sort()[0];
            const changed = inConv.filter((x) => visible(x, userId) && changedAt(x))
                .sort((a, b) => changedAt(a)!.localeCompare(changedAt(b)!) || a.id - b.id).slice(0, take);
            return {
                serverTime,
                messages: changed.map((x) => view(x, userId)),
                deletedIds: inConv.filter((x) => x.deletedAt && x.deletedAt > since).map((x) => x.id),
            };
        }
        if (url === '/key-requests' && method === 'POST') {
            const deviceId = Number(body.deviceId);
            const msg = srv.messages.find((x) => x.id === Number(body.messageId));
            if (srv.devices.get(deviceId)?.userId !== userId) throw err(403);
            if (!msg) throw err(404);
            if (!srv.conversations.get(msg.conversationId)?.members.includes(userId)) throw err(403);
            if (msg.senderId === userId) throw err(422);
            const existing = srv.keyRequests.find((r) => r.messageId === msg.id && r.requesterDeviceId === deviceId);
            if (existing && existing.status !== 'ANSWERED') return { id: existing.id, status: existing.status };
            if (existing && existing.attempts >= 3) throw err(422);
            const type = srv.conversations.get(msg.conversationId)!.type;
            if (type === 'DIRECT' && !existing && !msg.envelopes.some((e) => e.deviceId === deviceId)) throw err(422);
            if (existing) {
                Object.assign(existing, { status: 'PENDING', attempts: existing.attempts + 1, editSeq: msg.editSeq });
                return { id: existing.id, status: 'PENDING' };
            }
            const row: KeyRequestRow = {
                id: srv.keyRequests.length + 1, messageId: msg.id, editSeq: msg.editSeq, requesterDeviceId: deviceId,
                senderDeviceId: msg.senderDeviceId, status: 'PENDING', attempts: 1,
            };
            srv.keyRequests.push(row);
            return { id: row.id, status: row.status };
        }
        if ((m = url.match(/^\/key-requests\/(outgoing|incoming)\?deviceId=(\d+)$/)) && method === 'GET') {
            const deviceId = Number(m[2]);
            if (srv.devices.get(deviceId)?.userId !== userId) throw err(403);
            if (m[1] === 'outgoing') {
                return srv.keyRequests.filter((r) => r.requesterDeviceId === deviceId).map((r) => ({
                    id: r.id, messageId: r.messageId, editSeq: r.editSeq, status: r.status,
                    conversationId: srv.messages.find((x) => x.id === r.messageId)!.conversationId,
                }));
            }
            return srv.keyRequests.filter((r) => r.senderDeviceId === deviceId && r.status === 'PENDING').slice(0, 100).map((r) => {
                const { envelopes: _e, groupKeyMessage: _g, ...message } = view(srv.messages.find((x) => x.id === r.messageId)!, userId);
                void _e; void _g;
                return { id: r.id, requesterDeviceId: r.requesterDeviceId, requesterUserId: srv.devices.get(r.requesterDeviceId)!.userId, message };
            });
        }
        if ((m = url.match(/^\/key-requests\/(\d+)\/answer$/)) && method === 'POST') {
            const row = srv.keyRequests.find((r) => r.id === Number(m![1]));
            if (!row) throw err(404);
            if (srv.devices.get(Number(body.deviceId))?.userId !== userId || row.senderDeviceId !== Number(body.deviceId)) throw err(403);
            const msg = srv.messages.find((x) => x.id === row.messageId)!;
            if (row.status !== 'PENDING' || msg.editSeq !== row.editSeq) throw err(409);
            if (typeof body.ciphertext === 'string') {
                msg.envelopes = [...msg.envelopes.filter((e) => e.deviceId !== row.requesterDeviceId),
                    { deviceId: row.requesterDeviceId, ciphertext: body.ciphertext }];
                row.status = 'ANSWERED';
            } else {
                row.status = 'REFUSED';
            }
            return { status: row.status };
        }
        if ((m = url.match(/^\/conversations\/(\d+)\/history-envelopes$/)) && method === 'POST') {
            const conv = Number(m[1]);
            if (!srv.conversations.get(conv)?.members.includes(userId)) throw err(403);
            const items = (body as unknown as { items: Array<{ messageId: number; editSeq: number; ciphertext: string }> }).items;
            const msgs = items.map((i) => srv.messages.find((x) => x.id === i.messageId && x.conversationId === conv));
            if (msgs.some((x) => !x)) throw err(404);
            if (items.some((i, k) => msgs[k]!.editSeq !== i.editSeq)) throw err(409);
            let stored = 0;
            items.forEach((i, k) => {
                if (!msgs[k]!.history.has(userId)) { msgs[k]!.history.set(userId, i.ciphertext); stored++; }
            });
            return { stored };
        }
        if ((m = url.match(/^\/conversations\/(\d+)$/)) && method === 'GET') {
            const c = srv.conversations.get(Number(m[1]));
            if (!c || !c.members.includes(userId)) throw err(404);
            return { id: Number(m[1]), type: c.type, members: c.members.map((u) => ({ userId: u })) };
        }
        throw err(404);
    }

    return srv;
}
