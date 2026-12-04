# Security Policy

## Supported Versions

Vesper is currently in active development. Security fixes are applied to the latest commit on `main`. There are no versioned release branches at this time.

| Branch | Supported |
|---|---|
| `main` | ✅ Yes |
| Older forks / snapshots | ❌ No |

---

## Threat Model

Understanding what Vesper protects against (and what it does not) is essential for evaluating the security of a deployment.

### In scope

Status: ✅ in place · ⚠️ partial · ❌ not yet.

| Threat | Mitigation | Status |
|---|---|---|
| Server compromise / insider threat | Zero-knowledge design — the server never holds plaintext or private keys; history keys reach a new device only end-to-end (device approval with an OTP the server never sees, or the Recovery Key) | ⚠️ Public channels are **not** end-to-end encrypted by design (`p1:` plain text, badge in the UI); no defence yet against a server substituting key bundles or adding devices (M4) |
| Other users reaching your conversations, files or calls | Server-side membership and participant checks: joining socket rooms, typing and read receipts, message forwarding, attaching a stored file to a message (own upload, or a file of a readable non-expiring message), signed file URLs, and call signaling (random server-issued call ids, participants only). Removed members leave socket rooms at once; socket payloads are validated like HTTP bodies. Each rule has a negative integration test | ⚠️ Presence and key-rotation events still go to every connected user (M5); no full endpoint-by-endpoint audit yet |
| Password guessing / credential stuffing | Rate limiting on authentication routes, per client IP and per account; the HTTP API answers only the client's `/api` proxy (shared secret), which forwards the client IP reported by the fly edge, so callers cannot pick their own IP | ✅ Per-IP limits are in-memory per instance until M5 |
| Stolen password | TOTP two-factor authentication, enforced by the server: with 2FA on, a correct password only yields a short-lived 2FA token, and session tokens are issued after a valid code; a code cannot be reused within its window | ⚠️ The TOTP secret is stored unencrypted in the database (M5); no recovery codes yet (M6) |
| Leaked or old email links | Email verification and password reset tokens are random, stored only as a SHA-256 hash and single-use; verification links expire after 24 hours, reset links after 1 hour. Emails load nothing remote (the emblem is attached inline), so opening one does not contact the server | ✅ |
| Unnoticed login | Every login is its own session with IP and approximate location; any session can be revoked | ✅ |
| A session that was ended staying connected (QA S3) | Access tokens name their session and live 5 minutes. Every way a session ends (log out, log out everywhere, ending one session, password change (all but the caller's session) or reset, account deletion, eviction at the 5-session limit, an expired refresh) goes through one path that deletes the session and its Web Push subscriptions and then disconnects its sockets (on every instance when the Redis adapter is on; without it, sockets on other instances close at the latest when their token expires, within about 5.5 minutes). Sockets are checked against their session at connect and on token update (only a token of the same session is accepted) and are closed when their token expires. Message history, media, keys, devices, device approvals, key requests, sessions, password, 2FA and signed file URLs check the session on every request | ⚠️ Other HTTP routes trust the access token until it expires, so an ended session keeps them for at most 5 minutes |
| Network interception (MITM) | TLS for transport; Signal Double Ratchet for E2E | ✅ (subject to the key-substitution gap above) |
| Passive server-side logging | Content is ciphertext; attachment names, types and sizes, forwarding sources and sticker/GIF choices live inside the encrypted payload | ⚠️ Metadata is visible: membership, timestamps, that a message has an attachment (and its encrypted size), the self-destruct timer chosen, reactions |
| Replay attacks | Ratchet forward secrecy (DM); single-use, 5-minute device-approval sessions bound to their id, user and both public keys | ✅ |
| Ciphertext reordering (group) | Ed25519 signature covers `key_id \|\| iteration \|\| ciphertext` | ✅ |
| Guessing the Recovery Key from a stolen recovery blob | 128-bit random Recovery Key (replaces the 6-digit PIN); the blob is bound to the user id and served only to its owner; first upload is create-only, replacing it needs a TOTP code when 2FA is on | ✅ |
| A device that should no longer have keys | Devices can be forgotten from any own device; a forgotten device wipes its keys when told (`deviceRemoved`) or on next start, and is never re-registered silently. Forgetting another device also ends every other session of the account (a session cannot be tied to a device yet), so a stolen device is cut off: its sockets close and it has to log in again. "Log out and forget this device" ends only the current session | ⚠️ Keys and messages already downloaded to that device stay there; other own devices have to log in again too |
| Refresh token theft / reuse | Tokens are rotated on every use; the previous token hash is stored for reuse detection | ✅ |
| XSS access to unsent message drafts | Offline queue held in memory only | ✅ |
| XSS access to keys and message history | Account keys and device keys at rest are wrapped by a non-extractable WebCrypto key (no key material in `localStorage`) | ❌ This protects only offline copies: script in the page can use the key, and the approval and new-Recovery-Key paths handle raw key bytes. Ratchet state and the plaintext cache are stored unwrapped; the CSP (row below) stops injected markup from running script, not script that already runs. Message uploads are encrypted octet-stream blobs and report images raster only, so storage serves no SVG or HTML |
| Injected HTML running script, and script beaconing data to arbitrary hosts (XSS) | Nonce-based Content-Security-Policy on every page, fresh nonce per request (`client/src/proxy.ts`, `client/src/lib/securityHeaders.ts`): `script-src 'self' 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'`, no `unsafe-inline`/`unsafe-eval` for scripts; `connect-src`, `img-src` and `media-src` list only this app, the socket origin, Supabase, Giphy (`api.giphy.com`, `*.giphy.com`) and openmoji.org; `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`. Pages also send `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` (camera and microphone for this origin only), COOP `same-origin` and HSTS; the API sends `default-src 'none'` and the same hardening headers | ⚠️ Enforced only when the client runs with `CSP_ENFORCE=1`; otherwise the policy is report-only (rollout phase, see docs/DEPLOYMENT.md). `style-src` allows inline styles (styled-jsx and React `style` attributes need it), so injected CSS is possible; it cannot run script. The CSP blocks inline or foreign scripts without the nonce; once script runs, `'strict-dynamic'` lets it load further scripts from any host, and it can still carry data out through navigation or `window.open`, WebRTC (attacker-chosen STUN/TURN) or an allowed origin such as the Supabase project. `connect-src`/`img-src`/`media-src` only limit fetch, XHR, WebSocket and image or media requests. |
| Links in E2E messages reaching the server through link previews | Previews show title and description only; `og:image` is never loaded, so other hosts do not learn readers' IPs | ❌ Every reader's client sends each decrypted URL to `GET /api/og`, so the server sees the links people exchange. Planned (M3): sender-side previews, opt-in, carried inside the encrypted payload |
| SSRF in OG metadata fetcher | DNS validation against private IP blocklists before each outbound request | ⚠️ DNS rebinding between check and fetch is not yet prevented |
| SSRF through Web Push endpoints (QA S6) | The server POSTs every notification to the endpoint the browser registered, so `POST /push/subscribe` accepts only HTTPS endpoints on the default port of the browser push services (FCM, Mozilla, Apple, Windows WNS) and well-formed keys; subscriptions stored before the check are never contacted. An endpoint already registered by another user is refused (409) | ✅ |
| Tracking or file leaks through group avatars (QA S7) | A group avatar cannot be set by clients (no free-text `avatarUrl`), and a group's avatar never makes a storage file signable for its members. The client renders avatars only from this server's storage, through signed URLs, never from an external URL | ✅ |
| Malformed key bundles | The account identity key signs each device's DH key and signed prekey together (`vesper-device1`); verified server-side (`verifyKeyBundle`) and client-side (X3DH, and before adopting an incoming session) before any DH step | ✅ |
| A password alone adding a readable device (QA S1) | The account identity key is fixed with the first Recovery blob; the server refuses device bundles with another identity key and Recovery blob replacements not signed by it; clients pin each user's identity key and never encrypt to, or accept new sessions from, a device without it | ⚠️ First contact with a user is trust-on-first-use: a malicious server can still present a fake identity for someone you never talked to (safety numbers, M4). A device that already had the account keys (e.g. stolen, then forgotten) can still sign a new bundle; there is no identity rotation |

### Out of scope

| Threat | Notes |
|---|---|
| Compromise of the end-user's device | If the device is owned, all bets are off — this is true of any E2E messenger |
| Metadata analysis at the network level | Vesper does not implement traffic padding or onion routing |
| A server that serves malicious client JavaScript | Inherent to web apps: whoever serves the code can change it. A CSP does not help here (the server sets it). Client and API are separate apps; reproducible builds are planned |
| Physical access to an unlocked device | Session stays active. Logging out keeps this device's keys (so the next login in the same browser profile needs no approval); on a shared computer use "Log out and forget this device" |

---

## Cryptographic Assumptions

Vesper's security rests on the following assumptions:

1. **X25519 is secure** — computational Diffie-Hellman assumption in Curve25519.
2. **Ed25519 is secure** — discrete log assumption; collision resistance of SHA-512.
3. **AES-256-GCM is secure** — AES is a pseudorandom permutation; GCM provides authenticated encryption.
4. **HKDF-SHA256 is a secure KDF** — PRF assumption on HMAC-SHA256.
5. **The browser's CSPRNG is trustworthy** — `crypto.getRandomValues()` is assumed to produce unpredictable output.

If any of these assumptions breaks (e.g. a new cryptanalytic result), the affected components would need to be replaced. The modular structure of `crypto/core` is designed to make such replacements feasible.

---

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

### How to report

Open a private [GitHub Security Advisory](https://github.com/VoroN5k/messenger-web-app/security/advisories/new) on this repository. This is the only reporting channel.

### What to include

- A clear description of the vulnerability and affected component
- Steps to reproduce or a proof-of-concept (even partial is helpful)
- Your assessment of severity and exploitability
- Suggested fix or mitigating control, if you have one

### What to expect

| Timeline | Action |
|---|---|
| Within 72 hours | Acknowledgement of your report |
| Within 7 days | Initial assessment and severity classification |
| Within 14 days | Patch for Critical / High severity issues |
| After patch | Public disclosure coordinated with reporter |

We follow responsible disclosure. If you need more time to prepare a write-up, just let us know and we will delay the public disclosure accordingly.

---

## Known Limitations

- **No key transparency; identities are trust-on-first-use.** Each user's account identity key is pinned on first contact and a later change blocks sending (QA S1), but a malicious server can present a fake identity the first time two users talk. Safety numbers / key fingerprint comparison (like Signal's Safety Numbers) is planned (M4) but not yet implemented; a changed key is shown only as a blocking notice, with no way to verify and accept it yet.
- **Metadata leakage.** The server can observe who communicates with whom and when, even though it cannot read the content.
- **Single-server deployment.** Federation is not supported. Self-hosters must trust the instance operator.
- **Group member removal can cost unread messages.** When a member is removed the sender chain rotates; a member who was offline across the rotation cannot read the older chain's unread messages directly (the server keeps only the newest distribution). Since plan 5c such a message is repaired by a key request once the sending device is online; keeping older distributions is still open.
- **Key repair has limits.** A device that cannot open a message asks the device that sent it, which answers whenever it is next online, for up to 7 days. Nobody else can answer, so a message whose sending device was forgotten, lost its local send log (cleared storage, or older than 30 days), or stays offline for a week remains unreadable on that device. Until device lists are signed (M4), the rule that a sender re-wraps only for devices it originally wrapped for is as strong as that sending device's local record. The server stores, for at most 7 days, which device failed to read which message. Repair answers go only to the requester's pinned identity (trust on first use): a server that substitutes a bundle *before* two devices first talk is not detected until safety numbers (M4); a later substitution is refused (no warning in the UI yet).
- **Received stickers reveal your IP to openmoji.org (temporary).** Built-in sticker images are hosted there; showing a received sticker loads it. GIFs load from Giphy only after a click. Stickers are to be reworked (own hosting, custom packs).
- **Self-destruct is a courtesy, not a guarantee.** The recipient's client hides the message and the server deletes it on time, but a recipient can copy or photograph it before that, and a modified client can ignore the timer.
- **Development state of `main`.** M2 plan 5c (key repair, background decryption) is on `main` but not deployed until the M2 QA pass; production runs the previous release.
