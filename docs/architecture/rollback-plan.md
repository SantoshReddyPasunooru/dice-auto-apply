# Phase 7 rollback plan

Each restructure commit can be reverted independently because compatibility
exports and existing routes remain in place. If a moved module fails parity:

1. Stop new ADK execution at the API boundary.
2. Repoint the caller to its existing compatibility entry point.
3. Preserve run/event rows and evidence; do not delete data.
4. Re-run the Phase 6 readiness and restore checks.
5. Record the failed boundary and exact commit in Asana before retrying.
