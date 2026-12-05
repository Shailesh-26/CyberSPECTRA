"""Builds (or rebuilds) the demo workspace with simulated SOC records.

Run from the backend folder, with the virtual environment active:
    python -m app.scripts.seed_demo
    python -m app.scripts.seed_demo --seed 7 --days 60

The same seed and end date always produce the same records.
"""

import argparse
from datetime import date

from sqlalchemy import text

from app.db.session import SessionLocal
from app.seed.loader import DEMO_ENTITIES, DEMO_PERSONAS, seed_demo


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the CyberSPECTRA demo workspace.")
    parser.add_argument("--seed", type=int, default=2026, help="random seed (default 2026)")
    parser.add_argument("--days", type=int, default=90, help="days of records per entity (14 to 180, default 90)")
    parser.add_argument("--end", type=date.fromisoformat, default=None, help="last day, YYYY-MM-DD (default today)")
    args = parser.parse_args()
    if not 14 <= args.days <= 180:
        parser.error("--days must be between 14 and 180")

    with SessionLocal() as db:
        if db.execute(text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).scalar():
            print("WARNING: the database user is a superuser, so row-level security is bypassed. "
                  "Connect as a normal user (see README).")
        print(f"Generating {len(DEMO_ENTITIES)} entities x {args.days} days (seed {args.seed}). This takes a little while...")
        summary = seed_demo(db, seed=args.seed, days=args.days, end=args.end)
    print(f"Done in {summary.seconds:.1f} s: {summary.organisations} organisations, {summary.rows:,} rows, "
          f"records up to {summary.end}.")
    print("Demo accounts (log in with the 'Explore the demo' buttons, no password):")
    for persona, (email, _name) in DEMO_PERSONAS.items():
        print(f"  {persona:<11} {email}")


if __name__ == "__main__":
    main()
