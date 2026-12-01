# Account identity binding (QA S1) — design

Status: draft for approval · 2026-11-30 · pulls the "device bundles bound to the user's
identity key (server and client)" part of M4 forward, before the first v4 deploy.

## 1. Why

Security QA after M2 (finding S1) showed that **a password alone gives silent access to new
messages**: with only bob's password an attacker logged in, built a 161-byte bundle signed by
*their own* Ed25519 key, `POST /devices` → 201, and alice's client immediately wrapped the next
DM's message key for that device. Nobody was warned. The same device can also **send as bob**:
the server only checks that the device belongs to the sender's account, and alice accepts a
new incoming session from any device without looking at its bundle.

Today:
- every legitimate device of an account carries the **same** account identity signing key
  (`ikSignPub`, bytes 0..32 of the bundle), because the SPK signature needs the identity seed
  from the account keys (`accountSetup.ts install`);
- the server (`common/verify-bundle.ts`) only checks that the SPK is signed by the key *inside
  the same bundle*;
- the client pins identities **per device** (TOFU `pin:<me>:<peerDevice>` in `sessions.ts`);
  a new device of a known user is a first contact.

A second hole of the same kind: `PUT /keys/recovery-blob` with `replace: true` needs only a
session (plus TOTP when 2FA is on), so a password alone can overwrite the Recovery blob and
break the victim's recovery.

## 2. Goals, non-goals, anti-goals

Goals
- A device whose bundle is not signed by the account identity is refused by the server and,
  independently, by every client (read and send direction).
- The account identity is fixed when the account is set up; the server stores it.
- Replacing the Recovery blob requires proof of the account identity key.
- Existing per-device pins and repair rules keep working.

Non-goals
- Protection against a malicious **server** at first contact (it can still serve a fake
  identity for a user you never talked to). Safety numbers / fingerprints stay in M4.
- Identity reset (a new identity for an account that lost every device and its Recovery Key).
  It does not exist today; if added later it is an explicit flow that peers see as a key change.
- Re-keying after a device is forgotten (a stolen device that already had the account keys
  can still sign a new bundle). Documented limit, not solved here.
- Key-change UI beyond a blocking message (M4).

Anti-goals
- Never "warn and send anyway": a changed identity blocks encryption to that user.
- No new dependency; no crypto in TypeScript beyond what exists (signing goes through WASM `sign`).

## 3. Approaches (picked: A)

- **A. Server + client (picked by the owner).** New column `User.identitySignPub`, set once at
  account setup; the server refuses device bundles with another key; Recovery-blob replace is
  signed by the identity key; clients pin the identity **per user** and check every device and
  every new incoming session against it. Cost: schema + API change.
- B. No schema change: the server compares a new bundle with the user's existing devices.
  Rejected: after "forget" of the last device, an attacker with the password registers first
  and owns the account's device list; the Recovery blob stays unprotected.
- C. Client only. Rejected: new contacts and new group members stay exposed; the Recovery blob
  stays unprotected; the server keeps accepting rogue devices.

## 4. Design

### 4.1 Server

**Schema.** `User.identitySignPub String?` (base64 of 32 bytes). Migration backfills it from
each user's devices (first 32 bytes of the decoded bundle) when all of that user's devices
agree; otherwise it stays null (dev data only; prod is reset at the v4 cutover).

**Recovery blob create** (`PUT /keys/recovery-blob`, no `replace`): body gains
`identitySignPub` and `sig`. The server verifies `sig` (Ed25519 by `identitySignPub`) over

```
"vesper-rk1-create" ‖ be64(userId) ‖ be32(len(blob)) ‖ blob(utf8)
```

and, in the same conditional update as today (`recoveryBlob: null`), stores the blob **and**
`identitySignPub` — but only if `identitySignPub` is null or equal (a legacy backfilled row).
Otherwise 409 as today.

**Recovery blob replace** (`replace: true`): body gains `sig` over

```
"vesper-rk1-replace" ‖ be64(userId) ‖ be32(len(oldBlob)) ‖ oldBlob ‖ be32(len(newBlob)) ‖ newBlob
```

verified with the stored `identitySignPub`. Chaining on the current blob makes an old signed
request useless once the blob changed (no replay). TOTP check stays as today (defence in depth).
No stored identity → 409 (the account must be set up first). Bad signature → 403.

**Device registration** (`POST /devices`): after `verifyKeyBundle`, the bundle's `ikSignPub`
must equal `User.identitySignPub` → else **403** "Device key does not match the account".
If the column is null (legacy row that never created a blob), the first device sets it (TOFU
fallback) inside a transaction with the device insert.

**Directory API** (public API change):
- `GET /keys/v3/devices/:userId` → `{ identitySignPub: string | null, devices: [{ id, bundle }] }`;
  devices whose bundle does not carry `identitySignPub` are left out.
- `GET /keys/v3/device/:deviceId` → adds `userId`.

### 4.2 Client

**User pin.** New TOFU record per peer **user**: `uid:<myDeviceId>:<userId>` → `signPub`.
Source: `identitySignPub` from the directory. Own user: the identity from the local account
keys (never from the server).

**Encrypt direction** (`directory.ts` / messenger recipients, group distributions): for each
recipient user, take the directory's `identitySignPub`, check/pin it; keep only devices whose
bundle bytes 0..32 equal the pinned key. If the server's key differs from the pin → the user
is **blocked**: no envelopes or distributions to any of their devices; sending in that chat
fails with a clear message (uk/en): "{name}'s security key changed. Sending is stopped until
this can be checked." No silent drop of single devices without a signal: if a known device
disappears because its bundle changed, today's per-device `IdentityChangedError` stays and
the same message is shown.

*Groups (my call):* a member whose identity changed is **left out** of sender-key
distributions and the group keeps working for everyone else; a banner in that group says
"{name}'s security key changed; they will not receive new messages until this is checked."
Blocking the whole group for one member would let any member (or the server) stop a group.

*Key-request answers and restarts* (`initiate`, used by `rewrapFor`): the bundle of the
requesting device must also pass the user check (device → `userId` from the directory, key =
that user's pin); otherwise `IdentityChangedError` and the request is refused, as today.

**Decrypt direction** (`sessions.ts decryptDetailed`): before adopting an init from a device
with no session yet (or a different identity), the client resolves that device via the
directory (`GET /keys/v3/device/:id` → bundle + userId) and requires: `userId` = the
message's `senderId`; bundle `ikSignPub` = the pinned key of that user (pin it if this is the
first contact); bundle `dh` (bytes 32..64) = the init's identity key. Otherwise the envelope
fails with `identity` (shown as "cannot decrypt", no repair request loop). The check is
injected into `SessionManager` as a dependency so it stays testable with the real WASM.

**Recovery Key flows** (`accountSetup.ts`): `createAccountKeys.commit` and
`replaceRecoveryKey` sign the messages above with WASM `sign(seed, message)` and send
`identitySignPub`/`sig`.

### 4.3 Docs
`docs/ARCHITECTURE.md`: new signing contexts `vesper-rk1-create` / `vesper-rk1-replace`, the
directory response shape, the user-pin rule. `SECURITY.md`: the device row and threat model —
a password alone no longer adds a readable device; a malicious server at first contact still
can (M4).

## 5. Tests (each written first, seen failing)

Server e2e (local Docker Postgres):
- rogue bundle (own Ed25519) for an existing account → 403; matching bundle → 201;
- recovery-blob create stores `identitySignPub`; create with a bad `sig` → 403;
- replace without/with wrong `sig` → 403; replay of an earlier valid replace after the blob
  changed → 403; valid replace → 200;
- directory returns `identitySignPub` and drops mismatching devices; device route returns `userId`.
- Security regression test named for S1.

Client (Vitest, real WASM):
- recipients: a device with another `ikSignPub` gets no envelope;
- changed user identity → DM send blocked with the new error, nothing encrypted; in a group
  that member gets no distribution and the others still receive;
- key request from a device whose bundle does not carry its user's pinned key → refused;
- incoming init from a device of another account / with a mismatching key / wrong `dh` → `identity`;
- first contact pins the user; Recovery-blob create/replace send a verifying signature.

## 6. Left to the builder
Passing the message's `senderId` down to `drDecrypt` (the binding already carries
`senderUserId`), base64 vs base64url bundles in the migration SQL, exact module split (directory vs messenger), the error type name for a blocked user, the
migration SQL, and where the blocking message is rendered (composer banner vs send error) —
follow the existing `sendBlocked` path in `useMessages.ts`.
