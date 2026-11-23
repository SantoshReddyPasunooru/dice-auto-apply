# Answer filling audit

Reviewed the requirements chain for onboarding, company job links, customer selection, AI answers, resume optimization, independent tabs, repeated filling, profile retrieval and customer Chrome profiles against the shared answer/filling path.

## Fixed

- Partial answer equality skipped corrections (e.g. No versus Not specified). Only exact normalized values count as already filled.
- Similar field labels could win before exact labels. Exact unique controls now win; ambiguous repeated labels require manual input.
- Uncheck actions incorrectly became check actions.
- Element references became stale during React renders. Subsequent fields and retry passes read fresh snapshots.
- Retry scans ignored nonempty wrong answers. Observable values are compared with the intended playbook values and mismatches are retried.
- New gap answers were not retained in the in-run answer map.
- An unreadable or missing form could report no remaining required fields and become ready for review. It now fails verification.
- Editing an answer without adding a row left retrieved context stale. Cache hashes now include answer content and scalar profile values.
- Exact human-saved answers were ignored when an automatic profile mapping existed. Human answers now take precedence (excluding resume uploads).

## Verification and remaining work

Focused answer/filling tests: 56 passed. Retrieval tests including correction invalidation: 13 passed.
Broad backend suite exposed older apply-run tests that assume optional Chrome sign-in and synchronous stop errors. These need updated fixtures and async expectations; do not treat the entire suite as green.
Live ATS validation is outstanding. Repeated employment/education groups need explicit scope support; the filler now refuses ambiguous labels rather than silently selecting one. Google identity verification remains dependent on the remote page markup. The original Chrome spec's shared-session and manual-setup statements are superseded by the integrated dedicated-profile setup requested during implementation.
This is a shared answer-path audit, not a completed end-to-end certification of every feature in every spec.
