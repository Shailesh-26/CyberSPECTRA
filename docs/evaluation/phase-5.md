# Detector evaluation

Engine 5.0, run 2026-12-17 13:59 UTC. 15 simulated organisations (seeds 11, 22, 33, 44, 55; profiles weak, typical and strong), 90 days each, ending 2026-11-30. Took 56 s.

| Detector | Planted | Flagged | Correct | Held back | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| missed_escalation | 810 | 601 | 601 | 209 | 1.000 | 1.000 |
| late_triage | 803 | 803 | 803 | 0 | 1.000 | 1.000 |
| bulk_closure | 209 | 129 | 129 | 38 | 1.000 | 0.754 |
| note_reuse | 382 | 382 | 382 | 0 | 1.000 | 1.000 |
| export_missing | 10 | 10 | 10 | 0 | 1.000 | 1.000 |
| late_escalation | 0 | 0 | 0 | 0 | n/a | n/a |
| closed_without_triage | 0 | 25 | 25 | 17 | 1.000 | n/a |
| closure_sweep_any | 209 | 154 | 154 | 55 | 1.000 | 1.000 |

Planted: weaknesses the simulator wrote to its answer key. Flagged: records named by open findings (potential gaps). Held back: planted weaknesses the detector reported as 'submission incomplete' because the export holding the evidence was missing; they are left out of precision and recall.

Caveat: the simulator and the detectors share the same definitions, so these numbers show the detectors implement the rules correctly and do not raise false alarms on normal behaviour. They are not yet a measure against human examiners; that comparison is planned for phase 12.
