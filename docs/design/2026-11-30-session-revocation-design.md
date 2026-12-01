# Session revocation reaches live connections (QA S3) — design

Status: draft for approval · 2026-11-30.

## 1. Why

Security QA (finding S3): after "log out everywhere" a socket opened earlier stayed connected
and kept receiving every new message (with envelopes and group key messages) for as long as
it was open. Ending a session or forgetting a device did not cut a stolen device that still
had the account keys. Causes:
- the access JWT does not name its session, so ending a session has no effect on tokens;
- a socket checks its token once at connect; room broadcasts are never re-checked;
- sessions are deleted in seven places (logout, logout-all, end one session, password change,
  password reset, account deletion, eviction of the oldest at the 5-session limit), none of
  which touches sockets or push subscriptions;
- nothing links a session to a device (`Session.deviceId` exists but is never set), and a
  link reported by the client could be forged by the stolen device.

## 2. Decisions (owner, 2026-11-30)

- **Model 2:** JWT stays stateless on most HTTP routes; sessions are checked where a
  connection lives long (sockets) and on sensitive routes. Access-token TTL **5 minutes**
  (was 15): cheap, refresh checks the session in the DB anyway.
- **Sensitive HTTP routes check the session** on every request: message history, media,
  keys, devices, password, 2FA, sessions.
- **"Forget device" = end every other session** of the account (keys and downloaded data on
  those devices stay; they log in again). The only way to be sure a stolen device is cut
  while a session cannot be bound to a device.
- One `revokeSessions()` path: deletes in one transaction, then (after commit) disconnects
  the sessions' sockets and deletes their Web Push subscriptions.
- Socket lifetime follows the token's `exp`; `updateToken` is accepted only for the same `sid`.
- "Current session" in Settings is decided by `sid`, not by the newest login (also fixes the
  Codex QA finding about the wrong "current device").
- The confirmation dialog says honestly that other sessions end but local keys and data on
  those devices stay.

Non-goals: binding sessions to devices cryptographically; revoking what a device already
downloaded; per-route session checks beyond the list below.

## 3. Approaches considered

1. Opaque session tokens everywhere (DB lookup on every request). Simplest and strictest, but
   rewrites auth (strategy, socket guard, client refresh) — too large for this fix.
2. **Stateless JWT + session checks where they matter (picked).** Keeps the JWT's benefit on
   most routes, closes the live-connection hole completely, leaves at most a 5-minute HTTP
   window on non-sensitive routes.
3. Session lookup on every request while keeping JWT — rejected by the owner: it pays for
   both and keeps the benefit of neither.

## 4. Design

### 4.1 Tokens
- Access JWT payload gains `sid` (session id); `expiresIn: '5m'`. Login, 2FA login and
  refresh all sign with the session's id (`issueTokens` creates the session first, then signs).
- Tokens without `sid` (issued before the change) are refused by the socket gateway and by
  the session guard; plain JWT routes still accept them until they expire (≤ 15 min, once).

### 4.2 Server: one revocation path
`SessionRevocationService.revoke(where: { userId, ids? | exceptId? })`:
1. in one transaction: find the matching session ids, delete those sessions and their
   push subscriptions;
2. after commit: `server.in('session_<id>').disconnectSockets(true)` for each id (works across
   instances through the Redis adapter).
Every one of the seven deletion sites calls it (eviction at the limit and an expired refresh
included). Logout-all keeps its meaning (all sessions); "forget device" uses
`exceptId = caller's sid`.

### 4.3 Server: sockets
- `handleConnection`: verify JWT, require `sid`, require the session to exist and belong to
  `sub`, then join `user_<id>`, `session_<sid>` and conversation rooms; store `exp`.
- `updateToken`: verify, require the same `sub` **and** `sid`, require the session to still
  exist; update stored `exp`.
- A sweep every 30 s disconnects sockets whose stored `exp` has passed (the client reconnects
  with a fresh token through its existing auth callback).

### 4.4 Server: sensitive HTTP routes
A `LiveSessionGuard` (after `JwtAuthGuard`) requires `sid` and an existing session of `sub`
(one indexed lookup). Applied to:
- conversations: `GET :id/messages`, `GET :id/messages/changes`, `GET :id/messages/search`,
  `GET :id/media`, `GET :id/group-keys`, `POST :id/history-envelopes`;
- keys: all routes (`recovery-blob`, `v3/device(s)`);
- devices: all routes; device-approvals: all routes; key-requests: all routes;
- auth: `GET sessions`, `DELETE sessions/:id`, `POST logout-all`, `PATCH password`,
  `DELETE account`, `2fa/*`;
- files: `GET /files/signed`.

### 4.5 Push
`PushSubscription.sessionId Int?` (FK to Session, `onDelete: Cascade`), set from `sid` at
subscribe; re-subscribing an existing endpoint moves it only within the same user (also the
QA S6 hijack note: never to another user). Rows with `sessionId = null` (before the change)
are deleted by "forget device" and logout-all along with the others.

### 4.6 Forget device and the sessions list
- `DELETE /devices/:id`: forgets the device, then `revoke({ userId, exceptId: sid })`.
- `GET /auth/sessions` returns `isCurrent: id === sid`; the client uses it instead of
  "newest first".
- Copy (uk/en): the forget confirmation says that all other sessions end, devices log in again,
  and keys and downloaded messages already on those devices stay; `forget_hint` updated.

### 4.7 Client
- Handles the server disconnect like any reconnect (auth callback gives the current token).
- `updateToken` after each refresh keeps working (same `sid`).

## 5. Tests (written first, seen failing)
Server e2e:
- `security-s3`: socket of a session ended by logout-all / by `DELETE sessions/:id` /
  by password change is disconnected and receives nothing afterwards;
- forget device ends every other session (their sockets disconnect; the caller's stays) and
  deletes their push subscriptions;
- `updateToken` with a token of another session is refused (disconnect);
- a socket with an expired token is disconnected by the sweep (short sweep and TTL in test);
- token without `sid` → socket refused, sensitive route 401;
- sensitive route with a token of an ended session → 401; a non-sensitive route still 200
  until expiry (documents the window);
- `GET /auth/sessions` marks exactly the caller's session current.
Client: Settings marks the current session from `isCurrent`.

## 6. Docs
SECURITY.md: sessions row and the device row (forget ends other sessions); ARCHITECTURE.md:
`sid`, TTL, revocation path, guarded routes.
