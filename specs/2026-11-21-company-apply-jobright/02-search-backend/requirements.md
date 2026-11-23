# Build the live search API

- Validate the fields and defaults in the roadmap on the backend, including explicit false values.
- Let an active search finish independently of the browser request. Status polling must read the same run and must not start another billable run.
- Suppress duplicate in-flight starts and map missing credentials, provider errors, timeout, empty datasets, and partial datasets to clear outcomes.
- Label source-only records explicitly. Employer handoff requires a verified HTTP(S) employer or ATS URL. Retain an existing canonical URL when it represents the same job.
