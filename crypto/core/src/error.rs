use thiserror::Error;

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("invalid key material")]
    InvalidKey,

    #[error("signature verification failed")]
    SignatureVerification,

    #[error("AEAD decryption failed")]
    DecryptionFailed,

    #[error("key derivation failed")]
    KeyDerivation,

    #[error("invalid ciphertext length")]
    InvalidCiphertext,

    #[error("too many skipped messages: possible DoS")]
    SkipLimitExceeded,

    #[error("invalid account key payload")]
    InvalidAccountKeys,

    #[error("invalid recovery key")]
    InvalidRecoveryKey,
}
