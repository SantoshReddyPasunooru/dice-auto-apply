# Project study guide

This is the shortest path through the codebase. Open these files first; the
older folders remain as compatibility entry points until each domain passes
parity tests.

## 1. Agent layer

1. `adk/job_auto_apply/agents/main_agent.py` — ADK composition root.
2. `adk/job_auto_apply/agents/subagents/catalog.py` — specialist ownership map.
3. `adk/job_auto_apply/tooling/discovery.py` — safe tool metadata discovery.
4. `adk/job_auto_apply/core/contracts.py` — shared event/error contracts.
5. `adk/job_auto_apply/core/secrets.py` — secret paths without secret values.

## 2. Backend layer

1. `backend/src/modules/agent-runs/index.js` — agent-run API boundary.
2. `backend/src/modules/migration/index.js` — migration readiness boundary.
3. `backend/src/modules/shared/contracts.js` — backend status/error contracts.
4. `backend/src/modules/shared/secretPaths.js` — secret ownership metadata.
5. `backend/src/routes/api.js` — route composition and compatibility surface.

The old `backend/src/controllers`, `services`, and `models` directories are
the compatibility implementation. Move one domain at a time into
`backend/src/modules/<domain>/` and keep a thin export from the old path until
all consumers and tests use the new path.

## 3. UI layer

1. `frontend/src/features/agent-runs/index.js` — agent-run feature boundary.
2. `frontend/src/features/migration/index.js` — migration feature boundary.
3. `frontend/src/shared/contracts.js` — shared UI state contracts.
4. `frontend/src/pages/DashboardPage.jsx` — page composition root.

The remaining pages/components are compatibility implementations. They should
move into `frontend/src/features/<domain>/` only after their API calls and
loading/error states have feature tests.

## 4. Safety rule

Do not delete an old file merely because a new index exists. An old file is
removed only when `rg` finds no imports, tests pass, provider parity is proven,
and the corresponding Asana task records the exact deletion.
