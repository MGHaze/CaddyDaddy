use anyhow::{Context, Result};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand::RngCore;
use sha2::{Digest, Sha256};

pub const SESSION_COOKIE_NAME: &str = "caddydaddy_session";
pub const SESSION_TTL_DAYS: i64 = 30;

pub fn hash_password(password: &str) -> Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    let hash = argon2
        .hash_password(password.as_bytes(), &salt)
        .map_err(|e| anyhow::anyhow!("failed to hash password: {e}"))?
        .to_string();
    Ok(hash)
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let parsed = match PasswordHash::new(hash) {
        Ok(h) => h,
        Err(_) => return false,
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn generate_session_token() -> Result<(String, String)> {
    let mut bytes = [0u8; 32];
    rand::thread_rng()
        .try_fill_bytes(&mut bytes)
        .context("failed to generate random session token")?;
    let raw = hex::encode(bytes);
    let hashed = hash_token(&raw);
    Ok((raw, hashed))
}

pub fn hash_token(raw: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw.as_bytes());
    hex::encode(hasher.finalize())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_hash_and_verify() {
        let hash = hash_password("super-secret-123").unwrap();
        assert!(verify_password("super-secret-123", &hash));
        assert!(!verify_password("wrong-password", &hash));
    }

    #[test]
    fn token_hashing_is_deterministic() {
        let (raw, hashed) = generate_session_token().unwrap();
        assert_eq!(raw.len(), 64);
        assert_eq!(hash_token(&raw), hashed);
    }
}
