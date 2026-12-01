use js_sys::Uint8Array;
use wasm_bindgen::prelude::*;

use zeroize::Zeroizing;

use messenger_crypto_core::{
    account_keys::AccountKeys,
    device_approval::{self, ApprovalKeypair},
    double_ratchet::{self, MessageHeader, RatchetState},
    group::{
        self, SenderKeyMessage,
        distribution::{self, SenderKeyDistributionMessage},
        sender_key::{ReceiverState, SenderState},
    },
    identity::{IdentityKeyPair, IdentityPublicKey, KeyAgreementKeyPair, KeyAgreementPublicKey},
    message_v4::{self, MessageBinding},
    recovery_key::{self, RecoveryKey},
    x3dh::{self, X3dhBundle, X3dhInitMessage},
};

// Helpers

fn js_err(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}

fn to32(b: &[u8]) -> Result<[u8; 32], JsValue> {
    b.try_into()
        .map_err(|_| JsValue::from_str("expected 32 bytes"))
}

fn to64(b: &[u8]) -> Result<[u8; 64], JsValue> {
    b.try_into()
        .map_err(|_| JsValue::from_str("expected 64 bytes"))
}

fn u32_be(b: &[u8]) -> u32 {
    u32::from_be_bytes(b.try_into().unwrap())
}

// Key generation

// returns secret(32) || public(32)
#[wasm_bindgen(js_name = generateKeyAgreementKeypair)]
pub fn generate_key_agreement_keypair() -> Uint8Array {
    console_error_panic_hook::set_once();
    let kp = KeyAgreementKeyPair::generate();
    let mut out = [0u8; 64];
    out[..32].copy_from_slice(&kp.to_bytes());
    out[32..].copy_from_slice(&kp.public_key().0);
    Uint8Array::from(out.as_ref())
}

#[wasm_bindgen(js_name = keyAgreementPublicFromSecret)]
pub fn key_agreement_public_from_secret(secret: &[u8]) -> Result<Uint8Array, JsValue> {
    let kp = KeyAgreementKeyPair::from_bytes(to32(secret)?);
    Ok(Uint8Array::from(kp.public_key().0.as_ref()))
}

// returns seed(32) || public(32)
#[wasm_bindgen(js_name = generateSigningKeypair)]
pub fn generate_signing_keypair() -> Uint8Array {
    console_error_panic_hook::set_once();
    let kp = IdentityKeyPair::generate();
    let mut out = [0u8; 64];
    out[..32].copy_from_slice(&kp.to_bytes());
    out[32..].copy_from_slice(&kp.public_key().0);
    Uint8Array::from(out.as_ref())
}

#[wasm_bindgen(js_name = signingPublicFromSeed)]
pub fn signing_public_from_seed(seed: &[u8]) -> Result<Uint8Array, JsValue> {
    let kp = IdentityKeyPair::from_bytes(&to32(seed)?);
    Ok(Uint8Array::from(kp.public_key().0.as_ref()))
}

// returns 64-byte Ed25519 signature
#[wasm_bindgen]
pub fn sign(seed: &[u8], message: &[u8]) -> Result<Uint8Array, JsValue> {
    let kp = IdentityKeyPair::from_bytes(&to32(seed)?);
    Ok(Uint8Array::from(kp.sign(message).as_ref()))
}

// returns true if valid, false if invalid signature (only throws on bad key bytes)
#[wasm_bindgen(js_name = verifySignature)]
pub fn verify_signature(pub_key: &[u8], message: &[u8], sig: &[u8]) -> Result<bool, JsValue> {
    let pk = IdentityPublicKey(to32(pub_key)?);
    let sig_arr = to64(sig)?;
    Ok(pk.verify(message, &sig_arr).is_ok())
}

// X3DH

// bundle wire: ik_sign_pub(32) || ik_dh_pub(32) || spk_pub(32) || spk_sig(64) ||
//              opk_present(1) || [opk_pub(32)]
fn parse_bundle(bytes: &[u8]) -> Result<X3dhBundle, JsValue> {
    if bytes.len() < 161 {
        return Err(JsValue::from_str("bundle too short"));
    }
    let ik_sign = IdentityPublicKey(to32(&bytes[..32])?);
    let ik_dh = KeyAgreementPublicKey(to32(&bytes[32..64])?);
    let spk = KeyAgreementPublicKey(to32(&bytes[64..96])?);
    let spk_sig: [u8; 64] = bytes[96..160].try_into().unwrap();
    let opk = if bytes[160] != 0 {
        if bytes.len() < 193 {
            return Err(JsValue::from_str("bundle: opk_present=1 but no opk bytes"));
        }
        Some(KeyAgreementPublicKey(to32(&bytes[161..193])?))
    } else {
        None
    };
    Ok(X3dhBundle {
        ik_sign,
        ik_dh,
        spk,
        spk_sig,
        opk,
    })
}

// returns sk(32) || ik_dh_pub(32) || ek_pub(32) || opk_used(1) = 97 bytes
#[wasm_bindgen(js_name = x3dhSend)]
pub fn x3dh_send(our_ik_dh_secret: &[u8], bundle_bytes: &[u8]) -> Result<Uint8Array, JsValue> {
    console_error_panic_hook::set_once();
    let our_ik_dh = KeyAgreementKeyPair::from_bytes(to32(our_ik_dh_secret)?);
    let bundle = parse_bundle(bundle_bytes)?;
    let out = x3dh::x3dh_send(&our_ik_dh, &bundle).map_err(js_err)?;
    let mut result = Vec::with_capacity(97);
    result.extend_from_slice(&out.sk);
    result.extend_from_slice(&out.init.ik_dh.0);
    result.extend_from_slice(&out.init.ek.0);
    result.push(out.init.opk_used as u8);
    Ok(Uint8Array::from(result.as_slice()))
}

// init_msg_bytes: ik_dh_pub(32) || ek_pub(32) || opk_used(1) = 65 bytes
// our_opk_secret: 32 bytes if opk was used, empty slice otherwise
// returns sk(32)
#[wasm_bindgen(js_name = x3dhReceive)]
pub fn x3dh_receive(
    our_ik_dh_secret: &[u8],
    our_spk_secret: &[u8],
    our_opk_secret: &[u8],
    init_msg_bytes: &[u8],
) -> Result<Uint8Array, JsValue> {
    console_error_panic_hook::set_once();
    if init_msg_bytes.len() < 65 {
        return Err(JsValue::from_str("init message too short"));
    }
    let our_ik_dh = KeyAgreementKeyPair::from_bytes(to32(our_ik_dh_secret)?);
    let our_spk = KeyAgreementKeyPair::from_bytes(to32(our_spk_secret)?);
    let our_opk = if our_opk_secret.is_empty() {
        None
    } else {
        Some(KeyAgreementKeyPair::from_bytes(to32(our_opk_secret)?))
    };
    let init = X3dhInitMessage {
        ik_dh: KeyAgreementPublicKey(to32(&init_msg_bytes[..32])?),
        ek: KeyAgreementPublicKey(to32(&init_msg_bytes[32..64])?),
        opk_used: init_msg_bytes[64] != 0,
    };
    let sk = x3dh::x3dh_receive(&our_ik_dh, &our_spk, our_opk.as_ref(), &init).map_err(js_err)?;
    Ok(Uint8Array::from(sk.as_ref()))
}

// Double Ratchet session

#[wasm_bindgen]
pub struct RatchetSession {
    state: RatchetState,
}

#[wasm_bindgen]
impl RatchetSession {
    // Alice's side — call after x3dh_send
    // bob_dh_pub: Bob's SPK public key (32 bytes)
    #[wasm_bindgen(js_name = initSender)]
    pub fn init_sender(sk: &[u8], bob_dh_pub: &[u8]) -> Result<RatchetSession, JsValue> {
        console_error_panic_hook::set_once();
        let state =
            double_ratchet::init_sender(to32(sk)?, KeyAgreementPublicKey(to32(bob_dh_pub)?))
                .map_err(js_err)?;
        Ok(RatchetSession { state })
    }

    // Bob's side — call after x3dh_receive
    // our_dh_secret: Bob's SPK secret key (32 bytes)
    #[wasm_bindgen(js_name = initReceiver)]
    pub fn init_receiver(sk: &[u8], our_dh_secret: &[u8]) -> Result<RatchetSession, JsValue> {
        console_error_panic_hook::set_once();
        let kp = KeyAgreementKeyPair::from_bytes(to32(our_dh_secret)?);
        let state = double_ratchet::init_receiver(to32(sk)?, kp);
        Ok(RatchetSession { state })
    }

    #[wasm_bindgen(js_name = fromBytes)]
    pub fn from_bytes(data: &[u8]) -> Result<RatchetSession, JsValue> {
        let state = RatchetState::from_bytes(data).map_err(js_err)?;
        Ok(RatchetSession { state })
    }

    #[wasm_bindgen(js_name = toBytes)]
    pub fn to_bytes(&self) -> Uint8Array {
        Uint8Array::from(self.state.to_bytes().as_slice())
    }

    // returns dh_pub(32) || pn(4 BE) || n(4 BE) || ciphertext
    pub fn encrypt(&mut self, plaintext: &[u8], aad: &[u8]) -> Result<Uint8Array, JsValue> {
        let (hdr, ct) = double_ratchet::encrypt(&mut self.state, plaintext, aad).map_err(js_err)?;
        let mut out = Vec::with_capacity(40 + ct.len());
        out.extend_from_slice(&hdr.dh.0);
        out.extend_from_slice(&hdr.pn.to_be_bytes());
        out.extend_from_slice(&hdr.n.to_be_bytes());
        out.extend_from_slice(&ct);
        Ok(Uint8Array::from(out.as_slice()))
    }

    // input: dh_pub(32) || pn(4 BE) || n(4 BE) || ciphertext
    pub fn decrypt(&mut self, data: &[u8], aad: &[u8]) -> Result<Uint8Array, JsValue> {
        if data.len() < 40 {
            return Err(JsValue::from_str("message too short"));
        }
        let hdr = MessageHeader {
            dh: KeyAgreementPublicKey(to32(&data[..32])?),
            pn: u32_be(&data[32..36]),
            n: u32_be(&data[36..40]),
        };
        let pt =
            double_ratchet::decrypt(&mut self.state, &hdr, &data[40..], aad).map_err(js_err)?;
        Ok(Uint8Array::from(pt.as_slice()))
    }
}

// Group sender session

#[wasm_bindgen]
pub struct GroupSenderSession {
    state: SenderState,
}

#[wasm_bindgen]
impl GroupSenderSession {
    pub fn generate() -> GroupSenderSession {
        console_error_panic_hook::set_once();
        GroupSenderSession {
            state: SenderState::generate(),
        }
    }

    #[wasm_bindgen(js_name = fromBytes)]
    pub fn from_bytes(data: &[u8]) -> Result<GroupSenderSession, JsValue> {
        let state = SenderState::from_bytes(data).map_err(js_err)?;
        Ok(GroupSenderSession { state })
    }

    #[wasm_bindgen(js_name = toBytes)]
    pub fn to_bytes(&self) -> Uint8Array {
        Uint8Array::from(self.state.to_bytes().as_slice())
    }

    // returns key_id(4 BE) || iteration(4 BE) || chain_key(32) || signing_pub(32) = 72 bytes
    #[wasm_bindgen(js_name = createDistributionMessage)]
    pub fn create_distribution_message(&self) -> Uint8Array {
        let d = distribution::create_distribution_message(&self.state);
        let mut out = [0u8; 72];
        out[..4].copy_from_slice(&d.key_id.to_be_bytes());
        out[4..8].copy_from_slice(&d.iteration.to_be_bytes());
        out[8..40].copy_from_slice(&d.chain_key);
        out[40..72].copy_from_slice(&d.signing_pub.0);
        Uint8Array::from(out.as_ref())
    }

    // v4 wire: key_id(4 BE) || iteration(4 BE) || sig(64) || ciphertext; signature and AEAD also cover the 44-byte binding
    // and the 32-byte content hash (v4ContentHash of the stored content bytes).
    #[wasm_bindgen(js_name = encryptBound)]
    pub fn encrypt_bound(
        &mut self,
        plaintext: &[u8],
        binding: &[u8],
        content_hash: &[u8],
    ) -> Result<Uint8Array, JsValue> {
        let binding = MessageBinding::from_bytes(binding).map_err(js_err)?;
        let msg = group::encrypt_bound(&mut self.state, plaintext, &binding, &to32(content_hash)?)
            .map_err(js_err)?;
        Ok(sender_key_message_to_bytes(&msg))
    }
}

fn sender_key_message_to_bytes(msg: &SenderKeyMessage) -> Uint8Array {
    let mut out = Vec::with_capacity(72 + msg.ciphertext.len());
    out.extend_from_slice(&msg.key_id.to_be_bytes());
    out.extend_from_slice(&msg.iteration.to_be_bytes());
    out.extend_from_slice(&msg.signature);
    out.extend_from_slice(&msg.ciphertext);
    Uint8Array::from(out.as_slice())
}

// input: key_id(4 BE) || iteration(4 BE) || sig(64) || ciphertext
fn sender_key_message_from_bytes(data: &[u8]) -> Result<SenderKeyMessage, JsValue> {
    if data.len() < 72 {
        return Err(JsValue::from_str("group message too short"));
    }
    Ok(SenderKeyMessage {
        key_id: u32_be(&data[..4]),
        iteration: u32_be(&data[4..8]),
        signature: to64(&data[8..72])?,
        ciphertext: data[72..].to_vec(),
    })
}

// Group receiver session

#[wasm_bindgen]
pub struct GroupReceiverSession {
    state: ReceiverState,
}

#[wasm_bindgen]
impl GroupReceiverSession {
    // dist_msg: key_id(4 BE) || iteration(4 BE) || chain_key(32) || signing_pub(32) = 72 bytes
    #[wasm_bindgen(js_name = fromDistributionMessage)]
    pub fn from_distribution_message(dist_msg: &[u8]) -> Result<GroupReceiverSession, JsValue> {
        console_error_panic_hook::set_once();
        if dist_msg.len() < 72 {
            return Err(JsValue::from_str("distribution message too short"));
        }
        let d = SenderKeyDistributionMessage {
            key_id: u32_be(&dist_msg[..4]),
            iteration: u32_be(&dist_msg[4..8]),
            chain_key: dist_msg[8..40].try_into().unwrap(),
            signing_pub: IdentityPublicKey(dist_msg[40..72].try_into().unwrap()),
        };
        Ok(GroupReceiverSession {
            state: distribution::process_distribution_message(&d),
        })
    }

    #[wasm_bindgen(js_name = fromBytes)]
    pub fn from_bytes(data: &[u8]) -> Result<GroupReceiverSession, JsValue> {
        let state = ReceiverState::from_bytes(data).map_err(js_err)?;
        Ok(GroupReceiverSession { state })
    }

    #[wasm_bindgen(js_name = toBytes)]
    pub fn to_bytes(&self) -> Uint8Array {
        Uint8Array::from(self.state.to_bytes().as_slice())
    }

    // v4 counterpart of GroupSenderSession.encryptBound; fails unless the binding and the
    // content hash match.
    #[wasm_bindgen(js_name = decryptBound)]
    pub fn decrypt_bound(
        &mut self,
        data: &[u8],
        binding: &[u8],
        content_hash: &[u8],
    ) -> Result<Uint8Array, JsValue> {
        let binding = MessageBinding::from_bytes(binding).map_err(js_err)?;
        let msg = sender_key_message_from_bytes(data)?;
        // The plaintext is a message key: wipe the Rust copy once JS has its own.
        let mk = Zeroizing::new(
            group::decrypt_bound(&mut self.state, &msg, &binding, &to32(content_hash)?)
                .map_err(js_err)?,
        );
        Ok(Uint8Array::from(mk.as_slice()))
    }
}

/// SHA-256("vesper-v4-content" || data) over the stored v4 content bytes (32 bytes).
#[wasm_bindgen(js_name = v4ContentHash)]
pub fn v4_content_hash(data: &[u8]) -> Uint8Array {
    Uint8Array::from(message_v4::content_hash(data).as_slice())
}

// ── Message format v4 (M2) ───────────────────────────────────────────────────
// binding = conversation_id(8 BE) || sender_user_id(8 BE) || sender_device_id(8 BE)
//           || client_msg_id(16) || edit_seq(4 BE)   (44 bytes, built by the client)

#[wasm_bindgen(js_name = v4GenerateMessageKey)]
pub fn v4_generate_message_key() -> Uint8Array {
    Uint8Array::from(message_v4::generate_message_key().as_slice())
}

#[wasm_bindgen(js_name = v4GenerateClientMsgId)]
pub fn v4_generate_client_msg_id() -> Uint8Array {
    Uint8Array::from(message_v4::generate_client_msg_id().as_slice())
}

// returns nonce(12) || ciphertext || tag(16)
#[wasm_bindgen(js_name = v4EncryptContent)]
pub fn v4_encrypt_content(
    mk: &[u8],
    binding: &[u8],
    plaintext: &[u8],
) -> Result<Uint8Array, JsValue> {
    let mk = Zeroizing::new(to32(mk)?);
    let binding = MessageBinding::from_bytes(binding).map_err(js_err)?;
    let ct = message_v4::encrypt_content(&mk, &binding, plaintext).map_err(js_err)?;
    Ok(Uint8Array::from(ct.as_slice()))
}

#[wasm_bindgen(js_name = v4DecryptContent)]
pub fn v4_decrypt_content(mk: &[u8], binding: &[u8], data: &[u8]) -> Result<Uint8Array, JsValue> {
    let mk = Zeroizing::new(to32(mk)?);
    let binding = MessageBinding::from_bytes(binding).map_err(js_err)?;
    let pt = Zeroizing::new(message_v4::decrypt_content(&mk, &binding, data).map_err(js_err)?);
    Ok(Uint8Array::from(pt.as_slice()))
}

// ── Account keys, Recovery Key (M2) ──────────────────────────────────────────

fn account_keys_from_parts(
    identity_secret: &[u8],
    versions: &[u32],
    keys: &[u8],
) -> Result<AccountKeys, JsValue> {
    if versions.len().checked_mul(32) != Some(keys.len()) {
        return Err(JsValue::from_str("expected 32 key bytes per version"));
    }
    let mut ring = Vec::with_capacity(versions.len());
    // The length check above leaves no remainder.
    let (chunks, _) = keys.as_chunks::<32>();
    for (v, hk) in versions.iter().zip(chunks) {
        ring.push((*v, to32(hk)?));
    }
    let candidate = AccountKeys {
        identity_secret: to64(identity_secret)?,
        ring,
    };
    // Same rules as parsing (non-empty, versions ≥ 1 and unique, ≤ MAX_RING).
    AccountKeys::from_bytes(&candidate.to_bytes()).map_err(js_err)
}

/// Builds the account key payload; fails for an invalid ring.
#[wasm_bindgen(js_name = accountKeysBuild)]
pub fn account_keys_build(
    identity_secret: &[u8],
    versions: &[u32],
    keys: &[u8],
) -> Result<Uint8Array, JsValue> {
    let k = account_keys_from_parts(identity_secret, versions, keys)?;
    Ok(Uint8Array::from(k.to_bytes().as_slice()))
}

/// True if `bytes` is a valid account key payload.
#[wasm_bindgen(js_name = accountKeysValidate)]
pub fn account_keys_validate(bytes: &[u8]) -> bool {
    AccountKeys::from_bytes(bytes).is_ok()
}

fn user_id_u64(user_id: f64) -> Result<u64, JsValue> {
    if user_id.is_finite()
        && user_id >= 0.0
        && user_id.fract() == 0.0
        && user_id <= 9_007_199_254_740_991.0
    {
        Ok(user_id as u64)
    } else {
        Err(JsValue::from_str("invalid user id"))
    }
}

/// A new Recovery Key in display form (XXXX-XXXX-…).
#[wasm_bindgen(js_name = recoveryKeyGenerate)]
pub fn recovery_key_generate() -> String {
    RecoveryKey::generate().to_display().to_string()
}

/// Parses user input and returns the canonical display form; fails on a typo.
#[wasm_bindgen(js_name = recoveryKeyNormalize)]
pub fn recovery_key_normalize(input: &str) -> Result<String, JsValue> {
    let rk = RecoveryKey::parse(input).map_err(js_err)?;
    Ok(rk.to_display().to_string())
}

/// Seals account key bytes under the Recovery Key for `user_id`: nonce(12) || ct || tag.
#[wasm_bindgen(js_name = recoverySeal)]
pub fn recovery_seal(
    recovery_key: &str,
    user_id: f64,
    account_keys: &[u8],
) -> Result<Uint8Array, JsValue> {
    let rk = RecoveryKey::parse(recovery_key).map_err(js_err)?;
    let keys = AccountKeys::from_bytes(account_keys).map_err(js_err)?;
    let blob =
        recovery_key::seal_recovery_blob(&rk, user_id_u64(user_id)?, &keys).map_err(js_err)?;
    Ok(Uint8Array::from(blob.as_slice()))
}

/// Opens a Recovery blob; returns the account key bytes.
#[wasm_bindgen(js_name = recoveryOpen)]
pub fn recovery_open(recovery_key: &str, user_id: f64, blob: &[u8]) -> Result<Uint8Array, JsValue> {
    let rk = RecoveryKey::parse(recovery_key).map_err(js_err)?;
    let keys =
        recovery_key::open_recovery_blob(&rk, user_id_u64(user_id)?, blob).map_err(js_err)?;
    Ok(Uint8Array::from(keys.to_bytes().as_slice()))
}

// ── Device approval (M2 §8) ─────────────────────────────────────────────────

fn to16(b: &[u8]) -> Result<[u8; 16], JsValue> {
    b.try_into()
        .map_err(|_| JsValue::from_str("expected 16 bytes"))
}

/// New ephemeral approval keypair: secret(32) || public(32).
#[wasm_bindgen(js_name = approvalGenerateKeypair)]
pub fn approval_generate_keypair() -> Uint8Array {
    Uint8Array::from(ApprovalKeypair::generate().to_bytes().as_ref())
}

/// Public half of an approval keypair (validates the 64-byte form).
#[wasm_bindgen(js_name = approvalPublicKey)]
pub fn approval_public_key(keypair: &[u8]) -> Result<Uint8Array, JsValue> {
    let kp = ApprovalKeypair::from_bytes(keypair).map_err(js_err)?;
    Ok(Uint8Array::from(kp.public().as_ref()))
}

/// 128-bit OTP; it travels only in the QR or the typed code, never to the server.
#[wasm_bindgen(js_name = approvalGenerateOtp)]
pub fn approval_generate_otp() -> Uint8Array {
    let otp = Zeroizing::new(device_approval::generate_otp());
    Uint8Array::from(otp.as_ref())
}

/// OTP in Recovery Key display form (XXXX-XXXX-…, with checksum).
#[wasm_bindgen(js_name = approvalCodeEncode)]
pub fn approval_code_encode(otp: &[u8]) -> Result<String, JsValue> {
    let otp = Zeroizing::new(to16(otp)?);
    Ok(recovery_key::encode_code(&otp).to_string())
}

/// Parses a typed or scanned code back into the 16 OTP bytes; fails on a typo.
#[wasm_bindgen(js_name = approvalCodeDecode)]
pub fn approval_code_decode(code: &str) -> Result<Uint8Array, JsValue> {
    let otp = recovery_key::decode_code(code).map_err(js_err)?;
    Ok(Uint8Array::from(otp.as_ref()))
}

/// Approving device: seals the account keys for the new device.
#[wasm_bindgen(js_name = approvalSeal)]
pub fn approval_seal(
    keypair: &[u8],
    new_device_pub: &[u8],
    otp: &[u8],
    approval_id: &[u8],
    user_id: f64,
    account_keys: &[u8],
) -> Result<Uint8Array, JsValue> {
    let kp = ApprovalKeypair::from_bytes(keypair).map_err(js_err)?;
    let otp = Zeroizing::new(to16(otp)?);
    let payload = device_approval::approval_seal(
        &kp,
        &to32(new_device_pub)?,
        &otp,
        &to16(approval_id)?,
        user_id_u64(user_id)?,
        account_keys,
    )
    .map_err(js_err)?;
    Ok(Uint8Array::from(payload.as_slice()))
}

/// New device: opens the payload; returns the account key bytes.
#[wasm_bindgen(js_name = approvalOpen)]
pub fn approval_open(
    keypair: &[u8],
    approver_pub: &[u8],
    otp: &[u8],
    approval_id: &[u8],
    user_id: f64,
    payload: &[u8],
) -> Result<Uint8Array, JsValue> {
    let kp = ApprovalKeypair::from_bytes(keypair).map_err(js_err)?;
    let otp = Zeroizing::new(to16(otp)?);
    let keys = device_approval::approval_open(
        &kp,
        &to32(approver_pub)?,
        &otp,
        &to16(approval_id)?,
        user_id_u64(user_id)?,
        payload,
    )
    .map_err(js_err)?;
    Ok(Uint8Array::from(keys.as_slice()))
}
