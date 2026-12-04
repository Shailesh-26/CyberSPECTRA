"""Password hashing and random tokens."""

import hashlib
import hmac
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# Argon2id with the library's recommended settings. The salt is random per password and stored in the hash.
_hasher = PasswordHasher()

# Used when an email does not exist, so a failed login takes the same time either way.
_DUMMY_HASH = _hasher.hash("timing-equaliser-not-a-real-password")

COMMON_PASSWORDS = {
    "password", "password1", "password123", "passw0rd", "123456789", "1234567890", "12345678910",
    "qwertyuiop", "qwerty123", "iloveyou", "admin12345", "welcome123", "letmein123", "abcdefghij",
    "cyberspectra", "changeme123", "p@ssw0rd123", "india12345", "football123",
}


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_problem(password: str, email: str | None = None) -> str | None:
    """Returns a message if the password is too weak, otherwise None."""
    if len(password) < 10:
        return "Use at least 10 characters."
    if len(password) > 128:
        return "Use at most 128 characters."
    if len(set(password)) < 4:
        return "Use a mix of different characters."
    if password.lower() in COMMON_PASSWORDS:
        return "This password is too common. Choose another."
    local = email.split("@")[0].lower() if email else ""
    # Only meaningful for real names: a one-letter email name would block almost every password.
    if len(local) >= 4 and local in password.lower():
        return "Do not include your email name in the password."
    return None


def new_token() -> str:
    """A 256-bit random token, safe to put in a cookie."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Session tokens are stored hashed, so a database leak does not reveal live sessions."""
    return hashlib.sha256(token.encode()).hexdigest()


def tokens_match(a: str | None, b: str | None) -> bool:
    return bool(a) and bool(b) and hmac.compare_digest(a, b)
