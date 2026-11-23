# Faster application preparation without reducing verification

Status: approved for implementation by the user. See implementation-status.md for enabled changes, experiment results and remaining live acceptance work.

## Goal

Reduce the elapsed time from Start to checked final review while preserving answer correctness, customer isolation, resume verification and the rule that only the user submits.

The user reports approximately 700 seconds for one application. This is a reported observation, not an instrumented baseline or a demonstrated model-latency breakdown. First measure which operations account for it. Do not promise a speedup by changing model or adding workers before measuring.

Primary objective: shorten one customer's application. Secondary objective: improve throughput across different customers without making each application slower or increasing 429 responses.

Proposed targets for comparable, supported applications with complete customer facts:

| Measure | Initial acceptance target |
|---|---|
| Median active preparation time | At least 40% below measured baseline |
| Median time to checked review | Stretch target: 180–300 seconds |
| 95th percentile active time | At least 25% below measured baseline |
| Model calls per application | At least 50% fewer on routine forms |
| Correctly prepared applications | No observed regression against baseline |
| Automated submissions / wrong-customer writes | Zero |
| Required fields advanced while known invalid | Zero |
| Selected resume confirmed on final review | Every completed preparation |

The numeric stretch target must be revised if the baseline shows unavoidable employer latency. Report active time and full wall time separately; do not hide authentication waits, missing-fact pauses or failures to make a timing target.

## What the code currently does

Observed in the implementation:

- `stageOneActions.js` resolves fields and then calls `performApplicationDecision` inside a loop over remaining fields. Even a deterministic, confirmed contact value can pay for another model decision.
- Fact resolution, option equivalence, upload, referral choice, Next and final review can each create separate model calls.
- `chooseApplicationDecision` captures page evidence before a model call and re-observes afterward. These checks are necessary, but repeated full-page extraction for independent fields adds work.
- `automaticApplicationWorker.js` captures around filling and navigation; the navigation path includes another capture before executing the approved action. Transition polling occurs both inside advance and in the outer controller.
- `readQuestionOptions` can open and scroll dropdowns. Repeating discovery on an unchanged control is unnecessary.
- The cross-process provider gate serializes all requests using the same API key and applies 1.5 seconds of spacing after requests. It prevented uncontrolled bursts, but also makes unrelated tasks wait behind each other.
- Browser operations go through CLI invocations and cross-process locks. Process startup and serialization are potential costs to measure.

These are candidate bottlenecks, not measured percentages of the reported 700 seconds.

## Architecture

### 1. Instrument before optimizing

Assign one application trace, one page revision and child spans for:

- profile/database reads and context assembly;
- queue wait and provider cooldown;
- model network time, format retries, tokens and reported cost;
- browser lock wait, CLI startup, DOM extraction and screenshots;
- option discovery, writing, upload and independent verification;
- page transition, recovery, human/security waits and final audit.

Record monotonic durations, identifiers, statuses and counters. Do not log credentials, screenshots/base64 or raw personal answers in timing logs. Count failures and abandoned runs, not only successful applications. Use critical-path duration rather than summing overlapping spans.

Portal: show the current operation and elapsed time, including “Waiting for AI capacity” and “Waiting for employer response.” Provide an expandable timing breakdown. Keep technical details out of the ordinary application questions.

### 2. Build a page plan once

Capture one coherent page snapshot and current customer-context revision. Resolve all currently visible/document-mounted fields together against it.

Each plan item contains:

- stable field and record identifiers;
- question, control type, current accepted state and known choices;
- intended value, evidence/source and resolution strategy;
- dependencies and required/optional status;
- expected independent verification and permitted recovery.

Use deterministic resolution for exact confirmed facts, approved aliases and preserved accepted selections. These operations do not need a fresh model call merely to choose which field to fill first.

Batch unresolved semantic mappings and eligible narrative drafts into one structured model request where practical. Include the question/options and relevant profile evidence for each item, plus the shared task context. Validate every returned item independently against that field's offered facts/options. Missing, duplicate, unknown or invalid field IDs do not become executable items.

Cap items and output tokens so a large page cannot cause truncation. Split into a few bounded batches if needed. A malformed result may retry once; successful independent items need not be regenerated.

Keep the existing resolver and single-action path available as a fallback.

### 3. Parallelize computation, serialize browser mutations

Safe parallel work from the same immutable snapshot:

- local resolution for independent fields;
- profile/context assembly, resume file validation and extraction of existing document text;
- bounded semantic resolution/drafting batches that do not depend on each other;
- planning optional later work while a website operation settles, without executing a stale plan.

One browser writer owns the customer session. Do not run simultaneous clicks, typing, dropdown opening, scrolling, uploads or navigation on the same page. Even reading a changing page can produce inconsistent evidence: browser reads/capture use the existing observation ownership mechanism.

Dependency examples: Country before State; checkbox before revealed fields; employer record before its dates; degree record before selecting its major. Re-observe affected sections after dependency-changing writes and invalidate only dependent plan items.

Separate customers may progress concurrently using dedicated sessions and isolated contexts. A second application for the same customer remains serialized unless complete browser/account isolation is proven. More customer workers improve throughput; they do not automatically shorten one application.

### 4. Batch safe browser work

Execute small groups of independent deterministic fields in one browser callback, in a defined sequence. Return a per-field result; never treat a successful callback as proof that every field succeeded.

Start with simple text fields. Expand only after tests establish stable behavior. Dropdowns, calendars, uploads, record creation, consent and navigation remain individual dependency-aware steps initially.

Check customer/page identity, task state and profile revision before a batch. Between mutations, check that the expected page/record still exists. Stop on unexpected navigation, identity change, cancellation or a dependency-changing event. A partially completed batch must preserve confirmed successes and recover only failed items.

If CLI overhead is material, evaluate a persistent browser bridge as a separate phase. It must preserve current Chrome-profile/session ownership, reconnect behavior, cancellation and independent verification. Do not combine a transport migration with the first performance rollout.

### 5. Cache facts and option discovery safely

- Cache assembled customer context by customer ID plus profile/answer revision.
- Cache semantic mappings by customer, applicable employer/job scope, record binding, normalized question, intended-fact revision, exact option-set hash, resolver version and model/prompt version.
- Cache option discovery within a page revision. Invalidate when dependency fields, record, options or validation state change.
- Reuse verified accepted values from the live page; avoid rewriting them.
- Keep normalized UI schema separate from customer values if any nonpersonal employer-level reuse is introduced.

No cross-customer answer cache. No generic reuse of “From”/“To” between records. AI drafts remain traceable drafts, not new confirmed profile facts. A cached answer proposal never substitutes for verification that the website accepted it.

### 6. Use one authoritative transition verifier

Replace duplicated navigation captures/polling with a single transition service:

1. Ensure the page plan's required items and selected upload have passed checks.
2. Confirm the allowed non-submitting navigation target on the current page.
3. Click once.
4. Wait for expected page/progress change or a concrete validation error.
5. Independently verify and checkpoint the resulting page once.

Prefer event/condition waits over fixed delays. Retain bounded polling where the employer offers no reliable event. Never remove waits by assuming network idle means the application is valid.

Final review uses deterministic review, resume-filename and required-answer checks. It does not need a model call just to decide not to click Submit. Preserve narrative draft review and warnings for deferred optional fields.

### 7. Keep screenshot updates independent

Retain approximately ten-second portal screenshot replacement while a session is active. It must continue during model latency, cooldown, browser waits and human-input pauses where observation ownership permits.

Do not make every screenshot trigger another model request or restart filling. Analyze after meaningful state changes or unresolved evidence. Reuse the most recent matching-revision frame for a decision if it is still fresh; otherwise capture on demand. Never use an old screenshot as authorization for a changed page.

Avoid duplicate capture requests: one capture service publishes frames for both monitoring and matching-revision decisions. Busy capture must be shown honestly rather than presenting an old image as live. Do not relax freshness or identity checks to save time.

### 8. Make provider concurrency adaptive

First reduce unnecessary calls. Keep current concurrency at one until provider telemetry is available.

Then introduce a shared cross-process scheduler with configurable in-flight, request and token limits per key/provider/model. Increase to two only when measured capacity permits. Batch size, concurrency and token budget must work together.

- Respect Retry-After and existing cooldown state across workers/restarts.
- Reduce concurrency after 429 responses; use bounded exponential backoff with jitter.
- Queue fairly across active customers; one large application must not starve others.
- Cancel queued requests when tasks stop.
- Record reserved tokens/cost and settle actual usage; unknown usage remains accounted for.
- Cap overall worker concurrency to avoid browser CPU/memory contention.

No automatic switch to a more expensive provider/model. Compare alternatives separately and present cost, quality and latency for review before changing production selection.

## Quality contract

Speed changes must preserve:

- customer/job identity and dedicated browser ownership;
- original profile facts and source provenance;
- education/work record associations;
- stricter treatment of citizenship, sponsorship, consent and other declarations;
- permitted optional-field deferral with visible final-review notes;
- exact selected/optimized resume acknowledgment and final-review filename check;
- stale-plan rejection on meaningful page or data changes;
- Stop, restart, budgets and bounded recovery;
- explicit separation between proposed, applied and independently verified answers;
- final manual submission.

Never use random answers to improve speed except the explicitly authorized referral-source policy. Never skip unknown required dates or fabricate a qualification. Human intervention remains limited to genuine missing/conflicting required information, security, exhausted control recovery and final review.

## Validation and rollout

### Phase A — Baseline

Instrument existing behavior with no scheduling changes. Capture at least five comparable preparations including a long form and a nested dropdown. Record employer/customer/record complexity without exposing personal content. Establish active-time and wall-time distributions.

### Phase B — Deterministic fast path

Enable local resolution, verified-field reuse, small text batches and single transition verification behind separate flags. Start with controlled fixtures, then one authorized live preparation. Compare answer/attachment audits with baseline.

### Phase C — Batched model resolution and caching

Test multi-field structured outputs, partial failures, large batches, conflicting facts, changed options, profile edits during inference and cache invalidation. Use a controlled snapshot corpus with expected answers and actual browser verification.

### Phase D — Bounded concurrency

Evaluate model concurrency one versus two, and one versus multiple isolated customers. Include simulated 429, long Retry-After, timeout, Stop, restart, queued cancellation and browser ownership contention. Only enable increased production concurrency after it improves critical-path latency or throughput without degrading per-run reliability.

### Phase E — Acceptance

Use at least ten paired controlled scenarios and five authorized live preparations across two employers and two customers where available. Include long education/work sections, virtualized menus, correct optimized resume upload, conditional fields and missing-information pauses. Do not submit applications for benchmarking.

Report baseline/new median and p95, every failed case, model calls, tokens, cost, 429 rate, interventions and final-review correctness. Small live samples are pilot evidence, not a statistically proven quality guarantee.

Release only with zero observed wrong-customer writes, prohibited submissions, known-required-field violations or resume-verification regressions. Any such violation blocks rollout, even if timing targets pass. Roll back affected flags immediately if live correctness degrades. Persist progress so rollback/restart re-observes instead of replaying a batch.

## Proposed implementation order

1. Timing spans and portal breakdown.
2. Deterministic fast path and live verified-field reuse.
3. One page plan and small sequential text batches.
4. Single transition verifier and capture deduplication.
5. Batched contextual model resolution and revision-safe caches.
6. Adaptive provider scheduling and cross-customer concurrency.
7. Persistent browser transport only if measured CLI overhead justifies it.

## Review choices

Recommended: approve this staged approach, preserve the current model initially, and keep provider concurrency at one until the baseline and batching results are available. This reduces latency by eliminating redundant work before increasing load or spend.

Any implementation approval should cover the staged code changes and controlled tests; live preparation selection and provider/model changes remain subject to the user's existing authorization and stated boundaries.
