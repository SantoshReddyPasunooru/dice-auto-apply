# Compatibility matrix

| Boundary | Existing contract | New boundary | Status |
| --- | --- | --- | --- |
| Root ADK agent | `job_auto_apply.agent` | `agents.main_agent` | Facade added |
| ADK tools | `job_auto_apply.tools` | `tooling.discovery` | Metadata facade added |
| Agent runs API | `/api/agent-runs` | `modules/agent-runs` | Module facade added |
| Migration readiness | `/api/migration/readiness` | `modules/migration` | Module facade added |
| Agent-run UI | `api/agentRuns`, `AgentRunPanel` | `features/agent-runs` | Feature facade added |

No existing contract is removed by Phase 7 scaffolding.
