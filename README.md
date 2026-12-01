# 🦇 Vesper Messenger

> **Source-available web messenger with end-to-end encryption for direct messages, groups, media, voice messages and calls.**
>
> **Status: beta.** A personal project built to production standards and used by a small circle of friends. Not independently audited: read [SECURITY.md](SECURITY.md) before relying on it.

[![License: PolyForm Strict 1.0.0](https://img.shields.io/badge/License-PolyForm%20Strict%201.0.0-purple.svg)](https://polyformproject.org/licenses/strict/1.0.0)
[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org)
[![Rust](https://img.shields.io/badge/Crypto-Rust%20%2B%20WASM-orange)](https://www.rust-lang.org)

**Use it:** <https://vesper-chat.fly.dev>

---

## Why this repository exists

Vesper is designed around an **untrusted server**: the server routes ciphertext and stores public keys, and must never be able to read messages or files. That claim can only be checked in the code that runs on your device, so that code is published here:

| Folder | What it is |
|---|---|
| `crypto/` | All protocol cryptography in Rust (X3DH, Double Ratchet, Sender Keys, message format v4, Recovery Key, device approval), compiled to WebAssembly |
| `client/` | The Next.js web client: the crypto worker, key storage, message encryption glue and the UI |
| `docs/ARCHITECTURE.md` | Data flow, wire formats and key lifecycle |
| `docs/design/` | The approved design documents behind each part |
| `SECURITY.md` | Threat model and the honest status of every protection |

The server is kept in a private repository. By design you do not need to trust it: what it can and cannot see is listed below and in [SECURITY.md](SECURITY.md).

This repository is a **mirror**: it is updated from the maintainer's main repository in snapshot commits, so it has no per-change history.

---

## Cryptographic architecture

All protocol cryptography is implemented in **Rust** on top of well-known primitive libraries (RustCrypto, dalek) and runs in a dedicated Web Worker as WebAssembly. The main thread uses WebCrypto only for file encryption and for wrapping keys at rest.

- **Messages (v4):** every message has a random 32-byte key `mk`; the content is `"v4:" + AES-256-GCM(mk, payload)`, bound to the conversation, sender, sender device, a client-chosen 128-bit message id and an edit counter. `mk` reaches recipients by a per-device Double Ratchet envelope (direct chats) or a signed Sender Key message (groups); both also bind a hash of the content. A history envelope wraps `mk` under the account's history key, so an approved device can read the history.
- **Recovery Key and device approval:** the account keys are sealed for the server under a Recovery Key (128 random bits with a typo-catching checksum) that never leaves the device. A new device normally gets the keys from an own device through a QR code or typed code carrying a one-time secret the server never sees.
- **Primitives:** X25519 (key agreement), Ed25519 (signatures), AES-256-GCM, HKDF-SHA256.

Formats: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What the server can see

- Ciphertext, encrypted files, the Recovery blob (sealed under the Recovery Key) and public keys
- Metadata: timestamps, conversation membership, file names, types and sizes, reactions, online status
- Public channel messages: channels are public by design and not end-to-end encrypted

## What the server cannot see

- Direct and group message plaintext, file contents
- Private keys, the Recovery Key, device-approval codes

---

## Building and testing the open parts

```bash
# crypto
cd crypto && cargo test --workspace

# WASM for the client
cd crypto/wasm && wasm-pack build --release --target web --out-dir ../../client/src/wasm

# client checks and tests
cd client && npm ci && npx tsc --noEmit && npx eslint && npm test
```

Running your own instance is not supported: the server is not published, and the license does not permit distributing Vesper.

---

## Contributing and security reports

Bug reports and security reviews are welcome as issues. For vulnerabilities, do not open a public issue; report them privately as described in [SECURITY.md](SECURITY.md).

Pull requests are welcome too. Because this repository is a mirror, the maintainer applies accepted changes in the main repository and they arrive here with the next snapshot.

---

## License

Vesper is **source-available, not open source**. It is licensed under the
[PolyForm Strict License 1.0.0](https://polyformproject.org/licenses/strict/1.0.0) (see `LICENSE`):
you may read, study and audit the code and use it for noncommercial purposes, but you may not
distribute it or publish changed or derived versions. Use the official instance to chat.

**Extra permission for pull requests:** you may fork this repository on GitHub and change your fork
only to propose those changes back to this repository in a pull request.

Versions published before December 2026 in the maintainer's earlier public repository were released
under the MIT License, and that license still applies to those earlier versions.
