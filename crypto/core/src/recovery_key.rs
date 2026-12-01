//! Recovery Key and Recovery blob (M2 design §6, §8).
//!
//! The Recovery Key is 128 random bits shown to the user as 28 Crockford base32
//! characters in 7 groups of 4: 26 characters carry the key (plus 2 zero padding
//! bits), the last 2 carry a CRC-10 (0x233) of those 130 bits, which catches every
//! single-character typo and every swap of two neighbouring characters before any
//! network call.
//!
//! ```text
//! blob = nonce(12) || AES-256-GCM(K_rk, AccountKeys bytes, aad = "vesper-rk1" || user_id(8 BE))
//! K_rk = HKDF-SHA256(salt = "vesper-rk1-salt", ikm = key(16), info = "vesper-rk1-wrap")
//! ```
//!
//! No Argon2id: with 128 bits of entropy a slow KDF adds nothing. The `"rk1:"` prefix
//! and base64 are added by the client.

use rand_core::{OsRng, RngCore};
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::{
    account_keys::AccountKeys,
    error::CryptoError,
    utils::{NONCE_LEN, aead_decrypt, aead_encrypt, hkdf, random_nonce},
};

pub const RECOVERY_KEY_LEN: usize = 16;

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const DATA_CHARS: usize = 26;
const CHECK_CHARS: usize = 2;
const TOTAL_CHARS: usize = DATA_CHARS + CHECK_CHARS;
/// UTF-8 bytes; generous for pasted forms (NBSP + em dash + NBSP between groups is 70).
const MAX_INPUT_LEN: usize = 256;

const KDF_SALT: &[u8] = b"vesper-rk1-salt";
const KDF_INFO: &[u8] = b"vesper-rk1-wrap";
const BLOB_AAD_PREFIX: &[u8] = b"vesper-rk1";
const TAG_LEN: usize = 16;

/// 128-bit Recovery Key; wiped on drop.
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct RecoveryKey(pub(crate) [u8; RECOVERY_KEY_LEN]);

/// CRC-10 (polynomial x^10+x^9+x^5+x^4+x+1, 0x233; init 0, no final xor) over the
/// 130 data bits, MSB first. The 26 data symbols plus these 10 bits form one CRC
/// codeword, so every error burst of up to 10 bits is detected: every single-symbol
/// substitution (5 bits) and every swap of two adjacent symbols (10 bits).
fn check_bits(data_symbols: &[u8]) -> u16 {
    const POLY: u16 = 0x233;
    let mut reg: u16 = 0;
    for &s in data_symbols {
        for bit in (0..5).rev() {
            let feedback = ((reg >> 9) & 1) ^ u16::from((s >> bit) & 1);
            reg = (reg << 1) & 0x3FF;
            if feedback == 1 {
                reg ^= POLY;
            }
        }
    }
    reg
}

/// Characters ignored between symbols: whitespace (incl. NBSP), dashes, minus sign,
/// zero-width space and BOM, as they appear in pasted or retyped keys.
fn is_separator(c: char) -> bool {
    c.is_whitespace()
        || c == '-'
        || ('\u{2010}'..='\u{2015}').contains(&c)
        || matches!(c, '\u{2212}' | '\u{200B}' | '\u{FEFF}')
}

/// Cyrillic letters that look like Latin ones (Ukrainian keyboard layout); the CRC still
/// catches any real mistake.
fn fold_cyrillic(c: char) -> char {
    match c {
        'А' | 'а' => 'A',
        'В' | 'в' => 'B',
        'Е' | 'е' => 'E',
        'К' | 'к' => 'K',
        'М' | 'м' => 'M',
        'Н' | 'н' => 'H',
        'О' | 'о' => '0',
        'Р' | 'р' => 'P',
        'С' | 'с' => 'C',
        'Т' | 'т' => 'T',
        'Х' | 'х' => 'X',
        other => other,
    }
}

fn symbol_value(c: char) -> Option<u8> {
    let c = match fold_cyrillic(c).to_ascii_uppercase() {
        'O' => '0',
        'I' | 'L' => '1',
        other => other,
    };
    if !c.is_ascii() {
        return None;
    }
    ALPHABET.iter().position(|&a| a == c as u8).map(|i| i as u8)
}

impl RecoveryKey {
    pub fn generate() -> Self {
        let mut key = [0u8; RECOVERY_KEY_LEN];
        OsRng.fill_bytes(&mut key);
        Self(key)
    }

    /// Display form: `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`.
    pub fn to_display(&self) -> Zeroizing<String> {
        let mut value = u128::from_be_bytes(self.0);
        let mut symbols = Zeroizing::new([0u8; TOTAL_CHARS]);
        // Characters 0..25 carry the top 125 bits, character 25 the last 3 bits + 2 zero bits.
        for (i, s) in symbols.iter_mut().take(DATA_CHARS - 1).enumerate() {
            *s = ((value >> (123 - 5 * i)) & 31) as u8;
        }
        symbols[DATA_CHARS - 1] = ((value & 0b111) << 2) as u8;
        let check = check_bits(&symbols[..DATA_CHARS]);
        symbols[DATA_CHARS] = ((check >> 5) & 31) as u8;
        symbols[DATA_CHARS + 1] = (check & 31) as u8;
        value.zeroize();

        let mut out = Zeroizing::new(String::with_capacity(TOTAL_CHARS + 6));
        for (i, &s) in symbols.iter().enumerate() {
            if i > 0 && i % 4 == 0 {
                out.push('-');
            }
            out.push(ALPHABET[s as usize] as char);
        }
        out
    }

    /// Parses user input: ignores spaces and dashes and case, folds O→0 and I/L→1.
    pub fn parse(input: &str) -> Result<Self, CryptoError> {
        if input.len() > MAX_INPUT_LEN {
            return Err(CryptoError::InvalidRecoveryKey);
        }
        let mut symbols = Zeroizing::new([0u8; TOTAL_CHARS]);
        let mut n = 0usize;
        for c in input.chars().filter(|c| !is_separator(*c)) {
            if n == TOTAL_CHARS {
                return Err(CryptoError::InvalidRecoveryKey);
            }
            symbols[n] = symbol_value(c).ok_or(CryptoError::InvalidRecoveryKey)?;
            n += 1;
        }
        if n != TOTAL_CHARS {
            return Err(CryptoError::InvalidRecoveryKey);
        }
        let last = symbols[DATA_CHARS - 1];
        if last & 0b11 != 0 {
            return Err(CryptoError::InvalidRecoveryKey);
        }
        let mut value: u128 = 0;
        for &s in symbols.iter().take(DATA_CHARS - 1) {
            value = (value << 5) | u128::from(s);
        }
        value = (value << 3) | u128::from(last >> 2);
        let key = Self(value.to_be_bytes());
        value.zeroize();

        let check = (u16::from(symbols[DATA_CHARS]) << 5) | u16::from(symbols[DATA_CHARS + 1]);
        if check != check_bits(&symbols[..DATA_CHARS]) {
            return Err(CryptoError::InvalidRecoveryKey);
        }
        Ok(key)
    }
}

/// Shows 16 arbitrary bytes (e.g. a device-approval OTP) in the Recovery Key format, so
/// typing them gets the same checksum and forgiving input rules.
pub fn encode_code(bytes: &[u8; RECOVERY_KEY_LEN]) -> Zeroizing<String> {
    RecoveryKey(*bytes).to_display()
}

/// Parses a code from [`encode_code`] with the rules of [`RecoveryKey::parse`].
pub fn decode_code(input: &str) -> Result<Zeroizing<[u8; RECOVERY_KEY_LEN]>, CryptoError> {
    let key = RecoveryKey::parse(input)?;
    Ok(Zeroizing::new(key.0))
}

fn wrapping_key(rk: &RecoveryKey) -> Result<Zeroizing<[u8; 32]>, CryptoError> {
    Ok(Zeroizing::new(hkdf::<32>(Some(KDF_SALT), &rk.0, KDF_INFO)?))
}

fn blob_aad(user_id: u64) -> [u8; BLOB_AAD_PREFIX.len() + 8] {
    let mut aad = [0u8; BLOB_AAD_PREFIX.len() + 8];
    aad[..BLOB_AAD_PREFIX.len()].copy_from_slice(BLOB_AAD_PREFIX);
    aad[BLOB_AAD_PREFIX.len()..].copy_from_slice(&user_id.to_be_bytes());
    aad
}

/// Encrypts the account keys under the Recovery Key, bound to `user_id`.
pub fn seal_recovery_blob(
    rk: &RecoveryKey,
    user_id: u64,
    keys: &AccountKeys,
) -> Result<Vec<u8>, CryptoError> {
    let k = wrapping_key(rk)?;
    let nonce = random_nonce();
    let ct = aead_encrypt(&k, &nonce, &keys.to_bytes(), &blob_aad(user_id))?;
    let mut out = Vec::with_capacity(NONCE_LEN + ct.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// Opens a blob from [`seal_recovery_blob`]; fails for another user, key or any change.
pub fn open_recovery_blob(
    rk: &RecoveryKey,
    user_id: u64,
    blob: &[u8],
) -> Result<AccountKeys, CryptoError> {
    if blob.len() < NONCE_LEN + TAG_LEN {
        return Err(CryptoError::InvalidCiphertext);
    }
    let (nonce, ct) = blob.split_at(NONCE_LEN);
    let nonce: &[u8; NONCE_LEN] = nonce
        .try_into()
        .map_err(|_| CryptoError::InvalidCiphertext)?;
    let k = wrapping_key(rk)?;
    let plaintext = Zeroizing::new(aead_decrypt(&k, nonce, ct, &blob_aad(user_id))?);
    AccountKeys::from_bytes(&plaintext)
}

/// K_rk for an all-zero key, cross-checked with Python's hmac/hashlib (RFC 5869 HKDF).
#[cfg(test)]
const KAT_K_RK_ZERO: &str = "fd2859f395daeeb56a37d3c313c9be211c991dfb77dc31fcd527cdfc96d391d4";

#[cfg(test)]
mod tests {
    use super::*;
    use crate::account_keys::AccountKeys;
    use crate::error::CryptoError;
    use proptest::prelude::*;

    fn sample() -> AccountKeys {
        AccountKeys {
            identity_secret: [3u8; 64],
            ring: vec![(1, [1u8; 32])],
        }
    }

    #[test]
    fn code_round_trip() {
        let bytes = [0xA5u8; 16];
        let code = encode_code(&bytes);
        assert_eq!(code.len(), 34);
        assert_eq!(*decode_code(&code.to_lowercase()).unwrap(), bytes);
    }

    #[test]
    fn decode_code_rejects_typo() {
        let mut code = encode_code(&[0x5Au8; 16]).to_string();
        let c = if code.starts_with('Z') { "Y" } else { "Z" };
        code.replace_range(0..1, c);
        assert!(matches!(
            decode_code(&code),
            Err(CryptoError::InvalidRecoveryKey)
        ));
    }

    #[test]
    fn display_shape() {
        let s = RecoveryKey::generate().to_display();
        assert_eq!(s.len(), 34);
        let groups: Vec<&str> = s.split('-').collect();
        assert_eq!(groups.len(), 7);
        assert!(groups.iter().all(|g| g.len() == 4));
        assert!(s.chars().all(|c| c == '-' || ALPHABET.contains(&(c as u8))));
    }

    #[test]
    fn parse_roundtrip_and_forgiving_input() {
        let rk = RecoveryKey::generate();
        let s = rk.to_display().to_string();
        let variants = [
            s.clone(),
            s.to_lowercase(),
            s.replace('-', ""),
            s.replace('-', " "),
            s.replace('0', "O").replace('1', "I"),
            s.replace('1', "l"),
        ];
        for variant in variants {
            assert_eq!(RecoveryKey::parse(&variant).unwrap().0, rk.0, "{variant}");
        }
    }

    #[test]
    fn parse_accepts_pasted_whitespace_and_dashes() {
        let rk = RecoveryKey::generate();
        let s = rk.to_display().to_string();
        let variants = [
            format!("\t{s}\n"),
            s.replace('-', "\u{2013}"), // en dash
            s.replace('-', "\u{2014}"), // em dash
            s.replace('-', "\u{00A0}"), // no-break space
            s.replace('-', "\r\n"),
        ];
        for v in variants {
            assert_eq!(RecoveryKey::parse(&v).unwrap().0, rk.0, "{v:?}");
        }
    }

    #[test]
    fn parse_accepts_long_pasted_forms_and_cyrillic_lookalikes() {
        let rk = RecoveryKey([0x5A; 16]);
        let s = rk.to_display().to_string();
        // NBSP + em dash + NBSP between groups: 28 + 6 × 7 = 70 UTF-8 bytes.
        let spaced = s.replace('-', "\u{00A0}\u{2014}\u{00A0}");
        assert!(spaced.len() > 64);
        assert_eq!(RecoveryKey::parse(&spaced).unwrap().0, rk.0);
        // Zero-width space, BOM and minus sign as separators.
        let odd = format!(
            "\u{FEFF}{}",
            s.replacen('-', "\u{200B}", 3).replace('-', "\u{2212}")
        );
        assert_eq!(RecoveryKey::parse(&odd).unwrap().0, rk.0);
        // A Ukrainian keyboard layout: Cyrillic look-alikes of A B E K M H O P C T X.
        let cyr: String = s
            .chars()
            .map(|c| match c {
                'A' => 'А',
                'B' => 'В',
                'E' => 'е',
                'K' => 'К',
                'M' => 'м',
                'H' => 'Н',
                'P' => 'р',
                'C' => 'С',
                'T' => 'т',
                'X' => 'х',
                '0' => 'О',
                other => other,
            })
            .collect();
        assert_eq!(RecoveryKey::parse(&cyr).unwrap().0, rk.0);
        // Still bounded: a huge input is rejected without work.
        assert!(RecoveryKey::parse(&"\u{00A0}".repeat(1000)).is_err());
    }

    #[test]
    fn one_wrong_char_is_caught() {
        // Fixed key: a 10-bit checksum misses ~1 in 1024 random typos, so a random key
        // would make this test flaky. Positions: first data char and last check char.
        let s = RecoveryKey([7u8; 16]).to_display().to_string();
        for pos in [0, s.len() - 1] {
            let mut c: Vec<char> = s.chars().collect();
            c[pos] = if c[pos] == 'A' { 'B' } else { 'A' };
            let typo: String = c.into_iter().collect();
            assert!(matches!(
                RecoveryKey::parse(&typo),
                Err(CryptoError::InvalidRecoveryKey)
            ));
        }
    }

    /// Deterministic pseudo-random keys, so the exhaustive typo tests are reproducible.
    fn test_keys(n: usize) -> Vec<RecoveryKey> {
        let mut x: u64 = 0x9E37_79B9_7F4A_7C15;
        (0..n)
            .map(|_| {
                let mut k = [0u8; 16];
                for b in k.iter_mut() {
                    x ^= x << 13;
                    x ^= x >> 7;
                    x ^= x << 17;
                    *b = (x >> 24) as u8;
                }
                RecoveryKey(k)
            })
            .collect()
    }

    fn symbols(rk: &RecoveryKey) -> Vec<u8> {
        rk.to_display().bytes().filter(|b| *b != b'-').collect()
    }

    #[test]
    fn known_answer_display() {
        // Cross-checked with an independent Python implementation of the encoding + CRC-10.
        assert_eq!(
            RecoveryKey([0xFF; 16]).to_display().as_str(),
            "ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZW2T"
        );
        assert_eq!(
            RecoveryKey([0; 16]).to_display().as_str(),
            "0000-0000-0000-0000-0000-0000-0000"
        );
    }

    #[test]
    fn every_single_symbol_substitution_is_caught() {
        // Spec §6: typos are caught by the checksum before any network call.
        for rk in test_keys(300) {
            let s = symbols(&rk);
            for pos in 0..s.len() {
                for &sym in ALPHABET.iter().filter(|&&a| a != s[pos]) {
                    let mut t = s.clone();
                    t[pos] = sym;
                    let typo = String::from_utf8(t).unwrap();
                    assert!(
                        RecoveryKey::parse(&typo).is_err(),
                        "missed typo at {pos}: {typo}"
                    );
                }
            }
        }
    }

    #[test]
    fn every_adjacent_transposition_is_caught() {
        for rk in test_keys(300) {
            let s = symbols(&rk);
            for pos in 0..s.len() - 1 {
                if s[pos] == s[pos + 1] {
                    continue;
                }
                let mut t = s.clone();
                t.swap(pos, pos + 1);
                let typo = String::from_utf8(t).unwrap();
                assert!(
                    RecoveryKey::parse(&typo).is_err(),
                    "missed swap at {pos}: {typo}"
                );
            }
        }
    }

    #[test]
    fn rejects_garbage() {
        let long = "A".repeat(10_000);
        let u28 = "U".repeat(28);
        for bad in ["", "ABCD", u28.as_str(), long.as_str(), "ÄÄÄÄ-ÄÄÄÄ"] {
            assert!(RecoveryKey::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn rejects_nonzero_padding_bits() {
        // 26th char carries 3 data bits + 2 padding bits; '1' = 0b00001 sets a padding bit.
        let s: String = RecoveryKey([0u8; 16]).to_display().replace('-', "");
        let mut c: Vec<char> = s.chars().collect();
        c[25] = '1';
        assert!(RecoveryKey::parse(&c.into_iter().collect::<String>()).is_err());
    }

    #[test]
    fn blob_roundtrip() {
        let rk = RecoveryKey::generate();
        let blob = seal_recovery_blob(&rk, 42, &sample()).unwrap();
        let keys = open_recovery_blob(&rk, 42, &blob).unwrap();
        assert_eq!(keys.identity_secret, [3u8; 64]);
        assert_eq!(keys.ring, sample().ring);
    }

    #[test]
    fn blob_rejects_other_user_wrong_key_and_tampering() {
        let rk = RecoveryKey::generate();
        let blob = seal_recovery_blob(&rk, 42, &sample()).unwrap();
        assert!(open_recovery_blob(&rk, 43, &blob).is_err());
        assert!(open_recovery_blob(&RecoveryKey::generate(), 42, &blob).is_err());
        let mut t = blob.clone();
        t[20] ^= 1;
        assert!(open_recovery_blob(&rk, 42, &t).is_err());
        assert!(matches!(
            open_recovery_blob(&rk, 42, &blob[..27]),
            Err(CryptoError::InvalidCiphertext)
        ));
    }

    #[test]
    fn known_answer_kdf() {
        // Pins salt and info strings: changing them breaks every stored Recovery blob.
        let k = wrapping_key(&RecoveryKey([0u8; 16])).unwrap();
        assert_eq!(hex(&*k), KAT_K_RK_ZERO);
    }

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    proptest! {
        #[test]
        fn parse_never_panics(s in "\\PC{0,80}") {
            let _ = RecoveryKey::parse(&s);
        }

        #[test]
        fn open_never_panics(d in proptest::collection::vec(any::<u8>(), 0..512)) {
            let _ = open_recovery_blob(&RecoveryKey([0u8; 16]), 1, &d);
        }
    }
}
