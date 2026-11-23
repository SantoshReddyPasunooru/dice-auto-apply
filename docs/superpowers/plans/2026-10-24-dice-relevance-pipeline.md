# Dice Relevance Pipeline Implementation Plan

> **For agentic workers:** Implement task-by-task with TDD. Steps use checkbox syntax.

**Goal:** Wire keyword fetch, hard rules, and local embeddings into Dice Apply so off-topic jobs are skipped, and show a dashboard banner if the run cannot start.

**Architecture:** Reuse `automation/dice/search.py` and `automation/dice/relevance.py`. Add exclude-word and extra title-level rules in `job_eligibility.py`. Add `automation/dice/start_guard.py` for resume + embedding checks that return a user message instead of a traceback. `main.py` runs the pipeline; the dashboard sends new flags and displays the excuse banner.

**Tech Stack:** Python 3.13, Ollama `nomic-embed-text`, Express, React.

## Global Constraints

- Fail closed: no embeddings or no resume text means no applications.
- No traceback on start failure. Message begins with `Couldn't start Dice Apply`.
- Connect Dice does not require embeddings or a resume.
- Empty posted date stays empty (Any time).
- Easy Apply wizard, Gmail, LinkedIn, and Handshake stay unchanged.
- Resume is required even if target roles are present.
- Default min relevance is 0.55.

## Files

- `automation/shared/job_eligibility.py` — title levels + exclude words
- `automation/dice/start_guard.py` — resume load + embed ping + scorer
- `automation/dice/main.py` — multi-query loop, hard rules, scoring, CLI
- `backend/src/services/runService.js` — new flags
- `frontend/src/constants.js`, `DicePage.jsx`, `useRun.js` — fields + banner
- Tests under `tests/` and `backend/test/`

## Tasks

1. Title levels + exclude-word helper (tests first).
2. Start guard: resume required, embeddings required, clean message (tests first).
3. Wire `main.py`: multi-query, Any time, work types, hard rules, scoring, CLI.
4. Backend command flags.
5. Dice page fields + banner from start-blocked log line.
6. Verify with pytest, npm test, and a dashboard check.
