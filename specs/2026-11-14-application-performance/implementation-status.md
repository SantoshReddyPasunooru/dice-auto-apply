# Performance implementation status

Implemented after user approval. Validated deterministic optimizations are enabled; batched semantic AI and higher provider concurrency are not enabled by default.

## Enabled changes

- Exact confirmed operations use a deterministic path instead of asking a model to choose the only supported operation. Fresh browser observation, task revision, browser ownership and independent verification remain required.
- The filler plans from one inspected field set, preserves accepted equivalent selections, and batches up to four independent basic text inputs in a sequential browser callback. Complex/dependency-changing controls remain individual operations. A changed form shape interrupts the batch before its next mutation. Successful fields are independently checked; failed fields use individual adapters.
- Each batched field retains its own audit result and consumes the persistent action budget. Profile facts are checked again after acquiring the browser owner, so queued work cannot silently use an old profile revision.
- The controller reuses an already verified page transition instead of repeating its polling loop. Navigation no longer requests a second redundant screenshot.
- Recent captures can be reused only when fresh revision metadata matches the live page key. The approximately ten-second monitor remains independent of model inference. Semantic model decisions still capture fresh page evidence.
- Semantic mapping caches are isolated by customer, job, field/record, complete context revision, exact options, model and resolver version. Cached proposals still require browser verification. Option discovery is reused only within the immutable fill snapshot.
- Provider requests use a cross-process FIFO scheduler with key-wide request/token reservations, shared Retry-After cooldown and adaptive reduction after 429s. Retries also reserve quota. Queued work checks Stop before provider admission. Default provider concurrency remains one; optional maximum is two.
- Separate-customer browser workers are bounded and excess work queues automatically. Default browser-worker capacity is two. Existing same-customer serialization remains in place.
- Telemetry records queue/network/browser/verification spans and run-state history without logging raw answers or credentials. The portal shows a timing breakdown and current waits. Overlapping totals are not added as if sequential. Recorded human/error pauses are separate; security waiting can also occur in sign-in states. Timing begins with instrumented work and cannot reconstruct the earlier 700-second run.

## Implemented but gated

`APPLICATION_BATCH_RESOLUTION=true` enables bounded multi-field structured model requests with per-field candidate constraints, stale-context checks and budgets. It defaults to false.

The actual configured-model pilot did not meet its expected-answer checks. The latest isolated fixture returned help requests rather than required mappings. Earlier exploratory responses also failed expected mappings; fixture profile setup was corrected before the final pilot. No pilot response was applied to a real customer or employer. Schema validity alone does not prove semantic quality, so this feature is not activated. Individual contextual resolution remains available.

`APPLICATION_MODEL_CONCURRENCY=2` is implemented and tested with controlled overlapping requests, but stays at one until actual provider capacity and live timing support an increase. No production model/provider was changed.

A persistent browser transport migration remains deferred as the spec requires: measure CLI overhead first. No speculative browser mutation or simultaneous writes to one page were introduced. Complex conditional records retain existing adapters rather than joining the initial simple-text batch.

## Controlled measurements

`controlled-benchmark.json` records ten paired direct-Playwright scenarios with 3–16 confirmed fields. The mock model adds zero network latency; CLI transport, employer delays and real sign-in are absent.

| Measure | Baseline | Optimized |
|---|---:|---:|
| Median fixture duration | 715 ms | 190 ms |
| P95 fixture duration | 1,360 ms | 242 ms |
| Mock model requests across all pairs | 108 | 0 |
| All intended fields independently verified | Yes | Yes |
| Automated submissions | 0 | 0 |

Approximately 73% lower median fixture time is not a prediction that a 700-second employer application will take 190 seconds, nor proof of unchanged quality across employers. Removal of redundant work is demonstrated; live end-to-end improvement still needs measurement.

## Verification and remaining acceptance

- 65 distinct focused checks passed across resolver/decision safety, telemetry, scheduling, cache invalidation, worker queuing, Stop, receipts, authentication and capture behavior. The final guard-focused rerun passed 29 checks.
- 23 browser regression checks passed, including conditional-form interruption, calendars, virtual menus, attachments and review without Submit.
- Ten paired controlled browser benchmark cases completed with final audits.
- Frontend production build passed.
- The actual-model batch pilot failed expected-answer acceptance; the negative result is retained in batch-model-evaluation.json and that feature remains disabled.

The complete repository test suite was not certified. Broad live acceptance in the spec—five authorized preparations across two employers/customers and a live screenshot cadence check—remains outstanding. The current customer application is already waiting at review and was not reopened or submitted for benchmarking.

## Rollback/configuration

Each switch is independent and loaded with a backend restart:

- `APPLICATION_FAST_PATH=false`: restore model selection for routine operations.
- `APPLICATION_TEXT_BATCH=false`: restore individual text operations.
- `APPLICATION_SINGLE_TRANSITION=false`: retain prior outer transition polling.
- `APPLICATION_RESOLUTION_CACHE=false`: disable mapping cache reuse.
- `APPLICATION_BATCH_RESOLUTION=false`: default; semantic batching stays gated.
- `APPLICATION_MODEL_CONCURRENCY=1`: default provider admission limit.
- `APPLICATION_BROWSER_CONCURRENCY=1`: also serialize browser workers across customers.

Configure minute request/token limits to actual provider capacity. Token reservations are estimates reconciled to reported usage; provider enforcement and Retry-After remain authoritative.
