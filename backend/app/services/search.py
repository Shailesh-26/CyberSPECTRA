"""Search conditions shared by every list: substring match, plus typo tolerance when pg_trgm is available.

"Kerberoastng" still finds "Kerberoasting pattern": word_similarity compares the search with the closest run of
words in the text. Wildcards in the search are escaped, so "%" means a literal percent sign. When the database
has no pg_trgm (a server that refused the extension), only the substring match is used.
"""

from functools import lru_cache

from sqlalchemy import func, or_, text
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

TYPO_THRESHOLD = 0.5  # word_similarity from 0 to 1; 0.5 tolerates about one wrong letter in a 6 to 8 letter word


def like_pattern(term: str | None) -> str | None:
    if not term or not term.strip():
        return None
    cleaned = term.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{cleaned}%"


@lru_cache(maxsize=1)
def _has_trgm(url: str) -> bool:
    from app.db.session import engine

    with engine.connect() as connection:
        return bool(connection.execute(text("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'")).scalar())


def has_trgm(db: Session) -> bool:
    return _has_trgm(str(db.get_bind().url))


def matches(db: Session, term: str | None, *columns, fuzzy: tuple = ()) -> ColumnElement | None:
    """Substring match on every column, and typo-tolerant match on the `fuzzy` columns (titles, names)."""
    pattern = like_pattern(term)
    if pattern is None:
        return None
    conditions = [c.ilike(pattern, escape="\\") for c in columns]
    words = term.strip()
    if fuzzy and len(words) >= 4 and has_trgm(db):
        conditions += [func.word_similarity(words, c) >= TYPO_THRESHOLD for c in fuzzy]
    return or_(*conditions)
