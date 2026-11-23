# Validation — RAG profile retrieval for LLM gap fill (Phase 1, subphase 5c)

## Checklist

- [ ] `node --test` — all existing tests still green; new RAG tests pass
- [ ] `profile_embeddings` table created on first server start (no manual migration)
- [ ] First run for a customer with no cached index → `embedText` called once per chunk; rows inserted into `profile_embeddings`
- [ ] Second run for same customer, profile unchanged → no `embedText` calls (cache hit logged)
- [ ] Edit customer passport field → hash changes → stale rows deleted, new rows inserted
- [ ] Add a new saved Q&A answer → hash changes → re-index triggered
- [ ] Gap field "Work Authorization" → top retrieved chunk contains passport chunk with work_eligible value
- [ ] Gap field about distributed systems experience → top chunk is from resume Experience section, not Education
- [ ] LLM answer matches resume content, not a hallucinated or internet-sourced value
- [ ] Kill Ollama before run → apply run still completes; gap fill uses full resumeText fallback (no crash, no error surface to user)
- [ ] Server log shows `[rag] retrieved N chunks for "<label>"` for each gap field when index is warm
- [ ] Server log shows `[rag] fallback: embedding unavailable` when Ollama is down

## Not done if

- RAG errors cause an unhandled exception that surfaces to the admin or stops the apply run
- Embeddings are re-computed on every run regardless of profile changes
- The fallback to full resumeText is silent (a missing Ollama model crashes instead of degrading)
- LLM answers come from internet knowledge rather than resume content (hallucinated skills, projects, or dates not in the resume)
- `profile_embeddings` table is missing after a fresh DB initialisation
- Any existing test regresses
