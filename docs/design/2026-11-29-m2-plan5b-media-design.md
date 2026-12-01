# M2 plan 5b — media, stickers, GIFs, self-destruct, forwarding

Status: draft 2026-11-29 · Builds on [`2026-11-28-m2-history-model-design.md`](2026-11-28-m2-history-model-design.md) §7 and `docs/ARCHITECTURE.md` "M2 formats".

## 1. Intent

Plan 4 cut everything except text out of direct chats and groups; plan 5a brought text back on v4. 5b brings back the rest so M2 is feature-complete before 5c (repair) and the first deploy:

- files and images, voice messages, stickers, GIFs, self-destruct (`ttl`), forwarding;
- in direct chats and groups (v4, end-to-end) and in public channels;
- the M2 goals "media keys stored before a file or voice bubble first renders" and "recipients can play voice messages" — both bugs came from the media key arriving separately from the bubble; in v4 the key is inside the decrypted payload, so they go away by construction and are verified in the browser.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every kind above works in DM, group and channel, survives reload, and reads on a new device through history envelopes.
- A self-destructing message disappears for every reader at its deadline **even when the sender is offline**, and its ciphertext, envelopes and file are removed from the server.
- The server still learns no file name, type or exact size of E2E files, and no forwarding source.
- Fix the existing signed-URL IDOR (§6.1).

**Non-goals**
- Per-reader "expires after reading" timers (Telegram style). The deadline counts from delivery.
- Thumbnails / progressive loading; files stay ≤ 10 MiB and are fetched whole.
- Giphy opt-in setting and styled consent (M6). Moving scheduled delivery off `setTimeout` (M5).
- Stickers in E2E being private: sticker packs are public assets.

**Anti-goals** (failure even if it "works")
- Undecryptable bytes rendered as media, or any "decrypt anyway" path.
- A GIF request leaking a reader's IP to a third party without a click.

**Accepted gap (user decision 2026-11-29, temporary):** built-in sticker images are loaded from `openmoji.org`, so showing a received sticker reveals the reader's IP to that site. Stickers will be redone later (custom packs, Telegram-like); until then the gap is listed in SECURITY.md.
- The server serving an uploaded file with an active content type (HTML/SVG) from its storage origin.
- A message staying readable on the server, or visible in a client, after its deadline.

## 3. Approaches considered

**Self-destruct** (user picked **C**, deadline from delivery):
- A. Clients only: each reader hides at `deliveredAt + ttl`; the sender's client deletes when online. No schema change, but ciphertext and file stay on the server indefinitely if the sender never returns.
- B. Server only: clear `expiresAt`, a sweep deletes. Server-side deletion is reliable, but an offline reader with cached plaintext keeps showing it until it reconnects.
- **C. Both:** the server deletes at `expiresAt`; every client also hides at its own deadline computed from the signed-in-ciphertext `ttl`. Costs a schema change and a sweep job; leaks `ttl` to the server (acceptable metadata).

**Channel attachments** (user picked a new `p2:` format): `p2:` + the same JSON payload as v4, in clear. The alternative, keeping channels text-only, was rejected. `p1:` stays for channel text.

**Forward source label** (user picked inside the payload): an optional `fwd` field in the encrypted payload, filled automatically by the forwarder's client from the original's sender. The alternative, server columns `forwardedFrom*`, would tell the server who forwards what from whom.

## 4. Formats (irreversible: approved by the user 2026-11-29, document in ARCHITECTURE.md)

### 4.1 Payload v1 changes
Payload v1 is not deployed, so it is amended in place (no version bump):
- **Sticker:** `{"v":1,"t":"sticker","id":"<cuid>"}` replaces `packId`/`stickerId` (database ids are cuid strings, not integers). `id` matches `^[a-z0-9]{20,32}$`.
- **Forward:** every kind may carry `fwd: { "name": string }`, `name` 1–64 characters, same character rules as file names. Shown as "Forwarded from <name>". It is the forwarder's claim and is not verified (documented as such).
- **ttl:** meaning changes from "deleted by the sender's client" to: deadline = `deliveredAt + ttl`, enforced by every reader and by the server (§5).
- **file:** unchanged. `path` must equal the storage path of the message's `fileUrl` column; a reader rejects a mismatch as `malformed` (keeps the authorization column and the payload consistent).

### 4.2 Channel format `p2:`
`content = "p2:" || UTF-8 JSON payload v1`, validated by the same `decodePayload`. Used for every non-text channel post; channel text stays `p1:`. Channel files are encrypted exactly like E2E files (random key, AES-GCM) with the key in the public payload: secrecy is nil, but storage only ever holds `application/octet-stream` blobs and there is one rendering path. Server shape rule: `CHANNEL` content starts with `p1:` or `p2:`; nothing encrypted.

### 4.3 Uploads
- The client encrypts every attachment (all conversation types) with `encryptMedia` and uploads it as `application/octet-stream`, file name `blob` (no extension). Real name, MIME and size live only in the payload.
- The server stores it at `<userId>/<uuid>` with content type `application/octet-stream`. Its allowlist for message uploads becomes exactly that type; size limit 10 MiB + 16 bytes (GCM tag). Avatar upload is unchanged.
- Report screenshots (`ReportModal`, read by admins via `report.metadata.imageUrl`) move to their own route `POST /upload/report-image`: JPEG/PNG/WebP only (no SVG), 5 MiB, stored under `reports/<userId>/<uuid>.<ext>`, 10 / h. `FileAccessService` keeps its admin rule for these paths.
- Images are compressed before encryption as today (`compressImage`); `width`/`height`/`duration`/`waveform` go into `meta`. The recorder's waveform is converted to ≤ 128 integers 0–255.

## 5. Self-destruct

- **Send:** the client puts `ttl` in the payload and also sends it in clear (`ttl` field on `sendMessage`, validated against the fixed set `{30, 300, 3600, 86400, 604800}`).
- **Server:** new nullable column `Message.expiresAt` (indexed), set at save to `(scheduledAt ?? createdAt) + ttl`. Message queries (list, around, after, media, reply previews, search inputs) exclude rows with `expiresAt <= now()`.
- **Sweep:** an interval job (every 10 s) runs one atomic statement, `UPDATE "Message" SET "deletedAt" = now(), "content" = '', "groupKeyMessage" = NULL WHERE "expiresAt" <= now() AND "deletedAt" IS NULL RETURNING id, "conversationId", "fileUrl"`, then deletes their `MessageKeyEnvelope` and `HistoryEnvelope` rows and pins, removes each file with no other live reference, and emits `messageDeleted` to `conv_{id}`. The `RETURNING` row claim makes it safe with several instances: each row is processed once. Not `setTimeout` per message.
- **Client:** for every shown message with a `ttl`, the reader's deadline is `min(deliveredAt + payload.ttl, expiresAt if present)`, where `deliveredAt = scheduledAt ?? createdAt` from the server. At the deadline (or at load, if past) the message becomes a "deleted" placeholder, its `msg_plaintext` cache entries are removed and any blob URL is revoked. A server `expiresAt` later than the payload deadline never extends visibility. The old `metadata.destructAfterSeconds` path and sender-side `deleteMessage` timers are removed.
- **Edits** keep the original `expiresAt`; the edited payload must carry the same `ttl` (the reader keeps the earliest deadline it has seen).
- Self-destructing messages cannot be forwarded (no forward action).

## 6. Server changes

### 6.1 File authorization (IDOR fix)
Today `saveMessage` accepts any `fileUrl`, and `/files/signed` grants a path that appears in any message of a conversation the caller is in, so a user can reference someone else's upload in their own chat and obtain a signed URL for it. New rule in `saveMessage` (one helper, `assertAttachable`): `fileUrl` must be `/storage/<bucket>/<path>` with a valid path, and either the path starts with `<callerId>/`, or it is the `fileUrl` of a live message the caller can read **that has no `expiresAt`** (forwarding without re-upload). Self-destructing files therefore can only be referenced again by their own uploader. The sweep deletes an expired message's file when no other live message references it; with this rule such a reference can only come from the uploader. Negative e2e tests: user B cannot attach user A's private upload; B cannot attach a file from a conversation B is not in; B cannot attach the file of a self-destructing message B can read; B *can* attach a file from a non-expiring message B can read.

### 6.2 Other server changes
- `SendMessageDto`: drop `fileName`, `fileType`, `fileSize`, `metadata`; add `ttl`. `fileUrl` kept.
- **Migration:** add `expiresAt` + index; drop `fileName`, `fileType`, `fileSize`, `metadata`, `forwardedFromId`, `forwardedFromUserId` (no users, DB was reset in plan 4).
- `GET /stickers/:id` → `{ id, url }` for any signed-in user, 120 / min; 404 for unknown ids.
- `getMediaFiles` returns what the client needs to decrypt (the same message shape and envelopes as the message list) instead of clear file columns.
- Push notification body for E2E messages stays generic ("New message"), never a file name.

## 7. Client changes

- **Send:** one `sendAttachment(kind, …)` path in `useMessages` builds the payload (file / voice / sticker / GIF, optional `ttl`, optional reply) and sends it through `messenger.prepareSend` (DM/group) or as `p2:` (channel). Upload progress, cancel and errors as before. The sender shows its local blob URL until the echo arrives. `richContent` becomes true for all types.
- **Read:** `FileBubble`, `VoiceBubble`, image modal and media panel take the decrypted `FilePayload` (path, key, mime, name, meta) instead of message columns; download → AES-GCM decrypt with the payload key → blob URL with the payload MIME. A decryption failure shows an error state, never raw bytes. Decrypted blobs are cached in memory per (path, key), not persisted.
- **Stickers:** rendered from `GET /stickers/:id` (cached in memory); unknown id → placeholder.
- **GIFs:** in every conversation type, a placeholder "GIF · load from Giphy" that loads `GIF_URL(id)` only after a click. The sender's own picker (search via Giphy API) is unchanged until M6.
- **Forwarding:** `ForwardModal` → pick a chat → the client re-sends the decrypted payload (minus `ttl`, plus `fwd.name` = original sender's nickname, or the original `fwd` if already forwarded) as a new message in the target, then shows a confirmation. Files are not re-uploaded. Forwarding from an E2E chat into a channel asks for confirmation first ("this channel is public").
- **Previews / sidebar / reply quotes:** `previewText` covers voice ("🎤 Voice message") and forwarded items.
- All new strings in `uk` and `en`.

## 8. Testing

- Unit (client): payload changes (sticker id, `fwd`, path/fileUrl mismatch), `p2:` encode/decode, deadline computation (scheduled, server earlier/later than payload), attachment send builds the right payload per type, forward strips `ttl`.
- Unit + e2e (server): `ttl` validation, `expiresAt` computed from `scheduledAt`, sweep claims each row once (two concurrent runs), sweep wipes content/envelopes/history envelopes and emits `messageDeleted`, expired rows excluded from every read path, `assertAttachable` negatives (§6.1), upload rejects non-octet-stream, `GET /stickers/:id`.
- Browser (alice in Chrome, bob scripted, local DB): image, file, voice both ways in DM and group, reload, new-device read via history envelope; voice plays on the receiving side; sticker and GIF (click to load, no request before the click); 30 s self-destruct with the sender's tab closed disappears for bob on time and is gone from the DB; forward DM→group and DM→channel; tampered `fileUrl` → no file shown.

## 9. Left to the builder

- Exact module layout, hook and component split; sweep interval within 5–15 s.
- How `getMediaFiles` reuses the message-list select.
- Sticker URL caching details; the exact UI of the GIF placeholder and forward confirmation.

## 10. Calls made by Claude (check while reading)

- Sticker payload becomes `{ id: cuid }` — the current integer fields can never match the database.
- `fwd.name` only (no user id): the label is a display claim either way.
- Channel files are encrypted with a public key so storage never holds typed content; costs one AES pass per channel upload.
- Dropping the clear file columns and `forwardedFrom*` in the 5b migration rather than later.
- Sweep every 10 s: a reader's client hides on time regardless, so the server lag only affects how long ciphertext lingers.
- No forwarding of self-destructing messages; confirmation before forwarding E2E content into a public channel.
- `ttl` in clear on `sendMessage`: the server learns the chosen timer.
- Report screenshots get their own upload route (`POST /upload/report-image`, raster only) instead of sharing the encrypted-blob upload.
- The server refuses to attach the file of a self-destructing message (so the sweep can really delete it), rather than relying on the UI hiding "forward".
