//! Device approval (M2 design §8): an own `ready` device hands the account keys to a
//! newly logged-in one through the server, which only relays ciphertext.
//!
//! ```text
//! K       = HKDF-SHA256(salt = OTP(16), ikm = X25519(own_secret, peer_pub), info = "vesper-approve1-key")
//! payload = nonce(12) || AES-256-GCM(K, account_keys,
//!             aad = "vesper-approve1" || approval_id(16) || user_id(8 BE) || new_device_pub(32) || approver_pub(32))
//! ```
//!
//! The OTP travels only in the QR (or the typed code) from the new device to the
//! approving one, so the server can neither derive `K` nor swap a public key unnoticed.
//! The AAD binds the payload to one approval session, one user and both public keys.

use rand_core::{OsRng, RngCore};
use zeroize::{Zeroize, Zeroizing};

use crate::{
    account_keys::AccountKeys,
    error::CryptoError,
    identity::{KeyAgreementKeyPair, KeyAgreementPublicKey},
    utils::{NONCE_LEN, aead_decrypt, aead_encrypt, hkdf, random_nonce},
};

pub const APPROVAL_ID_LEN: usize = 16;
pub const OTP_LEN: usize = 16;
pub const KEYPAIR_LEN: usize = 64;

const KDF_INFO: &[u8] = b"vesper-approve1-key";
const AAD_PREFIX: &[u8] = b"vesper-approve1";
const AAD_LEN: usize = AAD_PREFIX.len() + APPROVAL_ID_LEN + 8 + 32 + 32;
const TAG_LEN: usize = 16;

/// Ephemeral X25519 keypair of one approval session; the secret is wiped on drop.
pub struct ApprovalKeypair {
    kp: KeyAgreementKeyPair,
}

impl ApprovalKeypair {
    pub fn generate() -> Self {
        Self {
            kp: KeyAgreementKeyPair::generate(),
        }
    }

    pub fn public(&self) -> [u8; 32] {
        self.kp.public_key().0
    }

    /// `secret(32) || public(32)`, so the JS side can keep the pair between calls.
    pub fn to_bytes(&self) -> Zeroizing<[u8; KEYPAIR_LEN]> {
        let mut out = Zeroizing::new([0u8; KEYPAIR_LEN]);
        let mut secret = self.kp.to_bytes();
        out[..32].copy_from_slice(&secret);
        secret.zeroize();
        out[32..].copy_from_slice(&self.public());
        out
    }

    /// Parses [`Self::to_bytes`]; rejects a public half that does not match the secret.
    pub fn from_bytes(data: &[u8]) -> Result<Self, CryptoError> {
        if data.len() != KEYPAIR_LEN {
            return Err(CryptoError::InvalidKey);
        }
        let mut secret = [0u8; 32];
        secret.copy_from_slice(&data[..32]);
        let kp = Self {
            kp: KeyAgreementKeyPair::from_bytes(secret),
        };
        secret.zeroize();
        if kp.public()[..] != data[32..] {
            return Err(CryptoError::InvalidKey);
        }
        Ok(kp)
    }
}

pub fn generate_otp() -> [u8; OTP_LEN] {
    let mut otp = [0u8; OTP_LEN];
    OsRng.fill_bytes(&mut otp);
    otp
}

fn derive_key(
    own: &ApprovalKeypair,
    peer_pub: &[u8; 32],
    otp: &[u8; OTP_LEN],
) -> Result<Zeroizing<[u8; 32]>, CryptoError> {
    let dh = own.kp.diffie_hellman(&KeyAgreementPublicKey(*peer_pub));
    // A low-order peer key gives an all-zero, attacker-known shared secret.
    if !dh.was_contributory() {
        return Err(CryptoError::InvalidKey);
    }
    Ok(Zeroizing::new(hkdf::<32>(
        Some(otp),
        dh.as_bytes(),
        KDF_INFO,
    )?))
}

fn payload_aad(
    approval_id: &[u8; APPROVAL_ID_LEN],
    user_id: u64,
    new_device_pub: &[u8; 32],
    approver_pub: &[u8; 32],
) -> [u8; AAD_LEN] {
    let mut aad = [0u8; AAD_LEN];
    let mut at = 0;
    for part in [
        AAD_PREFIX,
        &approval_id[..],
        &user_id.to_be_bytes(),
        &new_device_pub[..],
        &approver_pub[..],
    ] {
        aad[at..at + part.len()].copy_from_slice(part);
        at += part.len();
    }
    aad
}

/// Approving device: encrypts `account_keys` for the new device.
pub fn approval_seal(
    approver: &ApprovalKeypair,
    new_device_pub: &[u8; 32],
    otp: &[u8; OTP_LEN],
    approval_id: &[u8; APPROVAL_ID_LEN],
    user_id: u64,
    account_keys: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    AccountKeys::from_bytes(account_keys)?;
    let key = derive_key(approver, new_device_pub, otp)?;
    let aad = payload_aad(approval_id, user_id, new_device_pub, &approver.public());
    let nonce = random_nonce();
    let ct = aead_encrypt(&key, &nonce, account_keys, &aad)?;
    let mut out = Vec::with_capacity(NONCE_LEN + ct.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// New device: decrypts the payload; returns bytes only if they are valid account keys.
pub fn approval_open(
    new_device: &ApprovalKeypair,
    approver_pub: &[u8; 32],
    otp: &[u8; OTP_LEN],
    approval_id: &[u8; APPROVAL_ID_LEN],
    user_id: u64,
    payload: &[u8],
) -> Result<Zeroizing<Vec<u8>>, CryptoError> {
    if payload.len() < NONCE_LEN + TAG_LEN {
        return Err(CryptoError::InvalidCiphertext);
    }
    let (nonce, ct) = payload.split_at(NONCE_LEN);
    let nonce: &[u8; NONCE_LEN] = nonce
        .try_into()
        .map_err(|_| CryptoError::InvalidCiphertext)?;
    let key = derive_key(new_device, approver_pub, otp)?;
    let aad = payload_aad(approval_id, user_id, &new_device.public(), approver_pub);
    let plaintext = Zeroizing::new(aead_decrypt(&key, nonce, ct, &aad)?);
    AccountKeys::from_bytes(&plaintext)?;
    Ok(plaintext)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::account_keys::AccountKeys;
    use proptest::prelude::*;

    const USER: u64 = 42;
    const ID: [u8; APPROVAL_ID_LEN] = [7u8; APPROVAL_ID_LEN];

    fn account_keys() -> Vec<u8> {
        AccountKeys {
            identity_secret: [3u8; 64],
            ring: vec![(1, [1u8; 32])],
        }
        .to_bytes()
        .to_vec()
    }

    struct Setup {
        new_device: ApprovalKeypair,
        approver: ApprovalKeypair,
        otp: [u8; OTP_LEN],
        payload: Vec<u8>,
    }

    fn sealed() -> Setup {
        let new_device = ApprovalKeypair::generate();
        let approver = ApprovalKeypair::generate();
        let otp = generate_otp();
        let payload = approval_seal(
            &approver,
            &new_device.public(),
            &otp,
            &ID,
            USER,
            &account_keys(),
        )
        .unwrap();
        Setup {
            new_device,
            approver,
            otp,
            payload,
        }
    }

    #[test]
    fn seal_open_round_trip() {
        let s = sealed();
        let opened = approval_open(
            &s.new_device,
            &s.approver.public(),
            &s.otp,
            &ID,
            USER,
            &s.payload,
        )
        .unwrap();
        assert_eq!(&opened[..], &account_keys()[..]);
    }

    #[test]
    fn open_rejects_wrong_otp() {
        let s = sealed();
        let mut otp = s.otp;
        otp[0] ^= 1;
        assert!(
            approval_open(
                &s.new_device,
                &s.approver.public(),
                &otp,
                &ID,
                USER,
                &s.payload
            )
            .is_err()
        );
    }

    #[test]
    fn open_rejects_other_approval_id() {
        let s = sealed();
        let other = [8u8; APPROVAL_ID_LEN];
        assert!(
            approval_open(
                &s.new_device,
                &s.approver.public(),
                &s.otp,
                &other,
                USER,
                &s.payload
            )
            .is_err()
        );
    }

    #[test]
    fn open_rejects_other_user_id() {
        let s = sealed();
        assert!(
            approval_open(
                &s.new_device,
                &s.approver.public(),
                &s.otp,
                &ID,
                USER + 1,
                &s.payload
            )
            .is_err()
        );
    }

    #[test]
    fn open_rejects_swapped_public_keys() {
        let s = sealed();
        let third = ApprovalKeypair::generate();
        assert!(
            approval_open(
                &s.new_device,
                &third.public(),
                &s.otp,
                &ID,
                USER,
                &s.payload
            )
            .is_err()
        );
    }

    #[test]
    fn open_rejects_flipped_byte() {
        let s = sealed();
        for i in [0, NONCE_LEN, s.payload.len() - 1] {
            let mut p = s.payload.clone();
            p[i] ^= 1;
            assert!(
                approval_open(&s.new_device, &s.approver.public(), &s.otp, &ID, USER, &p).is_err()
            );
        }
    }

    #[test]
    fn open_rejects_truncated() {
        let s = sealed();
        for len in [0, NONCE_LEN, NONCE_LEN + 15] {
            assert!(
                approval_open(
                    &s.new_device,
                    &s.approver.public(),
                    &s.otp,
                    &ID,
                    USER,
                    &s.payload[..len]
                )
                .is_err()
            );
        }
    }

    #[test]
    fn seal_rejects_invalid_account_keys() {
        let new_device = ApprovalKeypair::generate();
        let approver = ApprovalKeypair::generate();
        let otp = generate_otp();
        let mut bad = account_keys();
        bad[0] = 9;
        assert!(matches!(
            approval_seal(&approver, &new_device.public(), &otp, &ID, USER, &bad),
            Err(CryptoError::InvalidAccountKeys)
        ));
    }

    #[test]
    fn open_rejects_payload_that_is_not_account_keys() {
        // An approver that bypasses approval_seal's check still cannot make the new
        // device import garbage.
        let new_device = ApprovalKeypair::generate();
        let approver = ApprovalKeypair::generate();
        let otp = generate_otp();
        let key = derive_key(&approver, &new_device.public(), &otp).unwrap();
        let aad = payload_aad(&ID, USER, &new_device.public(), &approver.public());
        let nonce = random_nonce();
        let mut payload = nonce.to_vec();
        payload.extend(aead_encrypt(&key, &nonce, b"not account keys", &aad).unwrap());
        assert!(matches!(
            approval_open(&new_device, &approver.public(), &otp, &ID, USER, &payload),
            Err(CryptoError::InvalidAccountKeys)
        ));
    }

    #[test]
    fn rejects_low_order_point() {
        let approver = ApprovalKeypair::generate();
        let otp = generate_otp();
        assert!(matches!(
            approval_seal(&approver, &[0u8; 32], &otp, &ID, USER, &account_keys()),
            Err(CryptoError::InvalidKey)
        ));
    }

    #[test]
    fn keypair_bytes_round_trip() {
        let kp = ApprovalKeypair::generate();
        let restored = ApprovalKeypair::from_bytes(&kp.to_bytes()[..]).unwrap();
        assert_eq!(restored.public(), kp.public());
        assert!(ApprovalKeypair::from_bytes(&[0u8; 63]).is_err());
        // public half that does not match the secret
        let mut b = *kp.to_bytes();
        b[63] ^= 1;
        assert!(ApprovalKeypair::from_bytes(&b).is_err());
    }

    proptest! {
        #[test]
        fn open_never_panics_on_arbitrary_bytes(d in proptest::collection::vec(any::<u8>(), 0..512)) {
            let kp = ApprovalKeypair::generate();
            let peer = ApprovalKeypair::generate();
            let _ = approval_open(&kp, &peer.public(), &[0u8; OTP_LEN], &ID, USER, &d);
        }
    }
}
