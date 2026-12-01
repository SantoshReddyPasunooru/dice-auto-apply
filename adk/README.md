# Google ADK migration foundation

This package is the Phase 2 foundation for the Jobs AutoApply Google ADK migration.
It is intentionally isolated from the existing Node/Express and legacy Python
workflows so the current application remains usable while parity is built.

## Install

```bash
python3 -m venv adk/.venv
adk/.venv/bin/pip install -e adk
```

The ADK dependency is optional for the contract, policy, session, and tool tests.
When installed, `job_auto_apply.agent.root_agent` is a Google ADK `LlmAgent`.

```bash
adk web adk/job_auto_apply
```

Set `GOOGLE_API_KEY` or the provider configuration required by the selected ADK
model at runtime. Secrets are never committed or included in handoff payloads.

## Phase 2 boundaries

- Tools are registered with explicit risk and approval metadata.
- The default mode is `shadow`; no browser submission, email send, credential
  write, or destructive action is enabled by this package.
- Durable session state and an append-only event log are stored separately from
  ADK's in-memory runner session.
- Existing application services are not replaced until later phases prove parity.
