"""Clean user-typed text the same way everywhere, before it is validated or saved."""

import re
import unicodedata

_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACES = re.compile(r"\s+")


def clean_text(value: str) -> str:
    """Unicode-normalise, drop control characters, trim, and collapse repeated spaces."""
    value = unicodedata.normalize("NFC", value)
    value = _CONTROL.sub("", value)
    return _SPACES.sub(" ", value).strip()


def clean_email(value: str) -> str:
    return clean_text(value).lower()
