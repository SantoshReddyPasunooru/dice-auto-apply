# Implementation status — 2026-11-13

User approved implementation. The goal-driven decision loop is implemented; broad live-employer acceptance remains outstanding.

## Delivered

- A fresh screenshot and full page controls accompany the selected customer/job goal, confirmed facts, scoped answers, answer receipts, selected resume, verified progress and failure history.
- The configured model chooses one offered operation and produces a concise decision card. It cannot introduce code, selectors, coordinates, new personal facts or Submit.
- One browser owner executes supported adapters. A fresh observation and task revision reject stale proposals; changed pages regenerate candidates rather than reuse old targets.
- Field filling, calendar selection, resume upload, supported sign-in routes, navigation, review detection and bounded dropdown recovery use the shared decision service. Ordinary verified Next operations remain automatic. Authentication transactions remain unverified until matching account identity is observed.
- Independent website checks determine success. Saved answers survive control failures. Ambiguous or unsupported controls pause with the current blocker rather than treating a plausible click as proof.
- Persistent decisions, action/time/spend budgets and recovery counts survive restarts. Stop prevents queued execution. Invalid budget configuration fails closed.
- The portal exposes Analyzing/Acting/Recovering/Waiting/Review activity and decision cards with observed evidence, intended result, source, verification and fallback. Screenshot capture remains independent of model latency, approximately every ten seconds.
- Unknown terms consent is scoped to the job; sensitive declarations require explicit customer facts. No automatic application submission.

## Verification performed

- 42 focused decision/controller/receipt/monitor tests passed, plus 11 additional authentication/capture tests (53 distinct non-browser checks).
- 14 controlled real-browser tests passed: goal briefing and decision execution, stale page rejection, authentication controls, Apply, forms, dropdowns, disability grouping, calendar selection, resume upload/acknowledgment, optimization selection and review handling.
- Frontend production build passed.
- Real configured model (`google/gemini-2.5-flash-lite`) completed the isolated City → Next → Review fixture with all three results independently verified and Submit untouched. Reported total model cost: $0.0006442. See fixture-evaluation.json.
- The first real-model pilot proposed an unavailable candidate during navigation and correctly failed without executing it. Explicit current candidate IDs were added to the prompt; the rerun passed. This is evidence of a bounded pilot, not a reliability rate.
- A read-only check of the existing customer session could not confirm final review and refused to act. No customer application was submitted or altered by that check.

## Configuration

`APPLICATION_AGENT_MODE=active` is the default. `shadow` records model proposals while established adapters act; `off` disables model decisions. `APPLICATION_AGENT_MODEL` overrides the existing `STAGE_ONE_VISION_MODEL`. No provider/model change was made.

Defaults per run: 250 recorded decisions, 60 minutes elapsed wall time, $2 reported cost, 150 calls without reported cost, and 12-second model timeout. Human waiting counts toward elapsed wall time. A timeout or invalid model decision pauses rather than executing an unvalidated action.

## Remaining acceptance work

- Three consecutive live preparations across two customers and at least two employers, including restart/recovery variations, with final answer and optimized-resume inspection.
- A stronger-model comparison and review before changing production model/provider.
- Six consecutive ten-second captures observed replacing the image in the live portal, including a slow model response. Capture independence is covered by controlled tests; live visual acceptance has not been recorded for this release.
- Universal job-site support is not claimed. Visual recovery uses observed controls and bounded list strategies; it does not execute arbitrary model-generated screen clicks. Unsupported controls, new facts, security checks and unknown consent may still need human help.

The entire repository test suite was not certified; validation above is scoped to this workflow and frontend build.

## Structured decision output follow-up

Decision requests now use strict JSON Schema with an enum of current candidate IDs and provider `require_parameters`. Local Ollama receives the same schema through its `format` field. Local validation still rejects unsupported actions/parameters. Output budget increased to 1200 tokens; length-truncated or malformed replies get one formatting retry, with each attempt journaled and budgeted. Task/page revision is rechecked before execution. Unsupported structured-output endpoints fail explicitly rather than silently discarding the schema.

Fourteen decision checks and two transport checks passed. The configured Gemini model accepted the schema and completed the isolated three-step browser fixture through review without Submit; latest reported cost $0.0006335. Frontend build passed. This addresses recurring protocol failures; it does not guarantee provider availability or successful handling of every employer form.
