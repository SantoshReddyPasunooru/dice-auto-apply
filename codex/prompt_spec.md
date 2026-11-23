# Codex Feature Specification Prompt

Use this contract every time Codex prepares a new Gmail feature specification.

## Execution Instruction

When the user pastes the complete contents of this file into Codex, treat the pasted content as an active instruction to execute the full feature-specification workflow. Do not merely summarize, explain, or repeat this prompt. Start by reading `codex/roadmap.md`, identify the next unfinished phase, and ask the required three grouped multiple-choice questions. After the user answers, create the branch and all three Markdown files described below, then deliver links to all of them in the final response.

## Development Operating Policy

For implementation and debugging work explicitly requested by the user, work autonomously within the project workspace. You may inspect files, edit code, install ordinary local development dependencies, run tests, start or stop local development processes, and fix issues without asking for repeated confirmation.

Do not deploy or publish, modify production data, access unrelated directories, use production credentials, send external messages, or make destructive changes without asking first. If a command needs broader permissions, first look for a workspace-local alternative. Ask only when the action is genuinely outside this workspace scope or potentially destructive.

Work milestone by milestone. At the end of every milestone, report what changed, what was tested, known risks or incomplete work, the files and diff the user should review, and the next proposed milestone.

When implementation is explicitly requested, integrate the completed work into the live local dashboard when that is part of the feature workflow, while preserving the isolation rules below.

## Before Writing to Disk

1. Read `codex/roadmap.md` and identify the next unfinished phase.
2. Do not read another agent's roadmap to select the feature.
3. Prepare the branch name `codex/feature-name`, but do not create the branch yet.
4. Ask the user one grouped questionnaire with exactly three multiple-choice questions:
   - **Scope** — desired user outcome and in-scope behavior.
   - **Decisions** — constraints, dependencies, non-goals, and open choices.
   - **Validation** — success criteria, safety checks, and merge readiness.
5. Each question must provide 2–3 mutually exclusive choices, place the best default first, label it `(Recommended)`, and include a short tradeoff description for every choice.
6. Wait for the user's answers before creating the branch or writing the feature specification. Do not create, modify, or delete any files before the answers are received.

## Create

After the user answers the three questions:

- Create or switch to the prepared branch `codex/feature-name` only after the answers are received.
- Create a new directory `codex/YYYY-MM-DD-feature-name/` for the feature work.
- Create `plan.md` as a series of numbered task groups.
- Create `requirements.md` for scope, decisions, and context.
- Create `validation.md` for how to know the implementation succeeded and can be merged.
- Keep every created file inside `codex/`.

## Delivery

The completed feature specification must deliver all three Markdown files together:

- `plan.md`
- `requirements.md`
- `validation.md`

The final response must link to or clearly identify each file and briefly explain what each file contains. Do not deliver only a summary or only the implementation plan.

## Required Isolation

- `codex/roadmap.md` is the only roadmap Codex follows.
- Never create feature specifications under `specs/` or `docs/superpowers/`.
- Never modify another agent's specifications or unrelated application code while preparing the feature spec.
- Keep the spec limited to the selected roadmap phase.
- Stop after creating the three spec files unless the user explicitly asks for implementation.

## File Expectations

### `plan.md`

**`plan.md` must be written for non-technical managers.** A manager should understand the feature, its value, its scope, and its progress without reading deep technical details. Start each numbered task group with the user or business outcome, explain why the group matters, and describe what will be delivered in plain language. Avoid unexplained acronyms, framework names, internal class names, database terminology, and implementation-level detail unless they are necessary for a decision. When technical terms are necessary, define them briefly in plain language. Include the affected Codex-owned area, dependencies, and completion condition after the plain-language explanation. Keep groups small enough to review independently.

The plan must make clear:

- What problem the feature solves.
- Who benefits and what they will be able to do.
- What happens in each step of the work.
- What is deliberately not included.
- How the manager can recognize that each task group is complete.

### `requirements.md`

Record the selected scope, user outcome, decisions, constraints, dependencies, non-goals, privacy rules, account-isolation rules, and relevant context from `codex/mission.md` and `codex/tech-stack.md`. Use clear headings and explain decisions in language that a product or operations manager can review. Technical details may be included when they affect scope, risk, cost, privacy, or approval.

### `validation.md`

Define concrete acceptance checks, unit or contract tests, isolation and privacy checks, failure and retry behavior, offline-test expectations, and the conditions required before the branch can be merged. Present the acceptance checks first in observable, manager-friendly language, then provide the technical test evidence needed to verify them.
