# Incremental restructure plan

1. Add contracts and facades without changing callers.
2. Move one responsibility at a time behind the facade.
3. Run unit, integration, and parity checks after each move.
4. Compare legacy and new outputs using stable IDs and redacted evidence.
5. Switch one caller at a time; retain the compatibility export.
6. Delete legacy code only after a separate review confirms no imports remain.

Every step must be one reversible commit with an Asana comment listing exact
files added, changed, and intentionally retained.
