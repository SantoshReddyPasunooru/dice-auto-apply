# Jobs AutoApply architecture

This directory is the map for the Phase 7 restructure. The application is
split by responsibility, while compatibility facades keep existing imports,
routes, data paths, and provider workflows working during migration.

Start with [the study guide](study-guide.md).

## Boundaries

- `adk/job_auto_apply/agents/` owns orchestration and specialist agent prompts.
- `adk/job_auto_apply/tooling/` owns discovery, policy metadata, and tool entry points.
- `adk/job_auto_apply/core/` owns cross-cutting contracts, events, errors, and configuration.
- `backend/src/modules/` owns backend use cases; existing controllers/services are compatibility entry points.
- `frontend/src/features/` owns user-facing capabilities; pages remain composition roots.
- `docs/architecture/` owns decisions and maps, not runtime behavior.

No module may read secret values for documentation, logging, or UI display.
High-impact actions continue to require approval and independent verification.
