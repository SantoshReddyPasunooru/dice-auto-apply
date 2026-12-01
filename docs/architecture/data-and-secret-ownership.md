# Data and secret ownership

- SQLite remains the source of truth for existing profile, resume, job, run,
  event, and application records.
- Existing `.env`, Gmail, employer-account, and application-secret paths remain
  external configuration boundaries; their values are never copied into agent
  context, task descriptions, logs, or frontend payloads.
- Redacted snapshots are for rollback rehearsal only and exclude credential
  tables.
- Every new adapter must declare whether it reads, writes, or never touches
  sensitive data before it is registered.
