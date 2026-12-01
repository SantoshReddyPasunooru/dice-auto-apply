# Shared UI boundaries

Feature components use `shared/contracts.js`, `api/client.js`, and shared UI
components for stable loading, error, and empty states. They do not read
database files, browser cookies, or secret values.
