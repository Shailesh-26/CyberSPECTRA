"""Create the first platform admin. There are no default accounts.

Run from the backend folder (with .venv active):
    python -m app.scripts.create_admin
"""

import getpass
import sys

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import select

from app.api.schemas import Email, PersonName
from app.core.security import hash_password, password_problem
from app.db.session import SessionLocal
from app.models.accounts import User
from app.services import audit


def ask(prompt: str, adapter: TypeAdapter) -> str:
    while True:
        try:
            return adapter.validate_python(input(prompt))
        except ValidationError as exc:
            print(f"  {exc.errors()[0]['msg'].removeprefix('Value error, ')}")


def main() -> int:
    print("Create a CyberSPECTRA platform admin\n")
    full_name = ask("Full name: ", TypeAdapter(PersonName))
    email = ask("Email: ", TypeAdapter(Email))
    while True:
        password = getpass.getpass("Password (hidden while you type): ")
        problem = password_problem(password, email)
        if problem:
            print(f"  {problem}")
            continue
        if getpass.getpass("Type the password again: ") != password:
            print("  The two passwords do not match.")
            continue
        break

    with SessionLocal() as db:
        if db.scalar(select(User.id).where(User.email == email, User.deleted_at.is_(None))):
            print("An account with this email already exists.")
            return 1
        user = User(email=email, full_name=full_name, password_hash=hash_password(password), is_platform_admin=True)
        db.add(user)
        db.flush()
        audit.record(db, "admin.platform_admin_created", actor_user_id=user.id, detail={"via": "cli"})
        db.commit()
    print(f"\nPlatform admin created for {email}. Log in on the website.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
