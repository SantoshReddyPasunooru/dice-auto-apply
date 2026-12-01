# Repository map

| Area | Current entry points | Phase 7 home | Migration rule |
| --- | --- | --- | --- |
| ADK orchestration | `adk/job_auto_apply/agent.py` | `adk/job_auto_apply/agents/` | Keep `agent.py` as a compatibility export. |
| ADK tools | `adk/job_auto_apply/tools.py` | `adk/job_auto_apply/tooling/` | Preserve registry behavior while splitting discovery and policy. |
| ADK state | `contracts.py`, `session_store.py` | `adk/job_auto_apply/core/` | Move only behind typed contracts. |
| Backend API | `controllers/`, `routes/api.js` | `backend/src/modules/` | Routes compose modules; old endpoints remain stable. |
| Backend persistence | `models/`, `db/` | module repositories | Do not change identifiers or database paths during moves. |
| Dashboard UI | `pages/`, `components/` | `frontend/src/features/` | Pages compose feature APIs and components. |
| Release evidence | `docs/migration/phase-6/` | `docs/architecture/` plus phase docs | Keep release gates explicit and operator-owned. |
