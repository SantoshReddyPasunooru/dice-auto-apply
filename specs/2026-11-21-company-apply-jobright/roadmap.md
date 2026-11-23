# Company apply Career Site Jobs roadmap

The Company apply page will fetch current employer career-site listings through Apify. An admin can choose filters, fetch around 20 jobs, check one or more results, and open the existing **Pick customers** flow.

Review and approve one phase at a time. Each phase has a plan, requirements, and validation checklist. The roadmap is ready for review. Implementation starts with Phase 1 after approval.

| Phase | Scope | Specs |
| --- | --- | --- |
| 1 | Verify the Apify actor contract | [Plan](01-actor-contract/plan.md) · [Requirements](01-actor-contract/requirements.md) · [Validation](01-actor-contract/validation.md) |
| 2 | Build the live search API | [Plan](02-search-backend/plan.md) · [Requirements](02-search-backend/requirements.md) · [Validation](02-search-backend/validation.md) |
| 3 | Replace the Company apply search interface | [Plan](03-discovery-page/plan.md) · [Requirements](03-discovery-page/requirements.md) · [Validation](03-discovery-page/validation.md) |
| 4 | Connect selected jobs to Pick customers and verify the workflow | [Plan](04-customer-handoff/plan.md) · [Requirements](04-customer-handoff/requirements.md) · [Validation](04-customer-handoff/validation.md) |

## Proposed filters for the selected actor

| Company apply control | Actor input or app behavior |
| --- | --- |
| Keyword | `queries`, default Software Engineer |
| Location and country | `locations`, default United States. Country filters jobs by geography. |
| Result limit | `page_size`, default 20. Proposed app range is 1–50. |
| Employment type | `employment_types`, optional |
| Experience | `experience_levels`, optional |
| Date posted | `posted_after`, derived from the selected recency |
| Remote only | `work_models: ["remote"]` when enabled |
| Company details | `include_company_details`, default on |
| Salary | Display available `compensation` when enabled |
| Sort | Preserve returned order by default. Date or salary sorting, if exposed, applies to fetched rows. |
| ATS source | `sources`, optional provider filter |

The selected actor documents no proxy toggle, upstream sort input, or toggle to suppress salary extraction. [Actor input and output](https://apify.com/jobo.world/ats-jobs-api)

## Phase 1 result

The live sample returned 20 jobs in 6.9 seconds. All had an employer ATS listing URL. Fourteen had a distinct `apply_url`; six reused the listing URL. See [Phase 1 findings](01-actor-contract/findings.md) for the sample, URL handoff decision, and remaining validation.

## Phase 4 result

Phase 3 shipped ahead of Phase 4 with every fetched result -- eligible or not -- saved straight into the existing `job_links` catalog (`POST /api/job-links/bulk`, one transaction, deduplicated by URL), so the search-ID-based resolve-and-save step in the original Phase 4 plan is no longer needed by the time **Pick customers** is clicked. Phase 4 was implemented as the originally planned simplification: the **Pick customers** control in Discover jobs is enabled for `ats_candidate` rows and links straight into the existing `/companies/customers` handoff (single job or the existing bulk picker for several), reusing the same URL-based contract Saved jobs already used. A stale or not-yet-saved URL surfaces the existing "Could not read this job" message on that page rather than a crash, satisfying the idempotency requirement without new backend plumbing.
