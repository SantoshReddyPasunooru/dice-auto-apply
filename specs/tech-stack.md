# Tech stack

Dated design specs live under `docs/superpowers/specs/`. This file is the standing stack constitution.

## Now (transitional)

- Dashboard: React in [`frontend/`](../frontend/)
- Apply-flow control plane: Node Express + SQLite in [`backend/src/services/flowService.js`](../backend/src/services/flowService.js)
- Workers: Python Playwright in [`automation/dice`](../automation/dice), [`automation/linkedin`](../automation/linkedin), [`automation/handshake`](../automation/handshake), [`automation/company`](../automation/company)
- Headed record: Playwright CLI. Live fill: in-process Playwright.
- Shared store: SQLite at `backend/data/app.db`. Python workers still write `data/` CSVs and JSON.

No Redis. No vector DB.

## Destination (company apply)

Node stays the dashboard API and control plane. Explorer and replayer move into Python beside `automation/`: a LangGraph worker, Playwright CLI tools, `playbook.md`, then compiled JSON families.

That pipeline is already specified in [`docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md`](../docs/superpowers/specs/2026-10-25-company-apply-explore-replay-design.md). Cite it. Do not copy it here. Do not edit it.

Today’s Node `flowService` / in-process fill is a bridge until that worker owns company apply.

## Do not add

- Redis
- LangChain as the runtime
- Playwright MCP as the production driver
- Extra fill-status boxes beyond the existing six plus the Now heartbeat
