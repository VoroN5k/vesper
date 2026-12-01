# M2 plan 5c — key repair and background decryption

Status: approved 2026-11-29 · Builds on [`2026-11-28-m2-history-model-design.md`](2026-11-28-m2-history-model-design.md) §7 and §10, and on plans 5a/5b. Covers 5c items 1 (repair) and 3 (background decryption), plus the push sender-name minor. Item 2 (per-chain group distribution rows) and the other deferred minors are not in this document.

## 1. Intent

Two things are wrong for a user today:

1. A v4 message that no key source opens stays "cannot decrypt" forever. Nothing asks for the key again, and a Double Ratchet session that lost its state on one side stays dead: the other side stops sending its X3DH init once it heard back, so every later message fails too.
2. A message that arrives in a chat the user has not opened shows "Зашифроване повідомлення" in the sidebar, because only the open chat decrypts. The failure in (1) is likewise noticed only when the chat is opened.

This plan makes every incoming message decrypt in the background as soon as the device is online, in order, whether or not its chat is open; and when that fails, the device asks the sender's device for the key, which answers whenever it next comes online, even days later.

Who it is for: a small circle of friends, each with one or two devices, who often switch between a computer and a phone and are often offline at different times.

## 2. Goals, non-goals, anti-goals

**Goals**
- The sidebar shows the real preview of every new message without opening the chat.
- Messages received while a device was offline for days decrypt correctly when it comes back, regardless of how many arrived.
- A message that cannot be decrypted shows "waiting for key", and turns into the real message once the sender's device answers, without a reload if the reader is online.
- A broken DR session heals by itself on the next message in either direction.
- Repair cannot be used by a malicious server to read past messages through a device it added (§10.2 "ghost-device rule"), checked on the client, not only on the server.

**Non-goals**
- Waking the sender's device with a silent push so it can answer while the app is closed. Answers come when the sender next opens Vesper (any page).
- Message text in push notifications (planned in M6; the background-decryption path built here is meant to be reused by the service worker then).
- Repair for messages no device of the recipient ever had an envelope for (new devices read through history envelopes; anything else is the documented gap in the M2 design §10).
- Per-chain group distribution rows (5c item 2, schema change, decided separately).

**Anti-goals** (failure even if it "works")
- Two code paths advancing the same ratchet in parallel, so messages are taken out of order and the skip window (`MAX_SKIP` 1000 DM / 2000 group) or the unbounded skipped-key store comes back into play.
- A key answered for a device the answering device never wrapped that message for.
- "Decrypt anyway" on any verification failure, or a repair envelope accepted without the same AAD checks as a normal one.
- Resetting a session because an old message was read again (its key is spent by design).

## 3. Constraints

- CLAUDE.md §2 (server untrusted, hostile input, authorization with negative tests, rate limits on every new endpoint and socket event) and §5 (state that must survive restarts lives in Postgres).
- Key requests must persist on the server (user decision): the sender is often offline.
- Ratchet operations stay under the existing per-peer `KeyedLock` (Web Locks across tabs).
- The server only checks shape, size and authorization.
- The client code layout of CLAUDE.md §4: logic in `lib/` and hooks, components presentational, all strings through next-intl (`uk`, `en`).

## 4. Approaches considered

1. **One background inbox processor (chosen by the user).** A new client module owns all incoming decryption for every chat: catch-up on connect, live socket messages, key requests and answers. The open chat reads what it produced (cache) and falls back to the same `Messenger.show`. One queue per chat makes order a property of the design. Cost: part of `useMessages` (its `onMessage` and edit handling) is reworked.
2. **Bolt onto what exists.** Keep `useMessages` for the open chat and add a separate sidebar decrypter and a separate repair hook. Fewer changes at first, but two paths advance one chat's ratchet; locks keep the state consistent but not the order, which brings skipped keys back, and repair logic ends up in three places. Rejected.
3. **Server-side queues (Redis) driving clients.** Nothing gained over Postgres rows, and it pushes the server towards knowing what clients failed to read in more detail than needed. Rejected.

**Ghost-device rule enforcement** (user decision): **G1** — only the device that sent the message answers, and only for devices it recorded wrapping that message for. Rejected G2 (any sender device answers, server-only check) because until M4 it would let a malicious server pull history through a device it added.

## 5. How it works (scenario)

Bob sends Alice a DM; Alice is offline.

1. The server stores content, one DR envelope per Alice device and Bob's history envelope, and pushes "🔒" to Alice (title: Bob's name, §9).
2. Alice opens any Vesper page. When the device is `ready` and the socket is connected, the inbox catches up every chat whose newest message is beyond its local cursor, oldest unprocessed first, in pages of 100.
3. Each message goes through `Messenger.show`; the result lands in the payload cache and Alice's history envelope is queued. The sidebar re-reads its preview from the cache.
4. Opening the chat shows the cached payloads.

If, at step 3, no key source opens a message (`no_key`):

5. If this device had a DR envelope for the message (DM, or a repair envelope in a group), the DR session with the sender device is marked broken (§7.3).
6. The device creates a key request on the server; the message shows "⏳ waiting for key".
7. When Bob's sending device next connects, it fetches the requests addressed to it, checks its local send log (§7.4), unwraps `mk` from its own history envelope, wraps it for Alice's device on a fresh X3DH session (so it opens even though Alice's side of the old session is gone) and answers.
8. The server stores that as the message's envelope for Alice's device and notifies Alice. Alice's device re-reads the message and shows it. If Alice is offline, she gets it on the next catch-up.
9. If Bob's device refuses (no log entry, history envelope missing or invalid) or 7 days pass, the message shows "cannot decrypt".

Groups follow the same steps: the request goes to the sending device of that group message, which answers with a DR envelope for the requesting member device.

Own devices never answer each other: if any own device had read the message, a history envelope would already exist.

## 6. Server

### 6.1 Schema (new table — irreversible, needs approval)

```prisma
model KeyRequest {
  id                Int      @id @default(autoincrement())
  messageId         Int
  editSeq           Int
  requesterDeviceId Int
  senderDeviceId    Int      // the message's senderDeviceId at request time
  status            KeyRequestStatus @default(PENDING)
  attempts          Int      @default(1) // ≤ 3, see POST below
  createdAt         DateTime @default(now())
  expiresAt         DateTime // createdAt + 7 days

  message         Message @relation(fields: [messageId], references: [id], onDelete: Cascade)
  requesterDevice Device  @relation("KeyRequestRequester", fields: [requesterDeviceId], references: [id], onDelete: Cascade)
  senderDevice    Device  @relation("KeyRequestSender", fields: [senderDeviceId], references: [id], onDelete: Cascade)

  @@unique([messageId, requesterDeviceId])
  @@index([senderDeviceId, status])
  @@index([expiresAt])
}

enum KeyRequestStatus { PENDING ANSWERED REFUSED }
```

- Rows are deleted when the message, either device, or (via the message) the conversation goes away. A forgotten sending device therefore removes its pending requests; the requester sees them gone and shows "cannot decrypt".
- An edit (`editSeq` change) or delete of the message deletes its key requests in the same transaction (an answer for an old `editSeq` would not open anyway).
- Expired rows are removed by the existing housekeeping interval (same pattern as the 5b expiry sweep, single statement, idempotent across instances).
- New stored metadata: which device failed to read which message, for at most 7 days. Recorded in SECURITY.md.

### 6.2 Endpoints and events (public API — names and shapes need approval)

All are authenticated, DTO-validated and rate limited; every rule below gets a negative e2e test.

| Call | Who | Rules |
|---|---|---|
| `POST /key-requests` `{messageId, deviceId}` → `{id, status}` | requester | `deviceId` is the caller's device; caller is a member of the message's conversation (groups: message not before `joinedAt`); message is v4, not deleted, not expired, not the caller's own; it already has a `MessageKeyEnvelope` for `deviceId` **or** is a group message and `deviceId` was created before the message. Idempotent on `(messageId, deviceId)`: a PENDING or REFUSED row is returned unchanged (refused stays refused). An ANSWERED row whose envelope did not open on the requester is reset to PENDING with `attempts + 1`, up to 3 attempts; after that it is returned as is and the client shows `failed`. At most 200 PENDING rows per requester device. Limit 30/min. |
| `GET /key-requests/outgoing?deviceId=` → `[{id, messageId, conversationId, editSeq, status}]` | requester | own device only. Used after reconnect to learn answers and refusals missed while offline. Limit 10/min. |
| `GET /key-requests/incoming?deviceId=` → `[{id, requesterDeviceId, requesterUserId, message: {id, conversationId, senderId, senderDeviceId, clientMsgId, editSeq, content, historyEnvelope}}]` | sender device | own device only; PENDING rows for that `senderDeviceId`, oldest first, at most 100 per call; `historyEnvelope` is the caller's own. Limit 10/min. |
| `POST /key-requests/:id/answer` `{deviceId, ciphertext}` or `{deviceId, refuse: true}` | sender device | `deviceId` is the caller's device and equals the row's `senderDeviceId`; row PENDING and not expired; message still at the row's `editSeq`; ciphertext ≤ 256 bytes (same limit as other envelopes). Answer upserts `MessageKeyEnvelope(messageId, requesterDeviceId)` and sets ANSWERED; refuse sets REFUSED. Limit 120/min. |
| socket `keyRequested` `{requestId}` → `user_{senderUserId}` | server | emitted on create, so an online sender answers at once. Not sent for idempotent re-creates. |
| socket `keyAnswered` `{messageId, conversationId, deviceId, status}` → `user_{requesterUserId}` | server | on answer or refuse; the client ignores it unless `deviceId` is its own. |

**Changes to existing endpoints**
- `GET /conversations/:id/messages?after=` takes an optional `take` (1–100, default 30 as today); the same for `around`.
- New `GET /conversations/:id/messages/changes?since=<server time>&take=` → `{serverTime, messages, deletedIds}`: messages of the caller's read window that were edited (`editedAt > since`) or became visible as scheduled messages (`since < scheduledAt ≤ now`) after `since`, oldest change first, plus ids deleted after `since`. `serverTime` is the server's clock at the query and is what the client sends next time (client clocks are never used). Same membership and visibility rules as `after`. Limit 30/min. No schema change: it uses the existing `editedAt`, `scheduledAt`, `deletedAt` columns (an index on `(conversationId, editedAt)` may be added by migration).
- **Bug fix (found during review):** a v4 edit from another own device binds that device's id (`prepareEdit`), but `editV4Message` never updates `Message.senderDeviceId`, so readers fail on such edits today. The edit now validates `senderDeviceId` as the caller's device and stores it. This also routes key requests for an edit to the device that made it, which is the one holding its send-log entry. Starts with a failing test.

The socket has no per-device room today; the events go to the user room and carry the device id (no new metadata: the user's own devices already see each other's ids).

## 7. Client

### 7.1 Inbox processor (`lib/v4/inbox.ts`, wired by a hook started where the account becomes `ready`)

- **One queue per conversation**, processed in server order; at most 2 conversations at a time.
- **Tabs:** every tab runs the inbox, but a conversation is processed only while holding the Web Lock `vesper-inbox-{deviceId}-{conversationId}`, and the cursor and the "already done" check are re-read from IndexedDB inside the lock. A second tab therefore finds the work done and only reads the cache; there is no leader election and no BroadcastChannel. Answering key requests is serialized the same way (`vesper-repair-{deviceId}`), and the server's idempotent POSTs absorb a duplicate request.
- **Cursor** per device and conversation, in a new `inbox` store of `vesper-cache-v4` (DB version bump): `{afterId, changesSince}` — the highest message id run through `show`, and the `serverTime` of the last changes query. No cursor yet (new device, or wiped storage): start from the newest page of 100 and `changesSince` = now; older messages decrypt when the user scrolls to them, as today, and new devices read them through history envelopes.
- **Catch-up** on `ready` + socket connect / reconnect: for every chat in the loaded conversation list whose newest message id is beyond `afterId`, page `?after=<afterId>&take=100` until done; then for every chat page `messages/changes?since=<changesSince>` until done (edits made and scheduled messages delivered while offline, which `after` cannot see because their ids are below the cursor; deleted ids purge the cache). New messages and changes are merged into one stream ordered by the time the server accepted them, so a ratchet sees them in sending order. Chats loaded later (list pagination) are caught up when they appear.
- **Live:** `onMessage` and `messageEdited` for every chat go into the same queue. "Already done" means the cache holds a payload for that message at that `editSeq` (cache tag), not "id at or below the cursor", so a scheduled message delivered live with an old id is still processed.
- **Output:** payloads in the cache (as today), plus an in-memory event `{conversationId, messageId, state}` that the open chat and the sidebar subscribe to. `state` is `ok`, `waiting` or `failed`.
- **The open chat** no longer decrypts socket messages itself: `useMessages` asks the inbox for the result of a message id (a shared promise per id) and renders it. Messages it loads over HTTP that are at or below the cursor go through `Messenger.show` directly (cache or history envelope, as today, no ratchet advance in practice). Opening a chat first waits for its catch-up to finish.
- The inbox never marks messages read and never affects self-destruct deadlines (those count from server delivery).
- **History envelope flush** also runs on `pagehide` and on `visibilitychange` to hidden, so closing a tab within the 2 s throttle does not lose the batch (`fetch` with `keepalive`).

### 7.2 Repair requester

On `no_key` for a v4 message from another user:
- If a request for `(messageId, this device)` is already known locally, show its state.
- Otherwise `POST /key-requests`. Show `waiting`. A 4xx that means "not eligible" (no envelope ever existed for this device, the message is gone) shows `failed` at once.
- On `keyAnswered` for this device, or when `GET /key-requests/outgoing` (run on every catch-up) reports a change: ANSWERED → fetch the message again (`?around=<id>`), run `show`, which now finds the new DR envelope; if it still does not open, `POST /key-requests` again (server allows up to 3 attempts), after the third `failed`. REFUSED, expired or missing → `failed`.
- Local request state lives in the `inbox` store next to the cursor, keyed by message id, removed when resolved.

### 7.3 Broken sessions (design §10.3)

- A session is marked broken **only** when `show` ends in `no_key` *and* this device had a DR envelope from that sender device for the message. Any other DR failure (an old message read again, a server-paired bad envelope that a history envelope then covers) never resets anything.
- Marking broken deletes the stored session record for that peer device. The next `encrypt` to it starts a fresh X3DH and repeats the init until it hears back (existing behaviour); the peer adopts the new init because its current session fails on it and the init's ephemeral key is unknown (existing behaviour).
- At most one reset per peer device per 10 minutes, so a server tampering with envelopes cannot churn sessions.
- Required test: both sides lost state, or one side has a `pendingInit` of its own, with both device-id orders; the lower-id rule must not leave the pair rejecting each other's inits forever.

### 7.4 Repair answerer (sending device, G1)

- **Send log**: at every send and edit, the sending device stores `sl:{clientMsgId}:{editSeq}` → `{conversationId, devices: number[], at}` in the `inbox` store, where `devices` are the DM envelope recipients or, for a group, the chain's `distributedTo` at that moment. Entries older than 30 days are pruned at startup.
- On `keyRequested` and on every catch-up, fetch `GET /key-requests/incoming` and handle each request, serialized per requester device:
  1. The log entry for `(clientMsgId, editSeq)` exists and lists `requesterDeviceId`; the message's sender is this user and its `senderDeviceId` is this device. Otherwise refuse.
  2. Unwrap `mk` from this user's own history envelope with the key ring (bound to the binding and the content hash, so the server cannot pair it with other content), and decrypt the content with it as a check. On any failure refuse.
  3. Wrap `mk` on a **fresh X3DH session** to the requester device: `DeviceSessions` gets a `restart(peer)` that replaces the stored session with a new initiator record (it repeats its init until it hears back, as today), then `encrypt(requesterDeviceId, mk, dmEnvelopeAad(binding, contentHash))`. Reason (found in review): the requester has usually deleted its side (§7.3), or its side is the very thing that broke, while the answerer's side still looks healthy and would send without an init that the requester could open. Restarts are limited to one per requester device per 10 minutes; several requests from the same device in that window share the restarted session. Wipe `mk`.
  4. On the requester side, an init that arrives on an envelope **for a message this device has a pending key request for** is adopted even if this device has its own `pendingInit` and the lower device id (it asked for exactly this). Everywhere else the lower-id rule stays. Messages the answerer sent on the old session before the restart and the requester had not read yet fail and go through repair themselves (rare; bounded by the attempt limit).
- The requester accepts the answer only through the normal reader path: the envelope must open on the DR session with the message's sender device and its AAD must match the binding and content hash.

### 7.5 Reading a repair envelope in a group

`Messenger.open` today looks at the device envelope only in direct chats. It also looks for an envelope addressed to this device in group messages, after the group key message and before the history envelope; the same DM AAD and sender-device session are used.

### 7.6 UI

- `Message._undecryptable: true` becomes `_decryptState: 'waiting' | 'failed'` (or equivalent); `MessageItem` shows "⏳ Waiting for the key from the sender" / "🔒 Cannot decrypt this message" (uk/en).
- Sidebar: a chat being caught up shows its previous preview until done; a `waiting` last message shows the waiting text.

## 8. Formats (needs approval)

- **No new wire format.** A repair envelope is a DR envelope of `mk` with the existing DM envelope AAD `"vesper-v4dm" || binding || content_hash`, stored in `MessageKeyEnvelope`. This extends that envelope's use to group messages (the binding already carries the conversation, so a group repair envelope cannot be replayed into another chat). To be noted in `docs/ARCHITECTURE.md`.
- New local stores/records (send log, cursor, request state) are device-local, unversioned on the wire, and documented in ARCHITECTURE.md's client storage notes.

## 9. Push sender name (5c minor)

The push title becomes the sender's display name in DMs and `"<group name> · <sender>"` in groups; the body stays "🔒 Нове повідомлення"-style. The server already knows both; the Web Push payload is encrypted to the browser. Both push call sites in `chat.gateway.ts` (live and scheduled) use one helper.

## 10. Security review of the design

- **Malicious server** can: drop or delay requests and answers (availability only, as with messages); learn which messages a device failed to read (new, bounded to 7 days, documented); force session resets by tampering with envelopes (bounded to one per 10 minutes per peer). It cannot: obtain `mk` for a device the sender did not wrap the message for (G1 local log); pair an answer with another message or content (AAD binds binding + content hash); make the answering device reveal anything without a valid history envelope it wrote itself.
- **Other users** cannot create requests for messages in conversations they are not in, for devices that are not theirs, or answer requests addressed to someone else's device: negative e2e tests for each.
- **Known gaps (documented):** a message whose sending device was forgotten or lost its local send log cannot be repaired; the ghost-device rule is as strong as the sending device's local log until M4 signs device lists.

## 11. Left to the builder

- Module boundaries inside `lib/v4/` beyond `inbox.ts`, the exact hook that starts it, and the event emitter shape.
- Exact HTTP status codes for "not eligible" vs "already exists", within Nest conventions.
- Ordering of the catch-up across conversations (newest activity first is suggested).
- Test split (unit with the real WASM per existing patterns, server e2e against the local Docker Postgres).

## 12. Calls made by Claude (check while reading)

- Broken session only on `no_key` with an own DR envelope present, and at most one reset per peer per 10 minutes.
- No cursor ⇒ start from the newest page of 100, not the whole history.
- Pages of 100; at most 2 conversations processed at once.
- Request expiry 7 days; send-log retention 30 days; ≤ 200 pending requests per device; the rate limits in §6.2.
- Repair envelopes reuse the DM AAD and the `MessageKeyEnvelope` table (no new format).
- Key-request events go to the user room with a device id instead of adding device rooms.
- History flush on `pagehide` / `visibilitychange` with `keepalive`.
- Push title with the group name as well as the sender name.
- After builder review: the answerer always answers on a fresh X3DH session (`restart`), and the requester adopts that init despite the lower-id rule when it has a pending request for the message.
- After builder review: up to 3 attempts per (message, device), via an `attempts` column.
- After builder review: a `messages/changes?since=` endpoint (server clock) for edits and scheduled deliveries missed offline, and an optional `take` ≤ 100 on `after`/`around`, instead of a new sequence column.
- After builder review: per-conversation Web Locks across tabs instead of one leader tab.
- After builder review: fix `Message.senderDeviceId` on edits from another own device (existing bug), inside 5c.
