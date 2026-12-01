# Architecture

This document explains the internal design of Vesper — how the pieces fit together and why they were built the way they were.

---

## Table of Contents

- [High-Level Overview](#high-level-overview)
- [Client Architecture](#client-architecture)
- [Server Architecture](#server-architecture)
- [Cryptography Layer](#cryptography-layer)
- [Real-Time Layer](#real-time-layer)
- [Storage Layout](#storage-layout)
- [Message Lifecycle](#message-lifecycle)
- [Key Lifecycle](#key-lifecycle)
- [Device Approval](#device-approval)
- [Design Decisions & Trade-offs](#design-decisions--trade-offs)

---

## High-Level Overview

```
┌─────────────────────────────────────────────────────────────┐
│                         Browser                             │
│                                                             │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐  │
│  │  Next.js UI  │    │ useAccount + │    │ WASM Worker  │  │
│  │  (React 19)  │◀──▶│  IndexedDB   │◀──▶│ (Rust crypto)│  │
│  └──────┬───────┘    └──────────────┘    └──────────────┘  │
│         │ HTTP / WebSocket                                   │
└─────────┼───────────────────────────────────────────────────┘
          │
┌─────────▼───────────────────────────────────────────────────┐
│                       NestJS Server                          │
│                                                             │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐  │
│  │ REST API     │    │ Socket.io    │    │ Prisma ORM   │  │
│  │ (HTTP)       │    │ Gateway      │    │              │  │
│  └──────┬───────┘    └──────┬───────┘    └──────┬───────┘  │
│         └──────────────────┴──────────────────┘           │
└─────────────────────────────┬───────────────────────────────┘
                               │
              ┌────────────────┼────────────────┐
              ▼                ▼                ▼
        PostgreSQL           Redis        Supabase Storage
        (persistent)     (pub/sub,        (encrypted files)
                          sessions)
```

---

## Client Architecture

### Layer separation

```
app/          ← Pages and route handlers (Next.js App Router)
components/   ← Presentational components (no business logic)
hooks/        ← All stateful logic (useAccount, useMessages, useWebRTC …)
lib/          ← Pure functions (lib/v4/*, cryptoDb.ts, mediaEncryption.ts …)
store/        ← Global state (Zustand — auth only)
workers/      ← crypto.worker.ts (WASM bridge, runs in separate thread)
```

### State management philosophy

- **Zustand** is used only for auth state (`useAuthStore`) — user object + access token + hydration flag.
- **React state / hooks** own all other UI and domain state. There is no global message store.
- **IndexedDB** (via `cryptoDb.ts`) is the persistent layer for ratchet sessions, plaintext cache, and media keys.
- **In-memory only** for the offline message queue (`useOfflineQueue`) — intentional security decision.

### The account hook (`useAccount`)

`useAccount` holds one shared account state for every component (module-level store read with `useSyncExternalStore`). All decisions live in the pure, unit-tested `lib/v4/accountSetup.ts`:

| State | Meaning | Screen |
|---|---|---|
| `ready` | This device has the account keys (identity + history-key ring) and its device keys, and the server still lists its device | chat |
| `needs-setup` | Brand-new account: no Recovery blob, no devices | show the new Recovery Key, require it retyped |
| `needs-keys` | The account exists, this device has no keys | QR + typed code for approval, or the Recovery Key |
| `error` | `inconsistent_account` (devices but no blob: never create a second identity), `device_limit`, `network` | message + retry |

The client registers a device (`POST /devices`) only right after it obtained the account keys, never at start-up, so a device forgotten from another device cannot silently come back. Logout ends the session only; "Log out and forget this device" also deletes the device row, the local keys and the caches.

Direct chats and groups use v4 messages through one `Messenger` per account and device (`hooks/useMessaging.ts`, `lib/v4/messenger.ts`); public channels send `p1:` text and `p2:` attachments. Files, voice, stickers, GIFs, self-destruct and forwarding work in every conversation type (plan 5b, [design](design/2026-11-29-m2-plan5b-media-design.md)).

### Concurrency safety

Each Double Ratchet session requires serialised access — calling `encrypt` and `decrypt` concurrently on the same session produces corrupt state. All DR and group operations are wrapped in `withLock`, which chains operations on a per-session `Promise` to enforce serial execution.

---

## Server Architecture

### Module structure

```
AppModule
├── AuthModule       JWT auth, sessions, 2FA, email verification
├── ChatModule       WebSocket gateway, rate limiters, device sync signaling
├── ConversationsModule  Messages, reactions, sender keys, pinning, cleanup
├── KeysModule       X3DH bundles, recovery blobs, upgrade notifications
├── DevicesModule    v3 device bundle registry
├── FriendsModule    Friend requests, search
├── UsersModule      Profiles, avatars, status emoji
├── UploadModule     Supabase storage, signed URL generation
├── FilesModule      Signed URL endpoint for clients
├── PushModule       Web Push (VAPID)
│                    endpoints: https on the default port of fcm.googleapis.com, updates.push.services.mozilla.com,
│                    web.push.apple.com or *.notify.windows.com only; p256dh 65-byte point, auth 16 bytes (QA S6)
├── OGModule         Open Graph metadata fetcher (SSRF-protected)
└── ReportsModule    Bug/feedback reports, admin dashboard
```

### Guard hierarchy

```
ThrottlerGuard      ← global rate limiter (configurable per route)
JwtAuthGuard        ← HTTP endpoints (stateless JWT)
LiveSessionGuard    ← after JwtAuthGuard on sensitive routes: the token's session must exist
WsJwtGuard          ← WebSocket events (re-verifies token per event)
Admin check         ← inline role check in controller (reports, etc.)
```

### Session management

Sessions are stored in PostgreSQL. Each row holds:
- SHA-256 hash of the refresh token (raw token is in an HttpOnly cookie)
- `prevRefreshToken` — hash of the previous token, for reuse detection
- `userAgent`, `ipAddress` — for the session list UI
- `expiresAt` — hard TTL (7 days)

On refresh: the old session row is updated atomically (`prevRefreshToken ← current hash`, `refreshToken ← new hash`). If the old hash is found in `prevRefreshToken`, it means a previously-rotated token was replayed — the server logs a warning but does not terminate all sessions (multi-tab race condition mitigation).

**Access tokens and revocation (QA S3).** The access JWT carries `sid` (the session id) and
lives 5 minutes; login, 2FA login and refresh sign it with the session's id (the session row
is created first). Sessions end only through `SessionRevocationService.revoke({ userId, ids? |
exceptId? })`: one transaction deletes the sessions and their `PushSubscription` rows
(`sessionId` FK; the "all"/"all but one" scopes also delete rows without a session), then,
after commit, listeners run — the chat gateway calls `disconnectSockets(true)` on each
`session_<sid>` room, which reaches every instance through the Redis adapter (without it, only
this instance; other instances' sockets close at the expiry sweep). Every exit uses it: logout, logout-all, `DELETE /auth/sessions/:id`, password change (`exceptId` = the caller), password reset,
account deletion, eviction at the 5-session limit, and an expired refresh token.
`DELETE /devices/:id` also revokes every session except the caller's (`exceptId = sid`), unless
the caller passes `?endOtherSessions=false` (used only by "log out and forget this device").

Sockets: the handshake needs a token with `sid`; the socket joins `session_<sid>` *before* the
session lookup (a revocation committing after the lookup still reaches it), then `user_<id>`
and its conversation rooms. `updateToken` accepts only a token with the same `sub` and `sid`
whose session still exists. A sweep every `SOCKET_EXP_SWEEP_MS` (default 30 s, `0` = off)
closes sockets whose stored `exp` has passed; the client refreshes one minute before `exp` and
reconnects after a server-side disconnect.

`LiveSessionGuard` (one indexed lookup) guards: conversations `GET :id/messages`,
`GET :id/messages/changes`, `GET :id/messages/search`, `GET :id/media`, `GET :id/group-keys`,
`POST :id/history-envelopes`; every route of `keys`, `devices`, `device-approvals`,
`key-requests` and `files/signed`; auth `GET sessions`, `DELETE sessions/:id`,
`POST logout-all`, `PATCH password`, `DELETE account`, `2fa/*`. Other routes trust the JWT
until it expires (at most 5 minutes after the session ends). `GET /auth/sessions` marks the
caller's session with `isCurrent` (by `sid`).

---

## Cryptography Layer

### WASM Worker isolation

All Signal protocol operations run in `crypto.worker.ts`, a dedicated Web Worker. The main thread communicates via a typed RPC protocol (`cryptoWorkerClient.ts`). This means:

- Protocol crypto (X3DH, Double Ratchet, Sender Keys, v4 content, Recovery blob, device approval) runs off the main thread
- WASM memory is isolated from the DOM

It is not a secrecy boundary against XSS: raw account-key bytes pass through the main thread when they are wrapped at rest (WebCrypto), handed to an approving device's seal call, or sealed into a new Recovery blob.

### Local storage

| IndexedDB | Store / key | Value |
|---|---|---|
| `vesper-v4` / `keys` | `kek:{userId}` | non-extractable AES-GCM `CryptoKey` (device KEK) |
| | `ring:{userId}` | account keys under the KEK (see "Key ring at rest") |
| | `dev:{userId}` | device keys under the KEK (see "Device keys at rest") |
| `vesper-cache-v4` | `ratchet` | Double Ratchet session per peer device (see "Local records"); plan 5c review: `pin:{me}:{peer}` → `{v:1, dh(32), sign?(32)}` trust-on-first-use pin of the peer device's X25519 identity key and account signing key (from its bundle, or only `dh` from an X3DH init); `lim:{broken|restart}:{me}:{peer}` → time of the last session reset / repair restart (one per 10 minutes, survives reloads and tabs) |
| | `group` | group sender chain and receivers (see "Local records") |
| | `msg_plaintext` | decrypted payload per message, bound to the message by a tag |
| | `media_keys` | AES-GCM key(32) ‖ iv(12) per file message |
| | `inbox` | plan 5c, per device: `c:{deviceId}:{conversationId}` → `{afterId, changesSince}` (background-decryption cursor; `changesSince` is a server time); `r:{deviceId}:{messageId}` → own key request `{status, conversationId, editSeq, at}`; `sl:{deviceId}:{clientMsgId}:{editSeq}` → send log `{conversationId, devices[], at}` (which devices the message key was wrapped for; pruned after 30 days) |

Nothing key-related is kept in `localStorage`. On start-up the client deletes what the removed v1/v2/v3 clients left behind (IndexedDB `messenger-e2e-v2`, `messenger-keys`, and their `localStorage` vault secrets and device keys). The caches in `vesper-cache-v4` are not wrapped yet (M3).

### Wire formats

| Prefix | Where | Description |
|---|---|---|
| `v4:` | direct chats, groups | AES-256-GCM content under a per-message key `mk`, bound to the message (below) |
| `p1:` | public channels | plain text, **not end-to-end encrypted**; the UI shows a badge |
| `p2:` | public channels | payload v1 JSON in clear (files, voice, stickers, GIFs, forwarded posts); validated like a decrypted payload |
| `rk1:` | `User.recoveryBlob` | account keys sealed under the Recovery Key |

The v1 (`ECDH`), v2 (`v2:`, `v2g:`) and v3 (`v3:`) formats, the PIN vault and the VSP-1 history transfer were removed with the M2 database reset; the server accepts only the shapes above.

### M2 formats

Design: [`docs/design/2026-11-28-m2-history-model-design.md`](design/2026-11-28-m2-history-model-design.md). These layouts are fixed; changing any constant breaks stored data and needs a new version prefix.

**Message binding** (44 bytes, `message_v4.rs`):
`conversation_id(8 BE) || sender_user_id(8 BE) || sender_device_id(8 BE) || client_msg_id(16) || edit_seq(4 BE)`.
`client_msg_id` is 128 random bits chosen by the sender before the server assigns an id.

**v4 content** (`"v4:" || base64(...)`, prefix and base64 added by the client):
`nonce(12) || AES-256-GCM(mk, plaintext, aad = "vesper-v4" || binding)`, with `mk` a random 32-byte key per message version.

**Content hash** (`message_v4::content_hash`, WASM `v4ContentHash`): `SHA-256("vesper-v4-content" || stored content bytes)`, where the stored bytes are `nonce || ct || tag` (the base64 after `v4:`). It is bound into every path that yields `mk` (group signature, DM envelope AAD, history-envelope AAD), because every recipient learns `mk`: without it a recipient together with the server could pair `mk` with other content under the sender's name.

**v4 group key delivery** (`group::encrypt_bound`): the sender-key message carries `mk`; with `ctx = "vesper-v4g" || binding || content_hash(32)`, the AEAD AAD is `key_id(4) || iteration(4) || ctx` and the Ed25519 signature covers `key_id || iteration || ctx || ciphertext`. Wire bytes: `key_id(4) || iteration(4) || sig(64) || ciphertext`.

**Account keys** (`account_keys.rs`):
`0x01 || identity_secret(64) || ring_count(2 BE) || [hk_version(4 BE) || hk(32)] × n`; `1 ≤ n ≤ 64`, versions ≥ 1 and unique; `identity_secret = ed25519_seed(32) || x25519_secret(32)`. Handed to a new device with the device-approval payload below.

**Recovery Key** (`recovery_key.rs`): 128 random bits shown as 28 Crockford base32 characters in 7 groups of 4 (26 data characters carrying the key plus 2 zero padding bits, then a CRC-10 of those 130 bits: polynomial `0x233`, init 0, no final xor, MSB first). The CRC catches every single-character typo and every swap of two neighbouring characters. Input ignores case, spaces and dashes, and reads `O` as `0`, `I`/`L` as `1`.

**Recovery blob** (`"rk1:" || base64(...)`):
`nonce(12) || AES-256-GCM(K_rk, account keys, aad = "vesper-rk1" || user_id(8 BE))`,
`K_rk = HKDF-SHA256(salt = "vesper-rk1-salt", ikm = key, info = "vesper-rk1-wrap")`. No Argon2id: the key has 128 bits of entropy.

**Device key signature** (`vesper-device1`, QA S1 final review): a device bundle is `ik_sign_pub(32) || ik_dh_pub(32) || spk_pub(32) || sig(64) || 0x00`, where `sig` is Ed25519 by the account identity key over `"vesper-device1" || ik_dh_pub || spk_pub` (Rust `x3dh::device_signing_message`, server `verifyKeyBundle`, client `deviceSigningMessage`). Earlier bundles signed `spk_pub` alone and are no longer accepted; binding the DH key stops a bundle that splices an attacker's DH key onto a real device's SPK and signature. A new incoming session is adopted only if the sending device's bundle verifies this way and its DH key equals the init's identity key.

**Account identity signatures** (QA S1, `server/src/common/identity-signature.ts`, `client/src/lib/v4/recoverySig.ts`): the account identity signing key (Ed25519, bytes 0..32 of every device bundle) signs Recovery blob writes:
`"vesper-rk1-create" || user_id(8 BE) || len(4 BE) || blob` and
`"vesper-rk1-replace" || user_id(8 BE) || len(4 BE) || old_blob || len(4 BE) || new_blob` (`blob` = UTF-8 of the full `rk1:…` string; key and signature travel as standard base64). Chaining the replacement on the current blob makes an earlier signed request useless once the blob changed.

**Device approval** (`device_approval.rs`, M2 plan 4):
`K = HKDF-SHA256(salt = OTP(16), ikm = X25519(own_secret, peer_pub), info = "vesper-approve1-key")` (an all-zero shared secret from a low-order key is rejected);
`payload = nonce(12) || AES-256-GCM(K, account_keys, aad = "vesper-approve1" || approval_id(16) || user_id(8 BE) || new_device_pub(32) || approver_pub(32))`; the opened bytes must parse as account keys. The QR text is `vesper-approve1:<approval id, 32 lowercase hex>:<OTP>`, and the OTP is shown under the QR in the Recovery Key encoding (Crockford base32 + CRC-10) so it can be typed. The OTP never goes to the server.

**Client-side v4 formats** (`client/src/lib/v4/`; account keys, device keys and approval are in use, message crypto is wired in plan 5):

- All v4 wire fields use **standard** base64 with padding (the server rejects base64url). `clientMsgId` is 16 random bytes as 32 lowercase hex.
- **History-key envelope** (`historyEnvelope.ts`, WebCrypto, non-extractable key): `hk_version(4 BE) ‖ nonce(12) ‖ AES-256-GCM(HK_v, mk, aad = "vesper-hk1" ‖ hk_version(4 BE) ‖ userId(8 BE) ‖ clientMsgId(16) ‖ editSeq(4 BE) ‖ content_hash(32))`, 64 bytes.
- **DM device envelope**: the per-device Double Ratchet encrypts `mk` with `aad = "vesper-v4dm" ‖ binding(44) ‖ content_hash(32)`, so the server cannot move an envelope to another message or pair it with other content. The ratchet state is saved only after the content and payload verify (two-phase `drDecrypt`).
- **Key-repair envelope** (plan 5c): no new format. The sending device re-wraps `mk` as a **DM device envelope** (same AAD `"vesper-v4dm" ‖ binding(44) ‖ content_hash(32)`) on a freshly started X3DH session and stores it as the requester's `MessageKeyEnvelope`, for DMs and, since plan 5c, for group messages too (the binding carries the conversation, so it cannot be replayed into another chat). The requester accepts that session's init even where the lower-device-id rule would keep its own pending session, but only for an init the lower-id rule alone had rejected (`rejectedInitEks`), never one a session was built from. A DR session is forgotten (next send starts a fresh X3DH) only when no key source opened a message although this device had an envelope for it, at most once per peer device per 10 minutes, and only when the session failed or is missing (never for a spent init, a lower-id rejection, an identity mismatch, or a message with an open key request). New sessions (first contact, a reset, a repair restart) are made only to a bundle whose identity matches the peer's pin, and an init whose identity key differs from the pin is refused, so a server cannot use a repair to make a device wrap message keys to a key it chose. The sending device answers only for messages it sent within the last 7 days.
- **Group key message**: `GroupSenderSession.encryptBound(mk, binding, content_hash)` bytes. **Group distribution**: a DR envelope over the 72-byte distribution message with `aad = "vesper-v4gk" ‖ conversationId(8 BE) ‖ senderDeviceId(8 BE) ‖ recipientDeviceId(8 BE)`.
- **Payload v1** (`payload.ts`): UTF-8 JSON, at most 64 KiB, one of `{"v":1,"t":"text","body"}`, `{"v":1,"t":"file","path","name","mime","size","key","meta"?}`, `{"v":1,"t":"sticker","id"}` (database sticker id, `^[a-z0-9]{20,32}$`; amended in plan 5b, payload v1 was not yet deployed), `{"v":1,"t":"gif","id"}`, `{"v":1,"t":"call","kind","outcome","dur"?}` (a call record, see Calls below); every kind except `call` may carry `ttl` ∈ {30, 300, 3600, 86400, 604800} seconds and `fwd: {"name"}` (1–64 characters, same character rules as file names; "Forwarded from", filled by the forwarder's client and not verified). A file payload is valid only together with a message `fileUrl` whose storage path equals `path`, and only a file payload may have a `fileUrl`; a reader treats any mismatch as unreadable. `body` ≤ 4096; `path` is the Storage object path `^[0-9]{1,12}/[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9]{1,10})?$` (signed URLs come from `GET /files/signed`); `name` ≤ 255 without control or bidi-override characters; `mime` matches `^[a-z]+/[a-z0-9.+-]{1,100}$` and is not an active type (HTML, SVG, XHTML, JavaScript); `size` ≤ 10 MiB; `key` = base64 of key(32) ‖ iv(12); `meta` only `width`, `height`, `duration` (≤ 3600 s), `waveform` (≤ 128 values 0–255); GIF `id` `^[A-Za-z0-9]{1,32}$`, loaded only from `https://media.giphy.com/media/<id>/giphy.gif`. Unknown fields are dropped; anything else is rejected.
- **Call record** (`t: "call"`, added 2026-12-01): `kind` ∈ {`audio`, `video`}, `outcome` ∈ {`answered`, `missed`, `declined`, `busy`}, `dur` (whole seconds, 0–86400) only when `answered`. Written by the caller's client when an outgoing call ends (`lib/calls/callRecord.ts`, `hooks/useCallRecordSender.ts`) and sealed like any message, so the server learns nothing beyond what call signaling already shows it. The record is a claim of the caller and is not verified; it is never forwarded and has no `ttl`/`fwd` (dropped when parsing). If the caller's tab closes mid-call, no record is written.
- **Key ring at rest** (`keyRingStore.ts`): a per-user AES-GCM device KEK generated non-extractable and stored as a `CryptoKey` in IndexedDB (`vesper-v4`) encrypts the account-key bytes with `aad = "vesper-ring1" ‖ userId(8 BE)`. This protects only against an **offline copy** of IndexedDB or the disk. The KEK can decrypt, and it lives in the same origin, so script running in the page (XSS) can read the whole ring, identity secret included, without exporting any key. The account keys are decrypted into memory each time the ring is loaded (app start); history keys are then held as non-extractable `CryptoKey`s for envelope operations, and raw bytes are also exported for device approval and a new Recovery blob. This is the cost accepted in design §2.
- **Device keys at rest** (`keyRingStore.ts`, `dev:{userId}`): same record shape and KEK as the ring, `aad = "vesper-dev1" ‖ userId(8 BE)`, plaintext `deviceId(8 BE) ‖ dh_secret(32) ‖ spk_secret(32) ‖ spk_sig(64)`; public keys are recomputed on load. The device bundle sent to the server is `identity_sign_pub(32) ‖ dh_pub(32) ‖ spk_pub(32) ‖ spk_sig(64) ‖ 0x00`, with `spk_sig` an Ed25519 signature of `spk_pub` by the identity key.

---

## Real-Time Layer

### Socket.io room topology

```
user_{userId}       ← all sockets for a user (push notifications, key rotation)
session_{sessionId} ← all sockets of one login session (only used to disconnect them on revocation)
conv_{convId}       ← all members of a conversation (messages, typing, reactions)
```

### Calls

The server creates each call id (`callUser`) and keeps the call in memory (`activeCalls`, single instance; shared state is M5). A call is held by two **sockets**, not two users: the caller's socket, and the callee socket that accepts first. Until then every socket of the callee rings (`incomingCall` to `user_{calleeId}`).

- `callAccept` (callee, only while nobody has answered): binds that socket, sends `callAccepted` to the caller's socket and `callAnsweredElsewhere {callId}` to the callee's other sockets, which stop ringing.
- `callReject` / `callBusy` (callee, only before an answer): end the call; the caller's socket gets `callRejected` / `callBusy`, the callee's other sockets `callEnded`.
- `sdpOffer`, `sdpAnswer`, `iceCandidate`, `callScreenShare`, `callEnd`: relayed only between the two bound sockets; before the answer, from the caller to all callee sockets. Anything from another socket, including another device of a participant, is ignored.
- Disconnect ends a call only when one of its two sockets goes away.

The client ignores call events whose `callId` is not its current call, and a device that is only ringing never answers an SDP offer.

### Rate limiting

Per-event in-memory rate limiters (`WsRateLimiter`) with sliding window:

| Event | Limit |
|---|---|
| `sendMessage` | 60 / min |
| `typing` | 20 / min |
| `toggleReaction` | 30 / min |
| `deleteMessage` / `editMessage` | 30 / min |
| `sendFriendRequest` | 10 / min |
| `callUser` | 10 / min |

HTTP routes are limited with `@nestjs/throttler`; the M2 ones: `POST /device-approvals` 5 / 10 min, `GET /device-approvals(/:id)` 60 / min, approve 10 / 10 min, claim 30 / min, `GET /keys/recovery-blob` 20 / h, `PUT` 10 / h, `DELETE /devices/:id` 20 / min, `POST /upload` 20 / min, `POST /upload/report-image` 10 / h, `GET /stickers/:id` 120 / min.

### Scheduled messages

When a message with `scheduledAt` in the future is saved, the server calls `setTimeout` for the delivery delay and stores the message with `scheduledAt` set. On server restart, `onModuleInit` re-loads all pending scheduled messages and re-schedules them.

---

## Storage Layout

### PostgreSQL (via Prisma)

Key tables and their purpose:

| Table | Purpose |
|---|---|
| `User` | Account, credentials, 2FA, recovery blobs |
| `Session` | Refresh tokens (hashed), device metadata |
| `Device` | Per-device X3DH bundles (signed by the account identity key) |
| `Conversation` | Chats (DIRECT / GROUP / CHANNEL) |
| `ConversationMember` | Membership, roles, read receipts, pin/archive per user |
| `Message` | Content (ciphertext), file metadata, envelopes reference |
| `MessageKeyEnvelope` | Per-device DR-encrypted message key |
| `PinnedMessage` | Multi-pin per conversation |
| `Report` | Bug reports / feedback |
| `HistoryEnvelope` | M2: one message key per message per user, wrapped under that user's history key (`vesper-hk1`) |
| `GroupKeyDistribution` | M2: per-device sender-key distribution, one row per (group, sender device, recipient device) |
| `DeviceApproval` | M2: 5-minute, single-use relay of a new device's public key and the sealed account keys |

`Message` also carries the M2 columns `clientMsgId` (unique, 32 hex), `editSeq` and `groupKeyMessage`; `User.recoveryBlob` holds the `rk1:` Recovery blob and `User.identitySignPub` (QA S1) the account identity signing key fixed with it.

### M2 server API

One fresh Prisma baseline (`20261129000000_baseline`) replaced all earlier migrations after the database reset. Every send and edit is v4.

- `sendMessage` requires `clientMsgId`; the shape must fit the conversation type (DIRECT: `v4:` content + device envelopes + sender history envelope; GROUP: `v4:` content + `groupKeyMessage` + history envelope; CHANNEL: `p1:` or `p2:` public content only). An optional `ttl` from the fixed set sets `expiresAt`; a `fileUrl` must be the caller's own upload or the file of a live, non-expiring message the caller can read. `senderDeviceId` must be the caller's device and every envelope must target a member's device. A repeated `clientMsgId` is rejected. `onMessage` carries the sender's history envelope (ciphertext under the sender's key).
- Reading messages returns each caller's **own** history envelope only. In groups a member sees messages, search results and media only from `joinedAt`.
- `POST /conversations/:id/history-envelopes`: a recipient stores its envelopes after first decryption (`{ messageId, editSeq, ciphertext }`, ≤ 100, all-or-nothing, first write wins). `editSeq` must be the message's current version (else `409`), so a write that raced an edit cannot store the old key.
- `replyToId` must name a message the caller can read in the same conversation. There is no server-side forward: forwarding is a new v4 send from the client (plan 5).
- `editMessage` requires `editSeq`, exactly the next one; envelopes and every history envelope are replaced. Plan 5c: an optional `senderDeviceId` (the caller's device) is stored as the message's sender device, because the client binds the editing device into the AAD; `messageEdited` echoes it. Editing and deleting need current membership: a removed member can no longer change or delete their earlier messages (QA S5).
- Plan 5c, message pages: `GET /conversations/:id/messages?after=|around=` take an optional `take` (1–100, default 30). `GET /conversations/:id/messages/changes?since=<ISO server time>&take=` returns `{serverTime, messages, deletedIds}`: messages edited or delivered as scheduled after `since` (oldest change first) and ids deleted after it, within the caller's read window; `serverTime` is read before the queries and is what the client sends next.
- Open chat after a reconnect (Codex QA #1): an open chat loads its messages once, so on every socket `connect` the open chat waits for the inbox, then pages `?after=<newest shown id>` (skipped while the list is scrolled back to an older window) and `messages/changes?since=` from its own server-time cursor (first set from the newest loaded message's `createdAt`), and merges new messages, edits, scheduled deliveries and deletions into the list (`client/src/lib/chatResync.ts`). Reactions and pins changed while offline are not resynced; they show on the next open.
- Input hygiene (QA S9–S12): path ids go through `ParseIdPipe` (1 … 2³¹−1, else 400); message-list positions `after`/`around`/`cursor` must be digits and are clamped to int32 (`0` = from the start, larger = newest); list paging, `pin-chat`/`archive` booleans and member roles (`ADMIN`/`MEMBER` only) are validated; a new group's `memberIds` (≤ 100) must all exist. `PATCH /users/status {emoji}` takes `null` or exactly one emoji (one grapheme, ≤ 32 UTF-16 units, no control or bidi characters). A foreign CORS origin gets no CORS headers (not an error). Socket failures carry a short code (`bad_request`, `forbidden`, `not_found`, `conflict`, `failed`), never internal messages, and the `exception` event no longer echoes the payload.
- Plan 5c, key requests (`KeyRequest`, 7-day expiry, ≤ 3 attempts, ≤ 200 pending per requester device): `POST /key-requests {messageId, deviceId}` (own device; readable message from another user; a DM needs an envelope for that device, a group message a device older than the message; `201` new, `200` existing; an `ANSWERED` row is re-opened with `attempts + 1`); `GET /key-requests/outgoing?deviceId=` and `GET /key-requests/incoming?deviceId=` (own device; incoming = pending requests for messages that device sent, with the caller's own history envelope); `POST /key-requests/:id/answer {deviceId, ciphertext | refuse: true}` (only the row's sending device; `409` when no longer pending, expired, or the message changed; the answer upserts the requester's `MessageKeyEnvelope`). Edits and deletes remove a message's requests; forgetting either device does too. Socket: `keyRequested {requestId}` to the sender's user room, `keyAnswered {messageId, conversationId, deviceId, status}` to the requester's. Whether to answer is the sending device's decision: it answers only for devices its local send log lists (ghost-device rule, M2 design §10).
- `POST|GET /conversations/:id/group-keys`: per-device distributions; removing a member deletes theirs.
- `GET|PUT /keys/recovery-blob`: the caller's own blob only. `PUT` without `replace` only creates (`409` if a blob exists), so two browsers cannot both set up a new account; it carries `identitySignPub` and `sig` (rk1 create signature, `403` if it does not verify) and fixes the account identity. `replace: true` needs `sig` over the current and the new blob by that identity (`403`; `409` before the account is set up or when the blob changed meanwhile) and a fresh TOTP code when 2FA is on (`401`).
- QA S1, device directory: `POST /devices` refuses a bundle whose identity key (bytes 0..32) is not the account's (`403 Device key does not match the account`; an account without one adopts the first device's key). `GET /keys/v3/devices/:userId` → `{ identitySignPub, devices: [{ id, bundle }] }` without mismatching devices; `GET /keys/v3/device/:id` → `{ deviceId, userId, bundle }`.
- `POST /device-approvals`, `GET /device-approvals` (the caller's pending, unexpired requests), `GET /device-approvals/:id` (status and the new device's public key only; approving devices call it too, so it never consumes anything), `POST /device-approvals/:id/claim` (new device: the payload, exactly once), `POST /device-approvals/:id/approve`; socket events `deviceApprovalRequested`, `deviceApprovalCompleted` and `deviceRemoved` go to the user's own sockets.
- Devices: at most 10, no silent eviction (`409`); logout and logout-all end sessions only and keep devices; `DELETE /devices/:id` forgets a device (its login session stays until ended under Sessions).
- Socket failures (`messageFailed`, `editFailed`) carry a code (`bad_request`, `forbidden`, `not_found`, `conflict`, `failed`), never an internal error message.

### Supabase Storage

Message attachments are AES-256-GCM blobs encrypted on the sender's device with a fresh key (`lib/attachments.ts`), in every conversation type (in channels the key is in the public `p2:` payload, so storage never holds typed content). `POST /upload` accepts only `application/octet-stream`, at most 10 MiB + 16 bytes, stored as `{userId}/{uuid}` without extension; the real name, MIME type and size exist only in the payload. Report screenshots use `POST /upload/report-image` (JPEG/PNG/WebP, 5 MiB, `reports/{userId}/{uuid}.{ext}`), readable by admins. Access is always via **signed URLs** (1-hour TTL, server-side cached with 5-minute buffer), issued for the caller's own uploads or files of live, unexpired messages in the caller's conversations. Stored and returned URLs are `/storage/{bucket}/{path}` proxy paths.

Avatars (QA S7): profile avatars are uploaded through `POST /users/avatar` (`avatars/{userId}/{uuid}.jpg|png|webp`) and signed for any signed-in user. A group has no avatar field a client can set (`PUT /conversations/:id` takes only `name` and `description`), and a conversation's `avatarUrl` never grants access to a storage path. The client loads images only from our storage paths through `GET /files/signed`; any other URL in an avatar is not rendered.

### Self-destruct

`sendMessage.ttl` (same value as the payload `ttl`) sets `Message.expiresAt = (scheduledAt ?? createdAt) + ttl`. Expired rows are excluded from every read path. `MessageExpiryService.sweep` runs every 10 s (`EXPIRY_SWEEP_MS`, `0` = off) as one `UPDATE … WHERE "expiresAt" <= now() AND "deletedAt" IS NULL RETURNING`, so each row is claimed once even with several instances; it empties `content` and `groupKeyMessage`, deletes the device envelopes, history envelopes and pins, deletes the file when no other live message references it, and emits `messageDeleted`. Readers do not wait for it: each client hides the message at `min(delivered + payload.ttl, expiresAt)` and drops its cached plaintext; a later `expiresAt` never extends the payload deadline. Edits keep `expiresAt`. Self-destructing messages cannot be forwarded, and their files cannot be attached to another message by anyone but the uploader.

---

## Message Lifecycle

```
send (DM)    payload → [worker] mk → "v4:" content (bound to conversation, sender, device, clientMsgId, editSeq)
             → DR envelope of mk for every device of the peer (none for saved messages; own devices use history)
             → own history envelope → socket sendMessage { clientMsgId, senderDeviceId, content, envelopes, historyEnvelope }
send (group) same content → this device's sender chain (locked; rotated first if a device that had it left;
             handed to member devices that lack it) → groupKeyMessage
server       authz (member, own device, member devices, shape) → store → onMessage to conv_{id}
read         payload cache → this device's DR envelope / group key message → own history envelope (fallback)
             → on a first read through a device/group key: queue the reader's history envelope (POST batches ≤ 100, ≤ 1 per 2 s)
```

- `onMessage` carries the **sender's** history envelope; a reader uses it only for its own messages.
- A group receiver is bound to the sender user id the server reported with its distribution; a message whose `senderId` differs reads `no_key`.
- The open chat decrypts its messages in order; the sidebar decrypts socket messages only for chats that are not open (the same message decrypted twice would race the ratchet step) and otherwise shows cached previews.

**DR envelope** (`lib/v4/sessions.ts`): `b64(flags(1) ‖ [init(65)] ‖ DR wire)`, `flags & 0x01` ⇒ `init = ik_dh_pub(32) ‖ ek_pub(32) ‖ opk_used(1)`. The initiator repeats `init` on every message until it has decrypted one message from the peer on that session, so a lost first message does not break the session. If both devices initiate at once, the lower device id keeps its own session and the other adopts it; the losing first message reads `no_key` until repair (plan 5c). A session record remembers the `ek_pub` of every peer `init` it was built from or rejected (last 16): an envelope carrying a known `init` is an old message read again (its key is spent), so it never rebuilds the session; only an unknown `init` (a real restart by the peer) does. Decryption is two-phase: the advanced state is saved only after content and payload verify, and only if the stored session is still the one that was read. Every ratchet and group-chain operation holds a per-key lock that is also exclusive across the tabs of the browser (Web Locks), since tabs share IndexedDB and two tabs must never encrypt at the same step.

**Local records** (`vesper-cache-v4`): `ratchet` / `s:{myDevice}:{peerDevice}` → `{ v: 1, session, pendingInit, seenInitEks }`; `group` / `gs:{conversation}` → `{ v: 1, sender, distributedTo }`, `gr:{conversation}:{senderDevice}` → `{ v: 1, receiver, senderUserId, dist }`; `msg_plaintext` / `{messageId}:{tag}` → `{ json }` and `latest:{messageId}` → `{ preview, json }`, the decrypted payload as JSON, re-validated on load. `tag = SHA-256(JSON["vesper-cache-msg1", conversationId, senderId, senderDeviceId, clientMsgId, editSeq, content])` and `preview = SHA-256(JSON["vesper-cache-preview1", conversationId, senderId, content])` (`lib/v4/cacheTag.ts`): message ids are chosen by the server, so an id alone never selects cached plaintext; a message moved to another chat or sender, or with other content, is a cache miss. These are local cache keys, not a wire format.

**Group chain rotation** loses messages a member has not read yet: the server keeps one distribution row per (conversation, sender device, recipient device) and overwrites it on rotation, and the client keeps one receiver per sender device. A member offline across a rotation (or one whose receiver is replaced before reading older messages) reads the older chain's unread messages as `no_key`. Keeping per-chain rows and receivers needs a schema change (plan 5c).

---

## Key Lifecycle

```
First device of a new account (needs-setup):
  → identity = Ed25519 seed + X25519 secret, HK_1 = 32 random bytes → account keys
  → show the Recovery Key, require it retyped
  → PUT /keys/recovery-blob { blob: "rk1:…", identitySignPub, sig }   (create-only; 409 → another device won, start over)
  → generate device keys, POST /devices { bundle } (409 at 10 devices)
  → wrap account keys and device keys under the KEK in IndexedDB → ready

Another device (needs-keys), approval:
  → new device: ephemeral X25519 pair + OTP, POST /device-approvals { newDevicePub } → QR / code
  → own devices get deviceApprovalRequested; the user scans or types the code
  → approver: GET /device-approvals/:id (newDevicePub), approval_seal(account keys), POST …/approve
  → new device: GET /device-approvals/:id until approved, POST …/claim (payload once), approval_open → register device → ready

Another device, Recovery Key:
  → GET /keys/recovery-blob → open with the Recovery Key (wrong key or other user → AEAD fails)
  → register device → ready

Start-up of a ready device:
  → load ring + device keys; GET /devices/me must list this device,
    else the device was forgotten: wipe local keys → needs-keys (never re-register silently)

New Recovery Key (Settings): new key, retyped, GET the current blob, PUT { blob, replace: true, sig, twoFactorCode? }; the old key stops working.

Peer identities (QA S1, client `directory.ts`): the account identity key of every other user is pinned per user on
first contact (`uid:<myDevice>:<userId>`); own devices are checked against the local account key. Only devices
carrying that key get envelopes or sender keys, and an incoming session is adopted only from such a device of the
message's sender. A different key from the server blocks DMs with that user and leaves them out of group sender
keys (named in a banner); there is no identity reset, so a change is never accepted silently.
Forget this device: DELETE /devices/:id, wipe keys and caches, log out.
```

---

## Device Approval

Adding a device hands over a few hundred bytes of account keys, not the history: history comes from the server through history envelopes (plan 5). The server relays both public keys and the sealed payload but never sees the OTP, so it can neither derive the key nor substitute a public key without the AEAD failing. Approval rows expire after 5 minutes, are single-use (the payload is deleted when read) and owner-only. The QR is read with `jsqr` from camera frames, because the browser `BarcodeDetector` API is missing in Chrome on Windows; typing the code works everywhere.

---

## Design Decisions & Trade-offs

### Why Rust + WASM instead of the Web Crypto API?

The Web Crypto API provides AES-GCM and HKDF but does not support X25519, Ed25519, or the Signal Double Ratchet. Implementing the full Signal protocol stack in TypeScript would be error-prone and hard to audit. Rust offers memory safety, a strong type system, and the `zeroize` crate for guaranteed key scrubbing — qualities that matter in a cryptography library.

### Why IndexedDB for ratchet state instead of the server?

The server must remain zero-knowledge. Storing ratchet session state server-side would give the server everything it needs to decrypt messages. IndexedDB is the only persistent storage available in a browser that stays local to the device.

### Why not use localStorage for the offline queue?

`localStorage` is synchronous and accessible to any JavaScript running on the same origin. An XSS vulnerability could silently exfiltrate unsent plaintext drafts. The offline queue is held in React state (in-memory) and lost on page refresh — this is an intentional security trade-off.

### Why per-device key pairs instead of one key pair per user?

Each device has its own X25519 keys, so the server can address a Double Ratchet envelope to each device and a forgotten device can be cut off without rotating anyone's keys. The device bundle is signed by the account identity key, which every approved device holds.

### Why no Argon2id for the Recovery Key?

The Recovery Key carries 128 random bits, so an offline guess is infeasible and a slow KDF adds nothing; HKDF-SHA256 derives the wrapping key. The old 6-digit PIN needed Argon2id and was still guessable offline in hours, which is why it was replaced.
