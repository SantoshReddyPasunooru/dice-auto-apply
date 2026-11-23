# Build the live search API

Mock the Apify start, run status, and dataset endpoints. Cover the all-fields request, duplicate starts, partial and empty results, malformed records, URL deduplication, unsupported URLs, provider failures, and token redaction. Confirm a search cannot create job-link rows or start an application.

## Verification result

The mocked Apify tests passed for filter validation and mapping, duplicate start suppression, admin scoping, dataset selection, URL normalization, saved URL reuse, partial and empty results, provider failures, and token redaction. The earlier queue and submission-proof regression tests also passed. The Phase 2 test run used no billable Apify request.
