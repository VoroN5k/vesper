//! Vesper message format v4 (M2, docs/design/2026-11-28-m2-history-model-design.md §7).
//!
//! Content is AES-256-GCM under a random per-message key `mk`:
//!
//! ```text
//! data   = nonce(12) || AES-256-GCM(mk, plaintext, aad = "vesper-v4" || binding)
//! binding = conversation_id(8 BE) || sender_user_id(8 BE) || sender_device_id(8 BE)
//!           || client_msg_id(16) || edit_seq(4 BE)
//! ```
//!
//! The binding ties the ciphertext to one message identity, so a server cannot move
//! content between messages, conversations, senders or edits without the AEAD failing.
//! The `"v4:"` prefix and base64 are added by the client.

use rand_core::{OsRng, RngCore};
use zeroize::Zeroizing;

use crate::{
    error::CryptoError,
    utils::{KEY_LEN, NONCE_LEN, aead_decrypt, aead_encrypt, random_nonce},
};

pub const CLIENT_MSG_ID_LEN: usize = 16;
pub const BINDING_LEN: usize = 8 + 8 + 8 + CLIENT_MSG_ID_LEN + 4;

const CONTENT_AAD_PREFIX: &[u8] = b"vesper-v4";
const TAG_LEN: usize = 16;

/// Identity of one message version; see the module docs for the byte layout.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MessageBinding {
    pub conversation_id: u64,
    pub sender_user_id: u64,
    pub sender_device_id: u64,
    pub client_msg_id: [u8; CLIENT_MSG_ID_LEN],
    pub edit_seq: u32,
}

impl MessageBinding {
    pub fn to_bytes(&self) -> [u8; BINDING_LEN] {
        let mut out = [0u8; BINDING_LEN];
        out[..8].copy_from_slice(&self.conversation_id.to_be_bytes());
        out[8..16].copy_from_slice(&self.sender_user_id.to_be_bytes());
        out[16..24].copy_from_slice(&self.sender_device_id.to_be_bytes());
        out[24..40].copy_from_slice(&self.client_msg_id);
        out[40..].copy_from_slice(&self.edit_seq.to_be_bytes());
        out
    }

    pub fn from_bytes(b: &[u8]) -> Result<Self, CryptoError> {
        let b: &[u8; BINDING_LEN] = b.try_into().map_err(|_| CryptoError::InvalidCiphertext)?;
        let u64_at = |i: usize| {
            let mut a = [0u8; 8];
            a.copy_from_slice(&b[i..i + 8]);
            u64::from_be_bytes(a)
        };
        let mut client_msg_id = [0u8; CLIENT_MSG_ID_LEN];
        client_msg_id.copy_from_slice(&b[24..40]);
        let mut seq = [0u8; 4];
        seq.copy_from_slice(&b[40..]);
        Ok(Self {
            conversation_id: u64_at(0),
            sender_user_id: u64_at(8),
            sender_device_id: u64_at(16),
            client_msg_id,
            edit_seq: u32::from_be_bytes(seq),
        })
    }
}

const CONTENT_HASH_PREFIX: &[u8] = b"vesper-v4-content";
pub const CONTENT_HASH_LEN: usize = 32;

/// `SHA-256("vesper-v4-content" || data)` over the stored content bytes (nonce ‖ ct ‖ tag).
/// Bound into the group signature and the DM / history-envelope AADs, so whoever knows
/// `mk` (every recipient) cannot pair it with other content under the sender's name.
pub fn content_hash(data: &[u8]) -> [u8; CONTENT_HASH_LEN] {
    use sha2::{Digest, Sha256};
    Sha256::new()
        .chain_update(CONTENT_HASH_PREFIX)
        .chain_update(data)
        .finalize()
        .into()
}

/// A fresh random message key; wiped when dropped.
pub fn generate_message_key() -> Zeroizing<[u8; KEY_LEN]> {
    let mut mk = Zeroizing::new([0u8; KEY_LEN]);
    OsRng.fill_bytes(mk.as_mut());
    mk
}

/// A fresh random client message id (128 bits).
pub fn generate_client_msg_id() -> [u8; CLIENT_MSG_ID_LEN] {
    let mut id = [0u8; CLIENT_MSG_ID_LEN];
    OsRng.fill_bytes(&mut id);
    id
}

fn content_aad(binding: &MessageBinding) -> [u8; CONTENT_AAD_PREFIX.len() + BINDING_LEN] {
    let mut aad = [0u8; CONTENT_AAD_PREFIX.len() + BINDING_LEN];
    aad[..CONTENT_AAD_PREFIX.len()].copy_from_slice(CONTENT_AAD_PREFIX);
    aad[CONTENT_AAD_PREFIX.len()..].copy_from_slice(&binding.to_bytes());
    aad
}

/// Encrypts message content: returns `nonce(12) || ciphertext || tag(16)`.
pub fn encrypt_content(
    mk: &[u8; KEY_LEN],
    binding: &MessageBinding,
    plaintext: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    let nonce = random_nonce();
    let ct = aead_encrypt(mk, &nonce, plaintext, &content_aad(binding))?;
    let mut out = Vec::with_capacity(NONCE_LEN + ct.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// Decrypts the output of [`encrypt_content`]; fails on any key, binding or byte change.
pub fn decrypt_content(
    mk: &[u8; KEY_LEN],
    binding: &MessageBinding,
    data: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    if data.len() < NONCE_LEN + TAG_LEN {
        return Err(CryptoError::InvalidCiphertext);
    }
    let (nonce, ct) = data.split_at(NONCE_LEN);
    let nonce: &[u8; NONCE_LEN] = nonce
        .try_into()
        .map_err(|_| CryptoError::InvalidCiphertext)?;
    aead_decrypt(mk, nonce, ct, &content_aad(binding))
}

#[cfg(test)]
const KAT_CONTENT_HASH_ABC: &str =
    "2f45211c9f6a47959fe462e24066179a8be7f4b4cc2466447b59cab90343e27e";

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::CryptoError;
    use proptest::prelude::*;

    fn binding() -> MessageBinding {
        MessageBinding {
            conversation_id: 7,
            sender_user_id: 1,
            sender_device_id: 3,
            client_msg_id: [9u8; 16],
            edit_seq: 0,
        }
    }

    #[test]
    fn binding_layout_is_fixed() {
        let b = binding().to_bytes();
        assert_eq!(b.len(), BINDING_LEN);
        assert_eq!(&b[..8], &7u64.to_be_bytes());
        assert_eq!(&b[8..16], &1u64.to_be_bytes());
        assert_eq!(&b[16..24], &3u64.to_be_bytes());
        assert_eq!(&b[24..40], &[9u8; 16]);
        assert_eq!(&b[40..], &0u32.to_be_bytes());
        assert_eq!(MessageBinding::from_bytes(&b).unwrap().to_bytes(), b);
        assert!(MessageBinding::from_bytes(&b[..43]).is_err());
        assert!(MessageBinding::from_bytes(&[0u8; 45]).is_err());
    }

    #[test]
    fn content_roundtrip() {
        let mk = generate_message_key();
        let ct = encrypt_content(&mk, &binding(), b"hi bob").unwrap();
        assert_eq!(decrypt_content(&mk, &binding(), &ct).unwrap(), b"hi bob");
    }

    #[test]
    fn content_rejects_any_changed_binding_field() {
        let mk = generate_message_key();
        let ct = encrypt_content(&mk, &binding(), b"x").unwrap();
        let mut variants = vec![binding(); 5];
        variants[0].conversation_id = 8;
        variants[1].sender_user_id = 2;
        variants[2].sender_device_id = 4;
        variants[3].client_msg_id[0] ^= 1;
        variants[4].edit_seq = 1;
        for v in variants {
            assert!(decrypt_content(&mk, &v, &ct).is_err());
        }
    }

    #[test]
    fn content_rejects_wrong_key_and_tampering() {
        let mk = generate_message_key();
        let ct = encrypt_content(&mk, &binding(), b"secret").unwrap();
        assert!(decrypt_content(&[0u8; 32], &binding(), &ct).is_err());
        for i in [0, 12, ct.len() - 1] {
            let mut t = ct.clone();
            t[i] ^= 0x01;
            assert!(decrypt_content(&mk, &binding(), &t).is_err());
        }
    }

    #[test]
    fn short_input_is_invalid_ciphertext() {
        let mk = generate_message_key();
        assert!(matches!(
            decrypt_content(&mk, &binding(), &[0u8; 27]),
            Err(CryptoError::InvalidCiphertext)
        ));
    }

    #[test]
    fn content_hash_is_domain_separated_sha256() {
        // Cross-checked: python -c "import hashlib;print(hashlib.sha256(b'vesper-v4-content'+b'abc').hexdigest())"
        let h = content_hash(b"abc");
        let hex: String = h.iter().map(|x| format!("{x:02x}")).collect();
        assert_eq!(hex, KAT_CONTENT_HASH_ABC);
        assert_ne!(content_hash(b"abc"), content_hash(b"abd"));
    }

    #[test]
    fn ids_and_keys_are_random() {
        assert_ne!(generate_client_msg_id(), generate_client_msg_id());
        assert_ne!(*generate_message_key(), *generate_message_key());
    }

    proptest! {
        #[test]
        fn decrypt_arbitrary_bytes_never_panics(data in proptest::collection::vec(any::<u8>(), 0..512)) {
            let _ = decrypt_content(&[1u8; 32], &binding(), &data);
            let _ = MessageBinding::from_bytes(&data);
        }
    }
}
