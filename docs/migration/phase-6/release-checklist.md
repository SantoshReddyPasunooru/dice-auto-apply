# Release candidate checklist

- [x] Phase 1 inventory, workflow map, and preservation rules exist.
- [x] Phase 2 ADK root agent, sub-agents, contracts, tools, and guardrails exist.
- [x] Phase 3 secret inventory, snapshots, audit log, and capability catalog exist.
- [x] Phase 4 backend lifecycle, adapters, approval, and verification gates exist.
- [x] Phase 5 dashboard controls and progress timeline exist.
- [x] Phase 6 ADK, backend, worker-IPC, and frontend checks pass.
- [x] Fresh redacted backup restored into a disposable database; allow-listed identifiers verified.
- [ ] Live browser/provider parity evidence captured.
- [ ] Security/privacy/failure report reviewed by an operator.
- [ ] Rollback window and owner approved.

The unchecked items are deliberate release gates. The full legacy backend suite
includes browser/provider tests that require the managed browser owner and live
provider state. Those tests remain an explicit operator-run gate; Phase 6
implementation does not silently mark live external validation as complete.
