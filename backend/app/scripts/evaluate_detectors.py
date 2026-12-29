"""Scores the detectors on fresh simulated organisations and prints precision and recall per detector.

Every organisation, dataset and finding it creates is rolled back at the end: the database is left as it was.

  python -m app.scripts.evaluate_detectors                      # 3 seeds x 3 profiles, 90 days
  python -m app.scripts.evaluate_detectors --seeds 1 2 3 4 5 --days 60
  python -m app.scripts.evaluate_detectors --write ../docs/evaluation/phase-5.md
"""

from __future__ import annotations

import argparse
import time
from datetime import UTC, date, datetime
from pathlib import Path

from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.detect.engine import detect_in_session
from app.detect.policies import ENGINE_VERSION
from app.detect.scoring import score, table
from app.models.accounts import Organisation
from app.models.enums import OrgKind
from app.seed.loader import generate_dataset

PROFILES = ("weak", "typical", "strong")
SIZES = ("small", "medium", "large")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seeds", type=int, nargs="+", default=[11, 22, 33])
    parser.add_argument("--days", type=int, default=90)
    parser.add_argument("--end", type=date.fromisoformat, default=date(2026, 11, 30))
    parser.add_argument("--write", type=Path, help="also write the results as a Markdown file")
    args = parser.parse_args()

    started = time.perf_counter()
    db = SessionLocal()
    try:
        org_ids = []
        for seed in args.seeds:
            for index, profile in enumerate(PROFILES):
                org = Organisation(name=f"Evaluation {profile} {seed}", kind=OrgKind.ENTITY, sector="other",
                                   size_band=SIZES[(seed + index) % len(SIZES)])
                db.add(org)
                db.flush()
                generate_dataset(db, org, profile=profile, seed=seed * 1000 + index, end=args.end, days=args.days,
                                 name="Evaluation records")
                scope_to(db, [org.id])
                detect_in_session(db, org.id, "evaluation")
                org_ids.append(org.id)
        scope_to(db, org_ids)
        scores = score(db, org_ids)
    finally:
        db.rollback()
        db.close()

    seconds = time.perf_counter() - started
    lines = [
        "# Detector evaluation",
        "",
        f"Engine {ENGINE_VERSION}, run {datetime.now(UTC).strftime('%Y-%m-%d %H:%M')} UTC. "
        f"{len(org_ids)} simulated organisations (seeds {', '.join(map(str, args.seeds))}; profiles weak, typical and strong), "
        f"{args.days} days each, ending {args.end.isoformat()}. Took {seconds:.0f} s.",
        "",
        table(scores),
        "",
        "Planted: weaknesses the simulator wrote to its answer key. Flagged: records named by open findings "
        "(potential gaps). Held back: planted weaknesses the detector reported as 'submission incomplete' because "
        "the export holding the evidence was missing; they are left out of precision and recall.",
        "",
        "Caveat: the simulator and the detectors share the same definitions, so these numbers show the detectors "
        "implement the rules correctly and do not raise false alarms on normal behaviour. They are not yet a measure "
        "against human examiners; that comparison is planned for phase 12.",
    ]
    report = "\n".join(lines)
    print(report)
    if args.write:
        args.write.parent.mkdir(parents=True, exist_ok=True)
        args.write.write_text(report + "\n", encoding="utf-8")
        print(f"\nWritten to {args.write}")


if __name__ == "__main__":
    main()
