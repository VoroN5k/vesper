# M2 — Message and history model

Status: **draft, awaiting approval** · Date: 2026-11-28 · Milestone: M2 (CLAUDE.md §9)

## 1. Why

Today a message can be read again only from the browser's local plaintext cache
(`msg_plaintext` in IndexedDB). Double Ratchet deletes each message key after use, so
anything that destroys that cache or the per-device envelopes makes history permanently
unreadable ("🔒 cannot decrypt"):

- logout and device removal cascade-delete every `MessageKeyEnvelope` of that device;
- the browser may evict IndexedDB (`navigator.storage.persist()` is never called);
- a new device has no envelopes for older messages;
- edits are encrypted with the old v2 path, group sender keys are per user rather than
  per device, and a broken ratchet session is never repaired.

Vesper is used by a small circle of friends in the browser, where storage can be wiped at
any time. History must survive logout, eviction and new devices **without** giving the
server anything it can read.

## 2. Decisions taken with the user

| Topic | Decision |
|---|---|
| History model | Account **history key** + a backup envelope per message (Matrix-style key backup) |
| Getting history on a new device | **Approve from another own device** (QR); the **Recovery Key** is the fallback |
| Recovery secret | One random Recovery Key (128 bits) replaces the 6-digit PIN |
| Lost Recovery Key | Account keeps working; old history is unreachable until an own logged-in device approves the new one. The server cannot restore it |
| Groups | End-to-end encrypted; a new member sees messages from the moment they joined |
| Channels | **Public, not end-to-end encrypted** (Telegram-style open topics). The UI and SECURITY.md say so |
| Legacy | Database reset; v1, v2 and v3 paths removed |

Accepted cost: whoever obtains a history key **and** the server's database reads that
account's whole history (past and, until the key is rotated, future). A stolen unlocked
device already reveals cached history, so the extra exposure is: a key stolen once (e.g. by
XSS) keeps working after the device is cleaned, and server data plus the key yields
everything at once. Mitigations in this design: at rest the key ring is wrapped by a
non-extractable WebCrypto device key, so a copy of IndexedDB or the disk is useless on its
own; daily envelope operations use a non-extractable `CryptoKey`; raw key bytes are
unwrapped only to hand the ring to a newly approved device or to write a new Recovery
blob. XSS that deliberately drives those code paths can still obtain the key while the tab
is open (corrected 2026-11-28: an earlier draft claimed XSS could not exfiltrate it). Keys
are versioned so they can be rotated.

## 3. Goals, non-goals, anti-goals

**Goals**
1. Any own device, including a new one, reads the whole history it is entitled to, from the
   server, after approval or Recovery Key entry.
2. Logout, storage eviction and device removal never destroy history.
3. One message format for direct chats and groups; edits use it too.
4. A failed decryption is repaired automatically where possible; never "decrypt anyway".
5. Media keys are stored before a file or voice bubble first renders; recipients can play
   voice messages.
6. The user has to keep track of exactly one thing beyond the password: the Recovery Key.

**Non-goals (this milestone)**
- Device list signed by the identity key, safety numbers, key-change warnings (M4).
- History-key rotation UI (the format supports versions; the button comes later).
- New group members seeing pre-join history.
- Encrypting channels.
- Native apps.

**Anti-goals** (failure even if it "works")
- The server, or anyone with only the database, can read any DM or group content.
- A device the user did not approve receives the history key.
- Any secret derived from the password (the server sees the password at login).
- A message shown as readable when its signature, AEAD tag or binding check failed.

## 4. Constraints

- CLAUDE.md §2: malicious server in scope; all protocol crypto in `crypto/core` (Rust),
  run in the WASM worker; TypeScript uses WebCrypto only for AES-GCM file encryption and
  key wrapping; no `unwrap` on attacker input; constant-time MAC comparison.
- Boring crypto: compose X3DH, Double Ratchet, Sender Keys, AES-256-GCM, HKDF-SHA256,
  X25519, Ed25519 from the existing crates. No new primitives.
- Wire formats, KDF info strings, AAD layouts and stored key formats below are
  **irreversible once shipped**; approving this document approves them. They go into
  `docs/ARCHITECTURE.md` with the version prefix.
- No new dependencies are expected. QR scanning in the browser may need one (see §12).

## 5. Approaches considered

**A. Recovery Key only.** Every new device or re-login types a long code. Simple; tiring
for friends who log in on several browsers.

**B. Approve from an own device, Recovery Key as fallback — chosen.** The new device shows
a QR; an already-logged-in device scans it and hands over the account keys end-to-end.
Same pattern as WhatsApp multi-device and Matrix. Reuses the VSP-1 handshake, but the
payload is a few hundred bytes of keys instead of the whole history.

**C. No backup (Signal model).** History lives only on devices and moves via VSP-1. Best
forward secrecy, but in a browser that can wipe storage this is exactly today's problem.

## 6. Keys

| Key | Scope | Where it lives | Purpose |
|---|---|---|---|
| Identity key (Ed25519 + X25519) | account | each approved device; Recovery blob | identity (M4 signs device list with it) |
| Device keys (X3DH bundle) | device | that device only | pairwise DR sessions |
| History key `HK_v` (32 bytes, version `v` ≥ 1) | account | each approved device (wrapped at rest by a non-extractable device key; used as a non-extractable `AES-GCM` `CryptoKey`); Recovery blob; transfer on approval | wraps message keys for backup (envelope ops in TypeScript WebCrypto, which CLAUDE.md allows for key wrapping) |
| Message key `mk` (32 bytes, random per message and per edit) | message | inside envelopes | encrypts message content |
| Recovery Key `RK` (128 bits random) | account | user's head/paper/password manager | unlocks the Recovery blob |

**Key ring.** A device holds all history-key versions it was given: `{v: HK_v}`. New
messages use the highest version. Rotation (later) adds a version; old versions stay.

**Recovery Key encoding** (my call): 128 random bits + 2 check characters, Crockford
base32, shown as 7 groups of 4 (`ABCD-EFGH-…`), case-insensitive, `O/0`, `I/L/1` folded.
Typos are caught by the checksum before any network call: the 2 check characters are a
CRC-10 (`0x233`) of the 130 data bits, which detects every single-character typo and every
swap of neighbouring characters (amended 2026-11-28 after review; a truncated SHA-256
missed about 1 in 1024 typos).

**Recovery blob** (replaces the PIN blob, `User.recoveryBlob`):
```
"rk1:" || base64( nonce(12) || AES-256-GCM(K_rk, payload, aad = "vesper-rk1" || userId_be64) )
K_rk    = HKDF-SHA256(ikm = RK(16), salt = "vesper-rk1-salt", info = "vesper-rk1-wrap", 32)
payload = version(1) || identity_secret(64) || ring_count(2) || [hk_version(4) || hk(32)] × n
```
No Argon2id: the key has 128 bits of entropy, so a slow KDF adds nothing. `userId` in the
AAD stops the server from serving one user's blob to another.

## 7. Message format v4 (direct chats and groups)

```
content  = "v4:" || base64( nonce(12) || AES-256-GCM(mk, plaintext, aad = AAD_c) )
AAD_c    = "vesper-v4" || binding
binding  = conversationId_be64 || senderUserId_be64 || senderDeviceId_be64 || clientMsgId(16) || editSeq_be32
```
- `editSeq` is always present (fixed 44-byte binding): `0` for the original message, then
  1, 2, … for each edit (clarified 2026-11-28 after review, matching the implementation).
- `clientMsgId`: 128 random bits from the sender, new `Message.clientMsgId` column
  (unique). It exists before the server assigns `Message.id`, so envelopes can be bound to
  it. The server cannot move content or envelopes between messages, conversations or
  senders without the AEAD failing.
- Plaintext is a small typed payload (text, or file descriptor with media key and
  metadata, or sticker), so file names and types move inside the ciphertext. Today
  `fileName`/`fileType`/`metadata` are stored in clear; in v4 they are encrypted, and the
  server keeps only what it needs (`fileUrl`, size bucket).

**Delivering `mk`**
- **Direct chat:** one Double Ratchet envelope per **recipient** device
  (`MessageKeyEnvelope`), as in v3. Own other devices no longer get DR envelopes; they use
  the backup envelope.
- **Group:** the sender device encrypts `mk` with its **per-device** sender chain
  (`SenderKeyMessage` over `mk`, Ed25519-signed by that device's sender signing key). The
  signature and AEAD additionally cover `"vesper-v4g" || binding || content_hash` (the whole
  binding, not only `clientMsgId`). Sender-key distributions travel over
  pairwise DR sessions to every member device (fixes per-user chains).
- **Content hash** (added 2026-11-28 after review, user-approved): every recipient learns
  `mk`, so the group signature, the DM envelope AAD (`"vesper-v4dm" || binding ||
  content_hash`) and the backup-envelope AAD also cover
  `content_hash = SHA-256("vesper-v4-content" || stored content bytes)`. Without it a
  recipient together with the server could pair `mk` with other content under the
  sender's name.

**Backup envelope** (new table `HistoryEnvelope`, one per message per user):
```
ciphertext = hk_version_be32 || nonce(12) || AES-256-GCM(HK_v, mk, aad = "vesper-hk1" || hk_version_be32 || userId_be64 || clientMsgId(16) || editSeq_be32 || content_hash(32))
```
- The **sender** writes its own envelope in the same `sendMessage` call.
- A **recipient** device writes the recipient's envelope after it first decrypts `mk`
  (lazy, idempotent; the first device wins, others skip).
- Reading a message (amended 2026-11-28, plan 5a, user decision): the device's DR envelope /
  sender-key message first when there is one for this device, the own backup envelope as the
  fallback (own messages from other devices, new devices, consumed or failed device keys); on
  success, write the backup envelope if missing. Reading the backup first would leave every
  ratchet behind and break it past MAX_SKIP.

**Group membership.** A new member receives the current sender keys of every member
device and nothing older; the server returns group messages only from the member's
`joinedAt`. When a member is removed or leaves, every remaining member device starts a new
sender chain and distributes it, so the removed member cannot read later messages.

**Forwarding** re-encrypts on the forwarder's device: the plaintext is known there, so the
forwarded copy is a new v4 message (new `mk`, `clientMsgId`, envelopes) in the target
conversation. Nothing is copied server-side.

**Edits** produce a fresh `mk`, new envelopes and new backup envelopes, all bound to the
same `clientMsgId` plus an edit counter in the AAD (`… || editSeq_be32`). The server
replaces the previous set.

**Channels**: `content` is plaintext, prefixed `p1:`; files uploaded unencrypted. The
server enforces length limits as for other content. Badge in the UI: "Public channel — not
end-to-end encrypted".

## 8. New device: approval and Recovery Key

States of a device after password (+2FA) login: `ready` (has identity key and key ring),
`needs-keys`.

**Approval (default path)**
1. The new device generates an ephemeral X25519 pair and a 128-bit OTP, registers a
   pending approval with the server (`deviceApprovalStart` → random 128-bit session id),
   and shows a QR with `{sessionId, OTP}`. The OTP never goes to the server.
2. Every `ready` device of the user gets a socket event "new login: browser, approximate
   location, time". The user opens "Approve" and scans the QR (camera), or types the code
   shown under the QR if there is no camera.
3. VSP-1 key exchange (existing code): `K = HKDF(salt = OTP, ikm = X25519(...))`. The
   approving device sends `AES-GCM(K, identity_secret || key ring)` through the server;
   the new device decrypts, stores, registers its device bundle, and becomes `ready`.
4. Sessions expire after 5 minutes, are single-use, rate limited, and only the two devices
   of that user can use them (server authorization). A wrong OTP fails the AEAD; no
   partial import.

**Recovery Key (fallback)**: "I have no other device" → enter RK → fetch blob → decrypt →
`ready`. A wrong key fails the AEAD; attempts are rate limited per account on the server
(the blob is also served only to the logged-in owner).

**Registration**: the first device generates identity key and `HK_1`, shows the Recovery
Key once and requires the user to retype it before continuing (my call). Settings allows
generating a new Recovery Key on a `ready` device (replaces the blob).

VSP-1's history transfer (chunked WebRTC) becomes unnecessary and is removed; the key
exchange and its tests are kept.

## 9. Device lifecycle

- **Logout** (decided with the user) only ends the session: the device row, its keys and
  local caches stay, so the next login in the same browser is `ready` at once without
  approval or Recovery Key.
- **"Log out and forget this device"** (separate button, for shared computers) ends the
  session, deletes the device row and wipes local keys, key ring and caches. The device
  list in settings can also forget any other own device remotely; that device then needs
  approval or the Recovery Key again. History survives through backup envelopes either way.
- `MessageKeyEnvelope` still cascades with its device: an envelope addressed to a deleted
  device is undecryptable anyway, and the backup envelope covers history.
- No silent LRU eviction of devices (today: at 5). Limit 10; at the limit, registering asks
  the user to remove one (my call).
- `navigator.storage.persist()` is requested after login.

## 10. Repair instead of permanent "cannot decrypt"

1. If a device cannot get `mk` from any source, it sends `keyRequest {messageId}` (rate
   limited, member-only). Sender devices that are online fetch their own backup envelope,
   recover `mk`, and re-wrap it with a DR envelope for the requesting device.
2. **Ghost-device rule (until M4):** a sender re-wraps only for a device that already had
   an envelope for that message (the DR envelope existed but failed, e.g. a broken
   session). This stops a server-added device from pulling past messages. After M4 the
   rule widens to any device in the recipient's signed device list.
3. A failed DR decrypt marks the session broken; the next send starts a fresh X3DH session
   (fixes A4/A7). Concurrent session starts are resolved deterministically (lower device id
   keeps the initiator role).
4. The UI shows "waiting for key" while a request is pending, and "cannot decrypt" only
   after the sender answered that it cannot help or a timeout passes.

Known gap until M4, documented: a message whose recipient never processed it on any device
before all of those devices lost their state cannot be repaired.

## 11. Server changes

- Fresh Prisma baseline after the database reset (no backward compatibility).
- Remove `UserPublicKey`, `encryptedPrivateKey`, `privateKeySalt`, `encryptedPrivateKeyV2`,
  per-user `GroupSenderKey`; add `User.recoveryBlob`, `Message.clientMsgId`,
  `Message.editSeq`, `HistoryEnvelope`, per-device sender-key distribution table,
  `DeviceApproval` (Postgres, not memory, per §5 rules).
- Every new endpoint and socket event: DTO validation, rate limit, authorization helper
  with a negative test (cannot write a backup envelope for another user, cannot read
  envelopes of a conversation one is not a member of, cannot use another user's approval
  session, group messages before `joinedAt` are not returned).
- Size limits: envelope ciphertext ≤ 256 bytes, content as today.

## 12. Left to the builder

- Exact Rust API and WASM bindings, and module layout (`crypto/core/src/v4.rs`,
  `history_key.rs`, `recovery_key.rs`).
- Splitting the work into steps (suggested order: Rust primitives → schema and server →
  client crypto glue → UI flows → legacy removal → docs).
- QR scanning: prefer the browser `BarcodeDetector` API where available, with the typed
  code as fallback; ask before adding a QR library.
- Socket event names and payload shapes (they are public API: confirm with the user).
- Voice playback bug on the recipient side: diagnose during the media-key step.

## 13. Calls made by Claude (check while reading)

- No Argon2id for the Recovery Key: 128 random bits make a slow KDF pointless.
- Registration requires retyping the Recovery Key before continuing.
- Device limit 10, no silent eviction.
- Concurrent session starts: the lower device id keeps the initiator role.
- QR via the browser `BarcodeDetector`, typed code as fallback; a QR library only with
  approval.
- Accepted gap until M4: a message no own device processed before all of them lost their
  state cannot be repaired.
- Cost of "keep keys on logout": on a shared computer the user must pick "forget this
  device", or the next person in that browser profile who knows the password gets in
  without approval.
