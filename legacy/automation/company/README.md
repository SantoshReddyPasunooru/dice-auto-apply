# Archived Workday automation

workday.py preserves the previous multi-page filling/submission implementation for reference. It is not imported by the active company, LinkedIn, or Handshake routes. Their old Workday entry points explicitly refuse execution.

Use Company apply's Stage 1 employer sign-in workflow instead. It opens the assigned customer browser and stops before application filling and submission. Later workflow stages remain unimplemented.

Read-only Workday job discovery remains available; it does not fill or submit applications.
