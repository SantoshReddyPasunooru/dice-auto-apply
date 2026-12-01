# Frontend feature map

Each feature should eventually contain its API client, hooks, components, and
tests. Pages should compose features rather than contain business logic.

Current feature boundaries:

- `agent-runs/` — ADK run lifecycle, approvals, verification, and timeline.
- `migration/` — readiness and release evidence.

Existing pages and components remain compatible until their feature migration
has parity coverage.
