# Phase 4 — Backend orchestration parity

Phase 4 adds a backend-owned execution boundary for the ADK migration while
preserving the existing workflow APIs and services.

## Added

- `adk_agent_runs` and `adk_agent_events` tables are created lazily without
  changing existing tables or identifiers.
- Authenticated `/api/agent-runs` endpoints support create, inspect, pause,
  resume, approval request, approval, verification, completion, and cancel.
- `/api/agent-tools` exposes a risk-labelled catalog and guarded adapters for
  profile reads and existing legacy workflows.
- Completion requires independent verification; browser mutation/workflow start
  requires explicit approval.

The service is an orchestration and compatibility layer. It does not bypass the
existing browser verification or submission proof services.
