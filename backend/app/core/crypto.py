"""Encryption for small secrets stored in the database (for example MFA secrets).

Passwords are hashed (one way). MFA secrets must be readable again to check codes, so they are
encrypted with a key derived from SECRET_KEY. A database leak alone does not reveal them.
"""

import base64
import hashlib
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


@lru_cache
def _fernet() -> Fernet:
    secret = get_settings().secret_key
    if not secret or len(secret) < 32:
        raise RuntimeError(
            "SECRET_KEY is missing or too short in backend/.env. Generate one with: "
            'python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest())
    return Fernet(key)


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(value: str) -> str | None:
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken:
        return None
