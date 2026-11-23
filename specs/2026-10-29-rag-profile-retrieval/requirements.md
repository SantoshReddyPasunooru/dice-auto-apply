# Requirements — RAG profile retrieval for LLM gap fill (Phase 1, subphase 5c)

## Context

Subphase 5b adds LLM-based gap filling: when a required field has no saved answer, the LLM is
called with the customer's raw resume text and profile to propose a value. This works, but has
a reliability problem.

The LLM is given a long, unfiltered resume and a short prompt. For a gap field like "Describe
your experience with distributed systems", the model may:
- **Hallucinate** skills or projects not actually in the resume
- **Use internet knowledge** to produce a plausible-sounding but false answer
- **Pick irrelevant resume sections** (e.g. education details when the question is about work
  experience with a specific tool)

The root cause is that the LLM receives too much irrelevant text and no constraint against using
its own world knowledge to fill blanks.

This subphase adds **RAG (Retrieval-Augmented Generation)** to the gap-fill path. Before calling
the LLM for a gap field, the system retrieves the top-k most relevant chunks from the customer's
indexed profile — resume sections, saved Q&A pairs, Apply Passport fields — and passes only those
chunks as context. The prompt explicitly instructs the LLM to answer **only** from the retrieved
context, never from external knowledge.

## In scope

- **Profile indexer** — chunk the customer's profile into retrievable units:
  - Resume: split by section headings (Experience, Education, Skills, Projects, etc.) with a
    fixed-size fallback for headingless resumes
  - Saved Q&A pairs: each `(question_label, answer)` row from `application_answers` is one chunk
  - Apply Passport scalar fields: name, phone, location, work eligibility, years of experience,
    current title, LinkedIn/GitHub URLs packaged as one "passport" chunk
- **Embeddings** — embed every chunk using Ollama's `nomic-embed-text` model (already available
  wherever the apply loop runs)
- **Embedding cache** — store chunk embeddings in SQLite table `profile_embeddings` keyed by
  `(customer_id, chunk_key, profile_hash)`. Invalidate and re-embed only when the customer's
  profile hash changes, not on every apply run
- **Retriever** — cosine-similarity search over cached embeddings; return top-5 chunks for each
  gap field label (the label text is the query)
- **Updated `proposeGapAnswers`** — for each gap field, retrieve relevant chunks before the LLM
  call; replace the raw `resumeText` block in the prompt with the retrieved context; add an
  explicit grounding instruction:
  > "Answer ONLY from the provided profile context below. Do not use any knowledge from the
  > internet or from your training data. If the answer is not in the context, say 'Not specified'."
- **Graceful fallback** — if Ollama embedding is unavailable (model not pulled, timeout), fall
  back silently to the existing full-resume-text approach so gap fill still works
- **Profile hash** — MD5/SHA-1 of `(resume_path file mtime + saved answers row count +
  passport field fingerprint)`; recomputed cheaply without re-reading files

## Out of scope

- Auto-Submit on any ATS form
- Changing how Chrome is opened or which session is used
- Changing the Pick customers, Profiles, or Optimize resume screens
- A dedicated RAG UI or admin controls for the index
- External vector databases (Pinecone, Weaviate, pgvector) — SQLite only
- Re-ranking beyond cosine similarity (BM25 hybrid, cross-encoder reranking)
- Streaming responses
- Indexing job descriptions (only customer profile is indexed)
- Dice, LinkedIn, Handshake

## Decisions

- **Ollama `nomic-embed-text` only.** Already required for the legacy `_ollama_answer_batch` path.
  No new service, no API key.
- **SQLite for embedding storage.** No new dependencies. Embeddings are float arrays stored as
  JSON text (~1.5 KB per 768-dim embedding). Typical customer has 20–50 chunks ≈ 30–75 KB total.
- **Invalidate by hash, not by time.** Profile updates are infrequent. Re-embedding on every run
  would add 5–10 s per customer. Hashing the profile cheaply detects changes without file reads.
- **Top-5 chunks per field.** Tested against typical Greenhouse question complexity. Fewer than 5
  risks missing the relevant section; more than 5 dilutes the context and exceeds safe prompt size.
- **One retrieval call per gap field, one LLM call for all gaps.** Each gap field gets its own
  relevant chunks (different questions pull different resume sections). The LLM still gets one
  batched prompt with all gap fields and their respective retrieved contexts.
- **Grounding instruction in the prompt.** The LLM must not interpolate from its training data.
  An explicit "answer only from the context below" instruction measurably reduces hallucination.
- **Silent fallback.** A missing Ollama embedding model should not break apply runs. The existing
  full-text path is worse but functional.
- **No UI change.** This is a backend-only quality improvement. Admin sees the same fill results;
  the improvement is that those results match the actual resume.
- Human still owns Submit ([mission.md](../mission.md)).
- Node + SQLite stay the control plane ([tech-stack.md](../tech-stack.md)).
