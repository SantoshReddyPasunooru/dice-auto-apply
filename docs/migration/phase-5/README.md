# Phase 5 — UI wired to the ADK backend

Phase 5 adds the first additive UI surface for the ADK migration on the existing
Dashboard. The legacy application rows, customer tabs, job review links, and
browser controls remain unchanged.

## Added

- `frontend/src/api/agentRuns.js` provides the versioned client contract for
  agent-run lifecycle and tool-catalog calls.
- `frontend/src/components/AgentRunPanel.jsx` provides goal creation, customer
  selection context, shadow/active mode selection, run status, timeline, pause/
  resume/cancel, approval, verification, and completion controls.
- `frontend/src/pages/DashboardPage.jsx` mounts the panel alongside existing
  application tasks.
- `frontend/src/styles/app.css` adds responsive timeline, run-list, and tool
  catalog styling.
- The backend controller accepts an admin's selected customer email while
  preserving regular-user ownership restrictions.

The panel polls the backend every five seconds and treats the backend run state
as authoritative. High-impact actions still require backend approval and active
mode; the UI cannot bypass those gates.
