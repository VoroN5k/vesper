//! Account key payload (M2 design §6, §8): what the Recovery blob protects and what
//! an approving device hands to a new one.
//!
//! ```text
//! 0x01 || identity_secret(64) || ring_count(2 BE) || [hk_version(4 BE) || hk(32)] × n
//! ```
//!
//! `identity_secret` = Ed25519 seed(32) || X25519 secret(32). History-key versions are
//! ≥ 1 and unique; the highest version is used for new messages.

use zeroize::{Zeroize, Zeroizing};

use crate::{error::CryptoError, utils::ByteParser};

pub const MAX_RING: usize = 64;
pub const IDENTITY_SECRET_LEN: usize = 64;

const FORMAT_VERSION: u8 = 1;
const ENTRY_LEN: usize = 4 + 32;

/// Identity secret plus the history-key ring. All secrets are wiped on drop.
pub struct AccountKeys {
    pub identity_secret: [u8; IDENTITY_SECRET_LEN],
    pub ring: Vec<(u32, [u8; 32])>,
}

impl Drop for AccountKeys {
    fn drop(&mut self) {
        self.identity_secret.zeroize();
        for (_, hk) in self.ring.iter_mut() {
            hk.zeroize();
        }
    }
}

impl AccountKeys {
    pub fn to_bytes(&self) -> Zeroizing<Vec<u8>> {
        let mut out = Zeroizing::new(Vec::with_capacity(
            1 + IDENTITY_SECRET_LEN + 2 + self.ring.len() * ENTRY_LEN,
        ));
        out.push(FORMAT_VERSION);
        out.extend_from_slice(&self.identity_secret);
        // Rings longer than u16 are rejected by from_bytes anyway (MAX_RING).
        out.extend_from_slice(&(self.ring.len().min(u16::MAX as usize) as u16).to_be_bytes());
        for (version, hk) in &self.ring {
            out.extend_from_slice(&version.to_be_bytes());
            out.extend_from_slice(hk);
        }
        out
    }

    pub fn from_bytes(data: &[u8]) -> Result<Self, CryptoError> {
        let bad = |_| CryptoError::InvalidAccountKeys;
        let mut p = ByteParser::new(data);
        if p.read_u8().map_err(bad)? != FORMAT_VERSION {
            return Err(CryptoError::InvalidAccountKeys);
        }
        let mut keys = AccountKeys {
            identity_secret: p.read_fixed::<IDENTITY_SECRET_LEN>().map_err(bad)?,
            ring: Vec::new(),
        };
        let count = p.read_u16().map_err(bad)? as usize;
        if count == 0 || count > MAX_RING {
            return Err(CryptoError::InvalidAccountKeys);
        }
        keys.ring.reserve_exact(count);
        for _ in 0..count {
            let version = p.read_u32().map_err(bad)?;
            let hk = p.read_fixed::<32>().map_err(bad)?;
            if version == 0 || keys.ring.iter().any(|(v, _)| *v == version) {
                return Err(CryptoError::InvalidAccountKeys);
            }
            keys.ring.push((version, hk));
        }
        if !p.is_empty() {
            return Err(CryptoError::InvalidAccountKeys);
        }
        Ok(keys)
    }

    /// The history key used for new messages: the highest version in the ring.
    pub fn current(&self) -> Option<(u32, &[u8; 32])> {
        self.ring
            .iter()
            .max_by_key(|(v, _)| *v)
            .map(|(v, hk)| (*v, hk))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::device_approval::{ApprovalKeypair, approval_open, approval_seal, generate_otp};
    use crate::error::CryptoError;
    use proptest::prelude::*;

    fn sample() -> AccountKeys {
        AccountKeys {
            identity_secret: [3u8; 64],
            ring: vec![(1, [1u8; 32]), (2, [2u8; 32])],
        }
    }

    #[test]
    fn roundtrip_and_current() {
        let k = AccountKeys::from_bytes(&sample().to_bytes()).unwrap();
        assert_eq!(k.identity_secret, [3u8; 64]);
        assert_eq!(k.ring, sample().ring);
        let (v, hk) = k.current().unwrap();
        assert_eq!(v, 2);
        assert_eq!(hk, &[2u8; 32]);
    }

    #[test]
    fn layout_is_fixed() {
        let b = sample().to_bytes();
        assert_eq!(b[0], 1);
        assert_eq!(&b[1..65], &[3u8; 64]);
        assert_eq!(&b[65..67], &2u16.to_be_bytes());
        assert_eq!(&b[67..71], &1u32.to_be_bytes());
        assert_eq!(b.len(), 1 + 64 + 2 + 2 * 36);
    }

    #[test]
    fn rejects_bad_rings() {
        let bad_rings = [
            vec![],
            vec![(0, [0u8; 32])],
            vec![(1, [0u8; 32]), (1, [1u8; 32])],
        ];
        for ring in bad_rings {
            let mut k = sample();
            k.ring = ring;
            assert!(matches!(
                AccountKeys::from_bytes(&k.to_bytes()),
                Err(CryptoError::InvalidAccountKeys)
            ));
        }
    }

    #[test]
    fn rejects_trailing_bytes_and_wrong_version() {
        let mut b = sample().to_bytes().to_vec();
        b.push(0);
        assert!(AccountKeys::from_bytes(&b).is_err());
        let mut b = sample().to_bytes().to_vec();
        b[0] = 2;
        assert!(AccountKeys::from_bytes(&b).is_err());
        assert!(AccountKeys::from_bytes(&sample().to_bytes()[..100]).is_err());
    }

    #[test]
    fn rejects_count_above_limit_before_reading_entries() {
        let mut b = vec![1u8];
        b.extend_from_slice(&[0u8; 64]);
        b.extend_from_slice(&((MAX_RING as u16) + 1).to_be_bytes());
        assert!(matches!(
            AccountKeys::from_bytes(&b),
            Err(CryptoError::InvalidAccountKeys)
        ));
    }

    #[test]
    fn survives_device_approval() {
        let otp = generate_otp();
        let new_device = ApprovalKeypair::generate();
        let approver = ApprovalKeypair::generate();
        let id = [1u8; 16];
        let sealed = approval_seal(
            &approver,
            &new_device.public(),
            &otp,
            &id,
            5,
            &sample().to_bytes(),
        )
        .unwrap();
        let opened = approval_open(&new_device, &approver.public(), &otp, &id, 5, &sealed).unwrap();
        assert_eq!(
            AccountKeys::from_bytes(&opened).unwrap().ring,
            sample().ring
        );
    }

    proptest! {
        #[test]
        fn arbitrary_bytes_never_panic(d in proptest::collection::vec(any::<u8>(), 0..4096)) {
            let _ = AccountKeys::from_bytes(&d);
        }
    }
}
