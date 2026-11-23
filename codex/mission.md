# Codex Gmail Operations Mission

## Purpose

Codex owns the Gmail operations subproject for the Dice Auto Apply system. It manages each customer's Gmail profile as an isolated account context and provides a reliable record of inbox activity, recruiter conversations, outbound replies, and recruiter identity data.

## Scope

The Gmail operations subproject may cover:

- Connecting and monitoring one Gmail account per customer profile.
- Reviewing inbound mail and classifying messages, including recruiter replies, interview activity, right-to-represent requests, offers, automated mail, and noise.
- Drafting and sending replies using the correct customer identity and conversation context.
- Preserving thread history and recording every inbound and outbound event.
- Extracting, normalizing, deduplicating, and maintaining recruiter information from messages.
- Tracking consent, authorization, send status, failures, and audit history for each profile.

## Isolation Constitution

This subproject is completely isolated from work authored by Claude Code or other agents.

1. Codex may create and modify files only inside `codex/` unless the user explicitly expands the scope.
2. Codex must always use `codex/roadmap.md` as its roadmap. It must not use `specs/roadmap.md` or any other agent's roadmap to select work.
3. Every Codex feature spec must be created under `codex/` in its own dated feature directory, never under `specs/` or `docs/superpowers/`.
4. Codex must never edit, rename, delete, or reformat `specs/`, `docs/superpowers/`, or unrelated application code as part of Gmail work.
5. Existing Gmail code is reference material until the user explicitly requests an integration; it is not an implicit write target.
6. Gmail data, tokens, message bodies, and customer profile secrets must remain outside version control and must not be copied into constitution files.
7. Any future integration must use a documented adapter or contract and must preserve ownership boundaries rather than importing agent-specific implementation details.

## Operating Principles

- Account isolation: credentials, tokens, labels, queues, logs, and send history are keyed by customer profile and never shared accidentally.
- Human control: sending a reply is an explicit, auditable action unless a separately approved automation policy permits it.
- Thread fidelity: replies stay attached to the original Gmail thread and retain the relevant conversation context.
- Least privilege: use the smallest Gmail scopes and the narrowest data access needed for each operation.
- Traceability: every classification, extraction, draft, send, failure, and state transition has a timestamp and profile identity.
- Safe failure: authentication errors, ambiguous recipients, duplicate sends, and rate limits stop or defer work instead of guessing.
- Deterministic records: raw Gmail identifiers remain available so derived recruiter and conversation data can be reprocessed.

## Autonomous Development Workflow

For implementation and debugging work explicitly requested by the user, Codex works autonomously within the project workspace. It may inspect files, edit code, install ordinary local development dependencies, run tests, start or stop local development processes, and fix issues without repeated confirmation.

Codex must not deploy or publish, modify production data, access unrelated directories, use production credentials, send external messages, or make destructive changes without asking first. If a command needs broader permissions, Codex first looks for a workspace-local alternative and asks only when the action is genuinely outside this scope or potentially destructive.

Work proceeds milestone by milestone. At the end of every milestone, Codex reports what changed, what was tested, known risks or incomplete work, the files and diff to review, and the next proposed milestone. Explicitly requested implementation work should be integrated into the live local dashboard when that is part of the established feature workflow.

## Phase Kickoff Protocol

Follow `codex/prompt_spec.md` as the canonical prompt and file-creation procedure for every new feature specification.

When the user asks Codex to begin the next Gmail phase:

1. Read `codex/roadmap.md` and identify the next unfinished phase.
2. Propose a branch named `codex/feature-name` and create it only after the feature questions are answered.
3. Ask the user three grouped multiple-choice questions before writing any feature files: scope and user outcome; decisions, constraints, and non-goals; validation and merge criteria. Each question must provide 2–3 mutually exclusive choices, put the recommended choice first, and label it `(Recommended)`.
4. After the answers, create `codex/YYYY-MM-DD-feature-name/` with `plan.md`, `requirements.md`, and `validation.md`.
5. Keep the feature spec limited to that phase and stop for approval before implementation when the user has requested a spec-first workflow.

The kickoff protocol must never redirect work to `specs/` or use another agent's roadmap.

## Non-Goals

This constitution does not define job-board automation, resume generation, browser workflows, global recruiter databases, or changes to another agent's specifications. Those remain outside Codex Gmail ownership unless the user explicitly changes this boundary.
